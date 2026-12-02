namespace CoachLangues.Api.Data;

public enum CefrLevel { A1, A2, B1, B2, C1 }

public class User
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public required string Email { get; set; }
    public string PasswordHash { get; set; } = "";
    public string DisplayName { get; set; } = "";

    // Profil d'apprentissage (rempli à l'onboarding)
    public string? NativeLanguage { get; set; }   // ex. "fr", "ar"
    public string? TargetLanguage { get; set; }   // ex. "en", "fr"
    public CefrLevel Level { get; set; } = CefrLevel.A2;
    public string? Goal { get; set; }             // voyage, travail, examen...

    public bool IsPremium { get; set; }

    /// <summary>Compte de démonstration (bouton « Essayer la démo ») : quotas réduits, supprimé après 24 h.</summary>
    public bool IsDemo { get; set; }
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;

    /// <summary>Acceptation des conditions d'utilisation (date et version acceptée).</summary>
    public DateTime? TermsAcceptedAt { get; set; }
    public string? TermsVersion { get; set; }

    /// <summary>Dernière activité (au plus une mise à jour par heure) : les comptes inactifs depuis 2 ans sont supprimés.</summary>
    public DateTime LastActiveAt { get; set; } = DateTime.UtcNow;
}

public class Scenario
{
    public int Id { get; set; }
    public required string Slug { get; set; }
    public required string Title { get; set; }
    public required string Description { get; set; }
    /// <summary>Rôle joué par l'IA et contexte de la situation (en anglais, pour le prompt).</summary>
    public required string AiRole { get; set; }
    public CefrLevel MinLevel { get; set; } = CefrLevel.A1;
    /// <summary>False pour les scènes propres au parcours (absentes de la grille des scènes libres).</summary>
    public bool Listed { get; set; } = true;
}

public class ConversationSession
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid UserId { get; set; }
    public User User { get; set; } = null!;
    public int ScenarioId { get; set; }
    public Scenario Scenario { get; set; } = null!;
    public required string TargetLanguage { get; set; }
    public DateTime StartedAt { get; set; } = DateTime.UtcNow;
    public DateTime? EndedAt { get; set; }
    public List<ChatMessage> Messages { get; set; } = [];

    /// <summary>Bilan généré à la fin de la conversation (JSON), null tant qu'elle n'est pas terminée.</summary>
    public string? SummaryJson { get; set; }
    public int? Score { get; set; }

    /// <summary>Unité du parcours jouée dans cette scène (null pour une scène libre).</summary>
    public int? UnitId { get; set; }

    /// <summary>Durée cumulée des appels vocaux de cette scène, en secondes (quota de minutes par jour).</summary>
    public int CallSeconds { get; set; }
}

public enum ChatRole { User, Assistant }

public class ChatMessage
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid SessionId { get; set; }
    public ChatRole Role { get; set; }
    public required string Content { get; set; }
    /// <summary>Corrections du message utilisateur, sérialisées en JSON (rempli sur le message user).</summary>
    public string? CorrectionsJson { get; set; }
    /// <summary>Comment un natif dirait la phrase (rempli seulement si la phrase, même corrigée, sonne peu naturelle).</summary>
    public string? NaturalText { get; set; }
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
}

public class VocabularyItem
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid UserId { get; set; }
    /// <summary>Conversation où le mot a été rencontré pour la première fois.</summary>
    public Guid? SessionId { get; set; }
    public required string Language { get; set; }
    public required string Term { get; set; }
    public required string Translation { get; set; }
    public string? Example { get; set; }
    // Répétition espacée (Leitner) : un mot nouveau est à réviser tout de suite.
    public int Box { get; set; } = 1;
    public DateTime NextReviewAt { get; set; } = DateTime.UtcNow;
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
}

/// <summary>
/// Échecs de connexion par email (empreinte SHA-256, jamais l'email en clair), y compris pour les emails
/// sans compte : le verrouillage se comporte pareil dans les deux cas et ne révèle pas qui est inscrit.
/// En base pour être partagé entre toutes les instances de l'API.
/// </summary>
public class LoginThrottle
{
    public required string EmailHash { get; set; }
    public int Failures { get; set; }
    public DateTime WindowStart { get; set; }
    public DateTime? LockedUntil { get; set; }
}

/// <summary>Contenu généré d'une unité (mots, leçon, exercices, test), une fois par langue apprise et langue maternelle.</summary>
public class UnitContent
{
    public int Id { get; set; }
    public int UnitId { get; set; }
    public required string TargetLanguage { get; set; }
    public required string NativeLanguage { get; set; }
    public required string Json { get; set; }
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
}

/// <summary>Avancement d'un apprenant dans une unité du parcours.</summary>
public class UnitProgress
{
    public Guid UserId { get; set; }
    public int UnitId { get; set; }
    public required string TargetLanguage { get; set; }
    public bool LessonDone { get; set; }
    public int? PracticeBest { get; set; }
    public bool SceneDone { get; set; }
    public int? QuizBest { get; set; }
    public DateTime? CompletedAt { get; set; }
    public DateTime UpdatedAt { get; set; } = DateTime.UtcNow;
}
