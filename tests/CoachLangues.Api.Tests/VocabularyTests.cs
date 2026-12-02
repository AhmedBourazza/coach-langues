using System.Net;
using CoachLangues.Api.Contracts;
using CoachLangues.Api.Controllers;
using CoachLangues.Api.Tests.Infrastructure;

namespace CoachLangues.Api.Tests;

public class VocabularyTests(PostgresFixture postgres) : ApiTestBase(postgres)
{
    [Fact]
    public async Task Les_mots_sont_notes_sans_doublon_et_rattaches_a_la_scene()
    {
        var user = await NewUserAsync();
        var session = await user.StartSessionAsync();       // menu, word0
        await user.SendAsync(session.Id, "Hello");           // menu (déjà noté), word1
        await user.SendAsync(session.Id, "Thanks");          // menu (déjà noté), word2

        var notebook = await user.GetAsync<VocabularyListDto>("/api/vocabulary");
        var reloaded = await user.GetAsync<SessionDto>("/api/sessions/current");

        Assert.Equal(["menu", "word0", "word1", "word2"], notebook.Items.Select(i => i.Term).Order());
        Assert.Equal(4, notebook.Stats.Total);
        Assert.Equal(4, notebook.Stats.Due);           // nouveaux mots révisables tout de suite
        Assert.Equal(4, reloaded.Words.Count);         // panneau « carnet » de la scène après rechargement
    }

    [Fact]
    public async Task Repetition_espacee_mot_su_puis_mot_oublie()
    {
        var user = await NewUserAsync();
        await user.StartSessionAsync();
        var due = await user.GetAsync<List<VocabularyItemDto>>("/api/vocabulary/review");
        var word = due[0];

        var known = await user.PostAsync<VocabularyItemDto>($"/api/vocabulary/{word.Id}/review", new { known = true });
        Assert.Equal(2, known.Box);
        Assert.False(known.Due);
        Assert.InRange((known.NextReviewAt - DateTime.UtcNow).TotalDays, 2.9, 3.1);

        var forgotten = await user.PostAsync<VocabularyItemDto>($"/api/vocabulary/{word.Id}/review", new { known = false });
        Assert.Equal(1, forgotten.Box);
        Assert.InRange((forgotten.NextReviewAt - DateTime.UtcNow).TotalMinutes, 9, 11);

        var stillDue = await user.GetAsync<List<VocabularyItemDto>>("/api/vocabulary/review");
        Assert.DoesNotContain(stillDue, w => w.Id == word.Id);
    }

    [Fact]
    public async Task Un_mot_su_cinq_fois_est_maitrise_et_ne_depasse_pas_la_boite_5()
    {
        var user = await NewUserAsync();
        await user.StartSessionAsync();
        var word = (await user.GetAsync<List<VocabularyItemDto>>("/api/vocabulary/review"))[0];

        VocabularyItemDto last = word;
        for (var i = 0; i < 6; i++)
            last = await user.PostAsync<VocabularyItemDto>($"/api/vocabulary/{word.Id}/review", new { known = true });

        Assert.Equal(5, last.Box);
        Assert.Equal(1, (await user.GetAsync<VocabularyListDto>("/api/vocabulary")).Stats.Mastered);
    }

    [Fact]
    public async Task Un_utilisateur_ne_peut_ni_reviser_ni_supprimer_les_mots_d_un_autre()
    {
        var alice = await NewUserAsync();
        var bob = await NewUserAsync();
        await alice.StartSessionAsync();
        var word = (await alice.GetAsync<VocabularyListDto>("/api/vocabulary")).Items[0];

        Assert.Equal(HttpStatusCode.NotFound, (await bob.PostRawAsync($"/api/vocabulary/{word.Id}/review", new { known = true })).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await bob.Http.DeleteAsync($"/api/vocabulary/{word.Id}")).StatusCode);
        Assert.Empty((await bob.GetAsync<VocabularyListDto>("/api/vocabulary")).Items);
    }

    [Fact]
    public async Task Supprimer_un_mot_le_retire_du_carnet()
    {
        var user = await NewUserAsync();
        await user.StartSessionAsync();
        var word = (await user.GetAsync<VocabularyListDto>("/api/vocabulary")).Items[0];

        var res = await user.Http.DeleteAsync($"/api/vocabulary/{word.Id}");

        Assert.Equal(HttpStatusCode.NoContent, res.StatusCode);
        Assert.DoesNotContain((await user.GetAsync<VocabularyListDto>("/api/vocabulary")).Items, i => i.Id == word.Id);
    }
}
