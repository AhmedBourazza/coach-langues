using System.Buffers.Binary;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using CoachLangues.Api.Data;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Caching.Memory;

namespace CoachLangues.Api.Services;

/// <summary>
/// Lecture à voix haute des répliques et des phrases des jeux, avec une voix naturelle.
/// Chaque phrase n'est générée qu'une fois : l'audio est gardé en mémoire et réutilisé.
/// Renvoie null si le service est indisponible : le navigateur lit alors avec sa propre voix.
/// </summary>
public class SpeechSynthesizer(IHttpClientFactory http, IMemoryCache cache, AppDbContext db, AiUsageLog usageLog, IConfiguration config, ILogger<SpeechSynthesizer> logger)
{
    public const string HttpClientName = "tts";
    public const int MaxChars = 400;
    private const int SampleRate = 24000; // PCM 16 bits mono renvoyé par le modèle

    private string? ApiKey => config["Gemini:ApiKey"] ?? Environment.GetEnvironmentVariable("GEMINI_API_KEY");
    private string Model => config["Gemini:TtsModel"] ?? "gemini-3.1-flash-tts-preview";
    private string Voice => config["Gemini:TtsVoice"] ?? config["Gemini:LiveVoice"] ?? "Kore";

    private int MaxStoredClips => config.GetValue("Tts:MaxStoredClips", 1500);

    /// <summary>Audio déjà prêt (mémoire puis base), sans rien générer ; null s'il faut le générer.</summary>
    public async Task<byte[]?> CachedAsync(string text, string language, CancellationToken ct)
    {
        var key = Key(text.Trim(), language);
        if (cache.TryGetValue(key, out byte[]? cached)) return cached;
        var clip = await db.TtsClips.FirstOrDefaultAsync(c => c.Key == key, ct);
        if (clip is null) return null;
        if (clip.LastUsedAt < DateTime.UtcNow.AddHours(-12))
        {
            clip.LastUsedAt = DateTime.UtcNow;
            await db.SaveChangesAsync(ct);
        }
        Remember(key, clip.Wav);
        return clip.Wav;
    }

    // Les mots isolés ont une nouvelle clé : l'ancien enregistrement pouvait être prononcé dans une autre langue.
    private string Key(string text, string language) =>
        Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes($"{Model}|{Voice}|{language}|{(IsShort(text) ? "lang|" : "")}{text}")));

    /// <summary>Un mot ou une expression courte : sans contexte, le modèle peut le prononcer dans une autre langue
    /// (« retard » lu en anglais pour un apprenant de français). On précise alors la langue en toutes lettres.</summary>
    private static bool IsShort(string text) => text.Split(' ', StringSplitOptions.RemoveEmptyEntries).Length <= 3;

    internal static string Prompt(string text, string language) =>
        IsShort(text) ? $"Say in {CoachPrompt.LanguageName(language)}, with a native accent: {text}" : text;

    private static readonly Dictionary<string, string> Locales = new()
        { ["en"] = "en-US", ["fr"] = "fr-FR", ["es"] = "es-ES", ["de"] = "de-DE", ["ar"] = "ar-EG", ["it"] = "it-IT", ["pt"] = "pt-BR" };

    /// <summary>Passe à false si le modèle refuse le champ languageCode : on n'envoie plus que la consigne écrite.</summary>
    private static volatile bool _languageCodeAccepted = true;

    private void Remember(string key, byte[] wav) =>
        cache.Set(key, wav, new MemoryCacheEntryOptions { Size = wav.Length, SlidingExpiration = TimeSpan.FromDays(2) });

    /// <summary>
    /// Générations en cours, par clé : une même phrase demandée plusieurs fois en même temps (double clic, lecture
    /// automatique et bouton, deux joueurs sur la même partie) n'est générée qu'une fois ; les autres demandes
    /// reçoivent ce même audio, comme elles l'auraient reçu du cache une seconde plus tard.
    /// </summary>
    private static readonly System.Collections.Concurrent.ConcurrentDictionary<string, Task<byte[]?>> InFlight = new();

    /// <summary>Génère l'audio d'une phrase (à appeler après <see cref="CachedAsync"/>) et le garde en mémoire et en base.</summary>
    public async Task<byte[]?> SynthesizeAsync(string text, string language, CancellationToken ct)
    {
        text = text.Trim();
        if (text.Length == 0 || text.Length > MaxChars || string.IsNullOrEmpty(ApiKey)) return null;
        var key = Key(text, language);

        var mine = new TaskCompletionSource<byte[]?>(TaskCreationOptions.RunContinuationsAsynchronously);
        var shared = InFlight.GetOrAdd(key, mine.Task);
        if (shared != mine.Task)
        {
            // Même phrase déjà en cours de génération : on attend son résultat. Si elle échoue (ou si sa demande
            // est abandonnée), on la génère soi-même, exactement comme sans ce partage.
            try
            {
                if (await shared.WaitAsync(ct) is { } wav) return wav;
            }
            catch (Exception) when (!ct.IsCancellationRequested) { }
            return await GenerateAsync(text, language, key, ct);
        }
        try
        {
            var wav = await GenerateAsync(text, language, key, ct);
            mine.SetResult(wav);
            return wav;
        }
        catch
        {
            mine.SetResult(null); // les demandes en attente réessaient elles-mêmes
            throw;
        }
        finally
        {
            InFlight.TryRemove(new KeyValuePair<string, Task<byte[]?>>(key, mine.Task));
        }
    }

    private async Task<byte[]?> GenerateAsync(string text, string language, string key, CancellationToken ct)
    {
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
            Remember(key, wav);
            RecordUsage(doc.RootElement);
            await StoreAsync(key, wav);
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

    /// <summary>Garde l'audio en base ; de temps en temps, retire les phrases les moins récemment écoutées.</summary>
    private async Task StoreAsync(string key, byte[] wav)
    {
        try
        {
            if (!await db.TtsClips.AnyAsync(c => c.Key == key))
            {
                db.TtsClips.Add(new TtsClip { Key = key, Wav = wav });
                await db.SaveChangesAsync();
            }
            if (Random.Shared.Next(50) == 0)
            {
                var excess = await db.TtsClips.CountAsync() - MaxStoredClips;
                if (excess > 0)
                    await db.TtsClips.OrderBy(c => c.LastUsedAt).Take(excess).ExecuteDeleteAsync();
            }
        }
        catch (DbUpdateException ex) { logger.LogDebug(ex, "Audio non gardé en base"); }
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
