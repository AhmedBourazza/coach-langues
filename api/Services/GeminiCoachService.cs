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
public class GeminiCoachService(HttpClient http, IConfiguration config, ILogger<GeminiCoachService> logger) : ICoachAiService
{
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
        foreach (var m in history)
            contents.Add(Turn(m.Role == ChatRole.User ? "user" : "model", m.Content));

        // Consignes générales + contexte de la conversation (dont le niveau actuel, relu à chaque tour).
        var text = await GenerateJsonAsync([CoachPrompt.System, CoachPrompt.Context(session, user)], contents, TurnSchema, 2000, ct);
        var turn = Parse<CoachTurn>(text);
        turn = CoachPrompt.Normalize(turn);
        if (turn.Reply.Length == 0) throw new CoachAiException("Réponse vide, réessaie.");
        return turn;
    }

    private static readonly JsonNode LessonSchema = JsonNode.Parse(LessonService.Schema)!;

    public async Task<LessonContent?> GenerateLessonAsync(UnitDefinition unit, string target, string native, CancellationToken ct = default)
    {
        var contents = new JsonArray { Turn("user", LessonService.Request(unit, target, native)) };
        var text = await GenerateJsonAsync([LessonService.System], contents, LessonSchema, 12000, ct);
        try { return JsonSerializer.Deserialize<LessonContent>(text, LessonService.Json); }
        catch (JsonException) { return null; }
    }

    public async Task<SessionFeedback> SummarizeAsync(
        ConversationSession session, User user, IReadOnlyList<ChatMessage> history, CancellationToken ct = default)
    {
        var contents = new JsonArray { Turn("user", CoachPrompt.SummaryRequest(session, user, history)) };
        var text = await GenerateJsonAsync([CoachPrompt.SummarySystem], contents, SummarySchema, 3000, ct);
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
                var text = await GenerateJsonAsync([Corrections.System], contents, CorrectionsSchemaNode, 1500, ct, _correctionModel);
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
            ["You are a precise speech-to-text transcriber."], contents, TranscriptionSchema, 1000, ct);
        return Parse<Transcription>(text).Text?.Trim() ?? "";
    }

    private static readonly JsonNode TranscriptionSchema = JsonNode.Parse(CoachPrompt.TranscriptionSchema)!;
    private record Transcription(string? Text);

    /// <summary>Appelle generateContent avec une réponse JSON contrainte par <paramref name="schema"/> et renvoie le texte JSON.</summary>
    private async Task<string> GenerateJsonAsync(
        string[] systemParts, JsonArray contents, JsonNode schema, int maxOutputTokens, CancellationToken ct, string? model = null)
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

        using var request = new HttpRequestMessage(HttpMethod.Post, $"v1beta/models/{model ?? _model}:generateContent")
        {
            Content = JsonContent.Create(body),
        };
        request.Headers.Add("x-goog-api-key", _apiKey);

        HttpResponseMessage response;
        try
        {
            response = await http.SendAsync(request, ct);
        }
        catch (HttpRequestException ex)
        {
            logger.LogError(ex, "Gemini injoignable");
            throw new CoachAiException("Le service est indisponible pour le moment.", ex);
        }

        var raw = await response.Content.ReadAsStringAsync(ct);
        if (!response.IsSuccessStatusCode)
        {
            logger.LogError("Erreur Gemini {Status}: {Body}", (int)response.StatusCode, CoachPrompt.ForLog(raw));
            throw new CoachAiException(response.StatusCode == HttpStatusCode.TooManyRequests
                ? "Le service est très sollicité, réessaie dans un instant."
                : "Le service est indisponible pour le moment.");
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
        logger.LogInformation("Gemini usage: in={In} out={Out} finish={Finish}",
            usage?["promptTokenCount"], usage?["candidatesTokenCount"], finish);

        if (finish is not null and not "STOP")
        {
            logger.LogWarning("Réponse Gemini interrompue: {Finish}", finish);
            throw new CoachAiException(finish == "MAX_TOKENS"
                ? "Réponse trop longue, réessaie."
                : "Ce message ne peut pas être traité. Essaie de reformuler.");
        }
        return text;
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
