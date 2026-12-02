using System.ComponentModel.DataAnnotations;
using CoachLangues.Api.Data;
using CoachLangues.Api.Services;

namespace CoachLangues.Api.Contracts;

public record RegisterRequest(
    [Required, EmailAddress, MaxLength(254)] string Email,
    [Required, MinLength(8), MaxLength(128)] string Password,
    [Required, MaxLength(50)] string DisplayName,
    bool AcceptTerms = false);

public record DeleteAccountRequest([Required, MaxLength(128)] string Password);

/// <summary>Identité de l'éditeur et de l'hébergeur (mentions légales), lue dans la configuration du serveur.</summary>
public record LegalInfoDto(
    string? PublisherName, string? PublisherStatus, string? PublisherAddress, string? Siret,
    string? ContactEmail, string? PublicationDirector,
    string? HostName, string? HostAddress, string? HostPhone, string? HostCountry,
    string TermsVersion, int InactiveAccountDays, bool AiProviderMayTrain = false, bool DemoEnabled = false);

public record LoginRequest([Required, MaxLength(254)] string Email, [Required, MaxLength(128)] string Password);

public record AuthResponse(string Token, ProfileDto Profile);

public record ProfileDto(
    Guid Id, string Email, string DisplayName,
    string? NativeLanguage, string? TargetLanguage, CefrLevel Level, string? Goal,
    bool IsPremium, bool OnboardingDone, bool IsDemo = false)
{
    public static ProfileDto From(User u) => new(
        u.Id, u.Email, u.DisplayName, u.NativeLanguage, u.TargetLanguage, u.Level, u.Goal,
        u.IsPremium, u.NativeLanguage is not null && u.TargetLanguage is not null, u.IsDemo);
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

/// <param name="UnitId">Unité du parcours dont c'est la scène (null pour une scène libre).</param>
public record StartSessionRequest(int ScenarioId, int? UnitId = null);

public record MessageDto(Guid Id, ChatRole Role, string Content, List<Correction> Corrections, DateTime CreatedAt, string? Natural = null);

public record SessionDto(
    Guid Id, ScenarioDto Scenario, string TargetLanguage, DateTime StartedAt, DateTime? EndedAt,
    List<MessageDto> Messages, List<NewWord> Words, UsageDto Usage, int? UnitId = null);

public record SessionStatsDto(int LearnerMessages, int MessagesWithoutError, int Corrections, int NewWords, int DurationMinutes);

/// <summary>Bilan d'une conversation : statistiques calculées + analyse pédagogique (null si rien à analyser).</summary>
public record SessionSummaryDto(
    Guid SessionId, string ScenarioTitle, SessionStatsDto Stats, SessionFeedback? Feedback, List<NewWord> Words, string ScenarioSlug = "",
    List<NaturalPhrase>? Phrases = null);

/// <summary>Une phrase de l'apprenant et sa version naturelle.</summary>
public record NaturalPhrase(string Said, string Natural);

public record SendMessageRequest([Required, MaxLength(1000)] string Text);

/// <summary>Résultat d'un tour : le message de l'apprenant (avec corrections), la réponse de l'IA et les mots nouveaux.</summary>
public record TurnResponse(MessageDto UserMessage, MessageDto AssistantMessage, List<NewWord> NewWords);

public record UsageDto(int SessionsToday, int? DailyLimit);
