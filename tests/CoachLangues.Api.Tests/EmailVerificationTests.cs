using System.Net;
using System.Net.Http.Json;
using CoachLangues.Api.Contracts;
using CoachLangues.Api.Data;
using CoachLangues.Api.Services;
using CoachLangues.Api.Tests.Infrastructure;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace CoachLangues.Api.Tests;

/// <summary>Vérification de l'adresse email par un lien signé envoyé à l'inscription (Brevo en production).</summary>
public class EmailVerificationTests(PostgresFixture postgres) : ApiTestBase(postgres)
{
    private Task<HttpResponseMessage> Verify(string token) =>
        Factory.CreateClient().PostAsJsonAsync("/api/auth/verify-email", new { token });

    [Fact]
    public async Task L_inscription_envoie_un_lien_qui_verifie_l_adresse()
    {
        var user = await NewUserAsync();
        var email = user.Profile!.Email;
        Assert.False(user.Profile.EmailVerified);

        var sent = Assert.Single(Factory.Emails.Sent, m => m.To == email);
        Assert.Contains("https://replique.test/verifier-email?token=", sent.Html);
        Assert.Equal("Confirme ton adresse email", sent.Subject); // langue du site (fr dans les tests)

        Assert.Equal(HttpStatusCode.NoContent, (await Verify(Factory.Emails.LastToken(email))).StatusCode);
        Assert.True((await user.GetAsync<ProfileDto>("/api/profile")).EmailVerified);
        // Le lien peut être rouvert sans erreur.
        Assert.Equal(HttpStatusCode.NoContent, (await Verify(Factory.Emails.LastToken(email))).StatusCode);
    }

    [Fact]
    public async Task Un_compte_verifie_garde_son_mot_de_passe_quand_google_est_rattache()
    {
        var user = await NewUserAsync();
        var email = user.Profile!.Email;
        await Verify(Factory.Emails.LastToken(email));

        var res = await Factory.CreateClient().PostAsJsonAsync("/api/auth/google", new { credential = $"g-9|{email}|1|Testeur" });
        var auth = await res.Content.ReadFromJsonAsync<AuthResponse>(ApiClient.Json);
        Assert.True(auth!.Profile.HasPassword);
        Assert.Equal(HttpStatusCode.OK, (await user.Http.GetAsync("/api/profile")).StatusCode); // session non révoquée
    }

    [Theory]
    [InlineData("")]
    [InlineData("pas-un-jeton")]
    [InlineData("a.b.c.d")]
    public async Task Un_jeton_mal_forme_est_refuse(string token)
    {
        var res = await Verify(token);
        Assert.Equal(HttpStatusCode.BadRequest, res.StatusCode);
    }

    [Fact]
    public async Task Un_lien_modifie_expire_ou_pour_une_autre_adresse_est_refuse()
    {
        var user = await NewUserAsync();
        var email = user.Profile!.Email;
        var token = Factory.Emails.LastToken(email);

        // Signature intacte mais charge modifiée (expiration repoussée).
        var parts = token.Split('.');
        parts[1] = (long.Parse(parts[1]) + 3600).ToString();
        var res = await Verify(string.Join('.', parts));
        Assert.Equal(HttpStatusCode.BadRequest, res.StatusCode);
        Assert.Equal("Lien invalide ou expiré. Demande un nouveau lien depuis ton profil.", await ApiClient.MessageOf(res));

        // Lien signé mais expiré.
        var verification = Factory.Services.GetRequiredService<EmailVerification>();
        User stored = null!;
        await Factory.WithDbAsync(async db => stored = await db.Users.SingleAsync(u => u.Email == email));
        var expired = verification.CreateToken(stored, DateTimeOffset.UtcNow.AddHours(-25));
        Assert.Equal(HttpStatusCode.BadRequest, (await Verify(expired)).StatusCode);

        // Adresse du compte changée depuis l'envoi : l'ancien lien ne vaut plus.
        await Factory.WithDbAsync(async db =>
        {
            var u = await db.Users.SingleAsync(x => x.Email == email);
            u.Email = "nouvelle-" + email;
            await db.SaveChangesAsync();
        });
        Assert.Equal(HttpStatusCode.BadRequest, (await Verify(token)).StatusCode);
        await Factory.WithDbAsync(async db => Assert.False((await db.Users.SingleAsync(u => u.Id == stored.Id)).EmailVerified));
    }

    [Fact]
    public async Task Le_lien_peut_etre_renvoye_depuis_le_profil()
    {
        var user = await NewUserAsync();
        var email = user.Profile!.Email;

        Assert.Equal(HttpStatusCode.NoContent, (await user.PostRawAsync("/api/profile/resend-verification")).StatusCode);
        Assert.Equal(2, Factory.Emails.Sent.Count(m => m.To == email));

        // Une fois vérifié, plus rien n'est envoyé.
        await Verify(Factory.Emails.LastToken(email));
        Assert.Equal(HttpStatusCode.NoContent, (await user.PostRawAsync("/api/profile/resend-verification")).StatusCode);
        Assert.Equal(2, Factory.Emails.Sent.Count(m => m.To == email));
    }

    [Fact]
    public async Task Une_panne_d_envoi_ne_bloque_pas_l_inscription_mais_le_renvoi_le_signale()
    {
        Factory.Emails.Fail = true;
        var user = await NewUserAsync();
        Assert.NotNull(user.Profile);

        var res = await user.PostRawAsync("/api/profile/resend-verification");
        Assert.Equal(HttpStatusCode.ServiceUnavailable, res.StatusCode);
    }

    [Fact]
    public async Task Le_renvoi_est_limite_a_trois_par_heure()
    {
        var user = await NewUserAsync();
        for (var i = 0; i < 3; i++)
            Assert.Equal(HttpStatusCode.NoContent, (await user.PostRawAsync("/api/profile/resend-verification")).StatusCode);
        Assert.Equal(HttpStatusCode.TooManyRequests, (await user.PostRawAsync("/api/profile/resend-verification")).StatusCode);
    }
}
