using System.ComponentModel.DataAnnotations;
using CoachLangues.Api.Data;
using CoachLangues.Api.Services;

namespace CoachLangues.Api.Contracts;

public record RegisterRequest(
    [Required, EmailAddress, MaxLength(254)] string Email,
    [Required, MinLength(8), MaxLength(128)] string Password,
    [Required, MaxLength(50)] string DisplayName,
    bool AcceptTerms = false);

/// <summary>Suppression du compte : mot de passe, ou email retapé pour un compte Google sans mot de passe.</summary>
public record DeleteAccountRequest([MaxLength(128)] string? Password, [MaxLength(254)] string? Email = null);

/// <summary>« Essayer la démo » : jeton anti-robot, seulement si la vérification est activée (Captcha:Provider).</summary>
public record DemoRequest([MaxLength(2048)] string? CaptchaToken = null);

/// <summary>Jeton renvoyé par le bouton Google ; continuer vaut acceptation des conditions (mention sous le bouton).</summary>
public record GoogleLoginRequest([Required, MaxLength(4096)] string Credential);

/// <summary>Identité de l'éditeur et de l'hébergeur (mentions légales), lue dans la configuration du serveur.</summary>
public record LegalInfoDto(
    string? PublisherName, string? PublisherStatus, string? PublisherAddress, string? Siret,
    string? ContactEmail, string? PublicationDirector,
    string? HostName, string? HostAddress, string? HostPhone, string? HostCountry,
    string TermsVersion, int InactiveAccountDays, bool AiProviderMayTrain = false, bool DemoEnabled = false,
    string? GoogleClientId = null);

public record VerifyEmailRequest([Required, MaxLength(200)] string Token);

public record LoginRequest([Required, MaxLength(254)] string Email, [Required, MaxLength(128)] string Password);

/// <summary>Mot de passe oublié : la réponse est la même que le compte existe ou non.</summary>
public record ForgotPasswordRequest([Required, EmailAddress, MaxLength(254)] string Email);

/// <summary>Nouveau mot de passe choisi avec le lien reçu par email.</summary>
public record ResetPasswordRequest([Required, MaxLength(300)] string Token, [Required, MinLength(8), MaxLength(128)] string Password);

/// <summary>Changement de mot de passe depuis le compte : l'actuel est exigé.</summary>
public record ChangePasswordRequest([Required, MaxLength(128)] string CurrentPassword, [Required, MinLength(8), MaxLength(128)] string NewPassword);

public record AuthResponse(string Token, ProfileDto Profile);

public record ProfileDto(
    Guid Id, string Email, string DisplayName,
    string? NativeLanguage, string? TargetLanguage, CefrLevel Level, string? Goal,
    bool IsPremium, bool OnboardingDone, bool IsDemo = false, bool HasPassword = true, bool HasGoogle = false, bool EmailVerified = true)
{
    public static ProfileDto From(User u) => new(
        u.Id, u.Email, u.DisplayName, u.NativeLanguage, u.TargetLanguage, u.Level, u.Goal,
        u.IsPremium, u.NativeLanguage is not null && u.TargetLanguage is not null, u.IsDemo,
        u.PasswordHash != "", u.GoogleSubject is not null, u.EmailVerified || u.IsDemo);
}

public record UpdateProfileRequest(
    [Required, MaxLength(50)] string DisplayName,
    [Required, AllowedValues("fr", "en", "ar", "es", "de")] string NativeLanguage,
    [Required, AllowedValues("en", "fr")] string TargetLanguage,
    CefrLevel Level,
    [MaxLength(100)] string? Goal);

public record ScenarioDto(int Id, string Slug, string Title, string Description, CefrLevel MinLevel)
{
    public static ScenarioDto From(Scenario s) => new(s.Id, s.Slug, s.Title, s.Description, s.MinLevel);
}

public record StartSessionRequest(int ScenarioId);

public record MessageDto(Guid Id, ChatRole Role, string Content, List<Correction> Corrections, DateTime CreatedAt, string? Natural = null, bool Unchecked = false);

public record SessionDto(
    Guid Id, ScenarioDto Scenario, string TargetLanguage, DateTime StartedAt, DateTime? EndedAt,
    List<MessageDto> Messages, List<NewWord> Words);

public record SessionStatsDto(int LearnerMessages, int MessagesWithoutError, int Corrections, int NewWords, int DurationMinutes);

/// <summary>Bilan d'une conversation : statistiques calculées + analyse pédagogique (null si rien à analyser).</summary>
public record SessionSummaryDto(
    Guid SessionId, string ScenarioTitle, SessionStatsDto Stats, SessionFeedback? Feedback, List<NewWord> Words, string ScenarioSlug = "",
    List<NaturalPhrase>? Phrases = null);

/// <summary>Une phrase de l'apprenant et sa version naturelle.</summary>
public record NaturalPhrase(string Said, string Natural);

/// <summary><paramref name="Spoken"/> : réplique dictée au micro (le correcteur sait qu'il lit une transcription).</summary>
public record SendMessageRequest([Required, MaxLength(1000)] string Text, bool Spoken = false);

/// <summary>Résultat d'un tour : le message de l'apprenant (avec corrections), la réponse de l'IA et les mots nouveaux.</summary>
public record TurnResponse(MessageDto UserMessage, MessageDto AssistantMessage, List<NewWord> NewWords);

