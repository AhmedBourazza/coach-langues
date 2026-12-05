using System.Text.Json;
using CoachLangues.Api.Data;
using CoachLangues.Api.Services;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.EntityFrameworkCore;

namespace CoachLangues.Api.Controllers;

/// <summary>Message envoyé au navigateur : la transcription sert à la voix ; les bonnes réponses restent sur le serveur.</summary>
public record VoicemailMessageDto(string Caller, string Transcript, List<VoicemailQuestionDto> Questions, string? KeyPhrase, string? KeyTranslation);
public record VoicemailQuestionDto(string Question, List<string> Options);
public record VoicemailRoundDto(Guid Id, string Language, List<VoicemailMessageDto> Messages);
public record VoicemailAnswerRequest(int Message, int Question, int Choice);
public record VoicemailAnswerDto(bool Correct, int Answer, string Evidence);

public partial class GamesController
{
    // ---------- Messagerie (compréhension orale) ----------

    [HttpPost("voicemail")]
    [EnableRateLimiting("ai")]
    public async Task<ActionResult<VoicemailRoundDto>> StartVoicemail(CancellationToken ct)
    {
        var (user, error) = await ReadyForAiGame(ct);
        if (error is not null) return error;

        (List<VoicemailMessage> Content, Guid? ContentId)? picked;
        try
        {
            picked = await pool.GetAsync(db, Voicemail.Game, user!, async () =>
            {
                List<VoicemailMessage>? messages = null;
                for (var attempt = 0; attempt < 2 && messages is null; attempt++)
                {
                    var json = await ai.GenerateAsync(Voicemail.System, Games.LevelRequest(user!, user!.TargetLanguage!), Voicemail.Schema, 4000, ct);
                    messages = Voicemail.Validate(Parse<MessagesWrapper>(json)?.Messages, user!.TargetLanguage);
                }
                return messages;
            }, ct, messages => Voicemail.StillValid(messages, user!.TargetLanguage!));
        }
        catch (CoachAiException ex) { return StatusCode(503, new { message = ex.Message }); }
        if (picked is not { } p) return StatusCode(503, new { message = "Le service est indisponible pour le moment." });

        var round = await Save(user!, Voicemail.Game, new VoicemailState(p.Content, []), ct, p.ContentId);
        return new VoicemailRoundDto(round.Id, user!.TargetLanguage!, p.Content.Select(m => new VoicemailMessageDto(m.Caller, m.Transcript,
            m.Questions.Select(q => new VoicemailQuestionDto(q.Question, q.Options)).ToList(), m.KeyPhrase, m.KeyTranslation)).ToList());
    }

    /// <summary>Note une réponse (sans modèle). Une seule réponse par question : la redemander renvoie la première.</summary>
    [HttpPost("voicemail/{id:guid}/answer")]
    public async Task<ActionResult<VoicemailAnswerDto>> AnswerVoicemail(Guid id, VoicemailAnswerRequest req, CancellationToken ct)
    {
        var round = await Round(id, Voicemail.Game, ct);
        if (round is null) return NotFound();
        if (round.FinishedAt is not null) return BadRequest(new { message = "Cette partie est terminée." });
        var state = JsonSerializer.Deserialize<VoicemailState>(round.StateJson, Games.Json)!;
        if (req.Message < 0 || req.Message >= state.Messages.Count || req.Question < 0
            || req.Question >= state.Messages[req.Message].Questions.Count || req.Choice is < 0 or > 2)
            return BadRequest(new { message = "Question introuvable." });

        var question = state.Messages[req.Message].Questions[req.Question];
        if (state.Answers.FirstOrDefault(a => a.Message == req.Message && a.Question == req.Question) is { } done)
            return new VoicemailAnswerDto(done.Correct, question.Answer, question.Evidence);

        var answer = new VoicemailAnswer(req.Message, req.Question, req.Choice, req.Choice == question.Answer);
        round.StateJson = JsonSerializer.Serialize(state with { Answers = [.. state.Answers, answer] }, Games.Json);
        await db.SaveChangesAsync(ct);
        return new VoicemailAnswerDto(answer.Correct, question.Answer, question.Evidence);
    }

    /// <summary>Expressions des messages mal compris : ajoutées au carnet (3 au plus, sans doublon).</summary>
    private async Task SaveMissedExpressions(User user, string language, VoicemailState state, CancellationToken ct)
    {
        var missed = Voicemail.Missed(state).Where(m => m.KeyPhrase is not null && m.KeyTranslation is not null)
            .DistinctBy(m => m.KeyPhrase!.ToLowerInvariant()).Take(3).ToList();
        if (missed.Count == 0) return;
        var known = await db.Vocabulary.Where(v => v.UserId == user.Id && v.Language == language).Select(v => v.Term.ToLower()).ToListAsync(ct);
        foreach (var m in missed.Where(m => m.KeyPhrase!.Length <= AppDbContext.TermMaxLength && !known.Contains(m.KeyPhrase!.ToLowerInvariant())))
            db.Vocabulary.Add(new VocabularyItem
            {
                UserId = user.Id, Language = language, Term = m.KeyPhrase!,
                Translation = m.KeyTranslation!.Length > AppDbContext.TranslationMaxLength ? m.KeyTranslation[..AppDbContext.TranslationMaxLength] : m.KeyTranslation,
                Example = Voicemail.SentenceWith(m.Transcript, m.KeyPhrase!) is { Length: <= AppDbContext.TranslationMaxLength } sentence ? sentence : null,
            });
    }

    private record MessagesWrapper(List<VoicemailMessage>? Messages);
}
