using System.Net.Http.Json;
using System.Security.Cryptography;
using System.Text;
using CoachLangues.Api.Data;

namespace CoachLangues.Api.Services;

/// <summary>Un email transactionnel (version HTML et version texte).</summary>
public record EmailMessage(string To, string? ToName, string Subject, string Html, string Text);

/// <summary>Envoi d'emails transactionnels. Brevo si Brevo:ApiKey est renseignée, sinon aucun envoi.</summary>
public interface IEmailSender
{
    bool Enabled { get; }
    /// <summary>Vrai si l'email est parti. Ne lève pas d'exception : un email raté ne doit pas casser l'action.</summary>
    Task<bool> SendAsync(EmailMessage message, CancellationToken ct);
}

/// <summary>
/// Aucun fournisseur configuré : rien ne part. En développement, le texte est écrit dans le journal
/// (pour pouvoir cliquer le lien de vérification en local) et compte comme envoyé ; jamais en production, où il
/// contient un lien personnel.
/// </summary>
public sealed class LogEmailSender(IHostEnvironment env, ILogger<LogEmailSender> logger) : IEmailSender
{
    public bool Enabled => false;

    public Task<bool> SendAsync(EmailMessage message, CancellationToken ct)
    {
        if (!env.IsDevelopment()) return Task.FromResult(false);
        logger.LogInformation("Email non envoyé (aucun fournisseur configuré) : {Subject}\n{Text}", message.Subject, message.Text);
        return Task.FromResult(true); // en développement, le journal tient lieu de boîte de réception
    }
}

/// <summary>
/// Brevo (API transactionnelle v3), sans bibliothèque supplémentaire. Réglages : Brevo:ApiKey (secret, jamais dans
/// le dépôt), Email:From (adresse d'expéditeur validée dans Brevo), Email:FromName (« Réplique » par défaut).
/// </summary>
public sealed class BrevoEmailSender(IHttpClientFactory http, IConfiguration config, ILogger<BrevoEmailSender> logger) : IEmailSender
{
    public const string HttpClientName = "brevo";

    public bool Enabled => !string.IsNullOrWhiteSpace(config["Brevo:ApiKey"]) && !string.IsNullOrWhiteSpace(config["Email:From"]);

    public async Task<bool> SendAsync(EmailMessage message, CancellationToken ct)
    {
        if (!Enabled)
        {
            logger.LogWarning("Brevo n'est pas configuré (Brevo:ApiKey et Email:From) : email non envoyé");
            return false;
        }
        var body = new
        {
            sender = new { name = config["Email:FromName"] ?? "Réplique", email = config["Email:From"] },
            to = new[] { new { email = message.To, name = message.ToName } },
            subject = message.Subject,
            htmlContent = message.Html,
            textContent = message.Text,
            tags = new[] { "transactional" },
        };
        try
        {
            using var req = new HttpRequestMessage(HttpMethod.Post, "v3/smtp/email") { Content = JsonContent.Create(body) };
            req.Headers.Add("api-key", config["Brevo:ApiKey"]!.Trim());
            using var res = await http.CreateClient(HttpClientName).SendAsync(req, ct);
            if (res.IsSuccessStatusCode) return true;
            // Le corps d'erreur de Brevo ne contient pas l'adresse du destinataire, seulement la raison.
            logger.LogWarning("Brevo a refusé l'email (statut {Status}) : {Reason}", (int)res.StatusCode, await res.Content.ReadAsStringAsync(ct));
            return false;
        }
        catch (Exception ex) when (ex is HttpRequestException or TaskCanceledException)
        {
            logger.LogWarning("Brevo injoignable ({Error}) : email non envoyé", ex.Message);
            return false;
        }
    }
}

/// <summary>
/// Vérification de l'adresse email d'une inscription par mot de passe : un lien signé (valable 24 h, lié à l'adresse
/// en cours du compte) est envoyé par email. Sans état : pas de table, valable sur toutes les instances.
/// </summary>
public class EmailVerification(IConfiguration config, IEmailSender email, IHostEnvironment env, ILogger<EmailVerification> logger)
{
    public static readonly TimeSpan Lifetime = TimeSpan.FromHours(24);

    private byte[] Key => SHA256.HashData(Encoding.UTF8.GetBytes("email-verification:" + config["Jwt:Key"]));

    /// <summary>Adresse publique du site pour construire le lien (App:PublicUrl ; localhost:4200 en développement).</summary>
    private string? PublicUrl =>
        (string.IsNullOrWhiteSpace(config["App:PublicUrl"]) ? env.IsDevelopment() ? "http://localhost:4200" : null : config["App:PublicUrl"])
        ?.TrimEnd('/');

    public string CreateToken(User user, DateTimeOffset? now = null)
    {
        var expires = (now ?? DateTimeOffset.UtcNow).Add(Lifetime).ToUnixTimeSeconds();
        var payload = $"{user.Id:N}.{expires}.{EmailTag(user.Email)}";
        return $"{payload}.{Sign(payload)}";
    }

    /// <summary>L'utilisateur du lien, s'il est intact, non expiré, et toujours lié à la même adresse ; sinon null.</summary>
    public Guid? Validate(string? token, Func<Guid, string?> currentEmail)
    {
        var parts = token?.Split('.');
        if (parts is not { Length: 4 }) return null;
        var payload = string.Join('.', parts[..3]);
        if (!CryptographicOperations.FixedTimeEquals(Encoding.ASCII.GetBytes(Sign(payload)), Encoding.ASCII.GetBytes(parts[3])))
            return null;
        if (!long.TryParse(parts[1], out var exp) || DateTimeOffset.UtcNow.ToUnixTimeSeconds() > exp) return null;
        if (!Guid.TryParseExact(parts[0], "N", out var userId)) return null;
        return currentEmail(userId) is { } address && EmailTag(address) == parts[2] ? userId : null;
    }

    /// <summary>Envoie le lien de vérification, dans la langue du site. Faux si rien n'est parti.</summary>
    public async Task<bool> SendAsync(User user, string language, CancellationToken ct)
    {
        if (PublicUrl is not { } site)
        {
            logger.LogWarning("App:PublicUrl n'est pas configurée : lien de vérification non envoyé");
            return false;
        }
        var link = $"{site}/verifier-email?token={Uri.EscapeDataString(CreateToken(user))}";
        var (subject, hello, intro, button, ignore) = Texts(language);
        var name = System.Net.WebUtility.HtmlEncode(user.DisplayName);
        var dir = language == "ar" ? "rtl" : "ltr";
        var html = $"""
            <div dir="{dir}" style="font-family:Arial,sans-serif;max-width:520px;margin:auto;color:#1c1916;line-height:1.5">
              <p style="font-size:22px;font-weight:bold;color:#e4572e">« Réplique</p>
              <p>{string.Format(hello, name)}</p>
              <p>{intro}</p>
              <p style="margin:28px 0"><a href="{link}" style="background:#e4572e;color:#fff;padding:12px 22px;border-radius:8px;text-decoration:none;font-weight:bold">{button}</a></p>
              <p style="font-size:13px;color:#6b6259">{ignore}</p>
            </div>
            """;
        var text = $"{string.Format(hello, user.DisplayName)}\n\n{intro}\n{link}\n\n{ignore}";
        return await email.SendAsync(new EmailMessage(user.Email, user.DisplayName, subject, html, text), ct);
    }

    private static (string Subject, string Hello, string Intro, string Button, string Ignore) Texts(string language) => language switch
    {
        "fr" => ("Confirme ton adresse email", "Bonjour {0},", "Confirme ton adresse email pour sécuriser ton compte Réplique. Le lien est valable 24 heures.",
            "Confirmer mon email", "Tu n'as pas créé de compte ? Ignore cet email : sans confirmation, rien ne se passe."),
        "ar" => ("أكّد بريدك الإلكتروني", "مرحبًا {0}،", "أكّد بريدك الإلكتروني لتأمين حسابك في Réplique. الرابط صالح لمدة 24 ساعة.",
            "تأكيد بريدي الإلكتروني", "لم تنشئ حسابًا؟ تجاهل هذه الرسالة: بدون تأكيد، لن يحدث شيء."),
        _ => ("Confirm your email address", "Hi {0},", "Confirm your email address to secure your Réplique account. The link is valid for 24 hours.",
            "Confirm my email", "Didn't create an account? Ignore this email: without confirmation, nothing happens."),
    };

    private string Sign(string payload) =>
        Convert.ToHexString(HMACSHA256.HashData(Key, Encoding.UTF8.GetBytes(payload))).ToLowerInvariant();

    /// <summary>Empreinte courte de l'adresse : un lien ne vaut plus si l'adresse du compte a changé.</summary>
    private string EmailTag(string address) => Sign("email:" + address.Trim().ToLowerInvariant())[..16];
}
