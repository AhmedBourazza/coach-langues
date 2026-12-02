using CoachLangues.Api.Data;
using CoachLangues.Api.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace CoachLangues.Api.Controllers;

public record VocabularyItemDto(
    Guid Id, string Term, string Translation, string? Example, int Box, bool Due, DateTime NextReviewAt, DateTime CreatedAt,
    string? SceneSlug = null)
{
    public static VocabularyItemDto From(VocabularyItem v, DateTime now, string? sceneSlug = null) =>
        new(v.Id, v.Term, v.Translation, v.Example, v.Box, v.NextReviewAt <= now, v.NextReviewAt, v.CreatedAt, sceneSlug);
}

public record VocabularyStatsDto(int Total, int Due, int Mastered);
public record VocabularyListDto(string Language, VocabularyStatsDto Stats, List<VocabularyItemDto> Items);
public record ReviewRequest(bool Known);

/// <summary>
/// Vocabulaire relevé pendant les conversations, révisé par répétition espacée (système de Leitner) :
/// un mot su monte d'une boîte et revient plus tard ; un mot oublié retourne en boîte 1.
/// </summary>
[ApiController]
[Authorize]
[Route("api/vocabulary")]
public class VocabularyController(AppDbContext db) : ControllerBase
{
    public const int MaxBox = 5;

    /// <summary>Délai avant la prochaine révision quand le mot arrive dans la boîte donnée.</summary>
    private static TimeSpan IntervalFor(int box) => box switch
    {
        1 => TimeSpan.FromDays(1),
        2 => TimeSpan.FromDays(3),
        3 => TimeSpan.FromDays(7),
        4 => TimeSpan.FromDays(14),
        _ => TimeSpan.FromDays(30),
    };

    [HttpGet]
    public async Task<ActionResult<VocabularyListDto>> List(CancellationToken ct)
    {
        var (userId, language) = await CurrentLanguage(ct);
        if (language is null) return BadRequest(new { message = "Complète ton profil d'abord." });

        var now = DateTime.UtcNow;
        var items = await db.Vocabulary
            .Where(v => v.UserId == userId && v.Language == language)
            .OrderByDescending(v => v.CreatedAt)
            .ToListAsync(ct);

        // Scène d'origine de chaque mot (pour regrouper le carnet par scène).
        var sessionIds = items.Where(v => v.SessionId != null).Select(v => v.SessionId!.Value).Distinct().ToList();
        var slugs = await db.Sessions.Where(x => sessionIds.Contains(x.Id))
            .Select(x => new { x.Id, x.Scenario.Slug }).ToDictionaryAsync(x => x.Id, x => x.Slug, ct);

        var stats = new VocabularyStatsDto(
            items.Count,
            items.Count(v => v.NextReviewAt <= now),
            items.Count(v => v.Box >= MaxBox));
        return new VocabularyListDto(language, stats, items
            .Select(v => VocabularyItemDto.From(v, now, v.SessionId is { } sid && slugs.TryGetValue(sid, out var slug) ? slug : null))
            .ToList());
    }

    /// <summary>Mots à réviser maintenant, les plus en retard d'abord.</summary>
    [HttpGet("review")]
    public async Task<ActionResult<List<VocabularyItemDto>>> Due([FromQuery] int limit = 20, CancellationToken ct = default)
    {
        var (userId, language) = await CurrentLanguage(ct);
        if (language is null) return BadRequest(new { message = "Complète ton profil d'abord." });

        var now = DateTime.UtcNow;
        var items = await db.Vocabulary
            .Where(v => v.UserId == userId && v.Language == language && v.NextReviewAt <= now)
            .OrderBy(v => v.NextReviewAt)
            .Take(Math.Clamp(limit, 1, 50))
            .ToListAsync(ct);
        return items.Select(v => VocabularyItemDto.From(v, now)).ToList();
    }

    [HttpPost("{id:guid}/review")]
    public async Task<ActionResult<VocabularyItemDto>> Review(Guid id, ReviewRequest req, CancellationToken ct)
    {
        var userId = User.UserId();
        var item = await db.Vocabulary.SingleOrDefaultAsync(v => v.Id == id && v.UserId == userId, ct);
        if (item is null) return NotFound();

        var now = DateTime.UtcNow;
        if (req.Known)
        {
            item.Box = Math.Min(item.Box + 1, MaxBox);
            item.NextReviewAt = now + IntervalFor(item.Box);
        }
        else
        {
            // Oublié : retour en boîte 1, à revoir dans 10 minutes.
            item.Box = 1;
            item.NextReviewAt = now.AddMinutes(10);
        }
        await db.SaveChangesAsync(ct);
        return VocabularyItemDto.From(item, now);
    }

    [HttpDelete("{id:guid}")]
    public async Task<IActionResult> Delete(Guid id, CancellationToken ct)
    {
        var userId = User.UserId();
        var deleted = await db.Vocabulary.Where(v => v.Id == id && v.UserId == userId).ExecuteDeleteAsync(ct);
        return deleted == 0 ? NotFound() : NoContent();
    }

    private async Task<(Guid UserId, string? Language)> CurrentLanguage(CancellationToken ct)
    {
        var userId = User.UserId();
        var language = await db.Users.Where(u => u.Id == userId).Select(u => u.TargetLanguage).SingleOrDefaultAsync(ct);
        return (userId, language);
    }
}
