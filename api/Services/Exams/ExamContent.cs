using System.Text.Json;
using System.Text.Json.Serialization;

namespace CoachLangues.Api.Services.Exams;

// Contenu d'un examen (questions, leçons) : écrit à la main dans api/Content/<examen>/*.json, ou généré puis validé.
// Les règles qui viennent de l'éditeur de l'examen sont dans sa définition (ToeicExam) ; tout ce qui est ici est un
// choix de l'application.

/// <summary>
/// Une question. <paramref name="Why"/> : pour chaque option, pourquoi elle est fausse (null ou vide pour la bonne
/// réponse). <paramref name="Prompt"/> : la question imprimée (Parts 3, 4, 7) ; absente quand elle est entendue (Parts 1
/// et 2) ou quand le blanc suffit (Parts 5 et 6).
/// </summary>
public record ExamQuestion(
    string? Prompt,
    List<string> Options,
    int Answer,
    string Explanation,
    List<string?>? Why,
    string Skill,
    string? Tip = null);

/// <summary>Une réplique entendue, avec le code de la voix qui la dit (us-w, gb-m, au-w…).</summary>
public record ExamLine(string Voice, string Text);

/// <summary>Un document de la Part 7 (email, avis, article, discussion…). Dans une discussion, chaque ligne commence par
/// « Nom (heure) : ».</summary>
public record ExamPassage(string Kind, string? Title, string Body);

/// <summary>Tableau imprimé (graphique des Parts 3 et 4, horaires, tarifs…) : première ligne = en-têtes.</summary>
public record ExamGraphic(string Title, List<List<string>> Rows);

/// <summary>
/// Un ensemble de questions sur un même support : 1 question pour les Parts 1, 2 et 5 ; 3 pour une conversation ou un
/// exposé ; 4 pour un texte à compléter ; 2 à 5 pour un ou plusieurs documents.
/// </summary>
/// <param name="Photo">Part 1 : nom de la photo (web/public/images/{photo}-640.webp).</param>
/// <param name="Voice">Part 1 : voix qui lit les 4 phrases ; Part 2 : voix qui lit les 3 réponses.</param>
/// <param name="Lines">Part 2 : la question entendue ; Part 3 : la conversation ; Part 4 : l'exposé.</param>
/// <param name="Text">Part 5 : phrase avec un blanc « ____ » ; Part 6 : texte avec les blancs [1] à [4].</param>
/// <param name="Kind">Type de support : conversation, message, annonce, email, discussion…</param>
public record ExamItem(
    string Id,
    int Part,
    int Difficulty,
    string? Topic,
    List<ExamQuestion> Questions,
    string? Kind = null,
    string? Photo = null,
    string? Voice = null,
    List<ExamLine>? Lines = null,
    string? Text = null,
    List<ExamPassage>? Passages = null,
    ExamGraphic? Graphic = null,
    string Source = "static")
{
    /// <summary>Réserve d'origine (practice, placement, mock-1…), fixée au chargement.</summary>
    [JsonIgnore] public string Pool { get; init; } = "practice";

    [JsonIgnore] public bool Generated => Source == "generated";

    /// <summary>Notions travaillées (une par question, sans doublon).</summary>
    [JsonIgnore] public IEnumerable<string> Skills => Questions.Select(q => q.Skill).Distinct();
}

/// <param name="Include">Questions d'entraînement reprises telles quelles, avant celles du fichier (test de positionnement).</param>
public record ExamItemFile(string Pool, List<ExamItem> Items, List<string>? Include = null);

// ---------- Parcours : modules → chapitres → leçons ----------

/// <summary>Un bloc de leçon : text (paragraphes), strategy / traps (liste), glossary (terme = traduction), example
/// (question corrigée pas à pas, transcription comprise).</summary>
public record LessonBlock(string Type, string? Title = null, string? Body = null, List<string>? Points = null, string? ItemId = null);

/// <summary>
/// Une leçon. Les questions d'exercice et de vérification sont tirées de la réserve « practice » : de la partie
/// <paramref name="Part"/> (toutes si null), des notions <paramref name="Skills"/> (toutes si vide), des thèmes
/// <paramref name="Topics"/> (tous si vide). <paramref name="Multi"/> : Part 7, documents simples (false) ou multiples (true).
/// </summary>
public record Lesson(
    string Id,
    string Title,
    string Objective,
    int? Part,
    List<string> Skills,
    int Minutes,
    List<LessonBlock> Blocks,
    List<string>? Topics = null,
    int PracticeCount = 6,
    int CheckCount = 5,
    bool Timed = false,
    bool? Multi = null);

public record CourseChapter(string Id, string Title, List<Lesson> Lessons);

public record CourseModule(string Id, string Title, string Summary, List<CourseChapter> Chapters);

public record Course(List<CourseModule> Modules)
{
    public IEnumerable<Lesson> Lessons => Modules.SelectMany(m => m.Chapters).SelectMany(c => c.Lessons);
}

// ---------- Grammaire : thèmes → fiches (référence consultable à tout moment) ----------

/// <summary>Une phrase d'exemple en anglais, sa traduction et, au besoin, ce qu'elle montre.</summary>
public record GrammarExample(string En, string Fr, string? Note = null);

/// <summary>Une erreur fréquente : la phrase fautive, la phrase correcte et pourquoi.</summary>
public record GrammarMistake(string Wrong, string Right, string Why);

/// <summary>Un tableau (conjugaison, formes) : en-têtes puis lignes de même longueur.</summary>
public record GrammarTable(List<string> Head, List<List<string>> Rows);

/// <summary>Une partie de fiche : un paragraphe, une liste de règles, un tableau et des exemples (tous facultatifs).</summary>
public record GrammarSection(string Title, string? Body = null, List<string>? Points = null, GrammarTable? Table = null,
    List<GrammarExample>? Examples = null);

/// <summary>Une question pour se vérifier, corrigée sur place : phrase à trou (___), options, indice de la bonne, pourquoi.</summary>
public record GrammarCheck(string Sentence, List<string> Options, int Answer, string Why);

/// <summary>
/// Une fiche de grammaire. <paramref name="Skill"/> : la notion d'entraînement correspondante (pour s'exercer) ;
/// <paramref name="Lessons"/> : les leçons du parcours qui y renvoient.
/// </summary>
public record GrammarSheet(string Id, string Title, string Summary, string Level, string? Skill, List<GrammarSection> Sections,
    List<GrammarMistake>? Mistakes = null, string? Toeic = null, List<GrammarCheck>? Checks = null, List<string>? Lessons = null);

public record GrammarTheme(string Id, string Title, string Summary, List<GrammarSheet> Sheets);

/// <summary>Examen blanc ou diagnostic : liste ordonnée de questions écrites pour lui.</summary>
public record ExamForm(string Id, string Kind, IReadOnlyList<string> ItemIds);

public static class ExamJson
{
    public static readonly JsonSerializerOptions Options = new(JsonSerializerDefaults.Web)
    {
        DefaultIgnoreCondition = JsonIgnoreCondition.WhenWritingNull,
        ReadCommentHandling = JsonCommentHandling.Skip,
        AllowTrailingCommas = true,
    };
}
