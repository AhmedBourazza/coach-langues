using Microsoft.EntityFrameworkCore;

namespace CoachLangues.Api.Data;

public static class DatabaseInitializer
{
    /// <summary>
    /// Applique les migrations EF au démarrage. EF Core pose un verrou dans la base pendant l'opération :
    /// plusieurs instances de l'API peuvent démarrer en même temps sans appliquer deux fois la même migration.
    /// </summary>
    public static void Migrate(AppDbContext db, ILogger logger)
    {
        var pending = db.Database.GetPendingMigrations().ToList();
        if (pending.Count > 0)
            logger.LogInformation("Application de {Count} migration(s) : {Migrations}", pending.Count, string.Join(", ", pending));
        db.Database.Migrate();
    }
}
