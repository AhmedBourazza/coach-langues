using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using System.Text.Json.Nodes;
using CoachLangues.Api.Data;

namespace CoachLangues.Api.Services;

/// <summary>
/// Coach basé sur Google Gemini (API REST generateContent).
/// Config : "Gemini:ApiKey" (user-secrets) ou variable GEMINI_API_KEY, "Gemini:Model".
/// </summary>
public class GeminiCoachService(HttpClient http, IConfiguration config, ILogger<GeminiCoachService> logger, AiUsageLog? usageLog = null,
    IHttpClientFactory? clients = null) : ICoachAiService
{
    /// <summary>
    /// Client des répliques d'appel en flux : sans nouvel essai automatique (attendre 2 s puis réessayer ferait un
    /// silence dans la conversation) ; en cas d'échec, le relais prend la main tout de suite.
    /// </summary>
    public const string StreamHttpClientName = "gemini-stream";
    /// <summary>
    /// Raisonnement interne du modèle, facturé comme de la sortie : au minimum par défaut (répliques courtes, JSON guidé).
    /// Vide = réglage par défaut du modèle. Désactivé tout seul si le modèle refuse ce paramètre.
    /// </summary>
    private readonly string? _thinkingLevel = config["Gemini:ThinkingLevel"] is { } t ? (t.Length > 0 ? t : null) : "minimal";
    private static volatile bool _thinkingUnsupported;

    private readonly string _model = config["Gemini:Model"] ?? "gemini-3.5-flash-lite";
    private readonly string? _apiKey = config["Gemini:ApiKey"] ?? Environment.GetEnvironmentVariable("GEMINI_API_KEY");

    private static readonly JsonNode TurnSchema = JsonNode.Parse(CoachPrompt.TurnSchema)!;
    private static readonly JsonNode SummarySchema = JsonNode.Parse(CoachPrompt.SummarySchema)!;
    private static readonly JsonSerializerOptions JsonOpts = new() { PropertyNameCaseInsensitive = true };

    public async Task<CoachTurn> NextTurnAsync(
        ConversationSession session, User user, IReadOnlyList<ChatMessage> history, CancellationToken ct = default)
    {
        CoachPrompt.EnsureEndsWithLearner(history);

        // Gemini : rôles "user" et "model".
        var contents = new JsonArray { Turn("user", CoachPrompt.Opening) };
        foreach (var m in CoachPrompt.Recent(history, config.GetValue("Scenes:HistoryMessages", 16)))
            contents.Add(Turn(m.Role == ChatRole.User ? "user" : "model", m.Content));

        // Consignes générales + contexte de la conversation (dont le niveau actuel, relu à chaque tour).
        var text = await GenerateJsonAsync([CoachPrompt.System, CoachPrompt.Context(session, user)], contents, TurnSchema, 2000, ct, action: "scene_turn");
        var turn = Parse<CoachTurn>(text);
        turn = CoachPrompt.Normalize(turn);
        if (turn.Reply.Length == 0) throw new CoachAiException("Réponse vide, réessaie.");
        return turn;
    }

    public Task<string> GenerateAsync(string system, string request, string schema, int maxTokens, CancellationToken ct = default) =>
        GenerateJsonAsync([system], new JsonArray { Turn("user", request) }, JsonNode.Parse(schema)!, maxTokens, ct, action: "game");

    public async Task<SessionFeedback> SummarizeAsync(
        ConversationSession session, User user, IReadOnlyList<ChatMessage> history, CancellationToken ct = default)
    {
        var contents = new JsonArray { Turn("user", CoachPrompt.SummaryRequest(session, user, history)) };
        var text = await GenerateJsonAsync([CoachPrompt.SummarySystem], contents, SummarySchema, 3000, ct, action: "summary");
        return CoachPrompt.Normalize(Parse<SessionFeedback>(text));
    }

    private readonly string _correctionModel = config["Gemini:CorrectionModel"] ?? config["Gemini:Model"] ?? "gemini-3.5-flash-lite";
    private readonly int _correctionSamples = Math.Clamp(config.GetValue("Corrections:Samples", 2), 1, 3);

    public async Task<LineCheck> CheckLineAsync(
        ConversationSession session, User user, string? partnerLine, string line, bool spoken, CancellationToken ct = default)
    {
        var request = Corrections.Request(session, user, partnerLine, line, spoken);
        // Plusieurs essais indépendants en parallèle ; seules les corrections présentes dans chacun sont gardées.
        var samples = await Task.WhenAll(Enumerable.Range(0, _correctionSamples).Select(async _ =>
        {
            try
            {
                var contents = new JsonArray { Turn("user", request) };
                var text = await GenerateJsonAsync([Corrections.System], contents, CorrectionsSchemaNode, 1500, ct, _correctionModel, "correction");
                var parsed = Parse<CorrectionList>(text);
                return (Corrections: Corrections.Clean(line, parsed.Corrections ?? [], user.Level), parsed.Natural);
            }
            catch (CoachAiException) { return ((List<Correction> Corrections, string? Natural)?)null; } // un essai raté n'empêche pas les autres
        }));

        var ok = samples.Where(s => s is not null).Select(s => s!.Value).ToList();
        if (ok.Count == 0) throw new CoachAiException("Le service est indisponible pour le moment.");
        var result = ok[0].Corrections;
        foreach (var other in ok.Skip(1)) result = Corrections.Vote(result, other.Corrections);
        var natural = Corrections.CleanNatural(line, ok[0].Natural, result);
        logger.LogInformation("Correction : {Samples} essai(s), {Kept} correction(s) gardée(s), version naturelle : {Natural}",
            ok.Count, result.Count, natural is not null);
        return new LineCheck(result, natural);
    }

    private static readonly JsonNode CorrectionsSchemaNode = JsonNode.Parse(Corrections.Schema)!;
    private record CorrectionList(List<Correction>? Corrections, string? Natural);

    public async Task<string> TranscribeAsync(byte[] audio, string mimeType, string language, CancellationToken ct = default)
    {
        var contents = new JsonArray
        {
            new JsonObject
            {
                ["role"] = "user",
                ["parts"] = new JsonArray
                {
                    new JsonObject { ["inlineData"] = new JsonObject { ["mimeType"] = mimeType, ["data"] = Convert.ToBase64String(audio) } },
                    new JsonObject { ["text"] = CoachPrompt.TranscriptionInstruction(language) },
                },
            },
        };
        var text = await GenerateJsonAsync(
            ["You are a precise speech-to-text transcriber."], contents, TranscriptionSchema, 1000, ct, action: "transcription");
        return Parse<Transcription>(text).Text?.Trim() ?? "";
    }

    private static readonly JsonNode TranscriptionSchema = JsonNode.Parse(CoachPrompt.TranscriptionSchema)!;
    private record Transcription(string? Text);

    /// <summary>Réplique d'appel en flux (streamGenerateContent, événements SSE), en texte simple.</summary>
    public async IAsyncEnumerable<string> StreamReplyAsync(string system, string request, int maxTokens,
        [System.Runtime.CompilerServices.EnumeratorCancellation] CancellationToken ct = default)
    {
        if (string.IsNullOrEmpty(_apiKey))
        {
            logger.LogError("Clé Gemini:ApiKey manquante");
            throw new CoachAiException("Le service est indisponible pour le moment.");
        }
        var body = new JsonObject
        {
            ["systemInstruction"] = new JsonObject { ["parts"] = new JsonArray { new JsonObject { ["text"] = system } } },
            ["contents"] = new JsonArray { Turn("user", request) },
            ["generationConfig"] = new JsonObject { ["maxOutputTokens"] = maxTokens },
        };
        var client = clients?.CreateClient(StreamHttpClientName) ?? http;
        if (client.BaseAddress is null) client.BaseAddress = http.BaseAddress;

        HttpResponseMessage? response = null;
        for (var attempt = 0; response is null; attempt++)
        {
            var withThinking = _thinkingLevel is not null && !_thinkingUnsupported;
            var generation = body["generationConfig"]!.AsObject();
            if (withThinking) generation["thinkingConfig"] = new JsonObject { ["thinkingLevel"] = _thinkingLevel };
            else generation.Remove("thinkingConfig");

            using var message = new HttpRequestMessage(HttpMethod.Post, $"v1beta/models/{_model}:streamGenerateContent?alt=sse")
            {
                Content = JsonContent.Create(body),
            };
            message.Headers.Add("x-goog-api-key", _apiKey);
            HttpResponseMessage sent;
            try
            {
                sent = await client.SendAsync(message, HttpCompletionOption.ResponseHeadersRead, ct);
            }
            catch (HttpRequestException ex)
            {
                logger.LogError(ex, "Gemini injoignable");
                throw new CoachAiException("Le service est indisponible pour le moment.", ex);
            }
            if (sent.IsSuccessStatusCode)
            {
                response = sent;
                break;
            }
            var status = sent.StatusCode;
            var raw = await sent.Content.ReadAsStringAsync(ct);
            sent.Dispose();
            if (withThinking && attempt == 0 && status == HttpStatusCode.BadRequest && raw.Contains("thinking", StringComparison.OrdinalIgnoreCase))
            {
                logger.LogWarning("Réglage du raisonnement refusé par {Model} : désactivé", _model);
                _thinkingUnsupported = true;
                continue;
            }
            logger.LogError("Erreur Gemini {Status}: {Body}", (int)status, CoachPrompt.ForLog(raw));
            if (status == HttpStatusCode.TooManyRequests)
                throw new CoachAiRateLimitException("Le service est très sollicité, réessaie dans un instant.");
            throw new CoachAiException("Le service est indisponible pour le moment.");
        }

        using var _ = response;
        using var reader = new StreamReader(await response.Content.ReadAsStreamAsync(ct));
        JsonNode? usage = null;
        while (await reader.ReadLineAsync(ct) is { } line)
        {
            if (!line.StartsWith("data:", StringComparison.Ordinal)) continue;
            var chunk = ParseOrNull(line[5..]);
            if (chunk is null) continue;
            if (chunk["promptFeedback"]?["blockReason"] is { } block)
            {
                logger.LogWarning("Requête bloquée par Gemini: {Reason}", block);
                throw new CoachAiException("Ce message ne peut pas être traité. Essaie de reformuler.");
            }
            usage = chunk["usageMetadata"] ?? usage;
            var candidate = chunk["candidates"] is JsonArray { Count: > 0 } candidates ? candidates[0] : null;
            var text = string.Concat((candidate?["content"]?["parts"] as JsonArray)?
                .Where(p => p?["thought"]?.GetValue<bool>() != true)
                .Select(p => p?["text"]?.GetValue<string>()) ?? []);
            if (text.Length > 0) yield return text;
            if (candidate?["finishReason"]?.GetValue<string>() is { } finish and not "STOP")
                logger.LogWarning("Réplique Gemini interrompue: {Finish}", finish);
        }

        if (usageLog is not null && usage is not null)
        {
            int Count(string key) => usage[key]?.GetValue<int>() ?? 0;
            int input = Count("promptTokenCount"), output = Count("candidatesTokenCount"), thinking = Count("thoughtsTokenCount");
            var cached = Math.Min(Count("cachedContentTokenCount"), input);
            usageLog.Record(new Data.AiUsage
            {
                Action = "call_turn", Model = _model, InputTokens = input, OutputTokens = output, ThinkingTokens = thinking,
                CacheReadTokens = cached, CostUsd = usageLog.TextCost(input, output, thinking, cached),
            });
        }
    }

    private static JsonNode? ParseOrNull(string json)
    {
        try { return JsonNode.Parse(json); }
        catch (JsonException) { return null; }
    }

    /// <summary>Appelle generateContent avec une réponse JSON contrainte par <paramref name="schema"/> et renvoie le texte JSON.</summary>
    private async Task<string> GenerateJsonAsync(
        string[] systemParts, JsonArray contents, JsonNode schema, int maxOutputTokens, CancellationToken ct, string? model = null, string action = "other")
    {
        if (string.IsNullOrEmpty(_apiKey))
        {
            logger.LogError("Clé Gemini:ApiKey manquante");
            throw new CoachAiException("Le service est indisponible pour le moment.");
        }

        var system = new JsonArray();
        foreach (var part in systemParts) system.Add(new JsonObject { ["text"] = part });

        var body = new JsonObject
        {
            ["systemInstruction"] = new JsonObject { ["parts"] = system },
            ["contents"] = contents,
            ["generationConfig"] = new JsonObject
            {
                ["responseMimeType"] = "application/json",
                ["responseJsonSchema"] = schema.DeepClone(),
                ["maxOutputTokens"] = maxOutputTokens,
            },
        };

        var modelName = model ?? _model;
        var withThinking = _thinkingLevel is not null && !_thinkingUnsupported;
        if (withThinking)
            body["generationConfig"]!["thinkingConfig"] = new JsonObject { ["thinkingLevel"] = _thinkingLevel };

        var (response, raw) = await SendAsync(modelName, body, ct);
        // Modèle qui ne connaît pas ce réglage : on le retire une fois pour toutes et on réessaie.
        if (withThinking && response.StatusCode == HttpStatusCode.BadRequest && raw.Contains("thinking", StringComparison.OrdinalIgnoreCase))
        {
            logger.LogWarning("Réglage du raisonnement refusé par {Model} : désactivé", modelName);
            _thinkingUnsupported = true;
            body["generationConfig"]!.AsObject().Remove("thinkingConfig");
            response.Dispose();
            (response, raw) = await SendAsync(modelName, body, ct);
        }
        using var _ = response;
        if (!response.IsSuccessStatusCode)
        {
            logger.LogError("Erreur Gemini {Status}: {Body}", (int)response.StatusCode, CoachPrompt.ForLog(raw));
            if (response.StatusCode == HttpStatusCode.TooManyRequests)
                throw new CoachAiRateLimitException("Le service est très sollicité, réessaie dans un instant.");
            throw new CoachAiException("Le service est indisponible pour le moment.");
        }

        var root = JsonNode.Parse(raw)!;
        if (root["promptFeedback"]?["blockReason"] is { } block)
        {
            logger.LogWarning("Requête bloquée par Gemini: {Reason}", block);
            throw new CoachAiException("Ce message ne peut pas être traité. Essaie de reformuler.");
        }

        var candidate = root["candidates"]?[0];
        var finish = candidate?["finishReason"]?.GetValue<string>();
        var text = string.Concat(candidate?["content"]?["parts"]?.AsArray()
            .Select(p => p?["text"]?.GetValue<string>()) ?? []);

        var usage = root["usageMetadata"];
        if (usageLog is not null && usage is not null)
        {
            int Count(string key) => usage[key]?.GetValue<int>() ?? 0;
            int input = Count("promptTokenCount"), output = Count("candidatesTokenCount"), thinking = Count("thoughtsTokenCount");
            // Cache implicite de Gemini (automatique) : part de l'entrée relue au tarif réduit, comprise dans promptTokenCount.
            var cached = Math.Min(Count("cachedContentTokenCount"), input);
            usageLog.Record(new Data.AiUsage
            {
                Action = action, Model = modelName, InputTokens = input, OutputTokens = output, ThinkingTokens = thinking,
                CacheReadTokens = cached, CostUsd = usageLog.TextCost(input, output, thinking, cached),
            });
        }

        if (finish is not null and not "STOP")
        {
            logger.LogWarning("Réponse Gemini interrompue: {Finish}", finish);
            throw new CoachAiException(finish == "MAX_TOKENS"
                ? "Réponse trop longue, réessaie."
                : "Ce message ne peut pas être traité. Essaie de reformuler.");
        }
        // « é » peut arriver décomposé (e + accent combinant) : on le recompose, sinon l'accent s'affiche seul.
        return text.Normalize(System.Text.NormalizationForm.FormC);
    }

    private async Task<(HttpResponseMessage Response, string Raw)> SendAsync(string model, JsonObject body, CancellationToken ct)
    {
        using var request = new HttpRequestMessage(HttpMethod.Post, $"v1beta/models/{model}:generateContent")
        {
            Content = JsonContent.Create(body),
        };
        request.Headers.Add("x-goog-api-key", _apiKey);
        try
        {
            var response = await http.SendAsync(request, ct);
            return (response, await response.Content.ReadAsStringAsync(ct));
        }
        catch (HttpRequestException ex)
        {
            logger.LogError(ex, "Gemini injoignable");
            throw new CoachAiException("Le service est indisponible pour le moment.", ex);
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
            logger.LogError(ex, "Réponse JSON invalide: {Text}", CoachPrompt.ForLog(json));
            throw new CoachAiException("Réponse invalide, réessaie.", ex);
        }
    }

    private static JsonObject Turn(string role, string text) => new()
    {
        ["role"] = role,
        ["parts"] = new JsonArray { new JsonObject { ["text"] = text } },
    };
}
