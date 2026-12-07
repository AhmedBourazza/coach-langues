using System.Net;
using CoachLangues.Api.Contracts;
using CoachLangues.Api.Data;
using CoachLangues.Api.Services;
using CoachLangues.Api.Tests.Infrastructure;
using Microsoft.EntityFrameworkCore;

namespace CoachLangues.Api.Tests;

public class SessionTests(PostgresFixture postgres) : ApiTestBase(postgres)
{
    [Fact]
    public async Task Les_huit_scenes_sont_disponibles()
    {
        var user = await NewUserAsync();

        var scenarios = await user.GetAsync<List<ScenarioDto>>("/api/scenarios");

        Assert.Equal(8, scenarios.Count);
        Assert.Equal(scenarios.Count, scenarios.Select(s => s.Slug).Distinct().Count());
    }

    [Fact]
    public async Task Une_scene_exige_un_profil_complet()
    {
        var user = await NewUserAsync(withProfile: false);

        var res = await user.PostRawAsync("/api/sessions", new { scenarioId = 1 });

        Assert.Equal(HttpStatusCode.BadRequest, res.StatusCode);
    }

    [Fact]
    public async Task Une_conversation_est_enregistree_et_relue_avec_ses_corrections()
    {
        var user = await NewUserAsync();
        var session = await user.StartSessionAsync();
        Assert.Single(session.Messages); // la première réplique du partenaire

        var turn = await user.SendAsync(session.Id, $"Hello, {FakeCoachAiService.WrongFragment} a pizza");
        Assert.Equal(FakeCoachAiService.NaturalLine, turn.UserMessage.Natural); // « un natif dirait »
        await user.SendAsync(session.Id, "Thank you");

        // Correction renvoyée tout de suite…
        var correction = Assert.Single(turn.UserMessage.Corrections);
        Assert.Equal(FakeCoachAiService.FixedFragment, correction.Corrected);

        // …et relue après « rechargement » (régression : les messages de l'apprenant n'étaient pas relus).
        var reloaded = await user.GetAsync<SessionDto>("/api/sessions/current");
        Assert.Equal(session.Id, reloaded.Id);
        Assert.Equal(5, reloaded.Messages.Count);
        Assert.Equal([ChatRole.Assistant, ChatRole.User, ChatRole.Assistant, ChatRole.User, ChatRole.Assistant],
            reloaded.Messages.Select(m => m.Role));
        Assert.Single(reloaded.Messages[1].Corrections);
        Assert.Empty(reloaded.Messages[3].Corrections);
        Assert.False(reloaded.Messages[3].Unchecked); // relue et sans faute : « Parfait » mérité
    }

    [Fact]
    public async Task Si_la_correction_echoue_la_phrase_reste_non_relue_et_n_est_pas_declaree_parfaite()
    {
        await using var factory = new ApiFactory(postgres.NewDatabase(), settings: new Dictionary<string, string> { ["Fake:CheckLineError"] = "true" });
        var user = await ApiClient.NewUserAsync(factory);
        var session = await user.StartSessionAsync();

        var turn = await user.SendAsync(session.Id, $"Hello, {FakeCoachAiService.WrongFragment} a pizza");

        // La conversation continue : le partenaire répond…
        Assert.False(string.IsNullOrWhiteSpace(turn.AssistantMessage.Content));
        // …mais la phrase n'est pas présentée comme juste : elle est « non relue », sans correction ni version naturelle.
        Assert.True(turn.UserMessage.Unchecked);
        Assert.Empty(turn.UserMessage.Corrections);
        Assert.Null(turn.UserMessage.Natural);
        // Pareil quand la scène est rechargée.
        var reloaded = await user.GetAsync<SessionDto>($"/api/sessions/{session.Id}");
        Assert.True(reloaded.Messages.Single(m => m.Role == ChatRole.User).Unchecked);
    }

    [Fact]
    public async Task Une_phrase_dans_une_autre_langue_n_est_jamais_parfaite_et_recoit_sa_version_dans_la_langue_apprise()
    {
        var user = await NewUserAsync();
        var session = await user.StartSessionAsync(); // anglais

        var turn = await user.SendAsync(session.Id, "Je me sens très très fatigué.");

        // Correcte en français, mais pas en anglais : toute la phrase → sa version anglaise, à redire.
        var fix = Assert.Single(turn.UserMessage.Corrections);
        Assert.Equal(Corrections.OtherLanguage, fix.Category);
        Assert.Equal("Je me sens très très fatigué.", fix.Original);
        Assert.Equal(FakeCoachAiService.OtherLanguageNatural, fix.Corrected);
        Assert.False(turn.UserMessage.Unchecked);
        // Une phrase en anglais garde la relecture habituelle.
        var english = await user.SendAsync(session.Id, "I feel very tired today.");
        Assert.Empty(english.UserMessage.Corrections);
    }

    [Fact]
    public async Task Meme_sans_relecture_une_phrase_dans_une_autre_langue_est_signalee()
    {
        await using var factory = new ApiFactory(postgres.NewDatabase(), settings: new Dictionary<string, string> { ["Fake:CheckLineError"] = "true" });
        var user = await ApiClient.NewUserAsync(factory);
        var session = await user.StartSessionAsync();

        var turn = await user.SendAsync(session.Id, "نعم، أشعر بالغثيان.");

        var fix = Assert.Single(turn.UserMessage.Corrections);
        Assert.Equal(Corrections.OtherLanguage, fix.Category);
        Assert.Equal("", fix.Corrected); // pas de version anglaise sans correcteur, mais jamais « Parfait »
        Assert.False(turn.UserMessage.Unchecked);
    }

    [Fact]
    public async Task Changer_de_scene_termine_la_precedente()
    {
        var user = await NewUserAsync();
        var first = await user.StartSessionAsync(1);
        var second = await user.StartSessionAsync(2);

        var current = await user.GetAsync<SessionDto>("/api/sessions/current");
        var old = await user.GetAsync<SessionDto>($"/api/sessions/{first.Id}");

        Assert.Equal(second.Id, current.Id);
        Assert.NotNull(old.EndedAt);
        Assert.Null(current.EndedAt);
    }

    [Fact]
    public async Task L_offre_gratuite_est_limitee_a_trois_scenes_par_jour()
    {
        var user = await NewUserAsync();
        for (var i = 1; i <= 3; i++) await user.StartSessionAsync(i);

        var fourth = await user.PostRawAsync("/api/sessions", new { scenarioId = 4 });

        Assert.Equal(HttpStatusCode.PaymentRequired, fourth.StatusCode);
        Assert.Contains("crédits", await ApiClient.MessageOf(fourth));
    }

    [Fact]
    public async Task Le_compteur_du_jour_est_disponible_sans_scene_en_cours()
    {
        var user = await NewUserAsync();
        var before = await user.GetAsync<CreditsDto>("/api/credits");
        await user.StartSessionAsync();
        var after = await user.GetAsync<CreditsDto>("/api/credits");

        Assert.Equal((3, 0, 3), (before.Daily!.Value, before.Used, before.Left!.Value));
        Assert.Equal((3, 1, 2), (after.Daily!.Value, after.Used, after.Left!.Value));
    }

    [Fact]
    public async Task Un_compte_premium_n_a_pas_de_limite()
    {
        var user = await NewUserAsync();
        await Factory.WithDbAsync(db => db.Users.Where(u => u.Id == user.Profile!.Id)
            .ExecuteUpdateAsync(s => s.SetProperty(u => u.IsPremium, true)));

        for (var i = 1; i <= 5; i++) await user.StartSessionAsync(i);
        var credits = await user.GetAsync<CreditsDto>("/api/credits");

        Assert.Null(credits.Left);
    }

    [Fact]
    public async Task La_critique_est_generee_une_fois_puis_relue()
    {
        var user = await NewUserAsync();
        var session = await user.StartSessionAsync();
        await user.SendAsync(session.Id, $"{FakeCoachAiService.WrongFragment} now");

        var summary = await user.PostAsync<SessionSummaryDto>($"/api/sessions/{session.Id}/end");
        var again = await user.GetAsync<SessionSummaryDto>($"/api/sessions/{session.Id}/summary");

        Assert.Equal(82, summary.Feedback!.Score);
        Assert.Equal(1, summary.Stats.LearnerMessages);
        Assert.Equal(0, summary.Stats.MessagesWithoutError);
        Assert.Equal(summary.Feedback.Headline, again.Feedback!.Headline);
        Assert.Equal(HttpStatusCode.NoContent, (await user.Http.GetAsync("/api/sessions/current")).StatusCode);
    }

    [Fact]
    public async Task Une_scene_sans_replique_se_termine_sans_critique()
    {
        var user = await NewUserAsync();
        var session = await user.StartSessionAsync();

        var summary = await user.PostAsync<SessionSummaryDto>($"/api/sessions/{session.Id}/end");

        Assert.Null(summary.Feedback);
    }

    [Fact]
    public async Task On_ne_peut_plus_repondre_dans_une_scene_terminee()
    {
        var user = await NewUserAsync();
        var session = await user.StartSessionAsync();
        await user.PostAsync<SessionSummaryDto>($"/api/sessions/{session.Id}/end");

        var res = await user.PostRawAsync($"/api/sessions/{session.Id}/messages", new { text = "Hello" });

        Assert.Equal(HttpStatusCode.BadRequest, res.StatusCode);
    }

    [Fact]
    public async Task Un_utilisateur_ne_voit_ni_ne_modifie_la_conversation_d_un_autre()
    {
        var alice = await NewUserAsync();
        var bob = await NewUserAsync();
        var session = await alice.StartSessionAsync();

        Assert.Equal(HttpStatusCode.NotFound, (await bob.Http.GetAsync($"/api/sessions/{session.Id}")).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await bob.PostRawAsync($"/api/sessions/{session.Id}/messages", new { text = "Hi" })).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await bob.PostRawAsync($"/api/sessions/{session.Id}/end")).StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, (await bob.Http.GetAsync("/api/sessions/current")).StatusCode);
    }

    [Fact]
    public async Task Une_replique_vide_ou_trop_longue_est_refusee()
    {
        var user = await NewUserAsync();
        var session = await user.StartSessionAsync();

        var empty = await user.PostRawAsync($"/api/sessions/{session.Id}/messages", new { text = "" });
        var tooLong = await user.PostRawAsync($"/api/sessions/{session.Id}/messages", new { text = new string('a', 1001) });

        Assert.Equal(HttpStatusCode.BadRequest, empty.StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, tooLong.StatusCode);
    }
}
