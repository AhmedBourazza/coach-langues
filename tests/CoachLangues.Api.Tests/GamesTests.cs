using System.Net;
using System.Text.Json;
using CoachLangues.Api.Controllers;
using CoachLangues.Api.Data;
using CoachLangues.Api.Services;
using CoachLangues.Api.Tests.Infrastructure;
using Microsoft.EntityFrameworkCore;

namespace CoachLangues.Api.Tests;

/// <summary>Jeux : L'Interprète (jugé côté serveur), Détective des fautes, Messagerie, quotas et scores.</summary>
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
    public async Task Messagerie_les_reponses_sont_notees_par_le_serveur_et_les_expressions_ratees_vont_au_carnet()
    {
        var user = await NewUserAsync();
        var round = await user.PostAsync<VoicemailRoundDto>("/api/games/voicemail");
        Assert.Equal(Voicemail.Messages, round.Messages.Count);
        var first = round.Messages[0];
        Assert.Equal(3, first.Questions.Count);
        Assert.All(first.Questions, q => Assert.Equal(3, q.Options.Count));

        // Bonne réponse : retrouvée par son texte (les choix sont mélangés).
        var when = first.Questions[0];
        var right = when.Options.IndexOf("Samedi");
        var ok = await user.PostAsync<VoicemailAnswerDto>($"/api/games/voicemail/{round.Id}/answer", new { message = 0, question = 0, choice = right });
        Assert.True(ok.Correct);
        Assert.Equal("on Saturday", ok.Evidence);

        // Mauvaise réponse : la bonne est donnée, et on ne peut pas changer d'avis.
        var bring = first.Questions[1];
        var wrong = bring.Options.FindIndex(o => o != "Du pain");
        var ko = await user.PostAsync<VoicemailAnswerDto>($"/api/games/voicemail/{round.Id}/answer", new { message = 0, question = 1, choice = wrong });
        Assert.False(ko.Correct);
        Assert.Equal("Du pain", bring.Options[ko.Answer]);
        var again = await user.PostAsync<VoicemailAnswerDto>($"/api/games/voicemail/{round.Id}/answer", new { message = 0, question = 1, choice = ko.Answer });
        Assert.False(again.Correct);

        // Un passage absent du message n'est pas montré comme preuve.
        var time = await user.PostAsync<VoicemailAnswerDto>($"/api/games/voicemail/{round.Id}/answer", new { message = 0, question = 2, choice = 0 });
        Assert.Equal("", time.Evidence);

        // Score calculé par le serveur : le score envoyé par le navigateur est ignoré.
        var end = await user.PostAsync<FinishDto>($"/api/games/voicemail/{round.Id}/finish", new { score = 100 });
        var expected = (int)Math.Round(100.0 * ((ok.Correct ? 1 : 0) + (time.Correct ? 1 : 0)) / 9);
        Assert.Equal(expected, end.Score);

        var notebook = await user.GetAsync<JsonElement>("/api/vocabulary");
        Assert.Contains("See you soon", notebook.GetRawText());
        Assert.Equal(HttpStatusCode.BadRequest, (await user.PostRawAsync($"/api/games/voicemail/{round.Id}/answer", new { message = 1, question = 0, choice = 0 })).StatusCode);
    }

    [Fact]
    public void Messagerie_un_message_dans_une_autre_langue_ou_trop_long_est_ecarte()
    {
        VoicemailMessage Message(string transcript) => new("Léa", transcript,
            [new("Quand ?", ["Samedi", "Dimanche", "Lundi"], 0, "Saturday"), new("Quoi ?", ["Pain", "Vin", "Fleurs"], 1, "absent")], "See you", "À plus");
        var good = Message("Hi, it's Lea. The party is on Saturday. See you there!");
        var built = Voicemail.Validate([good, Message("Salut, c'est Léa. La fête est samedi soir chez moi. À samedi !"), good, good], "en", new Random(3))!;
        Assert.Equal(3, built.Count);
        Assert.All(built, m => Assert.DoesNotContain("Salut", m.Transcript));
        // Choix mélangés : la bonne réponse suit son texte ; une preuve absente du message est retirée.
        Assert.All(built, m => Assert.Equal("Samedi", m.Questions[0].Options[m.Questions[0].Answer]));
        Assert.All(built, m => Assert.Equal("Vin", m.Questions[1].Options[m.Questions[1].Answer]));
        Assert.All(built, m => Assert.Equal("", m.Questions[1].Evidence));

        Assert.Null(Voicemail.Validate([good, good, Message(new string('a', 401))], "en"));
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
