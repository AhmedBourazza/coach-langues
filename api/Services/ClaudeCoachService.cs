using System.Text.Json;
using Anthropic;
using Anthropic.Exceptions;
using Anthropic.Models.Beta;
using Anthropic.Models.Beta.Messages;
using CoachLangues.Api.Data;

namespace CoachLangues.Api.Services;

/// <summary>
/// Coach basé sur Claude (SDK officiel Anthropic). Activé avec "Ai:Provider": "claude".
/// Config : "Anthropic:ApiKey" (user-secrets) ou variable ANTHROPIC_API_KEY, "Anthropic:Model", "Anthropic:Effort".
/// </summary>
public class ClaudeCoachService(AnthropicClient client, IConfiguration config, ILogger<ClaudeCoachService> logger, AiUsageLog? usageLog = null)
    : ICoachAiService
{
    private readonly string _model = config["Anthropic:Model"] ?? "claude-opus-5-5";
    private readonly string _effort = config["Anthropic:Effort"] ?? "low";

    private static readonly Dictionary<string, JsonElement> TurnSchema = ToSchema(CoachPrompt.TurnSchema);
    private static readonly Dictionary<string, JsonElement> SummarySchema = ToSchema(CoachPrompt.SummarySchema);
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

        var system = new List<BetaTextBlockParam>
        {
            new() { Text = CoachPrompt.System, CacheControl = new BetaCacheControlEphemeral() },
            // Contexte de la conversation (dont le niveau actuel, relu à chaque tour).
            new() { Text = CoachPrompt.Context(session, user) },
        };
        // Cache de la conversation : chaque réplique relit au tarif réduit tout ce qui précède (consignes, contexte,
        // historique), envoyé à l'identique d'un tour à l'autre. La réponse du modèle n'en dépend pas.
        var json = await GenerateJsonAsync(system, messages, TurnSchema, 4000, ct, "scene_turn", cacheConversation: true);
        return CoachPrompt.Normalize(Parse<CoachTurn>(json));
    }

    public async Task<SessionFeedback> SummarizeAsync(
        ConversationSession session, User user, IReadOnlyList<ChatMessage> history, CancellationToken ct = default)
    {
        var system = new List<BetaTextBlockParam> { new() { Text = CoachPrompt.SummarySystem } };
        var messages = new List<BetaMessageParam>
        {
            new BetaUserMessageParam { Content = CoachPrompt.SummaryRequest(session, user, history) },
        };
        var json = await GenerateJsonAsync(system, messages, SummarySchema, 6000, ct, "summary");
        return CoachPrompt.Normalize(Parse<SessionFeedback>(json));
    }

    public Task<string> GenerateAsync(string system, string request, string schema, int maxTokens, CancellationToken ct = default) =>
        GenerateJsonAsync([new BetaTextBlockParam { Text = system }], [new BetaUserMessageParam { Content = request }], ToSchema(schema), maxTokens, ct, "game");

    public async Task<LineCheck> CheckLineAsync(
        ConversationSession session, User user, string? partnerLine, string line, bool spoken, CancellationToken ct = default)
    {
        // Consigne du correcteur, identique pour tous les apprenants et assez longue pour être mise en cache :
        // les corrections suivantes (de tous les apprenants, pendant 5 minutes) la relisent au tarif réduit.
        var system = new List<BetaTextBlockParam> { new() { Text = Corrections.System, CacheControl = new BetaCacheControlEphemeral() } };
        var messages = new List<BetaMessageParam>
        {
            new BetaUserMessageParam { Content = Corrections.Request(session, user, partnerLine, line, spoken) },
        };
        var json = await GenerateJsonAsync(system, messages, ToSchema(Corrections.Schema), 2000, ct, "correction");
        var parsed = Parse<SpokenCorrections>(json);
        var kept = Corrections.Clean(line, parsed.Corrections ?? [], user.Level);
        return new LineCheck(kept, Corrections.CleanNatural(line, parsed.Natural, kept));
    }

    private record SpokenCorrections(List<Correction>? Corrections, string? Natural);

    /// <summary>L'API Messages n'accepte pas d'audio : la transcription serveur n'est disponible qu'avec Gemini.</summary>
    public Task<string> TranscribeAsync(byte[] audio, string mimeType, string language, CancellationToken ct = default) =>
        throw new CoachAiException("La dictée n'est pas disponible dans ce navigateur. Essaie Chrome ou Edge.");

    private async Task<string> GenerateJsonAsync(
        List<BetaTextBlockParam> system, List<BetaMessageParam> messages,
        Dictionary<string, JsonElement> schema, int maxTokens, CancellationToken ct, string action, bool cacheConversation = false)
    {
        BetaMessage response;
        try
        {
            response = await client.Beta.Messages.Create(new MessageCreateParams
            {
                Model = _model,
                MaxTokens = maxTokens,
                Betas = [AnthropicBeta.ServerSideFallback2026_07_01],
                // En cas de refus par les filtres de sécurité, le serveur bascule sur un modèle de repli.
                Fallbacks = new Default(),
                System = system,
                OutputConfig = new BetaOutputConfig
                {
                    Effort = _effort switch
                    {
                        "medium" => Effort.Medium,
                        "high" => Effort.High,
                        _ => Effort.Low,
                    },
                    Format = new BetaJsonOutputFormat { Schema = schema },
                },
                Messages = messages,
                // Point de cache automatique sur le dernier message : avancé à chaque tour par l'API.
                CacheControl = cacheConversation ? new BetaCacheControlEphemeral() : null,
            }, ct);
        }
        catch (AnthropicRateLimitException ex)
        {
            throw new CoachAiRateLimitException("Le service est très sollicité, réessaie dans un instant.", ex);
        }
        catch (AnthropicApiException ex)
        {
            logger.LogError(ex, "Erreur de l'API Anthropic");
            throw new CoachAiException("Le service est indisponible pour le moment.", ex);
        }

        RecordUsage(action, response);

        if (response.StopReason == "refusal")
            throw new CoachAiException("Ce message ne peut pas être traité. Essaie de reformuler.");

        return string.Concat(response.Content
            .Select(b => b.TryPickText(out var t) ? t.Text : null)
            .Where(t => t is not null)).Normalize(System.Text.NormalizationForm.FormC); // accents en un seul caractère
    }

    /// <summary>Consommation réelle de l'appel, cache compris (lecture et écriture), pour mesurer les économies.</summary>
    private void RecordUsage(string action, BetaMessage response)
    {
        var u = response.Usage;
        int input = (int)u.InputTokens, output = (int)u.OutputTokens;
        int cacheRead = (int)(u.CacheReadInputTokens ?? 0), cacheWrite = (int)(u.CacheCreationInputTokens ?? 0);
        if (usageLog is null)
        {
            logger.LogInformation("Anthropic usage: in={In} out={Out} cacheRead={CacheRead} cacheWrite={CacheWrite}", input, output, cacheRead, cacheWrite);
            return;
        }
        usageLog.Record(new AiUsage
        {
            Action = action, Model = response.Model.ToString() ?? _model, InputTokens = input, OutputTokens = output,
            CacheReadTokens = cacheRead, CacheWriteTokens = cacheWrite,
            CostUsd = usageLog.ClaudeCost(input, output, cacheRead, cacheWrite),
        });
    }

    private T Parse<T>(string json)
    {
        try
        {
            return JsonSerializer.Deserialize<T>(json, JsonOpts) ?? throw new JsonException("Réponse vide");
        }
        catch (JsonException ex)
        {
            logger.LogError(ex, "Réponse JSON invalide: {Json}", CoachPrompt.ForLog(json));
            throw new CoachAiException("Réponse invalide, réessaie.", ex);
        }
    }

    private static Dictionary<string, JsonElement> ToSchema(string json) =>
        JsonSerializer.Deserialize<Dictionary<string, JsonElement>>(json)!;
}
