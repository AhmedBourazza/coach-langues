using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using CoachLangues.Api.Contracts;
using CoachLangues.Api.Data;
using CoachLangues.Api.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.EntityFrameworkCore;

namespace CoachLangues.Api.Controllers;

[ApiController]
[Authorize]
[Route("api/profile")]
public class ProfileController(AppDbContext db) : ControllerBase
{
    [HttpGet]
    public async Task<ActionResult<ProfileDto>> Get()
    {
        var user = await db.Users.FindAsync(User.UserId());
        if (user is null) return Unauthorized();
        await ActivityTracker.TouchAsync(db, user.Id);
        return ProfileDto.From(user);
    }

    /// <summary>Renvoie le lien de vérification de l'adresse email (3 par heure et par compte).</summary>
    [HttpPost("resend-verification")]
    [EnableRateLimiting("email")]
    public async Task<IActionResult> ResendVerification([FromServices] EmailVerification verification, CancellationToken ct)
    {
        var user = await db.Users.FindAsync([User.UserId()], ct);
        if (user is null) return Unauthorized();
        if (user.EmailVerified || user.IsDemo) return NoContent(); // rien à vérifier
        if (!await verification.SendAsync(user, ApiText.LanguageOf(HttpContext), ct))
            return StatusCode(503, new { message = "L'email n'a pas pu être envoyé. Réessaie plus tard.", code = "email_unavailable" });
        return NoContent();
    }

    [HttpPut]
    public async Task<ActionResult<ProfileDto>> Update(UpdateProfileRequest req)
    {
        if (req.NativeLanguage == req.TargetLanguage)
            return BadRequest(new { message = "La langue à apprendre doit être différente de ta langue maternelle." });

        var user = await db.Users.FindAsync(User.UserId());
        if (user is null) return Unauthorized();

        user.DisplayName = req.DisplayName.Trim();
        user.NativeLanguage = req.NativeLanguage;
        user.TargetLanguage = req.TargetLanguage;
        user.Level = req.Level;
        user.Goal = req.Goal?.Trim();
        await db.SaveChangesAsync();

        return ProfileDto.From(user);
    }

    public const string NoPasswordMessage = "Ce compte n'a pas de mot de passe : utilise « Mot de passe oublié » pour en recevoir un par email.";

    /// <summary>
    /// Change le mot de passe (l'actuel est exigé, avec le même blocage après 5 échecs que la connexion). Les autres
    /// sessions sont révoquées ; celle-ci reçoit un nouveau jeton.
    /// </summary>
    [HttpPost("password")]
    [EnableRateLimiting("auth")]
    public async Task<ActionResult<AuthResponse>> ChangePassword(ChangePasswordRequest req, [FromServices] IPasswordHasher<User> hasher,
        [FromServices] LoginGuard guard, [FromServices] TokenService tokens, CancellationToken ct)
    {
        var user = await db.Users.FindAsync([User.UserId()], ct);
        if (user is null) return Unauthorized();
        if (user.IsDemo || user.PasswordHash == "") return BadRequest(new { message = NoPasswordMessage, code = "no_password" });
        if (await guard.LockedUntilAsync(user.Email, ct) is { } until)
            return StatusCode(StatusCodes.Status429TooManyRequests, new
            {
                message = $"Trop de tentatives. Réessaie dans {Math.Max(1, (int)Math.Ceiling((until - DateTime.UtcNow).TotalMinutes))} minute(s).",
            });
        if (hasher.VerifyHashedPassword(user, user.PasswordHash, req.CurrentPassword) == PasswordVerificationResult.Failed)
        {
            await guard.RecordFailureAsync(user.Email, ct);
            return BadRequest(new { message = "Mot de passe incorrect.", code = "wrong_password" });
        }
        if (PasswordPolicy.Check(req.NewPassword, user.Email, user.DisplayName) is { } weak)
            return BadRequest(new { message = weak, code = "weak_password" });

        user.PasswordHash = hasher.HashPassword(user, req.NewPassword);
        user.SecurityStamp = Guid.NewGuid().ToString("N");
        await db.SaveChangesAsync(ct);
        await guard.ResetAsync(user.Email, ct);
        return new AuthResponse(tokens.CreateToken(user), ProfileDto.From(user));
    }

    /// <summary>Déconnecte tous les appareils, celui-ci compris (tampon de sécurité renouvelé : tous les jetons tombent).</summary>
    [HttpPost("logout-everywhere")]
    public async Task<IActionResult> LogoutEverywhere(CancellationToken ct)
    {
        var userId = User.UserId();
        var stamp = Guid.NewGuid().ToString("N");
        await db.Users.Where(u => u.Id == userId).ExecuteUpdateAsync(u => u.SetProperty(x => x.SecurityStamp, stamp), ct);
        return NoContent();
    }

    /// <summary>Droit d'accès et à la portabilité (RGPD art. 15 et 20) : toutes les données du compte, en JSON.</summary>
    [HttpGet("export")]
    [EnableRateLimiting("auth")]
    public async Task<IActionResult> Export(CancellationToken ct)
    {
        var userId = User.UserId();
        var user = await db.Users.AsNoTracking().SingleOrDefaultAsync(u => u.Id == userId, ct);
        if (user is null) return Unauthorized();

        var sessions = await db.Sessions.AsNoTracking()
            .Where(s => s.UserId == userId)
            .OrderBy(s => s.StartedAt)
            .Select(s => new
            {
                s.Id, Scene = s.Scenario.Title, s.TargetLanguage, s.StartedAt, s.EndedAt, s.Score, s.CallSeconds, s.SummaryJson,
                Messages = s.Messages.OrderBy(m => m.CreatedAt)
                    .Select(m => new { m.Role, m.Content, m.CorrectionsJson, m.CreatedAt }).ToList(),
            })
            .ToListAsync(ct);
        var vocabulary = await db.Vocabulary.AsNoTracking()
            .Where(v => v.UserId == userId)
            .OrderBy(v => v.CreatedAt)
            .Select(v => new { v.Language, v.Term, v.Translation, v.Example, v.Box, v.NextReviewAt, v.CreatedAt })
            .ToListAsync(ct);

        // Préparation aux examens : objectif, séances avec chaque réponse, maîtrise et questions à revoir.
        var examProfiles = await db.ExamProfiles.AsNoTracking().Where(p => p.UserId == userId)
            .Select(p => new { p.Exam, p.TargetScore, p.ExamDate, p.MinutesPerDay, p.Level, p.KnownScore, p.CreatedAt, p.UpdatedAt })
            .ToListAsync(ct);
        var examAnswers = (await db.ExamAnswers.AsNoTracking().Where(a => a.UserId == userId)
                .OrderBy(a => a.AnsweredAt)
                .Select(a => new { a.AttemptId, a.ItemId, a.Question, a.Part, a.Skill, a.Choice, a.Correct, a.Flagged, a.Seconds, a.AnsweredAt })
                .ToListAsync(ct))
            .ToLookup(a => a.AttemptId);
        var examAttempts = await db.ExamAttempts.AsNoTracking().Where(a => a.UserId == userId)
            .OrderBy(a => a.StartedAt)
            .Select(a => new { a.Id, a.Exam, a.Kind, a.Ref, a.Timed, a.StartedAt, a.SubmittedAt, a.Correct, a.Total, a.ListeningScore, a.ReadingScore, a.ResultJson })
            .ToListAsync(ct);
        var examMastery = await db.ExamMasteries.AsNoTracking().Where(m => m.UserId == userId)
            .OrderBy(m => m.Key)
            .Select(m => new { m.Exam, m.Key, m.Theta, m.Answers, m.Correct, m.NextDrillAt, m.UpdatedAt })
            .ToListAsync(ct);
        var examReviews = await db.ExamReviews.AsNoTracking().Where(r => r.UserId == userId)
            .OrderBy(r => r.NextReviewAt)
            .Select(r => new { r.Exam, r.ItemId, r.Question, r.Box, r.NextReviewAt, r.Lapses, r.AddedAt })
            .ToListAsync(ct);

        var export = new
        {
            ExportedAt = DateTime.UtcNow,
            Account = new
            {
                user.Email, user.DisplayName, user.NativeLanguage, user.TargetLanguage, Level = user.Level.ToString(), user.Goal,
                user.IsPremium, user.CreatedAt, user.LastActiveAt, user.TermsAcceptedAt, user.TermsVersion,
            },
            Scenes = sessions.Select(s => new
            {
                s.Id, s.Scene, s.TargetLanguage, s.StartedAt, s.EndedAt, s.Score, s.CallSeconds,
                Summary = ParseJson(s.SummaryJson),
                Messages = s.Messages.Select(m => new
                {
                    Role = m.Role == ChatRole.User ? "moi" : "partenaire",
                    m.Content, Corrections = ParseJson(m.CorrectionsJson), m.CreatedAt,
                }),
            }),
            Vocabulary = vocabulary,
            Exams = new
            {
                Profiles = examProfiles,
                Attempts = examAttempts.Select(a => new
                {
                    a.Id, a.Exam, a.Kind, a.Ref, a.Timed, a.StartedAt, a.SubmittedAt, a.Correct, a.Total, a.ListeningScore, a.ReadingScore,
                    Result = ParseJson(a.ResultJson),
                    Answers = examAnswers[a.Id].Select(x => new { x.ItemId, x.Question, x.Part, x.Skill, x.Choice, x.Correct, x.Flagged, x.Seconds, x.AnsweredAt }),
                }),
                Mastery = examMastery,
                Reviews = examReviews,
            },
        };

        var json = JsonSerializer.SerializeToUtf8Bytes(export, new JsonSerializerOptions(JsonSerializerDefaults.Web) { WriteIndented = true });
        return File(json, "application/json", "mes-donnees-replique.json");
    }

    /// <summary>Droit à l'effacement (RGPD art. 17) : supprime définitivement le compte et tout son contenu.</summary>
    [HttpPost("delete")]
    [EnableRateLimiting("auth")]
    public async Task<IActionResult> Delete(DeleteAccountRequest req, [FromServices] IPasswordHasher<User> hasher,
        [FromServices] LoginGuard guard, CancellationToken ct)
    {
        var user = await db.Users.FindAsync([User.UserId()], ct);
        if (user is null) return Unauthorized();
        if (user.PasswordHash == "")
        {
            // Compte Google sans mot de passe : on confirme en retapant l'email du compte.
            if (!string.Equals(req.Email?.Trim(), user.Email, StringComparison.OrdinalIgnoreCase))
                return BadRequest(new { message = "Retape l'email du compte pour confirmer." });
        }
        else if (string.IsNullOrEmpty(req.Password)
                 || hasher.VerifyHashedPassword(user, user.PasswordHash, req.Password) == PasswordVerificationResult.Failed)
            return BadRequest(new { message = "Mot de passe incorrect." });

        // Scènes, messages et carnet sont supprimés en cascade par la base.
        db.Users.Remove(user);
        await db.SaveChangesAsync(ct);
        await guard.ResetAsync(user.Email, ct);
        return NoContent();
    }

    private static JsonNode? ParseJson(string? json)
    {
        if (string.IsNullOrEmpty(json)) return null;
        try { return JsonNode.Parse(json); } catch (JsonException) { return json; }
    }
}
