using System.Buffers.Binary;
using System.Text.Json;
using System.Text.Json.Nodes;
using CoachLangues.Api.Data;

namespace CoachLangues.Api.Services.Providers;

/// <summary>
/// Un moteur de voix naturelle. Le métier passe par <see cref="SpeechSynthesizer"/>, qui garde chaque phrase générée
/// (mémoire et base) et ne la génère qu'une fois.
/// </summary>
public interface ITextToSpeech
{
    /// <summary>Nom utilisé dans la configuration (« gemini-tts »).</summary>
    string Name { get; }

    /// <summary>Le moteur est configuré (clé présente).</summary>
    bool IsConfigured { get; }

    /// <summary>
    /// Identifie la voix produite pour cette langue (modèle, voix) : une même phrase avec la même étiquette donne le
    /// même audio, qui peut donc être réutilisé. Fait partie de la clé des phrases gardées en base.
    /// </summary>
    string CacheTag(string language);

    /// <summary>Audio WAV de la phrase, ou null si le service est indisponible (le navigateur lit alors avec sa voix).</summary>
    Task<byte[]?> SynthesizeAsync(string text, string language, CancellationToken ct);
}

/// <summary>Voix Gemini (modèle TTS de l'API Gemini).</summary>
/// <remarks>Un refus « trop de requêtes » met ce moteur en pause une minute (pas le compte Gemini : la conversation a
/// ses propres limites).</remarks>
public class GeminiTextToSpeech(IHttpClientFactory http, AiUsageLog usageLog, IConfiguration config, ILogger<GeminiTextToSpeech> logger, QuotaGuard? quotas = null) : ITextToSpeech
{
    public const string HttpClientName = "tts";
    private const int SampleRate = 24000; // PCM 16 bits mono renvoyé par le modèle

    public string Name => "gemini-tts";

    private string? ApiKey => config["Gemini:ApiKey"] ?? Environment.GetEnvironmentVariable("GEMINI_API_KEY");
    private string Model => config["Gemini:TtsModel"] ?? "gemini-3.1-flash-tts-preview";
    private string Voice => config["Gemini:TtsVoice"] ?? config["Gemini:LiveVoice"] ?? "Kore";

    public bool IsConfigured => !string.IsNullOrEmpty(ApiKey);

    public string CacheTag(string language) => $"{Model}|{Voice}";

    /// <summary>Un mot ou une expression courte : sans contexte, le modèle peut le prononcer dans une autre langue
    /// (« retard » lu en anglais pour un apprenant de français). On précise alors la langue en toutes lettres.</summary>
    internal static bool IsShort(string text) => text.Split(' ', StringSplitOptions.RemoveEmptyEntries).Length <= 3;

    internal static string Prompt(string text, string language) =>
        IsShort(text) ? $"Say in {CoachPrompt.LanguageName(language)}, with a native accent: {text}" : text;

    private static readonly Dictionary<string, string> Locales = new()
        { ["en"] = "en-US", ["fr"] = "fr-FR", ["es"] = "es-ES", ["de"] = "de-DE", ["ar"] = "ar-EG", ["it"] = "it-IT", ["pt"] = "pt-BR" };

    /// <summary>Passe à false si le modèle refuse le champ languageCode : on n'envoie plus que la consigne écrite.</summary>
    private static volatile bool _languageCodeAccepted = true;

    public async Task<byte[]?> SynthesizeAsync(string text, string language, CancellationToken ct)
    {
        if (!IsConfigured) return null;
        try
        {
            JsonObject Body(bool withLanguageCode)
            {
                var speech = new JsonObject
                {
                    ["voiceConfig"] = new JsonObject { ["prebuiltVoiceConfig"] = new JsonObject { ["voiceName"] = Voice } },
                };
                if (withLanguageCode && Locales.TryGetValue(language, out var locale)) speech["languageCode"] = locale;
                return new JsonObject
                {
                    ["contents"] = new JsonArray { new JsonObject { ["parts"] = new JsonArray { new JsonObject { ["text"] = Prompt(text, language) } } } },
                    ["generationConfig"] = new JsonObject { ["responseModalities"] = new JsonArray { "AUDIO" }, ["speechConfig"] = speech },
                };
            }
            async Task<HttpResponseMessage> Send(bool withLanguageCode)
            {
                using var req = new HttpRequestMessage(HttpMethod.Post, $"v1beta/models/{Model}:generateContent") { Content = JsonContent.Create(Body(withLanguageCode)) };
                req.Headers.Add("x-goog-api-key", ApiKey);
                return await http.CreateClient(HttpClientName).SendAsync(req, ct);
            }

            var withCode = _languageCodeAccepted;
            var res = await Send(withCode);
            if (withCode && res.StatusCode == System.Net.HttpStatusCode.BadRequest)
            {
                logger.LogWarning("Le modèle de voix refuse languageCode : seule la consigne écrite précise la langue.");
                _languageCodeAccepted = false;
                res.Dispose();
                res = await Send(false);
            }
            using var _ = res;
            if (!res.IsSuccessStatusCode)
            {
                logger.LogWarning("Synthèse vocale indisponible (statut {Status})", (int)res.StatusCode);
                if (res.StatusCode == System.Net.HttpStatusCode.TooManyRequests) quotas?.MarkRateLimited(Name);
                return null;
            }
            using var doc = await JsonDocument.ParseAsync(await res.Content.ReadAsStreamAsync(ct), cancellationToken: ct);
            var data = FindAudio(doc.RootElement);
            if (data is null) return null;

            var wav = Wav(Convert.FromBase64String(data));
            RecordUsage(doc.RootElement, text.Length);
            return wav;
        }
        catch (Exception ex) when (ex is HttpRequestException or TaskCanceledException or JsonException or FormatException && !ct.IsCancellationRequested)
        {
            logger.LogWarning("Synthèse vocale indisponible ({Error})", ex.Message);
            return null;
        }
    }

    private void RecordUsage(JsonElement root, int characters)
    {
        if (!root.TryGetProperty("usageMetadata", out var u)) return;
        int Count(string name) => u.TryGetProperty(name, out var v) && v.TryGetInt32(out var n) ? n : 0;
        int input = Count("promptTokenCount"), output = Count("candidatesTokenCount");
        usageLog.Record(new AiUsage
        {
            Action = "tts", Model = Model, Provider = ProviderSettings.GeminiAccount, Characters = characters,
            InputTokens = input, OutputTokens = output, AudioOutputTokens = output,
            CostUsd = usageLog.TtsCost(input, output),
        });
    }

    private static string? FindAudio(JsonElement root)
    {
        if (!root.TryGetProperty("candidates", out var cands) || cands.GetArrayLength() == 0) return null;
        if (!cands[0].TryGetProperty("content", out var content) || !content.TryGetProperty("parts", out var parts)) return null;
        foreach (var p in parts.EnumerateArray())
            if (p.TryGetProperty("inlineData", out var inline) && inline.TryGetProperty("data", out var d)) return d.GetString();
        return null;
    }

    /// <summary>Ajoute l'en-tête WAV au PCM brut, pour que le navigateur le lise directement.</summary>
    internal static byte[] Wav(byte[] pcm)
    {
        var wav = new byte[44 + pcm.Length];
        var s = wav.AsSpan();
        "RIFF"u8.CopyTo(s); BinaryPrimitives.WriteInt32LittleEndian(s[4..], 36 + pcm.Length);
        "WAVE"u8.CopyTo(s[8..]); "fmt "u8.CopyTo(s[12..]);
        BinaryPrimitives.WriteInt32LittleEndian(s[16..], 16);
        BinaryPrimitives.WriteInt16LittleEndian(s[20..], 1);           // PCM
        BinaryPrimitives.WriteInt16LittleEndian(s[22..], 1);           // mono
        BinaryPrimitives.WriteInt32LittleEndian(s[24..], SampleRate);
        BinaryPrimitives.WriteInt32LittleEndian(s[28..], SampleRate * 2);
        BinaryPrimitives.WriteInt16LittleEndian(s[32..], 2);
        BinaryPrimitives.WriteInt16LittleEndian(s[34..], 16);
        "data"u8.CopyTo(s[36..]); BinaryPrimitives.WriteInt32LittleEndian(s[40..], pcm.Length);
        pcm.CopyTo(s[44..]);
        return wav;
    }
}

/// <summary>
/// Voix Google Cloud Text-to-Speech (WaveNet par défaut) : palier gratuit permanent chaque mois (4 M de caractères
/// WaveNet ou Standard, 1 M Neural2 ou Chirp 3 HD), puis facturation au caractère. Voix par langue dans
/// « GoogleTts:Voices:{langue} » (nom complet, ex. « fr-FR-Wavenet-F » ou « fr-FR-Chirp3-HD-Kore »).
/// </summary>
public class GoogleCloudTextToSpeech(IHttpClientFactory http, AiUsageLog usageLog, IConfiguration config, ILogger<GoogleCloudTextToSpeech> logger, QuotaGuard? quotas = null) : ITextToSpeech
{
    public const string HttpClientName = "google-tts";
    private const int SampleRate = 24000;

    public string Name => "google-tts";

    private string? ApiKey => string.IsNullOrWhiteSpace(config["GoogleTts:ApiKey"]) ? null : config["GoogleTts:ApiKey"]!.Trim();

    public bool IsConfigured => ApiKey is not null;

    /// <summary>Voix féminines WaveNet par défaut (à confirmer au test d'écoute ; remplaçables par configuration).</summary>
    private static readonly Dictionary<string, string> DefaultVoices = new()
    {
        ["en"] = "en-US-Wavenet-F", ["fr"] = "fr-FR-Wavenet-F", ["es"] = "es-ES-Wavenet-F",
        ["de"] = "de-DE-Wavenet-G", ["ar"] = "ar-XA-Wavenet-A",
    };

    private static readonly Dictionary<string, string> Locales = new()
        { ["en"] = "en-US", ["fr"] = "fr-FR", ["es"] = "es-ES", ["de"] = "de-DE", ["ar"] = "ar-XA", ["it"] = "it-IT", ["pt"] = "pt-BR" };

    /// <summary>Nom de la voix pour cette langue, ou null : le service choisit alors sa voix par défaut.</summary>
    internal string? VoiceFor(string language) =>
        config[$"GoogleTts:Voices:{language}"] is { Length: > 0 } configured ? configured : DefaultVoices.GetValueOrDefault(language);

    public string CacheTag(string language) => $"google-tts|{VoiceFor(language) ?? Locales.GetValueOrDefault(language, language)}";

    /// <summary>Tarif payant au million de caractères selon le type de voix (tarifs officiels du 6 décembre 2026).</summary>
    public double PricePerMillion(string? voice) => voice switch
    {
        null => config.GetValue("Pricing:GoogleTts:Standard", 4.0),
        _ when voice.Contains("Chirp3-HD") || voice.Contains("Chirp-HD") => config.GetValue("Pricing:GoogleTts:Chirp3HD", 30.0),
        _ when voice.Contains("Studio") => config.GetValue("Pricing:GoogleTts:Studio", 160.0),
        _ when voice.Contains("Neural2") || voice.Contains("Polyglot") => config.GetValue("Pricing:GoogleTts:Neural2", 16.0),
        _ => config.GetValue("Pricing:GoogleTts:Wavenet", 4.0), // WaveNet et Standard
    };

    public async Task<byte[]?> SynthesizeAsync(string text, string language, CancellationToken ct)
    {
        if (!IsConfigured) return null;
        var voice = VoiceFor(language);
        // La langue de la voix choisie (ex. « fr-FR » pour « fr-FR-Wavenet-F »), sinon celle de l'apprenant.
        var locale = voice is not null && voice.Split('-') is { Length: >= 3 } parts ? $"{parts[0]}-{parts[1]}" : Locales.GetValueOrDefault(language, language);
        var voiceNode = new JsonObject { ["languageCode"] = locale };
        if (voice is not null) voiceNode["name"] = voice;
        var body = new JsonObject
        {
            ["input"] = new JsonObject { ["text"] = text },
            ["voice"] = voiceNode,
            ["audioConfig"] = new JsonObject { ["audioEncoding"] = "LINEAR16", ["sampleRateHertz"] = SampleRate },
        };
        try
        {
            using var req = new HttpRequestMessage(HttpMethod.Post, "v1/text:synthesize") { Content = JsonContent.Create(body) };
            req.Headers.Add("x-goog-api-key", ApiKey);
            using var res = await http.CreateClient(HttpClientName).SendAsync(req, ct);
            if (!res.IsSuccessStatusCode)
            {
                logger.LogWarning("Voix Google Cloud indisponible (statut {Status}, voix {Voice})", (int)res.StatusCode, voice ?? locale);
                if (res.StatusCode == System.Net.HttpStatusCode.TooManyRequests) quotas?.MarkRateLimited(Name);
                return null;
            }
            using var doc = await JsonDocument.ParseAsync(await res.Content.ReadAsStreamAsync(ct), cancellationToken: ct);
            if (!doc.RootElement.TryGetProperty("audioContent", out var content) || content.GetString() is not { Length: > 0 } data) return null;
            // LINEAR16 : le service renvoie déjà un WAV (en-tête compris).
            var wav = Convert.FromBase64String(data);
            usageLog.Record(new AiUsage
            {
                Action = "tts", Model = voice ?? $"{locale}-default", Provider = ProviderSettings.GoogleTtsAccount,
                Characters = text.Length, CostUsd = usageLog.CharacterCost(text.Length, PricePerMillion(voice)),
            });
            return wav;
        }
        catch (Exception ex) when (ex is HttpRequestException or TaskCanceledException or JsonException or FormatException && !ct.IsCancellationRequested)
        {
            logger.LogWarning("Voix Google Cloud indisponible ({Error})", ex.Message);
            return null;
        }
    }
}
