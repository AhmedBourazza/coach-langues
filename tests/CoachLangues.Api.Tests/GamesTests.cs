using System.Net;
using CoachLangues.Api.Controllers;
using CoachLangues.Api.Data;
using CoachLangues.Api.Services;
using CoachLangues.Api.Tests.Infrastructure;
using Microsoft.EntityFrameworkCore;

namespace CoachLangues.Api.Tests;

/// <summary>Jeux : L'Interprète (jugé côté serveur), Détective des fautes, Course de mots, quotas et scores.</summary>
public class GamesTests(PostgresFixture postgres) : ApiTestBase(postgres)
{
    private PostgresFixture Postgres { get; } = postgres;

    [Fact]
    public async Task Repete_apres_moi_donne_des_phrases_a_redire_et_enregistre_le_score()
    {
        var user = await NewUserAsync();
        var round = await user.PostAsync<ShadowingRoundDto>("/api/games/shadowing");
        Assert.Equal(6, round.Lines.Count);
        Assert.False(string.IsNullOrWhiteSpace(round.Lines[0].Translation));
        var end = await user.PostAsync<FinishDto>($"/api/games/shadowing/{round.Id}/finish", new { score = 250 });
        Assert.Equal(100, end.Score);
    }

    [Fact]
    public async Task Interprete_une_partie_complete_est_jugee_et_notee_par_le_serveur()
    {
        var user = await NewUserAsync();
        var round = await user.PostAsync<InterpreterRoundDto>("/api/games/interpreter");
        Assert.Equal(6, round.Items.Count);
        Assert.Equal("J'ai faim", round.Items[0].Source);

        var perfect = await user.PostAsync<InterpreterResultDto>($"/api/games/interpreter/{round.Id}/answer", new { index = 0, text = "I am hungry" });
        Assert.Equal("correct", perfect.Meaning);
        Assert.Equal(100, perfect.Points);

        var withError = await user.PostAsync<InterpreterResultDto>($"/api/games/interpreter/{round.Id}/answer", new { index = 1, text = "I hungry" });
        Assert.Equal("missing-word", Assert.Single(withError.Corrections).Category);
        Assert.Equal(60 + 17 + 15, withError.Points);

        var wrong = await user.PostAsync<InterpreterResultDto>($"/api/games/interpreter/{round.Id}/answer", new { index = 2, text = "I am tired" });
        Assert.Equal("wrong", wrong.Meaning);
        Assert.Equal(0, wrong.Points);
        Assert.Equal("I am hungry", wrong.Reference);

        // Répondre deux fois à la même question ne rapporte rien de plus.
        var again = await user.PostAsync<InterpreterResultDto>($"/api/games/interpreter/{round.Id}/answer", new { index = 2, text = "I am hungry" });
        Assert.Equal(0, again.Points);

        // Score = moyenne sur les 6 phrases ; le score envoyé par le navigateur est ignoré.
        var end = await user.PostAsync<FinishDto>($"/api/games/interpreter/{round.Id}/finish", new { score = 100 });
        Assert.Equal((int)Math.Round((100 + 92) / 6.0), end.Score);

        // La phrase ratée rejoint le carnet.
        var notebook = await user.GetAsync<VocabularyListDto>("/api/vocabulary");
        Assert.Contains(notebook.Items, w => w.Term == "I am hungry");
    }

    [Fact]
    public async Task On_ne_peut_pas_repondre_dans_la_partie_d_un_autre()
    {
        var alice = await NewUserAsync();
        var bob = await NewUserAsync();
        var round = await alice.PostAsync<InterpreterRoundDto>("/api/games/interpreter");

        var res = await bob.PostRawAsync($"/api/games/interpreter/{round.Id}/answer", new { index = 0, text = "I am hungry" });
        Assert.Equal(HttpStatusCode.NotFound, res.StatusCode);
    }

    [Fact]
    public async Task Detective_les_fautes_introuvables_sont_ecartees()
    {
        var user = await NewUserAsync();
        var round = await user.PostAsync<DetectiveRoundDto>("/api/games/detective");

        Assert.Equal(3, round.Texts.Count);
        Assert.All(round.Texts, t => Assert.Equal(["go", "buyed", "apple"], t.Errors.Select(e => e.Wrong)));
        var end = await user.PostAsync<FinishDto>($"/api/games/detective/{round.Id}/finish", new { score = 250 });
        Assert.Equal(100, end.Score); // borné
        Assert.True(end.Record);
    }

    [Fact]
    public void Detective_le_texte_fautif_est_construit_a_partir_d_un_texte_correct()
    {
        var draft = new Games.DetectiveDraft("t", "Yesterday I went out and watched a film.",
            [new("go", "went", "passé"), new("watch", "watched", "passé"), new("x", "absent", "rejeté")]);
        var built = Games.BuildDetective([draft, draft, draft])!;

        Assert.Equal("Yesterday I go out and watch a film.", built[0].Text); // exactement les fautes annoncées
        Assert.Equal(["go", "watch"], built[0].Errors.Select(e => e.Wrong));
    }

    [Fact]
    public void Detective_un_passage_ambigu_est_ecarte()
    {
        // « I » apparaît deux fois : la faute ne serait pas repérable sans ambiguïté.
        var draft = new Games.DetectiveDraft("t", "I think I went home.", [new("We", "I", ""), new("go", "went", "")]);
        Assert.Null(Games.BuildDetective([draft, draft, draft]));
    }

    [Fact]
    public async Task Course_de_mots_utilise_le_carnet()
    {
        var user = await NewUserAsync();
        Assert.Equal(HttpStatusCode.BadRequest, (await user.PostRawAsync("/api/games/words")).StatusCode);

        var session = await user.StartSessionAsync();
        await user.SendAsync(session.Id, "Hello");
        await user.SendAsync(session.Id, "Thanks");
        var round = await user.PostAsync<WordRaceRoundDto>("/api/games/words");

        Assert.All(round.Items, i => Assert.InRange(i.Answer, 0, i.Options.Count - 1));
        Assert.All(round.Items, i => Assert.Equal(i.Options.Count, i.Options.Distinct().Count()));
        var end = await user.PostAsync<FinishDto>($"/api/games/words/{round.Id}/finish", new { score = 12 });
        Assert.Equal(12, end.Score);

        var overview = await user.GetAsync<GamesDto>("/api/games");
        Assert.Equal(12, overview.Games.Single(g => g.Game == Games.WordRace).Best);
    }

    [Fact]
    public async Task Une_partie_generee_est_reutilisee_pour_un_autre_joueur_mais_jamais_pour_le_meme()
    {
        await using var factory = new ApiFactory(Postgres.NewDatabase(), settings: new Dictionary<string, string>
        {
            ["Games:PoolMin"] = "1", ["Games:PoolFreshRate"] = "0",
        });
        async Task<int> PoolSize()
        {
            var count = 0;
            await factory.WithDbAsync(async db => count = await db.GameContents.CountAsync(c => c.Game == Games.Interpreter));
            return count;
        }

        var alice = await ApiClient.NewUserAsync(factory);
        await alice.PostAsync<InterpreterRoundDto>("/api/games/interpreter");
        Assert.Equal(1, await PoolSize()); // première partie : générée puis mise en réserve

        var bob = await ApiClient.NewUserAsync(factory);
        await bob.PostAsync<InterpreterRoundDto>("/api/games/interpreter");
        Assert.Equal(1, await PoolSize()); // même langue, même niveau : réutilisée

        await alice.PostAsync<InterpreterRoundDto>("/api/games/interpreter");
        Assert.Equal(2, await PoolSize()); // déjà jouée par Alice : une nouvelle est générée

        var other = await ApiClient.NewUserAsync(factory, level: CefrLevel.B2);
        await other.PostAsync<InterpreterRoundDto>("/api/games/interpreter");
        Assert.Equal(3, await PoolSize()); // autre niveau : réserve séparée
    }

    [Fact]
    public async Task Les_parties_avec_le_modele_sont_limitees_par_jour()
    {
        await using var factory = new ApiFactory(Postgres.NewDatabase(), settings: new Dictionary<string, string> { ["Credits:FreeDaily"] = "1", ["Credits:Costs:game_start"] = "1" });
        var user = await ApiClient.NewUserAsync(factory);
        await user.PostAsync<InterpreterRoundDto>("/api/games/interpreter");

        var res = await user.PostRawAsync("/api/games/detective");
        Assert.Equal(HttpStatusCode.PaymentRequired, res.StatusCode);
        Assert.Contains("crédits", await ApiClient.MessageOf(res));
    }

    [Fact]
    public async Task Les_parties_suivent_l_utilisateur_supprime()
    {
        var user = await NewUserAsync();
        await user.PostAsync<InterpreterRoundDto>("/api/games/interpreter");
        await user.PostRawAsync("/api/profile/delete", new { password = "Motdepasse-123" });
        await Factory.WithDbAsync(async db => Assert.False(await db.GameRounds.AnyAsync(r => r.UserId == user.Profile!.Id)));
    }
}
