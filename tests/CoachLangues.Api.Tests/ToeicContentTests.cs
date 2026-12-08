using CoachLangues.Api.Services.Exams;
using Xunit.Abstractions;

namespace CoachLangues.Api.Tests;

/// <summary>
/// Le contenu TOEIC écrit à la main passe toutes les vérifications (format ETS de chaque partie, une seule bonne
/// réponse, explication de chaque option, parcours cohérent, examens blancs conformes à la répartition officielle).
/// </summary>
public class ToeicContentTests(ITestOutputHelper output)
{
    private static readonly ToeicCatalog Catalog = new();

    [Fact]
    public void Le_contenu_n_a_aucun_probleme()
    {
        foreach (var problem in Catalog.Problems) output.WriteLine(problem);
        Assert.Empty(Catalog.Problems);
    }

    [Fact]
    public void Chaque_partie_a_des_questions_d_entrainement_et_le_parcours_couvre_les_7_parties()
    {
        foreach (var part in ToeicExam.Parts)
            Assert.Contains(Catalog.Practice, i => i.Part == part.Number);
        Assert.Equal(Enumerable.Range(1, 7), Catalog.Course.Lessons.Where(l => l.Part is not null).Select(l => l.Part!.Value).Distinct().Order());
        Assert.True(Catalog.Course.Lessons.Count() >= 15);
    }

    [Fact]
    public void La_grammaire_couvre_chaque_notion_de_grammaire_avec_exemples_et_questions()
    {
        var sheets = Catalog.GrammarSheets.ToList();
        Assert.True(sheets.Count >= 30);
        foreach (var skill in new[] { "verb", "word-form", "pronoun", "connector", "comparison", "gerund-inf", "vocabulary" })
            Assert.Contains(sheets, s => s.Skill == skill);
        Assert.All(sheets, s =>
        {
            Assert.Contains(s.Sections, x => x.Examples is { Count: > 0 } || x.Table is not null);
            Assert.True(s.Checks is { Count: >= 3 }, $"{s.Id} : au moins 3 questions pour se vérifier");
            Assert.True(s.Mistakes is { Count: >= 2 }, $"{s.Id} : au moins 2 erreurs fréquentes");
            Assert.False(string.IsNullOrWhiteSpace(s.Toeic), $"{s.Id} : repère TOEIC manquant");
        });
        // Chaque leçon de grammaire de la Part 5 renvoie au moins à une fiche.
        foreach (var lesson in new[] { "l-p5-forms", "l-p5-verbs", "l-p5-links", "l-p5-vocab" })
            Assert.Contains(sheets, s => s.Lessons?.Contains(lesson) == true);
    }

    [Fact]
    public void Une_fiche_de_grammaire_mal_formee_est_signalee()
    {
        const string bad = """
            { "id": "t", "title": "T", "summary": "S", "sheets": [
              { "id": "x", "title": "X", "summary": "S", "level": "Z9", "skill": "inconnue", "lessons": ["l-nulle"],
                "sections": [ { "title": "Vide" }, { "title": "Tableau", "table": { "head": ["A", "B"], "rows": [["1"]] } } ],
                "checks": [ { "sentence": "Pas de trou", "options": ["a", "a"], "answer": 5, "why": "" } ] },
              { "id": "x", "title": "X", "summary": "S", "level": "B1", "sections": [ { "title": "Ok", "body": "Texte" } ] } ] }
            """;
        var problems = new ToeicCatalog(new Dictionary<string, string> { ["grammar-01-t.json"] = bad }).Problems;
        foreach (var expected in new[] { "niveau Z9 inconnu", "notion inconnue inconnue", "leçon l-nulle inconnue", "« Vide » vide",
                     "tableau de « Tableau » mal formé", "question 1 sans trou", "question 1, options invalides", "question 1, réponse hors des options", "grammaire x en double" })
            Assert.Contains(problems, p => p.Contains(expected));
    }

    [Fact]
    public void Le_test_de_positionnement_couvre_les_deux_sections_et_les_trois_difficultes()
    {
        var form = Catalog.Forms["placement"];
        var items = form.ItemIds.Select(id => Catalog.Items[id]).ToList();
        Assert.All(ToeicExam.Parts, p => Assert.Contains(items, i => i.Part == p.Number));
        Assert.Equal([1, 2, 3], items.Select(i => i.Difficulty).Distinct().Order());
        var questions = items.Sum(i => i.Questions.Count);
        Assert.InRange(questions, 30, 40);
        Assert.True(items.Where(i => i.Part <= 4).Sum(i => i.Questions.Count) >= 15);
        Assert.True(items.Where(i => i.Part >= 5).Sum(i => i.Questions.Count) >= 15);
    }

    [Fact]
    public void Les_examens_blancs_suivent_la_repartition_officielle()
    {
        var mocks = Catalog.Mocks.ToList();
        Assert.True(mocks.Count >= 2, "au moins deux examens blancs");
        foreach (var mock in mocks)
        {
            var items = mock.ItemIds.Select(id => Catalog.Items[id]).ToList();
            Assert.Equal(200, items.Sum(i => i.Questions.Count));
            Assert.Equal(100, items.Where(i => i.Part <= 4).Sum(i => i.Questions.Count));
            Assert.DoesNotContain(items, i => i.Pool == "practice");
        }
    }

    [Fact]
    public void Les_bonnes_reponses_sont_reparties_entre_les_lettres()
    {
        // Une clé toujours à la même place serait devinable : aucune lettre ne dépasse 40 % des réponses d'une partie.
        foreach (var group in Catalog.Items.Values.GroupBy(i => i.Part))
        {
            var answers = group.SelectMany(i => i.Questions).Where(q => q.Skill != "text-insert").Select(q => q.Answer).ToList();
            foreach (var letter in answers.Distinct())
                Assert.True(answers.Count(a => a == letter) <= 0.4 * answers.Count + 1, $"Part {group.Key} : trop de réponses {(char)('A' + letter)}");
        }
    }

    [Fact]
    public void Aucun_type_de_question_ne_favorise_une_lettre()
    {
        // « L'idée générale, c'est souvent A » ne doit jamais être une stratégie gagnante. Options imprimées (Parts 3 à 7).
        var questions = Catalog.Items.Values.Where(i => i.Part >= 3).SelectMany(i => i.Questions).Where(q => q.Skill != "text-insert");
        foreach (var skill in questions.GroupBy(q => q.Skill).Where(g => g.Count() >= 8))
        {
            var top = skill.GroupBy(q => q.Answer).Max(g => g.Count());
            Assert.True(top <= 0.45 * skill.Count() + 1, $"{skill.Key} : {top} bonnes réponses à la même lettre sur {skill.Count()}");
        }
    }

    [Fact]
    public void Chaque_partie_est_annoncee_a_voix_haute_au_listening_et_imprimee_au_reading()
    {
        Assert.DoesNotContain(ExamDirections.ItemId, Catalog.Items.Keys); // identifiant réservé dans l'adresse de l'audio
        Assert.True(ExamAudio.Voices.ContainsKey(ExamDirections.Voice));
        foreach (var part in ToeicExam.Parts)
        {
            var d = Assert.Single(ExamDirections.All, x => x.Number == part.Number);
            Assert.Equal(part.Number <= 4, d.Spoken);
            Assert.Equal(d.Spoken, ExamDirections.Audio(part.Number) is not null);
        }
        Assert.Contains("{minutes}", ExamDirections.All.Single(d => d.Number == ExamDirections.ReadingTimed).Text);
        Assert.All(ExamDirections.All.Where(d => d.Number != ExamDirections.ReadingTimed), d => Assert.DoesNotContain("{", d.Text));
        Assert.Equal(ExamDirections.All.Count, ExamDirections.All.Select(d => d.Number).Distinct().Count());
    }

    [Fact]
    public void Chaque_voix_des_questions_existe_dans_le_service_audio()
    {
        foreach (var item in Catalog.Items.Values.Where(i => i.Part <= 4))
            Assert.All(ExamAudio.Segments(item), s => Assert.True(ExamAudio.Voices.ContainsKey(s.Voice), $"{item.Id} : voix {s.Voice}"));
        Assert.Equal(ItemValidator.Voices.Order(), ExamAudio.Voices.Keys.Order());
    }

    [Fact]
    public void Les_explications_tutoient_comme_le_reste_de_l_application()
    {
        var assembly = typeof(ToeicCatalog).Assembly;
        var formal = new System.Text.RegularExpressions.Regex(
            @"(?<!rendez-)\b(vous|votre|vos|lisez|repérez|cherchez|écoutez|vérifiez|méfiez|retenez)\b",
            System.Text.RegularExpressions.RegexOptions.IgnoreCase);
        var resources = assembly.GetManifestResourceNames().Where(n => n.EndsWith(".json")).ToList();
        Assert.NotEmpty(resources);
        foreach (var name in resources)
        {
            using var reader = new StreamReader(assembly.GetManifestResourceStream(name)!);
            var found = formal.Matches(reader.ReadToEnd()).Select(m => m.Value).Distinct().ToList();
            Assert.True(found.Count == 0, $"{name} : {string.Join(", ", found)}");
        }
    }
}
