using CoachLangues.Api.Data;
using CoachLangues.Api.Services;
using Microsoft.Extensions.Configuration;

namespace CoachLangues.Api.Tests.Infrastructure;

/// <summary>
/// Remplace Gemini dans les tests : réponses fixes, gratuites et toujours identiques.
/// - Toute réplique contenant « I want eat » reçoit la correction « I want to eat ».
/// - Chaque tour propose le mot « menu » (pour tester l'absence de doublon) et un mot propre au tour.
/// </summary>
public sealed class FakeCoachAiService(IConfiguration config) : ICoachAiService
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
        if (system == Games.ShadowingSystem)
            return Task.FromResult("""{"lines":[""" + string.Join(",", Enumerable.Range(1, 6).Select(i =>
                $$"""{"text":"Could I have a coffee, please?","translation":"Je peux avoir un café ? {{i}}"}""")) + "]}");
        if (system == Games.DetectiveSystem)
            return Task.FromResult("""{"texts":[""" + string.Join(",", Enumerable.Range(1, 3).Select(i =>
                $$"""{"title":"Message {{i}}","correctText":"Yesterday I went to the shop and bought two apples.","errors":[{"right":"went","wrong":"go","explanation":"passé"},{"right":"bought","wrong":"buyed","explanation":"irrégulier"},{"right":"apples","wrong":"apple","explanation":"pluriel"},{"right":"absent","wrong":"x","explanation":"rejeté"}]}""")) + "]}");
        if (system == Voicemail.System)
            return Task.FromResult("""{"messages":[""" + string.Join(",", Enumerable.Range(1, 3).Select(i =>
                $$"""{"caller":"Léa {{i}}","transcript":"Hi, it's Lea. The party is on Saturday at eight. Can you bring some bread? See you soon!","keyPhrase":"See you soon","keyTranslation":"À bientôt","questions":[{"question":"Quand ?","options":["Samedi","Dimanche","Lundi"],"answer":0,"evidence":"on Saturday"},{"question":"Quoi apporter ?","options":["Du pain","Du vin","Des fleurs"],"answer":0,"evidence":"bring some bread"},{"question":"À quelle heure ?","options":["À huit heures","À six heures","À midi"],"answer":0,"evidence":"pas dans le message"}]}""")) + "]}");
        if (system == Games.JudgeSystem)
            return Task.FromResult(request.Contains("LEARNER'S TRANSLATION: I am hungry")
                ? """{"meaning":"correct","meaningNote":"","corrections":[],"natural":""}"""
                : request.Contains("LEARNER'S TRANSLATION: I hungry")
                    ? """{"meaning":"correct","meaningNote":"","corrections":[{"original":"I hungry","corrected":"I am hungry","kind":"error","category":"missing-word","explanation":"Il manque « am »."}],"natural":""}"""
                    : """{"meaning":"wrong","meaningNote":"Ce n'est pas le même sens.","corrections":[],"natural":"I am hungry."}""");
        if (system == WordGames.WhoAmISystem)
            return Task.FromResult("""{"word":"cat","category":"C'est un animal","hints":["It says meow.","It likes milk.","A cat sleeps a lot."]}""");
        if (system == WordGames.AskSystem)
            return Task.FromResult(request.Contains("LEARNER: Is it a gato")
                ? """{"kind":"guess","answer":"no","correct":false,"corrections":[],"language":"mixed","foreignWords":["gato"]}"""
                : request.Contains("LEARNER: Is it a cat")
                ? """{"kind":"guess","answer":"yes","correct":true,"corrections":[]}"""
                : request.Contains("LEARNER: It fly?")
                    ? """{"kind":"question","answer":"no","correct":false,"corrections":[{"original":"It fly?","corrected":"Does it fly?","kind":"error","category":"question-form","explanation":"Question avec does."}]}"""
                    : """{"kind":"question","answer":"yes","correct":false,"corrections":[]}""");
        if (system == WordGames.DescribeSystem)
            return Task.FromResult("""{"words":[{"word":"umbrella","forbidden":["rain","open"],"translation":"parapluie"},{"word":"dog","forbidden":["bark","pet"],"translation":"chien"},{"word":"bread","forbidden":["bakery","eat"],"translation":"pain"},{"word":"train","forbidden":["station","rail"],"translation":"train"},{"word":"doctor","forbidden":["hospital","sick"],"translation":"médecin"}]}""");
        if (system == WordGames.GuessSystem)
            return Task.FromResult(request.Contains("stay dry") ? """{"guess":"an umbrella","corrections":[]}""" : """{"guess":"car","corrections":[]}""");
        if (system == WordGames.StorySystem)
            return Task.FromResult(request.Contains("LEARNER'S LATEST SENTENCE: I goed")
                ? """{"corrections":[{"original":"goed","corrected":"went","kind":"error","category":"verb-tense","explanation":"Passé irrégulier."}],"natural":"","next":"Suddenly, the lights went out."}"""
                : """{"corrections":[],"natural":"","next":"It was a dark and quiet night."}""");
        return Task.FromResult("{}");
    }

    public const string NaturalLine = "I'd like to eat a pizza, please.";
    /// <summary>Version dans la langue apprise d'une phrase dite dans une autre langue (consigne « LANGUAGE SWITCH »).</summary>
    public const string OtherLanguageNatural = "I feel very, very tired.";

    /// <summary>
    /// « Fake:CheckLineDelayMs » : un correcteur lent, pour tester ce qui l'attend ;
    /// « Fake:CheckLineError » : un correcteur en panne, pour tester ce qui s'affiche sans correction.
    /// </summary>
    public async Task<LineCheck> CheckLineAsync(ConversationSession session, User user, string? partnerLine, string line, bool spoken, CancellationToken ct = default)
    {
        var delay = config.GetValue("Fake:CheckLineDelayMs", 0);
        if (delay > 0) await Task.Delay(delay, ct);
        if (config.GetValue("Fake:CheckLineError", false)) throw new CoachAiException("Correcteur indisponible (test).");
        // Le vrai correcteur reçoit la consigne de changement de langue : il donne la phrase dans la langue apprise.
        if (Corrections.Request(session, user, partnerLine, line, spoken).Contains("LANGUAGE SWITCH"))
            return new LineCheck([], OtherLanguageNatural);
        return line.Contains(WrongFragment, StringComparison.OrdinalIgnoreCase)
            ? new LineCheck([new(WrongFragment, FixedFragment, "Ajoute « to » après « want ».")], NaturalLine)
            : new LineCheck([], null);
    }

    public Task<SessionFeedback> SummarizeAsync(ConversationSession session, User user, IReadOnlyList<ChatMessage> history, CancellationToken ct = default) =>
        Task.FromResult(new SessionFeedback(
            82, "Bonne scène.", ["Tu as été clair."],
            [new RecurringError("Want + to", "I want eat → I want to eat", "Want to + verbe.")],
            "Rejoue la scène."));

    public Task<string> TranscribeAsync(byte[] audio, string mimeType, string language, CancellationToken ct = default) =>
        Task.FromResult($"transcription {audio.Length} octets ({language})");
}
