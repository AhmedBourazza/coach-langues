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
/// Les moteurs de voix sont essayés dans l'ordre de « Providers:Tts » (par défaut la voix Gemini seule) ; un moteur
/// dont le quota est atteint passe en dernier.
/// Renvoie null si le service est indisponible : le navigateur lit alors avec sa propre voix.
/// </summary>
public class SpeechSynthesizer(IEnumerable<ITextToSpeech> engines, ProviderSettings providers, QuotaGuard quotas, IMemoryCache cache, AppDbContext db, IConfiguration config, ILogger<SpeechSynthesizer> logger)
{
    public const string HttpClientName = GeminiTextToSpeech.HttpClientName;
    public const int MaxChars = 400;

    private int MaxStoredClips => config.GetValue("Tts:MaxStoredClips", 1500);

    /// <summary>Les moteurs choisis, configurés ou non (leurs phrases déjà gardées restent lisibles), dans l'ordre.</summary>
    private List<ITextToSpeech> Chain =>
        providers.TtsChain.Select(name => engines.FirstOrDefault(e => e.Name == name)).OfType<ITextToSpeech>().ToList();

    /// <summary>Moteurs configurés, activés, et pas en pause après un refus « trop de requêtes ».</summary>
    private IEnumerable<ITextToSpeech> Usable() =>
        Chain.Where(e => e.IsConfigured && providers.Account(providers.AccountOf(e.Name)).Enabled && !quotas.IsPaused(e.Name));

    /// <summary>Audio déjà prêt (mémoire puis base), sans rien générer ; null s'il faut le générer.</summary>
    public async Task<byte[]?> CachedAsync(string text, string language, CancellationToken ct)
    {
        var keys = Chain.Select(engine => Key(engine, text.Trim(), language)).Distinct().ToList();
        if (keys.Count == 0) return null;
        foreach (var k in keys)
            if (cache.TryGetValue(k, out byte[]? cached)) return cached;
        var clips = await db.TtsClips.Where(c => keys.Contains(c.Key)).ToListAsync(ct);
        // La voix du moteur principal d'abord, celle d'un relais ensuite.
        var clip = keys.Select(k => clips.FirstOrDefault(c => c.Key == k)).FirstOrDefault(c => c is not null);
        if (clip is null) return null;
        var key = clip.Key;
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
        Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes($"{engine.CacheTag(language)}|{language}|{(GeminiTextToSpeech.IsShort(text) ? "lang|" : "")}{text}")));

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
        var usable = Usable();
        var ordered = await quotas.OrderAsync(usable, e => providers.AccountOf(e.Name), ct);
        if (ordered.Count == 0) return null;
        var key = Key(ordered[0], text, language); // demandes simultanées regroupées sur la voix du premier moteur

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
            return await GenerateAsync(ordered, text, language, ct);
        }
        try
        {
            var wav = await GenerateAsync(ordered, text, language, ct);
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

    /// <summary>
    /// Voix d'une phrase d'appel, sans la garder (répliques uniques, inutile de les stocker), avec la même chaîne de
    /// moteurs et les mêmes quotas : PCM 16 bits mono à 24 kHz, par morceaux dès qu'ils sont prêts quand le moteur sait
    /// lire en flux, sinon en un seul morceau. Aucun morceau si aucune voix n'est disponible.
    /// </summary>
    public async IAsyncEnumerable<byte[]> SpeakStreamAsync(string text, string language,
        [System.Runtime.CompilerServices.EnumeratorCancellation] CancellationToken ct)
    {
        text = text.Trim();
        if (text.Length == 0 || text.Length > MaxChars) yield break;
        foreach (var engine in await quotas.OrderAsync(Usable(), e => providers.AccountOf(e.Name), ct))
        {
            if (engine is IStreamingTextToSpeech streaming && streaming.CanStream(language))
            {
                var any = false;
                await foreach (var chunk in streaming.StreamAsync(text, language, ct))
                {
                    any = true;
                    yield return chunk;
                }
                if (any) yield break;
            }
            if (await engine.SynthesizeAsync(text, language, ct) is { } wav && Live.Pcm.To24k(wav) is { Length: > 0 } pcm)
            {
                yield return pcm;
                yield break;
            }
            logger.LogInformation("Voix « {Engine} » indisponible : moteur suivant", engine.Name);
        }
    }

    /// <summary>Essaie les moteurs dans l'ordre ; l'audio est gardé sous la clé de la voix qui l'a produit.</summary>
    private async Task<byte[]?> GenerateAsync(IReadOnlyList<ITextToSpeech> ordered, string text, string language, CancellationToken ct)
    {
        foreach (var engine in ordered)
        {
            var wav = await engine.SynthesizeAsync(text, language, ct);
            if (wav is null)
            {
                if (ordered.Count > 1) logger.LogInformation("Voix « {Engine} » indisponible : moteur suivant", engine.Name);
                continue;
            }
            var key = Key(engine, text, language);
            Remember(key, wav);
            await StoreAsync(key, wav);
            return wav;
        }
        return null;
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
