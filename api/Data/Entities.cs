namespace CoachLangues.Api.Data;

public enum CefrLevel { A1, A2, B1, B2, C1 }

public class User
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public required string Email { get; set; }
    /// <summary>Vide pour un compte créé avec Google (pas de mot de passe).</summary>
    public string PasswordHash { get; set; } = "";
    /// <summary>Identifiant Google (« sub ») si le compte se connecte avec Google.</summary>
    public string? GoogleSubject { get; set; }
    /// <summary>
    /// Email prouvé : vrai pour un compte Google (email vérifié par Google), faux pour une inscription par mot de passe
    /// (aucun lien de vérification n'est encore envoyé). Un compte non vérifié rattaché à Google perd son mot de passe :
    /// quelqu'un a pu s'inscrire avec l'email d'un autre avant lui.
    /// </summary>
    public bool EmailVerified { get; set; }
    /// <summary>
    /// Tampon de sécurité, recopié dans chaque jeton de connexion. Le changer déconnecte toutes les sessions ouvertes
    /// (ex. : rattachement Google qui efface un mot de passe choisi par un autre). Vide pour les comptes d'avant.
    /// </summary>
    public string SecurityStamp { get; set; } = "";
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

/// <summary>Une partie d'un jeu (L'Interprète, Détective des fautes, Course de mots) : état et score final.</summary>
public class GameRound
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid UserId { get; set; }
    public required string Game { get; set; }
    public required string TargetLanguage { get; set; }
    public string StateJson { get; set; } = "{}";
    public int? Score { get; set; }
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
    public DateTime? FinishedAt { get; set; }
    /// <summary>Contenu partagé utilisé pour cette partie (pour ne pas reproposer le même au même joueur).</summary>
    public Guid? ContentId { get; set; }
}

/// <summary>Mesures orales d'un appel (pour le défi du jour et la progression).</summary>
public class CallStat
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid UserId { get; set; }
    public required string Language { get; set; }
    public int Seconds { get; set; }
    public int SpeakingSeconds { get; set; }
    public int? WordsPerMinute { get; set; }
    public int? WordsPerTurn { get; set; }
    public int Fillers { get; set; }
    public int? TalkShare { get; set; }
    public int Mistakes { get; set; }
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
}

/// <summary>
/// Temps de parole hors appel (dictée d'une scène, « Redis-le », jeux), mesuré dans le navigateur, du premier au dernier
/// son de voix : avec la parole des appels, il compte pour le défi du jour.
/// </summary>
public class SpeakingLog
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid UserId { get; set; }
    public required string Language { get; set; }
    public int Seconds { get; set; }
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
}

/// <summary>Journal des crédits dépensés (une ligne par action) : le solde du jour en est la somme.</summary>
public class CreditSpend
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid UserId { get; set; }
    public required string Action { get; set; }
    public int Amount { get; set; }
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
}

/// <summary>
/// Comptes démo créés depuis une même connexion, par jour : limite valable sur toutes les instances.
/// L'adresse IP n'est jamais stockée, seulement son empreinte (HMAC avec une clé du serveur). Purgé après un jour.
/// </summary>
public class DemoSignup
{
    public required string IpHash { get; set; }
    public DateTime Day { get; set; }
    public int Count { get; set; }
}

/// <summary>Ticket d'appel déjà présenté : un ticket ne sert qu'une fois, sur toutes les instances. Purgé après un jour.</summary>
public class CallTicketUse
{
    public Guid Nonce { get; set; }
    public DateTime UsedAt { get; set; } = DateTime.UtcNow;
}

/// <summary>
/// Appel en cours : une ligne par utilisateur (un seul appel à la fois, toutes instances confondues).
/// Le bail est prolongé à chaque tranche payée ; si l'instance s'arrête, il expire tout seul.
/// </summary>
public class ActiveCall
{
    public Guid UserId { get; set; }
    public Guid CallId { get; set; }
    public DateTime ExpiresAt { get; set; }
}

/// <summary>Consommation réelle d'un appel au modèle : sert à mesurer les coûts et à régler les crédits.</summary>
public class AiUsage
{
    public long Id { get; set; }
    /// <summary>scene_turn, correction, summary, game, transcription, call, tts…</summary>
    public required string Action { get; set; }
    public required string Model { get; set; }
    public int InputTokens { get; set; }
    public int OutputTokens { get; set; }
    /// <summary>Raisonnement interne du modèle (facturé comme de la sortie).</summary>
    public int ThinkingTokens { get; set; }
    public int AudioInputTokens { get; set; }
    public int AudioOutputTokens { get; set; }
    /// <summary>Entrée relue depuis le cache du fournisseur (facturée au tarif réduit).</summary>
    public int CacheReadTokens { get; set; }
    /// <summary>Entrée écrite dans le cache (Claude : facturée ×1,25).</summary>
    public int CacheWriteTokens { get; set; }
    public double CostUsd { get; set; }
    /// <summary>Compte fournisseur sollicité (gemini, anthropic, whisper, groq, google-tts) : suivi des quotas et des coûts.</summary>
    public string? Provider { get; set; }
    /// <summary>Offre du compte au moment de l'appel : free ou paid (null si non déclarée).</summary>
    public string? Tier { get; set; }
    /// <summary>Durée d'audio traitée (transcription), en secondes.</summary>
    public double AudioSeconds { get; set; }
    /// <summary>Caractères lus à voix haute (voix facturée au caractère).</summary>
    public int Characters { get; set; }
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
}

/// <summary>Parties de jeu déjà générées, réutilisées entre apprenants de même langue et de même niveau.</summary>
public class GameContent
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public required string Game { get; set; }
    public required string TargetLanguage { get; set; }
    public required string NativeLanguage { get; set; }
    public CefrLevel Level { get; set; }
    public required string Json { get; set; }
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
}

/// <summary>Audio d'une phrase déjà lue à voix haute : gardé en base pour survivre aux redémarrages.</summary>
public class TtsClip
{
    /// <summary>Empreinte SHA-256 du modèle, de la voix, de la langue et du texte.</summary>
    public required string Key { get; set; }
    public required byte[] Wav { get; set; }
    public DateTime LastUsedAt { get; set; } = DateTime.UtcNow;
}

// ---------- Préparation aux examens (TOEIC pour commencer) : la colonne Exam permet d'en accueillir d'autres ----------

/// <summary>Objectif d'un apprenant pour un examen : score visé, date, temps disponible chaque jour.</summary>
public class ExamProfile
{
    public Guid UserId { get; set; }
    public required string Exam { get; set; }
    public int? TargetScore { get; set; }
    public DateOnly? ExamDate { get; set; }
    public int MinutesPerDay { get; set; } = 20;
    /// <summary>Niveau déclaré par l'apprenant (A1 à C1), quand il le connaît ; null : à mesurer.</summary>
    public string? Level { get; set; }
    /// <summary>Dernier score TOEIC officiel déclaré (10 à 990), s'il en a déjà passé un.</summary>
    public int? KnownScore { get; set; }
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
    public DateTime UpdatedAt { get; set; } = DateTime.UtcNow;
}

/// <summary>
/// Une séance : diagnostic, leçon, vérification, entraînement, révision, mini-examen ou examen blanc. La liste des
/// questions est fixée au départ ; le chrono du Reading est tenu par le serveur.
/// </summary>
public class ExamAttempt
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid UserId { get; set; }
    public required string Exam { get; set; }
    /// <summary>placement, lesson, check, practice, review, mini, mock.</summary>
    public required string Kind { get; set; }
    /// <summary>Leçon, examen blanc ou partie concernée.</summary>
    public string? Ref { get; set; }
    /// <summary>Questions dans l'ordre : [{ "itemId": "p5-001", "questions": [0] }] (questions null = toutes).</summary>
    public required string EntriesJson { get; set; }
    /// <summary>Correction après chaque réponse (formatif) ou seulement à la fin (évaluation).</summary>
    public bool Feedback { get; set; }
    public bool Timed { get; set; }
    /// <summary>listening, reading ou done : une fois le Reading commencé, l'écoute est close.</summary>
    public string Phase { get; set; } = "listening";
    public int? ReadingSeconds { get; set; }
    public DateTime? ReadingDeadline { get; set; }
    public DateTime StartedAt { get; set; } = DateTime.UtcNow;
    public DateTime? SubmittedAt { get; set; }
    public int? Correct { get; set; }
    public int? Total { get; set; }
    public int? ListeningScore { get; set; }
    public int? ReadingScore { get; set; }
    /// <summary>Bilan calculé à la remise (estimation, parties, capacités, temps).</summary>
    public string? ResultJson { get; set; }
}

/// <summary>Une réponse à une question : base de toutes les statistiques (maîtrise, temps, erreurs récurrentes).</summary>
public class ExamAnswer
{
    public long Id { get; set; }
    public Guid AttemptId { get; set; }
    public Guid UserId { get; set; }
    public required string Exam { get; set; }
    public required string ItemId { get; set; }
    public int Question { get; set; }
    public int Part { get; set; }
    public required string Skill { get; set; }
    public int Difficulty { get; set; }
    /// <summary>Option choisie ; null = sans réponse (temps écoulé).</summary>
    public int? Choice { get; set; }
    public bool Correct { get; set; }
    public bool Flagged { get; set; }
    /// <summary>Temps passé sur la question, mesuré par le navigateur (borné).</summary>
    public int Seconds { get; set; }
    public DateTime AnsweredAt { get; set; } = DateTime.UtcNow;
}

/// <summary>Maîtrise d'une partie (« part:5 ») ou d'une notion (« skill:word-form ») : niveau θ d'un modèle de type Elo.</summary>
public class ExamMastery
{
    public Guid UserId { get; set; }
    public required string Exam { get; set; }
    public required string Key { get; set; }
    public double Theta { get; set; }
    public int Answers { get; set; }
    public int Correct { get; set; }
    /// <summary>Notion faible : date à laquelle la reproposer en révision.</summary>
    public DateTime? NextDrillAt { get; set; }
    public DateTime UpdatedAt { get; set; } = DateTime.UtcNow;
}

/// <summary>Question ratée à revoir (boîtes de Leitner : 1, 3, 7, 14, 30 jours).</summary>
public class ExamReview
{
    public Guid UserId { get; set; }
    public required string Exam { get; set; }
    public required string ItemId { get; set; }
    public int Question { get; set; }
    public int Box { get; set; } = 1;
    public DateTime NextReviewAt { get; set; }
    public int Lapses { get; set; }
    public DateTime AddedAt { get; set; } = DateTime.UtcNow;
}

/// <summary>Question générée par le modèle, validée, partagée entre apprenants (jamais deux fois au même).</summary>
public class ExamGeneratedItem
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public required string Exam { get; set; }
    public int Part { get; set; }
    public int Difficulty { get; set; }
    public required string Fingerprint { get; set; }
    public required string Json { get; set; }
    /// <summary>ok (servie) ou rejected (gardée pour l'audit de la génération).</summary>
    public required string Status { get; set; }
    public string? Report { get; set; }
    public int Answers { get; set; }
    public int Correct { get; set; }
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
}

/// <summary>Audio d'une réplique d'examen (clé = voix + texte), synthétisé une fois pour tout le site.</summary>
public class ExamAudioClip
{
    public required string Key { get; set; }
    public required string ContentType { get; set; }
    public required byte[] Data { get; set; }
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
}
