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

    private static MultipartFormDataContent Wav()
    {
        var wav = new byte[2000];
        "RIFF"u8.CopyTo(wav);
        "WAVE"u8.CopyTo(wav.AsSpan(8));
        var file = new ByteArrayContent(wav);
        file.Headers.ContentType = new MediaTypeHeaderValue("audio/wav");
        return new MultipartFormDataContent { { file, "audio", "dictee.wav" } };
    }

    [Fact]
    public async Task Whisper_transcrit_dans_la_langue_apprise()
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
        Assert.Contains("\r\nen\r\n", whisper.LastForm); // langue apprise par défaut des tests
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
