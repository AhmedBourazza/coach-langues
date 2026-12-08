using System.Text.Json;

namespace CoachLangues.Api.Services.Exams;

/// <summary>
/// Contenu statique du TOEIC : parcours et banque de questions écrits à la main (api/Content/Toeic/*.json, embarqués
/// dans l'assembly). Chargé une fois, validé au chargement : une question invalide est écartée et signalée au journal,
/// jamais servie (les tests exigent zéro problème).
/// </summary>
public sealed class ToeicCatalog
{
    private const string Prefix = "CoachLangues.Api.Content.Toeic.";

    public Course Course { get; }
    /// <summary>Fiches de grammaire, par thème, dans l'ordre des fichiers grammar-NN-*.json.</summary>
    public IReadOnlyList<GrammarTheme> Grammar { get; }
    public IReadOnlyDictionary<string, ExamItem> Items { get; }
    /// <summary>Questions d'entraînement (leçons, exercices, révisions, mini-examens).</summary>
    public IReadOnlyList<ExamItem> Practice { get; }
    public IReadOnlyDictionary<string, ExamForm> Forms { get; }
    public IReadOnlyList<string> Problems { get; }

    private readonly Dictionary<string, Lesson> _lessons;

    public ToeicCatalog(ILogger<ToeicCatalog>? logger = null) : this(ReadEmbedded(), logger) { }

    /// <summary>Catalogue à partir de fichiers déjà lus (nom → JSON) : utilisé par les tests.</summary>
    public ToeicCatalog(IReadOnlyDictionary<string, string> files, ILogger<ToeicCatalog>? logger = null)
    {
        var problems = new List<string>();
        var items = new Dictionary<string, ExamItem>();
        var forms = new Dictionary<string, ExamForm>();
        var fingerprints = new Dictionary<string, string>();
        var includes = new List<(string Pool, List<string> Ids, List<string> Own)>();
        Course = new Course([]);
        var grammar = new List<GrammarTheme>();

        foreach (var (name, json) in files.OrderBy(f => f.Key, StringComparer.Ordinal))
        {
            try
            {
                if (name == "course.json")
                {
                    Course = JsonSerializer.Deserialize<Course>(json, ExamJson.Options) ?? new Course([]);
                    continue;
                }
                if (name.StartsWith("grammar-", StringComparison.Ordinal))
                {
                    if (JsonSerializer.Deserialize<GrammarTheme>(json, ExamJson.Options) is { } theme) grammar.Add(theme);
                    else problems.Add($"{name} : fichier vide");
                    continue;
                }
                var file = JsonSerializer.Deserialize<ExamItemFile>(json, ExamJson.Options);
                if (file?.Items is null) { problems.Add($"{name} : fichier vide"); continue; }
                var order = new List<string>();
                foreach (var raw in file.Items)
                {
                    var item = raw with { Pool = file.Pool };
                    var issues = ItemValidator.Validate(item);
                    if (items.ContainsKey(item.Id)) issues.Add($"{item.Id} : identifiant en double");
                    var print = ItemValidator.Fingerprint(item);
                    if (fingerprints.TryGetValue(print, out var twin)) issues.Add($"{item.Id} : même support que {twin}");
                    if (issues.Count > 0) { problems.AddRange(issues); continue; }
                    fingerprints[print] = item.Id;
                    items[item.Id] = item;
                    order.Add(item.Id);
                }
                if (file.Pool != "practice") includes.Add((file.Pool, file.Include ?? [], order));
            }
            catch (JsonException ex)
            {
                problems.Add($"{name} : JSON invalide ({ex.Message})");
            }
        }

        // Les questions reprises de l'entraînement ne sont connues qu'une fois tous les fichiers lus.
        foreach (var (pool, ids, own) in includes)
        {
            foreach (var id in ids.Where(id => items.GetValueOrDefault(id)?.Pool != "practice"))
                problems.Add($"{pool} : {id} n'est pas une question d'entraînement");
            var order = ids.Where(id => items.GetValueOrDefault(id)?.Pool == "practice").Concat(own).ToList();
            forms[pool] = new ExamForm(pool, pool.StartsWith("mock", StringComparison.Ordinal) ? "mock" : pool, order);
        }

        Items = items;
        Practice = items.Values.Where(i => i.Pool == "practice").OrderBy(i => i.Id, StringComparer.Ordinal).ToList();
        Forms = forms;
        _lessons = Course.Lessons.ToDictionary(l => l.Id);
        Grammar = grammar;
        problems.AddRange(CheckCourse());
        problems.AddRange(CheckGrammar());
        problems.AddRange(CheckForms());
        Problems = problems;
        foreach (var p in problems) logger?.LogError("Contenu TOEIC écarté : {Problem}", p);
    }

    public Lesson? Lesson(string id) => _lessons.GetValueOrDefault(id);

    /// <summary>Toutes les fiches de grammaire, dans l'ordre de lecture.</summary>
    public IEnumerable<GrammarSheet> GrammarSheets => Grammar.SelectMany(t => t.Sheets);

    public ExamItem? Item(string id) => Items.GetValueOrDefault(id);

    /// <summary>Examens blancs complets, dans l'ordre.</summary>
    public IEnumerable<ExamForm> Mocks => Forms.Values.Where(f => f.Kind == "mock").OrderBy(f => f.Id, StringComparer.Ordinal);

    /// <summary>Questions d'entraînement qui correspondent à une leçon (partie, notions, thèmes).</summary>
    public IEnumerable<ExamItem> ForLesson(Lesson lesson) =>
        Practice.Where(i => (lesson.Part is null || i.Part == lesson.Part)
                            && (lesson.Multi is null || (i.Passages?.Count > 1) == lesson.Multi)
                            && (lesson.Skills.Count == 0 || i.Skills.Any(lesson.Skills.Contains))
                            && (lesson.Topics is not { Count: > 0 } || lesson.Topics.Contains(i.Topic!)));

    private IEnumerable<string> CheckCourse()
    {
        var seen = new HashSet<string>();
        foreach (var lesson in Course.Lessons)
        {
            if (!seen.Add(lesson.Id)) yield return $"leçon {lesson.Id} en double";
            if (string.IsNullOrWhiteSpace(lesson.Objective)) yield return $"leçon {lesson.Id} : objectif manquant";
            foreach (var s in lesson.Skills.Where(s => ToeicExam.Skill(s) is null)) yield return $"leçon {lesson.Id} : notion inconnue {s}";
            foreach (var block in lesson.Blocks.Where(b => b.Type == "example"))
                if (block.ItemId is null || Item(block.ItemId) is not { Pool: "practice" }) yield return $"leçon {lesson.Id} : exemple {block.ItemId} introuvable";
            var available = ForLesson(lesson).Sum(i => i.Questions.Count);
            var examples = lesson.Blocks.Count(b => b.Type == "example");
            if (available < lesson.PracticeCount + lesson.CheckCount + examples)
                yield return $"leçon {lesson.Id} : {available} questions disponibles pour {lesson.PracticeCount + lesson.CheckCount + examples} nécessaires";
        }
    }

    /// <summary>Fiches de grammaire : identifiants uniques, notion et leçons connues, tableaux et questions cohérents.</summary>
    private IEnumerable<string> CheckGrammar()
    {
        var seen = new HashSet<string>();
        foreach (var sheet in GrammarSheets)
        {
            var id = sheet.Id;
            if (!seen.Add(id)) yield return $"grammaire {id} en double";
            if (string.IsNullOrWhiteSpace(sheet.Title) || string.IsNullOrWhiteSpace(sheet.Summary)) yield return $"grammaire {id} : titre ou résumé manquant";
            if (sheet.Level is not ("A2" or "B1" or "B2" or "C1")) yield return $"grammaire {id} : niveau {sheet.Level} inconnu";
            if (sheet.Skill is { } skill && ToeicExam.Skill(skill) is null) yield return $"grammaire {id} : notion inconnue {skill}";
            foreach (var l in (sheet.Lessons ?? []).Where(l => Lesson(l) is null)) yield return $"grammaire {id} : leçon {l} inconnue";
            if (sheet.Sections.Count == 0) yield return $"grammaire {id} : aucune partie";
            foreach (var section in sheet.Sections)
            {
                if (section.Body is null && section.Points is not { Count: > 0 } && section.Table is null && section.Examples is not { Count: > 0 })
                    yield return $"grammaire {id} : partie « {section.Title} » vide";
                if (section.Table is { } t && (t.Head.Count < 2 || t.Rows.Count == 0 || t.Rows.Any(r => r.Count != t.Head.Count)))
                    yield return $"grammaire {id} : tableau de « {section.Title} » mal formé";
            }
            foreach (var (check, i) in (sheet.Checks ?? []).Select((c, i) => (c, i + 1)))
            {
                if (!check.Sentence.Contains("___")) yield return $"grammaire {id} : question {i} sans trou (___)";
                if (check.Options.Count is < 2 or > 4 || check.Options.Distinct().Count() != check.Options.Count) yield return $"grammaire {id} : question {i}, options invalides";
                if (check.Answer < 0 || check.Answer >= check.Options.Count) yield return $"grammaire {id} : question {i}, réponse hors des options";
            }
        }
    }

    /// <summary>[ETS] Un examen blanc suit exactement la répartition officielle des 200 questions.</summary>
    private IEnumerable<string> CheckForms()
    {
        var examples = Course.Lessons.SelectMany(l => l.Blocks).Select(b => b.ItemId).OfType<string>().ToHashSet();
        foreach (var form in Forms.Values)
        {
            foreach (var id in form.ItemIds.Where(examples.Contains))
                yield return $"{form.Id} : {id} est corrigée dans une leçon (exemple guidé)";
            var list = form.ItemIds.Select(id => Items[id]).ToList();
            if (list.Select(i => i.Part).Zip(list.Skip(1).Select(i => i.Part)).Any(p => p.First > p.Second))
                yield return $"{form.Id} : questions hors de l'ordre des parties";
            if (form.Kind != "mock") continue;
            foreach (var part in ToeicExam.Parts)
            {
                var count = list.Where(i => i.Part == part.Number).Sum(i => i.Questions.Count);
                if (count != part.Questions) yield return $"{form.Id} : Part {part.Number} a {count} questions au lieu de {part.Questions}";
            }
            var p3 = list.Count(i => i.Part == 3); var p4 = list.Count(i => i.Part == 4); var p6 = list.Count(i => i.Part == 6);
            var single = list.Where(i => i.Part == 7 && i.Passages!.Count == 1).ToList();
            var multi = list.Where(i => i.Part == 7 && i.Passages!.Count > 1).ToList();
            if (p3 != 13 || p4 != 10 || p6 != 4) yield return $"{form.Id} : 13 conversations, 10 exposés et 4 textes attendus ({p3}, {p4}, {p6})";
            if (single.Count != 10 || single.Sum(i => i.Questions.Count) != 29 || multi.Count != 5 || multi.Sum(i => i.Questions.Count) != 25)
                yield return $"{form.Id} : Part 7 = 10 documents (29 questions) et 5 ensembles (25 questions)";
        }
    }

    private static Dictionary<string, string> ReadEmbedded()
    {
        var assembly = typeof(ToeicCatalog).Assembly;
        var files = new Dictionary<string, string>();
        foreach (var resource in assembly.GetManifestResourceNames().Where(n => n.StartsWith(Prefix, StringComparison.Ordinal)))
        {
            using var stream = assembly.GetManifestResourceStream(resource)!;
            using var reader = new StreamReader(stream);
            files[resource[Prefix.Length..]] = reader.ReadToEnd();
        }
        return files;
    }
}
