using System.Net.WebSockets;
using System.Runtime.CompilerServices;
using System.Text;
using System.Text.Json;
using CoachLangues.Api.Controllers;
using CoachLangues.Api.Data;
using CoachLangues.Api.Services;
using CoachLangues.Api.Services.Live;
using CoachLangues.Api.Tests.Infrastructure;
using Microsoft.AspNetCore.TestHost;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Microsoft.Extensions.Logging.Abstractions;

namespace CoachLangues.Api.Tests;

/// <summary>
/// Appels en pipeline (transcription, modèle de conversation, voix) avec un micro synthétique (sons et silences
/// générés) et de faux moteurs : aucune requête ne sort.
/// </summary>
public class CallPipelineTests(PostgresFixture postgres) : ApiTestBase(postgres)
{
    private PostgresFixture Postgres { get; } = postgres;

    // ---------- Micro synthétique ----------

    /// <summary>Voix simulée : un son de 220 Hz assez fort pour passer le seuil de parole.</summary>
    private static byte[] Voice(int ms, short amplitude = 6000)
    {
        var samples = 16 * ms;
        var pcm = new byte[samples * 2];
        for (var i = 0; i < samples; i++)
        {
            var s = (short)(amplitude * Math.Sin(2 * Math.PI * 220 * i / 16000));
            pcm[2 * i] = (byte)s;
            pcm[2 * i + 1] = (byte)(s >> 8);
        }
        return pcm;
    }

    private static byte[] Silence(int ms) => new byte[32 * ms];

    /// <summary>Envoie l'audio par morceaux de 100 ms, comme le navigateur.</summary>
    private static async Task FeedAsync(ILiveVoiceSession call, params byte[][] parts)
    {
        var audio = parts.SelectMany(p => p).ToArray();
        for (var i = 0; i < audio.Length; i += 3200)
            await call.SendAudioAsync(audio.AsMemory(i, Math.Min(3200, audio.Length - i)), CancellationToken.None);
    }

    // ---------- Détection de fin de parole ----------

    [Fact]
    public void Une_phrase_suivie_d_un_silence_est_detectee_avec_son_audio()
    {
        var detector = new SpeechDetector(silenceMs: 800);
        var events = detector.Feed(Silence(300)).Concat(detector.Feed(Voice(600))).Concat(detector.Feed(Silence(1000))).ToList();

        Assert.IsType<SpeechDetector.Started>(events[0]);
        var ended = Assert.IsType<SpeechDetector.Ended>(events[1]);
        var ms = ended.Pcm.Length / 32;
        Assert.InRange(ms, 600, 600 + 200 + 300 + 20); // la voix, un peu de silence avant et 300 ms après
    }

    [Fact]
    public void Un_bruit_bref_ne_coupe_pas_la_parole()
    {
        var detector = new SpeechDetector(silenceMs: 800);
        var events = detector.Feed([.. Voice(100), .. Silence(1500)]);
        Assert.Empty(events);
    }

    [Fact]
    public void Une_courte_pause_ne_termine_pas_la_phrase()
    {
        var detector = new SpeechDetector(silenceMs: 1200);
        var events = detector.Feed([.. Voice(500), .. Silence(700), .. Voice(500), .. Silence(1400)]);
        Assert.Single(events.OfType<SpeechDetector.Started>());
        Assert.Single(events.OfType<SpeechDetector.Ended>());
    }

    [Fact]
    public void La_voix_du_partenaire_est_ramenee_a_24_kHz()
    {
        var pcm24 = new byte[4800];
        Assert.Equal(pcm24, Pcm.To24k(Pcm.Wav(pcm24, 24000)));
        Assert.Equal(7200, Pcm.To24k(Pcm.Wav(new byte[4800], 16000)).Length);
    }

    [Fact]
    public void La_replique_est_lue_phrase_par_phrase()
    {
        Assert.Equal(["Sure, one pizza coming right up!", "Anything to drink with that?"],
            PipelineVoiceClient.Sentences("Sure, one pizza coming right up! Anything to drink with that?"));
        Assert.Equal(["Oh! Hi. How are you today?"], PipelineVoiceClient.Sentences("Oh! Hi. How are you today?"));
    }

    [Fact]
    public void Les_phrases_sortent_pendant_l_ecriture_de_la_replique()
    {
        var splitter = new SentenceSplitter();
        var found = new List<string>();
        foreach (var c in "YOU: \"Oh! Hi there, welcome back. What can I get you today? Maybe a coffee?\"")
        {
            var sentences = splitter.Push(c.ToString()).ToList();
            if (c == ' ' && found.Count == 0 && sentences.Count == 1)
                Assert.Equal("Oh! Hi there, welcome back.", sentences[0]); // sortie dès l'espace qui suit le point
            found.AddRange(sentences);
        }
        if (splitter.Flush() is { } last) found.Add(last);

        Assert.Equal(["Oh! Hi there, welcome back.", "What can I get you today?", "Maybe a coffee?"], found);
    }

    [Fact]
    public void Une_pause_annonce_la_fin_probable_avec_le_meme_audio_que_la_fin()
    {
        var detector = new SpeechDetector(silenceMs: 1000, earlyMs: 400);
        var events = detector.Feed([.. Voice(500), .. Silence(500), .. Voice(500), .. Silence(1200)]);

        Assert.Equal(
            [typeof(SpeechDetector.Started), typeof(SpeechDetector.Paused), typeof(SpeechDetector.Resumed), typeof(SpeechDetector.Paused), typeof(SpeechDetector.Ended)],
            events.Select(e => e.GetType()));
        Assert.Equal(events.OfType<SpeechDetector.Paused>().Last().Pcm, events.OfType<SpeechDetector.Ended>().Single().Pcm);
    }

    // ---------- Session de pipeline ----------

    /// <summary>
    /// Faux moteurs : réponses fixes, la réplique écrite mot à mot et la voix en deux morceaux par phrase ; chaque
    /// étape peut être retenue par un verrou.
    /// </summary>
    private sealed class FakeEngines : ICallEngines
    {
        public string Heard { get; set; } = "I want eat a pizza";
        public string Reply { get; set; } = "Sure, one pizza coming right up! Anything to drink with that?";
        public Exception? ReplyError { get; set; }
        /// <summary>Aucune voix du serveur disponible (quota, panne).</summary>
        public bool Mute { get; set; }
        public TaskCompletionSource? HearGate { get; set; }
        public TaskCompletionSource? SecondSentenceGate { get; set; }
        /// <summary>Retient la fin de la réplique écrite après son premier mot « up! ».</summary>
        public TaskCompletionSource? TextGate { get; set; }
        public List<int> HeardBytes { get; } = [];
        public List<string> Requests { get; } = [];
        public string? LastSystem { get; private set; }
        public int Spoken;

        public async Task<string> HearAsync(byte[] wav16k, string language, string? context, CancellationToken ct)
        {
            lock (HeardBytes) HeardBytes.Add(wav16k.Length);
            if (HearGate is { } gate) await gate.Task.WaitAsync(ct);
            return Heard;
        }

        public async IAsyncEnumerable<string> ReplyAsync(string system, string request, [EnumeratorCancellation] CancellationToken ct)
        {
            LastSystem = system;
            lock (Requests) Requests.Add(request);
            if (ReplyError is { } e) throw e;
            await Task.Yield();
            foreach (var word in Reply.Split(' '))
            {
                yield return word + " ";
                if (word == "up!" && TextGate is { } gate) await gate.Task.WaitAsync(ct);
            }
        }

        public async IAsyncEnumerable<byte[]> SpeakAsync(string text, string language, [EnumeratorCancellation] CancellationToken ct)
        {
            if (!text.StartsWith("Sure") && SecondSentenceGate is { } gate) await gate.Task.WaitAsync(ct);
            Interlocked.Increment(ref Spoken);
            if (Mute) yield break;
            yield return new byte[2400];
            yield return new byte[2400];
        }
    }

    private static async Task<(ILiveVoiceSession Call, List<LiveEvent> Events)> OpenAsync(FakeEngines engines)
    {
        var client = new PipelineVoiceClient(engines, new ConfigurationBuilder().Build(), NullLogger<PipelineVoiceClient>.Instance);
        var call = await client.ConnectAsync(new LiveSetup("CALL INSTRUCTIONS", "Kore", SilenceMs: 800, Language: "en"), CancellationToken.None);
        var events = new List<LiveEvent>();
        _ = Task.Run(async () =>
        {
            await foreach (var ev in call.ReadEventsAsync(CancellationToken.None))
                lock (events) events.Add(ev);
        });
        return (call, events);
    }

    private static async Task<List<LiveEvent>> WaitForAsync(List<LiveEvent> events, Func<List<LiveEvent>, bool> condition)
    {
        for (var i = 0; i < 200; i++)
        {
            lock (events) if (condition(events)) return events.ToList();
            await Task.Delay(25);
        }
        lock (events) throw new TimeoutException(string.Join(", ", events.Select(e => e.GetType().Name)));
    }

    private static int Count<T>(List<LiveEvent> events) => events.OfType<T>().Count();

    [Fact]
    public async Task Une_phrase_entendue_recoit_une_replique_lue_puis_le_tour_se_termine()
    {
        var engines = new FakeEngines();
        var (call, events) = await OpenAsync(engines);

        await FeedAsync(call, Silence(200), Voice(800), Silence(1000));
        var seen = await WaitForAsync(events, e => Count<LiveTurnComplete>(e) == 1);

        Assert.Equal("I want eat a pizza", Assert.IsType<LiveInputTranscript>(seen[0]).Text);
        Assert.Equal("Sure, one pizza coming right up! Anything to drink with that?",
            string.Concat(seen.OfType<LiveOutputTranscript>().Select(t => t.Text)));
        Assert.Equal(4, Count<LiveAudio>(seen)); // deux phrases, chacune en deux morceaux
        Assert.All(seen.OfType<LiveAudio>(), a => Assert.Equal(2400, a.Pcm24k.Length));
        seen = await WaitForAsync(events, e => Count<LiveListening>(e) == 1);
        Assert.IsType<LiveTurnComplete>(seen[^2]);
        Assert.IsType<LiveListening>(seen[^1]); // la parole revient à l'apprenant

        Assert.StartsWith("CALL INSTRUCTIONS", engines.LastSystem);
        Assert.EndsWith(PipelineVoiceClient.SpeechNote, engines.LastSystem);
        Assert.Contains("LEARNER: I want eat a pizza", engines.Requests.Single());
        await call.DisposeAsync();
    }

    [Fact]
    public async Task La_phrase_est_preparee_pendant_le_silence_mais_rien_n_est_envoye_avant_sa_fin()
    {
        var engines = new FakeEngines();
        var (call, events) = await OpenAsync(engines);

        await FeedAsync(call, Voice(600), Silence(500));               // 500 ms sur les 800 prévues
        await WaitForAsync(events, _ => engines.Requests.Count == 1);  // transcrite, réplique demandée
        await Task.Delay(150);
        lock (events) Assert.Empty(events);

        await FeedAsync(call, Silence(400));                           // fin de parole confirmée
        var seen = await WaitForAsync(events, e => Count<LiveTurnComplete>(e) == 1);

        Assert.Equal("I want eat a pizza", Assert.IsType<LiveInputTranscript>(seen[0]).Text);
        Assert.Equal(4, Count<LiveAudio>(seen));
        Assert.Single(engines.HeardBytes);
        Assert.Single(engines.Requests);
        await call.DisposeAsync();
    }

    [Fact]
    public async Task Si_l_apprenant_reprend_pendant_le_silence_la_phrase_anticipee_est_abandonnee()
    {
        var engines = new FakeEngines();
        var (call, events) = await OpenAsync(engines);

        await FeedAsync(call, Voice(600), Silence(500));
        await WaitForAsync(events, _ => engines.Requests.Count == 1);
        await FeedAsync(call, Voice(600), Silence(1000));               // il n'avait pas fini
        var seen = await WaitForAsync(events, e => Count<LiveTurnComplete>(e) == 1);

        Assert.Single(seen.OfType<LiveInputTranscript>());
        Assert.Equal(2, engines.HeardBytes.Count);
        Assert.True(engines.HeardBytes[1] > engines.HeardBytes[0] + 600 * 32, "la phrase complète est transcrite à nouveau");
        Assert.Equal(2, engines.Requests.Count);
        await call.DisposeAsync();
    }

    [Fact]
    public async Task La_premiere_phrase_est_lue_avant_que_la_replique_soit_finie()
    {
        var engines = new FakeEngines { TextGate = new TaskCompletionSource() };
        var (call, events) = await OpenAsync(engines);

        await FeedAsync(call, Voice(600), Silence(1000));
        var seen = await WaitForAsync(events, e => Count<LiveAudio>(e) == 2);
        Assert.Equal("Sure, one pizza coming right up!", Assert.Single(seen.OfType<LiveOutputTranscript>()).Text);
        Assert.Empty(seen.OfType<LiveTurnComplete>());

        engines.TextGate.SetResult();
        seen = await WaitForAsync(events, e => Count<LiveTurnComplete>(e) == 1);
        Assert.Equal(4, Count<LiveAudio>(seen));
        await call.DisposeAsync();
    }

    [Fact]
    public async Task Le_partenaire_annonce_qu_il_prepare_sa_replique_avant_sa_voix_puis_rend_la_parole()
    {
        var engines = new FakeEngines();
        var (call, events) = await OpenAsync(engines);

        await FeedAsync(call, Silence(200), Voice(800), Silence(1000));
        var seen = await WaitForAsync(events, e => Count<LiveListening>(e) == 1);

        var thinking = seen.IndexOf(seen.OfType<LiveThinking>().Single());
        Assert.Equal(seen.IndexOf(seen.OfType<LiveInputTranscript>().Single()) + 1, thinking); // entendu, puis « il prépare »
        Assert.True(thinking < seen.IndexOf(seen.OfType<LiveAudio>().First()));
        Assert.IsType<LiveListening>(seen[^1]);
        await call.DisposeAsync();
    }

    [Fact]
    public async Task Une_replique_impossible_rend_quand_meme_la_parole()
    {
        var engines = new FakeEngines { ReplyError = new CoachAiException("indisponible") };
        var (call, events) = await OpenAsync(engines);

        await call.SendTextAsync("[The learner has just picked up the phone.]", CancellationToken.None);
        var seen = await WaitForAsync(events, e => Count<LiveListening>(e) == 1);

        Assert.IsType<LiveThinking>(seen[0]);
        Assert.Empty(seen.OfType<LiveAudio>());
        await call.DisposeAsync();
    }

    [Fact]
    public async Task Le_partenaire_parle_en_premier_sans_transcription()
    {
        var engines = new FakeEngines { Reply = "Hello! Welcome to the café. What can I get you?" };
        var (call, events) = await OpenAsync(engines);

        await call.SendTextAsync("[The learner has just picked up the phone.]", CancellationToken.None);
        var seen = await WaitForAsync(events, e => Count<LiveTurnComplete>(e) == 1);

        Assert.Empty(engines.HeardBytes);
        Assert.Empty(seen.OfType<LiveInputTranscript>());
        Assert.Contains("[The learner has just picked up the phone.]", engines.Requests.Single());
        Assert.Contains("(nothing yet)", engines.Requests.Single());

        // La réplique suivante connaît ce que le partenaire vient de dire.
        await FeedAsync(call, Voice(600), Silence(1000));
        await WaitForAsync(events, e => Count<LiveTurnComplete>(e) == 2);
        Assert.Contains("YOU: Hello! Welcome to the café. What can I get you?\nLEARNER: I want eat a pizza", engines.Requests[1]);
        await call.DisposeAsync();
    }

    [Fact]
    public async Task Si_l_apprenant_reprend_avant_la_transcription_les_deux_morceaux_sont_transcrits_ensemble()
    {
        var engines = new FakeEngines { HearGate = new TaskCompletionSource() };
        var (call, events) = await OpenAsync(engines);

        await FeedAsync(call, Voice(600), Silence(900));          // fin de phrase détectée, transcription en cours
        await FeedAsync(call, Voice(600));                         // il n'avait pas fini
        engines.HearGate.SetResult();
        await FeedAsync(call, Silence(1000));
        var seen = await WaitForAsync(events, e => Count<LiveTurnComplete>(e) == 1);

        Assert.Single(seen.OfType<LiveInputTranscript>());
        Assert.Equal(2, engines.HeardBytes.Count);
        Assert.True(engines.HeardBytes[1] > engines.HeardBytes[0] + 600 * 32, "le second envoi contient aussi le premier morceau");
        Assert.Single(engines.Requests);
        await call.DisposeAsync();
    }

    [Fact]
    public async Task Couper_la_parole_arrete_la_replique_et_garde_ce_qui_a_ete_dit()
    {
        var engines = new FakeEngines { SecondSentenceGate = new TaskCompletionSource() };
        var (call, events) = await OpenAsync(engines);

        await FeedAsync(call, Voice(600), Silence(1000));
        await WaitForAsync(events, e => Count<LiveAudio>(e) == 2);        // première phrase lue, seconde en attente
        await FeedAsync(call, Voice(400));                                  // l'apprenant coupe la parole
        var seen = await WaitForAsync(events, e => Count<LiveInterrupted>(e) == 1 && Count<LiveTurnComplete>(e) == 1);
        engines.SecondSentenceGate.SetResult();

        Assert.Equal("Sure, one pizza coming right up!", Assert.Single(seen.OfType<LiveOutputTranscript>()).Text);
        Assert.True(seen.IndexOf(seen.OfType<LiveInterrupted>().Single()) < seen.IndexOf(seen.OfType<LiveTurnComplete>().Single()));

        await FeedAsync(call, Silence(1000));
        await WaitForAsync(events, e => Count<LiveTurnComplete>(e) == 2);
        Assert.Contains("YOU: Sure, one pizza coming right up! —", engines.Requests[1]);
        Assert.Equal(2, Count<LiveAudio>(seen)); // la seconde phrase n'a jamais été envoyée
        await call.DisposeAsync();
    }

    [Fact]
    public async Task Si_le_modele_echoue_la_phrase_de_l_apprenant_est_gardee_et_l_appel_continue()
    {
        var engines = new FakeEngines { ReplyError = new CoachAiException("indisponible") };
        var (call, events) = await OpenAsync(engines);

        await FeedAsync(call, Voice(600), Silence(1000));
        var seen = await WaitForAsync(events, e => Count<LiveTurnComplete>(e) == 1);

        Assert.Single(seen.OfType<LiveInputTranscript>());
        Assert.Empty(seen.OfType<LiveAudio>());

        engines.ReplyError = null;
        await FeedAsync(call, Voice(600), Silence(1000));
        await WaitForAsync(events, e => Count<LiveTurnComplete>(e) == 2 && Count<LiveAudio>(e) == 4);
        await call.DisposeAsync();
    }

    [Fact]
    public async Task Sans_voix_du_serveur_le_navigateur_lit_chaque_phrase()
    {
        var engines = new FakeEngines { Mute = true };
        var (call, events) = await OpenAsync(engines);

        await FeedAsync(call, Voice(600), Silence(1000));
        var seen = await WaitForAsync(events, e => Count<LiveTurnComplete>(e) == 1);

        Assert.Empty(seen.OfType<LiveAudio>());
        var said = seen.OfType<LiveSay>().ToList();
        Assert.Equal(["Sure, one pizza coming right up!", "Anything to drink with that?"], said.Select(s => s.Text));
        Assert.All(said, s => Assert.Equal("en", s.Language));

        // Pendant la lecture par le navigateur, reprendre la parole arrête aussi cette voix.
        await FeedAsync(call, Voice(400));
        await WaitForAsync(events, e => Count<LiveInterrupted>(e) == 1);
        await call.DisposeAsync();
    }

    [Fact]
    public async Task Un_silence_transcrit_sans_mots_ne_cree_pas_de_tour()
    {
        var engines = new FakeEngines { Heard = " … " };
        var (call, events) = await OpenAsync(engines);

        await FeedAsync(call, Voice(600), Silence(1000));
        await WaitForAsync(events, _ => engines.HeardBytes.Count == 1);
        await Task.Delay(200);

        lock (events) Assert.IsType<LiveListening>(Assert.Single(events)); // pas de tour : la parole revient à l'apprenant
        Assert.Empty(engines.Requests);
        await call.DisposeAsync();
    }

    // ---------- Appel complet à travers l'API ----------

    [Fact]
    public async Task Un_appel_en_pipeline_passe_par_le_meme_relais_script_et_corrections()
    {
        var engines = new FakeEngines();
        await using var factory = new ApiFactory(Postgres.NewDatabase(), settings: new Dictionary<string, string> { ["Providers:Call:Use"] = "pipeline" });
        var app = factory.WithWebHostBuilder(b => b.ConfigureTestServices(s =>
        {
            s.RemoveAll<ILiveVoiceClient>();
            s.RemoveAll<ICallEngines>();
            s.AddSingleton<ICallEngines>(engines);
            s.AddSingleton<ILiveVoiceClient, PipelineVoiceClient>();
        }));
        var user = await ApiClient.NewUserAsync(factory);
        var session = await user.StartSessionAsync();
        var ticket = await user.PostAsync<CallTicketDto>($"/api/sessions/{session.Id}/call");

        using var ws = await app.Server.CreateWebSocketClient()
            .ConnectAsync(new Uri($"ws://localhost/api/calls/ws?ticket={Uri.EscapeDataString(ticket.Ticket)}"), CancellationToken.None);
        await ReceiveUntilAsync(ws, "turn"); // le partenaire ouvre la conversation

        var mic = (byte[])[.. Voice(700), .. Silence(1500)]; // niveau A2 : 1,2 s de silence
        for (var i = 0; i < mic.Length; i += 3200)
            await ws.SendAsync(mic.AsMemory(i, 3200), WebSocketMessageType.Binary, true, CancellationToken.None);

        var received = await ReceiveUntilAsync(ws, "correction");
        var turn = received.Single(f => f.Json?.GetProperty("type").GetString() == "turn").Json!.Value;
        Assert.Equal("I want eat a pizza", turn.GetProperty("learner").GetString());
        Assert.Equal("Sure, one pizza coming right up! Anything to drink with that?", turn.GetProperty("partner").GetString());
        Assert.Contains(received, f => f.Audio is { Length: 2400 });
        Assert.Equal(FakeCoachAiService.FixedFragment,
            received.Last().Json!.Value.GetProperty("corrections")[0].GetProperty("corrected").GetString());
        Assert.Contains("LEARNER LEVEL: A2", engines.LastSystem);

        // Sans voix du serveur, le navigateur reçoit les phrases à lire lui-même.
        engines.Mute = true;
        for (var i = 0; i < mic.Length; i += 3200)
            await ws.SendAsync(mic.AsMemory(i, 3200), WebSocketMessageType.Binary, true, CancellationToken.None);
        var muted = await ReceiveUntilAsync(ws, "turn");
        var say = muted.First(f => f.Json?.GetProperty("type").GetString() == "say").Json!.Value;
        Assert.Equal("Sure, one pizza coming right up!", say.GetProperty("text").GetString());
        Assert.Equal("en", say.GetProperty("lang").GetString());

        await ws.SendAsync(Encoding.UTF8.GetBytes("{\"type\":\"hangup\"}"), WebSocketMessageType.Text, true, CancellationToken.None);
        await ReceiveUntilAsync(ws, "ended");
        var reloaded = await user.GetAsync<Contracts.SessionDto>($"/api/sessions/{session.Id}");
        Assert.Contains(reloaded.Messages, m => m.Role == ChatRole.User && m.Content == "I want eat a pizza");
    }

    private sealed record Frame(JsonElement? Json, byte[]? Audio);

    private static async Task<List<Frame>> ReceiveUntilAsync(WebSocket ws, string type)
    {
        var frames = new List<Frame>();
        using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(15));
        while (true)
        {
            var buffer = new byte[64 * 1024];
            using var ms = new MemoryStream();
            WebSocketReceiveResult result;
            do
            {
                result = await ws.ReceiveAsync(buffer, timeout.Token);
                if (result.MessageType == WebSocketMessageType.Close) throw new InvalidOperationException("connexion fermée");
                ms.Write(buffer, 0, result.Count);
            } while (!result.EndOfMessage);
            var frame = result.MessageType == WebSocketMessageType.Text
                ? new Frame(JsonDocument.Parse(ms.ToArray()).RootElement.Clone(), null)
                : new Frame(null, ms.ToArray());
            frames.Add(frame);
            if (frame.Json?.GetProperty("type").GetString() == type) return frames;
        }
    }
}
