using CoachLangues.Api.Contracts;
using CoachLangues.Api.Data;
using CoachLangues.Api.Services;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.EntityFrameworkCore;

namespace CoachLangues.Api.Controllers;

[ApiController]
[Route("api/auth")]
[EnableRateLimiting("auth")]
public class AuthController(AppDbContext db, TokenService tokens, IPasswordHasher<User> hasher, LoginGuard guard) : ControllerBase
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

        return new AuthResponse(tokens.CreateToken(user), ProfileDto.From(user));
    }

    /// <summary>
    /// « Essayer la démo » : crée un compte temporaire prêt à jouer (anglais, niveau A2), sans email ni mot de passe.
    /// Quotas réduits ; le compte et ses données sont effacés au bout de 24 h.
    /// </summary>
    [HttpPost("demo")]
    public async Task<ActionResult<AuthResponse>> Demo([FromServices] IConfiguration config)
    {
        if (!config.GetValue("Demo:Enabled", false))
            return NotFound(new { message = "La démo n'est pas disponible." });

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
        else
        {
            valid = hasher.VerifyHashedPassword(user, user.PasswordHash, req.Password) != PasswordVerificationResult.Failed;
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
}
