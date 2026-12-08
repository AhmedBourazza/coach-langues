using System.Text.Json;
using CoachLangues.Api.Data;
using Microsoft.EntityFrameworkCore;

namespace CoachLangues.Api.Services.Exams;

// ---------- Ce que voit l'apprenant : jamais la bonne réponse ni la transcription avant d'avoir répondu ----------

/// <param name="Options">null en Parts 1 et 2 : les réponses ne sont qu'entendues, comme à l'examen.</param>
public record QuestionView(int Index, string? Prompt, List<string>? Options, int OptionCount);
public record QuestionReveal(int Index, int Answer, List<string> Options, string Explanation, List<string?>? Why, string Skill, string? Tip);
public record ItemReveal(List<ExamLine>? Transcript, List<QuestionReveal> Questions);
/// <param name="Segments">Voix de chaque passage à écouter (le texte n'est envoyé qu'après la réponse).</param>
public record ItemView(string Id, int Part, int Difficulty, string? Topic, string? Kind, string? Photo, string? Text, List<ExamPassage>? Passages,
    ExamGraphic? Graphic, List<string> Segments, List<QuestionView> Questions, bool Generated, ItemReveal? Reveal = null);
public record AnswerView(string ItemId, int Question, int? Choice, bool Flagged, int Seconds, bool? Correct = null, QuestionReveal? Reveal = null,
    List<ExamLine>? Transcript = null);
public record AttemptView(Guid Id, string Kind, string? Ref, bool Feedback, bool Timed, string Phase, int? ReadingSeconds, int? ReadingRemaining,
    int Questions, List<ItemView> Items, List<AnswerView> Answers, bool Submitted, int? FreshLeft = null);

/// <summary>
/// Démarrage d'une séance. Difficulty (1 à 3, entraînement seulement) : niveau choisi par l'apprenant ; sans valeur, la
/// difficulté s'adapte à sa maîtrise. Ref d'un mini-examen : « parts:1,5 » pour un test ciblé sur ces parties.
/// </summary>
public record ExamStartRequest(string Kind, string? Ref = null, int? Count = null, bool? Timed = null, bool Fresh = false, int? Difficulty = null);
public record ExamAnswerRequest(string ItemId, int Question, int? Choice, int Seconds, bool Flagged = false);

// ---------- Bilan ----------

public record SectionResult(int Correct, int Total, ScoreRange? Estimate, string? Cefr);
public record PartResult(int Part, int Correct, int Total, int Unanswered, int? AverageSeconds, int TargetSeconds);
public record SkillResult(string Skill, string Domain, int Correct, int Total);
public record AbilityResult(string Ability, int Correct, int Total);
public record DomainScore(string Domain, int Correct, int Total, int Percent);
/// <param name="ReadingPace">Temps moyen par question de Reading en % du rythme conseillé (100 = dans les temps).</param>
public record Diagnosis(List<DomainScore> Domains, List<string> Strengths, List<string> Gaps, int? ReadingPace, string Level);
public record AttemptResult(int Correct, int Total, int Unanswered, SectionResult? Listening, SectionResult? Reading, ScoreRange? Estimate,
    List<PartResult> Parts, List<SkillResult> Skills, List<AbilityResult> Abilities, int? ReadingUsedSeconds, bool? Passed, Diagnosis? Diagnosis);
public record CorrectionView(ItemView Item, List<AnswerView> Answers);
public record ResultView(Guid Id, string Kind, string? Ref, DateTime StartedAt, DateTime SubmittedAt, AttemptResult Result, List<CorrectionView> Items);

public record AttemptEntry(string ItemId, List<int> Questions);

/// <summary>Refus métier : message (traduit à la sortie), statut HTTP et code facultatif pour le navigateur.</summary>
public class ExamException(string message, int status = 400, string? code = null) : Exception(message)
{
    public int Status { get; } = status;
    public string? Code { get; } = code;
}

public static class ExamKinds
{
    public const string Placement = "placement", Lesson = "lesson", Check = "check", Practice = "practice", Review = "review", Mini = "mini", Mock = "mock";
    public static readonly string[] All = [Placement, Lesson, Check, Practice, Review, Mini, Mock];
    /// <summary>Séances d'évaluation : correction à la fin seulement.</summary>
    public static bool Assessment(string kind) => kind is Placement or Check or Mini or Mock;
    /// <summary>
    /// Séances qui donnent une estimation de score (indicative). Un test ciblé (mini-examen sur quelques parties) n'en
    /// donne pas : une estimation de section tirée d'une seule partie serait trompeuse.
    /// </summary>
    public static bool Estimated(string kind, string? reference = null) => kind is Placement or Mock || (kind is Mini && reference is null);

    /// <summary>Parties d'un test ciblé (« parts:1,5 »), ou null pour un mini-examen complet.</summary>
    public static int[]? TargetedParts(string? reference)
    {
        if (reference is null) return null;
        if (!reference.StartsWith("parts:", StringComparison.Ordinal)) throw new ExamException("Test inconnu.");
        var parts = reference[6..].Split(',').Select(x => int.TryParse(x, out var n) ? n : 0).ToArray();
        if (parts.Length == 0 || parts.Any(p => p is < 1 or > 7) || parts.Distinct().Count() != parts.Length)
            throw new ExamException("Test inconnu.");
        return parts;
    }
}

/// <summary>
/// Les séances du TOEIC : choix des questions, réponses, chrono du Reading tenu par le serveur, remise, correction,
/// maîtrise (Elo) et révision espacée. Aucune de ces opérations n'appelle le modèle de langage.
/// </summary>
public class ExamSessions(AppDbContext db, ToeicCatalog catalog)
{
    public const string Exam = ToeicExam.Id;
    /// <summary>Délai de grâce après la fin du chrono (réseau) pour une réponse envoyée juste à temps.</summary>
    public const int GraceSeconds = 15;
    /// <summary>Une séance non remise se reprend pendant ce délai ; au-delà, on en recommence une.</summary>
    public static readonly TimeSpan ResumeWindow = TimeSpan.FromHours(12);

    private static DateTime Now => DateTime.UtcNow;

    // ---------- Questions : écrites à la main (catalogue) ou générées (base) ----------

    public const string GeneratedPrefix = "g-";
    public static string GeneratedId(Guid id) => $"{GeneratedPrefix}{id:N}";

    public static ExamItem? FromGenerated(ExamGeneratedItem row)
    {
        try
        {
            return JsonSerializer.Deserialize<ExamItem>(row.Json, ExamJson.Options) is { } item
                ? item with { Id = GeneratedId(row.Id), Source = "generated", Pool = "generated" }
                : null;
        }
        catch (JsonException) { return null; }
    }

    public async Task<Dictionary<string, ExamItem>> ItemsAsync(IEnumerable<string> ids, CancellationToken ct)
    {
        var result = new Dictionary<string, ExamItem>();
        var generated = new List<Guid>();
        foreach (var id in ids.Distinct())
            if (catalog.Item(id) is { } item) result[id] = item;
            else if (id.StartsWith(GeneratedPrefix, StringComparison.Ordinal) && Guid.TryParseExact(id[GeneratedPrefix.Length..], "N", out var g)) generated.Add(g);
        if (generated.Count > 0)
            foreach (var row in await db.ExamGeneratedItems.AsNoTracking().Where(r => generated.Contains(r.Id) && r.Exam == Exam).ToListAsync(ct))
                if (FromGenerated(row) is { } item) result[item.Id] = item;
        return result;
    }

    /// <summary>Questions générées valides de ces parties (partagées entre apprenants).</summary>
    private async Task<List<ExamItem>> GeneratedAsync(IReadOnlyCollection<int> parts, CancellationToken ct) =>
        (await db.ExamGeneratedItems.AsNoTracking()
            .Where(r => r.Exam == Exam && r.Status == "ok" && parts.Contains(r.Part))
            .OrderByDescending(r => r.CreatedAt).Take(400).ToListAsync(ct))
        .Select(FromGenerated).OfType<ExamItem>().ToList();

    // ---------- Vues ----------

    public static ItemView View(ExamItem item, IEnumerable<int>? questions = null, bool reveal = false)
    {
        var indexes = (questions ?? Enumerable.Range(0, item.Questions.Count)).ToList();
        var heard = item.Part is 1 or 2;
        return new ItemView(item.Id, item.Part, item.Difficulty, item.Topic, item.Kind, item.Photo, item.Text, item.Passages, item.Graphic,
            ExamAudio.Segments(item).Select(s => s.Voice).ToList(),
            indexes.Select(i => new QuestionView(i, item.Questions[i].Prompt, heard ? null : item.Questions[i].Options, item.Questions[i].Options.Count)).ToList(),
            item.Generated,
            reveal ? new ItemReveal(Transcript(item), indexes.Select(i => Reveal(item, i)).ToList()) : null);
    }

    public static QuestionReveal Reveal(ExamItem item, int index)
    {
        var q = item.Questions[index];
        return new QuestionReveal(index, q.Answer, q.Options, q.Explanation, q.Why, q.Skill, q.Tip);
    }

    /// <summary>Ce qui a été dit (Parts 1 à 4), dans l'ordre ; null pour le Reading.</summary>
    public static List<ExamLine>? Transcript(ExamItem item) =>
        item.Part <= 4 ? ExamAudio.Segments(item).Select(s => new ExamLine(s.Voice, s.Text)).ToList() : null;

    private static List<AttemptEntry> Entries(ExamAttempt attempt) =>
        JsonSerializer.Deserialize<List<AttemptEntry>>(attempt.EntriesJson, ExamJson.Options) ?? [];

    private async Task<ExamAttempt> OwnAsync(Guid userId, Guid attemptId, CancellationToken ct) =>
        await db.ExamAttempts.FirstOrDefaultAsync(a => a.Id == attemptId && a.UserId == userId && a.Exam == Exam, ct)
        ?? throw new ExamException("Séance introuvable.", 404);

    public async Task<AttemptView> GetAsync(Guid userId, Guid attemptId, CancellationToken ct)
    {
        var attempt = await OwnAsync(userId, attemptId, ct);
        if (attempt.SubmittedAt is null && Expired(attempt)) await FinishAsync(attempt, ct);
        return await ViewAsync(attempt, ct);
    }

    private static bool Expired(ExamAttempt attempt) =>
        attempt.ReadingDeadline is { } deadline && Now > deadline.AddSeconds(GraceSeconds);

    private async Task<AttemptView> ViewAsync(ExamAttempt attempt, CancellationToken ct, int? freshLeft = null)
    {
        var entries = Entries(attempt);
        var items = await ItemsAsync(entries.Select(e => e.ItemId), ct);
        var answers = await db.ExamAnswers.AsNoTracking().Where(a => a.AttemptId == attempt.Id).ToListAsync(ct);
        var views = entries.Where(e => items.ContainsKey(e.ItemId)).Select(e => View(items[e.ItemId], e.Questions)).ToList();
        var answerViews = answers.Select(a => AnswerOf(attempt, a, items.GetValueOrDefault(a.ItemId), entries, answers)).ToList();
        int? remaining = attempt.ReadingDeadline is { } d && attempt.SubmittedAt is null ? Math.Max(0, (int)Math.Ceiling((d - Now).TotalSeconds)) : null;
        return new AttemptView(attempt.Id, attempt.Kind, attempt.Ref, attempt.Feedback, attempt.Timed, attempt.Phase, attempt.ReadingSeconds, remaining,
            entries.Sum(e => e.Questions.Count), views, answerViews, attempt.SubmittedAt is not null, freshLeft);
    }

    /// <summary>
    /// Une réponse telle que l'apprenant peut la voir : correction immédiate en mode formatif (ou après la remise) ;
    /// la transcription d'un ensemble seulement quand toutes ses questions ont une réponse.
    /// </summary>
    private static AnswerView AnswerOf(ExamAttempt attempt, ExamAnswer a, ExamItem? item, List<AttemptEntry> entries, IReadOnlyCollection<ExamAnswer> all)
    {
        var open = attempt.SubmittedAt is not null || (attempt.Feedback && a.Choice is not null);
        if (!open || item is null) return new AnswerView(a.ItemId, a.Question, a.Choice, a.Flagged, a.Seconds);
        var expected = entries.FirstOrDefault(e => e.ItemId == a.ItemId)?.Questions ?? [];
        var complete = attempt.SubmittedAt is not null
                       || expected.All(q => all.Any(x => x.ItemId == a.ItemId && x.Question == q && x.Choice is not null));
        return new AnswerView(a.ItemId, a.Question, a.Choice, a.Flagged, a.Seconds, a.Correct, Reveal(item, a.Question),
            complete ? Transcript(item) : null);
    }

    // ---------- Création ----------

    public async Task<AttemptView> StartAsync(Guid userId, ExamStartRequest req, CancellationToken ct)
    {
        if (!ExamKinds.All.Contains(req.Kind)) throw new ExamException("Type de séance inconnu.");
        if (!req.Fresh)
        {
            var since = Now - ResumeWindow;
            var open = await db.ExamAttempts
                .Where(a => a.UserId == userId && a.Exam == Exam && a.SubmittedAt == null && a.Kind == req.Kind && a.Ref == req.Ref && a.StartedAt > since)
                .OrderByDescending(a => a.StartedAt).FirstOrDefaultAsync(ct);
            if (open is not null)
            {
                if (!Expired(open)) return await ViewAsync(open, ct);
                await FinishAsync(open, ct); // chrono écoulé pendant l'absence : remise automatique
            }
        }

        var seen = await SeenAsync(userId, ct);
        var mastery = await db.ExamMasteries.AsNoTracking().Where(m => m.UserId == userId && m.Exam == Exam).ToDictionaryAsync(m => m.Key, ct);
        int Target(ExamItem i) => ExamLearning.TargetDifficulty(mastery.GetValueOrDefault($"part:{i.Part}")?.Theta ?? 0, ToeicExam.Part(i.Part).Options);

        List<AttemptEntry> entries;
        bool feedback = !ExamKinds.Assessment(req.Kind), timed = false;
        int? readingSeconds = null, freshLeft = null;
        switch (req.Kind)
        {
            case ExamKinds.Placement:
                entries = Whole(catalog.Forms.GetValueOrDefault("placement") ?? throw new ExamException("Test introuvable.", 404));
                break;
            case ExamKinds.Mock:
                var form = req.Ref is null ? null : catalog.Forms.GetValueOrDefault(req.Ref);
                if (form is not { Kind: "mock" }) throw new ExamException("Examen blanc introuvable.", 404);
                entries = Whole(form);
                timed = true;
                readingSeconds = ToeicExam.ReadingMinutes * 60;
                break;
            case ExamKinds.Lesson or ExamKinds.Check:
            {
                var lesson = (req.Ref is null ? null : catalog.Lesson(req.Ref)) ?? throw new ExamException("Leçon introuvable.", 404);
                var examples = lesson.Blocks.Where(b => b.ItemId is not null).Select(b => b.ItemId!).ToHashSet();
                var pool = catalog.ForLesson(lesson).Where(i => !examples.Contains(i.Id)).ToList();
                // Jamais vues d'abord : la vérification porte sur d'autres questions que l'entraînement qui la précède.
                var picked = Pick(pool, req.Kind == ExamKinds.Lesson ? lesson.PracticeCount : lesson.CheckCount, seen, Target);
                // S'exercer : du plus facile au plus difficile.
                entries = Ordered(req.Kind == ExamKinds.Lesson ? picked.OrderBy(i => i.Difficulty) : picked).ToList();
                timed = req.Kind == ExamKinds.Check && lesson.Timed;
                break;
            }
            case ExamKinds.Practice:
            {
                var (parts, skill) = ParsePracticeRef(req.Ref, mastery);
                var candidates = catalog.Practice.Concat(await GeneratedAsync(parts, ct))
                    .Where(i => parts.Contains(i.Part) && (skill is null || i.Skills.Contains(skill))).ToList();
                var count = Math.Clamp(req.Count ?? 10, 3, 30);
                // Difficulté choisie : les questions de ce niveau d'abord (jamais vues avant), puis les plus proches.
                var picked = req.Difficulty is >= 1 and <= 3
                    ? Pick(candidates, count, seen, _ => req.Difficulty.Value, difficultyFirst: true)
                    : Pick(candidates, count, seen, Target);
                entries = Ordered(picked).ToList();
                timed = req.Timed == true;
                feedback = !timed;
                freshLeft = candidates.Count(i => !seen.ContainsKey(i.Id) && !picked.Contains(i));
                break;
            }
            case ExamKinds.Review:
                entries = await ReviewEntriesAsync(userId, mastery, seen, ct);
                break;
            default: // Mini : complet (toutes les parties) ou ciblé (« parts:… »)
            {
                var targeted = ExamKinds.TargetedParts(req.Ref);
                var candidates = catalog.Practice.Concat(await GeneratedAsync(targeted ?? [1, 2, 3, 4, 5, 6, 7], ct)).ToList();
                var picked = new List<ExamItem>();
                foreach (var (part, sets) in targeted is null ? MiniBlueprint : TargetedBlueprint.Where(b => targeted.Contains(b.Part)))
                    picked.AddRange(PickSets(candidates.Where(i => i.Part == part && (targeted is not null || part != 7 || i.Passages!.Count == 1)), sets, seen, Target));
                entries = Ordered(picked).ToList();
                timed = targeted is null || req.Timed != false;
                break;
            }
        }
        if (entries.Count == 0)
            throw req.Kind == ExamKinds.Review
                ? new ExamException("Rien à réviser pour le moment : reviens plus tard ou entraîne-toi librement.", 409, "nothing_due")
                : new ExamException("Aucune question disponible pour le moment.", 409);

        var items = await ItemsAsync(entries.Select(e => e.ItemId), ct);
        if (timed && readingSeconds is null)
        {
            var readingParts = entries.Where(e => items[e.ItemId].Part >= 5).SelectMany(e => e.Questions.Select(_ => items[e.ItemId].Part)).ToList();
            readingSeconds = readingParts.Count > 0 ? ToeicExam.ReadingSecondsFor(readingParts) : null;
        }
        var hasListening = entries.Any(e => items[e.ItemId].Part <= 4);
        var attempt = new ExamAttempt
        {
            UserId = userId, Exam = Exam, Kind = req.Kind, Ref = req.Ref, Feedback = feedback, Timed = timed && readingSeconds is not null,
            EntriesJson = JsonSerializer.Serialize(entries, ExamJson.Options),
            Phase = hasListening ? "listening" : "reading", ReadingSeconds = readingSeconds,
        };
        if (!hasListening && attempt.Timed) attempt.ReadingDeadline = Now.AddSeconds(readingSeconds!.Value);
        db.ExamAttempts.Add(attempt);
        await db.SaveChangesAsync(ct);
        return await ViewAsync(attempt, ct, freshLeft);
    }

    /// <summary>Mini-examen : environ 37 questions de toutes les parties (nombre d'ensembles par partie).</summary>
    public static readonly (int Part, int Sets)[] MiniBlueprint = [(1, 2), (2, 5), (3, 2), (4, 2), (5, 8), (6, 1), (7, 2)];

    /// <summary>Test ciblé : une dizaine de questions par partie choisie (nombre d'ensembles par partie).</summary>
    public static readonly (int Part, int Sets)[] TargetedBlueprint = [(1, 5), (2, 10), (3, 3), (4, 3), (5, 12), (6, 2), (7, 3)];

    private List<AttemptEntry> Whole(ExamForm form) =>
        form.ItemIds.Select(id => new AttemptEntry(id, Enumerable.Range(0, catalog.Item(id)!.Questions.Count).ToList())).ToList();

    /// <summary>Écoute d'abord, puis lecture, dans l'ordre des parties (comme à l'examen).</summary>
    private static IEnumerable<AttemptEntry> Ordered(IEnumerable<ExamItem> items) =>
        items.Select((item, order) => (item, order)).OrderBy(x => x.item.Part).ThenBy(x => x.order)
            .Select(x => new AttemptEntry(x.item.Id, Enumerable.Range(0, x.item.Questions.Count).ToList()));

    /// <summary>
    /// Choisit des ensembles jusqu'à atteindre le nombre de questions : jamais vus d'abord (puis les plus anciens),
    /// difficulté la plus proche de celle qui donne environ 70 % de réussite, hasard pour le reste.
    /// </summary>
    private static List<ExamItem> Pick(IReadOnlyList<ExamItem> candidates, int questions, IReadOnlyDictionary<string, DateTime> seen,
        Func<ExamItem, int> target, bool difficultyFirst = false)
    {
        var ordered = difficultyFirst
            ? Rank(candidates, seen, target).OrderBy(i => Math.Abs(i.Difficulty - target(i))) // tri stable : l'ordre de Rank reste
            : Rank(candidates, seen, target);
        var picked = new List<ExamItem>();
        var count = 0;
        foreach (var item in ordered)
        {
            if (count >= questions) break;
            if (count > 0 && count + item.Questions.Count > questions + 2) continue; // un ensemble trop grand pour la place restante
            picked.Add(item);
            count += item.Questions.Count;
        }
        return picked;
    }

    private static List<ExamItem> PickSets(IEnumerable<ExamItem> candidates, int sets, IReadOnlyDictionary<string, DateTime> seen, Func<ExamItem, int> target) =>
        Rank(candidates.ToList(), seen, target).Take(sets).ToList();

    private static IEnumerable<ExamItem> Rank(IReadOnlyList<ExamItem> candidates, IReadOnlyDictionary<string, DateTime> seen, Func<ExamItem, int> target) =>
        candidates
            .Select(i => (Item: i, Seen: seen.TryGetValue(i.Id, out var at) ? at : (DateTime?)null, Random: Random.Shared.Next()))
            .OrderBy(x => x.Seen is null ? 0 : 1)
            .ThenBy(x => x.Seen ?? DateTime.MinValue)
            .ThenBy(x => Math.Abs(x.Item.Difficulty - target(x.Item)))
            .ThenBy(x => x.Random)
            .Select(x => x.Item);

    /// <summary>« part:5 », « skill:word-form » ; sans précision : la partie la moins maîtrisée.</summary>
    private static (int[] Parts, string? Skill) ParsePracticeRef(string? reference, IReadOnlyDictionary<string, ExamMastery> mastery)
    {
        if (reference?.StartsWith("part:", StringComparison.Ordinal) == true && int.TryParse(reference[5..], out var part) && part is >= 1 and <= 7)
            return ([part], null);
        if (reference?.StartsWith("skill:", StringComparison.Ordinal) == true && ToeicExam.Skill(reference[6..]) is { } skill)
            return (skill.Parts, skill.Code);
        if (reference is not null) throw new ExamException("Entraînement inconnu.");
        var weakest = ToeicExam.Parts.Select(p => p.Number)
            .OrderBy(p => mastery.GetValueOrDefault($"part:{p}") is { Answers: >= ExamLearning.MinAnswersToShow } m ? m.Theta : 0).First();
        return ([weakest], null);
    }

    /// <summary>Questions déjà vues par l'apprenant, avec la date de la dernière réponse.</summary>
    private async Task<Dictionary<string, DateTime>> SeenAsync(Guid userId, CancellationToken ct) =>
        await db.ExamAnswers.AsNoTracking().Where(a => a.UserId == userId && a.Exam == Exam)
            .GroupBy(a => a.ItemId).Select(g => new { g.Key, Last = g.Max(a => a.AnsweredAt) })
            .ToDictionaryAsync(x => x.Key, x => x.Last, ct);

    /// <summary>
    /// Révision : les questions ratées dont la date est venue (12 au plus), puis quelques questions nouvelles sur les
    /// notions faibles à retravailler (3 par notion, 2 notions au plus).
    /// </summary>
    private async Task<List<AttemptEntry>> ReviewEntriesAsync(Guid userId, IReadOnlyDictionary<string, ExamMastery> mastery,
        IReadOnlyDictionary<string, DateTime> seen, CancellationToken ct)
    {
        var due = await db.ExamReviews.AsNoTracking()
            .Where(r => r.UserId == userId && r.Exam == Exam && r.NextReviewAt <= Now)
            .OrderBy(r => r.NextReviewAt).Take(12).ToListAsync(ct);
        var known = await ItemsAsync(due.Select(r => r.ItemId), ct);
        var picked = due.Where(r => known.TryGetValue(r.ItemId, out var i) && r.Question < i.Questions.Count)
            .GroupBy(r => r.ItemId)
            .Select(g => (Item: known[g.Key], Questions: g.Select(r => r.Question).Order().ToList()))
            .ToList();

        var drills = mastery.Values
            .Where(m => m.Key.StartsWith("skill:", StringComparison.Ordinal) && m.NextDrillAt is { } at && at <= Now)
            .OrderBy(m => m.Theta).Take(2).ToList();
        if (drills.Count > 0)
        {
            var taken = picked.Select(p => p.Item.Id).ToHashSet();
            var parts = drills.SelectMany(d => ToeicExam.Skill(d.Key[6..])?.Parts ?? []).Distinct().ToList();
            var pool = catalog.Practice.Concat(await GeneratedAsync(parts, ct)).ToList();
            foreach (var drill in drills)
            {
                var skill = drill.Key[6..];
                var target = ExamLearning.TargetDifficulty(drill.Theta);
                foreach (var item in Pick(pool.Where(i => i.Skills.Contains(skill) && !taken.Contains(i.Id)).ToList(), 3, seen, _ => target))
                {
                    taken.Add(item.Id);
                    picked.Add((item, Enumerable.Range(0, item.Questions.Count).ToList()));
                }
            }
        }
        return picked.OrderBy(p => p.Item.Part).Select(p => new AttemptEntry(p.Item.Id, p.Questions)).ToList();
    }

    // ---------- Réponses ----------

    public async Task<AnswerView> AnswerAsync(Guid userId, Guid attemptId, ExamAnswerRequest req, CancellationToken ct)
    {
        var attempt = await OwnAsync(userId, attemptId, ct);
        if (attempt.SubmittedAt is not null) throw new ExamException("Cette séance est terminée.", 409, "submitted");
        var entries = Entries(attempt);
        var entry = entries.FirstOrDefault(e => e.ItemId == req.ItemId);
        var item = entry is null ? null : (await ItemsAsync([req.ItemId], ct)).GetValueOrDefault(req.ItemId);
        if (entry is null || item is null || !Questions(entry, item).Contains(req.Question)) throw new ExamException("Question introuvable.", 404);
        var question = item.Questions[req.Question];
        if (req.Choice is { } c && (c < 0 || c >= question.Options.Count)) throw new ExamException("Réponse invalide, réessaie.");

        if (attempt.Timed)
        {
            if (item.Part <= 4 && attempt.Phase != "listening") throw new ExamException("La partie écoute est close.", 409, "listening_closed");
            if (item.Part >= 5 && attempt.Phase == "listening") throw new ExamException("Commence d'abord la partie lecture.", 409, "reading_not_started");
            if (Expired(attempt)) throw new ExamException("Le temps est écoulé.", 409, "time_up");
        }

        var answer = await db.ExamAnswers.FirstOrDefaultAsync(a => a.AttemptId == attempt.Id && a.ItemId == req.ItemId && a.Question == req.Question, ct);
        var locked = attempt.Feedback && answer?.Choice is not null; // corrigée : on ne change plus sa réponse
        if (answer is null)
        {
            answer = new ExamAnswer
            {
                AttemptId = attempt.Id, UserId = userId, Exam = Exam, ItemId = item.Id, Question = req.Question, Part = item.Part,
                Skill = question.Skill, Difficulty = item.Difficulty,
            };
            db.ExamAnswers.Add(answer);
        }
        if (!locked)
        {
            answer.Choice = req.Choice;
            answer.Correct = req.Choice == question.Answer;
            answer.AnsweredAt = Now;
        }
        answer.Flagged = req.Flagged;
        answer.Seconds = Math.Clamp(Math.Max(answer.Seconds, req.Seconds), 0, 3600);
        try
        {
            await db.SaveChangesAsync(ct);
        }
        catch (DbUpdateException) when (db.Entry(answer).State == EntityState.Added)
        {
            // Même question envoyée deux fois en même temps (double clic) : la première réponse est gardée.
            db.Entry(answer).State = EntityState.Detached;
            answer = await db.ExamAnswers.FirstAsync(a => a.AttemptId == attempt.Id && a.ItemId == req.ItemId && a.Question == req.Question, ct);
            locked = true;
        }

        if (attempt.Feedback && !locked && answer.Choice is not null)
            await LearnAsync(userId, attempt.Kind, [(item, answer)], ct);

        var all = await db.ExamAnswers.AsNoTracking().Where(a => a.AttemptId == attempt.Id && a.ItemId == item.Id).ToListAsync(ct);
        return AnswerOf(attempt, answer, item, entries, all);
    }

    private static IReadOnlyList<int> Questions(AttemptEntry entry, ExamItem item) =>
        entry.Questions.Count > 0 ? entry.Questions : Enumerable.Range(0, item.Questions.Count).ToList();

    /// <summary>Passe au Reading : l'écoute est close et le chrono du Reading démarre (séances chronométrées).</summary>
    public async Task<AttemptView> StartReadingAsync(Guid userId, Guid attemptId, CancellationToken ct)
    {
        var attempt = await OwnAsync(userId, attemptId, ct);
        if (attempt.SubmittedAt is null && attempt.Phase == "listening")
        {
            attempt.Phase = "reading";
            if (attempt.Timed && attempt.ReadingSeconds is { } seconds) attempt.ReadingDeadline = Now.AddSeconds(seconds);
            await db.SaveChangesAsync(ct);
        }
        return await ViewAsync(attempt, ct);
    }

    // ---------- Remise et bilan ----------

    public async Task<ResultView> SubmitAsync(Guid userId, Guid attemptId, CancellationToken ct)
    {
        var attempt = await OwnAsync(userId, attemptId, ct);
        if (attempt.SubmittedAt is null) await FinishAsync(attempt, ct);
        return await ResultAsync(userId, attemptId, ct);
    }

    /// <summary>
    /// Clôt la séance : une question sans réponse compte comme fausse (pas de pénalité au TOEIC : il faut toujours
    /// répondre) ; calcule le bilan ; en évaluation, met à jour maîtrise et révisions avec les réponses finales.
    /// </summary>
    private async Task FinishAsync(ExamAttempt attempt, CancellationToken ct)
    {
        var entries = Entries(attempt);
        var items = await ItemsAsync(entries.Select(e => e.ItemId), ct);
        var answers = await db.ExamAnswers.Where(a => a.AttemptId == attempt.Id).ToListAsync(ct);
        var submittedAt = Now;
        var unanswered = new List<ExamAnswer>();
        foreach (var entry in entries.Where(e => items.ContainsKey(e.ItemId)))
        {
            var item = items[entry.ItemId];
            foreach (var q in Questions(entry, item))
            {
                var answer = answers.FirstOrDefault(a => a.ItemId == item.Id && a.Question == q);
                if (answer is null)
                {
                    answer = new ExamAnswer
                    {
                        AttemptId = attempt.Id, UserId = attempt.UserId, Exam = Exam, ItemId = item.Id, Question = q, Part = item.Part,
                        Skill = item.Questions[q].Skill, Difficulty = item.Difficulty, AnsweredAt = submittedAt,
                    };
                    db.ExamAnswers.Add(answer);
                    answers.Add(answer);
                    unanswered.Add(answer);
                }
                else if (answer.Choice is null) unanswered.Add(answer);
            }
        }

        var result = Compute(attempt, items, answers, submittedAt);
        attempt.SubmittedAt = submittedAt;
        attempt.Phase = "done";
        attempt.Correct = result.Correct;
        attempt.Total = result.Total;
        attempt.ListeningScore = result.Listening?.Estimate?.Mid;
        attempt.ReadingScore = result.Reading?.Estimate?.Mid;
        attempt.ResultJson = JsonSerializer.Serialize(result, ExamJson.Options);
        await db.SaveChangesAsync(ct);

        // Correction à la fin : toutes les réponses comptent maintenant. Correction immédiate : chaque réponse a déjà
        // compté ; une question laissée sans réponse (séance arrêtée avant la fin) ne compte pas.
        var learn = attempt.Feedback ? [] : answers;
        if (learn.Count > 0)
            await LearnAsync(attempt.UserId, attempt.Kind, learn.Where(a => items.ContainsKey(a.ItemId)).Select(a => (items[a.ItemId], a)).ToList(), ct);
    }

    public static AttemptResult Compute(ExamAttempt attempt, IReadOnlyDictionary<string, ExamItem> items, IReadOnlyList<ExamAnswer> answers, DateTime now)
    {
        var known = answers.Where(a => items.ContainsKey(a.ItemId)).ToList();
        int Correct(IEnumerable<ExamAnswer> list) => list.Count(a => a.Correct);

        SectionResult? Section(string section)
        {
            var list = known.Where(a => ToeicExam.SectionOf(a.Part) == section).ToList();
            if (list.Count == 0) return null;
            var estimate = ExamKinds.Estimated(attempt.Kind, attempt.Ref) && list.Count >= 10 ? ToeicExam.Estimate(Correct(list), list.Count) : null;
            return new SectionResult(Correct(list), list.Count, estimate, estimate is null ? null : ToeicExam.Cefr(section, estimate.Mid));
        }
        var listening = Section(ToeicExam.Listening);
        var reading = Section(ToeicExam.Reading);
        ScoreRange? total = listening?.Estimate is { } l && reading?.Estimate is { } r
            ? ToeicExam.Total(l, r, ToeicExam.Margin(listening.Correct, listening.Total), ToeicExam.Margin(reading.Correct, reading.Total))
            : null;

        var parts = known.GroupBy(a => a.Part).OrderBy(g => g.Key).Select(g =>
        {
            var timedAnswers = g.Where(a => a.Choice is not null && a.Seconds > 0).ToList();
            return new PartResult(g.Key, Correct(g), g.Count(), g.Count(a => a.Choice is null),
                timedAnswers.Count > 0 ? (int)Math.Round(timedAnswers.Average(a => a.Seconds)) : null, ToeicExam.TargetSeconds(g.Key));
        }).ToList();
        var skills = known.GroupBy(a => a.Skill).Select(g => new SkillResult(g.Key, ToeicExam.Skill(g.Key)?.Domain ?? "reading", Correct(g), g.Count()))
            .OrderBy(s => (double)s.Correct / s.Total).ThenBy(s => s.Skill, StringComparer.Ordinal).ToList();
        var abilities = known.GroupBy(a => ToeicExam.Skill(a.Skill)?.Ability ?? "")
            .Where(g => g.Key.Length > 0).OrderBy(g => g.Key, StringComparer.Ordinal)
            .Select(g => new AbilityResult(g.Key, Correct(g), g.Count())).ToList();

        int? readingUsed = attempt.ReadingDeadline is { } deadline && attempt.ReadingSeconds is { } seconds
            ? Math.Clamp((int)((now < deadline ? now : deadline) - deadline.AddSeconds(-seconds)).TotalSeconds, 0, seconds)
            : known.Where(a => a.Part >= 5).Sum(a => a.Seconds) is var s && s > 0 ? s : null;

        bool? passed = attempt.Kind == ExamKinds.Check && known.Count > 0 ? (double)Correct(known) / known.Count >= ExamLearning.MasteryThreshold : null;
        var diagnosis = attempt.Kind == ExamKinds.Placement ? Diagnose(known, listening, reading) : null;
        return new AttemptResult(Correct(known), known.Count, known.Count(a => a.Choice is null), listening, reading, total, parts, skills, abilities,
            readingUsed, passed, diagnosis);
    }

    /// <summary>
    /// Diagnostic du test de positionnement : réussite par domaine (écoute, lecture, grammaire, vocabulaire), points
    /// forts et lacunes par notion, rythme en Reading par rapport au rythme conseillé, niveau CECRL indicatif.
    /// </summary>
    public static Diagnosis Diagnose(IReadOnlyList<ExamAnswer> answers, SectionResult? listening, SectionResult? reading)
    {
        var domains = ToeicExam.Domains.Select(d =>
        {
            var list = answers.Where(a => ToeicExam.Skill(a.Skill)?.Domain == d).ToList();
            return new DomainScore(d, list.Count(a => a.Correct), list.Count, list.Count == 0 ? 0 : (int)Math.Round(100.0 * list.Count(a => a.Correct) / list.Count));
        }).ToList();
        var bySkill = answers.GroupBy(a => a.Skill).Select(g => (Skill: g.Key, Rate: (double)g.Count(a => a.Correct) / g.Count(), Count: g.Count())).ToList();
        var strengths = bySkill.Where(s => s.Count >= 2 && s.Rate >= 0.75).OrderByDescending(s => s.Rate).Select(s => s.Skill).Take(4).ToList();
        var gaps = bySkill.Where(s => s.Rate <= 0.5).OrderBy(s => s.Rate).ThenByDescending(s => s.Count).Select(s => s.Skill).Take(5).ToList();

        var timed = answers.Where(a => a.Part >= 5 && a.Choice is not null && a.Seconds > 0).ToList();
        int? pace = timed.Count >= 5
            ? (int)Math.Round(100.0 * timed.Sum(a => a.Seconds) / timed.Sum(a => ToeicExam.TargetSeconds(a.Part)))
            : null;

        // Niveau : le plus bas des deux sections (repères CECRL d'ETS), sinon celui de la section disponible.
        var levels = new[] { listening?.Cefr, reading?.Cefr }.OfType<string>().ToList();
        string[] order = ["<A1", "A1", "A2", "B1", "B2", "C1"];
        var level = levels.Count == 0 ? "?" : levels.OrderBy(l => Array.IndexOf(order, l)).First();
        return new Diagnosis(domains, strengths, gaps, pace, level);
    }

    public async Task<ResultView> ResultAsync(Guid userId, Guid attemptId, CancellationToken ct)
    {
        var attempt = await db.ExamAttempts.AsNoTracking().FirstOrDefaultAsync(a => a.Id == attemptId && a.UserId == userId && a.Exam == Exam, ct)
                      ?? throw new ExamException("Séance introuvable.", 404);
        if (attempt.SubmittedAt is null || attempt.ResultJson is null) throw new ExamException("Cette séance n'est pas encore terminée.", 409, "not_submitted");
        var entries = Entries(attempt);
        var items = await ItemsAsync(entries.Select(e => e.ItemId), ct);
        var answers = await db.ExamAnswers.AsNoTracking().Where(a => a.AttemptId == attempt.Id).ToListAsync(ct);
        var corrections = entries.Where(e => items.ContainsKey(e.ItemId)).Select(e =>
        {
            var item = items[e.ItemId];
            var questions = Questions(e, item);
            return new CorrectionView(View(item, questions, reveal: true),
                answers.Where(a => a.ItemId == item.Id).OrderBy(a => a.Question)
                    .Select(a => new AnswerView(a.ItemId, a.Question, a.Choice, a.Flagged, a.Seconds, a.Correct)).ToList());
        }).ToList();
        var result = JsonSerializer.Deserialize<AttemptResult>(attempt.ResultJson, ExamJson.Options)!;
        return new ResultView(attempt.Id, attempt.Kind, attempt.Ref, attempt.StartedAt, attempt.SubmittedAt.Value, result, corrections);
    }

    // ---------- Apprentissage ----------

    /// <summary>
    /// Met à jour la maîtrise (partie et notion), la révision espacée et les statistiques des questions générées.
    /// Une réponse fausse entre en révision (boîte 1) ; en révision, une bonne réponse fait monter d'une boîte (retirée
    /// après la dernière), une fausse ramène en boîte 1.
    /// </summary>
    private async Task LearnAsync(Guid userId, string kind, IReadOnlyList<(ExamItem Item, ExamAnswer Answer)> answers, CancellationToken ct)
    {
        if (answers.Count == 0) return;
        var keys = answers.SelectMany(x => new[] { $"part:{x.Item.Part}", $"skill:{x.Answer.Skill}" }).Distinct().ToList();
        var masteries = await db.ExamMasteries.Where(m => m.UserId == userId && m.Exam == Exam && keys.Contains(m.Key)).ToDictionaryAsync(m => m.Key, ct);
        var itemIds = answers.Select(x => x.Item.Id).Distinct().ToList();
        var reviews = await db.ExamReviews.Where(r => r.UserId == userId && r.Exam == Exam && itemIds.Contains(r.ItemId)).ToListAsync(ct);
        var now = Now;

        foreach (var (item, answer) in answers)
        {
            var options = ToeicExam.Part(item.Part).Options;
            foreach (var key in new[] { $"part:{item.Part}", $"skill:{answer.Skill}" })
            {
                if (!masteries.TryGetValue(key, out var m))
                {
                    m = new ExamMastery { UserId = userId, Exam = Exam, Key = key };
                    db.ExamMasteries.Add(m);
                    masteries[key] = m;
                }
                m.Theta = ExamLearning.Update(m.Theta, m.Answers, item.Difficulty, options, answer.Correct);
                m.Answers++;
                if (answer.Correct) m.Correct++;
                m.UpdatedAt = now;
            }

            var review = reviews.FirstOrDefault(r => r.ItemId == item.Id && r.Question == answer.Question);
            if (kind == ExamKinds.Review && review is not null)
            {
                if (ExamLearning.NextBox(review.Box, answer.Correct) is { } box)
                {
                    if (!answer.Correct) review.Lapses++;
                    review.Box = box;
                    review.NextReviewAt = now + ExamLearning.Interval(box);
                }
                else
                {
                    db.ExamReviews.Remove(review);
                    reviews.Remove(review);
                }
            }
            else if (!answer.Correct)
            {
                if (review is null)
                {
                    review = new ExamReview { UserId = userId, Exam = Exam, ItemId = item.Id, Question = answer.Question };
                    db.ExamReviews.Add(review);
                    reviews.Add(review);
                }
                else review.Lapses++;
                review.Box = 1;
                review.NextReviewAt = now + ExamLearning.Interval(1);
            }
        }

        // Notions faibles : reproposées en révision bientôt ; une notion redevenue solide n'y revient plus.
        foreach (var m in masteries.Values.Where(m => m.Key.StartsWith("skill:", StringComparison.Ordinal)))
            m.NextDrillAt = ExamLearning.IsWeak(m.Theta, m.Answers)
                ? (m.NextDrillAt is { } at && at > now ? at : now + ExamLearning.DrillInterval(m.Theta))
                : null;

        // Statistiques des questions générées (repérer une question trop facile, trop dure ou douteuse).
        foreach (var group in answers.Where(x => x.Item.Generated).GroupBy(x => x.Item.Id))
            if (Guid.TryParseExact(group.Key[GeneratedPrefix.Length..], "N", out var id) && await db.ExamGeneratedItems.FindAsync([id], ct) is { } row)
            {
                row.Answers += group.Count();
                row.Correct += group.Count(x => x.Answer.Correct);
            }
        await db.SaveChangesAsync(ct);
    }
}
