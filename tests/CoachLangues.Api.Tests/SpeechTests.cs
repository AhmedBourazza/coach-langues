using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using CoachLangues.Api.Services;
using CoachLangues.Api.Tests.Infrastructure;
using Microsoft.AspNetCore.TestHost;
using Microsoft.Extensions.DependencyInjection;

namespace CoachLangues.Api.Tests;

/// <summary>Transcription côté serveur : moteur Whisper, et secours quand il échoue.</summary>
public class SpeechTests(PostgresFixture postgres) : ApiTestBase(postgres)
{
    private PostgresFixture Postgres { get; } = postgres;

    /// <summary>Faux service Whisper : répond le statut et le texte demandés, et garde la dernière requête.</summary>
    private sealed class FakeWhisper(HttpStatusCode status, string text) : HttpMessageHandler
    {
        public string? LastForm { get; private set; }
        public string? LastAuth { get; private set; }
        protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken ct)
        {
            LastAuth = request.Headers.Authorization?.ToString();
            LastForm = await request.Content!.ReadAsStringAsync(ct);
            return new HttpResponseMessage(status) { Content = JsonContent.Create(new { text }) };
        }
    }

    /// <summary>Faux Whisper qui répond selon la requête (avec ou sans contexte, langue imposée ou non) ; garde toutes les requêtes.</summary>
    private sealed class ScriptedWhisper(Func<string, object> respond) : HttpMessageHandler
    {
        public List<string> Forms { get; } = [];
        protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken ct)
        {
            var form = await request.Content!.ReadAsStringAsync(ct);
            lock (Forms) Forms.Add(form);
            return new HttpResponseMessage(HttpStatusCode.OK) { Content = JsonContent.Create(respond(form)) };
        }
    }

    private static bool HasField(string form, string name) => form.Contains($"name={name}\r\n") || form.Contains($"name=\"{name}\"");

    private static MultipartFormDataContent Wav(string? context = null)
    {
        var wav = new byte[2000];
        "RIFF"u8.CopyTo(wav);
        "WAVE"u8.CopyTo(wav.AsSpan(8));
        var file = new ByteArrayContent(wav);
        file.Headers.ContentType = new MediaTypeHeaderValue("audio/wav");
        var form = new MultipartFormDataContent { { file, "audio", "dictee.wav" } };
        if (context is not null) form.Add(new StringContent(context), "context");
        return form;
    }

    private async Task<JsonElement> TranscribeWith(HttpMessageHandler whisper, string? context = null)
    {
        await using var factory = new ApiFactory(Postgres.NewDatabase(), settings: new Dictionary<string, string> { ["Speech:WhisperApiKey"] = "cle-de-test" });
        await using var app = factory.WithWebHostBuilder(b => b.ConfigureTestServices(s =>
            s.AddHttpClient(SpeechTranscriber.HttpClientName).ConfigurePrimaryHttpMessageHandler(() => whisper)));
        var user = await ApiClient.NewUserAsync(factory);
        var http = app.CreateClient();
        http.DefaultRequestHeaders.Authorization = user.Http.DefaultRequestHeaders.Authorization;
        var res = await http.PostAsync("/api/speech/transcribe", Wav(context));
        Assert.Equal(HttpStatusCode.OK, res.StatusCode);
        return await res.Content.ReadFromJsonAsync<JsonElement>();
    }

    [Fact]
    public async Task Whisper_transcrit_la_langue_apprise_sans_l_imposer()
    {
        var whisper = new FakeWhisper(HttpStatusCode.OK, " I would like a coffee. ");
        await using var factory = new ApiFactory(Postgres.NewDatabase(), settings: new Dictionary<string, string> { ["Speech:WhisperApiKey"] = "cle-de-test" });
        await using var app = factory.WithWebHostBuilder(b => b.ConfigureTestServices(s =>
            s.AddHttpClient(SpeechTranscriber.HttpClientName).ConfigurePrimaryHttpMessageHandler(() => whisper)));
        var user = await ApiClient.NewUserAsync(factory);
        var http = app.CreateClient();
        http.DefaultRequestHeaders.Authorization = user.Http.DefaultRequestHeaders.Authorization;

        var res = await http.PostAsync("/api/speech/transcribe", Wav());
        var text = (await res.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("text").GetString();

        Assert.Equal("I would like a coffee.", text);
        Assert.Equal("Bearer cle-de-test", whisper.LastAuth);
        Assert.Contains("whisper-large-v3-turbo", whisper.LastForm);
        // Langue détectée, jamais imposée : imposée, Whisper traduit une phrase dite dans une autre langue.
        Assert.False(HasField(whisper.LastForm!, "language"));
    }

    [Fact]
    public async Task Une_phrase_dite_dans_une_autre_langue_est_ecrite_telle_quelle_jamais_traduite()
    {
        // Comportement réel observé : avec la langue imposée, ou avec un contexte en anglais, Whisper traduit.
        var whisper = new ScriptedWhisper(form =>
            HasField(form, "language") || HasField(form, "prompt")
                ? new { text = "I would like a coffee and a croissant, please.", language = "French", segments = new[] { new { avg_logprob = -0.4 } } }
                : new { text = "Je voudrais un café et un croissant, s'il vous plaît.", language = "French", segments = new[] { new { avg_logprob = -0.08 } } });

        var result = await TranscribeWith(whisper, context: "Hello! What would you like to drink?");

        Assert.Equal("Je voudrais un café et un croissant, s'il vous plaît.", result.GetProperty("text").GetString());
        Assert.True(result.GetProperty("otherLanguage").GetBoolean()); // le navigateur peut le dire à l'apprenant
        Assert.Equal(2, whisper.Forms.Count);                          // réécoutée une fois, sans contexte
        Assert.DoesNotContain(whisper.Forms, f => HasField(f, "language"));
    }

    [Fact]
    public async Task Un_accent_qui_trompe_la_detection_reste_transcrit_dans_la_langue_apprise()
    {
        // Anglais prononcé avec un fort accent, pris pour du français : sans contexte, un charabia peu sûr.
        var whisper = new ScriptedWhisper(form =>
            HasField(form, "language")
                ? new { text = "I would like a coffee please.", language = "English", segments = new[] { new { avg_logprob = -0.3 } } }
                : new { text = "Aïe woude laïque à coffee plise.", language = "French", segments = new[] { new { avg_logprob = -1.2 } } });

        var result = await TranscribeWith(whisper, context: "Hello! What would you like to drink?");

        Assert.Equal("I would like a coffee please.", result.GetProperty("text").GetString());
        Assert.False(result.GetProperty("otherLanguage").GetBoolean());
        Assert.Contains(whisper.Forms, f => HasField(f, "language") && f.Contains("\r\nen\r\n"));
    }

    [Theory]
    [InlineData(HttpStatusCode.TooManyRequests)]
    [InlineData(HttpStatusCode.InternalServerError)]
    public async Task Si_whisper_echoue_le_moteur_de_secours_prend_le_relais(HttpStatusCode status)
    {
        var whisper = new FakeWhisper(status, "");
        await using var factory = new ApiFactory(Postgres.NewDatabase(), settings: new Dictionary<string, string> { ["Speech:WhisperApiKey"] = "cle-de-test" });
        await using var app = factory.WithWebHostBuilder(b => b.ConfigureTestServices(s =>
            s.AddHttpClient(SpeechTranscriber.HttpClientName).ConfigurePrimaryHttpMessageHandler(() => whisper)));
        var user = await ApiClient.NewUserAsync(factory);
        var http = app.CreateClient();
        http.DefaultRequestHeaders.Authorization = user.Http.DefaultRequestHeaders.Authorization;

        var res = await http.PostAsync("/api/speech/transcribe", Wav());

        Assert.Equal(HttpStatusCode.OK, res.StatusCode);
        Assert.Contains("2000 octets", (await res.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("text").GetString()); // faux modèle
    }

    [Theory]
    [InlineData("Providers:Stt:Use", "chat-model")]               // ordre choisi par la configuration
    [InlineData("Providers:Accounts:whisper:Enabled", "false")]   // compte désactivé : moteur suivant
    public async Task La_configuration_des_fournisseurs_choisit_le_moteur_de_transcription(string key, string value)
    {
        var whisper = new FakeWhisper(HttpStatusCode.OK, "jamais utilisé");
        await using var factory = new ApiFactory(Postgres.NewDatabase(), settings: new Dictionary<string, string>
            { ["Speech:WhisperApiKey"] = "cle-de-test", [key] = value });
        await using var app = factory.WithWebHostBuilder(b => b.ConfigureTestServices(s =>
            s.AddHttpClient(SpeechTranscriber.HttpClientName).ConfigurePrimaryHttpMessageHandler(() => whisper)));
        var user = await ApiClient.NewUserAsync(factory);
        var http = app.CreateClient();
        http.DefaultRequestHeaders.Authorization = user.Http.DefaultRequestHeaders.Authorization;

        var res = await http.PostAsync("/api/speech/transcribe", Wav());

        Assert.Equal(HttpStatusCode.OK, res.StatusCode);
        Assert.Contains("2000 octets", (await res.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("text").GetString()); // faux modèle
        Assert.Null(whisper.LastForm);
    }

    [Fact]
    public async Task Le_bruit_transcrit_en_phrase_inventee_donne_un_texte_vide()
    {
        var whisper = new FakeWhisper(HttpStatusCode.OK, "Thank you.");
        await using var factory = new ApiFactory(Postgres.NewDatabase(), settings: new Dictionary<string, string> { ["Speech:WhisperApiKey"] = "cle-de-test" });
        await using var app = factory.WithWebHostBuilder(b => b.ConfigureTestServices(s =>
            s.AddHttpClient(SpeechTranscriber.HttpClientName).ConfigurePrimaryHttpMessageHandler(() => whisper)));
        var user = await ApiClient.NewUserAsync(factory);
        var http = app.CreateClient();
        http.DefaultRequestHeaders.Authorization = user.Http.DefaultRequestHeaders.Authorization;

        var res = await http.PostAsync("/api/speech/transcribe", Wav());
        Assert.Equal("", (await res.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("text").GetString());
    }
}
