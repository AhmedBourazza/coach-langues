using System.Text.Json;
using CoachLangues.Api.Data;
using Microsoft.EntityFrameworkCore;

namespace CoachLangues.Api.Services.Exams;

public record GenerateRequest(int Part);
/// <param name="Generated">Questions ajoutées par cette demande (0 si le stock partagé en avait encore).</param>
/// <param name="Available">Questions générées de cette partie encore jamais vues par l'apprenant.</param>
public record GenerateResult(int Generated, int Available, bool Spent);

/// <summary>
/// Questions nouvelles, quand les questions écrites à la main d'une partie ont toutes été vues. Ordre des contrôles,
/// du moins cher au plus cher : stock partagé (questions déjà générées pour d'autres, jamais vues par l'apprenant) ;
/// génération par le modèle économique ; vérification sans modèle (<see cref="ItemValidator"/>, langue, doublons) ;
/// résolution à l'aveugle par le modèle (sans la clé) : une question dont la réponse trouvée diffère de la clé, ou jugée
/// ambiguë, est écartée. Une question générée n'est jamais présentée comme officielle.
/// </summary>
public class ItemGenerator(AppDbContext db, ICoachAiService ai, ToeicCatalog catalog, ILogger<ItemGenerator> logger)
{
    private const string Exam = ToeicExam.Id;

    /// <summary>Parties générées (la Part 1 dépend des photos de l'application : écrite à la main seulement).</summary>
    public static readonly int[] Parts = [2, 3, 4, 5, 6, 7];

    /// <summary>Questions demandées par appel (les petites questions sont groupées pour amortir l'appel).</summary>
    public static int BatchSize(int part) => part is 2 or 5 ? 5 : 1;

    public async Task<int> AvailableAsync(Guid userId, int part, CancellationToken ct)
    {
        var seen = db.ExamAnswers.Where(a => a.UserId == userId && a.Exam == Exam).Select(a => a.ItemId);
        var ids = await db.ExamGeneratedItems.AsNoTracking()
            .Where(r => r.Exam == Exam && r.Part == part && r.Status == "ok").Select(r => r.Id).ToListAsync(ct);
        var seenIds = await seen.Where(id => id.StartsWith(ExamSessions.GeneratedPrefix)).Distinct().ToListAsync(ct);
        return ids.Count(id => !seenIds.Contains(ExamSessions.GeneratedId(id)));
    }

    /// <summary>Génère, vérifie et garde les questions ; renvoie le nombre de questions valides ajoutées au stock.</summary>
    public async Task<int> GenerateAsync(int part, int difficulty, CancellationToken ct)
    {
        var topic = ItemValidator.Topics[Random.Shared.Next(ItemValidator.Topics.Length)];
        var json = await ai.GenerateAsync(System, Request(part, difficulty, topic), Schema, part is 7 or 6 or 4 or 3 ? 6000 : 4000, ct);
        var batch = Parse<GeneratedBatch>(json)?.Items ?? [];

        var fingerprints = (await db.ExamGeneratedItems.AsNoTracking().Where(r => r.Exam == Exam && r.Part == part).Select(r => r.Fingerprint).ToListAsync(ct))
            .Concat(catalog.Items.Values.Select(ItemValidator.Fingerprint)).ToHashSet();
        var candidates = new List<(ExamItem Item, ExamGeneratedItem Row)>();
        foreach (var raw in batch.Take(BatchSize(part)))
        {
            var row = new ExamGeneratedItem { Exam = Exam, Part = part, Difficulty = Math.Clamp(raw.Difficulty, 1, 3), Fingerprint = "", Json = "", Status = "rejected" };
            var item = raw.ToItem(ExamSessions.GeneratedId(row.Id), part);
            row.Json = JsonSerializer.Serialize(item, ExamJson.Options);
            row.Fingerprint = ItemValidator.Fingerprint(item);
            var problems = ItemValidator.Validate(item, generated: true);
            if (!fingerprints.Add(row.Fingerprint)) problems.Add("doublon d'une question existante");
            if (problems.Count > 0) row.Report = string.Join(" ; ", problems);
            else candidates.Add((item, row));
            db.ExamGeneratedItems.Add(row);
        }

        if (candidates.Count > 0) await SolveBlindAsync(candidates, ct);
        await db.SaveChangesAsync(ct);
        var added = candidates.Count(c => c.Row.Status == "ok");
        logger.LogInformation("Questions TOEIC générées : Part {Part}, {Added} gardées sur {Total}", part, added, batch.Count);
        return added;
    }

    /// <summary>Le modèle répond sans la clé ; on garde les questions où il trouve la clé sans les juger ambiguës.</summary>
    private async Task SolveBlindAsync(List<(ExamItem Item, ExamGeneratedItem Row)> candidates, CancellationToken ct)
    {
        var request = string.Join("\n\n", candidates.Select((c, n) => $"### SET {n + 1}\n{Blind(c.Item)}"));
        SolveBatch? solved;
        try
        {
            solved = Parse<SolveBatch>(await ai.GenerateAsync(SolveSystem, request, SolveSchema, 1500, ct));
        }
        catch (CoachAiException ex)
        {
            foreach (var c in candidates) c.Row.Report = $"résolution impossible ({ex.Message})";
            return;
        }
        for (var n = 0; n < candidates.Count; n++)
        {
            var (item, row) = candidates[n];
            var answers = solved?.Sets?.FirstOrDefault(s => s.Set == n + 1)?.Answers ?? [];
            var problems = new List<string>();
            for (var q = 0; q < item.Questions.Count; q++)
            {
                var a = answers.FirstOrDefault(x => x.Question == q + 1);
                if (a is null) problems.Add($"question {q + 1} : non résolue");
                else if (a.Ambiguous) problems.Add($"question {q + 1} : jugée ambiguë");
                else if (a.Answer != item.Questions[q].Answer) problems.Add($"question {q + 1} : réponse trouvée {(char)('A' + Math.Clamp(a.Answer, 0, 25))}, clé {(char)('A' + item.Questions[q].Answer)}");
            }
            row.Status = problems.Count == 0 ? "ok" : "rejected";
            row.Report = problems.Count == 0 ? null : string.Join(" ; ", problems);
        }
    }

    /// <summary>La question telle qu'un candidat la recevrait (transcription comprise pour l'écoute), sans la clé.</summary>
    public static string Blind(ExamItem item)
    {
        var lines = new List<string>();
        if (item.Part <= 4) lines.AddRange(ExamAudio.Segments(item).Select(s => $"[audio] {s.Text}"));
        if (item.Text is { } text) lines.Add(text);
        foreach (var p in item.Passages ?? []) lines.Add($"[{p.Kind}] {p.Title}\n{p.Body}");
        if (item.Graphic is { } g) lines.Add($"[graphic] {g.Title}\n" + string.Join("\n", g.Rows.Select(r => string.Join(" | ", r))));
        for (var q = 0; q < item.Questions.Count; q++)
        {
            var question = item.Questions[q];
            var blank = item.Part == 6 ? $"Blank [{q + 1}]" : question.Prompt ?? "Choose the best option.";
            lines.Add($"Question {q + 1}: {blank}");
            lines.AddRange(question.Options.Select((o, i) => $"  ({(char)('A' + i)}) {o}"));
        }
        return string.Join("\n", lines);
    }

    private static T? Parse<T>(string json)
    {
        try { return JsonSerializer.Deserialize<T>(json, ExamJson.Options); }
        catch (JsonException) { return default; }
    }

    // ---------- Consignes ----------

    public const string System = """
        You write ORIGINAL practice questions for a business-English listening and reading test (international workplace
        English). Never copy or paraphrase real published test questions; use fictional companies, people and places.
        Everyday workplace contexts only, neutral and inclusive; no brands, no politics, no web addresses, never name any
        test or testing organisation.
        Each question has exactly ONE defensible answer; distractors are plausible but clearly wrong for a stated reason
        (similar sound, wrong word form, wrong tense, detail not stated, opposite meaning…).
        The test content is in English. The explanation, each "why" and the tip are written in FRENCH for a French-speaking
        learner, addressed informally (« tu », never « vous »): the explanation proves the answer (for a grammar or vocabulary item it names the correct option word
        for word); "why" has one entry per option: an empty string for the correct option, otherwise why that option is
        wrong; the tip is one short strategy line.
        The answer index is 0-based. Vary the position of the correct answer.
        """;

    public static string Request(int part, int difficulty, string topic) => $"""
        Part: {part}. Difficulty: {difficulty} (1 = easy, 2 = medium, 3 = hard). Context: {topic}.
        {PartRules(part)}
        Voices: {string.Join(", ", ItemValidator.Voices)} (us/gb/au accent, w = woman, m = man). Mix accents.
        Skills you may use for this part: {string.Join(", ", ToeicExam.Skills.Where(s => s.Parts.Contains(part)).Select(s => s.Code))}.
        Return {BatchSize(part)} item(s) in "items". Random seed: {Guid.NewGuid():N}.
        """;

    private static string PartRules(int part) => part switch
    {
        2 => "Question-Response: \"lines\" has exactly ONE line (the question or statement, 4 to 16 words); \"voice\" is a DIFFERENT voice that reads the 3 responses. One question per item, 3 options (short spoken responses), no prompt. Typical traps: same-sound words, repeated words, answering a different question word.",
        3 => "Conversation: \"lines\" has 4 to 10 turns between 2 or 3 speakers (different voices), each turn at most 300 characters. Exactly 3 questions with a printed \"prompt\" and 4 options each, in the order the information is heard. Optionally one question about the speaker's intent in a quoted phrase (skill intent).",
        4 => "Talk: \"kind\" is one of message, announcement, advertisement, broadcast, meeting, tour, speech; \"lines\" are 2 to 4 consecutive segments read by ONE voice (250 to 1,200 characters in total, each segment at most 380 characters). Exactly 3 questions with a printed \"prompt\" and 4 options each.",
        5 => "Incomplete sentence: \"text\" is ONE business sentence (40 to 200 characters) with exactly one blank written ____. One question, no prompt, 4 options (single words or short phrases).",
        6 => "Text completion: \"text\" is a business text (email, notice, memo, article; 400 to 1,200 characters) with 4 blanks written [1], [2], [3], [4] in order. Exactly 4 questions without prompt, 4 options each; question n fills blank [n]; exactly one question inserts a full sentence (skill text-insert, options are 4 sentences).",
        7 => "Reading comprehension: \"passages\" has ONE document (kind among email, letter, memo, notice, article, advertisement, chat, text-message, form, invoice, schedule, webpage, review, announcement, report, brochure; 500 to 1,600 characters; for a chat, one line per message as \"Name (10:42): text\"). 2 to 4 questions with a printed \"prompt\" and 4 options each (skills locate, infer, synonym, not-true, intent-chat).",
        _ => "",
    };

    public const string SolveSystem = """
        You are an expert taking a business-English test. For each set, answer every question with the index (0 = A) of
        the single best option, using only the material given ([audio] lines are what is heard). Mark "ambiguous": true
        if two options could be defended or none is correct.
        """;

    public static readonly string Schema = $$"""
        { "type": "object", "additionalProperties": false, "required": ["items"],
          "properties": { "items": { "type": "array", "items": { "type": "object", "additionalProperties": false,
            "required": ["difficulty", "topic", "questions"],
            "properties": {
              "difficulty": { "type": "integer" },
              "topic": { "type": "string", "enum": [{{string.Join(", ", ItemValidator.Topics.Select(t => $"\"{t}\""))}}] },
              "kind": { "type": "string" },
              "voice": { "type": "string", "enum": [{{string.Join(", ", ItemValidator.Voices.Select(v => $"\"{v}\""))}}] },
              "lines": { "type": "array", "items": { "type": "object", "additionalProperties": false, "required": ["voice", "text"],
                "properties": { "voice": { "type": "string", "enum": [{{string.Join(", ", ItemValidator.Voices.Select(v => $"\"{v}\""))}}] }, "text": { "type": "string" } } } },
              "text": { "type": "string" },
              "passages": { "type": "array", "items": { "type": "object", "additionalProperties": false, "required": ["kind", "body"],
                "properties": { "kind": { "type": "string" }, "title": { "type": "string" }, "body": { "type": "string" } } } },
              "questions": { "type": "array", "items": { "type": "object", "additionalProperties": false,
                "required": ["options", "answer", "explanation", "why", "skill", "tip"],
                "properties": {
                  "prompt": { "type": "string" },
                  "options": { "type": "array", "items": { "type": "string" } },
                  "answer": { "type": "integer" },
                  "explanation": { "type": "string" },
                  "why": { "type": "array", "items": { "type": "string" } },
                  "skill": { "type": "string" },
                  "tip": { "type": "string" } } } } } } } } }
        """;

    public const string SolveSchema = """
        { "type": "object", "additionalProperties": false, "required": ["sets"],
          "properties": { "sets": { "type": "array", "items": { "type": "object", "additionalProperties": false, "required": ["set", "answers"],
            "properties": { "set": { "type": "integer" }, "answers": { "type": "array", "items": { "type": "object", "additionalProperties": false,
              "required": ["question", "answer", "ambiguous"],
              "properties": { "question": { "type": "integer" }, "answer": { "type": "integer" }, "ambiguous": { "type": "boolean" } } } } } } } } }
        """;

    // ---------- Réponses du modèle ----------

    private sealed record GeneratedBatch(List<GeneratedItem>? Items);

    private sealed record GeneratedQuestion(string? Prompt, List<string>? Options, int Answer, string? Explanation, List<string>? Why, string? Skill, string? Tip);

    private sealed record GeneratedItem(int Difficulty, string? Topic, string? Kind, string? Voice, List<ExamLine>? Lines, string? Text,
        List<ExamPassage>? Passages, List<GeneratedQuestion>? Questions)
    {
        public ExamItem ToItem(string id, int part)
        {
            static string? Clean(string? s) => string.IsNullOrWhiteSpace(s) ? null : s.Trim();
            var questions = (Questions ?? []).Select(q => new ExamQuestion(
                part is 3 or 4 or 7 ? Clean(q.Prompt) : null, (q.Options ?? []).Select(o => o.Trim()).ToList(), q.Answer, q.Explanation?.Trim() ?? "",
                q.Why?.Select((w, i) => i == q.Answer ? null : Clean(w)).ToList(), q.Skill ?? "", Clean(q.Tip))).ToList();
            return new ExamItem(id, part, Math.Clamp(Difficulty, 1, 3), Topic, questions, part == 4 ? Clean(Kind) : null, null,
                part == 2 ? Clean(Voice) : null, part <= 4 ? Lines : null, part is 5 or 6 ? Clean(Text) : null, part == 7 ? Passages : null,
                null, "generated");
        }
    }

    private sealed record SolveBatch(List<SolvedSet>? Sets);
    private sealed record SolvedSet(int Set, List<SolvedAnswer>? Answers);
    private sealed record SolvedAnswer(int Question, int Answer, bool Ambiguous);
}
