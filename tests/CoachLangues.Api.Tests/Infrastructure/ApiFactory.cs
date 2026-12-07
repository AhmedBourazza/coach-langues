using CoachLangues.Api.Data;
using CoachLangues.Api.Services;
using CoachLangues.Api.Services.Live;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.AspNetCore.TestHost;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;

namespace CoachLangues.Api.Tests.Infrastructure;

/// <summary>
/// L'API réelle, lancée en mémoire, sur une base PostgreSQL neuve, avec le faux coach.
/// Environnement « Testing » : ni appsettings.Development.json ni user-secrets.
/// </summary>
public sealed class ApiFactory(string connectionString, int aiPerMinute = 1000, int authPerMinute = 1000,
    IReadOnlyDictionary<string, string>? settings = null)
    : WebApplicationFactory<Program>
{
    protected override void ConfigureWebHost(IWebHostBuilder builder)
    {
        builder.UseEnvironment("Testing");
        builder.UseSetting("ConnectionStrings:Default", connectionString);
        builder.UseSetting("Database:MaxPoolSize", "10");
        builder.UseSetting("Jwt:Key", "cle-de-test-uniquement-0123456789-abcdefghij");
        builder.UseSetting("Ai:Provider", "gemini");
        builder.UseSetting("RateLimits:AiPerMinute", aiPerMinute.ToString());
        builder.UseSetting("RateLimits:AuthPerMinute", authPerMinute.ToString());
        // Crédits : 3 par jour, seul le démarrage d'une scène coûte (les tests de crédits règlent le reste).
        builder.UseSetting("Credits:FreeDaily", "3");
        foreach (var action in new[] { "scene_message", "scene_summary", "game_start", "game_turn", "transcribe", "call_10s", "call_correction" })
            builder.UseSetting($"Credits:Costs:{action}", "0");
        builder.UseSetting("Google:ClientId", "client-de-test.apps.googleusercontent.com");
        builder.UseSetting("App:PublicUrl", "https://replique.test");
        builder.UseSetting("Privacy:BackgroundCleanup", "false"); // les tests lancent le nettoyage eux-mêmes
        builder.UseSetting("Logging:LogLevel:Default", "Warning");
        // Les tests provoquent volontairement des erreurs de base (doublons, contraintes) : pas de bruit dans la sortie.
        builder.UseSetting("Logging:LogLevel:Microsoft.EntityFrameworkCore", "None");

        foreach (var (key, value) in settings ?? new Dictionary<string, string>())
            builder.UseSetting(key, value);

        builder.ConfigureTestServices(services =>
        {
            services.RemoveAll<ICoachAiService>();
            services.AddScoped<ICoachAiService, FakeCoachAiService>();
            services.RemoveAll<ILiveVoiceClient>();
            services.AddSingleton<ILiveVoiceClient>(LiveVoice);
            services.RemoveAll<IEmailSender>();
            services.AddSingleton<IEmailSender>(Emails);
            services.RemoveAll<IGoogleTokenValidator>();
            services.AddSingleton<IGoogleTokenValidator>(new FakeGoogleTokenValidator());
        });
    }

    /// <summary>Les tests vérifient les messages d'origine, en français.</summary>
    protected override void ConfigureClient(HttpClient client)
    {
        base.ConfigureClient(client);
        client.DefaultRequestHeaders.AcceptLanguage.ParseAdd("fr");
    }

    /// <summary>Faux Gemini Live (consignes reçues consultables).</summary>
    public FakeLiveVoiceClient LiveVoice { get; } = new();

    /// <summary>Faux fournisseur d'emails (emails « envoyés » consultables).</summary>
    public FakeEmailSender Emails { get; } = new();

    /// <summary>Accès direct à la base, pour préparer ou vérifier des données.</summary>
    public async Task WithDbAsync(Func<AppDbContext, Task> action)
    {
        using var scope = Services.CreateScope();
        await action(scope.ServiceProvider.GetRequiredService<AppDbContext>());
    }
}

/// <summary>
/// Faux Google : le jeton « sub|email|verifie|nom » décrit l'identité ; « refuse » est un jeton invalide.
/// </summary>
public class FakeGoogleTokenValidator : IGoogleTokenValidator
{
    public Task<GoogleIdentity?> ValidateAsync(string idToken, CancellationToken ct)
    {
        var p = idToken.Split('|');
        return Task.FromResult(p.Length == 4 ? new GoogleIdentity(p[0], p[1], p[2] == "1", p[3]) : null);
    }
}

/// <summary>Faux fournisseur d'emails : garde les messages ; Fail = true simule une panne.</summary>
public class FakeEmailSender : IEmailSender
{
    public System.Collections.Concurrent.ConcurrentQueue<EmailMessage> Sent { get; } = new();
    public bool Fail { get; set; }
    public bool Enabled => true;

    public Task<bool> SendAsync(EmailMessage message, CancellationToken ct)
    {
        if (Fail) return Task.FromResult(false);
        Sent.Enqueue(message);
        return Task.FromResult(true);
    }

    /// <summary>
    /// Le jeton du dernier lien « nouveau mot de passe » envoyé à cette adresse. L'email part en arrière-plan (la
    /// réponse n'attend pas l'envoi) : on l'attend jusqu'à 5 s ; null s'il n'est jamais parti.
    /// </summary>
    public async Task<string?> WaitResetTokenAsync(string to, int expectedCount = 1)
    {
        for (var i = 0; i < 100; i++)
        {
            var mails = Sent.Where(m => m.To == to && m.Text.Contains("nouveau-mot-de-passe#token=")).ToList();
            if (mails.Count >= expectedCount)
            {
                var m = System.Text.RegularExpressions.Regex.Match(mails[^1].Text, @"nouveau-mot-de-passe#token=(\S+)");
                return Uri.UnescapeDataString(m.Groups[1].Value);
            }
            await Task.Delay(50);
        }
        return null;
    }

    /// <summary>Le jeton du dernier lien de vérification envoyé à cette adresse.</summary>
    public string LastToken(string to)
    {
        var text = Sent.Last(m => m.To == to).Text;
        var m = System.Text.RegularExpressions.Regex.Match(text, @"verifier-email\?token=(\S+)");
        return Uri.UnescapeDataString(m.Groups[1].Value);
    }
}
