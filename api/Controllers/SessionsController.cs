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
public class SessionsController(AppDbContext db, ICoachAiService ai, IConfiguration config, CreditService credits, ILogger<SessionsController> logger) : ControllerBase
{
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

        var spend = await credits.TrySpendAsync(user, CreditActions.SceneStart, ct);
        if (spend.Error is not null) return spend.Error;

        var session = new ConversationSession
        {
            UserId = user.Id, User = user, ScenarioId = scenario.Id, Scenario = scenario,
            TargetLanguage = user.TargetLanguage!,
        };
        db.Sessions.Add(session);
        await db.SaveChangesAsync(ct);

        // Le partenaire ouvre la conversation avec sa première réplique.
        CoachTurn opening;
        try
        {
            opening = await ai.NextTurnAsync(session, user, [], ct);
        }
        catch (CoachAiException ex)
        {
            // Échec : la scène est annulée et les crédits rendus.
            await db.Sessions.Where(s => s.Id == session.Id).ExecuteDeleteAsync(CancellationToken.None);
            await credits.RefundAsync(spend.SpendId);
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

        return ToDto(session, await SessionWords(session.Id, ct));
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
        return ToDto(session, await SessionWords(session.Id, ct));
    }

    [HttpGet("{id:guid}")]
    public async Task<ActionResult<SessionDto>> Get(Guid id, CancellationToken ct)
    {
        var session = await LoadSession(id, ct);
        if (session is null) return NotFound();
        return ToDto(session, await SessionWords(session.Id, ct));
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

        var spend = await credits.TrySpendAsync(session.User, CreditActions.SceneMessage, ct);
        if (spend.Error is not null) return spend.Error;

        var userMsg = new ChatMessage { SessionId = session.Id, Role = ChatRole.User, Content = req.Text.Trim() };
        var history = session.Messages.OrderBy(m => m.CreatedAt).Append(userMsg).ToList();

        // La réponse du partenaire et la correction tournent en parallèle : la correction n'allonge pas l'attente.
        var partnerLine = session.Messages.Where(m => m.Role == ChatRole.Assistant).OrderBy(m => m.CreatedAt).LastOrDefault()?.Content;
        var turnTask = ai.NextTurnAsync(session, session.User, history, ct);
        var checkTask = ai.CheckLineAsync(session, session.User, partnerLine, userMsg.Content, req.Spoken, ct);

        CoachTurn turn;
        try { turn = await turnTask; }
        catch (CoachAiException ex)
        {
            await credits.RefundAsync(spend.SpendId);
            return StatusCode(503, new { message = ex.Message });
        }

        LineCheck? check;
        try { check = await checkTask; }
        catch (CoachAiException ex)
        {
            // Sans correction, la conversation continue quand même, mais la phrase reste « non relue » :
            // jamais de « Parfait » pour une phrase que personne n'a lue (comme une phrase d'appel abandonnée).
            logger.LogWarning(ex, "Correction indisponible pour ce message");
            check = null;
        }
        check = Corrections.WithLanguageCheck(check, userMsg.Content, session.TargetLanguage);
        turn = turn with { Corrections = check?.Corrections ?? [] };
        userMsg.NaturalText = check?.Natural;
        userMsg.CorrectionsJson = check is null ? null : JsonSerializer.Serialize(turn.Corrections);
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
        var history = session.Messages.OrderBy(m => m.CreatedAt).ToList();
        var hasLearnerMessages = history.Any(m => m.Role == ChatRole.User);

        string? error = null;
        if (session.SummaryJson is null && hasLearnerMessages)
        {
            // Le bilan n'est jamais refusé faute de crédits personnels, mais il respecte les plafonds du site.
            var spend = await credits.TrySpendAsync(session.User, CreditActions.SceneSummary, ct, userBalance: false);
            if (spend.Error is not null) error = spend.Message;
            else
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
                    await credits.RefundAsync(spend.SpendId);
                    error = ex.Message;
                }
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
        m.CreatedAt, m.NaturalText,
        Unchecked: m.Role == ChatRole.User && m.CorrectionsJson is null); // phrase d'appel pas (encore) corrigée

    private static SessionDto ToDto(ConversationSession s, List<NewWord> words) => new(
        s.Id, ScenarioDto.From(s.Scenario), s.TargetLanguage, s.StartedAt, s.EndedAt,
        s.Messages.OrderBy(m => m.CreatedAt).Select(ToDto).ToList(), words);
}
