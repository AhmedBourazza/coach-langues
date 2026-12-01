using System.Text.Json;
using Anthropic;
using Anthropic.Exceptions;
using Anthropic.Models.Beta;
using Anthropic.Models.Beta.Messages;
using CoachLangues.Api.Data;

namespace CoachLangues.Api.Services;

/// <summary>
/// Coach IA basé sur Claude (SDK officiel Anthropic). Activé avec "Ai:Provider": "claude".
/// Config : "Anthropic:ApiKey" (user-secrets) ou variable ANTHROPIC_API_KEY, "Anthropic:Model", "Anthropic:Effort".
/// </summary>
public class ClaudeCoachService(AnthropicClient client, IConfiguration config, ILogger<ClaudeCoachService> logger) : ICoachAiService
{
    private readonly string _model = config["Anthropic:Model"] ?? "claude-opus-5-5";
    private readonly string _effort = config["Anthropic:Effort"] ?? "low";

    private static readonly Dictionary<string, JsonElement> Schema = new()
    {
        ["type"] = JsonSerializer.SerializeToElement("object"),
        ["additionalProperties"] = JsonSerializer.SerializeToElement(false),
        ["required"] = JsonSerializer.SerializeToElement(new[] { "reply", "corrections", "newWords" }),
        ["properties"] = JsonSerializer.SerializeToElement(new
        {
            reply = new { type = "string" },
            corrections = new
            {
                type = "array",
                items = new
                {
                    type = "object",
                    additionalProperties = false,
                    required = new[] { "original", "corrected", "explanation" },
                    properties = new
                    {
                        original = new { type = "string" },
                        corrected = new { type = "string" },
                        explanation = new { type = "string" },
                    },
                },
            },
            newWords = new
            {
                type = "array",
                items = new
                {
                    type = "object",
                    additionalProperties = false,
                    required = new[] { "term", "translation", "example" },
                    properties = new
                    {
                        term = new { type = "string" },
                        translation = new { type = "string" },
                        example = new { type = "string" },
                    },
                },
            },
        }),
    };

    private static readonly JsonSerializerOptions JsonOpts = new() { PropertyNameCaseInsensitive = true };

    public async Task<CoachTurn> NextTurnAsync(
        ConversationSession session, User user, IReadOnlyList<ChatMessage> history, CancellationToken ct = default)
    {
        CoachPrompt.EnsureEndsWithLearner(history);

        var messages = new List<BetaMessageParam> { new BetaUserMessageParam { Content = CoachPrompt.Opening } };
        foreach (var m in history)
        {
            messages.Add(m.Role == ChatRole.User
                ? new BetaUserMessageParam { Content = m.Content }
                : new BetaAssistantMessageParam { Content = m.Content });
        }

        BetaMessage response;
        try
        {
            response = await client.Beta.Messages.Create(new MessageCreateParams
            {
                Model = _model,
                MaxTokens = 4000,
                Betas = [AnthropicBeta.ServerSideFallback2026_07_01],
                // Si Claude refuse (classifieurs de sécurité), le serveur bascule sur un modèle de repli.
                Fallbacks = new Default(),
                System = new List<BetaTextBlockParam>
                {
                    new() { Text = CoachPrompt.System, CacheControl = new BetaCacheControlEphemeral() },
                    // Contexte de la conversation (dont le niveau actuel, relu à chaque tour).
                    new() { Text = CoachPrompt.Context(session, user) },
                },
                OutputConfig = new BetaOutputConfig
                {
                    Effort = _effort switch
                    {
                        "medium" => Effort.Medium,
                        "high" => Effort.High,
                        _ => Effort.Low,
                    },
                    Format = new BetaJsonOutputFormat { Schema = Schema },
                },
                Messages = messages,
            }, ct);
        }
        catch (AnthropicRateLimitException ex)
        {
            throw new CoachAiException("Le service IA est très sollicité, réessaie dans un instant.", ex);
        }
        catch (AnthropicApiException ex)
        {
            logger.LogError(ex, "Erreur de l'API Claude");
            throw new CoachAiException("Le service IA est indisponible pour le moment.", ex);
        }

        logger.LogInformation("Claude usage: in={In} out={Out} cacheRead={CacheRead}",
            response.Usage.InputTokens, response.Usage.OutputTokens, response.Usage.CacheReadInputTokens);

        if (response.StopReason == "refusal")
            throw new CoachAiException("Ce message ne peut pas être traité. Essaie de reformuler.");

        var json = string.Concat(response.Content
            .Select(b => b.TryPickText(out var t) ? t.Text : null)
            .Where(t => t is not null));

        try
        {
            return CoachPrompt.Normalize(JsonSerializer.Deserialize<CoachTurn>(json, JsonOpts)
                ?? throw new JsonException("Réponse vide"));
        }
        catch (JsonException ex)
        {
            logger.LogError(ex, "Réponse JSON invalide (stop_reason={Stop}): {Json}", response.StopReason, json);
            throw new CoachAiException("Réponse de l'IA invalide, réessaie.", ex);
        }
    }
}
