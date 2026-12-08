namespace CoachLangues.Api.Services.Exams;

/// <summary>Une partie de l'examen : section, nombre de questions et d'options, taille des ensembles.</summary>
public record ExamPart(int Number, string Section, int Questions, int Options, string Name);

/// <summary>Une notion travaillée : sa partie (ou ses parties), son domaine et la capacité ETS qu'elle mesure.</summary>
public record ExamSkill(string Code, int[] Parts, string Domain, string Ability);

/// <summary>Estimation indicative d'un score de section (pas de 5) : fourchette et valeur centrale.</summary>
public record ScoreRange(int Low, int Mid, int High);

/// <summary>
/// Définition du TOEIC Listening &amp; Reading. Les faits marqués [ETS] viennent des documents officiels (guide du candidat,
/// correspondance CECRL, rapport RM-17-05 : voir docs/toeic/recherche.md) ; le reste est un choix de l'application.
/// </summary>
public static class ToeicExam
{
    public const string Id = "toeic";
    public const string Listening = "listening";
    public const string Reading = "reading";

    /// <summary>[ETS] 7 parties, 100 questions par section ; 3 réponses en Part 2, 4 ailleurs.</summary>
    public static readonly IReadOnlyList<ExamPart> Parts =
    [
        new(1, Listening, 6, 4, "Photographs"),
        new(2, Listening, 25, 3, "Question-Response"),
        new(3, Listening, 39, 4, "Conversations"),
        new(4, Listening, 30, 4, "Talks"),
        new(5, Reading, 30, 4, "Incomplete Sentences"),
        new(6, Reading, 16, 4, "Text Completion"),
        new(7, Reading, 54, 4, "Reading Comprehension"),
    ];

    public static ExamPart Part(int number) => Parts[number - 1];

    public static string SectionOf(int part) => part <= 4 ? Listening : Reading;

    /// <summary>[ETS] Reading : 75 minutes. Listening : environ 45 minutes, cadencé par l'enregistrement.</summary>
    public const int ReadingMinutes = 75;
    public const int ListeningMinutes = 45;

    /// <summary>[ETS] Échelle de chaque section : 5 à 495 par pas de 5.</summary>
    public const int ScaleMin = 5, ScaleMax = 495;

    /// <summary>
    /// [ETS] Score minimal recommandé pour chaque niveau du CECRL (repères, pas des seuils rigides ; Reading C1 fondé sur
    /// 45 % des experts seulement).
    /// </summary>
    public static readonly IReadOnlyList<(string Level, int Listening, int Reading)> CefrMinimums =
    [
        ("A1", 60, 60), ("A2", 110, 115), ("B1", 275, 275), ("B2", 400, 385), ("C1", 490, 455),
    ];

    /// <summary>Niveau CECRL atteint selon les repères d'ETS (« below A1 » sous le premier seuil).</summary>
    public static string Cefr(string section, int score)
    {
        var level = "<A1";
        foreach (var (name, listening, reading) in CefrMinimums)
            if (score >= (section == Listening ? listening : reading)) level = name;
        return level;
    }

    // ---------- Notions et capacités ----------

    /// <summary>
    /// [ETS] Capacités du relevé de scores (5 par section). L1 idée générale d'échanges courts, L2 de textes longs,
    /// L3 détails d'échanges courts, L4 de textes longs, L5 intention ou sous-entendu ; R1 repérer une information,
    /// R2 relier des informations, R3 inférer, R4 vocabulaire, R5 grammaire.
    /// </summary>
    public static readonly string[] Abilities = ["L1", "L2", "L3", "L4", "L5", "R1", "R2", "R3", "R4", "R5"];

    /// <summary>Notions de l'application, rattachées aux capacités ETS (le rattachement est un choix de l'application).</summary>
    public static readonly IReadOnlyList<ExamSkill> Skills =
    [
        // Listening
        new("photo-people", [1], "listening", "L3"),
        new("photo-objects", [1], "listening", "L3"),
        new("qr-wh", [2], "listening", "L3"),
        new("qr-choice", [2], "listening", "L3"),
        new("qr-yesno", [2], "listening", "L1"),
        new("qr-request", [2], "listening", "L1"),
        new("qr-indirect", [2], "listening", "L5"),
        new("gist", [3, 4], "listening", "L2"),
        new("detail", [3, 4], "listening", "L4"),
        new("next", [3, 4], "listening", "L4"),
        new("graphic", [3, 4], "listening", "L4"),
        new("intent", [3, 4], "listening", "L5"),
        // Grammaire (Parts 5 et 6)
        new("word-form", [5, 6], "grammar", "R5"),
        new("verb", [5, 6], "grammar", "R5"),
        new("pronoun", [5, 6], "grammar", "R5"),
        new("connector", [5, 6], "grammar", "R5"),
        new("comparison", [5, 6], "grammar", "R5"),
        new("gerund-inf", [5, 6], "grammar", "R5"),
        // Vocabulaire
        new("vocabulary", [5, 6], "vocabulary", "R4"),
        new("synonym", [7], "vocabulary", "R4"),
        // Compréhension écrite
        new("cohesion", [6], "reading", "R2"),
        new("text-insert", [6, 7], "reading", "R2"),
        new("locate", [7], "reading", "R1"),
        new("not-true", [7], "reading", "R1"),
        new("infer", [7], "reading", "R3"),
        new("intent-chat", [7], "reading", "R3"),
        new("cross", [7], "reading", "R2"),
    ];

    private static readonly Dictionary<string, ExamSkill> SkillIndex = Skills.ToDictionary(s => s.Code);

    public static ExamSkill? Skill(string code) => SkillIndex.GetValueOrDefault(code);

    /// <summary>Domaines du diagnostic.</summary>
    public static readonly string[] Domains = ["listening", "reading", "grammar", "vocabulary"];

    // ---------- Rythme conseillé [pratique courante, pas une règle d'ETS] ----------

    /// <summary>
    /// Secondes conseillées par question de Reading : environ 10 min pour la Part 5, 8 min pour la Part 6, 55 min pour
    /// la Part 7 (repère de préparation courant, total 73 min sur 75).
    /// </summary>
    public static int TargetSeconds(int part) => part switch { 5 => 20, 6 => 30, 7 => 61, _ => 0 };

    /// <summary>
    /// Temps de réponse laissé après l'audio en Listening (choix de l'application, inspiré du rythme de l'examen :
    /// quelques secondes en Parts 1-2, le temps de lire et répondre aux 3 questions en Parts 3-4).
    /// </summary>
    public static int AnswerWindowSeconds(int part) => part switch { 1 or 2 => 6, 3 or 4 => 30, _ => 0 };

    /// <summary>Temps accordé pour une série de questions de Reading, au rythme conseillé (au moins une minute).</summary>
    public static int ReadingSecondsFor(IEnumerable<int> readingParts) =>
        Math.Max(60, (int)Math.Ceiling(readingParts.Sum(TargetSeconds) / 60.0) * 60);

    // ---------- Estimation indicative [choix de l'application] ----------

    /// <summary>
    /// Estimation indicative d'un score de section à partir du nombre de bonnes réponses. ETS convertit le nombre de
    /// bonnes réponses par une table propre à chaque version, qui n'est pas publique : l'application utilise une
    /// conversion proportionnelle (5 + 490 × proportion) et une marge d'une erreur type, qui s'élargit quand il y a peu
    /// de questions. Ce n'est jamais un score officiel.
    /// </summary>
    public static ScoreRange? Estimate(int correct, int total)
    {
        if (total <= 0) return null;
        correct = Math.Clamp(correct, 0, total);
        var p = (double)correct / total;
        var mid = Round5(ScaleMin + (ScaleMax - ScaleMin) * p);
        return new ScoreRange(Round5(Math.Max(ScaleMin, mid - Margin(correct, total))), mid,
            Round5(Math.Min(ScaleMax, mid + Margin(correct, total))));
    }

    /// <summary>Marge en points : erreur type d'une proportion (lissée), au moins 10 points.</summary>
    public static double Margin(int correct, int total)
    {
        var smoothed = (correct + 1.0) / (total + 2.0);
        return Math.Max(10, (ScaleMax - ScaleMin) * Math.Sqrt(smoothed * (1 - smoothed) / total));
    }

    /// <summary>Total des deux sections : les marges s'additionnent comme des erreurs indépendantes.</summary>
    public static ScoreRange Total(ScoreRange listening, ScoreRange reading, double listeningMargin, double readingMargin)
    {
        var mid = listening.Mid + reading.Mid;
        var margin = Math.Sqrt(listeningMargin * listeningMargin + readingMargin * readingMargin);
        return new ScoreRange(Round5(Math.Max(2 * ScaleMin, mid - margin)), mid, Round5(Math.Min(2 * ScaleMax, mid + margin)));
    }

    public static int Round5(double value) => (int)(Math.Round(value / 5.0, MidpointRounding.AwayFromZero) * 5);
}
