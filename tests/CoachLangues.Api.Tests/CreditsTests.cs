using System.Net;
using CoachLangues.Api.Controllers;
using CoachLangues.Api.Data;
using CoachLangues.Api.Services;
using CoachLangues.Api.Tests.Infrastructure;
using Microsoft.EntityFrameworkCore;

namespace CoachLangues.Api.Tests;

/// <summary>Crédits du jour : un solde unique, des coûts configurables, décomptés à chaque action.</summary>
public class CreditsTests(PostgresFixture postgres) : ApiTestBase(postgres)
{
    private PostgresFixture Postgres { get; } = postgres;

    private ApiFactory WithCosts(int daily, params (string Action, int Cost)[] costs)
    {
        var settings = new Dictionary<string, string> { ["Credits:FreeDaily"] = daily.ToString() };
        foreach (var (action, cost) in costs) settings[$"Credits:Costs:{action}"] = cost.ToString();
        return new ApiFactory(Postgres.NewDatabase(), settings: settings);
    }

    [Fact]
    public async Task Le_solde_et_les_couts_sont_visibles_avant_de_commencer()
    {
        await using var factory = WithCosts(50, (CreditActions.SceneMessage, 4));
        var user = await ApiClient.NewUserAsync(factory);

        var credits = await user.GetAsync<CreditsDto>("/api/credits");

        Assert.Equal((50, 0, 50), (credits.Daily!.Value, credits.Used, credits.Left!.Value));
        Assert.Equal(4, credits.Costs[CreditActions.SceneMessage]);
        Assert.Equal(1, credits.Costs[CreditActions.SceneStart]);
        Assert.Equal(DateTime.UtcNow.Date.AddDays(1), credits.ResetsAt);
    }

    [Fact]
    public async Task Chaque_action_avec_le_modele_baisse_le_solde()
    {
        await using var factory = WithCosts(10, (CreditActions.SceneMessage, 2), (CreditActions.GameStart, 3));
        var user = await ApiClient.NewUserAsync(factory);

        var session = await user.StartSessionAsync();          // 1
        await user.SendAsync(session.Id, "I want a coffee.");  // 2
        await user.PostAsync<InterpreterRoundDto>("/api/games/interpreter"); // 3

        var credits = await user.GetAsync<CreditsDto>("/api/credits");
        Assert.Equal(6, credits.Used);
        Assert.Equal(4, credits.Left);
    }

    [Fact]
    public async Task Sans_assez_de_credits_l_action_est_refusee_sans_rien_depenser()
    {
        await using var factory = WithCosts(3, (CreditActions.SceneMessage, 5));
        var user = await ApiClient.NewUserAsync(factory);
        var session = await user.StartSessionAsync();

        var res = await user.PostRawAsync($"/api/sessions/{session.Id}/messages", new { text = "Hello" });

        Assert.Equal(HttpStatusCode.PaymentRequired, res.StatusCode);
        Assert.Contains("il en faut 5", await ApiClient.MessageOf(res));
        Assert.Equal(2, (await user.GetAsync<CreditsDto>("/api/credits")).Left);
    }

    [Fact]
    public async Task La_duree_d_appel_depend_des_credits_restants()
    {
        await using var factory = WithCosts(3, (CreditActions.Call10s, 1));
        var user = await ApiClient.NewUserAsync(factory);
        var session = await user.StartSessionAsync();

        var ticket = await user.PostAsync<CallTicketDto>($"/api/sessions/{session.Id}/call");
        Assert.Equal(20, ticket.MaxSeconds); // 2 crédits restants = 20 s

        await factory.WithDbAsync(async db =>
        {
            db.CreditSpends.Add(new CreditSpend { UserId = user.Profile!.Id, Action = CreditActions.Call10s, Amount = 2 });
            await db.SaveChangesAsync();
        });
        var res = await user.PostRawAsync($"/api/sessions/{session.Id}/call");
        Assert.Equal(HttpStatusCode.PaymentRequired, res.StatusCode);
    }

    [Fact]
    public async Task Le_bilan_respecte_le_plafond_du_site_mais_pas_le_solde_personnel()
    {
        // Solde personnel épuisé : le bilan est quand même rédigé (jamais refusé à l'utilisateur).
        await using (var factory = WithCosts(1, (CreditActions.SceneSummary, 1)))
        {
            var user = await ApiClient.NewUserAsync(factory);
            var session = await user.StartSessionAsync();        // le seul crédit du jour
            await user.SendAsync(session.Id, "I want a coffee.");
            Assert.Equal(HttpStatusCode.OK, (await user.PostRawAsync($"/api/sessions/{session.Id}/end")).StatusCode);
        }

        // Budget du site atteint : pas de nouvelle requête au modèle, rien n'est débité au-delà du plafond.
        await using (var factory = new ApiFactory(Postgres.NewDatabase(), settings: new Dictionary<string, string>
                     {
                         ["Credits:FreeDaily"] = "10", ["Credits:GlobalDaily"] = "1", [$"Credits:Costs:{CreditActions.SceneSummary}"] = "1",
                     }))
        {
            var user = await ApiClient.NewUserAsync(factory);
            var session = await user.StartSessionAsync();        // atteint le plafond du site
            await user.SendAsync(session.Id, "I want a coffee.");
            var end = await user.PostRawAsync($"/api/sessions/{session.Id}/end");
            Assert.Equal(HttpStatusCode.ServiceUnavailable, end.StatusCode);
            Assert.Contains("limite du jour", await ApiClient.MessageOf(end));
            await factory.WithDbAsync(async db => Assert.Equal(1, await db.CreditSpends.SumAsync(c => c.Amount)));
        }
    }
}
