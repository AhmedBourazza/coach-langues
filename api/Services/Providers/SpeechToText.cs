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

    /// <summary>Nom que Whisper donne à chaque langue du site (« English », parfois « english » ou « en »).</summary>
    private static readonly Dictionary<string, string> LanguageNames = new(StringComparer.OrdinalIgnoreCase)
    {
        ["en"] = "english", ["fr"] = "french", ["es"] = "spanish", ["de"] = "german", ["it"] = "italian",
        ["pt"] = "portuguese", ["nl"] = "dutch", ["ar"] = "arabic",
    };

    /// <summary>Confiance moyenne (log-probabilité) sous laquelle une écoute sans contexte est jugée douteuse (bruit, accent).</summary>
    private const double MinConfidence = -0.7;

    /// <summary>
    /// Transcrit mot pour mot ce que l'apprenant a dit, dans la langue où il l'a dit. La langue apprise n'est jamais
    /// imposée : Whisper TRADUIT alors une phrase dite dans une autre langue (« Je voudrais un café » devenait
    /// « I would like a coffee », et une réponse en français passait pour de l'anglais). Il détecte donc la langue :
    /// - langue apprise (le cas courant) : une seule demande, avec le contexte pour l'orthographe des mots attendus ;
    /// - autre langue : le contexte, écrit dans la langue apprise, pousse aussi à traduire ; on réécoute sans lui.
    ///   Si c'est vraiment une autre langue (mots-outils, alphabet) et que l'écoute est sûre, on garde ces mots-là ;
    ///   sinon c'est la langue apprise mal reconnue (accent) : on la transcrit dans la langue apprise, comme avant.
    /// </summary>
    public async Task<string> TranscribeAsync(byte[] audio, string mimeType, string language, string? context, CancellationToken ct)
    {
        context = string.IsNullOrWhiteSpace(context) ? null : context.Trim();
        var heard = await RequestAsync(audio, mimeType, null, context, ct);
        if (heard.Language is null || SameLanguage(heard.Language, language)) return Clean(heard.Text);

        var asSaid = context is null ? heard : await RequestAsync(audio, mimeType, null, null, ct);
        var check = LanguageGuard.Check(asSaid.Text, language);
        if (check.Verdict == LanguageVerdict.Target || (check.Rejected && asSaid.Confidence >= MinConfidence))
            return Clean(asSaid.Text);
        return Clean((await RequestAsync(audio, mimeType, language, context, ct)).Text);
    }

    private static bool SameLanguage(string detected, string code) =>
        detected.Equals(code, StringComparison.OrdinalIgnoreCase)
        || (LanguageNames.TryGetValue(code, out var name) && detected.Equals(name, StringComparison.OrdinalIgnoreCase));

    private static string Clean(string text) => SilenceArtifacts.Contains(text.ToLowerInvariant()) ? "" : text;

    /// <summary>Ce que Whisper a entendu : texte, langue détectée (null si non renvoyée) et confiance moyenne.</summary>
    private sealed record Heard(string Text, string? Language, double Confidence);

    /// <param name="language">Langue imposée (null : détectée par Whisper).</param>
    /// <param name="prompt">Contexte de la conversation (null : aucun).</param>
    private async Task<Heard> RequestAsync(byte[] audio, string mimeType, string? language, string? prompt, CancellationToken ct)
    {
        using var form = new MultipartFormDataContent();
        var file = new ByteArrayContent(audio);
        file.Headers.ContentType = new MediaTypeHeaderValue(mimeType);
        form.Add(file, "file", "audio" + Extension(mimeType));
        form.Add(new StringContent(Model), "model");
        if (language is not null) form.Add(new StringContent(language), "language");
        form.Add(new StringContent("verbose_json"), "response_format"); // langue détectée, confiance et durée (quotas, coût)
        form.Add(new StringContent("0"), "temperature");
        if (prompt is not null) form.Add(new StringContent(prompt), "prompt");

        using var req = new HttpRequestMessage(HttpMethod.Post, "audio/transcriptions") { Content = form };
        req.Headers.Authorization = new AuthenticationHeaderValue("Bearer", ApiKey);
        using var res = await http.CreateClient(HttpClientName).SendAsync(req, ct);
        if (!res.IsSuccessStatusCode)
            throw new HttpRequestException($"statut {(int)res.StatusCode}", null, res.StatusCode);

        using var doc = await JsonDocument.ParseAsync(await res.Content.ReadAsStreamAsync(ct), cancellationToken: ct);
        var root = doc.RootElement;
        var text = root.TryGetProperty("text", out var t) ? (t.GetString() ?? "").Trim() : "";
        var seconds = root.TryGetProperty("duration", out var d) && d.TryGetDouble(out var s) ? s : 0;
        var detected = root.TryGetProperty("language", out var l) && l.ValueKind == JsonValueKind.String ? l.GetString() : null;
        var confidences = root.TryGetProperty("segments", out var segs) && segs.ValueKind == JsonValueKind.Array
            ? segs.EnumerateArray().Select(x => x.TryGetProperty("avg_logprob", out var p) && p.TryGetDouble(out var v) ? v : 0).ToList()
            : [];
        usageLog.Record(new AiUsage
        {
            Action = "transcription", Model = Model, Provider = ProviderSettings.WhisperAccount,
            AudioSeconds = seconds, CostUsd = usageLog.WhisperCost(seconds),
        });
        return new Heard(text, string.IsNullOrWhiteSpace(detected) ? null : detected, confidences.Count > 0 ? confidences.Average() : 0);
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
