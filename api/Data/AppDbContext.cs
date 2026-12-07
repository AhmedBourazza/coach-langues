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
    public DbSet<GameRound> GameRounds => Set<GameRound>();
    public DbSet<CreditSpend> CreditSpends => Set<CreditSpend>();
    public DbSet<CallStat> CallStats => Set<CallStat>();
    public DbSet<SpeakingLog> SpeakingLogs => Set<SpeakingLog>();
    public DbSet<AiUsage> AiUsages => Set<AiUsage>();
    public DbSet<GameContent> GameContents => Set<GameContent>();
    public DbSet<TtsClip> TtsClips => Set<TtsClip>();
    public DbSet<CallTicketUse> CallTicketUses => Set<CallTicketUse>();
    public DbSet<ActiveCall> ActiveCalls => Set<ActiveCall>();
    public DbSet<DemoSignup> DemoSignups => Set<DemoSignup>();

    protected override void OnModelCreating(ModelBuilder b)
    {
        b.Entity<AiUsage>(u =>
        {
            u.Property(x => x.Action).HasMaxLength(32);
            u.Property(x => x.Model).HasMaxLength(64);
            u.HasIndex(x => new { x.Action, x.CreatedAt });
            u.Property(x => x.Provider).HasMaxLength(32);
            u.Property(x => x.Tier).HasMaxLength(8);
            u.HasIndex(x => new { x.Provider, x.CreatedAt });
        });
        b.Entity<GameContent>(g =>
        {
            g.Property(x => x.Game).HasMaxLength(20);
            g.Property(x => x.TargetLanguage).HasMaxLength(8);
            g.Property(x => x.NativeLanguage).HasMaxLength(8);
            g.Property(x => x.Level).HasConversion<string>().HasMaxLength(2);
            g.HasIndex(x => new { x.Game, x.TargetLanguage, x.NativeLanguage, x.Level });
        });
        b.Entity<TtsClip>(t =>
        {
            t.HasKey(x => x.Key);
            t.Property(x => x.Key).HasMaxLength(64);
            t.HasIndex(x => x.LastUsedAt);
        });
        b.Entity<DemoSignup>(d =>
        {
            d.HasKey(x => new { x.IpHash, x.Day });
            d.Property(x => x.IpHash).HasMaxLength(64);
            d.HasIndex(x => x.Day);
        });
        b.Entity<CallTicketUse>(c =>
        {
            c.HasKey(x => x.Nonce);
            c.HasIndex(x => x.UsedAt);
        });
        b.Entity<ActiveCall>(c =>
        {
            c.HasKey(x => x.UserId);
            c.HasOne<User>().WithMany().HasForeignKey(x => x.UserId).OnDelete(DeleteBehavior.Cascade);
        });
        b.Entity<CallStat>(c =>
        {
            c.Property(x => x.Language).HasMaxLength(8);
            c.HasIndex(x => new { x.UserId, x.CreatedAt });
            c.HasOne<User>().WithMany().HasForeignKey(x => x.UserId).OnDelete(DeleteBehavior.Cascade);
        });
        b.Entity<SpeakingLog>(c =>
        {
            c.Property(x => x.Language).HasMaxLength(8);
            c.HasIndex(x => new { x.UserId, x.CreatedAt });
            c.HasOne<User>().WithMany().HasForeignKey(x => x.UserId).OnDelete(DeleteBehavior.Cascade);
            c.ToTable(t => t.HasCheckConstraint("CK_SpeakingLogs_Seconds", "\"Seconds\" BETWEEN 1 AND 60"));
        });
        // Utilisateurs
        b.Entity<User>(u =>
        {
            u.HasIndex(x => x.Email).IsUnique();
            u.Property(x => x.SecurityStamp).HasMaxLength(32).HasDefaultValue("");
            u.HasIndex(x => x.GoogleSubject).IsUnique().HasFilter("\"GoogleSubject\" IS NOT NULL");
            u.Property(x => x.GoogleSubject).HasMaxLength(64);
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
            s.HasData(SeedData.Scenarios);
        });

        // Jeux : parties supprimées avec leur utilisateur.
        b.Entity<GameRound>(g =>
        {
            g.HasIndex(x => new { x.UserId, x.Game, x.CreatedAt });
            g.Property(x => x.Game).HasMaxLength(20);
            g.Property(x => x.TargetLanguage).HasMaxLength(8);
            g.HasOne<User>().WithMany().HasForeignKey(x => x.UserId).OnDelete(DeleteBehavior.Cascade);
            g.ToTable(t => t.HasCheckConstraint("CK_GameRounds_Score", "\"Score\" IS NULL OR \"Score\" BETWEEN 0 AND 1000"));
        });

        // Crédits : journal supprimé avec son utilisateur.
        b.Entity<CreditSpend>(c =>
        {
            c.HasIndex(x => new { x.UserId, x.CreatedAt });
            c.HasIndex(x => x.CreatedAt);
            c.Property(x => x.Action).HasMaxLength(20);
            c.HasOne<User>().WithMany().HasForeignKey(x => x.UserId).OnDelete(DeleteBehavior.Cascade);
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
