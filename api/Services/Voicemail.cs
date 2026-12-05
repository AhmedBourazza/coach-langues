namespace CoachLangues.Api.Services;

// ---------- Messagerie (compréhension orale) ----------

/// <summary>Question sur un message : posée dans la langue maternelle, 3 choix, « Evidence » = passage du message qui donne la réponse.</summary>
public record VoicemailQuestion(string Question, List<string> Options, int Answer, string Evidence);
/// <summary>Message vocal : qui appelle, ce qui est dit (lu à voix haute, langue apprise), questions, expression à retenir.</summary>
public record VoicemailMessage(string Caller, string Transcript, List<VoicemailQuestion> Questions, string? KeyPhrase, string? KeyTranslation);
public record VoicemailAnswer(int Message, int Question, int Choice, bool Correct);
public record VoicemailState(List<VoicemailMessage> Messages, List<VoicemailAnswer> Answers);

/// <summary>
/// Messagerie : l'apprenant écoute des messages vocaux réalistes dans la langue apprise (lus par la voix du site), puis
/// répond à des questions de compréhension. Les bonnes réponses restent sur le serveur, qui note chaque réponse et
/// calcule le score. Les expressions des messages mal compris rejoignent le carnet.
/// </summary>
public static class Voicemail
{
    public const string Game = "voicemail";
    public const int Messages = 3;

    public const string System = """
        You create a LISTENING game for a language learner: they receive voicemail messages on their phone, in the TARGET
        language, listen to them (a voice reads them aloud), then answer questions to show they understood.
        Produce 3 voicemails from 3 DIFFERENT callers and situations (a friend changing plans, the landlord, a doctor's office,
        a colleague, a delivery, a school, a restaurant, a neighbour…).
        - "caller": who calls, in the learner's NATIVE language, max 6 words (e.g. "Léa, ta voisine").
        - "transcript": the message exactly as spoken, ENTIRELY in the TARGET language (no word of any other language,
          numbers and times written in words or the target-language way), natural spoken style: greeting, reason, concrete
          details (day, time, place, number, thing to bring or do), a request, goodbye. Length adapted to the CEFR level:
          A1 25-35 words, A2 35-50, B1 50-65, B2 and C1 60-75 words, never more than 380 characters.
        - "questions": exactly 3 questions in the learner's NATIVE language about the KEY information (who, what, when,
          where, what the learner must do). Each has exactly 3 short "options" in the NATIVE language: one correct, two
          plausible but wrong (another detail of the message, or something close). "answer": index (0-2) of the correct
          option. "evidence": the exact words of the transcript that give the answer (copied character for character).
        - "keyPhrase": one useful expression of the transcript (2-6 words, copied exactly) and "keyTranslation": its meaning
          in the NATIVE language.
        Answer with JSON only: {"messages": [...]}.
        """;

    public const string Schema = """
        { "type": "object", "additionalProperties": false, "required": ["messages"],
          "properties": { "messages": { "type": "array", "items": { "type": "object", "additionalProperties": false,
            "required": ["caller", "transcript", "questions", "keyPhrase", "keyTranslation"],
            "properties": { "caller": { "type": "string" }, "transcript": { "type": "string" },
              "keyPhrase": { "type": "string" }, "keyTranslation": { "type": "string" },
              "questions": { "type": "array", "items": { "type": "object", "additionalProperties": false,
                "required": ["question", "options", "answer", "evidence"],
                "properties": { "question": { "type": "string" }, "options": { "type": "array", "items": { "type": "string" } },
                  "answer": { "type": "integer" }, "evidence": { "type": "string" } } } } } } } } }
        """;

    /// <summary>
    /// Messages jouables : transcription dans la langue apprise et assez courte pour la voix, 2 ou 3 questions à 3 choix
    /// distincts. Les choix sont mélangés (le modèle met souvent la bonne réponse en premier). Un passage « evidence » ou
    /// une expression absents du message sont abandonnés. Il faut 3 messages.
    /// </summary>
    public static List<VoicemailMessage>? Validate(List<VoicemailMessage>? messages, string? target = null, Random? random = null)
    {
        random ??= Random.Shared;
        var kept = new List<VoicemailMessage>();
        foreach (var m in messages ?? [])
        {
            var transcript = (m.Transcript ?? "").Trim();
            if (transcript.Length is < 20 or > SpeechSynthesizer.MaxChars || string.IsNullOrWhiteSpace(m.Caller)) continue;
            if (target is not null && !LanguageGuard.IsInTarget(transcript, target)) continue;

            var questions = new List<VoicemailQuestion>();
            foreach (var q in m.Questions ?? [])
            {
                var options = (q.Options ?? []).Select(o => (o ?? "").Trim()).ToList();
                if (string.IsNullOrWhiteSpace(q.Question) || options.Count != 3 || options.Any(o => o.Length is 0 or > 120)
                    || options.Distinct(StringComparer.OrdinalIgnoreCase).Count() != 3 || q.Answer is < 0 or > 2) continue;
                var right = options[q.Answer];
                var shuffled = options.OrderBy(_ => random.Next()).ToList();
                var evidence = (q.Evidence ?? "").Trim();
                if (!transcript.Contains(evidence, StringComparison.OrdinalIgnoreCase)) evidence = "";
                questions.Add(new VoicemailQuestion(q.Question.Trim(), shuffled, shuffled.IndexOf(right), evidence));
            }
            if (questions.Count < 2) continue;

            var key = (m.KeyPhrase ?? "").Trim();
            var keyOk = key.Length is > 0 and <= 80 && transcript.Contains(key, StringComparison.OrdinalIgnoreCase)
                        && !string.IsNullOrWhiteSpace(m.KeyTranslation);
            kept.Add(new VoicemailMessage(m.Caller.Trim(), transcript, questions.Take(3).ToList(),
                keyOk ? key : null, keyOk ? m.KeyTranslation!.Trim() : null));
        }
        return kept.Count >= Messages ? kept.Take(Messages).ToList() : null;
    }

    /// <summary>Partie en réserve encore jouable (mêmes règles, sans remélanger).</summary>
    public static bool StillValid(List<VoicemailMessage> messages, string target) =>
        messages.Count >= Messages && messages.All(m => m.Transcript.Length <= SpeechSynthesizer.MaxChars
            && LanguageGuard.IsInTarget(m.Transcript, target) && m.Questions.Count >= 2
            && m.Questions.All(q => q.Options.Count == 3 && q.Answer is >= 0 and <= 2));

    /// <summary>Score sur 100 : part des questions bien comprises (une question sans réponse compte comme ratée).</summary>
    public static int Score(VoicemailState s)
    {
        var total = s.Messages.Sum(m => m.Questions.Count);
        return total == 0 ? 0 : (int)Math.Round(100.0 * s.Answers.Count(a => a.Correct) / total);
    }

    /// <summary>Messages dont au moins une question a été ratée (ou laissée sans réponse) : leur expression est à retravailler.</summary>
    public static IEnumerable<VoicemailMessage> Missed(VoicemailState s) =>
        s.Messages.Where((m, i) => Enumerable.Range(0, m.Questions.Count)
            .Any(q => s.Answers.FirstOrDefault(a => a.Message == i && a.Question == q) is not { Correct: true }));

    /// <summary>Phrase du message qui contient l'expression (exemple pour le carnet).</summary>
    public static string? SentenceWith(string transcript, string phrase) =>
        global::System.Text.RegularExpressions.Regex.Split(transcript, @"(?<=[.!?…])\s+")
            .FirstOrDefault(s => s.Contains(phrase, StringComparison.OrdinalIgnoreCase))?.Trim();
}
