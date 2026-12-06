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
    QuotaGuard quotas, ILogger<FallbackCoachAiService> logger) : ICoachAiService
{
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
