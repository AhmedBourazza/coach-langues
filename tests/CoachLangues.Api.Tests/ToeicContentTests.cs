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
