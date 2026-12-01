using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

namespace CoachLangues.Api.Data;

public static class DatabaseInitializer
{
    private const string InitialMigration = "20261201225508_InitialCreate";

    /// <summary>
    /// Applique les migrations EF au démarrage.
    /// Une base SQLite créée avant l'introduction des migrations (via EnsureCreated) contient déjà
    /// le schéma de la migration initiale : on l'enregistre comme appliquée pour ne pas la rejouer.
    /// </summary>
    public static void Migrate(AppDbContext db, ILogger logger)
    {
        if (db.Database.IsSqlite() && LegacyDatabaseWithoutHistory(db))
        {
            logger.LogInformation("Base existante sans historique de migrations : marquage de {Migration} comme appliquée.", InitialMigration);
            var history = db.GetService<IHistoryRepository>();
            db.Database.ExecuteSqlRaw(history.GetCreateIfNotExistsScript());
            db.Database.ExecuteSqlRaw(history.GetInsertScript(new HistoryRow(InitialMigration, ProductInfo.GetVersion())));
        }

        db.Database.Migrate();
    }

    private static bool LegacyDatabaseWithoutHistory(AppDbContext db)
    {
        if (!File.Exists(db.Database.GetDbConnection().DataSource)) return false;

        var tables = db.Database
            .SqlQueryRaw<string>("SELECT name AS \"Value\" FROM sqlite_master WHERE type = 'table'")
            .ToList();
        return tables.Contains("Users") && !tables.Contains("__EFMigrationsHistory");
    }
}
