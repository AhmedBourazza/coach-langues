using System.Net;
using System.Net.Http.Json;
using CoachLangues.Api.Contracts;
using CoachLangues.Api.Services;
using CoachLangues.Api.Tests.Infrastructure;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace CoachLangues.Api.Tests;

/// <summary>Démo publique (portfolio) : compte temporaire, quotas réduits, plafond global, déploiement.</summary>
public class DemoTests(PostgresFixture postgres) : ApiTestBase(postgres)
{
    private PostgresFixture Postgres { get; } = postgres;

    private ApiFactory DemoFactory(Dictionary<string, string>? extra = null)
    {
        var settings = new Dictionary<string, string> { ["Demo:Enabled"] = "true" };
        foreach (var (k, v) in extra ?? []) settings[k] = v;
        return new ApiFactory(Postgres.NewDatabase(), settings: settings);
    }

    [Fact]
    public async Task La_demo_est_fermee_par_defaut()
    {
        var res = await Factory.CreateClient().PostAsync("/api/auth/demo", null);
        Assert.Equal(HttpStatusCode.NotFound, res.StatusCode);
    }

    [Fact]
    public async Task Un_clic_donne_un_compte_pret_a_jouer_avec_un_quota_reduit()
    {
        await using var factory = DemoFactory(new() { ["Credits:DemoDaily"] = "2" });
        var http = factory.CreateClient();

        var auth = await (await http.PostAsync("/api/auth/demo", null)).Content.ReadFromJsonAsync<AuthResponse>(ApiClient.Json);

        Assert.True(auth!.Profile.IsDemo);
        Assert.True(auth.Profile.OnboardingDone);
        http.DefaultRequestHeaders.Authorization = new("Bearer", auth.Token);
        Assert.Equal(HttpStatusCode.OK, (await http.PostAsJsonAsync("/api/sessions", new { scenarioId = 1 })).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await http.PostAsJsonAsync("/api/sessions", new { scenarioId = 2 })).StatusCode);
        Assert.Equal(HttpStatusCode.PaymentRequired, (await http.PostAsJsonAsync("/api/sessions", new { scenarioId = 3 })).StatusCode);
    }

    [Fact]
    public async Task Les_comptes_de_demo_sont_effaces_apres_24_h()
    {
        await using var factory = DemoFactory();
        var old = await (await factory.CreateClient().PostAsync("/api/auth/demo", null)).Content.ReadFromJsonAsync<AuthResponse>(ApiClient.Json);
        var fresh = await (await factory.CreateClient().PostAsync("/api/auth/demo", null)).Content.ReadFromJsonAsync<AuthResponse>(ApiClient.Json);
        await factory.WithDbAsync(db => db.Users.Where(u => u.Id == old!.Profile.Id)
            .ExecuteUpdateAsync(u => u.SetProperty(x => x.CreatedAt, DateTime.UtcNow.AddHours(-25))));

        using (var scope = factory.Services.CreateScope())
            await scope.ServiceProvider.GetRequiredService<PrivacyMaintenance>().RunOnceAsync();

        await factory.WithDbAsync(async db =>
        {
            Assert.False(await db.Users.AnyAsync(u => u.Id == old!.Profile.Id));
            Assert.True(await db.Users.AnyAsync(u => u.Id == fresh!.Profile.Id));
        });
    }

    [Fact]
    public async Task Le_plafond_global_du_jour_protege_le_budget()
    {
        await using var factory = DemoFactory(new() { ["Credits:GlobalDaily"] = "1" });
        var alice = await ApiClient.NewUserAsync(factory);
        var bob = await ApiClient.NewUserAsync(factory);
        await alice.StartSessionAsync();

        var res = await bob.PostRawAsync("/api/sessions", new { scenarioId = 1 });

        Assert.Equal(HttpStatusCode.ServiceUnavailable, res.StatusCode);
        Assert.Contains("limite du jour", await ApiClient.MessageOf(res));
    }

    [Fact]
    public async Task En_local_le_nombre_de_scenes_n_est_pas_limite()
    {
        await using var factory = new ApiFactory(Postgres.NewDatabase(), settings: new Dictionary<string, string> { ["Plans:Unlimited"] = "true" });
        var user = await ApiClient.NewUserAsync(factory);
        for (var i = 1; i <= 5; i++) await user.StartSessionAsync(i);

        var credits = await user.GetAsync<CreditsDto>("/api/credits");
        Assert.Null(credits.Left);
    }

    [Theory]
    [InlineData("postgresql://alex:p%40ss@ep-x.eu-central-1.aws.neon.tech/neondb?sslmode=require&channel_binding=require",
        "ep-x.eu-central-1.aws.neon.tech", 5432, "neondb", "alex", "p@ss")]
    [InlineData("postgres://u:pw@db.example:6543/app", "db.example", 6543, "app", "u", "pw")]
    public void Une_url_postgresql_est_acceptee(string url, string host, int port, string db, string user, string password)
    {
        var cs = new Npgsql.NpgsqlConnectionStringBuilder(ConnectionStrings.Normalize(url));
        Assert.Equal(host, cs.Host);
        Assert.Equal(port, cs.Port);
        Assert.Equal(db, cs.Database);
        Assert.Equal(user, cs.Username);
        Assert.Equal(password, cs.Password);
        Assert.Equal(Npgsql.SslMode.Require, cs.SslMode);
    }

    [Fact]
    public void Une_chaine_classique_est_gardee_telle_quelle()
    {
        const string cs = "Host=localhost;Port=55432;Database=replique;Username=replique;Password=x";
        Assert.Equal(cs, ConnectionStrings.Normalize(cs));
    }
}
