using System.Runtime.CompilerServices;
using System.Threading.Channels;
using CoachLangues.Api.Services.Live;

namespace CoachLangues.Api.Tests.Infrastructure;

/// <summary>
/// Remplace Gemini Live dans les tests : au premier morceau de micro reçu, « entend » une phrase fautive
/// (« I want eat a pizza »), répond en voix (un bloc PCM) et en texte, puis termine le tour.
/// </summary>
public sealed class FakeLiveVoiceClient : ILiveVoiceClient
{
    public LiveSetup? LastSetup { get; private set; }
    internal object? LastSession { get; private set; }
    public IReadOnlyList<string> Kickoffs => (LastSession as Session)?.Kickoffs ?? [];

    /// <summary>Ce que l'apprenant « dit » (morceaux de transcription) : par défaut, la phrase fautive.</summary>
    public string[] LearnerSays { get; set; } = [$"Hello, {FakeCoachAiService.WrongFragment} ", "a pizza"];

    public Task<ILiveVoiceSession> ConnectAsync(LiveSetup setup, CancellationToken ct)
    {
        LastSetup = setup;
        var session = new Session(LearnerSays);
        LastSession = session;
        return Task.FromResult<ILiveVoiceSession>(session);
    }

    private sealed class Session(string[] learnerSays) : ILiveVoiceSession
    {
        private readonly Channel<LiveEvent> _events = Channel.CreateUnbounded<LiveEvent>();
        private bool _answered;

        /// <summary>Le partenaire parle en premier : il relance la conversation.</summary>
        public Task SendTextAsync(string text, CancellationToken ct)
        {
            Kickoffs.Add(text);
            foreach (var ev in new LiveEvent[]
            {
                new LiveOutputTranscript("So, what would you like?"),
                new LiveAudio(new byte[2400]),
                new LiveTurnComplete(),
            })
                _events.Writer.TryWrite(ev);
            return Task.CompletedTask;
        }

        public List<string> Kickoffs { get; } = [];

        public Task SendAudioAsync(ReadOnlyMemory<byte> pcm16k, CancellationToken ct)
        {
            if (_answered) return Task.CompletedTask;
            _answered = true;
            foreach (var ev in learnerSays.Select(part => (LiveEvent)new LiveInputTranscript(part)).Concat(new LiveEvent[]
            {
                new LiveThinking(),
                new LiveOutputTranscript("Sure, "),
                new LiveAudio(new byte[4800]),
                new LiveOutputTranscript("one pizza coming!"),
                new LiveUsage(PromptTokens: 120, ResponseTokens: 60, AudioPromptTokens: 100, AudioResponseTokens: 50),
                new LiveTurnComplete(),
                new LiveListening(),
            }))
                _events.Writer.TryWrite(ev);
            return Task.CompletedTask;
        }

        public async IAsyncEnumerable<LiveEvent> ReadEventsAsync([EnumeratorCancellation] CancellationToken ct)
        {
            while (await _events.Reader.WaitToReadAsync(ct))
                while (_events.Reader.TryRead(out var ev))
                    yield return ev;
        }

        public ValueTask DisposeAsync()
        {
            _events.Writer.TryComplete();
            return ValueTask.CompletedTask;
        }
    }
}
