using Google.Apis.Auth;

namespace CoachLangues.Api.Services;

/// <summary>Identité lue dans un jeton Google déjà vérifié.</summary>
public record GoogleIdentity(string Subject, string Email, bool EmailVerified, string? Name);

/// <summary>Vérifie le jeton d'identité renvoyé par le bouton « Continuer avec Google ».</summary>
public interface IGoogleTokenValidator
{
    /// <summary>Renvoie l'identité si le jeton est valide pour notre ID client, sinon null.</summary>
    Task<GoogleIdentity?> ValidateAsync(string idToken, CancellationToken ct);
}

/// <summary>
/// Vérification avec la bibliothèque officielle : signature (clés publiques Google), émetteur,
/// destinataire (notre ID client) et expiration. Gratuit, sans quota.
/// </summary>
public class GoogleTokenValidator(IConfiguration config, ILogger<GoogleTokenValidator> logger) : IGoogleTokenValidator
{
    public async Task<GoogleIdentity?> ValidateAsync(string idToken, CancellationToken ct)
    {
        var clientId = config["Google:ClientId"];
        if (string.IsNullOrWhiteSpace(clientId)) return null;
        try
        {
            var p = await GoogleJsonWebSignature.ValidateAsync(idToken,
                new GoogleJsonWebSignature.ValidationSettings { Audience = [clientId.Trim()] });
            return new GoogleIdentity(p.Subject, p.Email, p.EmailVerified, p.Name);
        }
        catch (InvalidJwtException ex)
        {
            logger.LogInformation("Jeton Google refusé : {Reason}", ex.Message);
            return null;
        }
    }
}
