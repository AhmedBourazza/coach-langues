using System.Text.RegularExpressions;

namespace CoachLangues.Api.Services.Exams;

/// <summary>
/// Vérifications d'une question sans appel au modèle : format de la partie (conforme à ETS), une seule bonne réponse
/// désignée, options distinctes, explication de la bonne réponse et de chaque mauvaise option, astuce, notion et thème
/// connus, longueurs raisonnables. Appliquées au contenu écrit à la main (tests) et à chaque question générée.
/// </summary>
public static partial class ItemValidator
{
    public const string Blank = "____";

    /// <summary>Voix disponibles : accent (us, gb, au), femme (w) ou homme (m), et une seconde voix par accent.</summary>
    public static readonly string[] Voices = ["us-w", "us-m", "gb-w", "gb-m", "au-w", "au-m", "us-w2", "us-m2", "gb-w2", "gb-m2", "au-w2", "au-m2"];

    /// <summary>[ETS] Contextes cités par le guide du candidat.</summary>
    public static readonly string[] Topics =
        ["business", "corporate", "dining", "entertainment", "finance", "health", "housing", "manufacturing", "offices", "personnel", "purchasing", "technical", "travel"];

    /// <summary>Photos de l'application utilisables en Part 1 (web/public/images).</summary>
    public static readonly string[] Photos = ["restaurant", "bank", "cafe", "complaint", "directions", "doctor", "friends", "hotel", "interview"];

    public static readonly string[] PassageKinds =
        ["email", "letter", "memo", "notice", "article", "advertisement", "chat", "text-message", "form", "invoice", "schedule", "webpage", "review", "announcement", "report", "brochure", "table"];

    public static List<string> Validate(ExamItem item, bool generated = false)
    {
        var problems = new List<string>();
        void Fail(string message) => problems.Add($"{item.Id} : {message}");

        if (string.IsNullOrWhiteSpace(item.Id) || !IdPattern().IsMatch(item.Id)) Fail("identifiant invalide");
        if (item.Part is < 1 or > 7) { Fail("partie inconnue"); return problems; }
        if (item.Difficulty is < 1 or > 3) Fail("difficulté hors de 1 à 3");
        if (item.Topic is null || !Topics.Contains(item.Topic)) Fail($"thème inconnu « {item.Topic} »");
        if (item.Questions is not { Count: > 0 }) { Fail("aucune question"); return problems; }

        var expected = item.Part switch
        {
            1 or 2 or 5 => (1, 1),
            3 or 4 => (3, 3),
            6 => (4, 4),
            _ => item.Passages is { Count: > 1 } ? (5, 5) : (2, 4),
        };
        if (item.Questions.Count < expected.Item1 || item.Questions.Count > expected.Item2)
            Fail($"{item.Questions.Count} questions au lieu de {expected.Item1}" + (expected.Item2 != expected.Item1 ? $" à {expected.Item2}" : ""));

        var options = ToeicExam.Part(item.Part).Options;
        for (var i = 0; i < item.Questions.Count; i++)
            CheckQuestion(item, item.Questions[i], i, options, Fail);

        switch (item.Part)
        {
            case 1:
                if (item.Photo is null || !Photos.Contains(item.Photo)) Fail("photo inconnue");
                if (item.Voice is null || !Voices.Contains(item.Voice)) Fail("voix de lecture manquante");
                if (item.Lines is { Count: > 0 } || item.Questions[0].Prompt is not null) Fail("la Part 1 ne porte que 4 phrases entendues");
                break;
            case 2:
                if (item.Lines is not { Count: 1 }) Fail("la Part 2 porte exactement une question entendue");
                else if (item.Voice is null || !Voices.Contains(item.Voice) || item.Voice == item.Lines[0].Voice) Fail("il faut deux voix différentes (question, réponses)");
                break;
            case 3:
                if (item.Lines is not { Count: >= 4 }) Fail("conversation trop courte (4 répliques au moins)");
                else if (item.Lines.Select(l => l.Voice).Distinct().Count() < 2) Fail("une conversation a au moins deux voix");
                break;
            case 4:
                if (item.Lines is not { Count: >= 1 }) Fail("exposé absent");
                else if (item.Lines.Select(l => l.Voice).Distinct().Count() != 1) Fail("un exposé n'a qu'une voix");
                else if (item.Lines.Sum(l => l.Text.Length) is < 250 or > 1600) Fail("exposé de 250 à 1 600 caractères");
                if (string.IsNullOrWhiteSpace(item.Kind)) Fail("type d'exposé manquant (message, annonce…)");
                break;
            case 5:
                if (item.Text is null || Count(item.Text, Blank) != 1) Fail("la phrase doit contenir exactement un blanc ____");
                else if (item.Text.Length is < 30 or > 260) Fail("phrase de 30 à 260 caractères");
                break;
            case 6:
                if (item.Text is null) { Fail("texte absent"); break; }
                for (var b = 1; b <= 4; b++)
                    if (Count(item.Text, $"[{b}]") != 1) Fail($"le blanc [{b}] doit apparaître une fois");
                if (item.Text.IndexOf("[1]", StringComparison.Ordinal) > item.Text.IndexOf("[4]", StringComparison.Ordinal)) Fail("blancs dans le désordre");
                if (item.Text.Length is < 300 or > 1800) Fail("texte de 300 à 1 800 caractères");
                break;
            case 7:
                if (item.Passages is not { Count: >= 1 and <= 3 }) { Fail("1 à 3 documents"); break; }
                foreach (var p in item.Passages)
                {
                    if (!PassageKinds.Contains(p.Kind)) Fail($"type de document inconnu « {p.Kind} »");
                    if (string.IsNullOrWhiteSpace(p.Body) || p.Body.Length > 2400) Fail("document vide ou trop long");
                }
                if (item.Passages.Count > 1 && !item.Questions.Any(q => q.Skill == "cross")) Fail("un ensemble de documents doit relier au moins deux documents (notion cross)");
                if (item.Questions.Any(q => q.Skill == "text-insert"))
                {
                    var body = string.Join("\n", item.Passages.Select(p => p.Body));
                    for (var b = 1; b <= 4; b++)
                        if (Count(body, $"[{b}]") != 1) Fail($"phrase à insérer : la position [{b}] doit apparaître une fois");
                }
                break;
        }

        if (item.Part is >= 1 and <= 4)
        {
            foreach (var line in item.Lines ?? [])
            {
                if (!Voices.Contains(line.Voice)) Fail($"voix inconnue « {line.Voice} »");
                if (string.IsNullOrWhiteSpace(line.Text) || line.Text.Length > SegmentMaxChars) Fail("réplique vide ou trop longue pour la voix");
            }
            if (item.Part is 3 or 4 && item.Questions.Any(q => q.Skill == "graphic") && item.Graphic is null) Fail("question sur un graphique sans graphique");
        }
        if (item.Graphic is { } g && (g.Rows.Count < 2 || g.Rows.Any(r => r.Count != g.Rows[0].Count))) Fail("graphique : en-têtes et lignes de même largeur");

        if (generated)
        {
            foreach (var text in Texts(item))
            {
                if (!LanguageGuard.IsInTarget(text, "en")) { Fail("texte qui n'est pas en anglais"); break; }
                if (OfficialMention().IsMatch(text)) { Fail("mention d'ETS ou du TOEIC dans le contenu"); break; }
                if (text.Contains("http", StringComparison.OrdinalIgnoreCase)) { Fail("adresse web dans le contenu"); break; }
            }
        }
        return problems;
    }

    /// <summary>Une réplique est lue en une fois par la voix (limite du service de synthèse).</summary>
    public const int SegmentMaxChars = 400;

    private static void CheckQuestion(ExamItem item, ExamQuestion q, int index, int optionCount, Action<string> fail)
    {
        var at = $"question {index + 1}";
        if (q.Options is null || q.Options.Count != optionCount) { fail($"{at} : {optionCount} options attendues"); return; }
        if (q.Answer < 0 || q.Answer >= q.Options.Count) fail($"{at} : bonne réponse hors des options");
        if (q.Options.Any(o => string.IsNullOrWhiteSpace(o) || o.Length > 200)) fail($"{at} : option vide ou trop longue");
        if (q.Options.Select(Normalize).Distinct().Count() != q.Options.Count) fail($"{at} : options en double (deux bonnes réponses possibles)");
        if (string.IsNullOrWhiteSpace(q.Explanation) || q.Explanation.Length is < 15 or > 700) fail($"{at} : explication absente ou trop longue");
        if (string.IsNullOrWhiteSpace(q.Tip) || q.Tip.Length > 260) fail($"{at} : astuce absente ou trop longue");
        if (q.Why is null || q.Why.Count != q.Options.Count) fail($"{at} : une justification par option attendue");
        else
            for (var o = 0; o < q.Options.Count; o++)
            {
                if (o == q.Answer && !string.IsNullOrEmpty(q.Why[o])) fail($"{at} : la bonne réponse ne doit pas avoir de « pourquoi c'est faux »");
                if (o != q.Answer && (string.IsNullOrWhiteSpace(q.Why[o]) || q.Why[o]!.Length > 320)) fail($"{at} : l'option {(char)('A' + o)} n'explique pas pourquoi elle est fausse");
            }
        var skill = ToeicExam.Skill(q.Skill);
        if (skill is null) fail($"{at} : notion inconnue « {q.Skill} »");
        else if (!skill.Parts.Contains(item.Part)) fail($"{at} : notion « {q.Skill} » hors de la Part {item.Part}");

        var printed = item.Part is 3 or 4 or 7;
        if (printed && string.IsNullOrWhiteSpace(q.Prompt)) fail($"{at} : question imprimée manquante");
        if (!printed && q.Prompt is not null) fail($"{at} : pas de question imprimée dans cette partie");

        // L'explication d'une question de vocabulaire ou de grammaire nomme la bonne réponse (cohérence explication / clé).
        if (item.Part is 5 or 6 && q.Answer >= 0 && q.Answer < q.Options.Count && q.Skill != "text-insert"
            && q.Options[q.Answer].Split(' ').Length <= 4
            && !q.Explanation.Contains(q.Options[q.Answer], StringComparison.OrdinalIgnoreCase))
            fail($"{at} : l'explication ne cite pas la bonne réponse « {q.Options[q.Answer]} »");
        if (q.Skill == "text-insert" && item.Part == 7 && !q.Options.SequenceEqual(["[1]", "[2]", "[3]", "[4]"]))
            fail($"{at} : les options d'une phrase à insérer sont [1] à [4]");
    }

    /// <summary>Tous les textes en anglais d'une question (pour la langue et les doublons).</summary>
    public static IEnumerable<string> Texts(ExamItem item)
    {
        if (item.Text is { } t) yield return t;
        foreach (var l in item.Lines ?? []) yield return l.Text;
        foreach (var p in item.Passages ?? []) yield return p.Body;
        foreach (var q in item.Questions)
        {
            if (q.Prompt is { } p) yield return p;
            foreach (var o in q.Options.Where(o => o.Split(' ').Length > 2)) yield return o;
        }
    }

    /// <summary>Empreinte du support (pour repérer deux questions identiques, écrites ou générées).</summary>
    public static string Fingerprint(ExamItem item)
    {
        var basis = item.Part switch
        {
            1 => item.Photo + "|" + string.Join("|", item.Questions[0].Options),
            2 => item.Lines?.FirstOrDefault()?.Text ?? "",
            3 or 4 => string.Join(" ", item.Lines?.Take(2).Select(l => l.Text) ?? []),
            5 or 6 => item.Text ?? "",
            _ => item.Passages?.FirstOrDefault()?.Body ?? "",
        };
        var normalized = Normalize(basis);
        return normalized.Length > 160 ? normalized[..160] : normalized;
    }

    private static string Normalize(string s) => Spaces().Replace(NonWord().Replace(s.ToLowerInvariant(), " "), " ").Trim();

    private static int Count(string text, string token)
    {
        var count = 0;
        for (var i = text.IndexOf(token, StringComparison.Ordinal); i >= 0; i = text.IndexOf(token, i + token.Length, StringComparison.Ordinal)) count++;
        return count;
    }

    [GeneratedRegex("^[a-z0-9][a-z0-9-]{1,40}$")]
    private static partial Regex IdPattern();

    [GeneratedRegex(@"\b(ETS|TOEIC|Educational Testing Service)\b", RegexOptions.IgnoreCase)]
    private static partial Regex OfficialMention();

    [GeneratedRegex(@"[^\p{L}\p{N}]+")]
    private static partial Regex NonWord();

    [GeneratedRegex(@"\s+")]
    private static partial Regex Spaces();
}
