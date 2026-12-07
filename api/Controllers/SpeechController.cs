using CoachLangues.Api.Data;
using CoachLangues.Api.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.EntityFrameworkCore;

namespace CoachLangues.Api.Controllers;

/// <param name="OtherLanguage">L'apprenant a parlé dans une autre langue que celle qu'il apprend (texte gardé tel quel).</param>
public record TranscriptionDto(string Text, bool OtherLanguage = false);
public record SpeakRequest(string Text);

/// <summary>Transcription de la voix de l'apprenant, côté serveur : identique dans tous les navigateurs.</summary>
[ApiController]
[Authorize]
[Route("api/speech")]
[EnableRateLimiting("ai")]
public class SpeechController(AppDbContext db, SpeechTranscriber transcriber, CreditService credits, SpeechSynthesizer synthesizer) : ControllerBase
{
    private const int PhrasesPerCredit = 3;
    /// <summary>Phrases nouvelles lues par utilisateur, depuis le démarrage du serveur (pour décompter 1 crédit toutes les 3).</summary>
    private static readonly System.Collections.Concurrent.ConcurrentDictionary<Guid, int> NewPhrases = new();

    /// <summary>Lit une phrase avec une voix naturelle (WAV). 503 : le navigateur lit avec sa propre voix.</summary>
    [HttpPost("speak")]
    [DisableRateLimiting]
    [EnableRateLimiting("tts")]
    public async Task<IActionResult> Speak(SpeakRequest req, CancellationToken ct)
    {
        if (string.IsNullOrWhiteSpace(req.Text) || req.Text.Length > SpeechSynthesizer.MaxChars)
            return BadRequest(new { message = "Texte vide ou trop long." });
        var user = await db.Users.FindAsync([User.UserId()], ct);
        if (user?.TargetLanguage is not { } language) return BadRequest(new { message = "Complète ton profil d'abord." });
        var wav = await synthesizer.CachedAsync(req.Text, language, ct);
        if (wav is null)
        {
            // Phrase jamais lue : 1 crédit toutes les 3 phrases nouvelles, payé AVANT de générer la 3e (solde et
            // plafond global vérifiés). Sans crédit, le navigateur lit avec sa propre voix.
            if (await credits.LeftAsync(user, ct) < credits.Cost(CreditActions.Tts))
                return StatusCode(402, new { message = "Plus assez de crédits.", code = "credits_exhausted" });
            var count = NewPhrases.AddOrUpdate(user.Id, 1, (_, n) => n + 1);
            CreditSpendResult? spend = null;
            if (count % PhrasesPerCredit == 0)
            {
                spend = await credits.TrySpendAsync(user, CreditActions.Tts, ct);
                if (spend.Error is not null)
                {
                    NewPhrases.AddOrUpdate(user.Id, 0, (_, n) => n - 1);
                    return spend.Error;
                }
            }
            wav = await synthesizer.SynthesizeAsync(req.Text, language, ct);
            if (wav is null)
            {
                // Rien n'a été généré : la phrase ne compte pas, le crédit éventuel est rendu.
                NewPhrases.AddOrUpdate(user.Id, 0, (_, n) => n - 1);
                await credits.RefundAsync(spend?.SpendId);
                return StatusCode(503, new { message = "Voix indisponible." });
            }
        }
        Response.Headers.CacheControl = "private, max-age=86400";
        return File(wav, "audio/wav");
    }

    private const long MaxBytes = 4 * 1024 * 1024; // ~2 minutes de WAV 16 kHz mono
    /// <summary>Une phrase à redire tient en moins de 20 s (WAV 16 kHz mono) ; au-delà, l'essai est payé comme une dictée.</summary>
    private const long RepeatMaxBytes = 640 * 1024;
    private static readonly HashSet<string> AllowedTypes = ["audio/wav", "audio/x-wav", "audio/ogg", "audio/mpeg", "audio/flac", "audio/webm", "video/webm", "audio/mp4", "audio/x-m4a"];

    /// <summary>
    /// Transcrit une dictée. purpose = « repeat » : l'apprenant redit une phrase donnée (« Redis-le », « Répète après
    /// moi ») ; c'est gratuit dans la limite du jour. spokenMs : durée de sa parole mesurée par le navigateur ; une
    /// phrase reconnue dans la langue apprise l'ajoute au temps de parole du défi du jour.
    /// </summary>
    [HttpPost("transcribe")]
    [RequestSizeLimit(MaxBytes + 64 * 1024)]
    public async Task<ActionResult<TranscriptionDto>> Transcribe(IFormFile audio, [FromForm] string? context, [FromForm] string? purpose,
        [FromForm] int? spokenMs, CancellationToken ct)
    {
        if (audio.Length == 0) return BadRequest(new { message = "Enregistrement vide." });
        if (audio.Length > MaxBytes) return BadRequest(new { message = "Enregistrement trop long : parle moins de 2 minutes." });

        var mimeType = audio.ContentType.Split(';')[0].Trim().ToLowerInvariant();
        if (!AllowedTypes.Contains(mimeType)) return BadRequest(new { message = "Format audio non pris en charge." });

        var userId = User.UserId();
        var user = await db.Users.FindAsync([userId], ct);
        var language = user?.TargetLanguage;
        if (user is null || language is null) return BadRequest(new { message = "Complète ton profil d'abord." });

        using var buffer = new MemoryStream();
        await audio.CopyToAsync(buffer, ct);
        var bytes = buffer.ToArray();

        // Le type annoncé par le client ne prouve rien : on vérifie la signature réelle du fichier
        // avant de l'envoyer (et de le facturer) au modèle.
        if (DetectAudioType(bytes) is not { } realType)
            return BadRequest(new { message = "Ce fichier n'est pas un enregistrement audio valide." });

        var free = purpose == "repeat" && bytes.Length <= RepeatMaxBytes ? await credits.TryFreeRepeatAsync(user, ct) : null;
        var spend = free ?? await credits.TrySpendAsync(user, CreditActions.Transcribe, ct);
        if (spend.Error is not null) return spend.Error;
        try
        {
            var hint = context is { Length: > 0 } ? context[..Math.Min(context.Length, 300)] : null;
            var text = await transcriber.TranscribeAsync(bytes, realType, language, hint, ct);
            var otherLanguage = text.Length > 0 && LanguageGuard.Check(text, language).Rejected;
            // Temps de parole du défi du jour : seulement une phrase reconnue, dans la langue apprise.
            if (text.Length > 0 && !otherLanguage && spokenMs is >= 500)
            {
                db.SpeakingLogs.Add(new SpeakingLog { UserId = user.Id, Language = language, Seconds = Math.Clamp((int)Math.Round(spokenMs.Value / 1000.0), 1, 60) });
                await db.SaveChangesAsync(CancellationToken.None);
            }
            return new TranscriptionDto(text, otherLanguage);
        }
        catch (UnsupportedAudioFormatException)
        {
            // Le moteur de secours ne lit pas ce format compressé : le navigateur renverra en WAV.
            await credits.RefundAsync(spend.SpendId);
            return StatusCode(415, new { message = "Format audio non pris en charge.", code = "needs_wav" });
        }
        catch (CoachAiException ex)
        {
            await credits.RefundAsync(spend.SpendId);
            return StatusCode(503, new { message = ex.Message });
        }
    }

    /// <summary>Reconnaît WAV, Ogg, FLAC, MP3, WebM et MP4 à leurs premiers octets ; null si ce n'est aucun d'eux.</summary>
    internal static string? DetectAudioType(ReadOnlySpan<byte> b)
    {
        if (b.Length < 12) return null;
        if (b[..4].SequenceEqual("RIFF"u8) && b[8..12].SequenceEqual("WAVE"u8)) return "audio/wav";
        if (b[..4].SequenceEqual("OggS"u8)) return "audio/ogg";
        if (b[..4].SequenceEqual("fLaC"u8)) return "audio/flac";
        if (b[..4].SequenceEqual(new byte[] { 0x1A, 0x45, 0xDF, 0xA3 })) return "audio/webm"; // WebM/Matroska (Chrome, Firefox)
        if (b[4..8].SequenceEqual("ftyp"u8)) return "audio/mp4";                                // MP4/M4A (Safari)
        if (b[..3].SequenceEqual("ID3"u8) || (b[0] == 0xFF && (b[1] & 0xE0) == 0xE0)) return "audio/mpeg";
        return null;
    }
}
