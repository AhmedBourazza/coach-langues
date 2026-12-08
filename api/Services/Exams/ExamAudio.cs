using System.Collections.Concurrent;
using System.Security.Cryptography;
using System.Text;
using CoachLangues.Api.Data;
using CoachLangues.Api.Services.Providers;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Caching.Memory;

namespace CoachLangues.Api.Services.Exams;

/// <summary>Une voix d'examen : variante d'anglais, voix Chirp 3 HD / Gemini du même nom, accent écrit en toutes lettres.</summary>
public record ExamVoice(string Code, string Locale, string Name, bool Female, string Accent);

/// <summary>Un passage lu d'une question d'écoute (une phrase de la Part 1, la question de la Part 2, une réplique…).</summary>
public record AudioSegment(string Voice, string Text);

public record ExamClip(byte[] Data, string ContentType);

/// <summary>
/// Audio des questions d'écoute. [ETS] Le test fait entendre plusieurs variétés d'anglais (le guide ne cite pas de
/// liste) : l'application alterne des voix américaines, britanniques et australiennes (pas de voix canadienne
/// disponible chez Google : les voix nord-américaines sont américaines).
/// Chaque passage est synthétisé une fois pour tout le site (MP3 Google, sinon WAV Gemini) et gardé en base : les
/// questions écrites à la main ne coûtent qu'une fois, quel que soit le nombre d'apprenants. Sans voix disponible, le
/// navigateur lit le texte avec sa propre voix (même accent si possible).
/// </summary>
public class ExamAudio(IEnumerable<ITextToSpeech> engines, ProviderSettings providers, QuotaGuard quotas, AppDbContext db, IMemoryCache cache,
    IConfiguration config, ILogger<ExamAudio> logger)
{
    public static readonly IReadOnlyDictionary<string, ExamVoice> Voices = new Dictionary<string, ExamVoice>
    {
        ["us-w"] = new("us-w", "en-US", "Aoede", true, "American"),
        ["us-m"] = new("us-m", "en-US", "Charon", false, "American"),
        ["gb-w"] = new("gb-w", "en-GB", "Leda", true, "British"),
        ["gb-m"] = new("gb-m", "en-GB", "Orus", false, "British"),
        ["au-w"] = new("au-w", "en-AU", "Kore", true, "Australian"),
        ["au-m"] = new("au-m", "en-AU", "Puck", false, "Australian"),
        ["us-w2"] = new("us-w2", "en-US", "Despina", true, "American"),
        ["us-m2"] = new("us-m2", "en-US", "Fenrir", false, "American"),
        ["gb-w2"] = new("gb-w2", "en-GB", "Erinome", true, "British"),
        ["gb-m2"] = new("gb-m2", "en-GB", "Iapetus", false, "British"),
        ["au-w2"] = new("au-w2", "en-AU", "Gacrux", true, "Australian"),
        ["au-m2"] = new("au-m2", "en-AU", "Achird", false, "Australian"),
    };

    private static string Letter(int index) => ((char)('A' + index)).ToString();

    /// <summary>
    /// Ce qu'on entend, dans l'ordre. Part 1 : les 4 phrases (A à D) ; Part 2 : la question puis les 3 réponses, par
    /// une autre voix ; Parts 3 et 4 : les répliques (les questions sont imprimées).
    /// </summary>
    public static IReadOnlyList<AudioSegment> Segments(ExamItem item) => item.Part switch
    {
        1 => item.Questions[0].Options.Select((o, i) => new AudioSegment(item.Voice!, $"{Letter(i)}. {o}")).ToList(),
        2 => [new AudioSegment(item.Lines![0].Voice, item.Lines[0].Text),
              .. item.Questions[0].Options.Select((o, i) => new AudioSegment(item.Voice!, $"{Letter(i)}. {o}"))],
        3 or 4 => item.Lines!.Select(l => new AudioSegment(l.Voice, l.Text)).ToList(),
        _ => [],
    };

    /// <summary>Nom complet de la voix Google (remplaçable par « Exams:Voices:{code} »).</summary>
    public string GoogleVoice(ExamVoice voice) =>
        config[$"Exams:Voices:{voice.Code}"] is { Length: > 0 } configured ? configured : $"{voice.Locale}-Chirp3-HD-{voice.Name}";

    private static string Key(AudioSegment segment) =>
        Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes($"exam|{segment.Voice}|{segment.Text.Trim()}")));

    private static readonly ConcurrentDictionary<string, Task<ExamClip?>> InFlight = new();

    /// <summary>Audio d'un passage : mémoire, base, sinon synthèse (une seule fois même si plusieurs le demandent).</summary>
    public async Task<ExamClip?> GetAsync(AudioSegment segment, CancellationToken ct)
    {
        var key = Key(segment);
        if (cache.TryGetValue(key, out ExamClip? hit)) return hit;
        var stored = await db.ExamAudioClips.AsNoTracking().FirstOrDefaultAsync(c => c.Key == key, ct);
        if (stored is not null) return Remember(key, new ExamClip(stored.Data, stored.ContentType));

        var mine = new TaskCompletionSource<ExamClip?>(TaskCreationOptions.RunContinuationsAsynchronously);
        var shared = InFlight.GetOrAdd(key, mine.Task);
        if (shared != mine.Task)
        {
            try
            {
                if (await shared.WaitAsync(ct) is { } clip) return clip;
            }
            catch (Exception) when (!ct.IsCancellationRequested) { }
            return await GenerateAsync(key, segment, ct);
        }
        try
        {
            var clip = await GenerateAsync(key, segment, ct);
            mine.SetResult(clip);
            return clip;
        }
        catch
        {
            mine.SetResult(null);
            throw;
        }
        finally
        {
            InFlight.TryRemove(new KeyValuePair<string, Task<ExamClip?>>(key, mine.Task));
        }
    }

    private ExamClip Remember(string key, ExamClip clip) =>
        cache.Set(key, clip, new MemoryCacheEntryOptions { Size = clip.Data.Length, SlidingExpiration = TimeSpan.FromHours(6) });

    /// <summary>Moteurs de « Providers:Tts » capables de choisir une voix, configurés, activés et pas en pause.</summary>
    private async Task<List<ITextToSpeech>> UsableAsync(CancellationToken ct)
    {
        var chain = providers.TtsChain
            .Select(name => engines.FirstOrDefault(e => e.Name == name))
            .Where(e => e is GoogleCloudTextToSpeech or GeminiTextToSpeech)
            .OfType<ITextToSpeech>()
            .Where(e => e.IsConfigured && providers.Account(providers.AccountOf(e.Name)).Enabled && !quotas.IsPaused(e.Name));
        return await quotas.OrderAsync(chain, e => providers.AccountOf(e.Name), ct);
    }

    private async Task<ExamClip?> GenerateAsync(string key, AudioSegment segment, CancellationToken ct)
    {
        if (!Voices.TryGetValue(segment.Voice, out var voice)) return null;
        var text = segment.Text.Trim();
        if (text.Length is 0 or > ItemValidator.SegmentMaxChars) return null;
        foreach (var engine in await UsableAsync(ct))
        {
            ExamClip? clip = engine switch
            {
                GoogleCloudTextToSpeech google when await google.SynthesizeMp3Async(text, GoogleVoice(voice), ct) is { } mp3 => new(mp3, "audio/mpeg"),
                GeminiTextToSpeech gemini when await gemini.SynthesizeVoiceAsync(text, voice.Name, voice.Locale,
                    $"Say in a natural {voice.Accent} English accent, at a calm, clear pace", ct) is { } wav => new(wav, "audio/wav"),
                _ => null,
            };
            if (clip is null)
            {
                logger.LogInformation("Voix d'examen « {Engine} » indisponible : moteur suivant", engine.Name);
                continue;
            }
            Remember(key, clip);
            var row = new ExamAudioClip { Key = key, ContentType = clip.ContentType, Data = clip.Data };
            try
            {
                if (!await db.ExamAudioClips.AnyAsync(c => c.Key == key, ct))
                {
                    db.ExamAudioClips.Add(row);
                    await db.SaveChangesAsync(ct);
                }
            }
            catch (DbUpdateException ex)
            {
                db.Entry(row).State = EntityState.Detached; // gardé par une autre demande au même moment
                logger.LogDebug(ex, "Audio d'examen non gardé en base");
            }
            return clip;
        }
        return null;
    }
}
