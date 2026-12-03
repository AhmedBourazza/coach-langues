using System.Net;
using CoachLangues.Api.Controllers;
using CoachLangues.Api.Data;
using CoachLangues.Api.Services;
using CoachLangues.Api.Tests.Infrastructure;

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
}
