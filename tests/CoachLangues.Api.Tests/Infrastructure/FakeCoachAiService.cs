using CoachLangues.Api.Data;
using CoachLangues.Api.Services;

namespace CoachLangues.Api.Tests.Infrastructure;

/// <summary>
/// Remplace Gemini dans les tests : réponses fixes, gratuites et toujours identiques.
/// - Toute réplique contenant « I want eat » reçoit la correction « I want to eat ».
/// - Chaque tour propose le mot « menu » (pour tester l'absence de doublon) et un mot propre au tour.
/// </summary>
public sealed class FakeCoachAiService : ICoachAiService
{
    public const string WrongFragment = "I want eat";
    public const string FixedFragment = "I want to eat";

    public Task<CoachTurn> NextTurnAsync(ConversationSession session, User user, IReadOnlyList<ChatMessage> history, CancellationToken ct = default)
    {
        CoachPrompt.EnsureEndsWithLearner(history);
        var turn = history.Count(m => m.Role == ChatRole.User);
        var last = history.LastOrDefault()?.Content ?? "";

        var corrections = new List<Correction>(); // corrections : moteur séparé (CheckLineAsync)
        var words = new List<NewWord>
        {
            new("menu", "carte", "Here is the menu."),
            new($"word{turn}", $"mot{turn}", null),
        };
        return Task.FromResult(new CoachTurn($"Réplique {turn} du rôle {session.Scenario.Slug} (niveau {user.Level}).", corrections, words));
    }

    /// <summary>Jeux : 6 phrases à traduire (référence « I am hungry »), 3 textes avec 3 fautes, juge déterministe.</summary>
    public Task<string> GenerateAsync(string system, string request, string schema, int maxTokens, CancellationToken ct = default)
    {
        if (system == Games.InterpreterSystem)
            return Task.FromResult("""{"items":[""" + string.Join(",", Enumerable.Range(1, 6).Select(i =>
                $$"""{"context":"Au café {{i}}","source":"J'ai faim","reference":"I am hungry"}""")) + "]}");
        if (system == Games.DetectiveSystem)
            return Task.FromResult("""{"texts":[""" + string.Join(",", Enumerable.Range(1, 3).Select(i =>
                $$"""{"title":"Message {{i}}","correctText":"Yesterday I went to the shop and bought two apples.","errors":[{"right":"went","wrong":"go","explanation":"passé"},{"right":"bought","wrong":"buyed","explanation":"irrégulier"},{"right":"apples","wrong":"apple","explanation":"pluriel"},{"right":"absent","wrong":"x","explanation":"rejeté"}]}""")) + "]}");
        if (system == Games.JudgeSystem)
            return Task.FromResult(request.Contains("LEARNER'S TRANSLATION: I am hungry")
                ? """{"meaning":"correct","meaningNote":"","corrections":[],"natural":""}"""
                : request.Contains("LEARNER'S TRANSLATION: I hungry")
                    ? """{"meaning":"correct","meaningNote":"","corrections":[{"original":"I hungry","corrected":"I am hungry","kind":"error","category":"missing-word","explanation":"Il manque « am »."}],"natural":""}"""
                    : """{"meaning":"wrong","meaningNote":"Ce n'est pas le même sens.","corrections":[],"natural":"I am hungry."}""");
        return Task.FromResult("{}");
    }

    public const string NaturalLine = "I'd like to eat a pizza, please.";

    public Task<LineCheck> CheckLineAsync(ConversationSession session, User user, string? partnerLine, string line, bool spoken, CancellationToken ct = default) =>
        Task.FromResult(line.Contains(WrongFragment, StringComparison.OrdinalIgnoreCase)
            ? new LineCheck([new(WrongFragment, FixedFragment, "Ajoute « to » après « want ».")], NaturalLine)
            : new LineCheck([], null));

    public Task<SessionFeedback> SummarizeAsync(ConversationSession session, User user, IReadOnlyList<ChatMessage> history, CancellationToken ct = default) =>
        Task.FromResult(new SessionFeedback(
            82, "Bonne scène.", ["Tu as été clair."],
            [new RecurringError("Want + to", "I want eat → I want to eat", "Want to + verbe.")],
            "Rejoue la scène."));

    public Task<string> TranscribeAsync(byte[] audio, string mimeType, string language, CancellationToken ct = default) =>
        Task.FromResult($"transcription {audio.Length} octets ({language})");
}
