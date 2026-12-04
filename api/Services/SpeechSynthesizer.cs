using System.Buffers.Binary;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using Microsoft.Extensions.Caching.Memory;

namespace CoachLangues.Api.Services;

/// <summary>
/// Lecture à voix haute des répliques et des phrases des jeux, avec une voix naturelle.
/// Chaque phrase n'est générée qu'une fois : l'audio est gardé en mémoire et réutilisé.
/// Renvoie null si le service est indisponible : le navigateur lit alors avec sa propre voix.
/// </summary>
public class SpeechSynthesizer(IHttpClientFactory http, IMemoryCache cache, IConfiguration config, ILogger<SpeechSynthesizer> logger)
{
    public const string HttpClientName = "tts";
    public const int MaxChars = 400;
    private const int SampleRate = 24000; // PCM 16 bits mono renvoyé par le modèle

    private string? ApiKey => config["Gemini:ApiKey"] ?? Environment.GetEnvironmentVariable("GEMINI_API_KEY");
    private string Model => config["Gemini:TtsModel"] ?? "gemini-3.1-flash-tts-preview";
    private string Voice => config["Gemini:TtsVoice"] ?? config["Gemini:LiveVoice"] ?? "Kore";

    public async Task<byte[]?> SynthesizeAsync(string text, string language, CancellationToken ct)
    {
        text = text.Trim();
        if (text.Length == 0 || text.Length > MaxChars || string.IsNullOrEmpty(ApiKey)) return null;

        var key = "tts:" + Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes($"{Model}|{Voice}|{language}|{text}")));
        if (cache.TryGetValue(key, out byte[]? cached)) return cached;

        try
        {
            var body = new JsonObject
            {
                ["contents"] = new JsonArray { new JsonObject { ["parts"] = new JsonArray { new JsonObject { ["text"] = text } } } },
                ["generationConfig"] = new JsonObject
                {
                    ["responseModalities"] = new JsonArray { "AUDIO" },
                    ["speechConfig"] = new JsonObject
                    {
                        ["voiceConfig"] = new JsonObject { ["prebuiltVoiceConfig"] = new JsonObject { ["voiceName"] = Voice } },
                    },
                },
            };
            using var req = new HttpRequestMessage(HttpMethod.Post, $"v1beta/models/{Model}:generateContent") { Content = JsonContent.Create(body) };
            req.Headers.Add("x-goog-api-key", ApiKey);
            using var res = await http.CreateClient(HttpClientName).SendAsync(req, ct);
            if (!res.IsSuccessStatusCode)
            {
                logger.LogWarning("Synthèse vocale indisponible (statut {Status})", (int)res.StatusCode);
                return null;
            }
            using var doc = await JsonDocument.ParseAsync(await res.Content.ReadAsStreamAsync(ct), cancellationToken: ct);
            var data = FindAudio(doc.RootElement);
            if (data is null) return null;

            var wav = Wav(Convert.FromBase64String(data));
            cache.Set(key, wav, new MemoryCacheEntryOptions { Size = wav.Length, SlidingExpiration = TimeSpan.FromDays(2) });
            return wav;
        }
        catch (Exception ex) when (ex is HttpRequestException or TaskCanceledException or JsonException or FormatException && !ct.IsCancellationRequested)
        {
            logger.LogWarning("Synthèse vocale indisponible ({Error})", ex.Message);
            return null;
        }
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
