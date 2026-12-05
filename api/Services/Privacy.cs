using CoachLangues.Api.Data;
using Microsoft.EntityFrameworkCore;

namespace CoachLangues.Api.Services;

/// <summary>Version des conditions d'utilisation et de la politique de confidentialité en vigueur.</summary>
public static class LegalTerms
{
    public const string Version = "2026-12-02";
}

/// <summary>Met à jour la date de dernière activité, au plus une fois par heure (une seule requête SQL).</summary>
public static class ActivityTracker
{
    public static Task TouchAsync(AppDbContext db, Guid userId, CancellationToken ct = default)
    {
        var now = DateTime.UtcNow;
        var threshold = now.AddHours(-1);
        return db.Users.Where(u => u.Id == userId && u.LastActiveAt < threshold)
            .ExecuteUpdateAsync(u => u.SetProperty(x => x.LastActiveAt, now), ct);
    }
}

/// <summary>
/// Minimisation des données : supprime les comptes inactifs depuis trop longtemps (2 ans par défaut,
/// recommandation CNIL) avec tout leur contenu, et les traces de connexion échouée périmées.
/// </summary>
public class PrivacyMaintenance(AppDbContext db, IConfiguration config, ILogger<PrivacyMaintenance> logger)
{
    public int InactiveDays => config.GetValue("Privacy:InactiveAccountDays", 730);

    public async Task RunOnceAsync(CancellationToken ct = default)
    {
        var cutoff = DateTime.UtcNow.AddDays(-InactiveDays);
        // Les scènes, messages et mots du carnet suivent (suppression en cascade).
        var accounts = await db.Users.Where(u => u.LastActiveAt < cutoff).ExecuteDeleteAsync(ct);

        // Comptes de démo : effacés après quelques heures, quelle que soit leur activité.
        var demoCutoff = DateTime.UtcNow.AddHours(-config.GetValue("Demo:LifetimeHours", 24));
        accounts += await db.Users.Where(u => u.IsDemo && u.CreatedAt < demoCutoff).ExecuteDeleteAsync(ct);

        var stale = DateTime.UtcNow.AddDays(-1);
        var throttles = await db.LoginThrottles
            .Where(t => t.WindowStart < stale && (t.LockedUntil == null || t.LockedUntil < stale))
            .ExecuteDeleteAsync(ct);

        // Parties de jeu commencées mais jamais terminées.
        var oldRounds = DateTime.UtcNow.AddDays(-2);
        await db.GameRounds.Where(r => r.FinishedAt == null && r.CreatedAt < oldRounds).ExecuteDeleteAsync(ct);

        // Compteurs de comptes démo par connexion : seul le jour en cours compte.
        await db.DemoSignups.Where(d => d.Day < DateTime.UtcNow.Date).ExecuteDeleteAsync(ct);

        // Tickets d'appel déjà utilisés (valables 60 s : un jour de marge suffit) et places d'appel abandonnées.
        await db.CallTicketUses.Where(t => t.UsedAt < stale).ExecuteDeleteAsync(ct);
        var now = DateTime.UtcNow;
        await db.ActiveCalls.Where(c => c.ExpiresAt < now).ExecuteDeleteAsync(ct);

        // Journal des crédits : seul le jour en cours compte, on garde une semaine pour vérification.
        await db.CreditSpends.Where(c => c.CreatedAt < DateTime.UtcNow.AddDays(-7)).ExecuteDeleteAsync(ct);

        if (accounts > 0 || throttles > 0)
            logger.LogInformation("Nettoyage : {Accounts} compte(s) inactif(s) et {Throttles} trace(s) de connexion supprimés",
                accounts, throttles);
    }
}

/// <summary>Lance le nettoyage au démarrage puis toutes les heures.</summary>
public class PrivacyMaintenanceService(IServiceScopeFactory scopes, ILogger<PrivacyMaintenanceService> logger) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        using var timer = new PeriodicTimer(TimeSpan.FromHours(1));
        do
        {
            try
            {
                using var scope = scopes.CreateScope();
                await scope.ServiceProvider.GetRequiredService<PrivacyMaintenance>().RunOnceAsync(stoppingToken);
            }
            catch (Exception ex) when (ex is not OperationCanceledException)
            {
                logger.LogError(ex, "Échec du nettoyage des données");
            }
        } while (await timer.WaitForNextTickAsync(stoppingToken));
    }
}
