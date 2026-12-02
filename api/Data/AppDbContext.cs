using Microsoft.EntityFrameworkCore;

namespace CoachLangues.Api.Data;

/// <summary>Contexte EF Core (PostgreSQL, dans tous les environnements).</summary>
public class AppDbContext(DbContextOptions<AppDbContext> options) : DbContext(options)
{
    public const int TermMaxLength = 200;
    public const int TranslationMaxLength = 500;

    public DbSet<User> Users => Set<User>();
    public DbSet<Scenario> Scenarios => Set<Scenario>();
    public DbSet<ConversationSession> Sessions => Set<ConversationSession>();
    public DbSet<ChatMessage> Messages => Set<ChatMessage>();
    public DbSet<VocabularyItem> Vocabulary => Set<VocabularyItem>();
    public DbSet<LoginThrottle> LoginThrottles => Set<LoginThrottle>();
    public DbSet<UnitContent> UnitContents => Set<UnitContent>();
    public DbSet<UnitProgress> UnitProgress => Set<UnitProgress>();

    protected override void OnModelCreating(ModelBuilder b)
    {
        // Utilisateurs
        b.Entity<User>(u =>
        {
            u.HasIndex(x => x.Email).IsUnique();
            u.Property(x => x.Email).HasMaxLength(254);
            u.Property(x => x.DisplayName).HasMaxLength(50);
            u.Property(x => x.NativeLanguage).HasMaxLength(8);
            u.Property(x => x.TargetLanguage).HasMaxLength(8);
            u.Property(x => x.Goal).HasMaxLength(100);
            u.Property(x => x.Level).HasConversion<string>().HasMaxLength(2);
            u.Property(x => x.TermsVersion).HasMaxLength(20);
            u.Property(x => x.LastActiveAt).HasDefaultValueSql("now()");
            u.HasIndex(x => x.LastActiveAt);
            u.HasIndex(x => new { x.IsDemo, x.CreatedAt });
        });

        // Scènes : identifiants fixés par les données de départ (pas d'auto-incrément).
        b.Entity<Scenario>(s =>
        {
            s.Property(x => x.Id).ValueGeneratedNever();
            s.HasIndex(x => x.Slug).IsUnique();
            s.Property(x => x.Slug).HasMaxLength(50);
            s.Property(x => x.Title).HasMaxLength(100);
            s.Property(x => x.MinLevel).HasConversion<string>().HasMaxLength(2);
            s.HasData(SeedData.Scenarios.Concat(Curriculum.UnitScenarios));
        });

        // Parcours : contenu généré partagé entre tous les apprenants, avancement par apprenant et par langue.
        b.Entity<UnitContent>(c =>
        {
            c.HasIndex(x => new { x.UnitId, x.TargetLanguage, x.NativeLanguage }).IsUnique();
            c.Property(x => x.TargetLanguage).HasMaxLength(8);
            c.Property(x => x.NativeLanguage).HasMaxLength(8);
        });
        b.Entity<UnitProgress>(p =>
        {
            p.HasKey(x => new { x.UserId, x.TargetLanguage, x.UnitId });
            p.Property(x => x.TargetLanguage).HasMaxLength(8);
            p.HasOne<User>().WithMany().HasForeignKey(x => x.UserId).OnDelete(DeleteBehavior.Cascade);
        });

        // Conversations : supprimées avec leur utilisateur ; une scène utilisée ne peut pas être supprimée.
        b.Entity<ConversationSession>(s =>
        {
            s.HasIndex(x => new { x.UserId, x.StartedAt });
            s.Property(x => x.TargetLanguage).HasMaxLength(8);
            s.HasOne(x => x.User).WithMany().HasForeignKey(x => x.UserId).OnDelete(DeleteBehavior.Cascade);
            s.HasOne(x => x.Scenario).WithMany().HasForeignKey(x => x.ScenarioId).OnDelete(DeleteBehavior.Restrict);
            s.HasMany(x => x.Messages).WithOne().HasForeignKey(m => m.SessionId).OnDelete(DeleteBehavior.Cascade);
            s.ToTable(t => t.HasCheckConstraint("CK_Sessions_Score", "\"Score\" IS NULL OR \"Score\" BETWEEN 0 AND 100"));
        });

        b.Entity<ChatMessage>(m =>
        {
            m.Property(x => x.NaturalText).HasMaxLength(1000);
            m.Property(x => x.Role).HasConversion<string>().HasMaxLength(16);
            m.HasIndex(x => new { x.SessionId, x.CreatedAt });
        });

        // Carnet : supprimé avec son utilisateur ; garde le mot si la conversation d'origine disparaît.
        b.Entity<VocabularyItem>(v =>
        {
            v.HasIndex(x => new { x.UserId, x.Language, x.Term }).IsUnique();
            v.HasIndex(x => x.SessionId);
            v.Property(x => x.Language).HasMaxLength(8);
            v.Property(x => x.Term).HasMaxLength(TermMaxLength);
            v.Property(x => x.Translation).HasMaxLength(TranslationMaxLength);
            v.Property(x => x.Example).HasMaxLength(TranslationMaxLength);
            v.HasOne<User>().WithMany().HasForeignKey(x => x.UserId).OnDelete(DeleteBehavior.Cascade);
            v.HasOne<ConversationSession>().WithMany().HasForeignKey(x => x.SessionId).OnDelete(DeleteBehavior.SetNull);
            v.ToTable(t => t.HasCheckConstraint("CK_Vocabulary_Box", "\"Box\" BETWEEN 1 AND 5"));
        });

        b.Entity<LoginThrottle>(t =>
        {
            t.HasKey(x => x.EmailHash);
            t.Property(x => x.EmailHash).HasMaxLength(64);
        });
    }
}
