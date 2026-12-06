using System.Text.Json;
using CoachLangues.Api.Services.Providers;

namespace CoachLangues.Api.Services;

/// <summary>
/// Transcription de la voix de l'apprenant, faite côté serveur pour fonctionner pareil dans tous les navigateurs.
/// Les moteurs sont essayés dans l'ordre de « Providers:Stt » (par défaut : Whisper, puis le modèle de conversation
/// en secours, si Whisper n'est pas configuré, est indisponible ou a atteint son quota). Un moteur dont le quota est
/// atteint passe en dernier.
/// </summary>
public class SpeechTranscriber(IEnumerable<ISpeechToText> engines, ProviderSettings providers, QuotaGuard quotas, ILogger<SpeechTranscriber> logger)
{
    public const string HttpClientName = WhisperSpeechToText.HttpClientName;

    /// <param name="context">Dernière réplique entendue : aide Whisper à reconnaître les mots attendus.</param>
    public async Task<string> TranscribeAsync(byte[] audio, string mimeType, string language, string? context, CancellationToken ct)
    {
        var byName = engines.ToDictionary(e => e.Name);
        var available = providers.Stt
            .Select(name => byName.GetValueOrDefault(name))
            .Where(e => e is not null && e.IsConfigured && providers.Account(providers.AccountOf(e.Name)).Enabled)
            .Select(e => e!);
        // Un moteur dont le quota est atteint passe après les autres.
        var ordered = await quotas.OrderAsync(available, e => providers.AccountOf(e.Name), ct);

        for (var i = 0; i < ordered.Count; i++)
        {
            var engine = ordered[i];
            if (!engine.Reads(mimeType)) continue;
            // Le dernier moteur de la liste n'a plus de relais : ses erreurs remontent telles quelles.
            if (i == ordered.Count - 1) return await engine.TranscribeAsync(audio, mimeType, language, context, ct);
            try
            {
                return await engine.TranscribeAsync(audio, mimeType, language, context, ct);
            }
            catch (Exception ex) when (ex is HttpRequestException or TaskCanceledException or JsonException && !ct.IsCancellationRequested)
            {
                logger.LogWarning("Transcription « {Engine} » indisponible ({Error}) : passage au moteur suivant", engine.Name, ex.Message);
                if (ex is HttpRequestException { StatusCode: System.Net.HttpStatusCode.TooManyRequests })
                    quotas.MarkRateLimited(providers.AccountOf(engine.Name));
            }
        }
        // Aucun moteur disponible ne lit ce format : le navigateur renvoie l'audio en WAV.
        throw new UnsupportedAudioFormatException();
    }
}

/// <summary>Le moteur de secours ne lit pas ce format : le navigateur doit renvoyer l'audio en WAV.</summary>
public class UnsupportedAudioFormatException : Exception;
