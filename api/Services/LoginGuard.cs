using System.Security.Cryptography;
using System.Text;
using CoachLangues.Api.Data;
using Microsoft.EntityFrameworkCore;

namespace CoachLangues.Api.Services;

/// <summary>
/// Verrouillage temporaire après des échecs de connexion répétés sur un même email,
/// quelle que soit l'adresse IP de l'attaquant (complète la limite par IP).
/// </summary>
public class LoginGuard(AppDbContext db, IConfiguration config)
{
    private int MaxFailures => config.GetValue("Security:MaxLoginFailures", 5);
    private TimeSpan Window => TimeSpan.FromMinutes(config.GetValue("Security:LoginWindowMinutes", 15));
    private TimeSpan Lockout => TimeSpan.FromMinutes(config.GetValue("Security:LockoutMinutes", 15));

    /// <summary>Renvoie la date de fin de blocage si cet email est verrouillé, sinon null.</summary>
    public async Task<DateTime?> LockedUntilAsync(string email, CancellationToken ct = default)
    {
        var row = await db.LoginThrottles.AsNoTracking().SingleOrDefaultAsync(t => t.EmailHash == Hash(email), ct);
        return row?.LockedUntil is { } until && until > DateTime.UtcNow ? until : null;
    }

    public async Task RecordFailureAsync(string email, CancellationToken ct = default)
    {
        var hash = Hash(email);
        var now = DateTime.UtcNow;
        // Mise à jour atomique côté base : correcte même avec des tentatives simultanées sur plusieurs instances.
        await db.Database.ExecuteSqlInterpolatedAsync($"""
            INSERT INTO "LoginThrottles" ("EmailHash", "Failures", "WindowStart", "LockedUntil")
            VALUES ({hash}, 1, {now}, NULL)
            ON CONFLICT ("EmailHash") DO UPDATE SET
              "Failures"    = CASE WHEN "LoginThrottles"."WindowStart" < {now - Window} THEN 1 ELSE "LoginThrottles"."Failures" + 1 END,
              "WindowStart" = CASE WHEN "LoginThrottles"."WindowStart" < {now - Window} THEN {now} ELSE "LoginThrottles"."WindowStart" END,
              "LockedUntil" = CASE WHEN "LoginThrottles"."WindowStart" >= {now - Window}
                                    AND "LoginThrottles"."Failures" + 1 >= {MaxFailures}
                                   THEN {now + Lockout} ELSE "LoginThrottles"."LockedUntil" END
            """, ct);
    }

    public Task ResetAsync(string email, CancellationToken ct = default) =>
        db.LoginThrottles.Where(t => t.EmailHash == Hash(email)).ExecuteDeleteAsync(ct);

    private static string Hash(string email) =>
        Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(email.Trim().ToLowerInvariant())));
}
