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

    // ---------- Budget de la démo ----------

    private static async Task<AuthResponse> DemoAsync(HttpClient http) =>
        (await (await http.PostAsync("/api/auth/demo", null)).Content.ReadFromJsonAsync<AuthResponse>(ApiClient.Json))!;

    [Fact]
    public async Task Au_plus_trois_demos_par_connexion_et_par_jour()
    {
        await using var factory = DemoFactory();
        var http = factory.CreateClient();
        for (var i = 0; i < 3; i++)
            Assert.Equal(HttpStatusCode.OK, (await http.PostAsync("/api/auth/demo", null)).StatusCode);

        var fourth = await http.PostAsync("/api/auth/demo", null);

        Assert.Equal(HttpStatusCode.TooManyRequests, fourth.StatusCode);
        Assert.Contains("Trop de démos", await ApiClient.MessageOf(fourth));
        await factory.WithDbAsync(async db =>
        {
            Assert.Equal(3, await db.Users.CountAsync(u => u.IsDemo));
            // L'adresse IP n'est pas stockée, seulement une empreinte.
            var row = await db.DemoSignups.SingleAsync();
            Assert.Equal(64, row.IpHash.Length);
            Assert.Equal(3, row.Count);
        });

        // Le lendemain, le compteur repart de zéro (et l'ancien est purgé).
        await factory.WithDbAsync(db => db.DemoSignups.ExecuteUpdateAsync(d => d.SetProperty(x => x.Day, DateTime.UtcNow.Date.AddDays(-1))));
        using (var scope = factory.Services.CreateScope())
            await scope.ServiceProvider.GetRequiredService<PrivacyMaintenance>().RunOnceAsync();
        await factory.WithDbAsync(async db => Assert.False(await db.DemoSignups.AnyAsync()));
        Assert.Equal(HttpStatusCode.OK, (await http.PostAsync("/api/auth/demo", null)).StatusCode);
    }

    [Fact]
    public async Task Le_sous_plafond_demo_bloque_les_demos_mais_pas_les_inscrits()
    {
        await using var factory = DemoFactory(new()
        {
            ["Credits:GlobalDaily"] = "100", ["Credits:DemoGlobalDaily"] = "2", ["Credits:DemoDaily"] = "20",
            ["Demo:MaxPerIpPerDay"] = "10",
        });
        var http = factory.CreateClient();
        // Deux démos consomment toute la part de la démo…
        foreach (var scenario in new[] { 1, 2 })
        {
            var demo = factory.CreateClient();
            demo.DefaultRequestHeaders.Authorization = new("Bearer", (await DemoAsync(http)).Token);
            Assert.Equal(HttpStatusCode.OK, (await demo.PostAsJsonAsync("/api/sessions", new { scenarioId = scenario })).StatusCode);
        }
        // … une troisième est bloquée, alors qu'il lui reste des crédits personnels…
        var third = factory.CreateClient();
        third.DefaultRequestHeaders.Authorization = new("Bearer", (await DemoAsync(http)).Token);
        var blocked = await third.PostAsJsonAsync("/api/sessions", new { scenarioId = 1 });
        Assert.Equal(HttpStatusCode.ServiceUnavailable, blocked.StatusCode);
        Assert.Contains("limite du jour", await ApiClient.MessageOf(blocked));

        // … et un compte normal continue de jouer.
        var member = await ApiClient.NewUserAsync(factory);
        await member.StartSessionAsync();
    }

    [Fact]
    public async Task Des_depenses_simultanees_ne_depassent_jamais_le_plafond_global()
    {
        await using var factory = DemoFactory(new() { ["Credits:GlobalDaily"] = "5", ["Credits:FreeDaily"] = "10" });
        var users = new List<ApiClient>();
        for (var i = 0; i < 8; i++) users.Add(await ApiClient.NewUserAsync(factory));

        // 8 utilisateurs lancent 3 scènes chacun en même temps (24 demandes pour un budget de 5).
        var attempts = users.SelectMany(u => Enumerable.Range(1, 3).Select(n => u.PostRawAsync("/api/sessions", new { scenarioId = n })));
        var results = await Task.WhenAll(attempts);

        Assert.Equal(5, results.Count(r => r.IsSuccessStatusCode));
        await factory.WithDbAsync(async db => Assert.Equal(5, await db.CreditSpends.SumAsync(c => c.Amount)));
    }
}
