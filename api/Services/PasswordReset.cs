using System.Security.Cryptography;
using System.Text;
using CoachLangues.Api.Data;

namespace CoachLangues.Api.Services;

/// <summary>
/// Mot de passe oublié : un lien signé (HMAC), valable 1 heure, envoyé à l'adresse du compte. Sans table : le lien
/// porte une empreinte du tampon de sécurité et du mot de passe en cours, donc il ne sert qu'une fois (la
/// réinitialisation change les deux) et tombe dès que le mot de passe change autrement.
/// Le jeton est placé après « # » dans le lien : le navigateur ne l'envoie jamais au serveur (absent des journaux
/// d'accès et de l'en-tête Referer).
/// </summary>
public class PasswordReset(IConfiguration config, IEmailSender email, IHostEnvironment env, ILogger<PasswordReset> logger)
{
    public static readonly TimeSpan Lifetime = TimeSpan.FromHours(1);

    private byte[] Key => SHA256.HashData(Encoding.UTF8.GetBytes("password-reset:" + config["Jwt:Key"]));

    private string? PublicUrl =>
        (string.IsNullOrWhiteSpace(config["App:PublicUrl"]) ? env.IsDevelopment() ? "http://localhost:4200" : null : config["App:PublicUrl"])
        ?.TrimEnd('/');

    public string CreateToken(User user, DateTimeOffset? now = null)
    {
        var expires = (now ?? DateTimeOffset.UtcNow).Add(Lifetime).ToUnixTimeSeconds();
        var payload = $"{user.Id:N}.{expires}.{StateTag(user)}";
        return $"{payload}.{Sign(payload)}";
    }

    /// <summary>Identifiant du compte visé si la signature est bonne et le lien non expiré (état du compte vérifié ensuite).</summary>
    public static Guid? UserOf(string? token) =>
        token?.Split('.') is { Length: 4 } parts && Guid.TryParseExact(parts[0], "N", out var id) ? id : null;

    /// <summary>Vrai si le lien est intact, non expiré, et que le compte n'a pas changé depuis (lien à usage unique).</summary>
    public bool IsValid(string? token, User user)
    {
        var parts = token?.Split('.');
        if (parts is not { Length: 4 }) return false;
        var payload = string.Join('.', parts[..3]);
        if (!CryptographicOperations.FixedTimeEquals(Encoding.ASCII.GetBytes(Sign(payload)), Encoding.ASCII.GetBytes(parts[3])))
            return false;
        if (!long.TryParse(parts[1], out var exp) || DateTimeOffset.UtcNow.ToUnixTimeSeconds() > exp) return false;
        return parts[0] == user.Id.ToString("N")
               && CryptographicOperations.FixedTimeEquals(Encoding.ASCII.GetBytes(StateTag(user)), Encoding.ASCII.GetBytes(parts[2]));
    }

    /// <summary>Envoie le lien, dans la langue du site. Faux si rien n'est parti.</summary>
    public async Task<bool> SendAsync(User user, string language, CancellationToken ct)
    {
        if (PublicUrl is not { } site)
        {
            logger.LogWarning("App:PublicUrl n'est pas configurée : lien de réinitialisation non envoyé");
            return false;
        }
        var link = $"{site}/nouveau-mot-de-passe#token={Uri.EscapeDataString(CreateToken(user))}";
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
        "fr" => ("Choisis un nouveau mot de passe", "Bonjour {0},",
            "Tu as demandé à changer le mot de passe de ton compte Réplique. Le lien est valable 1 heure et ne sert qu'une fois.",
            "Choisir un nouveau mot de passe",
            "Tu n'as rien demandé ? Ignore cet email : ton mot de passe actuel reste valable."),
        "ar" => ("اختر كلمة مرور جديدة", "مرحبًا {0}،",
            "طلبت تغيير كلمة مرور حسابك في Réplique. الرابط صالح لمدة ساعة واحدة ويُستخدم مرة واحدة فقط.",
            "اختيار كلمة مرور جديدة",
            "لم تطلب شيئًا؟ تجاهل هذه الرسالة: تبقى كلمة مرورك الحالية صالحة."),
        _ => ("Choose a new password", "Hi {0},",
            "You asked to change the password of your Réplique account. The link is valid for 1 hour and works only once.",
            "Choose a new password",
            "Didn't ask for anything? Ignore this email: your current password stays valid."),
    };

    private string Sign(string payload) =>
        Convert.ToHexString(HMACSHA256.HashData(Key, Encoding.UTF8.GetBytes(payload))).ToLowerInvariant();

    /// <summary>Empreinte de l'état du compte : change dès que le mot de passe ou le tampon de sécurité change.</summary>
    private string StateTag(User user) => Sign("state:" + user.SecurityStamp + ":" + user.PasswordHash)[..16];
}

/// <summary>
/// Règles d'un nouveau mot de passe, en plus de la longueur (8 à 128, vérifiée par les attributs des requêtes) :
/// refuse les mots de passe les plus courants (listes de fuites publiques) et ceux tirés de l'email ou du prénom
/// (OWASP ASVS 2.1.7). Pas d'exigence de composition (majuscule, chiffre…), déconseillée par le NIST SP 800-63B.
/// </summary>
public static class PasswordPolicy
{
    public const string TooCommonMessage = "Ce mot de passe est trop courant ou trop facile à deviner. Choisis-en un autre.";

    private static readonly HashSet<string> Common = new(StringComparer.OrdinalIgnoreCase)
    {
        "12345678", "123456789", "1234567890", "12345678910", "0123456789", "87654321", "11111111", "00000000",
        "123123123", "12341234", "11223344", "12121212", "1q2w3e4r", "1q2w3e4r5t", "1qaz2wsx", "qwertyui", "qwertyuiop",
        "azertyui", "azertyuiop", "password", "password1", "password123", "passw0rd", "p@ssw0rd", "p@ssword", "motdepasse",
        "motdepasse1", "motdepasse123", "iloveyou", "jetaime1", "sunshine", "princess", "football", "baseball", "superman",
        "starwars", "whatever", "trustno1", "letmein1", "welcome1", "bienvenue", "bonjour1", "soleil123", "abcdefgh",
        "abcd1234", "abc12345", "abcdef123", "aaaaaaaa", "azerty123", "qwerty123", "qwerty12", "asdfghjk", "zxcvbnm1",
        "dragon12", "monkey12", "michael1", "computer", "internet", "changeme", "replique", "replique1", "replique123",
        "coachlangues", "loveyou1", "chocolat", "marseille", "doudou12", "nicolas1", "camille1",
    };

    /// <summary>Message d'erreur (à traduire) si le mot de passe est refusé, sinon null.</summary>
    public static string? Check(string password, string? email = null, string? displayName = null)
    {
        var p = password.Trim();
        if (Common.Contains(p)) return TooCommonMessage;
        if (p.Distinct().Count() <= 2) return TooCommonMessage; // « aaaaaaaa », « abababab »
        var local = email?.Split('@')[0];
        foreach (var personal in new[] { email, local, displayName })
            if (personal is { Length: >= 4 } && string.Equals(p, personal.Trim(), StringComparison.OrdinalIgnoreCase))
                return TooCommonMessage;
        return null;
    }
}
