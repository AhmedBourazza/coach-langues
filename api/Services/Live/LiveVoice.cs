namespace CoachLangues.Api.Services.Live;

/// <summary>Paramètres d'un appel vocal : consignes du partenaire de scène, voix, silence toléré avant de répondre,
/// et langue de la scène (transcription et voix du pipeline).</summary>
public record LiveSetup(string SystemInstruction, string Voice, int SilenceMs = 800, string Language = "en")
{
    /// <summary>Plus le niveau est bas, plus le partenaire laisse de temps pour chercher ses mots.</summary>
    public static int SilenceFor(CoachLangues.Api.Data.CefrLevel level) => level switch
    {
        CoachLangues.Api.Data.CefrLevel.A1 => 1500,
        CoachLangues.Api.Data.CefrLevel.A2 => 1200,
        CoachLangues.Api.Data.CefrLevel.B1 => 1000,
        CoachLangues.Api.Data.CefrLevel.B2 => 800,
        _ => 600,
    };
}

/// <summary>Événements renvoyés par le modèle vocal pendant un appel.</summary>
public abstract record LiveEvent;
/// <summary>Voix du partenaire : PCM 16 bits mono, 24 kHz.</summary>
public sealed record LiveAudio(byte[] Pcm24k) : LiveEvent;
/// <summary>Transcription (partielle) de ce que dit l'apprenant.</summary>
public sealed record LiveInputTranscript(string Text) : LiveEvent;
/// <summary>Transcription (partielle) de ce que dit le partenaire.</summary>
public sealed record LiveOutputTranscript(string Text) : LiveEvent;
/// <summary>Phrase du partenaire sans voix du serveur (aucune voix disponible) : le navigateur la lit lui-même.</summary>
public sealed record LiveSay(string Text, string Language) : LiveEvent;
/// <summary>Le partenaire a fini sa réplique.</summary>
public sealed record LiveTurnComplete : LiveEvent;
/// <summary>Le partenaire a pris la parole : il prépare sa réplique, rien n'est encore dit.</summary>
public sealed record LiveThinking : LiveEvent;
/// <summary>
/// Le partenaire rend la parole : sa réplique est entièrement envoyée (elle peut encore être en lecture chez
/// l'apprenant), ou il n'avait rien à répondre (bruit), ou l'apprenant a repris avant qu'il ne parle.
/// </summary>
public sealed record LiveListening : LiveEvent;
/// <summary>L'apprenant a coupé la parole : la voix en cours doit s'arrêter.</summary>
public sealed record LiveInterrupted : LiveEvent;
/// <summary>Compteurs de tokens renvoyés par le modèle (pour mesurer le coût réel).</summary>
public sealed record LiveUsage(int PromptTokens, int ResponseTokens, int AudioPromptTokens, int AudioResponseTokens) : LiveEvent;
/// <summary>Le service va bientôt fermer la connexion.</summary>
public sealed record LiveGoAway : LiveEvent;

/// <summary>Un appel ouvert avec le modèle vocal.</summary>
public interface ILiveVoiceSession : IAsyncDisposable
{
    /// <summary>Envoie un morceau de micro : PCM 16 bits mono, 16 kHz.</summary>
    Task SendAudioAsync(ReadOnlyMemory<byte> pcm16k, CancellationToken ct);

    /// <summary>Envoie une consigne écrite qui déclenche une réplique (ex. : le partenaire parle en premier).</summary>
    Task SendTextAsync(string text, CancellationToken ct);

    IAsyncEnumerable<LiveEvent> ReadEventsAsync(CancellationToken ct);
}

/// <summary>Ouvre des appels avec un modèle vocal temps réel (Gemini Live ; remplacé par un faux dans les tests).</summary>
public interface ILiveVoiceClient
{
    Task<ILiveVoiceSession> ConnectAsync(LiveSetup setup, CancellationToken ct);
}
