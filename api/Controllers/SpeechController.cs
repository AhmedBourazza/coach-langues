using CoachLangues.Api.Data;
using CoachLangues.Api.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.EntityFrameworkCore;

namespace CoachLangues.Api.Controllers;

public record TranscriptionDto(string Text);

/// <summary>Transcription de la voix de l'apprenant, côté serveur : identique dans tous les navigateurs.</summary>
[ApiController]
[Authorize]
[Route("api/speech")]
[EnableRateLimiting("ai")]
public class SpeechController(AppDbContext db, SpeechTranscriber transcriber, CreditService credits) : ControllerBase
{
    private const long MaxBytes = 4 * 1024 * 1024; // ~2 minutes de WAV 16 kHz mono
    private static readonly HashSet<string> AllowedTypes = ["audio/wav", "audio/x-wav", "audio/ogg", "audio/mpeg", "audio/flac"];

    [HttpPost("transcribe")]
    [RequestSizeLimit(MaxBytes + 64 * 1024)]
    public async Task<ActionResult<TranscriptionDto>> Transcribe(IFormFile audio, CancellationToken ct)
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

        var spend = await credits.TrySpendAsync(user, CreditActions.Transcribe, ct);
        if (spend.Error is not null) return spend.Error;
        try
        {
            return new TranscriptionDto(await transcriber.TranscribeAsync(bytes, realType, language, ct));
        }
        catch (CoachAiException ex)
        {
            await credits.RefundAsync(spend.SpendId);
            return StatusCode(503, new { message = ex.Message });
        }
    }

    /// <summary>Reconnaît WAV, Ogg, FLAC et MP3 à leurs premiers octets ; null si ce n'est aucun d'eux.</summary>
    internal static string? DetectAudioType(ReadOnlySpan<byte> b)
    {
        if (b.Length < 12) return null;
        if (b[..4].SequenceEqual("RIFF"u8) && b[8..12].SequenceEqual("WAVE"u8)) return "audio/wav";
        if (b[..4].SequenceEqual("OggS"u8)) return "audio/ogg";
        if (b[..4].SequenceEqual("fLaC"u8)) return "audio/flac";
        if (b[..3].SequenceEqual("ID3"u8) || (b[0] == 0xFF && (b[1] & 0xE0) == 0xE0)) return "audio/mpeg";
        return null;
    }
}
