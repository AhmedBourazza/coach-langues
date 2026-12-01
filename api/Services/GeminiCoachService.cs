using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using System.Text.Json.Nodes;
using CoachLangues.Api.Data;

namespace CoachLangues.Api.Services;

/// <summary>
/// Coach IA basé sur Google Gemini (API REST generateContent).
/// Config : "Gemini:ApiKey" (user-secrets) ou variable GEMINI_API_KEY, "Gemini:Model".
/// </summary>
public class GeminiCoachService(HttpClient http, IConfiguration config, ILogger<GeminiCoachService> logger) : ICoachAiService
{
    private readonly string _model = config["Gemini:Model"] ?? "gemini-3.5-flash-lite";
    private readonly string? _apiKey = config["Gemini:ApiKey"] ?? Environment.GetEnvironmentVariable("GEMINI_API_KEY");

    // Schéma JSON standard imposé à la réponse (structured output).
    private static readonly JsonNode ResponseSchema = JsonNode.Parse("""
        {
          "type": "object",
          "additionalProperties": false,
          "required": ["reply", "corrections", "newWords"],
          "properties": {
            "reply": { "type": "string" },
            "corrections": {
              "type": "array",
              "items": {
                "type": "object",
                "additionalProperties": false,
                "required": ["original", "corrected", "explanation"],
                "properties": {
                  "original": { "type": "string" },
                  "corrected": { "type": "string" },
                  "explanation": { "type": "string" }
                }
              }
            },
            "newWords": {
              "type": "array",
              "items": {
                "type": "object",
                "additionalProperties": false,
                "required": ["term", "translation", "example"],
                "properties": {
                  "term": { "type": "string" },
                  "translation": { "type": "string" },
                  "example": { "type": "string" }
                }
              }
            }
          }
        }
        """)!;

    private static readonly JsonSerializerOptions JsonOpts = new() { PropertyNameCaseInsensitive = true };

    public async Task<CoachTurn> NextTurnAsync(
        ConversationSession session, User user, IReadOnlyList<ChatMessage> history, CancellationToken ct = default)
    {
        if (string.IsNullOrEmpty(_apiKey))
            throw new CoachAiException("Le service IA n'est pas configuré (clé Gemini manquante).");
        CoachPrompt.EnsureEndsWithLearner(history);

        // Gemini : rôles "user" et "model".
        var contents = new JsonArray { Turn("user", CoachPrompt.Opening) };
        foreach (var m in history)
            contents.Add(Turn(m.Role == ChatRole.User ? "user" : "model", m.Content));

        var body = new JsonObject
        {
            // Consignes générales + contexte de la conversation (dont le niveau actuel, relu à chaque tour).
            ["systemInstruction"] = new JsonObject
            {
                ["parts"] = new JsonArray
                {
                    new JsonObject { ["text"] = CoachPrompt.System },
                    new JsonObject { ["text"] = CoachPrompt.Context(session, user) },
                },
            },
            ["contents"] = contents,
            ["generationConfig"] = new JsonObject
            {
                ["responseMimeType"] = "application/json",
                ["responseJsonSchema"] = ResponseSchema.DeepClone(),
                ["maxOutputTokens"] = 2000,
            },
        };

        using var request = new HttpRequestMessage(HttpMethod.Post, $"v1beta/models/{_model}:generateContent")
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
            throw new CoachAiException("Le service IA est indisponible pour le moment.", ex);
        }

        var raw = await response.Content.ReadAsStringAsync(ct);
        if (!response.IsSuccessStatusCode)
        {
            logger.LogError("Erreur Gemini {Status}: {Body}", (int)response.StatusCode, raw);
            throw new CoachAiException(response.StatusCode == HttpStatusCode.TooManyRequests
                ? "Le service IA est très sollicité, réessaie dans un instant."
                : "Le service IA est indisponible pour le moment.");
        }

        var root = JsonNode.Parse(raw)!;
        if (root["promptFeedback"]?["blockReason"] is { } block)
        {
            logger.LogWarning("Prompt bloqué par Gemini: {Reason}", block);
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
                ? "Réponse de l'IA trop longue, réessaie."
                : "Ce message ne peut pas être traité. Essaie de reformuler.");
        }

        try
        {
            var turn = JsonSerializer.Deserialize<CoachTurn>(text, JsonOpts) ?? throw new JsonException("Réponse vide");
            turn = CoachPrompt.Normalize(turn);
            if (turn.Reply.Length == 0) throw new JsonException("Réplique vide");
            return turn;
        }
        catch (JsonException ex)
        {
            logger.LogError(ex, "Réponse JSON invalide: {Text}", text);
            throw new CoachAiException("Réponse de l'IA invalide, réessaie.", ex);
        }
    }

    private static JsonObject Turn(string role, string text) => new()
    {
        ["role"] = role,
        ["parts"] = new JsonArray { new JsonObject { ["text"] = text } },
    };
}
