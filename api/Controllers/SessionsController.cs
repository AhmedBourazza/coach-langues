using System.Text.Json;
using CoachLangues.Api.Contracts;
using CoachLangues.Api.Data;
using CoachLangues.Api.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace CoachLangues.Api.Controllers;

[ApiController]
[Authorize]
[Route("api/sessions")]
public class SessionsController(AppDbContext db, ICoachAiService ai, IConfiguration config) : ControllerBase
{
    private int FreeDailySessions => config.GetValue("Plans:FreeDailySessions", 3);
    private int MaxMessagesPerSession => config.GetValue("Plans:MaxMessagesPerSession", 40);

    [HttpPost]
    public async Task<ActionResult<SessionDto>> Start(StartSessionRequest req, CancellationToken ct)
    {
        var user = await db.Users.FindAsync([User.UserId()], ct);
        if (user is null) return Unauthorized();
        if (user.TargetLanguage is null) return BadRequest(new { message = "Complète ton profil d'abord." });

        var usage = await GetUsage(user, ct);
        if (usage.DailyLimit is { } limit && usage.SessionsToday >= limit)
            return StatusCode(402, new { message = $"Tu as utilisé tes {limit} sessions gratuites du jour. Passe en Premium pour continuer.", code = "quota_exceeded" });

        var scenario = await db.Scenarios.FindAsync([req.ScenarioId], ct);
        if (scenario is null) return NotFound(new { message = "Scénario introuvable." });

        var session = new ConversationSession
        {
            UserId = user.Id, User = user, ScenarioId = scenario.Id, Scenario = scenario,
            TargetLanguage = user.TargetLanguage,
        };

        // L'IA ouvre la conversation avec sa première réplique.
        CoachTurn opening;
        try { opening = await ai.NextTurnAsync(session, user, [], ct); }
        catch (CoachAiException ex) { return StatusCode(503, new { message = ex.Message }); }

        session.Messages.Add(new ChatMessage { Role = ChatRole.Assistant, Content = opening.Reply });
        db.Sessions.Add(session);

        // Une seule conversation ouverte à la fois : changer de thème clôt la précédente.
        var now = DateTime.UtcNow;
        await db.Sessions.Where(s => s.UserId == user.Id && s.EndedAt == null)
            .ExecuteUpdateAsync(u => u.SetProperty(s => s.EndedAt, now), ct);
        await SaveVocabulary(user, session.TargetLanguage, opening.NewWords, ct);
        await db.SaveChangesAsync(ct);

        return ToDto(session, usage with { SessionsToday = usage.SessionsToday + 1 });
    }

    /// <summary>Conversation en cours (la plus récente non terminée), ou 204 s'il n'y en a pas.</summary>
    [HttpGet("current")]
    public async Task<ActionResult<SessionDto>> Current(CancellationToken ct)
    {
        var userId = User.UserId();
        var session = await db.Sessions
            .Include(s => s.Scenario).Include(s => s.User).Include(s => s.Messages)
            .Where(s => s.UserId == userId && s.EndedAt == null)
            .OrderByDescending(s => s.StartedAt)
            .FirstOrDefaultAsync(ct);
        if (session is null) return NoContent();
        return ToDto(session, await GetUsage(session.User, ct));
    }

    [HttpGet("{id:guid}")]
    public async Task<ActionResult<SessionDto>> Get(Guid id, CancellationToken ct)
    {
        var session = await LoadSession(id, ct);
        if (session is null) return NotFound();
        return ToDto(session, await GetUsage(session.User, ct));
    }

    [HttpPost("{id:guid}/messages")]
    public async Task<ActionResult<TurnResponse>> Send(Guid id, SendMessageRequest req, CancellationToken ct)
    {
        var session = await LoadSession(id, ct);
        if (session is null) return NotFound();
        if (session.EndedAt is not null) return BadRequest(new { message = "Cette session est terminée." });
        if (session.Messages.Count >= MaxMessagesPerSession)
            return BadRequest(new { message = "Session trop longue : termine-la et démarre-en une nouvelle." });

        var userMsg = new ChatMessage { SessionId = session.Id, Role = ChatRole.User, Content = req.Text.Trim() };
        var history = session.Messages.OrderBy(m => m.CreatedAt).Append(userMsg).ToList();

        CoachTurn turn;
        try { turn = await ai.NextTurnAsync(session, session.User, history, ct); }
        catch (CoachAiException ex) { return StatusCode(503, new { message = ex.Message }); }

        userMsg.CorrectionsJson = JsonSerializer.Serialize(turn.Corrections);
        var aiMsg = new ChatMessage
        {
            SessionId = session.Id, Role = ChatRole.Assistant, Content = turn.Reply,
            CreatedAt = userMsg.CreatedAt.AddMilliseconds(1),
        };
        db.Messages.AddRange(userMsg, aiMsg);
        await SaveVocabulary(session.User, session.TargetLanguage, turn.NewWords, ct);
        await db.SaveChangesAsync(ct);

        return new TurnResponse(ToDto(userMsg), ToDto(aiMsg), turn.NewWords);
    }

    [HttpPost("{id:guid}/end")]
    public async Task<IActionResult> End(Guid id, CancellationToken ct)
    {
        var session = await LoadSession(id, ct);
        if (session is null) return NotFound();
        session.EndedAt ??= DateTime.UtcNow;
        await db.SaveChangesAsync(ct);
        return NoContent();
    }

    private Task<ConversationSession?> LoadSession(Guid id, CancellationToken ct)
    {
        var userId = User.UserId();
        return db.Sessions
            .Include(s => s.Scenario).Include(s => s.User).Include(s => s.Messages)
            .SingleOrDefaultAsync(s => s.Id == id && s.UserId == userId, ct);
    }

    private async Task<UsageDto> GetUsage(User user, CancellationToken ct)
    {
        var today = DateTime.UtcNow.Date;
        var count = await db.Sessions.CountAsync(s => s.UserId == user.Id && s.StartedAt >= today, ct);
        return new UsageDto(count, user.IsPremium ? null : FreeDailySessions);
    }

    private async Task SaveVocabulary(User user, string language, List<NewWord> words, CancellationToken ct)
    {
        foreach (var w in words.Where(w => !string.IsNullOrWhiteSpace(w.Term)).DistinctBy(w => w.Term.ToLowerInvariant()))
        {
            var term = w.Term.Trim();
            var exists = await db.Vocabulary.AnyAsync(v => v.UserId == user.Id && v.Language == language && v.Term == term, ct)
                         || db.Vocabulary.Local.Any(v => v.UserId == user.Id && v.Language == language && v.Term == term);
            if (!exists)
                db.Vocabulary.Add(new VocabularyItem
                {
                    UserId = user.Id, Language = language, Term = term,
                    Translation = w.Translation.Trim(), Example = w.Example,
                });
        }
    }

    private static MessageDto ToDto(ChatMessage m) => new(
        m.Id, m.Role, m.Content,
        m.CorrectionsJson is null ? [] : JsonSerializer.Deserialize<List<Correction>>(m.CorrectionsJson) ?? [],
        m.CreatedAt);

    private static SessionDto ToDto(ConversationSession s, UsageDto usage) => new(
        s.Id, ScenarioDto.From(s.Scenario), s.TargetLanguage, s.StartedAt, s.EndedAt,
        s.Messages.OrderBy(m => m.CreatedAt).Select(ToDto).ToList(), usage);
}
