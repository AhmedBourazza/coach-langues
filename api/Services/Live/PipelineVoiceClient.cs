using System.Diagnostics;
using System.Text;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using System.Threading.Channels;
using CoachLangues.Api.Data;

namespace CoachLangues.Api.Services.Live;

/// <summary>
/// Les trois moteurs d'un appel en pipeline : transcription, modèle de conversation et voix (chaînes et quotas de la
/// section « Providers »). Remplacés par des faux dans les tests.
/// </summary>
public interface ICallEngines
{
    /// <summary>Transcrit une phrase de l'apprenant (WAV 16 kHz).</summary>
    Task<string> HearAsync(byte[] wav16k, string language, string? context, CancellationToken ct);

    /// <summary>Réplique écrite du partenaire.</summary>
    Task<string> ReplyAsync(string system, string request, CancellationToken ct);

    /// <summary>Voix d'une phrase (WAV) ; null si aucune voix n'est disponible.</summary>
    Task<byte[]?> SpeakAsync(string text, string language, CancellationToken ct);
}

/// <summary>Moteurs réels : un contexte de services par opération (les appels durent plusieurs minutes).</summary>
public class CallEngines(IServiceScopeFactory scopes) : ICallEngines
{
    public const string ReplySchema = """{"type":"object","properties":{"reply":{"type":"string"}},"required":["reply"]}""";

    public async Task<string> HearAsync(byte[] wav16k, string language, string? context, CancellationToken ct)
    {
        using var scope = scopes.CreateScope();
        return await scope.ServiceProvider.GetRequiredService<SpeechTranscriber>().TranscribeAsync(wav16k, "audio/wav", language, context, ct);
    }

    public async Task<string> ReplyAsync(string system, string request, CancellationToken ct)
    {
        using var scope = scopes.CreateScope();
        var ai = scope.ServiceProvider.GetRequiredService<ICoachAiService>();
        string json;
        using (AiUsageLog.Labelled("call_turn"))
            json = await ai.GenerateAsync(system, request, ReplySchema, 400, ct);
        try
        {
            return JsonNode.Parse(json)?["reply"]?.GetValue<string>()?.Trim() ?? "";
        }
        catch (System.Text.Json.JsonException)
        {
            throw new CoachAiException("Réponse invalide, réessaie.");
        }
    }

    public async Task<byte[]?> SpeakAsync(string text, string language, CancellationToken ct)
    {
        using var scope = scopes.CreateScope();
        return await scope.ServiceProvider.GetRequiredService<SpeechSynthesizer>().SpeakOnceAsync(text, language, ct);
    }
}

/// <summary>
/// Appel vocal en pipeline (« Providers:Call:Use = pipeline ») : la fin de parole est détectée sur le micro reçu,
/// la phrase est transcrite, le partenaire répond par écrit, et sa réplique est lue phrase par phrase.
/// Même contrat que Gemini Live : <see cref="CallRelay"/> (paiement, sous-titres, script, corrections) ne change pas.
/// Réglages : « Calls:Pipeline:MinRms », « MinSpeechMs », « MaxUtteranceMs ».
/// </summary>
public class PipelineVoiceClient(ICallEngines engines, IConfiguration config, ILogger<PipelineVoiceClient> logger) : ILiveVoiceClient
{
    public Task<ILiveVoiceSession> ConnectAsync(LiveSetup setup, CancellationToken ct)
    {
        var detector = new SpeechDetector(
            setup.SilenceMs,
            config.GetValue("Calls:Pipeline:MinRms", 650.0),
            config.GetValue("Calls:Pipeline:MinSpeechMs", 250),
            config.GetValue("Calls:Pipeline:MaxUtteranceMs", 30_000));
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

    private sealed class Reply(byte[]? pcm)
    {
        public readonly CancellationTokenSource Cts = new();
        public byte[]? Pcm { get; } = pcm;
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
                if (ev is SpeechDetector.Started) Interrupt();
                else if (ev is SpeechDetector.Ended ended)
                {
                    byte[] pcm;
                    lock (_gate) { pcm = [.. _carry, .. ended.Pcm]; _carry = []; }
                    Start(pcm, null);
                }
            }
            return Task.CompletedTask;
        }

        public Task SendTextAsync(string text, CancellationToken ct)
        {
            Interrupt();
            Start(null, text);
            return Task.CompletedTask;
        }

        public IAsyncEnumerable<LiveEvent> ReadEventsAsync(CancellationToken ct) => _events.Reader.ReadAllAsync(ct);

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
                if (!reply.Heard && reply.Pcm is not null) _carry = [.. reply.Pcm, .. _carry];
                if (reply.Spoke) _events.Writer.TryWrite(new LiveInterrupted());
                if (reply.Said.Length > 0)
                {
                    _lines.Add((false, reply.Said + " —"));
                    _lastPartner = reply.Said.ToString();
                }
                if (reply.Heard || reply.Said.Length > 0) _events.Writer.TryWrite(new LiveTurnComplete());
            }
        }

        private void Start(byte[]? pcm, string? note)
        {
            var reply = new Reply(pcm);
            lock (_gate) _current = reply;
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
            long heardMs = 0, repliedMs = 0, firstVoiceMs = -1;
            try
            {
                if (reply.Pcm is { } pcm)
                {
                    var heard = (await engines.HearAsync(Pcm.Wav(pcm, 16000), setup.Language, _lastPartner, ct)).Trim();
                    heardMs = clock.ElapsedMilliseconds;
                    if (!heard.Any(char.IsLetterOrDigit))
                    {
                        Emit(reply, r => r.Done = true); // bruit ou souffle : pas de tour
                        return;
                    }
                    if (!Emit(reply, r => { r.Heard = true; _lines.Add((true, heard)); }, new LiveInputTranscript(heard))) return;
                }

                var text = await engines.ReplyAsync(setup.SystemInstruction + "\n\n" + SpeechNote, Request(note), ct);
                repliedMs = clock.ElapsedMilliseconds;
                var sentences = Sentences(text);
                // Une phrase à la fois, la suivante pendant que la précédente est lue : moins de requêtes simultanées
                // (les offres gratuites refusent les rafales) sans retarder la première voix.
                var next = sentences.Count > 0 ? engines.SpeakAsync(sentences[0], setup.Language, ct) : null;
                var voiced = 0;
                for (var i = 0; i < sentences.Count; i++)
                {
                    var wav = await next!;
                    next = i + 1 < sentences.Count ? engines.SpeakAsync(sentences[i + 1], setup.Language, ct) : null;
                    var sentence = sentences[i];
                    var audio = wav is null ? null : Pcm.To24k(wav);
                    var hasVoice = audio is { Length: > 0 };
                    var events = new List<LiveEvent> { new LiveOutputTranscript((i > 0 ? " " : "") + sentence) };
                    // Sans voix du serveur, le navigateur lit la phrase : le partenaire n'est jamais muet.
                    events.Add(hasVoice ? new LiveAudio(audio!) : new LiveSay(sentence, setup.Language));
                    var seconds = hasVoice ? audio!.Length / 2.0 / 24000 : sentence.Length / BrowserCharsPerSecond;
                    if (!Emit(reply, r =>
                        {
                            r.Said.Append(i > 0 ? " " : "").Append(sentence);
                            r.Spoke = true;
                            var start = _playbackEnds > DateTime.UtcNow ? _playbackEnds : DateTime.UtcNow;
                            _playbackEnds = start + TimeSpan.FromSeconds(seconds);
                        }, [.. events])) return;
                    if (firstVoiceMs < 0) firstVoiceMs = clock.ElapsedMilliseconds;
                    if (hasVoice) voiced++;
                }

                var said = reply.Said.ToString();
                if (!Emit(reply, r =>
                    {
                        r.Done = true;
                        if (said.Length > 0) { _lines.Add((false, said)); _lastPartner = said; }
                    }, new LiveTurnComplete())) return;
                logger.LogInformation(
                    "Appel (pipeline) : première voix {First} ms après la fin de parole (transcription {Heard} ms, réplique {Replied} ms, voix {Voice} ms), " +
                    "{Voiced}/{Sentences} phrase(s) avec la voix du serveur{Browser}",
                    firstVoiceMs, heardMs, repliedMs - heardMs, firstVoiceMs < 0 ? 0 : firstVoiceMs - repliedMs, voiced, sentences.Count,
                    voiced < sentences.Count ? ", les autres lues par le navigateur" : "");
            }
            catch (OperationCanceledException) when (ct.IsCancellationRequested) { }
            catch (Exception ex)
            {
                // Une phrase perdue ne coupe pas l'appel : ce qui a été entendu est gardé, l'apprenant peut répéter.
                logger.LogWarning(ex, "Appel (pipeline) : tour impossible");
                Emit(reply, r => r.Done = true, reply.Heard || reply.Said.Length > 0 ? [new LiveTurnComplete()] : []);
            }
        }

        /// <summary>Ce qui a été dit pendant cet appel (le début de la scène est déjà dans les consignes).</summary>
        private string Request(string? note)
        {
            List<(bool Learner, string Text)> lines;
            lock (_gate) lines = _lines.TakeLast(24).ToList();
            var sb = new StringBuilder("THIS CALL SO FAR:\n");
            if (lines.Count == 0) sb.Append("(nothing yet)\n");
            foreach (var (learner, text) in lines) sb.Append(learner ? "LEARNER: " : "YOU: ").Append(text).Append('\n');
            if (note is not null) sb.Append('\n').Append(note).Append('\n');
            sb.Append("\nWrite what YOU say next, in character, as JSON: {\"reply\": \"...\"}.");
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

    /// <summary>Découpe une réplique en phrases (lues une à une) ; les fragments très courts restent avec la suite.</summary>
    public static List<string> Sentences(string text)
    {
        var parts = Regex.Split(text.Trim(), @"(?<=[.!?…؟])\s+").Where(p => p.Length > 0).ToList();
        var merged = new List<string>();
        var pending = "";
        foreach (var part in parts)
        {
            pending = pending.Length == 0 ? part : pending + " " + part;
            if (pending.Length >= 20) { merged.Add(pending); pending = ""; }
        }
        if (pending.Length > 0)
        {
            if (merged.Count > 0 && merged[^1].Length + pending.Length < 200) merged[^1] += " " + pending;
            else merged.Add(pending);
        }
        return merged.Select(s => s.Length > SpeechSynthesizer.MaxChars ? s[..SpeechSynthesizer.MaxChars] : s).ToList();
    }
}

/// <summary>
/// Détection de la fin de parole sur le micro (PCM 16 bits mono, 16 kHz), par l'énergie de trames de 20 ms au-dessus
/// du bruit de fond. Une phrase commence après <c>minSpeechMs</c> de voix (une toux ou un clic ne coupent pas le
/// partenaire) et se termine après <c>silenceMs</c> de silence (plus long aux petits niveaux).
/// </summary>
public sealed class SpeechDetector(int silenceMs, double minRms = 650, int minSpeechMs = 250, int maxUtteranceMs = 30_000)
{
    public abstract record Event;
    /// <summary>L'apprenant parle vraiment (assez de voix) : le partenaire doit se taire.</summary>
    public sealed record Started : Event;
    /// <summary>Fin de la phrase : son audio, avec un peu de silence avant et après.</summary>
    public sealed record Ended(byte[] Pcm) : Event;

    private const int FrameMs = 20, FrameBytes = 16000 * 2 * FrameMs / 1000, PreRollFrames = 10, TailMs = 300;

    private readonly List<byte> _partial = [];
    private readonly Queue<byte[]> _preRoll = new();
    private MemoryStream? _speech;
    private int _voicedRun, _voiced, _silentRun;
    private bool _started;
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
        }
        else
        {
            _speech.Write(frame);
            if (voiced) { _voiced++; _silentRun = 0; }
            else _silentRun++;
        }

        if (!_started && _voiced * FrameMs >= minSpeechMs)
        {
            _started = true;
            events.Add(new Started());
        }

        if (_silentRun * FrameMs < silenceMs && _speech.Length < maxUtteranceMs * 32L) return;
        var audio = _speech.ToArray();
        var tail = Math.Max(0, _silentRun * FrameMs - TailMs) * 32;
        if (_started) events.Add(new Ended(audio[..(audio.Length - tail)]));
        _speech = null;
        _voicedRun = 0;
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
