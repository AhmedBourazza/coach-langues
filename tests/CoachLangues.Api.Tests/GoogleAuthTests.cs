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
        Assert.True(auth.Profile.HasPassword);
        Assert.True(auth.Profile.HasGoogle);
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
