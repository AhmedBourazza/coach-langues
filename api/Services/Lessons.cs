using System.Text.Json;
using System.Text.Json.Serialization;
using CoachLangues.Api.Data;
using Microsoft.EntityFrameworkCore;

namespace CoachLangues.Api.Services;

// ---------- Contenu d'une unité ----------
public record LessonWord(string Term, string Translation, string Example);
public record GrammarExample(string Target, string Translation);
public record GrammarPoint(string Title, string Explanation, List<GrammarExample> Examples);

/// <summary>
/// Un exercice. Types : choice (QCM), gap (texte à trous), order (remettre les mots dans l'ordre),
/// translate (traduire vers la langue apprise), listen (écrire la phrase entendue).
/// </summary>
public record Exercise(
    string Type, string Prompt, string? Sentence, List<string>? Options, int? AnswerIndex,
    List<string>? Answers, List<string>? Words, string Explanation);

public record LessonContent(
    List<LessonWord> Words, GrammarPoint Grammar, List<Exercise> Exercises, List<Exercise> Quiz, List<string> Missions);

/// <summary>Génère le contenu des unités (une fois par langue apprise / maternelle) et le garde en base.</summary>
public class LessonService(AppDbContext db, ICoachAiService ai, ILogger<LessonService> logger)
{
    public static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web)
    {
        DefaultIgnoreCondition = JsonIgnoreCondition.WhenWritingNull,
    };

    public async Task<LessonContent> GetAsync(UnitDefinition unit, string target, string native, CancellationToken ct)
    {
        var cached = await db.UnitContents.AsNoTracking()
            .SingleOrDefaultAsync(c => c.UnitId == unit.Id && c.TargetLanguage == target && c.NativeLanguage == native, ct);
        if (cached is not null) return JsonSerializer.Deserialize<LessonContent>(cached.Json, Json)!;

        LessonContent? content = null;
        for (var attempt = 1; attempt <= 2 && content is null; attempt++)
        {
            var raw = await ai.GenerateLessonAsync(unit, target, native, ct);
            content = Validate(raw, unit);
            if (content is null) logger.LogWarning("Contenu de l'unité {Unit} rejeté (essai {Attempt})", unit.Id, attempt);
        }
        if (content is null) throw new CoachAiException("Le service est indisponible pour le moment.");

        db.UnitContents.Add(new UnitContent
        {
            UnitId = unit.Id, TargetLanguage = target, NativeLanguage = native, Json = JsonSerializer.Serialize(content, Json),
        });
        try { await db.SaveChangesAsync(ct); }
        catch (DbUpdateException)
        {
            // Un autre apprenant l'a généré au même moment : on garde le sien, pour que tout le monde ait le même.
            db.ChangeTracker.Clear();
            var other = await db.UnitContents.AsNoTracking()
                .SingleAsync(c => c.UnitId == unit.Id && c.TargetLanguage == target && c.NativeLanguage == native, ct);
            return JsonSerializer.Deserialize<LessonContent>(other.Json, Json)!;
        }
        return content;
    }

    /// <summary>
    /// Vérifie le contenu généré et écarte les exercices incohérents (réponse hors des choix, trou absent,
    /// mots à remettre en ordre qui ne forment pas la réponse…). Null si trop peu de contenu valable.
    /// </summary>
    public static LessonContent? Validate(LessonContent? c, UnitDefinition unit)
    {
        if (c is null) return null;
        var words = (c.Words ?? []).Where(w => !string.IsNullOrWhiteSpace(w.Term) && !string.IsNullOrWhiteSpace(w.Translation))
            .DistinctBy(w => w.Term.Trim().ToLowerInvariant()).Take(12).ToList();
        var exercises = (c.Exercises ?? []).Select(Clean).OfType<Exercise>().Take(12).ToList();
        var quiz = (c.Quiz ?? []).Select(Clean).Where(e => e?.Type is "choice" or "gap").OfType<Exercise>().Take(8).ToList();
        var missions = (c.Missions ?? []).Where(m => !string.IsNullOrWhiteSpace(m)).ToList();
        if (missions.Count != unit.Missions.Length) missions = [.. unit.Missions];

        if (words.Count < 5 || exercises.Count < 6 || quiz.Count < 5 || c.Grammar is null
            || string.IsNullOrWhiteSpace(c.Grammar.Explanation))
            return null;
        return new LessonContent(words, c.Grammar with { Examples = c.Grammar.Examples ?? [] }, exercises, quiz, missions);
    }

    private static Exercise? Clean(Exercise? e)
    {
        if (e is null || string.IsNullOrWhiteSpace(e.Prompt)) return null;
        switch (e.Type)
        {
            case "choice":
                var options = (e.Options ?? []).Where(o => !string.IsNullOrWhiteSpace(o)).ToList();
                if (options.Count is < 2 or > 5 || e.AnswerIndex is not { } i || i < 0 || i >= options.Count) return null;
                if (options.Distinct(StringComparer.OrdinalIgnoreCase).Count() != options.Count) return null;
                return e with { Options = options, Answers = null, Words = null };
            case "gap":
                if (e.Sentence is null || e.Sentence.Split("___").Length != 2) return null;
                var gapAnswers = (e.Answers ?? []).Where(a => !string.IsNullOrWhiteSpace(a)).ToList();
                return gapAnswers.Count == 0 ? null : e with { Answers = gapAnswers, Options = null, AnswerIndex = null, Words = null };
            case "order":
                var answer = e.Answers?.FirstOrDefault();
                var tokens = e.Words ?? [];
                if (answer is null || tokens.Count < 3) return null;
                var expected = Tokens(answer);
                if (!expected.Order().SequenceEqual(tokens.Select(t => Corrections.Normalize(t)).Order())) return null;
                // Les mots sont mélangés ici (le modèle les donne parfois déjà dans l'ordre).
                var shuffled = tokens.OrderBy(t => StableHash(t + answer)).ToList();
                if (shuffled.Select(t => Corrections.Normalize(t)).SequenceEqual(expected)) shuffled.Reverse();
                return e with { Words = shuffled, Answers = [answer], Options = null, AnswerIndex = null };
            case "translate":
            case "listen":
                var answers = (e.Answers ?? []).Where(a => !string.IsNullOrWhiteSpace(a)).ToList();
                if (answers.Count == 0 || (e.Type == "translate" && string.IsNullOrWhiteSpace(e.Sentence))) return null;
                return e with { Answers = answers, Options = null, AnswerIndex = null, Words = null };
            default:
                return null;
        }
    }

    private static List<string> Tokens(string s) =>
        Corrections.Normalize(s).Split(' ', StringSplitOptions.RemoveEmptyEntries).ToList();

    private static int StableHash(string s)
    {
        unchecked
        {
            var h = 23;
            foreach (var ch in s) h = h * 31 + ch;
            return h;
        }
    }

    /// <summary>Une réponse est juste si elle correspond à une réponse acceptée (sans tenir compte de la casse ni de la ponctuation).</summary>
    public static bool IsCorrect(Exercise e, string? answer)
    {
        if (answer is null) return false;
        if (e.Type == "choice") return int.TryParse(answer, out var i) && i == e.AnswerIndex;
        var given = Expand(Corrections.Normalize(answer));
        return (e.Answers ?? []).Any(a => Expand(Corrections.Normalize(a)) == given);
    }

    // Formes contractées anglaises : « I'm » et « I am » sont toutes deux justes.
    private static readonly (string Short, string Long)[] Contractions =
    [
        ("i'm", "i am"), ("you're", "you are"), ("we're", "we are"), ("they're", "they are"), ("he's", "he is"),
        ("she's", "she is"), ("it's", "it is"), ("that's", "that is"), ("there's", "there is"), ("what's", "what is"),
        ("don't", "do not"), ("doesn't", "does not"), ("didn't", "did not"), ("isn't", "is not"), ("aren't", "are not"),
        ("wasn't", "was not"), ("can't", "cannot"), ("won't", "will not"), ("i'd", "i would"), ("i'll", "i will"),
        ("i've", "i have"), ("you've", "you have"), ("we've", "we have"), ("haven't", "have not"), ("hasn't", "has not"),
        ("let's", "let us"), ("couldn't", "could not"), ("wouldn't", "would not"), ("shouldn't", "should not"),
    ];

    private static string Expand(string s)
    {
        var words = s.Split(' ').Select(w => Contractions.FirstOrDefault(c => c.Short == w).Long ?? w);
        return string.Join(' ', words).Replace("can not", "cannot");
    }

    public const string System = """
        You are an experienced language teacher writing ONE short course unit for an app. Content must be correct,
        natural, at exactly the given CEFR level, and useful for the real-life situation. Learners are adults.

        Produce:
        - "words": 8-10 key words or short expressions for the situation, in the TARGET language ("term"),
          with "translation" in the learner's NATIVE language (1-5 words) and a short natural "example" in the TARGET language.
        - "grammar": the grammar point given. "title" (in the NATIVE language, 2-6 words), "explanation" in the NATIVE language
          (3-5 short sentences, concrete, with the rule and one common mistake to avoid), "examples": 3 sentences in the TARGET
          language from the situation, each with its "translation" in the NATIVE language.
        - "exercises": 10 exercises mixing the types below, using the unit's words and grammar, from easy to harder:
          * "choice": "prompt" (instruction in NATIVE language), "sentence" (target language, may contain ___),
            "options" (3-4 choices in target language, only one correct), "answerIndex" (0-based), "explanation" (NATIVE).
          * "gap": "prompt" (NATIVE), "sentence" in target language with exactly one "___", "answers" (all acceptable fillers,
            usually 1-2), "explanation" (NATIVE).
          * "order": "prompt" (NATIVE), "answers": [the correct target sentence, 4-9 words], "words": exactly the words of that
            sentence (same words, any order, punctuation removed), "explanation" (NATIVE).
          * "translate": "prompt" (NATIVE), "sentence": a short sentence in the NATIVE language, "answers": 2-4 acceptable
            translations in the target language, "explanation" (NATIVE).
          * "listen": "prompt" (NATIVE: "Write what you hear"), "answers": [one short target-language sentence, 4-8 words]
            (it is read aloud by the app), "explanation" (NATIVE: its translation).
          At least 2 of each type except "listen" (1-2).
        - "quiz": 6 NEW questions (types "choice" or "gap" only) testing the words and the grammar of the unit, not copied
          from the exercises.
        - "missions": the 3 missions given, translated into the NATIVE language, short and motivating (max 8 words each).

        Every answer key must be unambiguous and correct. For "translate" and "gap", list every common correct variant
        (e.g. both "I am" and "I'm"). In French, address the learner as "tu" (e.g. "Choisis", "Écris"), never "vous".
        Never use placeholders. Answer with JSON only.
        """;

    public static string Request(UnitDefinition unit, string target, string native) => $"""
        TARGET language (what the learner studies): {CoachPrompt.LanguageName(target)}
        NATIVE language (explanations, translations, instructions): {CoachPrompt.LanguageName(native)}
        CEFR level: {unit.Level}
        Situation: {unit.Theme}
        Grammar point: {unit.Grammar}
        Goal ("can do"): {unit.CanDo}
        Missions: {string.Join(" | ", unit.Missions)}
        If the target language is French, adapt the grammar point to its French equivalent (e.g. "I would like" → "je voudrais",
        present perfect → passé composé).
        """;

    public const string Schema = """
        {
          "type": "object",
          "additionalProperties": false,
          "required": ["words", "grammar", "exercises", "quiz", "missions"],
          "properties": {
            "words": { "type": "array", "items": { "type": "object", "additionalProperties": false,
              "required": ["term", "translation", "example"],
              "properties": { "term": { "type": "string" }, "translation": { "type": "string" }, "example": { "type": "string" } } } },
            "grammar": { "type": "object", "additionalProperties": false, "required": ["title", "explanation", "examples"],
              "properties": { "title": { "type": "string" }, "explanation": { "type": "string" },
                "examples": { "type": "array", "items": { "type": "object", "additionalProperties": false,
                  "required": ["target", "translation"],
                  "properties": { "target": { "type": "string" }, "translation": { "type": "string" } } } } } },
            "exercises": { "type": "array", "items": { "type": "object", "additionalProperties": false,
              "required": ["type", "prompt", "explanation"],
              "properties": {
                "type": { "type": "string", "enum": ["choice", "gap", "order", "translate", "listen"] },
                "prompt": { "type": "string" }, "sentence": { "type": "string" },
                "options": { "type": "array", "items": { "type": "string" } }, "answerIndex": { "type": "integer" },
                "answers": { "type": "array", "items": { "type": "string" } },
                "words": { "type": "array", "items": { "type": "string" } },
                "explanation": { "type": "string" } } } },
            "quiz": { "type": "array", "items": { "type": "object", "additionalProperties": false,
              "required": ["type", "prompt", "explanation"],
              "properties": {
                "type": { "type": "string", "enum": ["choice", "gap", "order", "translate", "listen"] },
                "prompt": { "type": "string" }, "sentence": { "type": "string" },
                "options": { "type": "array", "items": { "type": "string" } }, "answerIndex": { "type": "integer" },
                "answers": { "type": "array", "items": { "type": "string" } },
                "words": { "type": "array", "items": { "type": "string" } },
                "explanation": { "type": "string" } } } },
            "missions": { "type": "array", "items": { "type": "string" } }
          }
        }
        """;
}
