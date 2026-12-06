using System.Net;
using System.Text.Json;
using System.Text.Json.Nodes;
using CoachLangues.Api.Data;

namespace CoachLangues.Api.Services.Providers;

/// <summary>
/// Modèle de conversation par une API compatible OpenAI (Groq par défaut, « openai/gpt-oss-20b »), utilisé comme
/// relais quand le modèle principal est saturé ou que son quota est atteint. Mêmes consignes, même contexte et même
/// correcteur que le modèle principal ; un seul essai de correction. Pas de transcription (texte seulement).
/// Config : « Groq:ApiKey » (ou GROQ_API_KEY), « Groq:Model », « Groq:BaseUrl », « Groq:ReasoningEffort ».
/// </summary>
public class GroqCoachService(HttpClient http, IConfiguration config, ILogger<GroqCoachService> logger, AiUsageLog? usageLog = null) : ICoachAiService
{
    public const string HttpClientName = "groq-chat";

    private readonly string _model = config["Groq:Model"] ?? "openai/gpt-oss-20b";
    private readonly string? _apiKey = config["Groq:ApiKey"] ?? Environment.GetEnvironmentVariable("GROQ_API_KEY");
    /// <summary>Raisonnement du modèle (facturé comme de la sortie) : bas par défaut, comme le modèle principal.</summary>
    private readonly string? _reasoningEffort = config["Groq:ReasoningEffort"] is { } r ? (r.Length > 0 ? r : null) : "low";

    private static readonly JsonSerializerOptions JsonOpts = new() { PropertyNameCaseInsensitive = true };

    public async Task<CoachTurn> NextTurnAsync(ConversationSession session, User user, IReadOnlyList<ChatMessage> history, CancellationToken ct = default)
    {
        CoachPrompt.EnsureEndsWithLearner(history);
        var messages = new JsonArray
        {
            Message("system", CoachPrompt.System + "\n\n" + CoachPrompt.Context(session, user)),
            Message("user", CoachPrompt.Opening),
        };
        foreach (var m in CoachPrompt.Recent(history, config.GetValue("Scenes:HistoryMessages", 16)))
            messages.Add(Message(m.Role == ChatRole.User ? "user" : "assistant", m.Content));
        var json = await GenerateJsonAsync(messages, CoachPrompt.TurnSchema, 2000, "scene_turn", ct);
        var turn = CoachPrompt.Normalize(Parse<CoachTurn>(json));
        if (turn.Reply.Length == 0) throw new CoachAiException("Réponse vide, réessaie.");
        return turn;
    }

    public async Task<LineCheck> CheckLineAsync(ConversationSession session, User user, string? partnerLine, string line, bool spoken, CancellationToken ct = default)
    {
        var messages = new JsonArray
        {
            Message("system", Corrections.System),
            Message("user", Corrections.Request(session, user, partnerLine, line, spoken)),
        };
        var json = await GenerateJsonAsync(messages, Corrections.Schema, 1500, "correction", ct);
        var parsed = Parse<CorrectionList>(json);
        var kept = Corrections.Clean(line, parsed.Corrections ?? [], user.Level);
        return new LineCheck(kept, Corrections.CleanNatural(line, parsed.Natural, kept));
    }

    private record CorrectionList(List<Correction>? Corrections, string? Natural);

    public Task<string> GenerateAsync(string system, string request, string schema, int maxTokens, CancellationToken ct = default) =>
        GenerateJsonAsync(new JsonArray { Message("system", system), Message("user", request) }, schema, maxTokens, "game", ct);

    public async Task<SessionFeedback> SummarizeAsync(ConversationSession session, User user, IReadOnlyList<ChatMessage> history, CancellationToken ct = default)
    {
        var messages = new JsonArray
        {
            Message("system", CoachPrompt.SummarySystem),
            Message("user", CoachPrompt.SummaryRequest(session, user, history)),
        };
        var json = await GenerateJsonAsync(messages, CoachPrompt.SummarySchema, 3000, "summary", ct);
        return CoachPrompt.Normalize(Parse<SessionFeedback>(json));
    }

    /// <summary>Le relais ne lit pas l'audio : la transcription reste au moteur de transcription et au modèle principal.</summary>
    public Task<string> TranscribeAsync(byte[] audio, string mimeType, string language, CancellationToken ct = default) =>
        throw new CoachAiException("La dictée n'est pas disponible pour le moment.");

    private async Task<string> GenerateJsonAsync(JsonArray messages, string schema, int maxTokens, string action, CancellationToken ct)
    {
        if (string.IsNullOrEmpty(_apiKey))
            throw new CoachAiException("Le service est indisponible pour le moment.");

        var body = new JsonObject
        {
            ["model"] = _model,
            ["messages"] = messages,
            // Schéma de réponse en mode « best effort » : nos schémas ont des champs facultatifs, que le mode strict refuse.
            ["response_format"] = new JsonObject
            {
                ["type"] = "json_schema",
                ["json_schema"] = new JsonObject { ["name"] = "answer", ["schema"] = JsonNode.Parse(schema), ["strict"] = false },
            },
            ["max_completion_tokens"] = maxTokens,
        };
        if (_reasoningEffort is not null)
        {
            body["reasoning_effort"] = _reasoningEffort;
            body["include_reasoning"] = false; // le raisonnement n'est pas renvoyé (il reste compté dans la sortie)
        }

        string raw;
        HttpStatusCode status;
        try
        {
            using var req = new HttpRequestMessage(HttpMethod.Post, "chat/completions") { Content = JsonContent.Create(body) };
            req.Headers.Authorization = new System.Net.Http.Headers.AuthenticationHeaderValue("Bearer", _apiKey);
            using var res = await http.SendAsync(req, ct);
            status = res.StatusCode;
            raw = await res.Content.ReadAsStringAsync(ct);
        }
        catch (HttpRequestException ex)
        {
            logger.LogError(ex, "Relais de conversation injoignable");
            throw new CoachAiException("Le service est indisponible pour le moment.", ex);
        }
        if (status == HttpStatusCode.TooManyRequests)
            throw new CoachAiRateLimitException("Le service est très sollicité, réessaie dans un instant.");
        if ((int)status is < 200 or >= 300)
        {
            logger.LogError("Erreur du relais de conversation {Status}: {Body}", (int)status, CoachPrompt.ForLog(raw));
            throw new CoachAiException("Le service est indisponible pour le moment.");
        }

        var root = JsonNode.Parse(raw)!;
        if (usageLog is not null && root["usage"] is { } usage)
        {
            int input = usage["prompt_tokens"]?.GetValue<int>() ?? 0, output = usage["completion_tokens"]?.GetValue<int>() ?? 0;
            usageLog.Record(new AiUsage
            {
                Action = action, Model = _model, Provider = ProviderSettings.GroqAccount,
                InputTokens = input, OutputTokens = output, CacheReadTokens = usage["prompt_tokens_details"]?["cached_tokens"]?.GetValue<int>() ?? 0,
                CostUsd = usageLog.GroqCost(input, output),
            });
        }
        var choice = root["choices"]?[0];
        if (choice?["finish_reason"]?.GetValue<string>() is "length")
            throw new CoachAiException("Réponse trop longue, réessaie.");
        var text = choice?["message"]?["content"]?.GetValue<string>() ?? "";
        return text.Normalize(System.Text.NormalizationForm.FormC);
    }

    /// <summary>Réplique d'appel en flux (« stream »: true, événements SSE), en texte simple.</summary>
    public async IAsyncEnumerable<string> StreamReplyAsync(string system, string request, int maxTokens,
        [System.Runtime.CompilerServices.EnumeratorCancellation] CancellationToken ct = default)
    {
        if (string.IsNullOrEmpty(_apiKey))
            throw new CoachAiException("Le service est indisponible pour le moment.");
        var body = new JsonObject
        {
            ["model"] = _model,
            ["messages"] = new JsonArray { Message("system", system), Message("user", request) },
            ["max_completion_tokens"] = maxTokens,
            ["stream"] = true,
            ["stream_options"] = new JsonObject { ["include_usage"] = true },
        };
        if (_reasoningEffort is not null)
        {
            body["reasoning_effort"] = _reasoningEffort;
            body["include_reasoning"] = false;
        }

        using var req = new HttpRequestMessage(HttpMethod.Post, "chat/completions") { Content = JsonContent.Create(body) };
        req.Headers.Authorization = new System.Net.Http.Headers.AuthenticationHeaderValue("Bearer", _apiKey);
        HttpResponseMessage res;
        try
        {
            res = await http.SendAsync(req, HttpCompletionOption.ResponseHeadersRead, ct);
        }
        catch (HttpRequestException ex)
        {
            logger.LogError(ex, "Relais de conversation injoignable");
            throw new CoachAiException("Le service est indisponible pour le moment.", ex);
        }
        using var _ = res;
        if (res.StatusCode == HttpStatusCode.TooManyRequests)
            throw new CoachAiRateLimitException("Le service est très sollicité, réessaie dans un instant.");
        if (!res.IsSuccessStatusCode)
        {
            logger.LogError("Erreur du relais de conversation {Status}: {Body}", (int)res.StatusCode,
                CoachPrompt.ForLog(await res.Content.ReadAsStringAsync(ct)));
            throw new CoachAiException("Le service est indisponible pour le moment.");
        }

        using var reader = new StreamReader(await res.Content.ReadAsStreamAsync(ct));
        JsonNode? usage = null;
        while (await reader.ReadLineAsync(ct) is { } line)
        {
            if (!line.StartsWith("data:", StringComparison.Ordinal)) continue;
            var data = line[5..].Trim();
            if (data == "[DONE]") break;
            JsonNode? chunk;
            try { chunk = JsonNode.Parse(data); }
            catch (JsonException) { continue; }
            usage = chunk?["usage"] ?? chunk?["x_groq"]?["usage"] ?? usage;
            // Le dernier événement (décompte d'utilisation) a une liste « choices » vide.
            if (chunk?["choices"] is JsonArray { Count: > 0 } choices
                && choices[0]?["delta"]?["content"]?.GetValue<string>() is { Length: > 0 } text) yield return text;
        }

        if (usageLog is not null && usage is not null)
        {
            int input = usage["prompt_tokens"]?.GetValue<int>() ?? 0, output = usage["completion_tokens"]?.GetValue<int>() ?? 0;
            usageLog.Record(new AiUsage
            {
                Action = "call_turn", Model = _model, Provider = ProviderSettings.GroqAccount,
                InputTokens = input, OutputTokens = output, CacheReadTokens = usage["prompt_tokens_details"]?["cached_tokens"]?.GetValue<int>() ?? 0,
                CostUsd = usageLog.GroqCost(input, output),
            });
        }
    }

    private T Parse<T>(string json)
    {
        try
        {
            return JsonSerializer.Deserialize<T>(json, JsonOpts) ?? throw new JsonException("Réponse vide");
        }
        catch (JsonException ex)
        {
            logger.LogError(ex, "Réponse JSON invalide du relais: {Text}", CoachPrompt.ForLog(json));
            throw new CoachAiException("Réponse invalide, réessaie.", ex);
        }
    }

    private static JsonObject Message(string role, string content) => new() { ["role"] = role, ["content"] = content };
}

/// <summary>
/// Modèle de conversation avec relais : le modèle principal répond, sauf si son quota est atteint ou s'il refuse pour
/// « trop de requêtes » ; le relais prend alors la main pour les réponses écrites (répliques, corrections, jeux, bilans).
/// La transcription reste au modèle principal (le relais ne lit pas l'audio).
/// </summary>
public class FallbackCoachAiService(ICoachAiService primary, string primaryAccount, ICoachAiService relay, string relayAccount,
    QuotaGuard quotas, ILogger<FallbackCoachAiService> logger, TimeSpan? streamHedgeDelay = null) : ICoachAiService
{
    /// <summary>Attente du premier morceau du modèle principal avant de lancer aussi le relais (réplique d'appel).</summary>
    private readonly TimeSpan _hedgeDelay = streamHedgeDelay ?? TimeSpan.FromSeconds(1);

    /// <summary>
    /// Réplique d'appel en flux. Pendant un appel, chaque seconde de silence compte :
    /// <list type="bullet">
    /// <item>une erreur du modèle principal avant son premier morceau (quelle qu'elle soit) passe au relais aussitôt ;</item>
    /// <item>si son premier morceau tarde au-delà de <c>streamHedgeDelay</c>, le relais est lancé en parallèle et le
    /// premier des deux qui écrit est gardé, l'autre est annulé.</item>
    /// </list>
    /// Une erreur après le premier morceau remonte telle quelle.
    /// </summary>
    public async IAsyncEnumerable<string> StreamReplyAsync(string system, string request, int maxTokens,
        [System.Runtime.CompilerServices.EnumeratorCancellation] CancellationToken ct = default)
    {
        if (await quotas.LevelAsync(primaryAccount, ct) == QuotaLevel.Exhausted
            && await quotas.LevelAsync(relayAccount, ct) != QuotaLevel.Exhausted)
        {
            await foreach (var chunk in relay.StreamReplyAsync(system, request, maxTokens, ct)) yield return chunk;
            yield break;
        }
        var winner = await FirstToWriteAsync(system, request, maxTokens, ct);
        try
        {
            if (!winner.HasFirst) yield break;
            yield return winner.Stream.Current;
            while (await winner.Stream.MoveNextAsync()) yield return winner.Stream.Current;
        }
        finally
        {
            await winner.Stream.DisposeAsync();
            winner.Cts.Dispose();
        }
    }

    private sealed record Contender(string Account, IAsyncEnumerator<string> Stream, CancellationTokenSource Cts, Task<bool> First)
    {
        public bool HasFirst => First.Result;
    }

    private static Contender Open(ICoachAiService ai, string account, string system, string request, int maxTokens, CancellationToken ct)
    {
        var cts = CancellationTokenSource.CreateLinkedTokenSource(ct);
        var stream = ai.StreamReplyAsync(system, request, maxTokens, cts.Token).GetAsyncEnumerator(cts.Token);
        return new Contender(account, stream, cts, stream.MoveNextAsync().AsTask());
    }

    /// <summary>Annule un concurrent et libère son flux (après la fin de sa lecture en cours).</summary>
    private static async Task DropAsync(Contender c)
    {
        c.Cts.Cancel();
        try { await c.First; } catch { /* annulé ou en échec : sans importance */ }
        await c.Stream.DisposeAsync();
        c.Cts.Dispose();
    }

    private async Task<Contender> FirstToWriteAsync(string system, string request, int maxTokens, CancellationToken ct)
    {
        var pending = new List<Contender> { Open(primary, primaryAccount, system, request, maxTokens, ct) };
        using (var hedge = CancellationTokenSource.CreateLinkedTokenSource(ct))
        {
            var delay = Task.Delay(_hedgeDelay, hedge.Token);
            if (await Task.WhenAny(pending[0].First, delay) == delay)
            {
                if (ct.IsCancellationRequested)
                {
                    await DropAsync(pending[0]);
                    ct.ThrowIfCancellationRequested();
                }
                logger.LogInformation("Réplique d'appel : modèle « {Primary} » lent, relais « {Relay} » lancé en parallèle", primaryAccount, relayAccount);
                pending.Add(Open(relay, relayAccount, system, request, maxTokens, ct));
            }
            hedge.Cancel();
        }

        Exception? failure = null;
        var relayStarted = pending.Count > 1;
        while (pending.Count > 0)
        {
            var done = await Task.WhenAny(pending.Select(c => c.First));
            var contender = pending.Single(c => c.First == done);
            pending.Remove(contender);
            if (done.IsCompletedSuccessfully)
            {
                foreach (var other in pending) await DropAsync(other);
                if (relayStarted) logger.LogInformation("Réplique d'appel : « {Winner} » a écrit le premier", contender.Account);
                return contender;
            }
            failure = done.Exception?.InnerException ?? new OperationCanceledException();
            await DropAsync(contender);
            ct.ThrowIfCancellationRequested();
            if (failure is CoachAiRateLimitException) quotas.MarkRateLimited(contender.Account);
            if (contender.Account == primaryAccount && !relayStarted)
            {
                logger.LogWarning("Réplique d'appel : modèle « {Primary} » indisponible ({Error}), relais « {Relay} »",
                    primaryAccount, failure.Message, relayAccount);
                pending.Add(Open(relay, relayAccount, system, request, maxTokens, ct));
                relayStarted = true;
            }
        }
        throw failure as CoachAiException ?? new CoachAiException("Le service est indisponible pour le moment.", failure);
    }

    private async Task<T> RunAsync<T>(Func<ICoachAiService, Task<T>> call, CancellationToken ct)
    {
        if (await quotas.LevelAsync(primaryAccount, ct) == QuotaLevel.Exhausted
            && await quotas.LevelAsync(relayAccount, ct) != QuotaLevel.Exhausted)
            return await call(relay);
        try
        {
            return await call(primary);
        }
        catch (CoachAiRateLimitException) when (!ct.IsCancellationRequested)
        {
            quotas.MarkRateLimited(primaryAccount);
            logger.LogWarning("Modèle « {Primary} » saturé : relais « {Relay} »", primaryAccount, relayAccount);
            return await call(relay);
        }
    }

    public Task<CoachTurn> NextTurnAsync(ConversationSession session, User user, IReadOnlyList<ChatMessage> history, CancellationToken ct = default) =>
        RunAsync(ai => ai.NextTurnAsync(session, user, history, ct), ct);

    public Task<LineCheck> CheckLineAsync(ConversationSession session, User user, string? partnerLine, string line, bool spoken, CancellationToken ct = default) =>
        RunAsync(ai => ai.CheckLineAsync(session, user, partnerLine, line, spoken, ct), ct);

    public Task<string> GenerateAsync(string system, string request, string schema, int maxTokens, CancellationToken ct = default) =>
        RunAsync(ai => ai.GenerateAsync(system, request, schema, maxTokens, ct), ct);

    public Task<SessionFeedback> SummarizeAsync(ConversationSession session, User user, IReadOnlyList<ChatMessage> history, CancellationToken ct = default) =>
        RunAsync(ai => ai.SummarizeAsync(session, user, history, ct), ct);

    public Task<string> TranscribeAsync(byte[] audio, string mimeType, string language, CancellationToken ct = default) =>
        primary.TranscribeAsync(audio, mimeType, language, ct);
}
