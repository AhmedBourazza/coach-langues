using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using CoachLangues.Api.Contracts;
using CoachLangues.Api.Services;
using CoachLangues.Api.Tests.Infrastructure;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace CoachLangues.Api.Tests;

/// <summary>Obligations légales : conditions acceptées, droits d'accès et d'effacement, durée de conservation.</summary>
public class PrivacyTests(PostgresFixture postgres) : ApiTestBase(postgres)
{
    [Fact]
    public async Task Sans_accepter_les_conditions_pas_de_compte()
    {
        var res = await Factory.CreateClient().PostAsJsonAsync("/api/auth/register",
            new { email = "sans-cgu@example.test", password = "Motdepasse-123", displayName = "A" });

        Assert.Equal(HttpStatusCode.BadRequest, res.StatusCode);
        await Factory.WithDbAsync(async db => Assert.False(await db.Users.AnyAsync(u => u.Email == "sans-cgu@example.test")));
    }

    [Fact]
    public async Task L_acceptation_des_conditions_est_datee_et_versionnee()
    {
        var user = await NewUserAsync();

        await Factory.WithDbAsync(async db =>
        {
            var saved = await db.Users.SingleAsync(u => u.Id == user.Profile!.Id);
            Assert.Equal(LegalTerms.Version, saved.TermsVersion);
            Assert.NotNull(saved.TermsAcceptedAt);
        });
    }

    [Fact]
    public async Task L_export_contient_toutes_les_donnees_du_compte_sans_le_mot_de_passe()
    {
        var user = await NewUserAsync();
        var session = await user.StartSessionAsync();
        await user.SendAsync(session.Id, $"Hello, {FakeCoachAiService.WrongFragment} a pizza");

        var res = await user.Http.GetAsync("/api/profile/export");

        Assert.Equal(HttpStatusCode.OK, res.StatusCode);
        Assert.Equal("attachment", res.Content.Headers.ContentDisposition?.DispositionType);
        var raw = await res.Content.ReadAsStringAsync();
        Assert.DoesNotContain("PasswordHash", raw, StringComparison.OrdinalIgnoreCase);
        var json = JsonDocument.Parse(raw).RootElement;
        Assert.Equal(user.Profile!.Email, json.GetProperty("account").GetProperty("email").GetString());
        var messages = json.GetProperty("scenes")[0].GetProperty("messages");
        Assert.Contains(messages.EnumerateArray(), m => m.GetProperty("content").GetString()!.Contains("a pizza"));
        Assert.Contains(messages.EnumerateArray(), m => m.GetProperty("corrections").ValueKind == JsonValueKind.Array);
    }

    [Fact]
    public async Task L_export_ne_montre_pas_les_donnees_des_autres()
    {
        var alice = await NewUserAsync();
        var bob = await NewUserAsync();
        await alice.SendAsync((await alice.StartSessionAsync()).Id, "Secret d'Alice");

        var raw = await bob.Http.GetStringAsync("/api/profile/export");

        Assert.DoesNotContain("Secret d'Alice", raw);
        Assert.DoesNotContain(alice.Profile!.Email, raw);
    }

    [Fact]
    public async Task Supprimer_son_compte_efface_tout_et_demande_le_mot_de_passe()
    {
        var user = await NewUserAsync();
        var session = await user.StartSessionAsync();
        await user.SendAsync(session.Id, "Hello");

        var wrong = await user.PostRawAsync("/api/profile/delete", new { password = "pas-le-bon" });
        Assert.Equal(HttpStatusCode.BadRequest, wrong.StatusCode);

        var ok = await user.PostRawAsync("/api/profile/delete", new { password = "Motdepasse-123" });
        Assert.Equal(HttpStatusCode.NoContent, ok.StatusCode);

        var id = user.Profile!.Id;
        await Factory.WithDbAsync(async db =>
        {
            Assert.False(await db.Users.AnyAsync(u => u.Id == id));
            Assert.False(await db.Sessions.AnyAsync(s => s.UserId == id));
            Assert.False(await db.Messages.AnyAsync(m => m.SessionId == session.Id));
            Assert.False(await db.Vocabulary.AnyAsync(v => v.UserId == id));
        });
        // L'ancien jeton ne donne plus accès à rien.
        Assert.Equal(HttpStatusCode.Unauthorized, (await user.Http.GetAsync("/api/profile")).StatusCode);
    }

    [Fact]
    public async Task Les_comptes_inactifs_depuis_deux_ans_sont_supprimes()
    {
        var dormant = await NewUserAsync();
        var active = await NewUserAsync();
        await dormant.StartSessionAsync();
        await Factory.WithDbAsync(db => db.Users.Where(u => u.Id == dormant.Profile!.Id)
            .ExecuteUpdateAsync(u => u.SetProperty(x => x.LastActiveAt, DateTime.UtcNow.AddDays(-731))));

        using (var scope = Factory.Services.CreateScope())
            await scope.ServiceProvider.GetRequiredService<PrivacyMaintenance>().RunOnceAsync();

        await Factory.WithDbAsync(async db =>
        {
            Assert.False(await db.Users.AnyAsync(u => u.Id == dormant.Profile!.Id));
            Assert.False(await db.Sessions.AnyAsync(s => s.UserId == dormant.Profile!.Id));
            Assert.True(await db.Users.AnyAsync(u => u.Id == active.Profile!.Id));
        });
    }

    [Fact]
    public async Task Se_connecter_met_a_jour_la_derniere_activite()
    {
        var user = await NewUserAsync();
        var old = DateTime.UtcNow.AddDays(-100);
        await Factory.WithDbAsync(db => db.Users.Where(u => u.Id == user.Profile!.Id)
            .ExecuteUpdateAsync(u => u.SetProperty(x => x.LastActiveAt, old)));

        await user.GetAsync<ProfileDto>("/api/profile");

        await Factory.WithDbAsync(async db =>
            Assert.True((await db.Users.SingleAsync(u => u.Id == user.Profile!.Id)).LastActiveAt > DateTime.UtcNow.AddMinutes(-1)));
    }

    [Fact]
    public async Task Les_mentions_legales_viennent_de_la_configuration()
    {
        await using var factory = new ApiFactory(Postgres.NewDatabase(), settings: new Dictionary<string, string>
        {
            ["Legal:PublisherName"] = "Éditeur Test",
            ["Legal:HostName"] = "Hébergeur Test",
        });

        var legal = await factory.CreateClient().GetFromJsonAsync<LegalInfoDto>("/api/legal");

        Assert.Equal("Éditeur Test", legal!.PublisherName);
        Assert.Equal("Hébergeur Test", legal.HostName);
        Assert.Null(legal.ContactEmail); // vide = non renseigné
        Assert.Equal(LegalTerms.Version, legal.TermsVersion);
        Assert.Equal(730, legal.InactiveAccountDays);
    }

    private PostgresFixture Postgres { get; } = postgres;
}
