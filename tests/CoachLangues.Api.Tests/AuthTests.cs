using System.Net;
using System.Net.Http.Json;
using CoachLangues.Api.Contracts;
using CoachLangues.Api.Tests.Infrastructure;

namespace CoachLangues.Api.Tests;

public class AuthTests(PostgresFixture postgres) : ApiTestBase(postgres)
{
    [Fact]
    public async Task Inscription_renvoie_un_jeton_et_un_profil_a_completer()
    {
        var user = await NewUserAsync(withProfile: false);

        Assert.NotNull(user.Profile);
        Assert.False(user.Profile!.OnboardingDone);
        var profile = await user.GetAsync<ProfileDto>("/api/profile");
        Assert.Equal(user.Profile.Email, profile.Email);
    }

    [Fact]
    public async Task Email_deja_utilise_est_refuse_quelle_que_soit_la_casse()
    {
        var http = Factory.CreateClient();
        var body = new { email = "Dupont@Example.test", password = "Motdepasse-123", displayName = "A", acceptTerms = true };
        Assert.Equal(HttpStatusCode.OK, (await http.PostAsJsonAsync("/api/auth/register", body)).StatusCode);

        var again = await http.PostAsJsonAsync("/api/auth/register", body with { email = "dupont@example.TEST" });

        Assert.Equal(HttpStatusCode.Conflict, again.StatusCode);
    }

    [Fact]
    public async Task Inscriptions_simultanees_avec_le_meme_email_ne_creent_qu_un_compte()
    {
        var body = new { email = "course@example.test", password = "Motdepasse-123", displayName = "A", acceptTerms = true };
        var results = await Task.WhenAll(Enumerable.Range(0, 8)
            .Select(_ => Factory.CreateClient().PostAsJsonAsync("/api/auth/register", body)));

        Assert.Equal(1, results.Count(r => r.StatusCode == HttpStatusCode.OK));
        Assert.All(results.Where(r => r.StatusCode != HttpStatusCode.OK), r => Assert.Equal(HttpStatusCode.Conflict, r.StatusCode));
    }

    [Fact]
    public async Task Connexion_avec_le_bon_et_le_mauvais_mot_de_passe()
    {
        var http = Factory.CreateClient();
        await http.PostAsJsonAsync("/api/auth/register", new { email = "login@example.test", password = "Motdepasse-123", displayName = "A", acceptTerms = true });

        var ok = await http.PostAsJsonAsync("/api/auth/login", new { email = "LOGIN@example.test", password = "Motdepasse-123" });
        var ko = await http.PostAsJsonAsync("/api/auth/login", new { email = "login@example.test", password = "mauvais-mot-de-passe" });

        Assert.Equal(HttpStatusCode.OK, ok.StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, ko.StatusCode);
    }

    [Fact]
    public async Task Mot_de_passe_trop_court_est_refuse()
    {
        var res = await Factory.CreateClient().PostAsJsonAsync("/api/auth/register",
            new { email = "court@example.test", password = "123", displayName = "A", acceptTerms = true });

        Assert.Equal(HttpStatusCode.BadRequest, res.StatusCode);
    }

    [Theory]
    [InlineData("/api/profile")]
    [InlineData("/api/scenarios")]
    [InlineData("/api/sessions/current")]
    [InlineData("/api/vocabulary")]
    public async Task Les_pages_privees_exigent_une_connexion(string url)
    {
        var res = await Factory.CreateClient().GetAsync(url);

        Assert.Equal(HttpStatusCode.Unauthorized, res.StatusCode);
    }

    [Fact]
    public async Task Langue_apprise_identique_a_la_langue_maternelle_est_refusee()
    {
        var user = await NewUserAsync(withProfile: false);

        var res = await user.Http.PutAsJsonAsync("/api/profile",
            new { displayName = "A", nativeLanguage = "en", targetLanguage = "en", level = "A2" }, ApiClient.Json);

        Assert.Equal(HttpStatusCode.BadRequest, res.StatusCode);
    }

    [Fact]
    public async Task Point_de_sante_repond_sans_connexion()
    {
        var res = await Factory.CreateClient().GetAsync("/health");

        Assert.Equal(HttpStatusCode.OK, res.StatusCode);
        Assert.Equal("Healthy", await res.Content.ReadAsStringAsync());
    }
}
