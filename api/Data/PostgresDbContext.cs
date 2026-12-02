using Microsoft.EntityFrameworkCore;

namespace CoachLangues.Api.Data;

/// <summary>
/// Même modèle que <see cref="AppDbContext"/>, pour PostgreSQL. Type distinct afin d'avoir
/// des migrations propres à PostgreSQL (dossier Data/Migrations/Postgres).
/// </summary>
public class PostgresDbContext(DbContextOptions<PostgresDbContext> options) : AppDbContext(options);
