using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using CoachLangues.Api.Contracts;
using CoachLangues.Api.Controllers;
using CoachLangues.Api.Data;
using CoachLangues.Api.Services;
using CoachLangues.Api.Tests.Infrastructure;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace CoachLangues.Api.Tests;

/// <summary>Mot de passe oublié, changement de mot de passe, déconnexion de tous les appareils, mots de passe trop faibles.</summary>
public class PasswordTests(PostgresFixture postgres) : ApiTestBase(postgres)
{
    private const string Password = "Motdepasse-123"; // celui de ApiClient.NewUserAsync
    private PostgresFixture Postgres { get; } = postgres;

    private Task<HttpResponseMessage> Forgot(string email) =>
        Factory.CreateClient().PostAsJsonAsync("/api/auth/forgot-password", new { email });

    private Task<HttpResponseMessage> Reset(string token, string password) =>
        Factory.CreateClient().PostAsJsonAsync("/api/auth/reset-password", new { token, password });

    private Task<HttpResponseMessage> Login(string email, string password) =>
        Factory.CreateClient().PostAsJsonAsync("/api/auth/login", new { email, password });

    private HttpClient WithToken(string token)
    {
        var http = Factory.CreateClient();
        http.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", token);
        return http;
    }

    [Fact]
    public async Task Mot_de_passe_oublie_meme_reponse_que_le_compte_existe_ou_non()
    {
        var user = await NewUserAsync();
        var email = user.Profile!.Email;

        var known = await Forgot(email.ToUpperInvariant());
        var unknown = await Forgot("personne@example.test");

        Assert.Equal(HttpStatusCode.Accepted, known.StatusCode);
        Assert.Equal(HttpStatusCode.Accepted, unknown.StatusCode);
        Assert.Equal(await ApiClient.MessageOf(known), await ApiClient.MessageOf(unknown));
        Assert.NotNull(await Factory.Emails.WaitResetTokenAsync(email));
        Assert.DoesNotContain(Factory.Emails.Sent, m => m.To == "personne@example.test");
        // Le jeton est dans le fragment (#) du lien : jamais envoyé au serveur ni écrit dans les journaux d'accès.
        Assert.Contains(Factory.Emails.Sent, m => m.To == email && m.Html.Contains("https://replique.test/nouveau-mot-de-passe#token="));
    }

    [Fact]
    public async Task Le_lien_change_le_mot_de_passe_une_seule_fois_et_revoque_les_sessions()
    {
        var user = await NewUserAsync();
        var email = user.Profile!.Email;
        Assert.False(user.Profile.EmailVerified);
        await Forgot(email);
        var token = (await Factory.Emails.WaitResetTokenAsync(email))!;

        var res = await Reset(token, "Nouveau-secret-456");
        Assert.Equal(HttpStatusCode.OK, res.StatusCode);
        var auth = (await res.Content.ReadFromJsonAsync<AuthResponse>(ApiClient.Json))!;
        Assert.True(auth.Profile.EmailVerified); // le lien a été reçu à cette adresse

        Assert.Equal(HttpStatusCode.Unauthorized, (await user.Http.GetAsync("/api/profile")).StatusCode); // ancienne session révoquée
        Assert.Equal(HttpStatusCode.OK, (await WithToken(auth.Token).GetAsync("/api/profile")).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await Login(email, Password)).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await Login(email, "Nouveau-secret-456")).StatusCode);

        var again = await Reset(token, "Encore-un-autre-789");
        Assert.Equal(HttpStatusCode.BadRequest, again.StatusCode); // usage unique
        Assert.Equal(PasswordResetMessages.Invalid, await ApiClient.MessageOf(again));
    }

    [Fact]
    public async Task Un_lien_modifie_expire_ou_d_un_autre_compte_est_refuse()
    {
        var alice = await NewUserAsync();
        var bob = await NewUserAsync();
        await Forgot(alice.Profile!.Email);
        var token = (await Factory.Emails.WaitResetTokenAsync(alice.Profile.Email))!;
        var parts = token.Split('.');

        var otherUser = string.Join('.', bob.Profile!.Id.ToString("N"), parts[1], parts[2], parts[3]);
        var tampered = string.Join('.', parts[0], (long.Parse(parts[1]) + 3600).ToString(), parts[2], parts[3]);
        string expired = "";
        await Factory.WithDbAsync(async db =>
        {
            var user = await db.Users.SingleAsync(u => u.Id == alice.Profile.Id);
            var resets = Factory.Services.GetRequiredService<PasswordReset>();
            expired = resets.CreateToken(user, DateTimeOffset.UtcNow.AddHours(-2));
        });

        foreach (var bad in new[] { otherUser, tampered, expired, "", "a.b.c.d", token + "0" })
            Assert.Equal(HttpStatusCode.BadRequest, (await Reset(bad, "Nouveau-secret-456")).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await Login(alice.Profile.Email, Password)).StatusCode); // rien n'a changé
    }

    [Fact]
    public async Task Pas_plus_de_trois_liens_par_heure_pour_une_meme_adresse()
    {
        var user = await NewUserAsync();
        var email = user.Profile!.Email;

        for (var i = 0; i < 5; i++)
            Assert.Equal(HttpStatusCode.Accepted, (await Forgot(email)).StatusCode);

        Assert.NotNull(await Factory.Emails.WaitResetTokenAsync(email, expectedCount: 3));
        await Task.Delay(300);
        Assert.Equal(3, Factory.Emails.Sent.Count(m => m.To == email && m.Text.Contains("nouveau-mot-de-passe")));
    }

    [Fact]
    public async Task Un_compte_google_sans_mot_de_passe_peut_en_choisir_un_par_le_lien()
    {
        var google = await Factory.CreateClient().PostAsJsonAsync("/api/auth/google", new { credential = "g-42|google-seul@example.test|1|Gaston" });
        var auth = (await google.Content.ReadFromJsonAsync<AuthResponse>(ApiClient.Json))!;
        Assert.False(auth.Profile.HasPassword);

        // Sans mot de passe, le changement depuis le compte est refusé : il faut passer par l'email.
        var change = await WithToken(auth.Token).PostAsJsonAsync("/api/profile/password", new { currentPassword = "x", newPassword = "Nouveau-secret-456" });
        Assert.Equal(HttpStatusCode.BadRequest, change.StatusCode);

        await Forgot("google-seul@example.test");
        var token = (await Factory.Emails.WaitResetTokenAsync("google-seul@example.test"))!;
        var reset = await Reset(token, "Nouveau-secret-456");
        Assert.True((await reset.Content.ReadFromJsonAsync<AuthResponse>(ApiClient.Json))!.Profile.HasPassword);
        Assert.Equal(HttpStatusCode.OK, (await Login("google-seul@example.test", "Nouveau-secret-456")).StatusCode);
    }

    [Fact]
    public async Task Aucun_lien_pour_un_compte_de_demo()
    {
        await using var factory = new ApiFactory(Postgres.NewDatabase(), settings: new Dictionary<string, string> { ["Demo:Enabled"] = "true" });
        var demo = (await (await factory.CreateClient().PostAsync("/api/auth/demo", null)).Content.ReadFromJsonAsync<AuthResponse>(ApiClient.Json))!;

        Assert.Equal(HttpStatusCode.Accepted, (await factory.CreateClient().PostAsJsonAsync("/api/auth/forgot-password", new { email = demo.Profile.Email })).StatusCode);
        await Task.Delay(300);
        Assert.DoesNotContain(factory.Emails.Sent, m => m.To == demo.Profile.Email);
    }

    [Fact]
    public async Task Changer_son_mot_de_passe_exige_l_actuel_et_deconnecte_les_autres_appareils()
    {
        var user = await NewUserAsync();
        var email = user.Profile!.Email;
        var otherDevice = (await (await Login(email, Password)).Content.ReadFromJsonAsync<AuthResponse>(ApiClient.Json))!.Token;

        var wrong = await user.PostRawAsync("/api/profile/password", new { currentPassword = "pas-le-bon-123", newPassword = "Nouveau-secret-456" });
        Assert.Equal(HttpStatusCode.BadRequest, wrong.StatusCode);
        Assert.Equal("Mot de passe incorrect.", await ApiClient.MessageOf(wrong));

        var auth = await user.PostAsync<AuthResponse>("/api/profile/password", new { currentPassword = Password, newPassword = "Nouveau-secret-456" });

        Assert.Equal(HttpStatusCode.OK, (await WithToken(auth.Token).GetAsync("/api/profile")).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await WithToken(otherDevice).GetAsync("/api/profile")).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await user.Http.GetAsync("/api/profile")).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await Login(email, "Nouveau-secret-456")).StatusCode);
    }

    [Fact]
    public async Task Le_mot_de_passe_actuel_ne_se_devine_pas_par_le_compte()
    {
        var user = await NewUserAsync();
        for (var i = 0; i < 5; i++)
            await user.PostRawAsync("/api/profile/password", new { currentPassword = $"essai-numero-{i}", newPassword = "Nouveau-secret-456" });

        // Bloqué comme la connexion, même avec le bon mot de passe.
        var blocked = await user.PostRawAsync("/api/profile/password", new { currentPassword = Password, newPassword = "Nouveau-secret-456" });
        Assert.Equal(HttpStatusCode.TooManyRequests, blocked.StatusCode);
    }

    [Fact]
    public async Task Se_deconnecter_partout_revoque_tous_les_jetons()
    {
        var user = await NewUserAsync();
        var otherDevice = (await (await Login(user.Profile!.Email, Password)).Content.ReadFromJsonAsync<AuthResponse>(ApiClient.Json))!.Token;

        Assert.Equal(HttpStatusCode.NoContent, (await user.PostRawAsync("/api/profile/logout-everywhere")).StatusCode);

        Assert.Equal(HttpStatusCode.Unauthorized, (await user.Http.GetAsync("/api/profile")).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await WithToken(otherDevice).GetAsync("/api/profile")).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await Login(user.Profile.Email, Password)).StatusCode); // le mot de passe reste valable
    }

    [Theory]
    [InlineData("password123")]
    [InlineData("12345678")]
    [InlineData("AZERTYUIOP")]
    [InlineData("aaaaaaaaaa")]
    [InlineData("abababababab")]
    [InlineData("faible@example.test")]
    public async Task Les_mots_de_passe_trop_faciles_sont_refuses(string password)
    {
        var res = await Factory.CreateClient().PostAsJsonAsync("/api/auth/register",
            new { email = "faible@example.test", password, displayName = "A", acceptTerms = true });

        Assert.Equal(HttpStatusCode.BadRequest, res.StatusCode);
        Assert.Equal(PasswordPolicy.TooCommonMessage, await ApiClient.MessageOf(res));
    }

    [Fact]
    public async Task Un_mot_de_passe_faible_est_aussi_refuse_au_changement_et_a_la_reinitialisation()
    {
        var user = await NewUserAsync();
        var change = await user.PostRawAsync("/api/profile/password", new { currentPassword = Password, newPassword = "motdepasse" });
        Assert.Equal(HttpStatusCode.BadRequest, change.StatusCode);

        await Forgot(user.Profile!.Email);
        var token = (await Factory.Emails.WaitResetTokenAsync(user.Profile.Email))!;
        Assert.Equal(HttpStatusCode.BadRequest, (await Reset(token, "qwertyuiop")).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await Reset(token, "Un-bon-secret-2026")).StatusCode); // le lien reste utilisable
    }

    [Fact]
    public void La_politique_accepte_une_phrase_de_passe_ordinaire()
    {
        Assert.Null(PasswordPolicy.Check("cheval correct pile agrafe", "jean@example.test", "Jean"));
        Assert.Null(PasswordPolicy.Check("Motdepasse-123"));
        Assert.NotNull(PasswordPolicy.Check("jean.dupont", "jean.dupont@example.test"));
    }
}

/// <summary>Messages attendus (raccourcis).</summary>
internal static class PasswordResetMessages
{
    public const string Invalid = AuthController.InvalidResetLinkMessage;
}
