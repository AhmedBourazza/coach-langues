namespace CoachLangues.Api.Services.Exams;

/// <summary>Une annonce d'examen : son numéro, si elle est lue à voix haute (Listening) ou seulement imprimée (Reading).</summary>
public record ExamDirection(int Number, bool Spoken, string Text);

/// <summary>
/// Annonces faites avant chaque partie, comme le jour de l'examen : au Listening, le surveillant (voix enregistrée) annonce
/// la section puis chaque partie ; au Reading, les consignes sont imprimées en tête de chaque partie.
/// [ETS] Le guide du candidat décrit ce déroulement, mais le texte officiel des consignes est protégé : ces annonces sont
/// écrites pour l'application, avec la même structure et les mêmes informations, jamais recopiées.
/// Numéros : 0 début du Listening, 1 à 7 les parties, 8 fin du Listening, 9 début du Reading (chronométré, {minutes}),
/// 10 début du Reading sans chrono.
/// </summary>
public static class ExamDirections
{
    /// <summary>Identifiant réservé dans l'adresse de l'audio (/audio/directions/{numéro}).</summary>
    public const string ItemId = "directions";

    /// <summary>Le surveillant : toujours la même voix, comme l'enregistrement officiel.</summary>
    public const string Voice = "us-m";

    public const int ListeningStart = 0, ListeningEnd = 8, ReadingTimed = 9, ReadingUntimed = 10;

    public static readonly IReadOnlyList<ExamDirection> All =
    [
        new(ListeningStart, true,
            "Listening section. This section checks how well you understand spoken English. It is divided into four parts, " +
            "and each part begins with its own instructions. Everything you hear is played only once. Record each answer " +
            "on your answer sheet."),
        new(1, true,
            "Part one. In this part, you will look at a photograph and hear four short statements about it. Choose the " +
            "statement that best matches what you see. The statements are not printed, and you will hear them only once."),
        new(2, true,
            "Part two. In this part, you will hear a question or a remark, followed by three possible responses. Choose the " +
            "most appropriate response. Nothing is printed, and each response is spoken only once."),
        new(3, true,
            "Part three. In this part, you will hear short conversations between two or more people. Each conversation is " +
            "followed by three questions, which are printed and also read aloud. Choose the best answer to each question. " +
            "The conversations are not printed, and you will hear them only once."),
        new(4, true,
            "Part four. In this part, you will hear short talks, each given by a single speaker. Each talk is followed by " +
            "three questions, which are printed and also read aloud. Choose the best answer to each question. The talks are " +
            "not printed, and you will hear them only once."),
        new(5, false,
            "Part five. In each sentence, a word or phrase is missing. Four options are given below the sentence. Choose the " +
            "one that best completes it."),
        new(6, false,
            "Part six. Read the texts that follow. In each text, a word, a phrase or a whole sentence is missing in several " +
            "places. Four options are given for each gap. Choose the one that best completes the text."),
        new(7, false,
            "Part seven. In this part, you will read a selection of texts, such as e-mails, notices, articles and online " +
            "chats. Some questions refer to a single text, others to two or three related texts. Choose the best answer to " +
            "each question."),
        new(ListeningEnd, true,
            "This is the end of the Listening section. Go on to the Reading section, which begins with Part five."),
        new(ReadingTimed, false,
            "Reading section. You will read different kinds of texts and answer questions about them. The whole section " +
            "lasts {minutes} minutes and has three parts. You may answer the questions in any order and return to any of " +
            "them until time is up."),
        new(ReadingUntimed, false,
            "Reading section. You will read different kinds of texts and answer questions about them. The section has three " +
            "parts. You may answer the questions in any order and return to any of them before you hand in your answers."),
    ];

    /// <summary>Passage lu d'une annonce parlée (null : numéro inconnu ou annonce seulement imprimée).</summary>
    public static AudioSegment? Audio(int number) =>
        All.FirstOrDefault(d => d.Number == number) is { Spoken: true } d ? new AudioSegment(Voice, d.Text) : null;
}
