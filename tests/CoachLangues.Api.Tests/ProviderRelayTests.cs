using System.Net;
using System.Runtime.CompilerServices;
using System.Text;
using System.Text.Json.Nodes;
using CoachLangues.Api.Data;
using CoachLangues.Api.Services;
using CoachLangues.Api.Services.Providers;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging.Abstractions;

namespace CoachLangues.Api.Tests;

/// <summary>Relais de conversation (Groq), voix Google Cloud et quotas sans base : aucune requête ne sort.</summary>
public class ProviderRelayTests
{
    private static IConfiguration Config(Dictionary<string, string?> values) =>
        new ConfigurationBuilder().AddInMemoryCollection(values).Build();

    private static readonly User Learner = new()
    {
        Id = Guid.NewGuid(), Email = "lea@example.test", DisplayName = "Léa",
        NativeLanguage = "fr", TargetLanguage = "en", Level = CefrLevel.A2, Goal = "voyage",
    };

    private static readonly ConversationSession Session = new()
    {
        Id = Guid.NewGuid(), UserId = Learner.Id, User = Learner, TargetLanguage = "en",
        Scenario = new Scenario { Id = 1, Slug = "cafe", Title = "At the café", Description = "Order a drink", AiRole = "A friendly waiter." },
    };

    private static readonly List<ChatMessage> History =
    [
        new() { SessionId = Session.Id, Role = ChatRole.Assistant, Content = "Hello! What would you like?" },
        new() { SessionId = Session.Id, Role = ChatRole.User, Content = "A coffee please" },
    ];

    /// <summary>Faux transport : garde les corps envoyés et répond avec le statut et le texte demandés.</summary>
    private sealed class Capture(HttpStatusCode status, string response) : HttpMessageHandler
    {
        public List<string> Bodies { get; } = [];
        public List<HttpRequestMessage> Requests { get; } = [];
        protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken ct)
        {
            Requests.Add(request);
            Bodies.Add(request.Content is null ? "" : await request.Content.ReadAsStringAsync(ct));
            return new HttpResponseMessage(status) { Content = new StringContent(response, Encoding.UTF8, "application/json") };
        }
    }

    private sealed class Factory(HttpMessageHandler handler) : IHttpClientFactory
    {
        public HttpClient CreateClient(string name) => new(handler, disposeHandler: false) { BaseAddress = new Uri("https://service.invalid/") };
    }

    private static string GroqAnswer(string content) => new JsonObject
    {
        ["choices"] = new JsonArray { new JsonObject { ["message"] = new JsonObject { ["content"] = content }, ["finish_reason"] = "stop" } },
        ["usage"] = new JsonObject { ["prompt_tokens"] = 120, ["completion_tokens"] = 30 },
    }.ToJsonString();

    // ---------- Relais Groq ----------

    [Fact]
    public async Task Le_relais_groq_envoie_les_memes_consignes_avec_un_schema_de_reponse()
    {
        var handler = new Capture(HttpStatusCode.OK, GroqAnswer("""{"reply":"Here you go!","newWords":[]}"""));
        var ai = new GroqCoachService(new HttpClient(handler) { BaseAddress = new Uri("https://groq.invalid/") },
            Config(new() { ["Groq:ApiKey"] = "cle" }), NullLogger<GroqCoachService>.Instance);

        var turn = await ai.NextTurnAsync(Session, Learner, History);

        Assert.Equal("Here you go!", turn.Reply);
        var body = JsonNode.Parse(handler.Bodies.Single())!;
        Assert.Equal("openai/gpt-oss-20b", (string?)body["model"]);
        Assert.Equal("json_schema", (string?)body["response_format"]!["type"]);
        Assert.Equal("low", (string?)body["reasoning_effort"]);
        var messages = body["messages"]!.AsArray();
        Assert.Equal("system", (string?)messages[0]!["role"]);
        Assert.StartsWith(CoachPrompt.System, (string?)messages[0]!["content"]);
        Assert.Equal(CoachPrompt.Opening, (string?)messages[1]!["content"]);
        Assert.Equal("A coffee please", (string?)messages[^1]!["content"]);
        Assert.Equal("Bearer cle", handler.Requests.Single().Headers.Authorization?.ToString());
    }

    [Fact]
    public async Task Le_relais_groq_signale_la_saturation()
    {
        var ai = new GroqCoachService(new HttpClient(new Capture(HttpStatusCode.TooManyRequests, "{}")) { BaseAddress = new Uri("https://groq.invalid/") },
            Config(new() { ["Groq:ApiKey"] = "cle" }), NullLogger<GroqCoachService>.Instance);
        await Assert.ThrowsAsync<CoachAiRateLimitException>(() => ai.GenerateAsync("system", "request", """{"type":"object"}""", 100));
    }

    // ---------- Modèle principal et relais ----------

    /// <summary>Faux modèle : répond son nom, ou lève l'erreur demandée.</summary>
    private sealed class Model(string name, Exception? error = null) : ICoachAiService
    {
        public int Calls;
        private Task<T> Answer<T>(T value) { Calls++; return error is null ? Task.FromResult(value) : Task.FromException<T>(error); }
        public Task<CoachTurn> NextTurnAsync(ConversationSession s, User u, IReadOnlyList<ChatMessage> h, CancellationToken ct = default) => Answer(new CoachTurn(name, [], []));
        public Task<LineCheck> CheckLineAsync(ConversationSession s, User u, string? p, string l, bool spoken, CancellationToken ct = default) => Answer(new LineCheck([], name));
        public Task<string> GenerateAsync(string system, string request, string schema, int maxTokens, CancellationToken ct = default) => Answer(name);
        public Task<SessionFeedback> SummarizeAsync(ConversationSession s, User u, IReadOnlyList<ChatMessage> h, CancellationToken ct = default) => Answer(new SessionFeedback(1, name, [], [], ""));
        public Task<string> TranscribeAsync(byte[] a, string m, string l, CancellationToken ct = default) => Answer(name);

        /// <summary>Attente avant le premier morceau de réplique (modèle trop lent).</summary>
        public int DelayMs { get; init; }

        public async IAsyncEnumerable<string> StreamReplyAsync(string system, string request, int maxTokens, [EnumeratorCancellation] CancellationToken ct = default)
        {
            Calls++;
            await Task.Delay(DelayMs, ct);
            if (error is not null) throw error;
            yield return name;
            yield return " !";
        }
    }

    private static QuotaGuard Quotas(Dictionary<string, string?>? values = null) =>
        new(new ServiceCollection().BuildServiceProvider().GetRequiredService<IServiceScopeFactory>(), Config(values ?? new()), NullLogger<QuotaGuard>.Instance);

    [Fact]
    public async Task Le_modele_principal_repond_tant_qu_il_n_est_pas_sature()
    {
        var primary = new Model("gemini");
        var relay = new Model("groq");
        var ai = new FallbackCoachAiService(primary, "gemini", relay, "groq", Quotas(), NullLogger<FallbackCoachAiService>.Instance);

        Assert.Equal("gemini", (await ai.NextTurnAsync(Session, Learner, History)).Reply);
        Assert.Equal(0, relay.Calls);
    }

    [Fact]
    public async Task Saturé_le_modele_principal_passe_la_main_au_relais_puis_est_mis_de_cote()
    {
        var primary = new Model("gemini", new CoachAiRateLimitException("saturé"));
        var relay = new Model("groq");
        var ai = new FallbackCoachAiService(primary, "gemini", relay, "groq", Quotas(), NullLogger<FallbackCoachAiService>.Instance);

        Assert.Equal("groq", (await ai.NextTurnAsync(Session, Learner, History)).Reply);
        Assert.Equal("groq", await ai.GenerateAsync("s", "r", "{}", 10));

        Assert.Equal(1, primary.Calls); // la seconde demande va directement au relais (pause d'une minute)
        Assert.Equal(2, relay.Calls);
    }

    [Fact]
    public async Task Une_autre_erreur_du_modele_principal_n_est_pas_masquee()
    {
        var primary = new Model("gemini", new CoachAiException("indisponible"));
        var relay = new Model("groq");
        var ai = new FallbackCoachAiService(primary, "gemini", relay, "groq", Quotas(), NullLogger<FallbackCoachAiService>.Instance);

        await Assert.ThrowsAsync<CoachAiException>(() => ai.SummarizeAsync(Session, Learner, History));
        Assert.Equal(0, relay.Calls);
    }

    // ---------- Répliques d'appel en flux ----------

    [Fact]
    public void Seules_les_voix_Chirp_3_HD_sont_lues_en_flux()
    {
        var chirp = new Dictionary<string, string?> { ["GoogleTts:Voices:fr"] = "fr-FR-Chirp3-HD-Kore" };
        var tts = GoogleTts(new Capture(HttpStatusCode.OK, "{}"), chirp);
        Assert.True(tts.CanStream("fr"));
        Assert.False(tts.CanStream("en")); // WaveNet par défaut : génération en une fois
        Assert.False(GoogleTts(new Capture(HttpStatusCode.OK, "{}"), new(chirp) { ["GoogleTts:Streaming"] = "false" }).CanStream("fr"));
    }

    private static async Task<string> ReadAll(IAsyncEnumerable<string> stream)
    {
        var text = new StringBuilder();
        await foreach (var chunk in stream) text.Append(chunk);
        return text.ToString();
    }

    [Fact]
    public async Task Une_replique_d_appel_vient_du_modele_principal_en_flux()
    {
        var primary = new Model("gemini");
        var relay = new Model("groq");
        var ai = new FallbackCoachAiService(primary, "gemini", relay, "groq", Quotas(), NullLogger<FallbackCoachAiService>.Instance);

        Assert.Equal("gemini !", await ReadAll(ai.StreamReplyAsync("s", "r", 100)));
        Assert.Equal(0, relay.Calls);
    }

    [Fact]
    public async Task Pendant_un_appel_toute_erreur_du_modele_principal_passe_au_relais()
    {
        var primary = new Model("gemini", new CoachAiException("indisponible"));
        var relay = new Model("groq");
        var ai = new FallbackCoachAiService(primary, "gemini", relay, "groq", Quotas(), NullLogger<FallbackCoachAiService>.Instance);

        Assert.Equal("groq !", await ReadAll(ai.StreamReplyAsync("s", "r", 100)));
    }

    [Fact]
    public async Task Pendant_un_appel_un_modele_principal_lent_est_double_par_le_relais_le_plus_rapide_gagne()
    {
        var primary = new Model("gemini") { DelayMs = 5000 };
        var relay = new Model("groq");
        var ai = new FallbackCoachAiService(primary, "gemini", relay, "groq", Quotas(), NullLogger<FallbackCoachAiService>.Instance,
            streamHedgeDelay: TimeSpan.FromMilliseconds(100));

        var clock = System.Diagnostics.Stopwatch.StartNew();
        Assert.Equal("groq !", await ReadAll(ai.StreamReplyAsync("s", "r", 100)));
        Assert.True(clock.ElapsedMilliseconds < 2000, "le modèle lent est annulé, pas attendu");

        // Le modèle principal un peu lent mais plus rapide que le relais garde la main.
        var slowRelay = new Model("groq") { DelayMs = 3000 };
        ai = new FallbackCoachAiService(new Model("gemini") { DelayMs = 300 }, "gemini", slowRelay, "groq", Quotas(),
            NullLogger<FallbackCoachAiService>.Instance, streamHedgeDelay: TimeSpan.FromMilliseconds(100));
        Assert.Equal("gemini !", await ReadAll(ai.StreamReplyAsync("s", "r", 100)));
        Assert.Equal(1, slowRelay.Calls);
    }

    [Fact]
    public async Task Pendant_un_appel_si_les_deux_modeles_echouent_l_erreur_remonte()
    {
        var ai = new FallbackCoachAiService(new Model("gemini", new CoachAiException("panne")), "gemini",
            new Model("groq", new CoachAiException("panne")), "groq", Quotas(), NullLogger<FallbackCoachAiService>.Instance);
        await Assert.ThrowsAsync<CoachAiException>(() => ReadAll(ai.StreamReplyAsync("s", "r", 100)));
    }

    [Fact]
    public async Task Gemini_ecrit_la_replique_d_appel_en_flux()
    {
        const string events = """
            data: {"candidates":[{"content":{"parts":[{"text":"Sure, one "}],"role":"model"}}]}

            data: {"candidates":[{"content":{"parts":[{"text":"pizza!"}],"role":"model"},"finishReason":"STOP"}]}

            data: {"candidates":[],"usageMetadata":{"promptTokenCount":700,"candidatesTokenCount":5}}

            """;
        var handler = new Capture(HttpStatusCode.OK, events);
        var ai = new GeminiCoachService(new HttpClient(handler) { BaseAddress = new Uri("https://gemini.invalid/") },
            Config(new() { ["Gemini:ApiKey"] = "cle" }), NullLogger<GeminiCoachService>.Instance);

        Assert.Equal("Sure, one pizza!", await ReadAll(ai.StreamReplyAsync("system", "request", 400)));
        var request = handler.Requests.Single();
        Assert.EndsWith(":streamGenerateContent?alt=sse", request.RequestUri!.PathAndQuery);
        var body = JsonNode.Parse(handler.Bodies.Single())!;
        Assert.Null(body["generationConfig"]!["responseJsonSchema"]); // texte simple, pas de JSON
        Assert.Equal("system", (string?)body["systemInstruction"]!["parts"]![0]!["text"]);
    }

    [Fact]
    public async Task Gemini_sature_pendant_un_appel_le_signale_sans_attendre()
    {
        var ai = new GeminiCoachService(new HttpClient(new Capture(HttpStatusCode.TooManyRequests, "{}")) { BaseAddress = new Uri("https://gemini.invalid/") },
            Config(new() { ["Gemini:ApiKey"] = "cle" }), NullLogger<GeminiCoachService>.Instance);
        await Assert.ThrowsAsync<CoachAiRateLimitException>(() => ReadAll(ai.StreamReplyAsync("system", "request", 400)));
    }

    [Fact]
    public async Task Le_relais_groq_ecrit_la_replique_d_appel_en_flux()
    {
        const string events = """
            data: {"choices":[{"delta":{"role":"assistant"}}]}

            data: {"choices":[{"delta":{"content":"Here you "}}]}

            data: {"choices":[{"delta":{"content":"go!"}}]}

            data: {"choices":[],"usage":{"prompt_tokens":120,"completion_tokens":3}}

            data: [DONE]

            """;
        var handler = new Capture(HttpStatusCode.OK, events);
        var ai = new GroqCoachService(new HttpClient(handler) { BaseAddress = new Uri("https://groq.invalid/") },
            Config(new() { ["Groq:ApiKey"] = "cle" }), NullLogger<GroqCoachService>.Instance);

        Assert.Equal("Here you go!", await ReadAll(ai.StreamReplyAsync("system", "request", 400)));
        var body = JsonNode.Parse(handler.Bodies.Single())!;
        Assert.True((bool?)body["stream"]);
        Assert.Null(body["response_format"]);
    }

    [Fact]
    public async Task La_transcription_reste_au_modele_principal()
    {
        var primary = new Model("gemini", new CoachAiRateLimitException("saturé"));
        var relay = new Model("groq");
        var ai = new FallbackCoachAiService(primary, "gemini", relay, "groq", Quotas(), NullLogger<FallbackCoachAiService>.Instance);

        await Assert.ThrowsAsync<CoachAiRateLimitException>(() => ai.TranscribeAsync([1], "audio/wav", "en"));
        Assert.Equal(0, relay.Calls);
    }

    // ---------- Voix Google Cloud ----------

    private static GoogleCloudTextToSpeech GoogleTts(Capture handler, Dictionary<string, string?>? extra = null)
    {
        var values = new Dictionary<string, string?> { ["GoogleTts:ApiKey"] = "cle" };
        foreach (var (k, v) in extra ?? new()) values[k] = v;
        var config = Config(values);
        return new GoogleCloudTextToSpeech(new Factory(handler), new AiUsageLog(null!, config, NullLogger<AiUsageLog>.Instance), config,
            NullLogger<GoogleCloudTextToSpeech>.Instance);
    }

    [Fact]
    public async Task La_voix_google_demande_la_voix_de_la_langue_en_wav()
    {
        var wav = new byte[] { (byte)'R', (byte)'I', (byte)'F', (byte)'F', 1, 2, 3 };
        var handler = new Capture(HttpStatusCode.OK, new JsonObject { ["audioContent"] = Convert.ToBase64String(wav) }.ToJsonString());
        var tts = GoogleTts(handler);

        var audio = await tts.SynthesizeAsync("Bonjour, une table pour deux ?", "fr", CancellationToken.None);

        Assert.Equal(wav, audio);
        var body = JsonNode.Parse(handler.Bodies.Single())!;
        Assert.Equal("Bonjour, une table pour deux ?", (string?)body["input"]!["text"]);
        Assert.Equal("fr-FR-Wavenet-F", (string?)body["voice"]!["name"]);
        Assert.Equal("fr-FR", (string?)body["voice"]!["languageCode"]);
        Assert.Equal("LINEAR16", (string?)body["audioConfig"]!["audioEncoding"]);
        Assert.Equal("cle", handler.Requests.Single().Headers.GetValues("x-goog-api-key").Single());
    }

    [Fact]
    public async Task Une_voix_configuree_remplace_la_voix_par_defaut_et_change_l_etiquette_du_cache()
    {
        var handler = new Capture(HttpStatusCode.OK, new JsonObject { ["audioContent"] = Convert.ToBase64String([1]) }.ToJsonString());
        var tts = GoogleTts(handler, new() { ["GoogleTts:Voices:fr"] = "fr-FR-Chirp3-HD-Kore" });

        await tts.SynthesizeAsync("Merci beaucoup.", "fr", CancellationToken.None);

        Assert.Equal("fr-FR-Chirp3-HD-Kore", (string?)JsonNode.Parse(handler.Bodies.Single())!["voice"]!["name"]);
        Assert.Equal("google-tts|fr-FR-Chirp3-HD-Kore", tts.CacheTag("fr"));
        Assert.Equal(30.0, tts.PricePerMillion("fr-FR-Chirp3-HD-Kore"));
        Assert.Equal(4.0, tts.PricePerMillion("fr-FR-Wavenet-F"));
    }

    [Fact]
    public async Task Si_la_voix_google_echoue_elle_rend_la_main()
    {
        var tts = GoogleTts(new Capture(HttpStatusCode.Forbidden, "{}"));
        Assert.Null(await tts.SynthesizeAsync("Hello there.", "en", CancellationToken.None));
    }

    // ---------- Configuration ----------

    [Fact]
    public void Les_relais_et_la_chaine_de_voix_viennent_de_la_configuration()
    {
        var s = new ProviderSettings(Config(new()
        {
            ["Providers:Chat:Fallback:0"] = "groq",
            ["Providers:Tts:Use"] = "google-tts",
            ["Providers:Tts:Fallback:0"] = "gemini-tts",
            ["Groq:ApiKey"] = "cle", ["GoogleTts:ApiKey"] = "cle",
            ["Providers:Accounts:groq:Tier"] = "free",
        }));

        Assert.Equal(["groq"], s.ChatFallback);
        Assert.Equal(["google-tts", "gemini-tts"], s.TtsChain);
        Assert.Contains(s.ActiveAccounts(), a => a.Name == "groq");
        Assert.Contains(s.ActiveAccounts(), a => a.Name == "google-tts");
        // Relais gratuit en production : refusé comme tout compte gratuit sollicité.
        Assert.Contains(ProviderGuard.Check(s, isProduction: true).Errors, e => e.Contains("« groq »"));
    }

    [Fact]
    public void Le_moteur_d_appel_vient_de_la_configuration()
    {
        Assert.Equal("gemini-live", new ProviderSettings(Config(new())).Call);

        // Pipeline avec Claude, Whisper et la voix Google : le compte Gemini n'est plus sollicité.
        var pipeline = new ProviderSettings(Config(new()
        {
            ["Providers:Call:Use"] = "pipeline", ["Providers:Chat:Use"] = "claude", ["Providers:Tts:Use"] = "google-tts",
            ["Gemini:ApiKey"] = "cle", ["Anthropic:ApiKey"] = "cle", ["Speech:WhisperApiKey"] = "cle", ["GoogleTts:ApiKey"] = "cle",
            ["Providers:Stt:Fallback:0"] = "whisper",
        }));
        Assert.DoesNotContain(pipeline.ActiveAccounts(), a => a.Name == "gemini");

        var unknown = new ProviderSettings(Config(new() { ["Providers:Call:Use"] = "inconnu" }));
        Assert.Contains(ProviderGuard.Check(unknown, isProduction: false).Errors, e => e.Contains("Providers:Call:Use"));
    }

    [Fact]
    public void Un_relais_inconnu_est_refuse()
    {
        var s = new ProviderSettings(Config(new() { ["Providers:Chat:Fallback:0"] = "inconnu" }));
        Assert.NotEmpty(ProviderGuard.Check(s, isProduction: false).Errors);
    }

    [Fact]
    public void Le_compte_d_une_mesure_se_deduit_du_modele()
    {
        Assert.Equal("gemini", ProviderSettings.AccountOfModel("gemini-3.8-live"));
        Assert.Equal("anthropic", ProviderSettings.AccountOfModel("claude-haiku-5-5"));
        Assert.Null(ProviderSettings.AccountOfModel("whisper-large-v3-turbo"));
    }

    [Fact]
    public async Task Un_compte_sans_plafond_n_est_jamais_bloque()
    {
        Assert.Equal(QuotaLevel.Ok, await Quotas().LevelAsync("gemini"));
    }

    [Fact]
    public void Le_cout_whisper_compte_la_duree_minimale_facturee()
    {
        var log = new AiUsageLog(null!, Config(new()), NullLogger<AiUsageLog>.Instance);
        Assert.Equal(10.0 / 3600 * 0.04, log.WhisperCost(3), 12);   // 3 s facturées 10 s
        Assert.Equal(30.0 / 3600 * 0.04, log.WhisperCost(30), 12);
    }
}
