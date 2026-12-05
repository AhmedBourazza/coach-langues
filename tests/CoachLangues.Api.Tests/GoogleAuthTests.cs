using System.Net;
using System.Net.Http.Json;
using CoachLangues.Api.Contracts;
using CoachLangues.Api.Tests.Infrastructure;
using Microsoft.EntityFrameworkCore;

namespace CoachLangues.Api.Tests;

/// <summary>« Continuer avec Google » : création, rattachement à un compte existant, refus des jetons invalides.</summary>
public class GoogleAuthTests(PostgresFixture postgres) : ApiTestBase(postgres)
{
    private PostgresFixture Postgres { get; } = postgres;

    private Task<HttpResponseMessage> Google(string credential) =>
        Factory.CreateClient().PostAsJsonAsync("/api/auth/google", new { credential });

    [Fact]
    public async Task Une_premiere_connexion_cree_le_compte_sans_mot_de_passe()
    {
        var res = await Google("g-1|lea@gmail.com|1|Léa Martin");
        var auth = await res.Content.ReadFromJsonAsync<AuthResponse>(ApiClient.Json);

        Assert.Equal(HttpStatusCode.OK, res.StatusCode);
        Assert.Equal("lea@gmail.com", auth!.Profile.Email);
        Assert.Equal("Léa Martin", auth.Profile.DisplayName);
        Assert.False(auth.Profile.HasPassword);
        Assert.True(auth.Profile.HasGoogle);

        // Deuxième connexion : même compte, pas de doublon.
        var again = await (await Google("g-1|lea@gmail.com|1|Léa Martin")).Content.ReadFromJsonAsync<AuthResponse>(ApiClient.Json);
        Assert.Equal(auth.Profile.Id, again!.Profile.Id);
        await Factory.WithDbAsync(async db => Assert.Equal(1, await db.Users.CountAsync(u => u.Email == "lea@gmail.com")));
    }

    [Fact]
    public async Task Le_meme_email_rattache_google_au_compte_existant()
    {
        var user = await NewUserAsync();
        var email = user.Profile!.Email;

        var auth = await (await Google($"g-2|{email}|1|Autre nom")).Content.ReadFromJsonAsync<AuthResponse>(ApiClient.Json);

        Assert.Equal(user.Profile.Id, auth!.Profile.Id);
        Assert.True(auth.Profile.HasGoogle);
        // Email jamais prouvé à l'inscription : le mot de passe est effacé au rattachement (voir le test suivant).
        Assert.False(auth.Profile.HasPassword);
    }

    [Fact]
    public async Task Un_inscrit_avec_l_email_d_un_autre_perd_l_acces_quand_le_vrai_proprietaire_se_connecte_avec_google()
    {
        // Un attaquant s'inscrit avec l'email de la victime et un mot de passe de son choix.
        const string email = "victime@gmail.com", password = "MotDePasseAttaquant1!";
        var register = await Factory.CreateClient().PostAsJsonAsync("/api/auth/register",
            new { email, password, displayName = "Faux", acceptTerms = true });
        var created = await register.Content.ReadFromJsonAsync<AuthResponse>(ApiClient.Json);
        await Factory.WithDbAsync(async db => Assert.False((await db.Users.SingleAsync(u => u.Email == email)).EmailVerified));

        // La victime se connecte avec Google : le compte est rattaché à son identité…
        var google = await (await Google($"g-6|{email}|1|Vraie Victime")).Content.ReadFromJsonAsync<AuthResponse>(ApiClient.Json);
        Assert.Equal(created!.Profile.Id, google!.Profile.Id);
        Assert.True(google.Profile.HasGoogle);

        // … la session ouverte par l'attaquant à l'inscription est révoquée, celle de la victime fonctionne…
        var attacker = Factory.CreateClient();
        attacker.DefaultRequestHeaders.Authorization = new("Bearer", created.Token);
        Assert.Equal(HttpStatusCode.Unauthorized, (await attacker.GetAsync("/api/profile")).StatusCode);
        var victim = Factory.CreateClient();
        victim.DefaultRequestHeaders.Authorization = new("Bearer", google.Token);
        Assert.Equal(HttpStatusCode.OK, (await victim.GetAsync("/api/profile")).StatusCode);

        // … et le mot de passe de l'attaquant ne fonctionne plus.
        var login = await Factory.CreateClient().PostAsJsonAsync("/api/auth/login", new { email, password });
        Assert.Equal(HttpStatusCode.Unauthorized, login.StatusCode);
        await Factory.WithDbAsync(async db =>
        {
            var user = await db.Users.SingleAsync(u => u.Email == email);
            Assert.True(user.EmailVerified);
            Assert.Equal("", user.PasswordHash);
            Assert.Equal("g-6", user.GoogleSubject);
        });

        // Les connexions Google suivantes ne changent plus rien.
        var again = await (await Google($"g-6|{email}|1|Vraie Victime")).Content.ReadFromJsonAsync<AuthResponse>(ApiClient.Json);
        Assert.Equal(google.Profile.Id, again!.Profile.Id);
    }

    [Fact]
    public async Task Un_compte_cree_avec_google_a_un_email_verifie()
    {
        var auth = await (await Google("g-7|neo@gmail.com|1|Neo")).Content.ReadFromJsonAsync<AuthResponse>(ApiClient.Json);
        await Factory.WithDbAsync(async db => Assert.True((await db.Users.SingleAsync(u => u.Id == auth!.Profile.Id)).EmailVerified));
    }

    [Theory]
    [InlineData("refuse")]
    [InlineData("g-3|pas-verifie@gmail.com|0|X")]
    public async Task Un_jeton_invalide_ou_un_email_non_verifie_est_refuse(string credential)
    {
        var res = await Google(credential);
        Assert.Equal(HttpStatusCode.Unauthorized, res.StatusCode);
    }

    [Fact]
    public async Task Sans_id_client_configure_la_connexion_google_est_fermee()
    {
        await using var factory = new ApiFactory(Postgres.NewDatabase(), settings: new Dictionary<string, string> { ["Google:ClientId"] = "" });
        var res = await factory.CreateClient().PostAsJsonAsync("/api/auth/google", new { credential = "g-4|a@gmail.com|1|A" });
        Assert.Equal(HttpStatusCode.NotFound, res.StatusCode);
    }

    [Fact]
    public async Task Un_compte_google_ne_se_connecte_pas_par_mot_de_passe_et_se_supprime_avec_son_email()
    {
        var auth = await (await Google("g-5|sam@gmail.com|1|Sam")).Content.ReadFromJsonAsync<AuthResponse>(ApiClient.Json);
        var login = await Factory.CreateClient().PostAsJsonAsync("/api/auth/login", new { email = "sam@gmail.com", password = "" });
        Assert.NotEqual(HttpStatusCode.OK, login.StatusCode);

        var http = Factory.CreateClient();
        http.DefaultRequestHeaders.Authorization = new("Bearer", auth!.Token);
        Assert.Equal(HttpStatusCode.BadRequest, (await http.PostAsJsonAsync("/api/profile/delete", new { email = "autre@gmail.com" })).StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, (await http.PostAsJsonAsync("/api/profile/delete", new { email = "SAM@gmail.com" })).StatusCode);
    }
}
