using CoachLangues.Api.Services;
using CoachLangues.Api.Data;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace CoachLangues.Api.Controllers;

public record CallStatRequest(int Seconds, int SpeakingSeconds, int? WordsPerMinute, int? WordsPerTurn, int Fillers, int? TalkShare, int Mistakes);
public record CallStatDto(DateTime Date, int Seconds, int SpeakingSeconds, int? WordsPerMinute, int? WordsPerTurn, int Fillers, int? TalkShare, int Mistakes);
public record ChallengeDto(int ScenarioId, int GoalSeconds, int SecondsToday, bool DoneToday, int Streak);
public record SpeakingDto(ChallengeDto Challenge, int TotalSpeakingSeconds, int Calls, List<CallStatDto> History);

/// <summary>
/// L'oral de l'apprenant : mesures de chaque appel, défi du jour (3 minutes d'appel) et série de jours d'affilée.
/// </summary>
[ApiController]
[Authorize]
[Route("api/speaking")]
public class SpeakingController(AppDbContext db) : ControllerBase
{
    public const int GoalSeconds = 180;

    /// <summary>Enregistre le bilan d'un appel (mesuré dans le navigateur, valeurs bornées).</summary>
    [HttpPost("calls")]
    public async Task<IActionResult> Record(CallStatRequest req, CancellationToken ct)
    {
        var user = await CurrentUser(ct);
        if (user?.TargetLanguage is null) return BadRequest();
        if (req.Seconds <= 0) return NoContent();
        db.CallStats.Add(new CallStat
        {
            UserId = user.Id,
            Language = user.TargetLanguage,
            Seconds = Math.Clamp(req.Seconds, 0, 3600),
            SpeakingSeconds = Math.Clamp(req.SpeakingSeconds, 0, Math.Clamp(req.Seconds, 0, 3600)),
            WordsPerMinute = req.WordsPerMinute is { } w ? Math.Clamp(w, 0, 400) : null,
            WordsPerTurn = req.WordsPerTurn is { } t ? Math.Clamp(t, 0, 200) : null,
            Fillers = Math.Clamp(req.Fillers, 0, 1000),
            TalkShare = req.TalkShare is { } s ? Math.Clamp(s, 0, 100) : null,
            Mistakes = Math.Clamp(req.Mistakes, 0, 1000),
        });
        await db.SaveChangesAsync(ct);
        return NoContent();
    }

    [HttpGet]
    public async Task<ActionResult<SpeakingDto>> Get(CancellationToken ct)
    {
        var user = await CurrentUser(ct);
        if (user?.TargetLanguage is null) return BadRequest(new { message = "Complète ton profil d'abord." });

        var stats = await db.CallStats.AsNoTracking()
            .Where(c => c.UserId == user.Id && c.Language == user.TargetLanguage)
            .OrderBy(c => c.CreatedAt).ToListAsync(ct);

        var today = DateTime.UtcNow.Date;
        var perDay = stats.GroupBy(c => c.CreatedAt.Date).ToDictionary(g => g.Key, g => g.Sum(c => c.Seconds));
        var secondsToday = perDay.GetValueOrDefault(today);
        // Série : jours d'affilée avec le défi réussi, jusqu'à aujourd'hui (ou hier si pas encore fait aujourd'hui).
        var day = secondsToday >= GoalSeconds ? today : today.AddDays(-1);
        var streak = 0;
        while (perDay.GetValueOrDefault(day) >= GoalSeconds) { streak++; day = day.AddDays(-1); }

        // Scène du jour : la même pour tous les apprenants de ce niveau, différente chaque jour.
        var all = await db.Scenarios.AsNoTracking().OrderBy(s => s.Id).Select(s => new { s.Id, s.MinLevel }).ToListAsync(ct);
        var scenes = all.Where(s => s.MinLevel <= user.Level).Select(s => s.Id).ToList();
        if (scenes.Count == 0) scenes = all.Select(s => s.Id).ToList();
        var sceneId = scenes.Count == 0 ? 0 : scenes[(int)(today - DateTime.UnixEpoch).TotalDays % scenes.Count];

        var history = stats.TakeLast(30).Select(c => new CallStatDto(c.CreatedAt, c.Seconds, c.SpeakingSeconds, c.WordsPerMinute,
            c.WordsPerTurn, c.Fillers, c.TalkShare, c.Mistakes)).ToList();
        return new SpeakingDto(new ChallengeDto(sceneId, GoalSeconds, secondsToday, secondsToday >= GoalSeconds, streak),
            stats.Sum(c => c.SpeakingSeconds), stats.Count, history);
    }

    private async Task<User?> CurrentUser(CancellationToken ct) => await db.Users.FindAsync([User.UserId()], ct);
}
