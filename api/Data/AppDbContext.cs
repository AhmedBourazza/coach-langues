using Microsoft.EntityFrameworkCore;

namespace CoachLangues.Api.Data;

/// <summary>
/// Contexte EF Core. Utilisé tel quel avec SQLite (développement) ;
/// <see cref="PostgresDbContext"/> en hérite pour PostgreSQL (production), avec ses propres migrations.
/// </summary>
public class AppDbContext : DbContext
{
    public AppDbContext(DbContextOptions<AppDbContext> options) : base(options) { }

    /// <summary>Pour les contextes dérivés (un jeu de migrations par fournisseur de base).</summary>
    protected AppDbContext(DbContextOptions options) : base(options) { }

    public DbSet<User> Users => Set<User>();
    public DbSet<Scenario> Scenarios => Set<Scenario>();
    public DbSet<ConversationSession> Sessions => Set<ConversationSession>();
    public DbSet<ChatMessage> Messages => Set<ChatMessage>();
    public DbSet<VocabularyItem> Vocabulary => Set<VocabularyItem>();

    protected override void OnModelCreating(ModelBuilder b)
    {
        b.Entity<User>().HasIndex(u => u.Email).IsUnique();
        b.Entity<User>().Property(u => u.Level).HasConversion<string>();

        b.Entity<Scenario>().HasIndex(s => s.Slug).IsUnique();
        b.Entity<Scenario>().Property(s => s.MinLevel).HasConversion<string>();

        b.Entity<ConversationSession>().HasIndex(s => new { s.UserId, s.StartedAt });
        b.Entity<ConversationSession>()
            .HasMany(s => s.Messages).WithOne()
            .HasForeignKey(m => m.SessionId)
            .OnDelete(DeleteBehavior.Cascade);
        b.Entity<ChatMessage>().Property(m => m.Role).HasConversion<string>();
        b.Entity<ChatMessage>().HasIndex(m => new { m.SessionId, m.CreatedAt });

        b.Entity<VocabularyItem>().HasIndex(v => new { v.UserId, v.Language, v.Term }).IsUnique();
        b.Entity<VocabularyItem>().HasIndex(v => v.SessionId);

        b.Entity<Scenario>().HasData(SeedData.Scenarios);
    }
}
