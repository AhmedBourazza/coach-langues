using CoachLangues.Api.Data;
using CoachLangues.Api.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.EntityFrameworkCore;

namespace CoachLangues.Api.Controllers;

public record TranscriptionDto(string Text);

/// <summary>Transcription de la voix de l'apprenant, pour les navigateurs sans dictée intégrée.</summary>
[ApiController]
[Authorize]
[Route("api/speech")]
[EnableRateLimiting("ai")]
public class SpeechController(AppDbContext db, ICoachAiService ai) : ControllerBase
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
        var language = await db.Users.Where(u => u.Id == userId).Select(u => u.TargetLanguage).SingleOrDefaultAsync(ct);
        if (language is null) return BadRequest(new { message = "Complète ton profil d'abord." });

        using var buffer = new MemoryStream();
        await audio.CopyToAsync(buffer, ct);

        try
        {
            return new TranscriptionDto(await ai.TranscribeAsync(buffer.ToArray(), mimeType, language, ct));
        }
        catch (CoachAiException ex)
        {
            return StatusCode(503, new { message = ex.Message });
        }
    }
}
