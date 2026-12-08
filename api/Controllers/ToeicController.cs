using CoachLangues.Api.Data;
using CoachLangues.Api.Services;
using CoachLangues.Api.Services.Exams;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.Filters;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.EntityFrameworkCore;

namespace CoachLangues.Api.Controllers;

public record SegmentTextDto(string Text, string Voice, string Locale, bool Female);

/// <summary>
/// Préparation au TOEIC Listening &amp; Reading : tableau de bord, parcours, séances (diagnostic, leçons, entraînement,
/// révision, mini-examens, examens blancs), audio des questions d'écoute et génération de questions nouvelles.
/// Seule la génération appelle le modèle (et coûte des crédits) ; tout le reste fonctionne sans lui.
/// </summary>
[ApiController]
[Authorize]
[Route("api/exams/toeic")]
public class ToeicController(ExamSessions sessions, ExamInsights insights) : ControllerBase, IAsyncActionFilter
{
    [NonAction]
    public async Task OnActionExecutionAsync(ActionExecutingContext context, ActionExecutionDelegate next)
    {
        var done = await next();
        if (done.Exception is ExamException ex)
        {
            done.Result = new ObjectResult(ex.Code is null ? new { message = ex.Message } : new { message = ex.Message, code = ex.Code }) { StatusCode = ex.Status };
            done.ExceptionHandled = true;
        }
    }

    [HttpGet]
    public Task<OverviewView> Overview(CancellationToken ct) => insights.OverviewAsync(User.UserId(), ct);

    [HttpPut("profile")]
    public Task<ExamProfileView> SaveProfile(ExamProfileRequest req, CancellationToken ct) => insights.SaveProfileAsync(User.UserId(), req, ct);

    [HttpGet("course")]
    public Task<CourseView> Course(CancellationToken ct) => insights.CourseAsync(User.UserId(), ct);

    [HttpGet("lessons/{id}")]
    public Task<LessonView> Lesson(string id, CancellationToken ct) => insights.LessonAsync(User.UserId(), id, ct);

    /// <summary>Fiches de grammaire, par thème (sans leur contenu).</summary>
    [HttpGet("grammar")]
    public List<GrammarThemeView> Grammar() => insights.Grammar();

    [HttpGet("grammar/{id}")]
    public GrammarSheetView GrammarSheet(string id) => insights.GrammarSheet(id);

    [HttpGet("mocks")]
    public Task<List<MockView>> Mocks(CancellationToken ct) => insights.MocksAsync(User.UserId(), ct);

    /// <summary>Annonces faites avant chaque partie (lues au Listening, imprimées au Reading).</summary>
    [HttpGet("directions")]
    public IReadOnlyList<ExamDirection> Directions() => ExamDirections.All;

    /// <summary>Séances terminées (50 dernières), éventuellement d'un seul type.</summary>
    [HttpGet("attempts")]
    public Task<List<AttemptSummary>> History([FromQuery] string? kind, CancellationToken ct) => insights.HistoryAsync(User.UserId(), kind, ct);

    /// <summary>Commence une séance, ou reprend celle du même type laissée en cours (sauf fresh = true).</summary>
    [HttpPost("attempts")]
    public Task<AttemptView> Start(ExamStartRequest req, CancellationToken ct) => sessions.StartAsync(User.UserId(), req, ct);

    [HttpGet("attempts/{id:guid}")]
    public Task<AttemptView> Attempt(Guid id, CancellationToken ct) => sessions.GetAsync(User.UserId(), id, ct);

    [HttpPut("attempts/{id:guid}/answers")]
    public Task<AnswerView> Answer(Guid id, ExamAnswerRequest req, CancellationToken ct) => sessions.AnswerAsync(User.UserId(), id, req, ct);

    [HttpPost("attempts/{id:guid}/reading")]
    public Task<AttemptView> StartReading(Guid id, CancellationToken ct) => sessions.StartReadingAsync(User.UserId(), id, ct);

    [HttpPost("attempts/{id:guid}/submit")]
    public Task<ResultView> Submit(Guid id, CancellationToken ct) => sessions.SubmitAsync(User.UserId(), id, ct);

    [HttpGet("attempts/{id:guid}/result")]
    public Task<ResultView> Result(Guid id, CancellationToken ct) => sessions.ResultAsync(User.UserId(), id, ct);

    /// <summary>Un passage à écouter (MP3 ou WAV), synthétisé une fois pour tout le site. 204 : le navigateur lit le texte.</summary>
    [HttpGet("audio/{itemId}/{segment:int}")]
    [EnableRateLimiting("exam-audio")]
    public async Task<IActionResult> Audio(string itemId, int segment, [FromServices] ExamAudio audio, CancellationToken ct)
    {
        if (await SegmentAsync(itemId, segment, ct) is not { } s) return NotFound();
        if (await audio.GetAsync(s, ct) is not { } clip) return NoContent();
        Response.Headers.CacheControl = "private, max-age=604800";
        return File(clip.Data, clip.ContentType, enableRangeProcessing: true);
    }

    /// <summary>Texte d'un passage pour la voix du navigateur, quand aucune voix naturelle n'est disponible.</summary>
    [HttpGet("audio/{itemId}/{segment:int}/text")]
    [EnableRateLimiting("exam-audio")]
    public async Task<ActionResult<SegmentTextDto>> SegmentText(string itemId, int segment, CancellationToken ct)
    {
        if (await SegmentAsync(itemId, segment, ct) is not { } s) return NotFound();
        var voice = ExamAudio.Voices[s.Voice];
        return new SegmentTextDto(s.Text, s.Voice, voice.Locale, voice.Female);
    }

    private async Task<AudioSegment?> SegmentAsync(string itemId, int segment, CancellationToken ct)
    {
        if (itemId.Length > 48) return null;
        if (itemId == ExamDirections.ItemId) return ExamDirections.Audio(segment);
        var item = (await sessions.ItemsAsync([itemId], ct)).GetValueOrDefault(itemId);
        if (item is null || item.Part > 4) return null;
        var segments = ExamAudio.Segments(item);
        return segment >= 0 && segment < segments.Count && ExamAudio.Voices.ContainsKey(segments[segment].Voice) ? segments[segment] : null;
    }

    /// <summary>
    /// Questions nouvelles d'une partie : gratuites tant que le stock partagé en a que l'apprenant n'a pas vues ;
    /// sinon générées par le modèle (crédits), vérifiées, puis ajoutées au stock. Crédits rendus si rien n'est gardé.
    /// </summary>
    [HttpPost("generate")]
    [EnableRateLimiting("ai")]
    public async Task<ActionResult<GenerateResult>> Generate(GenerateRequest req, [FromServices] AppDbContext db, [FromServices] ItemGenerator generator,
        [FromServices] CreditService credits, CancellationToken ct)
    {
        if (!ItemGenerator.Parts.Contains(req.Part)) return BadRequest(new { message = "Partie non disponible pour la génération." });
        var user = await db.Users.FindAsync([User.UserId()], ct);
        if (user is null) return Unauthorized();
        var available = await generator.AvailableAsync(user.Id, req.Part, ct);
        if (available > 0) return new GenerateResult(0, available, false);

        var spend = await credits.TrySpendAsync(user, CreditActions.ExamGenerate, ct);
        if (spend.Error is not null) return spend.Error;
        int added;
        try
        {
            // Difficulté au niveau de l'apprenant dans cette partie (moyenne sans historique).
            var key = $"part:{req.Part}";
            var mastery = await db.ExamMasteries.AsNoTracking()
                .FirstOrDefaultAsync(m => m.UserId == user.Id && m.Exam == ExamSessions.Exam && m.Key == key, ct);
            var difficulty = mastery is { Answers: >= ExamLearning.MinAnswersToShow }
                ? ExamLearning.TargetDifficulty(mastery.Theta, ToeicExam.Part(req.Part).Options) : 2;
            added = await generator.GenerateAsync(req.Part, difficulty, ct);
        }
        catch (CoachAiException ex)
        {
            await credits.RefundAsync(spend.SpendId);
            return StatusCode(503, new { message = ex.Message });
        }
        if (added == 0)
        {
            await credits.RefundAsync(spend.SpendId);
            return StatusCode(503, new { message = "Aucune question nouvelle n'a passé les vérifications. Réessaie plus tard.", code = "generation_rejected" });
        }
        return new GenerateResult(added, await generator.AvailableAsync(user.Id, req.Part, ct), true);
    }
}
