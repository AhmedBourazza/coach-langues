using System.Security.Cryptography;
using System.Text;
using CoachLangues.Api.Data;
using CoachLangues.Api.Services.Providers;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Caching.Memory;

namespace CoachLangues.Api.Services;

/// <summary>
/// Lecture à voix haute des répliques et des phrases des jeux, avec une voix naturelle.
/// Chaque phrase n'est générée qu'une fois : l'audio est gardé en mémoire et réutilisé.
/// Le moteur de voix est choisi par « Providers:Tts:Use » (par défaut la voix Gemini).
/// Renvoie null si le service est indisponible : le navigateur lit alors avec sa propre voix.
/// </summary>
public class SpeechSynthesizer(IEnumerable<ITextToSpeech> engines, ProviderSettings providers, IMemoryCache cache, AppDbContext db, IConfiguration config, ILogger<SpeechSynthesizer> logger)
{
    public const string HttpClientName = GeminiTextToSpeech.HttpClientName;
    public const int MaxChars = 400;

    private int MaxStoredClips => config.GetValue("Tts:MaxStoredClips", 1500);

    /// <summary>Le moteur choisi, configuré ou non (ses phrases déjà gardées restent lisibles) ; null si aucune voix.</summary>
    private ITextToSpeech? Engine => engines.FirstOrDefault(e => e.Name == providers.Tts);

    /// <summary>Audio déjà prêt (mémoire puis base), sans rien générer ; null s'il faut le générer.</summary>
    public async Task<byte[]?> CachedAsync(string text, string language, CancellationToken ct)
    {
        if (Engine is not { } engine) return null;
        var key = Key(engine, text.Trim(), language);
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
    private static string Key(ITextToSpeech engine, string text, string language) =>
        Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes($"{engine.CacheTag}|{language}|{(GeminiTextToSpeech.IsShort(text) ? "lang|" : "")}{text}")));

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
        if (text.Length == 0 || text.Length > MaxChars) return null;
        if (Engine is not { IsConfigured: true } engine || !providers.Account(providers.AccountOf(engine.Name)).Enabled) return null;
        var key = Key(engine, text, language);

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
            return await GenerateAsync(engine, text, language, key, ct);
        }
        try
        {
            var wav = await GenerateAsync(engine, text, language, key, ct);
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

    private async Task<byte[]?> GenerateAsync(ITextToSpeech engine, string text, string language, string key, CancellationToken ct)
    {
        var wav = await engine.SynthesizeAsync(text, language, ct);
        if (wav is null) return null;
        Remember(key, wav);
        await StoreAsync(key, wav);
        return wav;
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
}
