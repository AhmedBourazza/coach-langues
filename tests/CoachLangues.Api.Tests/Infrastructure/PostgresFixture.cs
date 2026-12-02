using Testcontainers.PostgreSql;

namespace CoachLangues.Api.Tests.Infrastructure;

/// <summary>
/// Un serveur PostgreSQL jetable (Docker) pour toute la session de tests.
/// Chaque instance de l'API de test y crée sa propre base, pour que les tests ne se gênent pas.
/// </summary>
public sealed class PostgresFixture : IAsyncLifetime
{
    private readonly PostgreSqlContainer _container = new PostgreSqlBuilder()
        .WithImage("postgres:16-alpine")
        // Chaque API de test a son propre pool de connexions : au-delà des 100 connexions par défaut,
        // la base refuserait les nouvelles (« too many clients »).
        .WithCommand("-c", "max_connections=400")
        .Build();

    public Task InitializeAsync() => _container.StartAsync();

    public Task DisposeAsync() => _container.DisposeAsync().AsTask();

    /// <summary>Chaîne de connexion vers une base neuve (créée par les migrations au démarrage de l'API).</summary>
    public string NewDatabase() =>
        new Npgsql.NpgsqlConnectionStringBuilder(_container.GetConnectionString())
        {
            Database = "test_" + Guid.NewGuid().ToString("N")[..12],
        }.ConnectionString;
}

[CollectionDefinition(Name)]
public sealed class ApiCollection : ICollectionFixture<PostgresFixture>
{
    public const string Name = "api";
}
