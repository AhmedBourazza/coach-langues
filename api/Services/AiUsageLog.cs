using CoachLangues.Api.Data;
using CoachLangues.Api.Services.Providers;

namespace CoachLangues.Api.Services;

/// <summary>
/// Enregistre la consommation réelle de chaque appel au modèle (tokens et coût estimé), sans ralentir la requête.
/// Tarifs payants en $ par million de tokens, modifiables par configuration (Pricing:TextInput…).
/// </summary>
public class AiUsageLog(IServiceScopeFactory scopes, IConfiguration config, ILogger<AiUsageLog> logger)
{
    private double Price(string key, double fallback) => config.GetValue($"Pricing:{key}", fallback);

    /// <summary>
    /// Coût d'un appel texte Gemini (le raisonnement interne est facturé comme de la sortie). <paramref name="cached"/> :
    /// part de l'entrée relue depuis le cache implicite (comprise dans <paramref name="input"/>), facturée au tarif réduit.
    /// </summary>
    public double TextCost(int input, int output, int thinking, int cached = 0) =>
        ((input - cached) * Price("TextInput", 0.30) + cached * Price("TextCachedInput", 0.03)
         + (output + thinking) * Price("TextOutput", 2.50)) / 1_000_000;

    /// <summary>
    /// Coût d'un appel Claude (tarifs de Claude Opus 5.5 par défaut). <paramref name="input"/> est la part non mise en
    /// cache ; lecture du cache ×0,05 et écriture ×1,25 du prix d'entrée.
    /// </summary>
    public double ClaudeCost(int input, int output, int cacheRead, int cacheWrite) =>
        (input * Price("ClaudeInput", 4.00) + cacheRead * Price("ClaudeCacheRead", 0.20) + cacheWrite * Price("ClaudeCacheWrite", 5.00)
         + output * Price("ClaudeOutput", 20.00)) / 1_000_000;

    public double TtsCost(int textInput, int audioOutput) =>
        (textInput * Price("TtsInput", 1.00) + audioOutput * Price("TtsAudioOutput", 20.00)) / 1_000_000;

    public double LiveCost(long prompt, long audioPrompt, long response, long audioResponse) =>
        (audioPrompt * Price("LiveAudioInput", 3.00) + (prompt - audioPrompt) * Price("LiveTextInput", 0.75)
         + audioResponse * Price("LiveAudioOutput", 12.00) + (response - audioResponse) * Price("LiveTextOutput", 4.50)) / 1_000_000;

    private readonly ProviderSettings _providers = new(config);

    /// <summary>Whisper : prix à l'heure d'audio, avec la durée minimale facturée par requête (Groq : 10 s).</summary>
    public double WhisperCost(double audioSeconds) =>
        Math.Max(audioSeconds, Price("WhisperMinSeconds", 10)) / 3600 * Price("WhisperPerHour", 0.04);

    /// <summary>Modèle de conversation compatible OpenAI (relais Groq, gpt-oss-20b par défaut).</summary>
    public double GroqCost(int input, int output) =>
        (input * Price("GroqInput", 0.17) + output * Price("GroqOutput", 0.36)) / 1_000_000;

    /// <summary>Voix facturées au caractère (Google Cloud TTS) : prix en $ par million de caractères.</summary>
    public double CharacterCost(int characters, double perMillion) => characters * perMillion / 1_000_000;

    private static readonly AsyncLocal<string?> ActionOverride = new();

    /// <summary>
    /// Étiquette les mesures enregistrées pendant ce bloc (par exemple « call_turn » pour les répliques d'un appel,
    /// qui passent par la génération générique des jeux) : <c>using (AiUsageLog.Labelled("call_turn")) { ... }</c>.
    /// </summary>
    public static IDisposable Labelled(string action)
    {
        var previous = ActionOverride.Value;
        ActionOverride.Value = action;
        return new Restore(() => ActionOverride.Value = previous);
    }

    private sealed class Restore(Action undo) : IDisposable
    {
        public void Dispose() => undo();
    }

    public void Record(AiUsage usage)
    {
        if (ActionOverride.Value is { } label && usage.Action is "game" or "other") usage.Action = label;
        // Compte et offre : base du suivi des quotas et des coûts par fournisseur. Le coût enregistré est toujours le
        // tarif payant : sur une offre gratuite, c'est ce que l'usage aurait coûté.
        usage.Provider ??= ProviderSettings.AccountOfModel(usage.Model);
        if (usage.Provider is { } provider && usage.Tier is null)
        {
            try
            {
                usage.Tier = _providers.Account(provider).Tier switch
                {
                    ProviderTier.Free => "free",
                    ProviderTier.Paid => "paid",
                    _ => null,
                };
            }
            catch (InvalidOperationException) { } // offre mal écrite : signalée au démarrage
        }
        logger.LogInformation("Usage {Action} ({Model}) : entrée {In}, sortie {Out}, raisonnement {Thinking}, cache lu {CacheRead}, cache écrit {CacheWrite}, coût {Cost:F5} $",
            usage.Action, usage.Model, usage.InputTokens, usage.OutputTokens, usage.ThinkingTokens, usage.CacheReadTokens, usage.CacheWriteTokens, usage.CostUsd);
        _ = Task.Run(async () =>
        {
            try
            {
                using var scope = scopes.CreateScope();
                var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
                db.AiUsages.Add(usage);
                await db.SaveChangesAsync();
            }
            catch (Exception ex) { logger.LogDebug(ex, "Mesure de consommation non enregistrée"); }
        });
    }
}
