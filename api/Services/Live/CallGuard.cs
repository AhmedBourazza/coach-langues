using CoachLangues.Api.Data;
using Microsoft.EntityFrameworkCore;

namespace CoachLangues.Api.Services.Live;

/// <summary>
/// Garde-fous des appels, valables sur toutes les instances (tout passe par la base) :
/// - un ticket ne sert qu'une fois ;
/// - un seul appel en cours par utilisateur, tenu par un bail prolongé à chaque tranche payée.
/// </summary>
public class CallGuard(AppDbContext db, IConfiguration config)
{
    /// <summary>Durée d'un bail sans nouvelle : au-delà, l'appel est considéré comme terminé (instance arrêtée…).</summary>
    public TimeSpan Lease => TimeSpan.FromSeconds(Math.Max(5, config.GetValue("Calls:LeaseSeconds", 30)));

    /// <summary>Consomme le ticket. Faux s'il a déjà servi.</summary>
    public async Task<bool> ConsumeTicketAsync(Guid nonce, CancellationToken ct)
    {
        var now = DateTime.UtcNow;
        var inserted = await db.Database.ExecuteSqlInterpolatedAsync(
            $"""INSERT INTO "CallTicketUses" ("Nonce", "UsedAt") VALUES ({nonce}, {now}) ON CONFLICT ("Nonce") DO NOTHING""", ct);
        return inserted == 1;
    }

    /// <summary>Vrai si l'utilisateur a un appel en cours (bail non expiré).</summary>
    public Task<bool> IsBusyAsync(Guid userId, CancellationToken ct)
    {
        var now = DateTime.UtcNow;
        return db.ActiveCalls.AnyAsync(c => c.UserId == userId && c.ExpiresAt > now, ct);
    }

    /// <summary>Prend la place d'appel de l'utilisateur, si elle est libre ou si l'ancien bail a expiré.</summary>
    public async Task<bool> TryStartAsync(Guid userId, Guid callId, CancellationToken ct)
    {
        var now = DateTime.UtcNow;
        var expires = now.Add(Lease);
        var taken = await db.Database.ExecuteSqlInterpolatedAsync($"""
            INSERT INTO "ActiveCalls" ("UserId", "CallId", "ExpiresAt") VALUES ({userId}, {callId}, {expires})
            ON CONFLICT ("UserId") DO UPDATE SET "CallId" = EXCLUDED."CallId", "ExpiresAt" = EXCLUDED."ExpiresAt"
            WHERE "ActiveCalls"."ExpiresAt" < {now}
            """, ct);
        return taken == 1;
    }

    /// <summary>Prolonge le bail de cet appel (à chaque tranche payée).</summary>
    public Task RenewAsync(Guid userId, Guid callId, CancellationToken ct)
    {
        var expires = DateTime.UtcNow.Add(Lease);
        return db.ActiveCalls.Where(c => c.UserId == userId && c.CallId == callId)
            .ExecuteUpdateAsync(u => u.SetProperty(c => c.ExpiresAt, expires), ct);
    }

    /// <summary>Libère la place (fin d'appel), sans toucher à un appel plus récent.</summary>
    public Task EndAsync(Guid userId, Guid callId) =>
        db.ActiveCalls.Where(c => c.UserId == userId && c.CallId == callId).ExecuteDeleteAsync(CancellationToken.None);
}
