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
    /// Identifie la voix produite (modèle, voix) : une même phrase avec la même étiquette donne le même audio,
    /// qui peut donc être réutilisé. Fait partie de la clé des phrases gardées en base.
    /// </summary>
    string CacheTag { get; }

    /// <summary>Audio WAV de la phrase, ou null si le service est indisponible (le navigateur lit alors avec sa voix).</summary>
    Task<byte[]?> SynthesizeAsync(string text, string language, CancellationToken ct);
}

/// <summary>Voix Gemini (modèle TTS de l'API Gemini).</summary>
public class GeminiTextToSpeech(IHttpClientFactory http, AiUsageLog usageLog, IConfiguration config, ILogger<GeminiTextToSpeech> logger) : ITextToSpeech
{
    public const string HttpClientName = "tts";
    private const int SampleRate = 24000; // PCM 16 bits mono renvoyé par le modèle

    public string Name => "gemini-tts";

    private string? ApiKey => config["Gemini:ApiKey"] ?? Environment.GetEnvironmentVariable("GEMINI_API_KEY");
    private string Model => config["Gemini:TtsModel"] ?? "gemini-3.1-flash-tts-preview";
    private string Voice => config["Gemini:TtsVoice"] ?? config["Gemini:LiveVoice"] ?? "Kore";

    public bool IsConfigured => !string.IsNullOrEmpty(ApiKey);

    public string CacheTag => $"{Model}|{Voice}";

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
                return null;
            }
            using var doc = await JsonDocument.ParseAsync(await res.Content.ReadAsStreamAsync(ct), cancellationToken: ct);
            var data = FindAudio(doc.RootElement);
            if (data is null) return null;

            var wav = Wav(Convert.FromBase64String(data));
            RecordUsage(doc.RootElement);
            return wav;
        }
        catch (Exception ex) when (ex is HttpRequestException or TaskCanceledException or JsonException or FormatException && !ct.IsCancellationRequested)
        {
            logger.LogWarning("Synthèse vocale indisponible ({Error})", ex.Message);
            return null;
        }
    }

    private void RecordUsage(JsonElement root)
    {
        if (!root.TryGetProperty("usageMetadata", out var u)) return;
        int Count(string name) => u.TryGetProperty(name, out var v) && v.TryGetInt32(out var n) ? n : 0;
        int input = Count("promptTokenCount"), output = Count("candidatesTokenCount");
        usageLog.Record(new AiUsage
        {
            Action = "tts", Model = Model, InputTokens = input, OutputTokens = output, AudioOutputTokens = output,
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
