using CoachLangues.Api.Contracts;
using CoachLangues.Api.Data;
using CoachLangues.Api.Services;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Caching.Memory;

namespace CoachLangues.Api.Controllers;

[ApiController]
[Route("api/auth")]
[EnableRateLimiting("auth")]
public class AuthController(AppDbContext db, TokenService tokens, IPasswordHasher<User> hasher, LoginGuard guard,
    EmailVerification verification, ILogger<AuthController> logger) : ControllerBase
{
    // Hash factice : vérifié quand l'email n'existe pas, pour que la réponse prenne le même temps
    // et ne révèle pas si un compte existe.
    private static readonly User DummyUser = new() { Email = "absent@example.invalid" };
    private static readonly Lazy<string> DummyHash = new(() =>
        new PasswordHasher<User>().HashPassword(DummyUser, Guid.NewGuid().ToString()));

    [HttpPost("register")]
    public async Task<ActionResult<AuthResponse>> Register(RegisterRequest req)
    {
        if (!req.AcceptTerms)
            return BadRequest(new { message = "Pour créer un compte, accepte les conditions d'utilisation." });

        var email = req.Email.Trim().ToLowerInvariant();
        if (PasswordPolicy.Check(req.Password, email, req.DisplayName) is { } weak)
            return BadRequest(new { message = weak, code = "weak_password" });
        if (await db.Users.AnyAsync(u => u.Email == email))
            return Conflict(new { message = "Un compte existe déjà avec cet email." });

        var user = new User
        {
            Email = email, DisplayName = req.DisplayName.Trim(),
            TermsAcceptedAt = DateTime.UtcNow, TermsVersion = LegalTerms.Version,
        };
        user.PasswordHash = hasher.HashPassword(user, req.Password);
        db.Users.Add(user);
        try
        {
            await db.SaveChangesAsync();
        }
        catch (DbUpdateException)
        {
            // Deux inscriptions simultanées avec le même email : l'index unique tranche.
            return Conflict(new { message = "Un compte existe déjà avec cet email." });
        }

        // Lien de vérification par email : un échec d'envoi ne bloque pas l'inscription (renvoi possible depuis le profil).
        try
        {
            await verification.SendAsync(user, ApiText.LanguageOf(HttpContext), HttpContext.RequestAborted);
        }
        catch (Exception ex)
        {
            logger.LogWarning(ex, "Email de vérification non envoyé à l'inscription");
        }

        return new AuthResponse(tokens.CreateToken(user), ProfileDto.From(user));
    }

    /// <summary>Confirme l'adresse email avec le lien reçu (sans connexion : le lien peut être ouvert sur un autre appareil).</summary>
    [HttpPost("verify-email")]
    public async Task<IActionResult> VerifyEmail(VerifyEmailRequest req, CancellationToken ct)
    {
        var userId = verification.Validate(req.Token, id => db.Users.Where(u => u.Id == id).Select(u => u.Email).SingleOrDefault());
        var user = userId is { } id ? await db.Users.FindAsync([id], ct) : null;
        if (user is null)
            return BadRequest(new { message = "Lien invalide ou expiré. Demande un nouveau lien depuis ton profil.", code = "invalid_link" });
        if (!user.EmailVerified)
        {
            user.EmailVerified = true;
            await db.SaveChangesAsync(ct);
        }
        return NoContent();
    }

    /// <summary>
    /// « Essayer la démo » : crée un compte temporaire prêt à jouer (anglais, niveau A2), sans email ni mot de passe.
    /// Quotas réduits ; le compte et ses données sont effacés au bout de 24 h. Au plus Demo:MaxPerIpPerDay comptes
    /// par connexion et par jour ; vérification anti-robot si elle est configurée (Captcha:Provider).
    /// </summary>
    [HttpPost("demo")]
    public async Task<ActionResult<AuthResponse>> Demo([FromServices] IConfiguration config, [FromServices] DemoGuard demos,
        [FromServices] IHumanCheck human, [FromBody(EmptyBodyBehavior = Microsoft.AspNetCore.Mvc.ModelBinding.EmptyBodyBehavior.Allow)] DemoRequest? req,
        CancellationToken ct)
    {
        if (!config.GetValue("Demo:Enabled", false))
            return NotFound(new { message = "La démo n'est pas disponible." });

        var ip = HttpContext.Connection.RemoteIpAddress?.ToString() ?? "inconnue";
        if (human.Enabled && !await human.VerifyAsync(req?.CaptchaToken, ip, ct))
            return BadRequest(new { message = "Vérification anti-robot échouée. Recharge la page et réessaie.", code = "captcha" });
        if (!await demos.TryCountAsync(ip, ct))
            return StatusCode(StatusCodes.Status429TooManyRequests, new
            {
                message = "Trop de démos créées depuis cette connexion aujourd'hui. Crée un compte gratuit ou reviens demain.",
                code = "demo_limit",
            });

        var native = ApiText.LanguageOf(HttpContext) switch { "fr" => "fr", "ar" => "ar", _ => "fr" };
        var user = new User
        {
            Email = $"demo-{Guid.NewGuid():N}@demo.invalid",
            DisplayName = "Demo",
            NativeLanguage = native,
            TargetLanguage = native == "en" ? "fr" : "en",
            Level = CefrLevel.A2,
            IsDemo = true,
            TermsAcceptedAt = DateTime.UtcNow,
            TermsVersion = LegalTerms.Version,
        };
        user.PasswordHash = hasher.HashPassword(user, Convert.ToBase64String(System.Security.Cryptography.RandomNumberGenerator.GetBytes(32)));
        db.Users.Add(user);
        await db.SaveChangesAsync();
        return new AuthResponse(tokens.CreateToken(user), ProfileDto.From(user));
    }

    /// <summary>
    /// « Continuer avec Google » : le jeton est vérifié côté serveur, puis on retrouve le compte (identifiant Google,
    /// sinon même email vérifié : rattachement) ou on le crée. Renvoie le jeton de connexion habituel.
    /// Rattachement d'un compte dont l'email n'a jamais été prouvé : son mot de passe est effacé, car il a pu être
    /// choisi par quelqu'un qui s'est inscrit avec l'email d'un autre. Le vrai propriétaire, prouvé par Google, garde la main.
    /// </summary>
    [HttpPost("google")]
    public async Task<ActionResult<AuthResponse>> Google(GoogleLoginRequest req, [FromServices] IGoogleTokenValidator google,
        [FromServices] IConfiguration config, CancellationToken ct)
    {
        if (string.IsNullOrWhiteSpace(config["Google:ClientId"]))
            return NotFound(new { message = "La connexion avec Google n'est pas disponible." });

        var id = await google.ValidateAsync(req.Credential, ct);
        if (id is null || !id.EmailVerified || string.IsNullOrWhiteSpace(id.Email))
            return Unauthorized(new { message = "Connexion Google refusée. Réessaie." });

        var email = id.Email.Trim().ToLowerInvariant();
        var user = await db.Users.SingleOrDefaultAsync(u => u.GoogleSubject == id.Subject, ct)
                   ?? await db.Users.SingleOrDefaultAsync(u => u.Email == email && !u.IsDemo, ct);
        if (user is null)
        {
            var name = (id.Name ?? email.Split('@')[0]).Trim();
            user = new User
            {
                Email = email, DisplayName = name.Length > 50 ? name[..50] : name, GoogleSubject = id.Subject, EmailVerified = true,
                TermsAcceptedAt = DateTime.UtcNow, TermsVersion = LegalTerms.Version,
            };
            db.Users.Add(user);
        }
        else
        {
            user.GoogleSubject ??= id.Subject;
            if (!user.EmailVerified)
            {
                if (user.PasswordHash.Length > 0)
                {
                    user.PasswordHash = "";
                    // Les sessions ouvertes avec ce mot de passe (celles de l'inscrit) sont révoquées.
                    user.SecurityStamp = Guid.NewGuid().ToString("N");
                    // Sans email ni identifiant en clair : l'événement suffit pour l'audit.
                    logger.LogWarning("Rattachement Google d'un compte à email non vérifié : mot de passe effacé");
                }
                user.EmailVerified = true;
            }
        }

        try { await db.SaveChangesAsync(ct); }
        catch (DbUpdateException)
        {
            // Deux connexions simultanées pour le même compte : on relit celui qui vient d'être créé.
            db.ChangeTracker.Clear();
            user = await db.Users.SingleAsync(u => u.GoogleSubject == id.Subject || u.Email == email, ct);
        }

        await ActivityTracker.TouchAsync(db, user.Id, ct);
        return new AuthResponse(tokens.CreateToken(user), ProfileDto.From(user));
    }

    [HttpPost("login")]
    public async Task<ActionResult<AuthResponse>> Login(LoginRequest req)
    {
        var email = req.Email.Trim().ToLowerInvariant();

        // Même réponse pour un compte existant ou non : le blocage ne révèle pas qui est inscrit.
        if (await guard.LockedUntilAsync(email) is { } until)
            return StatusCode(StatusCodes.Status429TooManyRequests, new
            {
                message = $"Trop de tentatives. Réessaie dans {Math.Max(1, (int)Math.Ceiling((until - DateTime.UtcNow).TotalMinutes))} minute(s).",
            });

        var user = await db.Users.SingleOrDefaultAsync(u => u.Email == email);
        bool valid;
        if (user is null)
        {
            hasher.VerifyHashedPassword(DummyUser, DummyHash.Value, req.Password); // même coût, résultat ignoré
            valid = false;
        }
        else if (user.PasswordHash == "")
        {
            // Compte créé avec Google : pas de mot de passe.
            hasher.VerifyHashedPassword(DummyUser, DummyHash.Value, req.Password);
            valid = false;
        }
        else
        {
            var result = hasher.VerifyHashedPassword(user, user.PasswordHash, req.Password);
            valid = result != PasswordVerificationResult.Failed;
            // Hash d'un ancien format ou trop peu d'itérations : recalculé avec les réglages actuels.
            if (result == PasswordVerificationResult.SuccessRehashNeeded)
            {
                user.PasswordHash = hasher.HashPassword(user, req.Password);
                await db.SaveChangesAsync();
            }
        }

        if (!valid)
        {
            await guard.RecordFailureAsync(email);
            return Unauthorized(new { message = "Email ou mot de passe incorrect." });
        }

        await guard.ResetAsync(email);
        await ActivityTracker.TouchAsync(db, user!.Id);
        return new AuthResponse(tokens.CreateToken(user!), ProfileDto.From(user!));
    }

    public const string ForgotMessage = "Si un compte existe avec cette adresse, un lien pour choisir un nouveau mot de passe vient d'être envoyé. Il est valable 1 heure.";
    public const string InvalidResetLinkMessage = "Lien invalide, expiré ou déjà utilisé. Demande un nouveau lien.";

    /// <summary>
    /// Mot de passe oublié : envoie un lien de réinitialisation si le compte existe (hors démo). La réponse est
    /// toujours la même, envoyée sans attendre l'email : ni son contenu ni son délai ne révèlent qui est inscrit.
    /// Au plus 3 liens par heure et par adresse (en plus de la limite par IP), pour ne pas inonder une boîte mail.
    /// </summary>
    [HttpPost("forgot-password")]
    public async Task<IActionResult> ForgotPassword(ForgotPasswordRequest req, [FromServices] PasswordReset resets,
        [FromServices] IMemoryCache cache, CancellationToken ct)
    {
        var email = req.Email.Trim().ToLowerInvariant();
        var key = "pw-reset:" + email;
        var sent = cache.TryGetValue(key, out int count) ? count : 0;
        if (sent < 3)
        {
            cache.Set(key, sent + 1, new MemoryCacheEntryOptions
            {
                AbsoluteExpirationRelativeToNow = TimeSpan.FromHours(1), Size = 1,
            });
            var user = await db.Users.AsNoTracking().SingleOrDefaultAsync(u => u.Email == email && !u.IsDemo, ct);
            if (user is not null)
            {
                var language = ApiText.LanguageOf(HttpContext);
                _ = Task.Run(async () =>
                {
                    try
                    {
                        if (!await resets.SendAsync(user, language, CancellationToken.None))
                            logger.LogWarning("Lien de réinitialisation non envoyé");
                    }
                    catch (Exception ex) { logger.LogWarning(ex, "Lien de réinitialisation non envoyé"); }
                }, CancellationToken.None);
            }
        }
        return Accepted(new { message = ForgotMessage });
    }

    /// <summary>
    /// Nouveau mot de passe avec le lien reçu : le lien ne sert qu'une fois, toutes les sessions ouvertes sont
    /// révoquées (tampon de sécurité), l'adresse est considérée comme vérifiée (le lien y a été reçu) et le blocage
    /// des tentatives de connexion est levé. Renvoie une session ouverte sur cet appareil.
    /// </summary>
    [HttpPost("reset-password")]
    public async Task<ActionResult<AuthResponse>> ResetPassword(ResetPasswordRequest req, [FromServices] PasswordReset resets, CancellationToken ct)
    {
        var user = PasswordReset.UserOf(req.Token) is { } id ? await db.Users.FindAsync([id], ct) : null;
        if (user is null || user.IsDemo || !resets.IsValid(req.Token, user))
            return BadRequest(new { message = InvalidResetLinkMessage, code = "invalid_link" });
        if (PasswordPolicy.Check(req.Password, user.Email, user.DisplayName) is { } weak)
            return BadRequest(new { message = weak, code = "weak_password" });

        user.PasswordHash = hasher.HashPassword(user, req.Password);
        user.SecurityStamp = Guid.NewGuid().ToString("N");
        user.EmailVerified = true;
        await db.SaveChangesAsync(ct);
        await guard.ResetAsync(user.Email, ct);
        await ActivityTracker.TouchAsync(db, user.Id, ct);
        logger.LogInformation("Mot de passe réinitialisé par lien ; sessions précédentes révoquées");
        return new AuthResponse(tokens.CreateToken(user), ProfileDto.From(user));
    }
}
