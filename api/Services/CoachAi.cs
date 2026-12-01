using CoachLangues.Api.Data;

namespace CoachLangues.Api.Services;

public record Correction(string Original, string Corrected, string Explanation);
public record NewWord(string Term, string Translation, string? Example);
public record CoachTurn(string Reply, List<Correction> Corrections, List<NewWord> NewWords);

public class CoachAiException(string message, Exception? inner = null) : Exception(message, inner);

/// <summary>
/// Le "cerveau" du coach : joue le rôle du scénario, corrige l'apprenant et extrait le vocabulaire.
/// Implémenté par Gemini (par défaut) ou Claude, au choix via la config "Ai:Provider".
/// </summary>
public interface ICoachAiService
{
    /// <param name="history">Messages déjà échangés ; le dernier est celui de l'apprenant (vide au démarrage).</param>
    Task<CoachTurn> NextTurnAsync(ConversationSession session, User user, IReadOnlyList<ChatMessage> history, CancellationToken ct = default);
}

/// <summary>Prompt partagé par tous les fournisseurs d'IA.</summary>
public static class CoachPrompt
{
    public const string System = """
        You are a language-learning conversation partner inside a role-play app.

        Each conversation has a scenario (who you play), a target language the learner is practicing,
        the learner's native language, and their CEFR level. These details arrive in the first user turn.

        How to behave:
        - Stay in character and speak ONLY the target language in "reply".
        - Match the learner's level: short, simple sentences for A1-A2; richer vocabulary for B2-C1.
        - Keep each reply to 1-3 sentences and end with a question or prompt that keeps the conversation going.
        - If the learner writes in another language, answer in the target language and gently encourage them.

        Corrections ("corrections"):
        - Examine ONLY the learner's latest message. List real errors (grammar, vocabulary, spelling, register).
        - "original" is the learner's wrong fragment, "corrected" the fixed fragment,
          "explanation" one short sentence written in the learner's NATIVE language.
        - Ignore missing punctuation and capitalization. If there is no error, return an empty list.
        - On the very first turn (the scenario setup), return an empty list.

        New words ("newWords"):
        - 0-3 useful words or expressions from YOUR reply that a learner at this level may not know.
        - "term" in the target language, "translation" in the native language, "example" a short sentence in the target language.

        Answer with a JSON object only: {"reply": string, "corrections": [...], "newWords": [...]}.
        """;

    public static string Setup(ConversationSession session, User user) => $"""
        Scenario: {session.Scenario.Title}
        Your role: {session.Scenario.AiRole}
        Target language (the language you speak): {LanguageName(session.TargetLanguage)}
        Learner's native language (for explanations and translations): {LanguageName(user.NativeLanguage ?? "fr")}
        Learner's CEFR level: {user.Level}
        Learner's goal: {user.Goal ?? "general practice"}

        Start the role-play now with your opening line, in character.
        """;

    public static string LanguageName(string code) => code switch
    {
        "en" => "English",
        "fr" => "French",
        "es" => "Spanish",
        "de" => "German",
        "ar" => "Arabic",
        _ => code,
    };

    public static void EnsureEndsWithLearner(IReadOnlyList<ChatMessage> history)
    {
        if (history.Count > 0 && history[^1].Role != ChatRole.User)
            throw new CoachAiException("La conversation doit se terminer par un message de l'apprenant.");
    }

    public static CoachTurn Normalize(CoachTurn t) =>
        t with { Reply = t.Reply?.Trim() ?? "", Corrections = t.Corrections ?? [], NewWords = t.NewWords ?? [] };
}
