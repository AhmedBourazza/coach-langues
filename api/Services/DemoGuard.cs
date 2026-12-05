using System.Net.Http.Json;
using System.Security.Cryptography;
using System.Text;
using CoachLangues.Api.Data;
using Microsoft.EntityFrameworkCore;

namespace CoachLangues.Api.Services;

/// <summary>
/// Limite le nombre de comptes démo créés depuis une même connexion par jour (Demo:MaxPerIpPerDay, 3 par défaut),
/// pour qu'une seule personne ne puisse pas épuiser le budget du jour de la démo. Compteur en base (toutes instances),
/// adresse IP remplacée par une empreinte HMAC : on ne peut pas retrouver l'adresse sans la clé du serveur.
/// </summary>
public class DemoGuard(AppDbContext db, IConfiguration config)
{
    public int MaxPerIpPerDay => config.GetValue("Demo:MaxPerIpPerDay", 3);

    /// <summary>Compte une création de démo pour cette connexion. Faux si la limite du jour est déjà atteinte.</summary>
    public async Task<bool> TryCountAsync(string ip, CancellationToken ct)
    {
        if (MaxPerIpPerDay <= 0) return true; // 0 = sans limite
        var hash = Hash(ip);
        var day = DateTime.UtcNow.Date;
        // Incrément atomique : correct même avec des demandes simultanées sur plusieurs instances.
        var counted = await db.Database.ExecuteSqlInterpolatedAsync($"""
            INSERT INTO "DemoSignups" ("IpHash", "Day", "Count") VALUES ({hash}, {day}, 1)
            ON CONFLICT ("IpHash", "Day") DO UPDATE SET "Count" = "DemoSignups"."Count" + 1
            WHERE "DemoSignups"."Count" < {MaxPerIpPerDay}
            """, ct);
        return counted == 1;
    }

    private string Hash(string ip)
    {
        var key = SHA256.HashData(Encoding.UTF8.GetBytes("demo-ip:" + config["Jwt:Key"]));
        return Convert.ToHexString(HMACSHA256.HashData(key, Encoding.UTF8.GetBytes(ip)));
    }
}

/// <summary>
/// Vérification « humain ou robot » avant de créer un compte démo. Désactivée par défaut (Captcha:Provider vide) ;
/// « turnstile » active Cloudflare Turnstile (Captcha:SecretKey), sans bibliothèque supplémentaire.
/// </summary>
public interface IHumanCheck
{
    bool Enabled { get; }
    Task<bool> VerifyAsync(string? token, string? ip, CancellationToken ct);
}

/// <summary>Aucune vérification (par défaut).</summary>
public sealed class NoHumanCheck : IHumanCheck
{
    public bool Enabled => false;
    public Task<bool> VerifyAsync(string? token, string? ip, CancellationToken ct) => Task.FromResult(true);
}

/// <summary>Cloudflare Turnstile : le jeton fourni par le widget du navigateur est vérifié côté serveur.</summary>
public sealed class TurnstileHumanCheck(IHttpClientFactory http, IConfiguration config, ILogger<TurnstileHumanCheck> logger) : IHumanCheck
{
    public bool Enabled => true;

    public async Task<bool> VerifyAsync(string? token, string? ip, CancellationToken ct)
    {
        if (string.IsNullOrWhiteSpace(token) || token.Length > 2048) return false;
        var form = new Dictionary<string, string> { ["secret"] = config["Captcha:SecretKey"] ?? "", ["response"] = token };
        if (!string.IsNullOrEmpty(ip)) form["remoteip"] = ip;
        try
        {
            using var res = await http.CreateClient().PostAsync("https://challenges.cloudflare.com/turnstile/v0/siteverify",
                new FormUrlEncodedContent(form), ct);
            var body = await res.Content.ReadFromJsonAsync<TurnstileResult>(ct);
            return body?.Success == true;
        }
        catch (Exception ex) when (ex is HttpRequestException or TaskCanceledException or System.Text.Json.JsonException)
        {
            // Service de vérification injoignable : on refuse (la démo coûte des crédits, le compte gratuit reste possible).
            logger.LogWarning("Vérification anti-robot indisponible ({Error})", ex.Message);
            return false;
        }
    }

    private sealed record TurnstileResult(bool Success);
}
