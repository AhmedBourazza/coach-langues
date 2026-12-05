using System.Text.Json;
using CoachLangues.Api.Data;
using CoachLangues.Api.Services;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;

namespace CoachLangues.Api.Controllers;

public record WhoAmIRoundDto(Guid Id, string Category, int MaxQuestions);
/// <summary><paramref name="Spoken"/> : texte issu de la dictée vocale (transcription gardée telle quelle).</summary>
public record AskRequest(string Text, bool Spoken = false);
public record AskResultDto(string Kind, string Answer, bool Solved, bool Over, List<Correction> Corrections, int QuestionsLeft, string? Secret,
    string Original, string Corrected, bool Spoken);
public record HintDto(string Hint, int HintsLeft);
public record DescribeRoundDto(Guid Id, List<DescribeWord> Words);
public record DescribeRequest(int Index, string Text, bool Spoken = false);
public record DescribeResultDto(bool Rejected, string? ForbiddenWord, string? Guess, bool Found, int AttemptsLeft, List<Correction> Corrections,
    string Original, string Corrected, bool Spoken);
public record StoryStartRequest(int Starter);
public record StoryRoundDto(Guid Id, string Opening, int Turns);
public record StoryRequest(string Text, bool Spoken = false);
public record StoryResultDto(List<Correction> Corrections, string? Natural, string Next, bool Done, int TurnsLeft,
    string Original, string Corrected, bool Spoken);

/// <summary>Qui suis-je ?, Fais-moi deviner et Histoire à deux voix.</summary>
public partial class GamesController
{
    // ---------- Qui suis-je ? (le mot secret reste sur le serveur) ----------

    [HttpPost("whoami")]
    [EnableRateLimiting("ai")]
    public async Task<ActionResult<WhoAmIRoundDto>> StartWhoAmI(CancellationToken ct)
    {
        var (user, error) = await ReadyForAiGame(ct);
        if (error is not null) return error;
        WhoAmISecret? secret = null;
        try
        {
            for (var attempt = 0; attempt < 2 && secret is null; attempt++)
            {
                var s = Parse<WhoAmISecret>(await ai.GenerateAsync(WordGames.WhoAmISystem, Games.LevelRequest(user!, user!.TargetLanguage!), WordGames.WhoAmISchema, 600, ct));
                // Mot secret et indices dans la langue apprise.
                if (s is { Word.Length: > 0 and <= 40 } && !string.IsNullOrWhiteSpace(s.Category) && LanguageGuard.IsInTarget(s.Word, user!.TargetLanguage!))
                    secret = s with { Hints = (s.Hints ?? []).Where(h => !h.Contains(s.Word, StringComparison.OrdinalIgnoreCase)
                        && LanguageGuard.IsInTarget(h, user!.TargetLanguage!)).Take(3).ToList() };
            }
        }
        catch (CoachAiException ex) { return StatusCode(503, new { message = ex.Message }); }
        if (secret is null) return StatusCode(503, new { message = "Le service est indisponible pour le moment." });

        var round = await Save(user!, WordGames.WhoAmI, new WhoAmIState(secret, [], 0, false, false), ct);
        return new WhoAmIRoundDto(round.Id, secret.Category, WordGames.MaxQuestions);
    }

    [HttpPost("whoami/{id:guid}/ask")]
    [EnableRateLimiting("ai")]
    public async Task<ActionResult<AskResultDto>> Ask(Guid id, AskRequest req, CancellationToken ct)
    {
        var user = await CurrentUser(ct);
        var round = await Round(id, WordGames.WhoAmI, ct);
        if (user is null || round is null) return NotFound();
        var state = JsonSerializer.Deserialize<WhoAmIState>(round.StateJson, Games.Json)!;
        if (state.Over || round.FinishedAt is not null) return BadRequest(new { message = "Cette partie est terminée." });
        var text = (req.Text ?? "").Trim();
        if (text.Length is 0 or > 300) return BadRequest(new { message = "Réponse vide ou trop longue." });
        var language = LanguageGuard.Check(text, round.TargetLanguage);
        if (language.Rejected) return LanguageRejected(language);

        if (await Spend(user, CreditActions.GameTurn, ct) is { } noCredits) return noCredits;
        WhoAmIVerdict? v;
        try { v = Parse<WhoAmIVerdict>(await ai.GenerateAsync(WordGames.AskSystem, WordGames.AskRequest(user, round.TargetLanguage, state.Secret, text, req.Spoken), WordGames.AskSchema, 800, ct)); }
        catch (CoachAiException ex) { return StatusCode(503, new { message = ex.Message }); }
        if (v is null) return StatusCode(503, new { message = "Réponse invalide, réessaie." });
        language = LanguageGuard.WithModelOpinion(language, text, v.Language, v.ForeignWords);
        if (language.Rejected) return await LanguageRejectedAfterModel(language);

        // Une proposition qui nomme le mot secret compte comme trouvée, même si le modèle hésite.
        // « C'est un parapluie ? » est une proposition même si le modèle la range parmi les questions.
        var named = WordGames.NamesSecret(text, state.Secret.Word);
        var solved = named || (v.Correct && (v.Kind == "guess" || v.Answer == "yes"));
        var guess = solved || v.Kind == "guess";
        var answer = guess ? (solved ? "yes" : "no") : v.Answer is "yes" or "no" or "sometimes" ? v.Answer : "unclear";
        var corrections = Corrections.Clean(text, v.Corrections ?? [], user.Level);
        var turns = state.Turns.Append(new WhoAmITurn(text, guess ? "guess" : "question", answer, corrections, req.Spoken)).ToList();
        var over = solved || turns.Count >= WordGames.MaxQuestions;
        state = state with { Turns = turns, Solved = solved, Over = over };
        round.StateJson = JsonSerializer.Serialize(state, Games.Json);
        await db.SaveChangesAsync(ct);

        return new AskResultDto(guess ? "guess" : "question", answer, solved, over, corrections,
            WordGames.MaxQuestions - turns.Count, over ? state.Secret.Word : null, text, Corrections.Apply(text, corrections), req.Spoken);
    }

    [HttpPost("whoami/{id:guid}/hint")]
    public async Task<ActionResult<HintDto>> Hint(Guid id, CancellationToken ct)
    {
        var round = await Round(id, WordGames.WhoAmI, ct);
        if (round is null) return NotFound();
        var state = JsonSerializer.Deserialize<WhoAmIState>(round.StateJson, Games.Json)!;
        if (state.Over || state.HintsUsed >= state.Secret.Hints.Count) return BadRequest(new { message = "Plus d'indice disponible." });
        var hint = state.Secret.Hints[state.HintsUsed];
        state = state with { HintsUsed = state.HintsUsed + 1 };
        round.StateJson = JsonSerializer.Serialize(state, Games.Json);
        await db.SaveChangesAsync(ct);
        return new HintDto(hint, state.Secret.Hints.Count - state.HintsUsed);
    }

    [HttpPost("whoami/{id:guid}/giveup")]
    public async Task<ActionResult<AskResultDto>> GiveUp(Guid id, CancellationToken ct)
    {
        var round = await Round(id, WordGames.WhoAmI, ct);
        if (round is null) return NotFound();
        var state = JsonSerializer.Deserialize<WhoAmIState>(round.StateJson, Games.Json)! with { Over = true };
        round.StateJson = JsonSerializer.Serialize(state, Games.Json);
        await db.SaveChangesAsync(ct);
        return new AskResultDto("giveup", "no", state.Solved, true, [], 0, state.Secret.Word, "", "", false);
    }

    // ---------- Fais-moi deviner ----------

    [HttpPost("describe")]
    [EnableRateLimiting("ai")]
    public async Task<ActionResult<DescribeRoundDto>> StartDescribe(CancellationToken ct)
    {
        var (user, error) = await ReadyForAiGame(ct);
        if (error is not null) return error;
        List<DescribeWord>? words = null;
        try
        {
            for (var attempt = 0; attempt < 2 && words is null; attempt++)
                words = WordGames.ValidateDescribe(Parse<DescribeWrapper>(await ai.GenerateAsync(
                    WordGames.DescribeSystem, Games.LevelRequest(user!, user!.TargetLanguage!), WordGames.DescribeSchema, 1000, ct))?.Words, user!.TargetLanguage);
        }
        catch (CoachAiException ex) { return StatusCode(503, new { message = ex.Message }); }
        if (words is null) return StatusCode(503, new { message = "Le service est indisponible pour le moment." });

        var round = await Save(user!, WordGames.Describe, new DescribeState(words, []), ct);
        return new DescribeRoundDto(round.Id, words);
    }

    /// <summary>Une description : refusée si elle contient le mot ou un mot interdit (vérifié ici), sinon le modèle devine.</summary>
    [HttpPost("describe/{id:guid}/attempt")]
    [EnableRateLimiting("ai")]
    public async Task<ActionResult<DescribeResultDto>> Attempt(Guid id, DescribeRequest req, CancellationToken ct)
    {
        var user = await CurrentUser(ct);
        var round = await Round(id, WordGames.Describe, ct);
        if (user is null || round is null) return NotFound();
        var state = JsonSerializer.Deserialize<DescribeState>(round.StateJson, Games.Json)!;
        if (round.FinishedAt is not null) return BadRequest(new { message = "Cette partie est terminée." });
        if (req.Index < 0 || req.Index >= state.Words.Count) return BadRequest(new { message = "Question introuvable." });
        var text = (req.Text ?? "").Trim();
        if (text.Length is 0 or > 400) return BadRequest(new { message = "Réponse vide ou trop longue." });

        var word = state.Words[req.Index];
        var previous = state.Attempts.Where(a => a.Index == req.Index).ToList();
        if (previous.Any(a => a.Found) || previous.Count >= WordGames.DescribeAttempts)
            return BadRequest(new { message = "Cette partie est terminée." });
        // Langue d'abord : une description dans une autre langue ne compte pas comme essai.
        var language = LanguageGuard.Check(text, round.TargetLanguage);
        if (language.Rejected) return LanguageRejected(language);
        if (WordGames.ForbiddenUsed(text, word) is { } banned)
            return new DescribeResultDto(true, banned, null, false, WordGames.DescribeAttempts - previous.Count, [], text, text, req.Spoken);

        if (await Spend(user, CreditActions.GameTurn, ct) is { } noCredits) return noCredits;
        DescribeGuess? g;
        try
        {
            g = Parse<DescribeGuess>(await ai.GenerateAsync(WordGames.GuessSystem,
                WordGames.GuessRequest(user, round.TargetLanguage, previous.Select(a => a.Text).Append(text), previous.Select(a => a.Guess), req.Spoken),
                WordGames.GuessSchema, 800, ct));
        }
        catch (CoachAiException ex) { return StatusCode(503, new { message = ex.Message }); }
        if (g is null) return StatusCode(503, new { message = "Réponse invalide, réessaie." });
        language = LanguageGuard.WithModelOpinion(language, text, g.Language, g.ForeignWords);
        if (language.Rejected) return await LanguageRejectedAfterModel(language);

        var found = WordGames.SameWord(g.Guess ?? "", word.Word);
        var corrections = Corrections.Clean(text, g.Corrections ?? [], user.Level);
        state = state with { Attempts = [.. state.Attempts, new DescribeAttempt(req.Index, text, (g.Guess ?? "").Trim(), found, corrections, req.Spoken)] };
        round.StateJson = JsonSerializer.Serialize(state, Games.Json);
        await db.SaveChangesAsync(ct);
        return new DescribeResultDto(false, null, (g.Guess ?? "").Trim(), found, WordGames.DescribeAttempts - previous.Count - 1, corrections,
            text, Corrections.Apply(text, corrections), req.Spoken);
    }

    // ---------- Histoire à deux voix ----------

    [HttpPost("story")]
    [EnableRateLimiting("ai")]
    public async Task<ActionResult<StoryRoundDto>> StartStory(StoryStartRequest req, CancellationToken ct)
    {
        // Vérifié avant de dépenser le crédit de la partie.
        if (req.Starter < 0 || req.Starter >= WordGames.Starters.Length) return BadRequest(new { message = "Question introuvable." });
        var (user, error) = await ReadyForAiGame(ct);
        if (error is not null) return error;

        var state = new StoryState(req.Starter, []);
        StoryTurn? t = null;
        try
        {
            // La première phrase doit être dans la langue apprise : un second essai sinon.
            for (var attempt = 0; attempt < 2 && (t is null || !LanguageGuard.IsInTarget(t.Next, user!.TargetLanguage!)); attempt++)
                t = Parse<StoryTurn>(await ai.GenerateAsync(WordGames.StorySystem, WordGames.StoryRequest(user!, user!.TargetLanguage!, state, null, false), WordGames.StorySchema, 600, ct));
        }
        catch (CoachAiException ex) { return StatusCode(503, new { message = ex.Message }); }
        if (string.IsNullOrWhiteSpace(t?.Next) || !LanguageGuard.IsInTarget(t.Next, user!.TargetLanguage!))
            return StatusCode(503, new { message = "Le service est indisponible pour le moment." });

        state = state with { Lines = [new StoryLine("ai", t.Next.Trim(), [], null)] };
        var round = await Save(user!, WordGames.Story, state, ct);
        return new StoryRoundDto(round.Id, t.Next.Trim(), WordGames.StoryTurns);
    }

    /// <summary>Un tour : la phrase de l'apprenant est corrigée et l'histoire continue, en un seul appel au modèle.</summary>
    [HttpPost("story/{id:guid}/turn")]
    [EnableRateLimiting("ai")]
    public async Task<ActionResult<StoryResultDto>> Turn(Guid id, StoryRequest req, CancellationToken ct)
    {
        var user = await CurrentUser(ct);
        var round = await Round(id, WordGames.Story, ct);
        if (user is null || round is null) return NotFound();
        var state = JsonSerializer.Deserialize<StoryState>(round.StateJson, Games.Json)!;
        var mine = state.Lines.Count(l => l.Who == "me");
        if (round.FinishedAt is not null || mine >= WordGames.StoryTurns) return BadRequest(new { message = "Cette partie est terminée." });
        var text = (req.Text ?? "").Trim();
        if (text.Length is 0 or > 400) return BadRequest(new { message = "Réponse vide ou trop longue." });
        var language = LanguageGuard.Check(text, round.TargetLanguage, ProperNouns(string.Join(" ", state.Lines.Select(l => l.Text))));
        if (language.Rejected) return LanguageRejected(language);

        if (await Spend(user, CreditActions.GameTurn, ct) is { } noCredits) return noCredits;
        var end = mine + 1 >= WordGames.StoryTurns;
        StoryTurn? t;
        try { t = Parse<StoryTurn>(await ai.GenerateAsync(WordGames.StorySystem, WordGames.StoryRequest(user, round.TargetLanguage, state, text, end, req.Spoken), WordGames.StorySchema, 1200, ct)); }
        catch (CoachAiException ex) { return StatusCode(503, new { message = ex.Message }); }
        if (string.IsNullOrWhiteSpace(t?.Next)) return StatusCode(503, new { message = "Réponse invalide, réessaie." });
        language = LanguageGuard.WithModelOpinion(language, text, t.Language, t.ForeignWords,
            ProperNouns(string.Join(" ", state.Lines.Select(l => l.Text))));
        if (language.Rejected) return await LanguageRejectedAfterModel(language);
        // La suite de l'histoire doit rester dans la langue apprise.
        if (!LanguageGuard.IsInTarget(t.Next, round.TargetLanguage))
            return StatusCode(503, new { message = "Réponse invalide, réessaie." });

        var corrections = Corrections.Clean(text, t.Corrections ?? [], user.Level);
        var natural = Corrections.CleanNatural(text, t.Natural, corrections);
        state = state with { Lines = [.. state.Lines, new StoryLine("me", text, corrections, natural, req.Spoken), new StoryLine("ai", t.Next.Trim(), [], null)] };
        round.StateJson = JsonSerializer.Serialize(state, Games.Json);
        await db.SaveChangesAsync(ct);
        return new StoryResultDto(corrections, natural, t.Next.Trim(), end, WordGames.StoryTurns - mine - 1,
            text, Corrections.Apply(text, corrections), req.Spoken);
    }

    /// <summary>Score calculé ici pour les jeux dont l'état est sur le serveur (null : score envoyé par le navigateur).</summary>
    private static int? ServerScore(string game, GameRound round) => game switch
    {
        WordGames.WhoAmI => WordGames.WhoAmIScore(JsonSerializer.Deserialize<WhoAmIState>(round.StateJson, Games.Json)!),
        WordGames.Describe => WordGames.DescribeScore(JsonSerializer.Deserialize<DescribeState>(round.StateJson, Games.Json)!),
        WordGames.Story => WordGames.StoryScore(JsonSerializer.Deserialize<StoryState>(round.StateJson, Games.Json)!),
        _ => null,
    };

    private record DescribeWrapper(List<DescribeWord>? Words);
}
