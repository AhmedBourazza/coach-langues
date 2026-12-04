using System.Net.Http.Headers;
using System.Text.Json;

namespace CoachLangues.Api.Services;

/// <summary>
/// Transcription de la voix de l'apprenant, faite côté serveur pour fonctionner pareil dans tous les navigateurs.
/// Moteur principal : Whisper (API compatible OpenAI, par défaut Groq), rapide et spécialisé dans la transcription.
/// Secours : le modèle de conversation, si Whisper n'est pas configuré, est indisponible ou a atteint son quota.
/// </summary>
public class SpeechTranscriber(IHttpClientFactory http, ICoachAiService ai, IConfiguration config, ILogger<SpeechTranscriber> logger)
{
    public const string HttpClientName = "whisper";

    private string? ApiKey => string.IsNullOrWhiteSpace(config["Speech:WhisperApiKey"]) ? null : config["Speech:WhisperApiKey"]!.Trim();
    private string Model => config["Speech:WhisperModel"] ?? "whisper-large-v3-turbo";

    // Phrases que Whisper invente parfois sur un enregistrement vide ou du bruit.
    private static readonly string[] SilenceArtifacts =
    [
        "thank you.", "thanks for watching!", "thank you for watching.", "you", "merci.", "sous-titrage st' 501",
        "sous-titres réalisés par la communauté d'amara.org",
    ];

    /// <summary>Formats compressés que seul Whisper lit (le moteur de secours demande alors du WAV).</summary>
    private static readonly HashSet<string> WhisperOnly = ["audio/webm", "audio/mp4"];

    /// <param name="context">Dernière réplique entendue : aide Whisper à reconnaître les mots attendus.</param>
    public async Task<string> TranscribeAsync(byte[] audio, string mimeType, string language, string? context, CancellationToken ct)
    {
        if (ApiKey is { } key)
        {
            try
            {
                return await WhisperAsync(key, audio, mimeType, language, context, ct);
            }
            catch (Exception ex) when (ex is HttpRequestException or TaskCanceledException or JsonException && !ct.IsCancellationRequested)
            {
                logger.LogWarning("Transcription principale indisponible ({Error}) : passage au moteur de secours", ex.Message);
            }
        }
        if (WhisperOnly.Contains(mimeType)) throw new UnsupportedAudioFormatException();
        return await ai.TranscribeAsync(audio, mimeType, language, ct);
    }

    private async Task<string> WhisperAsync(string key, byte[] audio, string mimeType, string language, string? context, CancellationToken ct)
    {
        using var form = new MultipartFormDataContent();
        var file = new ByteArrayContent(audio);
        file.Headers.ContentType = new MediaTypeHeaderValue(mimeType);
        form.Add(file, "file", "audio" + Extension(mimeType));
        form.Add(new StringContent(Model), "model");
        form.Add(new StringContent(language), "language");      // langue apprise : meilleure précision
        form.Add(new StringContent("json"), "response_format");
        form.Add(new StringContent("0"), "temperature");
        // Contexte de la conversation, pour l'orthographe des mots attendus ; ce que dit l'apprenant reste mot pour mot.
        if (!string.IsNullOrWhiteSpace(context)) form.Add(new StringContent(context.Trim()), "prompt");

        using var req = new HttpRequestMessage(HttpMethod.Post, "audio/transcriptions") { Content = form };
        req.Headers.Authorization = new AuthenticationHeaderValue("Bearer", key);
        using var res = await http.CreateClient(HttpClientName).SendAsync(req, ct);
        if (!res.IsSuccessStatusCode)
            throw new HttpRequestException($"statut {(int)res.StatusCode}");

        using var doc = await JsonDocument.ParseAsync(await res.Content.ReadAsStreamAsync(ct), cancellationToken: ct);
        var text = doc.RootElement.TryGetProperty("text", out var t) ? (t.GetString() ?? "").Trim() : "";
        return SilenceArtifacts.Contains(text.ToLowerInvariant()) ? "" : text;
    }

    private static string Extension(string mimeType) => mimeType switch
    {
        "audio/ogg" => ".ogg",
        "audio/flac" => ".flac",
        "audio/mpeg" => ".mp3",
        "audio/webm" => ".webm",
        "audio/mp4" => ".m4a",
        _ => ".wav",
    };
}

/// <summary>Le moteur de secours ne lit pas ce format : le navigateur doit renvoyer l'audio en WAV.</summary>
public class UnsupportedAudioFormatException : Exception;
