using System.Text.Json;
using CoachLangues.Api.Contracts;
using CoachLangues.Api.Data;
using CoachLangues.Api.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.EntityFrameworkCore;

namespace CoachLangues.Api.Controllers;

[ApiController]
[Authorize]
[Route("api/sessions")]
public class SessionsController(AppDbContext db, ICoachAiService ai, IConfiguration config, ILogger<SessionsController> logger) : ControllerBase
{
    private int FreeDailySessions => config.GetValue("Plans:FreeDailySessions", 3);
    /// <summary>Sans limite de scènes (développement local) : Plans:Unlimited=true.</summary>
    private bool Unlimited => config.GetValue("Plans:Unlimited", false);
    private int DemoDailySessions => config.GetValue("Plans:DemoDailySessions", 2);
    /// <summary>Plafond de scènes pour tout le site sur une journée (0 = sans limite) : protège le budget du modèle.</summary>
    private int GlobalDailySessions => config.GetValue("Plans:GlobalDailySessions", 0);
    private int MaxMessagesPerSession => config.GetValue("Plans:MaxMessagesPerSession", 40);

    [HttpPost]
    [EnableRateLimiting("ai")]
    public async Task<ActionResult<SessionDto>> Start(StartSessionRequest req, CancellationToken ct)
    {
        var user = await db.Users.FindAsync([User.UserId()], ct);
        if (user is null) return Unauthorized();
        await ActivityTracker.TouchAsync(db, user.Id, ct);
        if (user.TargetLanguage is null) return BadRequest(new { message = "Complète ton profil d'abord." });

        var scenario = await db.Scenarios.FindAsync([req.ScenarioId], ct);
        if (scenario is null) return NotFound(new { message = "Scénario introuvable." });
        if (req.UnitId is { } unitId && Curriculum.Find(unitId)?.ScenarioId != scenario.Id)
            return BadRequest(new { message = "Scénario introuvable." });

        if (GlobalDailySessions > 0
            && await db.Sessions.CountAsync(s => s.StartedAt >= DateTime.UtcNow.Date, ct) >= GlobalDailySessions)
            return StatusCode(503, new { message = "La démo a atteint sa limite du jour. Reviens demain !", code = "global_quota" });

        // La place dans le quota est réservée AVANT l'appel au modèle, de façon atomique :
        // des démarrages simultanés ne peuvent pas dépasser la limite.
        var reserved = await ReserveSessionAsync(user, scenario, req.UnitId, ct);
        if (reserved is not { } r)
            return StatusCode(402, new { message = $"Tu as utilisé tes {(user.IsDemo ? DemoDailySessions : FreeDailySessions)} sessions gratuites du jour. Passe en Premium pour continuer.", code = "quota_exceeded" });
        var (session, usage) = r;

        // Le partenaire ouvre la conversation avec sa première réplique.
        CoachTurn opening;
        try
        {
            opening = await ai.NextTurnAsync(session, user, [], ct);
        }
        catch (CoachAiException ex)
        {
            // Échec : la place réservée est rendue.
            await db.Sessions.Where(s => s.Id == session.Id).ExecuteDeleteAsync(CancellationToken.None);
            return StatusCode(503, new { message = ex.Message });
        }

        // La scène existe déjà en base (réservée) : le message est ajouté explicitement comme nouvelle ligne.
        var openingMessage = new ChatMessage { SessionId = session.Id, Role = ChatRole.Assistant, Content = opening.Reply };
        db.Messages.Add(openingMessage);

        // Une seule conversation ouverte à la fois : changer de thème clôt la précédente.
        var now = DateTime.UtcNow;
        await db.Sessions.Where(s => s.UserId == user.Id && s.EndedAt == null && s.Id != session.Id)
            .ExecuteUpdateAsync(u => u.SetProperty(s => s.EndedAt, now), ct);
        await SaveVocabulary(user, session.Id, session.TargetLanguage, opening.NewWords, ct);
        await SaveTurnAsync(ct);

        return ToDto(session, await SessionWords(session.Id, ct), usage);
    }

    /// <summary>
    /// Compte les scènes du jour et crée la nouvelle sous un verrou PostgreSQL propre à l'utilisateur
    /// (pg_advisory_xact_lock) : deux requêtes simultanées du même utilisateur passent l'une après l'autre.
    /// Renvoie null si le quota est atteint.
    /// </summary>
    private async Task<(ConversationSession Session, UsageDto Usage)?> ReserveSessionAsync(User user, Scenario scenario, int? unitId, CancellationToken ct)
    {
        var lockKey = BitConverter.ToInt64(user.Id.ToByteArray(), 0);
        var strategy = db.Database.CreateExecutionStrategy();
        return await strategy.ExecuteAsync(async () =>
        {
            await using var tx = await db.Database.BeginTransactionAsync(ct);
            await db.Database.ExecuteSqlInterpolatedAsync($"SELECT pg_advisory_xact_lock({lockKey})", ct);

            var usage = await GetUsage(user, ct);
            if (usage.DailyLimit is { } limit && usage.SessionsToday >= limit)
                return ((ConversationSession, UsageDto)?)null;

            var session = new ConversationSession
            {
                UserId = user.Id, User = user, ScenarioId = scenario.Id, Scenario = scenario,
                TargetLanguage = user.TargetLanguage!, UnitId = unitId,
            };
            db.Sessions.Add(session);
            await db.SaveChangesAsync(ct);
            await tx.CommitAsync(ct);
            return (session, usage with { SessionsToday = usage.SessionsToday + 1 });
        });
    }

    /// <summary>Scènes démarrées aujourd'hui et limite de l'offre (null si Premium).</summary>
    [HttpGet("usage")]
    public async Task<ActionResult<UsageDto>> Usage(CancellationToken ct)
    {
        var user = await db.Users.FindAsync([User.UserId()], ct);
        if (user is null) return Unauthorized();
        return await GetUsage(user, ct);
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
        return ToDto(session, await SessionWords(session.Id, ct), await GetUsage(session.User, ct));
    }

    [HttpGet("{id:guid}")]
    public async Task<ActionResult<SessionDto>> Get(Guid id, CancellationToken ct)
    {
        var session = await LoadSession(id, ct);
        if (session is null) return NotFound();
        return ToDto(session, await SessionWords(session.Id, ct), await GetUsage(session.User, ct));
    }

    [HttpPost("{id:guid}/messages")]
    [EnableRateLimiting("ai")]
    public async Task<ActionResult<TurnResponse>> Send(Guid id, SendMessageRequest req, CancellationToken ct)
    {
        var session = await LoadSession(id, ct);
        if (session is null) return NotFound();
        if (session.EndedAt is not null) return BadRequest(new { message = "Cette session est terminée." });
        if (session.Messages.Count >= MaxMessagesPerSession)
            return BadRequest(new { message = "Session trop longue : termine-la et démarre-en une nouvelle." });

        var userMsg = new ChatMessage { SessionId = session.Id, Role = ChatRole.User, Content = req.Text.Trim() };
        var history = session.Messages.OrderBy(m => m.CreatedAt).Append(userMsg).ToList();

        // La réponse du partenaire et la correction tournent en parallèle : la correction n'allonge pas l'attente.
        var partnerLine = session.Messages.Where(m => m.Role == ChatRole.Assistant).OrderBy(m => m.CreatedAt).LastOrDefault()?.Content;
        var turnTask = ai.NextTurnAsync(session, session.User, history, ct);
        var checkTask = ai.CheckLineAsync(session, session.User, partnerLine, userMsg.Content, spoken: false, ct);

        CoachTurn turn;
        try { turn = await turnTask; }
        catch (CoachAiException ex) { return StatusCode(503, new { message = ex.Message }); }

        LineCheck check;
        try { check = await checkTask; }
        catch (CoachAiException ex)
        {
            // Sans correction, la conversation continue quand même.
            logger.LogWarning(ex, "Correction indisponible pour ce message");
            check = new LineCheck([], null);
        }
        turn = turn with { Corrections = check.Corrections };
        userMsg.NaturalText = check.Natural;

        userMsg.CorrectionsJson = JsonSerializer.Serialize(turn.Corrections);
        var aiMsg = new ChatMessage
        {
            SessionId = session.Id, Role = ChatRole.Assistant, Content = turn.Reply,
            CreatedAt = userMsg.CreatedAt.AddMilliseconds(1),
        };
        db.Messages.AddRange(userMsg, aiMsg);
        await SaveVocabulary(session.User, session.Id, session.TargetLanguage, turn.NewWords, ct);
        await SaveTurnAsync(ct);

        return new TurnResponse(ToDto(userMsg), ToDto(aiMsg), turn.NewWords);
    }

    /// <summary>Termine la conversation et génère son bilan (une seule fois ; les appels suivants renvoient le bilan enregistré).</summary>
    [HttpPost("{id:guid}/end")]
    [EnableRateLimiting("ai")]
    public async Task<ActionResult<SessionSummaryDto>> End(Guid id, CancellationToken ct)
    {
        var session = await LoadSession(id, ct);
        if (session is null) return NotFound();

        session.EndedAt ??= DateTime.UtcNow;
        if (session.UnitId is { } sceneUnit) await UnitsController.MarkSceneDoneAsync(db, session.User, sceneUnit, ct);
        var history = session.Messages.OrderBy(m => m.CreatedAt).ToList();
        var hasLearnerMessages = history.Any(m => m.Role == ChatRole.User);

        string? error = null;
        if (session.SummaryJson is null && hasLearnerMessages)
        {
            try
            {
                var feedback = await ai.SummarizeAsync(session, session.User, history, ct);
                session.SummaryJson = JsonSerializer.Serialize(feedback);
                session.Score = feedback.Score;
            }
            catch (CoachAiException ex)
            {
                // La conversation est quand même terminée ; le bilan pourra être régénéré plus tard.
                error = ex.Message;
            }
        }
        await db.SaveChangesAsync(ct);

        if (error is not null) return StatusCode(503, new { message = $"Conversation terminée, mais le bilan n'a pas pu être généré : {error}" });
        return await BuildSummary(session, ct);
    }

    [HttpGet("{id:guid}/summary")]
    public async Task<ActionResult<SessionSummaryDto>> Summary(Guid id, CancellationToken ct)
    {
        var session = await LoadSession(id, ct);
        if (session is null) return NotFound();
        if (session.EndedAt is null) return BadRequest(new { message = "La conversation n'est pas terminée." });
        return await BuildSummary(session, ct);
    }

    private async Task<SessionSummaryDto> BuildSummary(ConversationSession session, CancellationToken ct)
    {
        var learner = session.Messages.Where(m => m.Role == ChatRole.User).ToList();
        var corrections = learner.Select(m => ToDto(m).Corrections.Count).ToList();
        var words = await SessionWords(session.Id, ct);
        var end = session.EndedAt ?? DateTime.UtcNow;

        var stats = new SessionStatsDto(
            learner.Count,
            corrections.Count(c => c == 0),
            corrections.Sum(),
            words.Count,
            (int)Math.Max(1, Math.Round((end - session.StartedAt).TotalMinutes)));

        var feedback = session.SummaryJson is null ? null : JsonSerializer.Deserialize<SessionFeedback>(session.SummaryJson);
        // « Tournures à retenir » : ce que l'apprenant a dit, et comment un natif l'aurait dit.
        var phrases = session.Messages.Where(m => m.Role == ChatRole.User && m.NaturalText != null)
            .OrderBy(m => m.CreatedAt).TakeLast(5)
            .Select(m => new NaturalPhrase(m.Content, m.NaturalText!)).ToList();
        return new SessionSummaryDto(session.Id, session.Scenario.Title, stats, feedback, words, session.Scenario.Slug, phrases);
    }

    private async Task<List<NewWord>> SessionWords(Guid sessionId, CancellationToken ct) =>
        (await db.Vocabulary.Where(v => v.SessionId == sessionId).OrderBy(v => v.CreatedAt).ToListAsync(ct))
            .Select(v => new NewWord(v.Term, v.Translation, v.Example)).ToList();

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
        return new UsageDto(count, user.IsPremium || Unlimited ? null : user.IsDemo ? DemoDailySessions : FreeDailySessions);
    }

    /// <summary>
    /// Enregistre le tour. Si deux requêtes simultanées du même utilisateur ajoutent le même mot,
    /// l'index unique du vocabulaire refuse le doublon : on abandonne alors ces mots, pas la conversation.
    /// </summary>
    private async Task SaveTurnAsync(CancellationToken ct)
    {
        try
        {
            await db.SaveChangesAsync(ct);
        }
        catch (DbUpdateException) when (db.ChangeTracker.Entries<VocabularyItem>().Any(e => e.State == EntityState.Added))
        {
            foreach (var entry in db.ChangeTracker.Entries<VocabularyItem>().Where(e => e.State == EntityState.Added).ToList())
                entry.State = EntityState.Detached;
            await db.SaveChangesAsync(ct);
        }
    }

    private async Task SaveVocabulary(User user, Guid sessionId, string language, List<NewWord> words, CancellationToken ct)
    {
        // Les mots viennent du modèle de langage : on borne leur taille aux limites de la base.
        static string Clip(string? s, int max) => (s ?? "").Trim() is var t && t.Length > max ? t[..max] : (s ?? "").Trim();

        foreach (var w in words.Where(w => !string.IsNullOrWhiteSpace(w.Term)).DistinctBy(w => w.Term.Trim().ToLowerInvariant()))
        {
            var term = Clip(w.Term, AppDbContext.TermMaxLength);
            var exists = await db.Vocabulary.AnyAsync(v => v.UserId == user.Id && v.Language == language && v.Term == term, ct)
                         || db.Vocabulary.Local.Any(v => v.UserId == user.Id && v.Language == language && v.Term == term);
            if (!exists)
                db.Vocabulary.Add(new VocabularyItem
                {
                    UserId = user.Id, SessionId = sessionId, Language = language, Term = term,
                    Translation = Clip(w.Translation, AppDbContext.TranslationMaxLength),
                    Example = string.IsNullOrWhiteSpace(w.Example) ? null : Clip(w.Example, AppDbContext.TranslationMaxLength),
                });
        }
    }

    private static MessageDto ToDto(ChatMessage m) => new(
        m.Id, m.Role, m.Content,
        m.CorrectionsJson is null ? [] : JsonSerializer.Deserialize<List<Correction>>(m.CorrectionsJson) ?? [],
        m.CreatedAt, m.NaturalText);

    private static SessionDto ToDto(ConversationSession s, List<NewWord> words, UsageDto usage) => new(
        s.Id, ScenarioDto.From(s.Scenario), s.TargetLanguage, s.StartedAt, s.EndedAt,
        s.Messages.OrderBy(m => m.CreatedAt).Select(ToDto).ToList(), words, usage, s.UnitId);
}
