using CoachLangues.Api.Data;

namespace CoachLangues.Api.Services;

/// <summary>
/// Enregistre la consommation réelle de chaque appel au modèle (tokens et coût estimé), sans ralentir la requête.
/// Tarifs payants en $ par million de tokens, modifiables par configuration (Pricing:TextInput…).
/// </summary>
public class AiUsageLog(IServiceScopeFactory scopes, IConfiguration config, ILogger<AiUsageLog> logger)
{
    private double Price(string key, double fallback) => config.GetValue($"Pricing:{key}", fallback);

    /// <summary>Coût d'un appel texte (le raisonnement interne est facturé comme de la sortie).</summary>
    public double TextCost(int input, int output, int thinking) =>
        (input * Price("TextInput", 0.30) + (output + thinking) * Price("TextOutput", 2.50)) / 1_000_000;

    public double TtsCost(int textInput, int audioOutput) =>
        (textInput * Price("TtsInput", 1.00) + audioOutput * Price("TtsAudioOutput", 20.00)) / 1_000_000;

    public double LiveCost(long prompt, long audioPrompt, long response, long audioResponse) =>
        (audioPrompt * Price("LiveAudioInput", 3.00) + (prompt - audioPrompt) * Price("LiveTextInput", 0.75)
         + audioResponse * Price("LiveAudioOutput", 12.00) + (response - audioResponse) * Price("LiveTextOutput", 4.50)) / 1_000_000;

    public void Record(AiUsage usage)
    {
        logger.LogInformation("Usage {Action} ({Model}) : entrée {In}, sortie {Out}, raisonnement {Thinking}, coût {Cost:F5} $",
            usage.Action, usage.Model, usage.InputTokens, usage.OutputTokens, usage.ThinkingTokens, usage.CostUsd);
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
