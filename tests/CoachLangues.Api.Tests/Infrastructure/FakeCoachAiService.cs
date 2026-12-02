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

    /// <summary>Nombre de générations de leçons (pour vérifier que le contenu est gardé en base).</summary>
    public static int LessonGenerations;

    /// <summary>Unité de test : réponses du test connues (QCM : index 0 ; trous : « am »).</summary>
    public Task<LessonContent?> GenerateLessonAsync(UnitDefinition unit, string target, string native, CancellationToken ct = default)
    {
        Interlocked.Increment(ref LessonGenerations);
        var words = Enumerable.Range(1, 6).Select(i => new LessonWord($"word{i}", $"mot{i}", $"Example {i}.")).ToList();
        Exercise Choice(int n) => new("choice", $"Choisis {n}", "I ___ happy.", ["am", "is", "are"], 0, null, null, "« I am »");
        Exercise Gap(int n) => new("gap", $"Complète {n}", "I ___ Ahmed.", null, null, ["am", "'m"], null, "« I am »");
        List<Exercise> exercises =
        [
            Choice(1), Gap(1), Choice(2), Gap(2),
            new("order", "Remets dans l'ordre", null, null, null, ["I am from France"], ["France", "am", "from", "I"], "…"),
            new("translate", "Traduis", "Je suis content.", null, null, ["I am happy", "I'm happy"], null, "…"),
            new("listen", "Écris ce que tu entends", null, null, null, ["Nice to meet you"], null, "…"),
            new("choice", "Incohérent", "x", ["a", "b"], 5, null, null, "réponse hors des choix : rejeté"),
        ];
        List<Exercise> quiz = [Choice(1), Gap(1), Choice(2), Gap(2), Choice(3)];
        return Task.FromResult<LessonContent?>(new LessonContent(words, new GrammarPoint("Le verbe être", "On dit I am.", []), exercises, quiz,
            ["Dis bonjour", "Dis d'où tu viens", "Pose une question"]));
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
