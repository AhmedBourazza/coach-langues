using System.Diagnostics;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading.Channels;

namespace CoachLangues.Api.Services.Live;

/// <summary>
/// Les trois moteurs d'un appel en pipeline : transcription, modèle de conversation et voix (chaînes et quotas de la
/// section « Providers »). Remplacés par des faux dans les tests.
/// </summary>
public interface ICallEngines
{
    /// <summary>Transcrit une phrase de l'apprenant (WAV 16 kHz).</summary>
    Task<string> HearAsync(byte[] wav16k, string language, string? context, CancellationToken ct);

    /// <summary>Réplique du partenaire, en texte simple, par morceaux dès qu'ils sont écrits.</summary>
    IAsyncEnumerable<string> ReplyAsync(string system, string request, CancellationToken ct);

    /// <summary>
    /// Voix d'une phrase : PCM 16 bits mono à 24 kHz, par morceaux dès qu'ils sont prêts. Aucun morceau si aucune voix
    /// n'est disponible (le navigateur lit alors la phrase).
    /// </summary>
    IAsyncEnumerable<byte[]> SpeakAsync(string text, string language, CancellationToken ct);
}

/// <summary>Moteurs réels : un contexte de services par opération (les appels durent plusieurs minutes).</summary>
public class CallEngines(IServiceScopeFactory scopes, IConfiguration config) : ICallEngines
{
    /// <summary>
    /// Transcription. Si elle tarde (pic de latence du service), une seconde demande identique part après
    /// « Calls:Pipeline:HearHedgeMs » (1,2 s par défaut) et la première réponse gagne.
    /// </summary>
    public async Task<string> HearAsync(byte[] wav16k, string language, string? context, CancellationToken ct)
    {
        using var firstCts = CancellationTokenSource.CreateLinkedTokenSource(ct);
        var first = TranscribeAsync(wav16k, language, context, firstCts.Token);
        var hedgeMs = config.GetValue("Calls:Pipeline:HearHedgeMs", 1200);
        if (hedgeMs <= 0 || await Task.WhenAny(first, Task.Delay(hedgeMs, ct)) == first) return await first;
        ct.ThrowIfCancellationRequested();

        using var secondCts = CancellationTokenSource.CreateLinkedTokenSource(ct);
        var second = TranscribeAsync(wav16k, language, context, secondCts.Token);
        var winner = await Task.WhenAny(first, second);
        if (winner.IsCompletedSuccessfully)
        {
            (winner == first ? secondCts : firstCts).Cancel();
            return winner.Result;
        }
        return await (winner == first ? second : first); // la première a échoué : on attend l'autre
    }

    private async Task<string> TranscribeAsync(byte[] wav16k, string language, string? context, CancellationToken ct)
    {
        using var scope = scopes.CreateScope();
        return await scope.ServiceProvider.GetRequiredService<SpeechTranscriber>().TranscribeAsync(wav16k, "audio/wav", language, context, ct);
    }

    public async IAsyncEnumerable<string> ReplyAsync(string system, string request,
        [System.Runtime.CompilerServices.EnumeratorCancellation] CancellationToken ct)
    {
        using var scope = scopes.CreateScope();
        var ai = scope.ServiceProvider.GetRequiredService<ICoachAiService>();
        await foreach (var chunk in ai.StreamReplyAsync(system, request, 400, ct)) yield return chunk;
    }

    public async IAsyncEnumerable<byte[]> SpeakAsync(string text, string language,
        [System.Runtime.CompilerServices.EnumeratorCancellation] CancellationToken ct)
    {
        using var scope = scopes.CreateScope();
        await foreach (var chunk in scope.ServiceProvider.GetRequiredService<SpeechSynthesizer>().SpeakStreamAsync(text, language, ct))
            yield return chunk;
    }
}

/// <summary>
/// Appel vocal en pipeline (« Providers:Call:Use = pipeline ») : la fin de parole est détectée sur le micro reçu, la
/// phrase est transcrite, le partenaire répond en flux, et chaque phrase de sa réplique est lue dès qu'elle est écrite,
/// sa voix envoyée par morceaux dès qu'ils sont prêts.
/// Anticipation : dès « Calls:Pipeline:EarlyMs » de silence (400 ms par défaut), la phrase est transcrite et la réplique
/// écrite ; rien n'est envoyé avant la fin du silence prévu par le niveau. Si l'apprenant reprend entre-temps, ce
/// travail est abandonné et sa phrase complète sera traitée.
/// Même contrat que Gemini Live : <see cref="CallRelay"/> (paiement, sous-titres, script, corrections) ne change pas.
/// Réglages : « Calls:Pipeline:MinRms », « MinSpeechMs », « MaxUtteranceMs », « EarlyMs ».
/// </summary>
public class PipelineVoiceClient(ICallEngines engines, IConfiguration config, ILogger<PipelineVoiceClient> logger) : ILiveVoiceClient
{
    public Task<ILiveVoiceSession> ConnectAsync(LiveSetup setup, CancellationToken ct)
    {
        var detector = new SpeechDetector(
            setup.SilenceMs,
            config.GetValue("Calls:Pipeline:MinRms", 650.0),
            config.GetValue("Calls:Pipeline:MinSpeechMs", 250),
            config.GetValue("Calls:Pipeline:MaxUtteranceMs", 30_000),
            config.GetValue("Calls:Pipeline:EarlyMs", 400));
        return Task.FromResult<ILiveVoiceSession>(new Session(setup, detector, engines, logger));
    }

    /// <summary>Consigne ajoutée aux consignes d'appel : la réplique est lue par une voix de synthèse.</summary>
    public const string SpeechNote = """
        VOICE PIPELINE: your reply is read aloud by a text-to-speech voice. Write only the words you say out loud:
        no stage directions, no emojis, no lists, no markdown. The learner's lines come from automatic speech
        recognition and may contain recognition errors: if a line makes no sense, ask them to repeat.
        """;

    /// <summary>Débit estimé de la voix du navigateur, pour savoir quand le partenaire a fini de parler.</summary>
    private const double BrowserCharsPerSecond = 14;

    private sealed class Reply
    {
        public Reply(byte[]? pcm, bool tentative)
        {
            Pcm = pcm;
            Tentative = tentative;
            if (!tentative) Confirmed.SetResult();
        }

        public readonly CancellationTokenSource Cts = new();
        public byte[]? Pcm { get; }
        /// <summary>Fin de parole pressentie : tout se prépare, rien n'est envoyé avant <see cref="Confirmed"/>.</summary>
        public bool Tentative;
        public readonly TaskCompletionSource Confirmed = new(TaskCreationOptions.RunContinuationsAsynchronously);
        public bool Heard, Spoke, Done;
        public readonly StringBuilder Said = new();
    }

    private sealed class Session(LiveSetup setup, SpeechDetector detector, ICallEngines engines, ILogger logger) : ILiveVoiceSession
    {
        private readonly Channel<LiveEvent> _events = Channel.CreateUnbounded<LiveEvent>();
        private readonly object _gate = new();
        private readonly List<(bool Learner, string Text)> _lines = [];
        private Reply? _current;
        private byte[] _carry = [];
        private DateTime _playbackEnds = DateTime.MinValue;
        private string? _lastPartner;

        public Task SendAudioAsync(ReadOnlyMemory<byte> pcm16k, CancellationToken ct)
        {
            foreach (var ev in detector.Feed(pcm16k.Span))
            {
                switch (ev)
                {
                    case SpeechDetector.Started:
                        Interrupt();
                        break;
                    case SpeechDetector.Paused paused:
                        byte[] early;
                        lock (_gate) early = [.. _carry, .. paused.Pcm]; // le morceau gardé n'est consommé qu'à la fin confirmée
                        Start(early, null, tentative: true);
                        break;
                    case SpeechDetector.Resumed:
                        DropTentative();
                        break;
                    case SpeechDetector.Ended ended:
                        byte[]? pcm = null;
                        lock (_gate)
                        {
                            // Même phrase que celle déjà anticipée (l'audio est identique) : on la confirme.
                            if (_current is { Tentative: true } anticipated)
                            {
                                anticipated.Tentative = false;
                                _carry = [];
                                anticipated.Confirmed.TrySetResult();
                            }
                            else
                            {
                                pcm = [.. _carry, .. ended.Pcm];
                                _carry = [];
                            }
                        }
                        if (pcm is not null) Start(pcm, null, tentative: false);
                        break;
                }
            }
            return Task.CompletedTask;
        }

        public Task SendTextAsync(string text, CancellationToken ct)
        {
            Interrupt();
            Start(null, text, tentative: false);
            return Task.CompletedTask;
        }

        public IAsyncEnumerable<LiveEvent> ReadEventsAsync(CancellationToken ct) => _events.Reader.ReadAllAsync(ct);

        /// <summary>L'apprenant reprend après une courte pause : le travail anticipé (rien n'a été envoyé) est abandonné.</summary>
        private void DropTentative()
        {
            lock (_gate)
            {
                if (_current is not { Tentative: true } reply) return;
                reply.Done = true;
                reply.Cts.Cancel();
                _current = null;
            }
        }

        /// <summary>
        /// L'apprenant reprend la parole : la réplique en cours s'arrête. Si sa phrase précédente n'était pas encore
        /// transcrite, c'est qu'il n'avait pas fini : elle sera transcrite avec la suite.
        /// </summary>
        private void Interrupt()
        {
            lock (_gate)
            {
                var playing = DateTime.UtcNow < _playbackEnds;
                _playbackEnds = DateTime.MinValue;
                var reply = _current;
                _current = null;
                if (reply is null || reply.Done)
                {
                    if (playing) _events.Writer.TryWrite(new LiveInterrupted());
                    return;
                }
                reply.Cts.Cancel();
                reply.Done = true;
                // Une phrase anticipée reste dans le détecteur, qui la rendra complète à la fin du silence.
                if (!reply.Heard && reply.Pcm is not null && !reply.Tentative) _carry = [.. reply.Pcm, .. _carry];
                if (reply.Spoke) _events.Writer.TryWrite(new LiveInterrupted());
                if (reply.Said.Length > 0)
                {
                    _lines.Add((false, reply.Said + " —"));
                    _lastPartner = reply.Said.ToString();
                }
                if (reply.Heard || reply.Said.Length > 0) _events.Writer.TryWrite(new LiveTurnComplete());
                _events.Writer.TryWrite(new LiveListening()); // l'apprenant a repris la parole
            }
        }

        private void Start(byte[]? pcm, string? note, bool tentative)
        {
            var reply = new Reply(pcm, tentative);
            lock (_gate)
            {
                if (_current is { Tentative: true } previous && !previous.Done)
                {
                    previous.Done = true;
                    previous.Cts.Cancel();
                }
                _current = reply;
            }
            _ = Task.Run(() => RunAsync(reply, note));
        }

        /// <summary>Émet un événement si la réplique n'a pas été interrompue entre-temps.</summary>
        private bool Emit(Reply reply, Action<Reply> update, params LiveEvent[] events)
        {
            lock (_gate)
            {
                if (reply.Done) return false;
                update(reply);
                foreach (var e in events) _events.Writer.TryWrite(e);
                return true;
            }
        }

        private async Task RunAsync(Reply reply, string? note)
        {
            var ct = reply.Cts.Token;
            var clock = Stopwatch.StartNew();
            var anticipated = reply.Tentative;
            long heardMs = 0, confirmedMs = 0, textMs = -1, firstVoiceMs = -1, voiceMs = -1;
            var spoken = 0;
            var voiced = 0;
            Task? writing = null;
            try
            {
                string? heard = null;
                if (reply.Pcm is { } pcm)
                {
                    heard = (await engines.HearAsync(Pcm.Wav(pcm, 16000), setup.Language, _lastPartner, ct)).Trim();
                    heardMs = clock.ElapsedMilliseconds;
                    if (!heard.Any(char.IsLetterOrDigit))
                    {
                        // Bruit ou souffle : pas de tour. Une fois la fin de parole confirmée, la parole revient à l'apprenant.
                        await reply.Confirmed.Task.WaitAsync(ct);
                        Emit(reply, r => r.Done = true, new LiveListening());
                        return;
                    }
                }

                // La réplique s'écrit tout de suite, même pour une fin de parole seulement pressentie ;
                // sa voix et tout envoi attendent la confirmation.
                var sentences = Channel.CreateUnbounded<string>();
                var textClock = Stopwatch.StartNew();
                writing = WriteSentencesAsync(Request(note, heard), sentences.Writer, ct);

                await reply.Confirmed.Task.WaitAsync(ct);
                confirmedMs = clock.ElapsedMilliseconds;
                var sinceConfirmed = Stopwatch.StartNew();
                // Le partenaire prend la parole : ce qu'il a entendu, puis « il prépare sa réplique ».
                if (heard is not null
                    ? !Emit(reply, r => { r.Heard = true; _lines.Add((true, heard)); }, new LiveInputTranscript(heard), new LiveThinking())
                    : !Emit(reply, _ => { }, new LiveThinking())) return;

                await foreach (var sentence in sentences.Reader.ReadAllAsync(ct))
                {
                    if (textMs < 0) textMs = textClock.ElapsedMilliseconds;
                    var sentenceClock = Stopwatch.StartNew();
                    var opened = false;
                    await foreach (var chunk in engines.SpeakAsync(sentence, setup.Language, ct))
                    {
                        if (chunk.Length == 0) continue;
                        var events = opened
                            ? new LiveEvent[] { new LiveAudio(chunk) }
                            : [new LiveOutputTranscript((spoken > 0 ? " " : "") + sentence), new LiveAudio(chunk)];
                        var first = !opened;
                        if (!Emit(reply, r =>
                            {
                                if (first) r.Said.Append(r.Said.Length > 0 ? " " : "").Append(sentence);
                                r.Spoke = true;
                                Extend(chunk.Length / 2.0 / 24000);
                            }, events)) return;
                        if (!opened)
                        {
                            opened = true;
                            spoken++;
                            voiced++;
                            if (firstVoiceMs < 0)
                            {
                                firstVoiceMs = sinceConfirmed.ElapsedMilliseconds;
                                voiceMs = sentenceClock.ElapsedMilliseconds;
                            }
                        }
                    }
                    if (opened) continue;
                    // Sans voix du serveur, le navigateur lit la phrase : le partenaire n'est jamais muet.
                    if (!Emit(reply, r =>
                        {
                            r.Said.Append(r.Said.Length > 0 ? " " : "").Append(sentence);
                            r.Spoke = true;
                            Extend(sentence.Length / BrowserCharsPerSecond);
                        }, new LiveOutputTranscript((spoken > 0 ? " " : "") + sentence), new LiveSay(sentence, setup.Language))) return;
                    spoken++;
                    if (firstVoiceMs < 0) firstVoiceMs = sinceConfirmed.ElapsedMilliseconds;
                }

                Finish(reply);
                logger.LogInformation(
                    "Appel (pipeline) : première voix {First} ms après la fin de parole{Early} (transcription {Heard} ms, premier texte {Text} ms, " +
                    "voix {Voice} ms), {Voiced}/{Sentences} phrase(s) avec la voix du serveur{Browser}",
                    firstVoiceMs, anticipated ? $" (préparée pendant le silence : confirmée après {confirmedMs} ms)" : "",
                    heardMs, textMs, voiceMs, voiced, spoken, voiced < spoken ? ", les autres lues par le navigateur" : "");
            }
            catch (OperationCanceledException) when (ct.IsCancellationRequested) { }
            catch (Exception ex)
            {
                // Une phrase perdue ne coupe pas l'appel : ce qui a été entendu et dit est gardé, l'apprenant peut répéter.
                logger.LogWarning(ex, "Appel (pipeline) : tour impossible");
                Finish(reply);
            }
            finally
            {
                if (writing is not null) await writing; // ne lève jamais : l'erreur passe par le canal
            }
        }

        /// <summary>Fin normale (ou après une erreur) : ce qui a été dit rejoint l'historique et le tour se termine.</summary>
        private void Finish(Reply reply)
        {
            lock (_gate)
            {
                if (reply.Done) return;
                reply.Done = true;
                if (reply.Said.Length > 0)
                {
                    _lines.Add((false, reply.Said.ToString()));
                    _lastPartner = reply.Said.ToString();
                }
                if (reply.Heard || reply.Said.Length > 0) _events.Writer.TryWrite(new LiveTurnComplete());
                _events.Writer.TryWrite(new LiveListening());
            }
        }

        /// <summary>Allonge la lecture en cours (appelé sous verrou).</summary>
        private void Extend(double seconds)
        {
            var start = _playbackEnds > DateTime.UtcNow ? _playbackEnds : DateTime.UtcNow;
            _playbackEnds = start + TimeSpan.FromSeconds(seconds);
        }

        /// <summary>Écrit les phrases de la réplique dans le canal au fur et à mesure ; une erreur ferme le canal avec elle.</summary>
        private async Task WriteSentencesAsync(string request, ChannelWriter<string> writer, CancellationToken ct)
        {
            try
            {
                var splitter = new SentenceSplitter();
                await foreach (var chunk in engines.ReplyAsync(setup.SystemInstruction + "\n\n" + SpeechNote, request, ct))
                    foreach (var sentence in splitter.Push(chunk))
                        writer.TryWrite(sentence);
                if (splitter.Flush() is { } last) writer.TryWrite(last);
                writer.TryComplete();
            }
            catch (Exception ex)
            {
                writer.TryComplete(ex);
            }
        }

        /// <summary>Ce qui a été dit pendant cet appel (le début de la scène est déjà dans les consignes).</summary>
        private string Request(string? note, string? heard)
        {
            List<(bool Learner, string Text)> lines;
            lock (_gate) lines = _lines.ToList();
            if (heard is not null) lines.Add((true, heard));
            var sb = new StringBuilder("THIS CALL SO FAR:\n");
            if (lines.Count == 0) sb.Append("(nothing yet)\n");
            foreach (var (learner, text) in lines.TakeLast(24)) sb.Append(learner ? "LEARNER: " : "YOU: ").Append(text).Append('\n');
            if (note is not null) sb.Append('\n').Append(note).Append('\n');
            sb.Append("\nWrite only what YOU say next, in character: the spoken words alone, without quotes or a speaker label.");
            return sb.ToString();
        }

        public ValueTask DisposeAsync()
        {
            lock (_gate)
            {
                if (_current is { } reply) { reply.Done = true; reply.Cts.Cancel(); }
                _current = null;
            }
            _events.Writer.TryComplete();
            return ValueTask.CompletedTask;
        }
    }

    /// <summary>Découpe une réplique complète en phrases (mêmes règles que pendant le flux).</summary>
    public static List<string> Sentences(string text)
    {
        var splitter = new SentenceSplitter();
        var sentences = splitter.Push(text).ToList();
        if (splitter.Flush() is { } last) sentences.Add(last);
        return sentences;
    }
}

/// <summary>
/// Découpe en phrases une réplique qui arrive par morceaux : une phrase sort dès sa ponctuation finale suivie d'un
/// espace. Les fragments très courts (« Oh! ») restent avec la suite ; une phrase sans fin au-delà de 250 caractères
/// est coupée à la dernière virgule ou au dernier espace. Retire une étiquette « YOU: » et les guillemets autour.
/// </summary>
public sealed partial class SentenceSplitter
{
    private const int MinChars = 20, MaxRunOn = 250;
    private readonly StringBuilder _pending = new();
    private bool _started;

    [GeneratedRegex(@"(?<=[.!?…؟])\s+")]
    private static partial Regex Boundary();

    [GeneratedRegex(@"^\s*(?:\*\*)?(?:YOU|You|you)\s*:\s*(?:\*\*)?\s*")]
    private static partial Regex Label();

    public IEnumerable<string> Push(string chunk)
    {
        _pending.Append(chunk);
        var found = new List<string>();
        while (true)
        {
            var text = _pending.ToString();
            var cut = -1;
            foreach (Match m in Boundary().Matches(text))
                if (text[..m.Index].Trim().Length >= MinChars) { cut = m.Index + m.Length; break; }
            if (cut < 0 && text.Length > MaxRunOn)
            {
                var at = text.LastIndexOf(", ", MaxRunOn, StringComparison.Ordinal);
                if (at < MinChars) at = text.LastIndexOf(' ', MaxRunOn);
                if (at >= MinChars) cut = at + 1;
            }
            if (cut < 0) break;
            _pending.Remove(0, cut);
            if (Clean(text[..cut]) is { } sentence) found.Add(sentence);
        }
        return found;
    }

    public string? Flush()
    {
        var rest = _pending.ToString();
        _pending.Clear();
        return Clean(rest);
    }

    private static readonly char[] Quotes = ['"', '“', '”', '«', '»'];

    private string? Clean(string sentence)
    {
        var text = sentence.Trim().Trim('*').Trim();
        if (!_started)
        {
            text = Label().Replace(text, "");
            if (text.Length > 0) _started = true;
        }
        // Guillemets autour de toute la réplique : seul un guillemet sans partenaire dans la phrase est retiré.
        if (text.Count(c => Quotes.Contains(c)) == 1) text = text.Trim(Quotes).Trim();
        text = text.Normalize(NormalizationForm.FormC);
        if (text.Length == 0) return null;
        return text.Length > SpeechSynthesizer.MaxChars ? text[..SpeechSynthesizer.MaxChars] : text;
    }
}

/// <summary>
/// Détection de la fin de parole sur le micro (PCM 16 bits mono, 16 kHz), par l'énergie de trames de 20 ms au-dessus
/// du bruit de fond. Une phrase commence après <c>minSpeechMs</c> de voix (une toux ou un clic ne coupent pas le
/// partenaire) et se termine après <c>silenceMs</c> de silence (plus long aux petits niveaux).
/// Avec <c>earlyMs</c> (plus court que <c>silenceMs</c>), une pause de cette durée annonce la fin probable de la phrase,
/// avec le même audio que la fin définitive : le travail peut commencer pendant le reste du silence.
/// </summary>
public sealed class SpeechDetector(int silenceMs, double minRms = 650, int minSpeechMs = 250, int maxUtteranceMs = 30_000, int earlyMs = 0)
{
    public abstract record Event;
    /// <summary>L'apprenant parle vraiment (assez de voix) : le partenaire doit se taire.</summary>
    public sealed record Started : Event;
    /// <summary>Fin de la phrase : son audio, avec un peu de silence avant et après.</summary>
    public sealed record Ended(byte[] Pcm) : Event;
    /// <summary>Pause de <c>earlyMs</c> : fin probable, avec l'audio qu'aura <see cref="Ended"/> si le silence continue.</summary>
    public sealed record Paused(byte[] Pcm) : Event;
    /// <summary>La voix reprend après <see cref="Paused"/> : la phrase n'était pas finie.</summary>
    public sealed record Resumed : Event;

    private const int FrameMs = 20, FrameBytes = 16000 * 2 * FrameMs / 1000, PreRollFrames = 10, TailMs = 300;

    private readonly List<byte> _partial = [];
    private readonly Queue<byte[]> _preRoll = new();
    private MemoryStream? _speech;
    private int _voicedRun, _voiced, _silentRun;
    private bool _started, _paused;
    private double _noise = 150;

    public bool InSpeech => _speech is not null;

    public List<Event> Feed(ReadOnlySpan<byte> pcm)
    {
        var events = new List<Event>();
        _partial.AddRange(pcm.ToArray());
        var offset = 0;
        for (; offset + FrameBytes <= _partial.Count; offset += FrameBytes)
            Frame(_partial.GetRange(offset, FrameBytes).ToArray(), events);
        _partial.RemoveRange(0, offset);
        return events;
    }

    private void Frame(byte[] frame, List<Event> events)
    {
        var rms = Rms(frame);
        var voiced = rms > Math.Max(minRms, _noise * 2.5);

        if (_speech is null)
        {
            if (!voiced) _noise = _noise * 0.95 + rms * 0.05; // bruit de fond, suivi lentement
            _preRoll.Enqueue(frame);
            while (_preRoll.Count > PreRollFrames) _preRoll.Dequeue();
            _voicedRun = voiced ? _voicedRun + 1 : 0;
            if (_voicedRun < 3) return; // 60 ms de voix : début possible d'une phrase
            _speech = new MemoryStream();
            foreach (var f in _preRoll) _speech.Write(f);
            _preRoll.Clear();
            _voiced = _voicedRun;
            _silentRun = 0;
            _started = false;
            _paused = false;
        }
        else
        {
            _speech.Write(frame);
            if (voiced)
            {
                _voiced++;
                _silentRun = 0;
                if (_paused)
                {
                    _paused = false;
                    events.Add(new Resumed());
                }
            }
            else _silentRun++;
        }

        if (!_started && _voiced * FrameMs >= minSpeechMs)
        {
            _started = true;
            events.Add(new Started());
        }

        if (_silentRun * FrameMs < silenceMs && _speech.Length < maxUtteranceMs * 32L)
        {
            if (_started && !_paused && earlyMs > 0 && _silentRun * FrameMs >= earlyMs)
            {
                _paused = true;
                events.Add(new Paused(Trimmed()));
            }
            return;
        }
        if (_started) events.Add(new Ended(Trimmed()));
        _speech = null;
        _voicedRun = 0;
        _paused = false;
    }

    /// <summary>L'audio de la phrase, avec au plus 300 ms du silence qui la suit (identique pendant tout le silence).</summary>
    private byte[] Trimmed()
    {
        var audio = _speech!.ToArray();
        var tail = Math.Max(0, _silentRun * FrameMs - TailMs) * 32;
        return audio[..(audio.Length - tail)];
    }

    private static double Rms(byte[] frame)
    {
        double sum = 0;
        for (var i = 0; i + 1 < frame.Length; i += 2)
        {
            var s = (short)(frame[i] | frame[i + 1] << 8);
            sum += s * (double)s;
        }
        return Math.Sqrt(sum / (frame.Length / 2));
    }
}

/// <summary>Conversions audio : PCM 16 bits mono ⇄ WAV, rééchantillonnage vers 24 kHz (voix envoyée au navigateur).</summary>
public static class Pcm
{
    public static byte[] Wav(byte[] pcm, int sampleRate)
    {
        using var ms = new MemoryStream(44 + pcm.Length);
        using var w = new BinaryWriter(ms);
        w.Write("RIFF"u8); w.Write(36 + pcm.Length); w.Write("WAVE"u8);
        w.Write("fmt "u8); w.Write(16); w.Write((short)1); w.Write((short)1); w.Write(sampleRate); w.Write(sampleRate * 2);
        w.Write((short)2); w.Write((short)16);
        w.Write("data"u8); w.Write(pcm.Length); w.Write(pcm);
        w.Flush();
        return ms.ToArray();
    }

    /// <summary>PCM 24 kHz d'un WAV 16 bits mono (sans en-tête : supposé déjà en PCM 24 kHz).</summary>
    public static byte[] To24k(byte[] wav)
    {
        if (wav.Length < 12 || !wav.AsSpan(0, 4).SequenceEqual("RIFF"u8) || !wav.AsSpan(8, 4).SequenceEqual("WAVE"u8)) return wav;
        int rate = 24000, pos = 12;
        while (pos + 8 <= wav.Length)
        {
            var id = Encoding.ASCII.GetString(wav, pos, 4);
            var size = BitConverter.ToInt32(wav, pos + 4);
            if (id == "fmt " && pos + 16 <= wav.Length) rate = BitConverter.ToInt32(wav, pos + 12);
            if (id == "data")
            {
                var length = Math.Clamp(size, 0, wav.Length - pos - 8) & ~1;
                var data = wav.AsSpan(pos + 8, length).ToArray();
                return rate == 24000 ? data : Resample(data, rate, 24000);
            }
            pos += 8 + size + (size & 1);
        }
        return [];
    }

    private static byte[] Resample(byte[] pcm, int from, int to)
    {
        var input = pcm.Length / 2;
        var output = (int)((long)input * to / from);
        var result = new byte[output * 2];
        for (var i = 0; i < output; i++)
        {
            var x = (double)i * from / to;
            var j = (int)x;
            var a = BitConverter.ToInt16(pcm, Math.Min(j, input - 1) * 2);
            var b = BitConverter.ToInt16(pcm, Math.Min(j + 1, input - 1) * 2);
            var s = (short)Math.Round(a + (b - a) * (x - j));
            result[i * 2] = (byte)s;
            result[i * 2 + 1] = (byte)(s >> 8);
        }
        return result;
    }
}
