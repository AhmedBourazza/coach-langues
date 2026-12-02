using CoachLangues.Api.Data;
using CoachLangues.Api.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.EntityFrameworkCore;

namespace CoachLangues.Api.Controllers;

public record UnitStepsDto(bool Lesson, int? Practice, bool Scene, int? Quiz);
public record UnitSummaryDto(int Id, CefrLevel Level, int Order, string Slug, string ScenarioSlug, string Status, UnitStepsDto Steps);
public record PathDto(string Language, CefrLevel Level, int? CurrentUnitId, List<UnitSummaryDto> Units);
public record UnitDetailDto(UnitSummaryDto Unit, LessonContent Content, int ScenarioId);
public record ScoreRequest(int Score);
public record QuizRequest(List<string?> Answers);
public record QuizResultDto(int Score, bool Passed, List<bool> Correct, UnitStepsDto Steps, int? NextUnitId);

/// <summary>
/// Parcours guidé : unités A1 → A2, chacune en 5 étapes (découvrir, s'exercer, jouer la scène, réviser, valider).
/// Une unité se débloque quand la précédente est validée (test ≥ 80 %).
/// </summary>
[ApiController]
[Authorize]
[Route("api/units")]
public class UnitsController(AppDbContext db, LessonService lessons) : ControllerBase
{
    public const int PassScore = 80;

    [HttpGet]
    public async Task<ActionResult<PathDto>> Path(CancellationToken ct)
    {
        var user = await db.Users.FindAsync([User.UserId()], ct);
        if (user?.TargetLanguage is null) return BadRequest(new { message = "Complète ton profil d'abord." });
        var progress = await Progress(user, ct);
        var units = Curriculum.Units.Select(u => Summary(u, user, progress)).ToList();
        var current = units.FirstOrDefault(u => u.Status == "available")?.Id;
        return new PathDto(user.TargetLanguage, user.Level, current, units);
    }

    [HttpGet("{id:int}")]
    [EnableRateLimiting("ai")]
    public async Task<ActionResult<UnitDetailDto>> Get(int id, CancellationToken ct)
    {
        var (user, unit, progress, error) = await Load(id, ct);
        if (error is not null) return error;
        var summary = Summary(unit!, user!, progress!);
        if (summary.Status == "locked") return StatusCode(403, new { message = "Termine l'unité précédente pour débloquer celle-ci." });

        LessonContent content;
        try { content = await lessons.GetAsync(unit!, user!.TargetLanguage!, user.NativeLanguage ?? "fr", ct); }
        catch (CoachAiException ex) { return StatusCode(503, new { message = ex.Message }); }
        return new UnitDetailDto(summary, ForLearner(content), unit!.ScenarioId);
    }

    /// <summary>Étape 1 terminée : les mots de l'unité rejoignent le carnet (étape 4, révision espacée).</summary>
    [HttpPost("{id:int}/lesson")]
    public async Task<ActionResult<UnitStepsDto>> LessonDone(int id, CancellationToken ct)
    {
        var (user, unit, progress, error) = await Load(id, ct);
        if (error is not null) return error;
        var content = await db.UnitContents.AsNoTracking()
            .SingleOrDefaultAsync(c => c.UnitId == id && c.TargetLanguage == user!.TargetLanguage && c.NativeLanguage == (user.NativeLanguage ?? "fr"), ct);
        if (content is not null)
        {
            var words = System.Text.Json.JsonSerializer.Deserialize<LessonContent>(content.Json, LessonService.Json)!.Words;
            var known = await db.Vocabulary.Where(v => v.UserId == user!.Id && v.Language == user.TargetLanguage)
                .Select(v => v.Term.ToLower()).ToListAsync(ct);
            foreach (var w in words.Where(w => !known.Contains(w.Term.Trim().ToLower())))
                db.Vocabulary.Add(new VocabularyItem
                {
                    UserId = user!.Id, Language = user.TargetLanguage!,
                    Term = Clip(w.Term.Trim(), AppDbContext.TermMaxLength),
                    Translation = Clip(w.Translation.Trim(), AppDbContext.TranslationMaxLength),
                    Example = Clip(w.Example?.Trim() ?? "", 500),
                });
        }
        var p = await Upsert(user!, id, ct);
        p.LessonDone = true;
        await db.SaveChangesAsync(ct);
        return Steps(p);
    }

    [HttpPost("{id:int}/practice")]
    public async Task<ActionResult<UnitStepsDto>> Practice(int id, ScoreRequest req, CancellationToken ct)
    {
        var (user, _, _, error) = await Load(id, ct);
        if (error is not null) return error;
        var p = await Upsert(user!, id, ct);
        p.PracticeBest = Math.Max(p.PracticeBest ?? 0, Math.Clamp(req.Score, 0, 100));
        await db.SaveChangesAsync(ct);
        return Steps(p);
    }

    /// <summary>Étape 5 : le test est corrigé ici (pas dans le navigateur) ; ≥ 80 % valide l'unité et débloque la suivante.</summary>
    [HttpPost("{id:int}/quiz")]
    public async Task<ActionResult<QuizResultDto>> Quiz(int id, QuizRequest req, CancellationToken ct)
    {
        var (user, unit, _, error) = await Load(id, ct);
        if (error is not null) return error;
        LessonContent content;
        try { content = await lessons.GetAsync(unit!, user!.TargetLanguage!, user.NativeLanguage ?? "fr", ct); }
        catch (CoachAiException ex) { return StatusCode(503, new { message = ex.Message }); }

        var correct = content.Quiz.Select((q, i) => LessonService.IsCorrect(q, i < req.Answers.Count ? req.Answers[i] : null)).ToList();
        var score = (int)Math.Round(100.0 * correct.Count(c => c) / Math.Max(1, correct.Count));
        var p = await Upsert(user!, id, ct);
        p.QuizBest = Math.Max(p.QuizBest ?? 0, score);
        var passed = score >= PassScore;
        if (passed) p.CompletedAt ??= DateTime.UtcNow;
        await db.SaveChangesAsync(ct);

        var next = Curriculum.Units.SkipWhile(u => u.Id != id).Skip(1).FirstOrDefault()?.Id;
        return new QuizResultDto(score, passed, correct, Steps(p), passed ? next : null);
    }

    // ---------- Outils ----------

    /// <summary>Marque la scène de l'unité comme jouée (appelé à la fin d'une scène liée à une unité).</summary>
    public static async Task MarkSceneDoneAsync(AppDbContext db, User user, int unitId, CancellationToken ct)
    {
        var p = await db.UnitProgress.FindAsync([user.Id, user.TargetLanguage!, unitId], ct);
        if (p is null) db.UnitProgress.Add(p = new UnitProgress { UserId = user.Id, UnitId = unitId, TargetLanguage = user.TargetLanguage! });
        p.SceneDone = true;
        p.UpdatedAt = DateTime.UtcNow;
    }

    private async Task<(User?, UnitDefinition?, Dictionary<int, UnitProgress>?, ActionResult?)> Load(int id, CancellationToken ct)
    {
        var user = await db.Users.FindAsync([User.UserId()], ct);
        if (user is null) return (null, null, null, Unauthorized());
        if (user.TargetLanguage is null) return (null, null, null, BadRequest(new { message = "Complète ton profil d'abord." }));
        var unit = Curriculum.Find(id);
        if (unit is null) return (null, null, null, NotFound(new { message = "Unité introuvable." }));
        return (user, unit, await Progress(user, ct), null);
    }

    private Task<Dictionary<int, UnitProgress>> Progress(User user, CancellationToken ct) =>
        db.UnitProgress.AsNoTracking().Where(p => p.UserId == user.Id && p.TargetLanguage == user.TargetLanguage)
            .ToDictionaryAsync(p => p.UnitId, ct);

    private async Task<UnitProgress> Upsert(User user, int unitId, CancellationToken ct)
    {
        var p = await db.UnitProgress.FindAsync([user.Id, user.TargetLanguage!, unitId], ct);
        if (p is null) db.UnitProgress.Add(p = new UnitProgress { UserId = user.Id, UnitId = unitId, TargetLanguage = user.TargetLanguage! });
        p.UpdatedAt = DateTime.UtcNow;
        return p;
    }

    /// <summary>
    /// Une unité est ouverte si c'est la première de son niveau et que ce niveau ne dépasse pas celui de l'apprenant,
    /// ou si l'unité précédente est validée.
    /// </summary>
    private static UnitSummaryDto Summary(UnitDefinition u, User user, Dictionary<int, UnitProgress> progress)
    {
        progress.TryGetValue(u.Id, out var p);
        var previous = Curriculum.Units.TakeWhile(x => x.Id != u.Id).LastOrDefault();
        var firstOfLevel = previous is null || previous.Level != u.Level;
        var open = (firstOfLevel && u.Level <= user.Level)
                   || (previous is not null && progress.TryGetValue(previous.Id, out var pp) && pp.CompletedAt is not null);
        var status = p?.CompletedAt is not null ? "done" : open ? "available" : "locked";
        var scenario = Curriculum.UnitScenarios.Concat(SeedData.Scenarios).First(s => s.Id == u.ScenarioId);
        return new UnitSummaryDto(u.Id, u.Level, u.Order, u.Slug, scenario.Slug, status,
            new UnitStepsDto(p?.LessonDone ?? false, p?.PracticeBest, p?.SceneDone ?? false, p?.QuizBest));
    }

    private static UnitStepsDto Steps(UnitProgress p) => new(p.LessonDone, p.PracticeBest, p.SceneDone, p.QuizBest);

    /// <summary>Le test est corrigé côté serveur : ses réponses ne sont pas envoyées au navigateur.</summary>
    private static LessonContent ForLearner(LessonContent c) => c with
    {
        Quiz = c.Quiz.Select(q => q with { AnswerIndex = null, Answers = null, Explanation = "" }).ToList(),
    };

    private static string Clip(string s, int max) => s.Length > max ? s[..max] : s;
}
