using System.Net;
using System.Net.Http.Json;
using CoachLangues.Api.Services;
using CoachLangues.Api.Services.Providers;
using CoachLangues.Api.Tests.Infrastructure;
using Microsoft.AspNetCore.TestHost;
using Microsoft.Extensions.DependencyInjection;

namespace CoachLangues.Api.Tests;

/// <summary>Voix naturelle : une phrase demandée plusieurs fois en même temps n'est générée qu'une fois.</summary>
public class SpeechSynthesisTests(PostgresFixture postgres) : ApiTestBase(postgres)
{
    private PostgresFixture Postgres { get; } = postgres;

    /// <summary>Faux modèle de voix : compte les générations par texte ; les réponses attendent <see cref="Release"/>.</summary>
    private sealed class FakeTts : HttpMessageHandler
    {
        private readonly TaskCompletionSource _gate = new(TaskCreationOptions.RunContinuationsAsynchronously);
        public int Calls;
        public HttpStatusCode Status { get; set; } = HttpStatusCode.OK;
        public void Release() => _gate.TrySetResult();

        protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken ct)
        {
            Interlocked.Increment(ref Calls);
            await _gate.Task.WaitAsync(ct);
            if (Status != HttpStatusCode.OK) return new HttpResponseMessage(Status);
            var pcm = Convert.ToBase64String(new byte[480]);
            return new HttpResponseMessage(HttpStatusCode.OK)
            {
                Content = JsonContent.Create(new
                {
                    candidates = new[] { new { content = new { parts = new[] { new { inlineData = new { mimeType = "audio/pcm", data = pcm } } } } } },
                    usageMetadata = new { promptTokenCount = 10, candidatesTokenCount = 100 },
                }),
            };
        }
    }

    private async Task<(ApiFactory Factory, HttpClient Http, FakeTts Tts)> StartAsync(params (string Key, string Value)[] extra)
    {
        var tts = new FakeTts();
        var settings = new Dictionary<string, string> { ["Gemini:ApiKey"] = "cle-de-test" };
        foreach (var (key, value) in extra) settings[key] = value;
        var factory = new ApiFactory(Postgres.NewDatabase(), settings: settings);
        var app = factory.WithWebHostBuilder(b => b.ConfigureTestServices(s =>
            s.AddHttpClient(SpeechSynthesizer.HttpClientName).ConfigurePrimaryHttpMessageHandler(() => tts)));
        var user = await ApiClient.NewUserAsync(factory);
        var http = app.CreateClient();
        http.DefaultRequestHeaders.Authorization = user.Http.DefaultRequestHeaders.Authorization;
        return (factory, http, tts);
    }

    private static Task<HttpResponseMessage> Speak(HttpClient http, string text) =>
        http.PostAsJsonAsync("/api/speech/speak", new { text });

    [Fact]
    public async Task Une_phrase_demandee_trois_fois_en_meme_temps_n_est_generee_qu_une_fois()
    {
        var (factory, http, tts) = await StartAsync();
        await using var _ = factory;
        var text = $"One coffee with milk, please ({Guid.NewGuid():N}).";

        var requests = Enumerable.Range(0, 3).Select(_ => Speak(http, text)).ToList();
        await WaitUntil(() => tts.Calls >= 1);
        await Task.Delay(200); // laisse aux autres demandes le temps d'arriver pendant la génération
        tts.Release();
        var responses = await Task.WhenAll(requests);

        Assert.All(responses, r => Assert.Equal(HttpStatusCode.OK, r.StatusCode));
        var audio = await Task.WhenAll(responses.Select(r => r.Content.ReadAsByteArrayAsync()));
        Assert.All(audio, a => Assert.Equal(audio[0], a));
        Assert.Equal(1, tts.Calls);
    }

    [Fact]
    public async Task Des_phrases_differentes_sont_generees_chacune()
    {
        var (factory, http, tts) = await StartAsync();
        await using var _ = factory;
        tts.Release();

        var a = await Speak(http, $"Good morning ({Guid.NewGuid():N}).");
        var b = await Speak(http, $"Good evening ({Guid.NewGuid():N}).");

        Assert.Equal(HttpStatusCode.OK, a.StatusCode);
        Assert.Equal(HttpStatusCode.OK, b.StatusCode);
        Assert.Equal(2, tts.Calls);
    }

    [Fact]
    public async Task Si_la_generation_partagee_echoue_chaque_demande_reessaie_comme_avant()
    {
        var (factory, http, tts) = await StartAsync();
        await using var _ = factory;
        tts.Status = HttpStatusCode.ServiceUnavailable;
        var text = $"Where is the station ({Guid.NewGuid():N})?";

        var requests = Enumerable.Range(0, 2).Select(_ => Speak(http, text)).ToList();
        await WaitUntil(() => tts.Calls >= 1);
        await Task.Delay(200);
        tts.Release();
        var responses = await Task.WhenAll(requests);

        // Aucune n'obtient d'audio (service en panne) ; la demande en attente a fait son propre essai.
        Assert.All(responses, r => Assert.Equal(HttpStatusCode.ServiceUnavailable, r.StatusCode));
        Assert.Equal(2, tts.Calls);
    }

    [Fact]
    public async Task Sans_moteur_de_voix_le_navigateur_lit_avec_sa_propre_voix()
    {
        var (factory, http, tts) = await StartAsync(("Providers:Tts:Use", "none"));
        await using var _ = factory;
        tts.Release();

        var res = await Speak(http, $"See you tomorrow ({Guid.NewGuid():N}).");

        Assert.Equal(HttpStatusCode.ServiceUnavailable, res.StatusCode);
        Assert.Equal(0, tts.Calls);
    }

    /// <summary>Voix Google Cloud factice : compte les appels et répond avec le statut voulu.</summary>
    private sealed class FakeGoogle(HttpStatusCode status) : HttpMessageHandler
    {
        public int Calls;
        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken ct)
        {
            Interlocked.Increment(ref Calls);
            return Task.FromResult(status != HttpStatusCode.OK
                ? new HttpResponseMessage(status)
                : new HttpResponseMessage(HttpStatusCode.OK) { Content = JsonContent.Create(new { audioContent = Convert.ToBase64String(new byte[64]) }) });
        }
    }

    private async Task<(ApiFactory Factory, HttpClient Http, FakeTts Gemini, FakeGoogle Google, IServiceProvider Services)> StartGoogleAsync(
        HttpStatusCode googleStatus, params (string Key, string Value)[] extra)
    {
        var gemini = new FakeTts();
        var google = new FakeGoogle(googleStatus);
        var settings = new Dictionary<string, string>
        {
            ["Gemini:ApiKey"] = "cle-de-test", ["GoogleTts:ApiKey"] = "cle-de-test",
            ["Providers:Tts:Use"] = "google-tts", ["Providers:Tts:Fallback:0"] = "gemini-tts",
        };
        foreach (var (key, value) in extra) settings[key] = value;
        var factory = new ApiFactory(Postgres.NewDatabase(), settings: settings);
        var app = factory.WithWebHostBuilder(b => b.ConfigureTestServices(s =>
        {
            s.AddHttpClient(SpeechSynthesizer.HttpClientName).ConfigurePrimaryHttpMessageHandler(() => gemini);
            s.AddHttpClient(GoogleCloudTextToSpeech.HttpClientName).ConfigurePrimaryHttpMessageHandler(() => google);
        }));
        var user = await ApiClient.NewUserAsync(factory);
        var http = app.CreateClient();
        http.DefaultRequestHeaders.Authorization = user.Http.DefaultRequestHeaders.Authorization;
        gemini.Release();
        return (factory, http, gemini, google, app.Services);
    }

    [Fact]
    public async Task La_voix_google_lit_d_abord_quand_elle_est_choisie()
    {
        var (factory, http, gemini, google, _) = await StartGoogleAsync(HttpStatusCode.OK);
        await using var _ = factory;

        var res = await Speak(http, $"Table for two, please ({Guid.NewGuid():N}).");

        Assert.Equal(HttpStatusCode.OK, res.StatusCode);
        Assert.Equal(1, google.Calls);
        Assert.Equal(0, gemini.Calls);
    }

    [Fact]
    public async Task Si_la_voix_google_echoue_la_voix_gemini_prend_le_relais()
    {
        var (factory, http, gemini, google, _) = await StartGoogleAsync(HttpStatusCode.Forbidden);
        await using var _ = factory;

        var res = await Speak(http, $"The bill, please ({Guid.NewGuid():N}).");

        Assert.Equal(HttpStatusCode.OK, res.StatusCode);
        Assert.Equal(1, google.Calls);
        Assert.Equal(1, gemini.Calls);
    }

    [Fact]
    public async Task Quand_le_quota_google_est_atteint_la_voix_gemini_lit_sans_appeler_google()
    {
        var (factory, http, gemini, google, _) = await StartGoogleAsync(HttpStatusCode.OK,
            ("Providers:Accounts:google-tts:Limits:Monthly:Characters", "1000"));
        await using var _ = factory;
        using (var scope = factory.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<CoachLangues.Api.Data.AppDbContext>();
            db.AiUsages.Add(new CoachLangues.Api.Data.AiUsage { Action = "tts", Model = "en-US-Wavenet-F", Provider = "google-tts", Characters = 1000 });
            await db.SaveChangesAsync();
        }

        var res = await Speak(http, $"Is breakfast included ({Guid.NewGuid():N})?");

        Assert.Equal(HttpStatusCode.OK, res.StatusCode);
        Assert.Equal(0, google.Calls);
        Assert.Equal(1, gemini.Calls);
    }

    [Fact]
    public async Task Une_voix_saturee_est_mise_en_pause_sans_couper_les_autres()
    {
        var (factory, http, gemini, google, services) = await StartGoogleAsync(System.Net.HttpStatusCode.TooManyRequests);
        await using var _ = factory;

        var first = await Speak(http, $"Two tickets, please ({Guid.NewGuid():N}).");
        var second = await Speak(http, $"Which platform is it ({Guid.NewGuid():N})?");

        Assert.Equal(HttpStatusCode.OK, first.StatusCode);
        Assert.Equal(HttpStatusCode.OK, second.StatusCode);
        Assert.Equal(1, google.Calls);   // refusée une fois, puis laissée tranquille pendant la pause
        Assert.Equal(2, gemini.Calls);
        // Seul le moteur de voix est en pause, pas le compte Gemini (la conversation a ses propres limites).
        var quotas = services.GetRequiredService<QuotaGuard>();
        Assert.True(quotas.IsPaused("google-tts"));
        Assert.Equal(QuotaLevel.Ok, await quotas.LevelAsync("gemini"));
    }

    private static async Task WaitUntil(Func<bool> condition)
    {
        for (var i = 0; i < 100 && !condition(); i++) await Task.Delay(50);
        Assert.True(condition());
    }
}
