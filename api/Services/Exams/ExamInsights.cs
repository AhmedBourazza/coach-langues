using System.Text.Json;
using CoachLangues.Api.Data;
using Microsoft.EntityFrameworkCore;

namespace CoachLangues.Api.Services.Exams;

/// <param name="Level">Niveau déclaré (A1 à C1) ; null quand l'apprenant ne le connaît pas.</param>
/// <param name="KnownScore">Dernier score officiel déclaré, s'il en a un.</param>
public record ExamProfileView(int? TargetScore, DateOnly? ExamDate, int MinutesPerDay, int? DaysLeft, string? Level, int? KnownScore);
public record ExamProfileRequest(int? TargetScore, DateOnly? ExamDate, int MinutesPerDay, string? Level = null, int? KnownScore = null);
/// <param name="Percent">null tant qu'il y a trop peu de réponses pour l'afficher.</param>
public record MasteryView(string Key, int? Percent, int Answers, int Correct, bool Weak);
public record TrendPoint(Guid Id, string Kind, DateTime At, int? Listening, int? Reading, int? Total);
public record ErrorView(string Skill, int Wrong, int Total);
public record PaceView(int Part, int? AverageSeconds, int TargetSeconds);
public record StatsView(int Answers, int Correct, int? SuccessRate, List<PaceView> Pace, int ActiveDays, int StudyMinutes);
/// <param name="Reason">Code traduit par le navigateur (placement, reviews, lesson, weak-skill, weak-part, mini, mock).</param>
public record PlanStep(string Kind, string? Ref, int Minutes, string Reason);
public record AttemptSummary(Guid Id, string Kind, string? Ref, DateTime StartedAt, DateTime? SubmittedAt, int? Correct, int? Total,
    int? Listening, int? Reading, int Answered, int Questions);
public record OverviewView(ExamProfileView? Profile, bool PlacementDone, Diagnosis? Diagnosis, ScoreRange? Estimate, string? EstimateKind,
    DateTime? EstimateAt, int? Gap, List<TrendPoint> Trend, List<MasteryView> Parts, List<MasteryView> Skills, StatsView Stats,
    List<ErrorView> Errors, int ReviewsDue, int ReviewsTotal, List<PlanStep> Plan, int LessonsMastered, int LessonsTotal, string? NextLesson,
    List<AttemptSummary> Recent, AttemptSummary? Resume);

public record LessonSummary(string Id, string Title, string Objective, int? Part, List<string> Skills, int Minutes, string Status, int? BestCheck);
public record ChapterView(string Id, string Title, List<LessonSummary> Lessons);
public record ModuleView(string Id, string Title, string Summary, List<ChapterView> Chapters, int Mastered, int Total);
public record CourseView(List<ModuleView> Modules, string? Next);
public record GrammarSheetSummary(string Id, string Title, string Summary, string Level, string? Skill, List<string> Lessons);
public record GrammarThemeView(string Id, string Title, string Summary, List<GrammarSheetSummary> Sheets);
public record GrammarSheetView(string Id, string Title, string Summary, string Level, string? Skill, List<string> Lessons, string Theme,
    List<GrammarSection> Sections, List<GrammarMistake> Mistakes, string? Toeic, List<GrammarCheck> Checks,
    GrammarSheetSummary? Previous, GrammarSheetSummary? Next);
public record LessonBlockView(string Type, string? Title, string? Body, List<string>? Points, ItemView? Example);
public record LessonView(string Id, string Title, string Objective, int? Part, List<string> Skills, int Minutes, List<LessonBlockView> Blocks,
    int PracticeCount, int CheckCount, bool Timed, string Status, int? BestCheck, string? Next);
public record MockView(string Id, int Questions, AttemptSummary? Last, AttemptSummary? Open);

/// <summary>
/// Tableau de bord, parcours et plan du jour, calculés à partir des réponses réelles (aucun appel au modèle).
/// </summary>
public class ExamInsights(AppDbContext db, ToeicCatalog catalog)
{
    private const string Exam = ToeicExam.Id;
    private static DateTime Now => DateTime.UtcNow;

    // ---------- Profil ----------

    public async Task<ExamProfileView?> ProfileAsync(Guid userId, CancellationToken ct) =>
        View(await db.ExamProfiles.AsNoTracking().FirstOrDefaultAsync(p => p.UserId == userId && p.Exam == Exam, ct));

    private static ExamProfileView? View(ExamProfile? p) => p is null ? null
        : new ExamProfileView(p.TargetScore, p.ExamDate, p.MinutesPerDay,
            p.ExamDate is { } d ? Math.Max(0, d.DayNumber - DateOnly.FromDateTime(Now).DayNumber) : null, p.Level, p.KnownScore);

    /// <summary>Niveaux qu'on peut déclarer : ceux pour lesquels ETS publie un seuil TOEIC L&amp;R (pas de C2).</summary>
    public static readonly string[] Levels = ["A1", "A2", "B1", "B2", "C1"];

    public async Task<ExamProfileView> SaveProfileAsync(Guid userId, ExamProfileRequest req, CancellationToken ct)
    {
        if (req.TargetScore is { } t && (t < 10 || t > 990 || t % 5 != 0)) throw new ExamException("Score visé entre 10 et 990, par pas de 5.");
        if (req.MinutesPerDay is < 5 or > 240) throw new ExamException("Temps d'étude entre 5 et 240 minutes par jour.");
        if (req.Level is { } level && !Levels.Contains(level)) throw new ExamException("Niveau inconnu.");
        if (req.KnownScore is { } k && (k < 10 || k > 990 || k % 5 != 0)) throw new ExamException("Score TOEIC entre 10 et 990, par pas de 5.");
        var today = DateOnly.FromDateTime(Now);
        if (req.ExamDate is { } d && (d < today || d > today.AddYears(2))) throw new ExamException("Date d'examen invalide.");
        var profile = await db.ExamProfiles.FirstOrDefaultAsync(p => p.UserId == userId && p.Exam == Exam, ct);
        if (profile is null)
        {
            profile = new ExamProfile { UserId = userId, Exam = Exam };
            db.ExamProfiles.Add(profile);
        }
        profile.TargetScore = req.TargetScore;
        profile.ExamDate = req.ExamDate;
        profile.MinutesPerDay = req.MinutesPerDay;
        profile.Level = req.Level;
        profile.KnownScore = req.KnownScore;
        profile.UpdatedAt = Now;
        await db.SaveChangesAsync(ct);
        return View(profile)!;
    }

    // ---------- Leçons ----------

    private sealed record LessonProgress(string Status, int? BestCheck);

    /// <summary>État de chaque leçon : new, started (entraînement fait) ou mastered (vérification réussie à 80 %).</summary>
    private async Task<Dictionary<string, LessonProgress>> LessonProgressAsync(Guid userId, CancellationToken ct)
    {
        var rows = await db.ExamAttempts.AsNoTracking()
            .Where(a => a.UserId == userId && a.Exam == Exam && (a.Kind == ExamKinds.Lesson || a.Kind == ExamKinds.Check) && a.Ref != null)
            .Select(a => new { a.Ref, a.Kind, a.Correct, a.Total, a.SubmittedAt }).ToListAsync(ct);
        return rows.GroupBy(r => r.Ref!).ToDictionary(g => g.Key, g =>
        {
            var checks = g.Where(r => r.Kind == ExamKinds.Check && r.SubmittedAt != null && r.Total > 0)
                .Select(r => (int)Math.Round(100.0 * r.Correct!.Value / r.Total!.Value)).ToList();
            int? best = checks.Count > 0 ? checks.Max() : null;
            return new LessonProgress(best >= ExamLearning.MasteryThreshold * 100 ? "mastered" : "started", best);
        });
    }

    /// <summary>
    /// Prochaine leçon conseillée : une leçon commencée et pas encore maîtrisée, sinon la première qui travaille une
    /// lacune (diagnostic ou notion faible), sinon la suivante du parcours.
    /// </summary>
    private string? NextLesson(Dictionary<string, LessonProgress> progress, IReadOnlyCollection<string> gaps)
    {
        var open = catalog.Course.Lessons.Where(l => progress.GetValueOrDefault(l.Id)?.Status != "mastered").ToList();
        return (open.FirstOrDefault(l => progress.ContainsKey(l.Id))
                ?? open.FirstOrDefault(l => l.Skills.Any(gaps.Contains))
                ?? open.FirstOrDefault())?.Id;
    }

    public async Task<CourseView> CourseAsync(Guid userId, CancellationToken ct)
    {
        var progress = await LessonProgressAsync(userId, ct);
        var gaps = await GapsAsync(userId, ct);
        var modules = catalog.Course.Modules.Select(m =>
        {
            var chapters = m.Chapters.Select(c => new ChapterView(c.Id, c.Title, c.Lessons.Select(l => Summary(l, progress)).ToList())).ToList();
            var lessons = chapters.SelectMany(c => c.Lessons).ToList();
            return new ModuleView(m.Id, m.Title, m.Summary, chapters, lessons.Count(l => l.Status == "mastered"), lessons.Count);
        }).ToList();
        return new CourseView(modules, NextLesson(progress, gaps));
    }

    private static LessonSummary Summary(Lesson l, Dictionary<string, LessonProgress> progress) =>
        new(l.Id, l.Title, l.Objective, l.Part, l.Skills, l.Minutes, progress.GetValueOrDefault(l.Id)?.Status ?? "new", progress.GetValueOrDefault(l.Id)?.BestCheck);

    // ---------- Grammaire ----------

    private static GrammarSheetSummary Summary(GrammarSheet s) => new(s.Id, s.Title, s.Summary, s.Level, s.Skill, s.Lessons ?? []);

    public List<GrammarThemeView> Grammar() =>
        catalog.Grammar.Select(t => new GrammarThemeView(t.Id, t.Title, t.Summary, t.Sheets.Select(Summary).ToList())).ToList();

    public GrammarSheetView GrammarSheet(string id)
    {
        var sheets = catalog.GrammarSheets.ToList();
        var index = sheets.FindIndex(s => s.Id == id);
        if (index < 0) throw new ExamException("Fiche introuvable.", 404);
        var sheet = sheets[index];
        var theme = catalog.Grammar.First(t => t.Sheets.Contains(sheet));
        return new GrammarSheetView(sheet.Id, sheet.Title, sheet.Summary, sheet.Level, sheet.Skill, sheet.Lessons ?? [], theme.Title,
            sheet.Sections, sheet.Mistakes ?? [], sheet.Toeic, sheet.Checks ?? [],
            index > 0 ? Summary(sheets[index - 1]) : null, index < sheets.Count - 1 ? Summary(sheets[index + 1]) : null);
    }

    public async Task<LessonView> LessonAsync(Guid userId, string id, CancellationToken ct)
    {
        var lesson = catalog.Lesson(id) ?? throw new ExamException("Leçon introuvable.", 404);
        var progress = await LessonProgressAsync(userId, ct);
        var lessons = catalog.Course.Lessons.ToList();
        var index = lessons.FindIndex(l => l.Id == id);
        var blocks = lesson.Blocks.Select(b => new LessonBlockView(b.Type, b.Title, b.Body, b.Points,
            b.ItemId is not null && catalog.Item(b.ItemId) is { } item ? ExamSessions.View(item, reveal: true) : null)).ToList();
        var state = progress.GetValueOrDefault(id);
        return new LessonView(lesson.Id, lesson.Title, lesson.Objective, lesson.Part, lesson.Skills, lesson.Minutes, blocks, lesson.PracticeCount,
            lesson.CheckCount, lesson.Timed, state?.Status ?? "new", state?.BestCheck, index + 1 < lessons.Count ? lessons[index + 1].Id : null);
    }

    // ---------- Examens blancs ----------

    public async Task<List<MockView>> MocksAsync(Guid userId, CancellationToken ct)
    {
        var attempts = await Summaries(db.ExamAttempts.AsNoTracking().Where(a => a.UserId == userId && a.Exam == Exam && a.Kind == ExamKinds.Mock), ct);
        return catalog.Mocks.Select(f => new MockView(f.Id, f.ItemIds.Sum(id => catalog.Item(id)!.Questions.Count),
            attempts.Where(a => a.Ref == f.Id && a.SubmittedAt != null).MaxBy(a => a.SubmittedAt),
            attempts.Where(a => a.Ref == f.Id && a.SubmittedAt == null && a.StartedAt > Now - ExamSessions.ResumeWindow).MaxBy(a => a.StartedAt))).ToList();
    }

    public async Task<List<AttemptSummary>> HistoryAsync(Guid userId, string? kind, CancellationToken ct)
    {
        var query = db.ExamAttempts.AsNoTracking().Where(a => a.UserId == userId && a.Exam == Exam && a.SubmittedAt != null);
        if (kind is not null) query = query.Where(a => a.Kind == kind);
        return await Summaries(query.OrderByDescending(a => a.SubmittedAt).Take(50), ct);
    }

    private async Task<List<AttemptSummary>> Summaries(IQueryable<ExamAttempt> query, CancellationToken ct)
    {
        var rows = await query.Select(a => new
        {
            a.Id, a.Kind, a.Ref, a.StartedAt, a.SubmittedAt, a.Correct, a.Total, a.ListeningScore, a.ReadingScore, a.EntriesJson,
            Answered = db.ExamAnswers.Count(x => x.AttemptId == a.Id && x.Choice != null),
        }).ToListAsync(ct);
        return rows.Select(r => new AttemptSummary(r.Id, r.Kind, r.Ref, r.StartedAt, r.SubmittedAt, r.Correct, r.Total, r.ListeningScore, r.ReadingScore,
            r.Answered, JsonSerializer.Deserialize<List<AttemptEntry>>(r.EntriesJson, ExamJson.Options)?.Sum(e => e.Questions.Count) ?? 0)).ToList();
    }

    // ---------- Tableau de bord ----------

    /// <summary>Lacunes : celles du dernier diagnostic et les notions faibles d'après les réponses.</summary>
    private async Task<HashSet<string>> GapsAsync(Guid userId, CancellationToken ct)
    {
        var gaps = new HashSet<string>();
        var placement = await db.ExamAttempts.AsNoTracking()
            .Where(a => a.UserId == userId && a.Exam == Exam && a.Kind == ExamKinds.Placement && a.ResultJson != null)
            .OrderByDescending(a => a.SubmittedAt).Select(a => a.ResultJson).FirstOrDefaultAsync(ct);
        if (placement is not null && JsonSerializer.Deserialize<AttemptResult>(placement, ExamJson.Options)?.Diagnosis is { } d) gaps.UnionWith(d.Gaps);
        var weak = await db.ExamMasteries.AsNoTracking()
            .Where(m => m.UserId == userId && m.Exam == Exam && m.Key.StartsWith("skill:")).ToListAsync(ct);
        gaps.UnionWith(weak.Where(m => ExamLearning.IsWeak(m.Theta, m.Answers)).Select(m => m.Key[6..]));
        return gaps;
    }

    public async Task<OverviewView> OverviewAsync(Guid userId, CancellationToken ct)
    {
        var profile = await ProfileAsync(userId, ct);
        var attempts = await db.ExamAttempts.AsNoTracking().Where(a => a.UserId == userId && a.Exam == Exam)
            .OrderBy(a => a.StartedAt).ToListAsync(ct);
        var submitted = attempts.Where(a => a.SubmittedAt is not null).ToList();

        // Diagnostic et estimation (la plus récente évaluation qui en donne une).
        var placement = submitted.LastOrDefault(a => a.Kind == ExamKinds.Placement);
        var diagnosis = placement?.ResultJson is { } pj ? JsonSerializer.Deserialize<AttemptResult>(pj, ExamJson.Options)?.Diagnosis : null;
        var estimated = submitted.Where(a => ExamKinds.Estimated(a.Kind, a.Ref) && a.ResultJson is not null)
            .Select(a => (Attempt: a, Result: JsonSerializer.Deserialize<AttemptResult>(a.ResultJson!, ExamJson.Options)))
            .Where(x => x.Result?.Estimate is not null).ToList();
        var latest = estimated.LastOrDefault();
        var trend = estimated.Select(x => new TrendPoint(x.Attempt.Id, x.Attempt.Kind, x.Attempt.SubmittedAt!.Value,
            x.Result!.Listening?.Estimate?.Mid, x.Result.Reading?.Estimate?.Mid, x.Result.Estimate?.Mid)).TakeLast(12).ToList();
        int? gap = profile?.TargetScore is { } target && latest.Result?.Estimate is { } est ? target - est.Mid : null;

        // Maîtrise
        var masteries = await db.ExamMasteries.AsNoTracking().Where(m => m.UserId == userId && m.Exam == Exam).ToListAsync(ct);
        MasteryView Mastery(string key, ExamMastery? m) => new(key,
            m is { Answers: >= ExamLearning.MinAnswersToShow } ? ExamLearning.Percent(m.Theta) : null,
            m?.Answers ?? 0, m?.Correct ?? 0, m is not null && ExamLearning.IsWeak(m.Theta, m.Answers));
        var parts = ToeicExam.Parts.Select(p => Mastery($"part:{p.Number}", masteries.FirstOrDefault(m => m.Key == $"part:{p.Number}"))).ToList();
        var skills = masteries.Where(m => m.Key.StartsWith("skill:", StringComparison.Ordinal) && ToeicExam.Skill(m.Key[6..]) is not null)
            .Select(m => Mastery(m.Key, m)).OrderBy(m => m.Percent ?? 101).ThenByDescending(m => m.Answers).ToList();

        // Statistiques
        var since = Now.AddDays(-60);
        var answers = await db.ExamAnswers.AsNoTracking().Where(a => a.UserId == userId && a.Exam == Exam)
            .Select(a => new { a.Part, a.Skill, a.Correct, a.Choice, a.Seconds, a.AnsweredAt }).ToListAsync(ct);
        var given = answers.Where(a => a.Choice != null).ToList();
        var pace = new[] { 5, 6, 7 }.Select(p =>
        {
            var list = given.Where(a => a.Part == p && a.Seconds > 0).ToList();
            return new PaceView(p, list.Count > 0 ? (int)Math.Round(list.Average(a => a.Seconds)) : null, ToeicExam.TargetSeconds(p));
        }).ToList();
        var activeDays = given.Where(a => a.AnsweredAt > Now.AddDays(-14)).Select(a => a.AnsweredAt.Date).Distinct().Count();
        var stats = new StatsView(answers.Count, answers.Count(a => a.Correct),
            answers.Count > 0 ? (int)Math.Round(100.0 * answers.Count(a => a.Correct) / answers.Count) : null,
            pace, activeDays, (int)Math.Round(given.Sum(a => a.Seconds) / 60.0));
        var errors = answers.Where(a => a.AnsweredAt > since).GroupBy(a => a.Skill)
            .Select(g => new ErrorView(g.Key, g.Count(a => !a.Correct), g.Count()))
            .Where(e => e.Wrong >= 2).OrderByDescending(e => e.Wrong).ThenBy(e => (double)e.Wrong / e.Total).Take(5).ToList();

        var reviewsTotal = await db.ExamReviews.CountAsync(r => r.UserId == userId && r.Exam == Exam, ct);
        var reviewsDue = await db.ExamReviews.CountAsync(r => r.UserId == userId && r.Exam == Exam && r.NextReviewAt <= Now, ct);
        var progress = await LessonProgressAsync(userId, ct);
        var gaps = await GapsAsync(userId, ct);
        var next = NextLesson(progress, gaps);
        var mastered = progress.Values.Count(p => p.Status == "mastered");
        var weakSkill = masteries.Where(m => m.Key.StartsWith("skill:", StringComparison.Ordinal) && ExamLearning.IsWeak(m.Theta, m.Answers))
            .OrderBy(m => m.Theta).FirstOrDefault()?.Key[6..];
        var plan = Plan(profile, placement is not null, reviewsDue, next, weakSkill, parts, submitted, mastered);

        var recent = await Summaries(db.ExamAttempts.AsNoTracking().Where(a => a.UserId == userId && a.Exam == Exam && a.SubmittedAt != null)
            .OrderByDescending(a => a.SubmittedAt).Take(8), ct);
        var open = attempts.LastOrDefault(a => a.SubmittedAt is null && a.StartedAt > Now - ExamSessions.ResumeWindow
                                               && (a.ReadingDeadline is null || a.ReadingDeadline > Now));
        var resume = open is null ? null : (await Summaries(db.ExamAttempts.AsNoTracking().Where(a => a.Id == open.Id), ct)).FirstOrDefault();

        return new OverviewView(profile, placement is not null, diagnosis, latest.Result?.Estimate, latest.Attempt?.Kind, latest.Attempt?.SubmittedAt, gap,
            trend, parts, skills, stats, errors, reviewsDue, reviewsTotal, plan, mastered, catalog.Course.Lessons.Count(), next, recent, resume);
    }

    /// <summary>
    /// Plan du jour, dans le temps disponible : test de positionnement d'abord ; puis révisions dues, leçon suivante,
    /// entraînement ciblé sur la faiblesse principale ; un mini-examen par semaine ; un examen blanc toutes les deux
    /// semaines à l'approche de l'examen (4 semaines) ou une fois la moitié du parcours maîtrisée.
    /// </summary>
    public List<PlanStep> Plan(ExamProfileView? profile, bool placementDone, int reviewsDue, string? nextLesson, string? weakSkill,
        IReadOnlyList<MasteryView> parts, IReadOnlyList<ExamAttempt> submitted, int lessonsMastered)
    {
        if (!placementDone) return [new PlanStep("placement", null, 25, "placement")];
        var budget = profile?.MinutesPerDay ?? 20;
        var steps = new List<PlanStep>();
        var lessons = catalog.Course.Lessons.Count();

        // Un test ciblé (mini-examen sur quelques parties) ne remplace pas le mini-examen complet du plan.
        DateTime? Last(string kind) => submitted.Where(a => a.Kind == kind && (kind != ExamKinds.Mini || a.Ref is null)).Select(a => a.SubmittedAt).Max();
        var examSoon = profile?.DaysLeft is { } days && days <= 28;
        if ((examSoon || lessonsMastered * 2 >= lessons) && (Last(ExamKinds.Mock) is not { } mock || mock < Now.AddDays(-14)))
            steps.Add(new PlanStep("mock", catalog.Mocks.FirstOrDefault()?.Id, 120, "mock"));

        if (reviewsDue > 0)
        {
            var minutes = Math.Clamp(2 + reviewsDue, 5, 12);
            steps.Add(new PlanStep("review", null, minutes, "reviews"));
            budget -= minutes;
        }
        if (nextLesson is not null && catalog.Lesson(nextLesson) is { } lesson && budget >= 8)
        {
            steps.Add(new PlanStep("lesson", lesson.Id, lesson.Minutes, "lesson"));
            budget -= lesson.Minutes;
        }
        if (lessonsMastered >= 3 && (Last(ExamKinds.Mini) is not { } mini || mini < Now.AddDays(-7)) && steps.All(s => s.Kind != "mock"))
            steps.Add(new PlanStep("mini", null, 25, "mini"));
        else if (budget >= 8)
        {
            if (weakSkill is not null) steps.Add(new PlanStep("practice", $"skill:{weakSkill}", budget, "weak-skill"));
            else
            {
                var weakest = parts.Where(p => p.Percent is not null).OrderBy(p => p.Percent).FirstOrDefault()?.Key ?? "part:5";
                steps.Add(new PlanStep("practice", weakest, budget, "weak-part"));
            }
        }
        if (steps.Count == 0) steps.Add(new PlanStep("practice", null, Math.Max(5, budget), "weak-part"));
        return steps;
    }
}
