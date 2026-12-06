using System.Net.Http.Headers;
using System.Text.Json;
using CoachLangues.Api.Data;

namespace CoachLangues.Api.Services.Providers;

/// <summary>
/// Un moteur de transcription (reconnaissance vocale). Le métier passe par <see cref="SpeechTranscriber"/>, qui
/// essaie les moteurs dans l'ordre de « Providers:Stt » ; un moteur qui échoue lève une exception réseau ou JSON.
/// </summary>
public interface ISpeechToText
{
    /// <summary>Nom utilisé dans la configuration (« whisper », « chat-model »).</summary>
    string Name { get; }

    /// <summary>Le moteur est configuré (clé présente).</summary>
    bool IsConfigured { get; }

    /// <summary>Le moteur sait lire ce format audio.</summary>
    bool Reads(string mimeType);

    /// <param name="context">Dernière réplique entendue : aide à reconnaître les mots attendus.</param>
    Task<string> TranscribeAsync(byte[] audio, string mimeType, string language, string? context, CancellationToken ct);
}

/// <summary>Whisper par une API compatible OpenAI (Groq par défaut) : rapide et spécialisé dans la transcription.</summary>
public class WhisperSpeechToText(IHttpClientFactory http, IConfiguration config, AiUsageLog usageLog) : ISpeechToText
{
    public const string HttpClientName = "whisper";

    public string Name => "whisper";

    private string? ApiKey => string.IsNullOrWhiteSpace(config["Speech:WhisperApiKey"]) ? null : config["Speech:WhisperApiKey"]!.Trim();
    private string Model => config["Speech:WhisperModel"] ?? "whisper-large-v3-turbo";

    public bool IsConfigured => ApiKey is not null;

    public bool Reads(string mimeType) => true;

    // Phrases que Whisper invente parfois sur un enregistrement vide ou du bruit.
    private static readonly string[] SilenceArtifacts =
    [
        "thank you.", "thanks for watching!", "thank you for watching.", "you", "merci.", "sous-titrage st' 501",
        "sous-titres réalisés par la communauté d'amara.org",
    ];

    public async Task<string> TranscribeAsync(byte[] audio, string mimeType, string language, string? context, CancellationToken ct)
    {
        using var form = new MultipartFormDataContent();
        var file = new ByteArrayContent(audio);
        file.Headers.ContentType = new MediaTypeHeaderValue(mimeType);
        form.Add(file, "file", "audio" + Extension(mimeType));
        form.Add(new StringContent(Model), "model");
        form.Add(new StringContent(language), "language");      // langue apprise : meilleure précision
        form.Add(new StringContent("verbose_json"), "response_format"); // donne aussi la durée de l'audio (quotas, coût)
        form.Add(new StringContent("0"), "temperature");
        // Contexte de la conversation, pour l'orthographe des mots attendus ; ce que dit l'apprenant reste mot pour mot.
        if (!string.IsNullOrWhiteSpace(context)) form.Add(new StringContent(context.Trim()), "prompt");

        using var req = new HttpRequestMessage(HttpMethod.Post, "audio/transcriptions") { Content = form };
        req.Headers.Authorization = new AuthenticationHeaderValue("Bearer", ApiKey);
        using var res = await http.CreateClient(HttpClientName).SendAsync(req, ct);
        if (!res.IsSuccessStatusCode)
            throw new HttpRequestException($"statut {(int)res.StatusCode}", null, res.StatusCode);

        using var doc = await JsonDocument.ParseAsync(await res.Content.ReadAsStreamAsync(ct), cancellationToken: ct);
        var text = doc.RootElement.TryGetProperty("text", out var t) ? (t.GetString() ?? "").Trim() : "";
        var seconds = doc.RootElement.TryGetProperty("duration", out var d) && d.TryGetDouble(out var s) ? s : 0;
        usageLog.Record(new AiUsage
        {
            Action = "transcription", Model = Model, Provider = ProviderSettings.WhisperAccount,
            AudioSeconds = seconds, CostUsd = usageLog.WhisperCost(seconds),
        });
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

/// <summary>Le modèle de conversation (Gemini ou Claude) utilisé comme moteur de transcription de secours.</summary>
public class ChatModelSpeechToText(ICoachAiService ai) : ISpeechToText
{
    /// <summary>Formats compressés que le modèle de conversation ne lit pas (le navigateur renvoie alors du WAV).</summary>
    private static readonly HashSet<string> Unreadable = ["audio/webm", "audio/mp4"];

    public string Name => "chat-model";

    public bool IsConfigured => true;

    public bool Reads(string mimeType) => !Unreadable.Contains(mimeType);

    public Task<string> TranscribeAsync(byte[] audio, string mimeType, string language, string? context, CancellationToken ct) =>
        ai.TranscribeAsync(audio, mimeType, language, ct);
}
