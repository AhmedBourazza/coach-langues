using System.Text.Json;
using CoachLangues.Api.Data;
using CoachLangues.Api.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.Filters;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.EntityFrameworkCore;

namespace CoachLangues.Api.Controllers;

public record GameStatDto(string Game, int? Best, int Played);
public record GamesDto(List<GameStatDto> Games, int NotebookWords);
public record InterpreterRoundDto(Guid Id, List<InterpreterPromptDto> Items);
public record InterpreterPromptDto(string Context, string Source);
public record AnswerRequest(int Index, string Text, bool Spoken = false);
/// <summary><paramref name="Original"/> : la réponse telle que reçue, jamais modifiée ; <paramref name="Corrected"/> : la même avec les corrections appliquées.</summary>
public record InterpreterResultDto(int Index, string Meaning, string MeaningNote, List<Correction> Corrections, string? Natural, string Reference, int Points,
    string Original, string Corrected, bool Spoken);
public record ShadowingRoundDto(Guid Id, string Language, List<Games.ShadowLine> Lines);
public record DetectiveRoundDto(Guid Id, List<DetectiveText> Texts);
public record WordRaceItem(string Term, List<string> Options, int Answer);
public record WordRaceRoundDto(Guid Id, string Language, List<WordRaceItem> Items);
public record FinishRequest(int Score);
public record FinishDto(int Score, int Best, bool Record);

/// <summary>
/// Jeux : L'Interprète (traduire des phrases, jugé par le modèle), Détective des fautes (trouver 3 erreurs cachées),
/// Course de mots (60 s sur les mots du carnet, sans modèle).
/// </summary>
[ApiController]
[Authorize]
[Route("api/games")]
public partial class GamesController(AppDbContext db, ICoachAiService ai, CreditService credits, GamePool pool, ILogger<GamesController> logger)
    : ControllerBase, IAsyncActionFilter
{
    /// <summary>Crédits dépensés par la requête en cours : rendus si le modèle n'a pas répondu (erreur 5xx).</summary>
    private Guid? spent;

    [NonAction]
    public async Task OnActionExecutionAsync(ActionExecutingContext context, ActionExecutionDelegate next)
    {
        var done = await next();
        var status = done.Result is ObjectResult { StatusCode: { } code } ? code : done.Result is StatusCodeResult r ? r.StatusCode : 200;
        if (spent is not null && (status >= 500 || done.Exception is not null)) await credits.RefundAsync(spent);
    }

    /// <summary>Dépense les crédits d'une action avec le modèle ; renvoie l'erreur si le solde ne suffit pas.</summary>
    private async Task<ActionResult?> Spend(User user, string action, CancellationToken ct)
    {
        var result = await credits.TrySpendAsync(user, action, ct);
        spent = result.SpendId;
        return result.Error;
    }

    [HttpGet]
    public async Task<ActionResult<GamesDto>> Overview(CancellationToken ct)
    {
        var user = await CurrentUser(ct);
        if (user?.TargetLanguage is null) return BadRequest(new { message = "Complète ton profil d'abord." });
        var rounds = await db.GameRounds.AsNoTracking()
            .Where(r => r.UserId == user.Id && r.TargetLanguage == user.TargetLanguage && r.Score != null)
            .GroupBy(r => r.Game).Select(g => new { g.Key, Best = g.Max(r => r.Score), Played = g.Count() })
            .ToListAsync(ct);
        var stats = Games.All.Select(g => rounds.FirstOrDefault(r => r.Key == g) is { } r
            ? new GameStatDto(g, r.Best, r.Played) : new GameStatDto(g, null, 0)).ToList();
        var words = await db.Vocabulary.CountAsync(v => v.UserId == user.Id && v.Language == user.TargetLanguage, ct);
        return new GamesDto(stats, words);
    }

    // ---------- L'Interprète ----------

    [HttpPost("interpreter")]
    [EnableRateLimiting("ai")]
    public async Task<ActionResult<InterpreterRoundDto>> StartInterpreter(CancellationToken ct)
    {
        var (user, error) = await ReadyForAiGame(ct);
        if (error is not null) return error;

        (List<InterpreterItem> Content, Guid? ContentId)? picked;
        try
        {
            picked = await pool.GetAsync(db, Games.Interpreter, user!, async () =>
            {
                List<InterpreterItem>? items = null;
                for (var attempt = 0; attempt < 2 && items is null; attempt++)
                {
                    var json = await ai.GenerateAsync(Games.InterpreterSystem, Games.LevelRequest(user!, user!.TargetLanguage!), Games.InterpreterSchema, 3000, ct);
                    items = Games.ValidateInterpreter(Parse<ItemsWrapper<InterpreterItem>>(json)?.Items, user!.TargetLanguage);
                }
                return items;
            }, ct, items => Games.ValidateInterpreter(items, user!.TargetLanguage) is { Count: var n } && n == items.Count);
        }
        catch (CoachAiException ex) { return StatusCode(503, new { message = ex.Message }); }
        if (picked is not { } p) return StatusCode(503, new { message = "Le service est indisponible pour le moment." });
        var items = p.Content;

        var round = await Save(user!, Games.Interpreter, new InterpreterState(items, []), ct, p.ContentId);
        return new InterpreterRoundDto(round.Id, items.Select(i => new InterpreterPromptDto(i.Context, i.Source)).ToList());
    }

    /// <summary>Juge une traduction : sens (correct / partiel / faux), fautes, version naturelle, points.</summary>
    [HttpPost("interpreter/{id:guid}/answer")]
    [EnableRateLimiting("ai")]
    public async Task<ActionResult<InterpreterResultDto>> Answer(Guid id, AnswerRequest req, CancellationToken ct)
    {
        var user = await CurrentUser(ct);
        var round = await Round(id, Games.Interpreter, ct);
        if (user is null || round is null) return NotFound();
        if (round.FinishedAt is not null) return BadRequest(new { message = "Cette partie est terminée." });
        var state = JsonSerializer.Deserialize<InterpreterState>(round.StateJson, Games.Json)!;
        if (req.Index < 0 || req.Index >= state.Items.Count) return BadRequest(new { message = "Question introuvable." });
        var text = (req.Text ?? "").Trim();
        if (text.Length is 0 or > 500) return BadRequest(new { message = "Réponse vide ou trop longue." });
        if (state.Answers.FirstOrDefault(a => a.Index == req.Index) is { } done)
            return Result(done, state.Items[done.Index]);

        var item = state.Items[req.Index];
        // Une traduction dans une autre langue (souvent la phrase d'origine recopiée) n'est ni jugée ni notée.
        var language = LanguageGuard.Check(text, round.TargetLanguage, ProperNouns(item.Reference));
        if (language.Rejected) return LanguageRejected(language);

        if (await Spend(user, CreditActions.GameTurn, ct) is { } noCredits) return noCredits;
        TranslationJudgement? verdict;
        try
        {
            var json = await ai.GenerateAsync(Games.JudgeSystem, Games.JudgeRequest(user, round.TargetLanguage, item, text, req.Spoken), Games.JudgeSchema, 1500, ct);
            verdict = Parse<TranslationJudgement>(json);
        }
        catch (CoachAiException ex) { return StatusCode(503, new { message = ex.Message }); }
        if (verdict is null) return StatusCode(503, new { message = "Réponse invalide, réessaie." });
        language = LanguageGuard.WithModelOpinion(language, text, verdict.Language, verdict.ForeignWords, ProperNouns(item.Reference));
        if (language.Rejected) return await LanguageRejectedAfterModel(language);

        var meaning = verdict.Meaning is "correct" or "partial" ? verdict.Meaning : "wrong";
        // Sens faux : corriger la phrase n'a pas de sens, seule la bonne traduction est montrée.
        var corrections = meaning == "wrong" ? [] : Corrections.Clean(text, verdict.Corrections ?? [], user.Level);
        var natural = meaning == "wrong" ? null : Corrections.CleanNatural(text, verdict.Natural, corrections);
        var answer = new InterpreterAnswer(req.Index, text, meaning, (verdict.MeaningNote ?? "").Trim(), corrections, natural,
            Games.Points(meaning, corrections, natural), req.Spoken);

        round.StateJson = JsonSerializer.Serialize(state with { Answers = [.. state.Answers, answer] }, Games.Json);
        await db.SaveChangesAsync(ct);
        return Result(answer, item);
    }

    // ---------- Répète après moi (shadowing) ----------

    [HttpPost("shadowing")]
    [EnableRateLimiting("ai")]
    public async Task<ActionResult<ShadowingRoundDto>> StartShadowing(CancellationToken ct)
    {
        var (user, error) = await ReadyForAiGame(ct);
        if (error is not null) return error;

        (List<Games.ShadowLine> Content, Guid? ContentId)? picked;
        try
        {
            picked = await pool.GetAsync(db, Games.Shadowing, user!, async () =>
            {
                List<Games.ShadowLine>? lines = null;
                for (var attempt = 0; attempt < 2 && lines is null; attempt++)
                {
                    var json = await ai.GenerateAsync(Games.ShadowingSystem, Games.LevelRequest(user!, user!.TargetLanguage!), Games.ShadowingSchema, 1500, ct);
                    lines = Games.ValidateShadowing(Parse<LinesWrapper>(json)?.Lines, user!.TargetLanguage);
                }
                return lines;
            }, ct, lines => Games.ValidateShadowing(lines, user!.TargetLanguage) is { Count: var n } && n == lines.Count);
        }
        catch (CoachAiException ex) { return StatusCode(503, new { message = ex.Message }); }
        if (picked is not { } p) return StatusCode(503, new { message = "Le service est indisponible pour le moment." });
        var lines = p.Content;

        var round = await Save(user!, Games.Shadowing, new { count = lines.Count }, ct, p.ContentId);
        return new ShadowingRoundDto(round.Id, user!.TargetLanguage!, lines);
    }

    private record LinesWrapper(List<Games.ShadowLine>? Lines);

    // ---------- Détective des fautes ----------

    [HttpPost("detective")]
    [EnableRateLimiting("ai")]
    public async Task<ActionResult<DetectiveRoundDto>> StartDetective(CancellationToken ct)
    {
        var (user, error) = await ReadyForAiGame(ct);
        if (error is not null) return error;

        (List<DetectiveText> Content, Guid? ContentId)? picked;
        try
        {
            picked = await pool.GetAsync(db, Games.Detective, user!, async () =>
            {
                List<DetectiveText>? texts = null;
                for (var attempt = 0; attempt < 3 && texts is null; attempt++)
                {
                    var json = await ai.GenerateAsync(Games.DetectiveSystem, Games.LevelRequest(user!, user!.TargetLanguage!), Games.DetectiveSchema, 3000, ct);
                    texts = Games.BuildDetective(Parse<TextsWrapper>(json)?.Texts, user!.TargetLanguage);
                }
                return texts;
            }, ct, texts => Games.DetectiveStillValid(texts, user!.TargetLanguage!));
        }
        catch (CoachAiException ex) { return StatusCode(503, new { message = ex.Message }); }
        if (picked is not { } p) return StatusCode(503, new { message = "Le service est indisponible pour le moment." });
        var texts = p.Content;

        var round = await Save(user!, Games.Detective, new DetectiveState(texts), ct, p.ContentId);
        return new DetectiveRoundDto(round.Id, texts);
    }

    // ---------- Course de mots (sans modèle) ----------

    [HttpPost("words")]
    public async Task<ActionResult<WordRaceRoundDto>> StartWordRace(CancellationToken ct)
    {
        var user = await CurrentUser(ct);
        if (user?.TargetLanguage is null) return BadRequest(new { message = "Complète ton profil d'abord." });
        var words = await db.Vocabulary.AsNoTracking()
            .Where(v => v.UserId == user.Id && v.Language == user.TargetLanguage)
            .Select(v => new { v.Term, v.Translation }).ToListAsync(ct);
        words = words.DistinctBy(w => w.Translation.Trim().ToLowerInvariant()).ToList();
        if (words.Count < 4)
            return BadRequest(new { message = "Il faut au moins 4 mots dans ton carnet : joue une scène pour le remplir.", code = "notebook_too_small" });

        var items = words.OrderBy(_ => Random.Shared.Next()).Take(40).Select(w =>
        {
            var options = words.Where(o => o.Translation != w.Translation).OrderBy(_ => Random.Shared.Next()).Take(3)
                .Select(o => o.Translation).Append(w.Translation).OrderBy(_ => Random.Shared.Next()).ToList();
            return new WordRaceItem(w.Term, options, options.IndexOf(w.Translation));
        }).ToList();
        var round = await Save(user, Games.WordRace, new { count = items.Count }, ct);
        return new WordRaceRoundDto(round.Id, user.TargetLanguage, items);
    }

    // ---------- Fin de partie ----------

    /// <summary>
    /// Termine une partie. L'Interprète : score calculé ici (moyenne des points). Les autres jeux se jouent dans le
    /// navigateur et envoient leur score, borné. Les phrases ratées de L'Interprète rejoignent le carnet.
    /// </summary>
    [HttpPost("{game}/{id:guid}/finish")]
    public async Task<ActionResult<FinishDto>> Finish(string game, Guid id, FinishRequest req, CancellationToken ct)
    {
        var user = await CurrentUser(ct);
        var round = await Round(id, game, ct);
        if (user is null || round is null) return NotFound();

        if (round.FinishedAt is null)
        {
            int score;
            if (game == Games.Interpreter)
            {
                var state = JsonSerializer.Deserialize<InterpreterState>(round.StateJson, Games.Json)!;
                score = (int)Math.Round(state.Answers.Sum(a => a.Points) / (double)Math.Max(1, state.Items.Count));
                await SaveMissedPhrases(user, round.TargetLanguage, state, ct);
            }
            else if (ServerScore(game, round) is { } computed) score = computed;
            else score = Math.Clamp(req.Score, 0, game == Games.WordRace ? 200 : 100);

            round.Score = score;
            round.FinishedAt = DateTime.UtcNow;
            await db.SaveChangesAsync(ct);
        }

        var previousBest = await db.GameRounds.Where(r => r.UserId == user.Id && r.Game == game && r.Id != id
                && r.TargetLanguage == round.TargetLanguage && r.Score != null)
            .MaxAsync(r => (int?)r.Score, ct) ?? 0;
        return new FinishDto(round.Score!.Value, Math.Max(previousBest, round.Score.Value), round.Score > previousBest);
    }

    // ---------- Outils ----------

    public const string WrongLanguageMessage = "Réponds dans la langue que tu apprends : cette réponse n'a pas été comptée.";
    public const string MixedLanguageMessage = "Écris tout dans la langue que tu apprends, sans mélanger : cette réponse n'a pas été comptée.";

    /// <summary>
    /// Réponse refusée car pas (entièrement) dans la langue apprise : 422, rien n'est enregistré ni noté, la partie
    /// n'avance pas. « foreign » : les mots en cause, pour les montrer à l'apprenant.
    /// </summary>
    private ActionResult LanguageRejected(LanguageCheck check) => UnprocessableEntity(new
    {
        message = check.Verdict == LanguageVerdict.Mixed ? MixedLanguageMessage : WrongLanguageMessage,
        code = check.Verdict == LanguageVerdict.Mixed ? "mixed_language" : "wrong_language",
        foreign = check.Foreign,
    });

    /// <summary>Refus décidé après l'avis du modèle : le crédit dépensé pour la réponse est rendu.</summary>
    private async Task<ActionResult> LanguageRejectedAfterModel(LanguageCheck check)
    {
        await credits.RefundAsync(spent);
        spent = null;
        return LanguageRejected(check);
    }

    /// <summary>Noms propres d'un texte (majuscule ailleurs qu'en début de phrase) : acceptés dans toutes les langues.</summary>
    private static IEnumerable<string> ProperNouns(string text) =>
        System.Text.RegularExpressions.Regex.Matches(text, @"(?<![.!?]\s|^)\b\p{Lu}[\p{L}\p{M}]+").Select(m => m.Value);

    private async Task<(User?, ActionResult?)> ReadyForAiGame(CancellationToken ct)
    {
        var user = await CurrentUser(ct);
        if (user?.TargetLanguage is null) return (null, BadRequest(new { message = "Complète ton profil d'abord." }));
        if (await Spend(user, CreditActions.GameStart, ct) is { } error) return (null, error);
        return (user, null);
    }

    private async Task<GameRound> Save(User user, string game, object state, CancellationToken ct, Guid? contentId = null)
    {
        var round = new GameRound { UserId = user.Id, Game = game, TargetLanguage = user.TargetLanguage!, StateJson = JsonSerializer.Serialize(state, Games.Json), ContentId = contentId };
        db.GameRounds.Add(round);
        await db.SaveChangesAsync(ct);
        return round;
    }

    private async Task SaveMissedPhrases(User user, string language, InterpreterState state, CancellationToken ct)
    {
        var missed = state.Answers.Where(a => a.Meaning != "correct" || a.Corrections.Any(c => c.Kind != Corrections.Suggestion))
            .Select(a => state.Items[a.Index]).DistinctBy(m => m.Reference).Take(3).ToList();
        if (missed.Count == 0) return;
        var known = await db.Vocabulary.Where(v => v.UserId == user.Id && v.Language == language).Select(v => v.Term).ToListAsync(ct);
        foreach (var m in missed.Where(m => m.Reference.Length <= AppDbContext.TermMaxLength && !known.Contains(m.Reference)))
            db.Vocabulary.Add(new VocabularyItem
            {
                UserId = user.Id, Language = language, Term = m.Reference,
                Translation = m.Source.Length > AppDbContext.TranslationMaxLength ? m.Source[..AppDbContext.TranslationMaxLength] : m.Source,
            });
    }

    private ActionResult<InterpreterResultDto> Result(InterpreterAnswer a, InterpreterItem item) =>
        new InterpreterResultDto(a.Index, a.Meaning, a.MeaningNote, a.Corrections, a.Natural, item.Reference, a.Points,
            a.Text, Corrections.Apply(a.Text, a.Corrections), a.Spoken);

    private async Task<User?> CurrentUser(CancellationToken ct) => await db.Users.FindAsync([User.UserId()], ct);

    private Task<GameRound?> Round(Guid id, string game, CancellationToken ct)
    {
        var userId = User.UserId();
        return db.GameRounds.SingleOrDefaultAsync(r => r.Id == id && r.UserId == userId && r.Game == game, ct);
    }

    private T? Parse<T>(string json) where T : class
    {
        try { return JsonSerializer.Deserialize<T>(json, Games.Json); }
        catch (JsonException ex) { logger.LogWarning(ex, "Réponse de jeu illisible"); return null; }
    }

    private record ItemsWrapper<T>(List<T>? Items);
    private record TextsWrapper(List<Games.DetectiveDraft>? Texts);
}
