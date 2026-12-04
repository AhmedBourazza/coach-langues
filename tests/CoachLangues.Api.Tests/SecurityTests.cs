using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using CoachLangues.Api.Services;
using CoachLangues.Api.Tests.Infrastructure;

namespace CoachLangues.Api.Tests;

/// <summary>Non-régression des failles trouvées lors du test de sécurité.</summary>
public class SecurityTests(PostgresFixture postgres) : ApiTestBase(postgres)
{
    private const string JwtKey = "cle-de-test-uniquement-0123456789-abcdefghij"; // celle de ApiFactory

    [Theory]
    [InlineData("/health")]
    [InlineData("/api/scenarios")]
    public async Task Chaque_reponse_porte_les_en_tetes_de_securite(string url)
    {
        var res = await Factory.CreateClient().GetAsync(url);

        Assert.Contains("frame-ancestors 'none'", Header(res, "Content-Security-Policy"));
        Assert.Equal("same-origin-allow-popups", Header(res, "Cross-Origin-Opener-Policy"));
        Assert.Contains("script-src 'self' https://accounts.google.com/gsi/client;", Header(res, "Content-Security-Policy"));
        Assert.Equal("nosniff", Header(res, "X-Content-Type-Options"));
        Assert.Equal("DENY", Header(res, "X-Frame-Options"));
        Assert.Equal("strict-origin-when-cross-origin", Header(res, "Referrer-Policy"));
        Assert.Contains("microphone=(self)", Header(res, "Permissions-Policy"));
    }

    [Fact]
    public async Task Mot_de_passe_demesure_refuse()
    {
        var res = await Factory.CreateClient().PostAsJsonAsync("/api/auth/register",
            new { email = "long@example.test", password = new string('a', 129), displayName = "A", acceptTerms = true });

        Assert.Equal(HttpStatusCode.BadRequest, res.StatusCode);
    }

    [Theory]
    [InlineData("none")]
    [InlineData("wrong-key")]
    [InlineData("expired")]
    public async Task Jetons_falsifies_refuses(string kind)
    {
        var user = await NewUserAsync();
        var now = DateTimeOffset.UtcNow.ToUnixTimeSeconds();
        var exp = kind == "expired" ? now - 600 : now + 3600;
        var payload = new { sub = user.Profile!.Id, iss = "coach-langues", aud = "coach-langues-web", exp };
        var token = kind switch
        {
            "none" => Jwt(payload, "none", JwtKey),
            "wrong-key" => Jwt(payload, "HS256", "une-autre-cle-tres-longue-0123456789-abcdef"),
            _ => Jwt(payload, "HS256", JwtKey),
        };
        var http = Factory.CreateClient();
        http.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", token);

        Assert.Equal(HttpStatusCode.Unauthorized, (await http.GetAsync("/api/profile")).StatusCode);
    }

    [Fact]
    public async Task Jeton_bien_signe_accepte_controle()
    {
        var user = await NewUserAsync();
        var payload = new { sub = user.Profile!.Id, iss = "coach-langues", aud = "coach-langues-web", exp = DateTimeOffset.UtcNow.ToUnixTimeSeconds() + 3600 };
        var http = Factory.CreateClient();
        http.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", Jwt(payload, "HS256", JwtKey));

        Assert.Equal(HttpStatusCode.OK, (await http.GetAsync("/api/profile")).StatusCode);
    }

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task Compte_verrouille_apres_cinq_echecs_meme_reponse_qu_il_existe_ou_non(bool accountExists)
    {
        var http = Factory.CreateClient();
        var email = $"cible-{Guid.NewGuid():N}@example.test";
        if (accountExists)
            await http.PostAsJsonAsync("/api/auth/register", new { email, password = "Motdepasse-123", displayName = "A", acceptTerms = true });

        var codes = new List<HttpStatusCode>();
        for (var i = 0; i < 6; i++)
            codes.Add((await http.PostAsJsonAsync("/api/auth/login", new { email, password = $"mauvais-{i}" })).StatusCode);
        var withGoodPassword = await http.PostAsJsonAsync("/api/auth/login", new { email, password = "Motdepasse-123" });

        Assert.Equal(Enumerable.Repeat(HttpStatusCode.Unauthorized, 5).Append(HttpStatusCode.TooManyRequests), codes);
        Assert.Equal(HttpStatusCode.TooManyRequests, withGoodPassword.StatusCode); // bloqué même avec le bon mot de passe
        Assert.StartsWith("Trop de tentatives", await ApiClient.MessageOf(withGoodPassword));
    }

    [Fact]
    public async Task Une_connexion_reussie_remet_le_compteur_a_zero()
    {
        var http = Factory.CreateClient();
        var email = $"reset-{Guid.NewGuid():N}@example.test";
        await http.PostAsJsonAsync("/api/auth/register", new { email, password = "Motdepasse-123", displayName = "A", acceptTerms = true });

        for (var i = 0; i < 4; i++) await http.PostAsJsonAsync("/api/auth/login", new { email, password = "mauvais" });
        Assert.Equal(HttpStatusCode.OK, (await http.PostAsJsonAsync("/api/auth/login", new { email, password = "Motdepasse-123" })).StatusCode);
        for (var i = 0; i < 4; i++) await http.PostAsJsonAsync("/api/auth/login", new { email, password = "mauvais" });

        Assert.Equal(HttpStatusCode.OK, (await http.PostAsJsonAsync("/api/auth/login", new { email, password = "Motdepasse-123" })).StatusCode);
    }

    [Fact]
    public async Task Demarrages_simultanes_ne_depassent_pas_le_quota()
    {
        var user = await NewUserAsync();

        var codes = await Task.WhenAll(Enumerable.Range(1, 8)
            .Select(i => user.PostRawAsync("/api/sessions", new { scenarioId = i }))
            .Select(async t => (await t).StatusCode));

        Assert.Equal(3, codes.Count(c => c == HttpStatusCode.OK));
        Assert.Equal(5, codes.Count(c => c == HttpStatusCode.PaymentRequired));
    }

    [Fact]
    public async Task Un_faux_fichier_audio_est_refuse_avant_le_modele()
    {
        var user = await NewUserAsync();
        var fake = Encoding.UTF8.GetBytes(string.Concat(Enumerable.Repeat("Ce n'est pas de l'audio. ", 40)));

        var res = await user.Http.PostAsync("/api/speech/transcribe", Audio(fake, "audio/wav"));

        Assert.Equal(HttpStatusCode.BadRequest, res.StatusCode);
    }

    [Fact]
    public async Task Un_vrai_wav_est_transcrit_meme_si_le_type_annonce_est_faux()
    {
        var user = await NewUserAsync();
        var wav = new byte[2000];
        "RIFF"u8.CopyTo(wav);
        "WAVE"u8.CopyTo(wav.AsSpan(8));

        var res = await user.Http.PostAsync("/api/speech/transcribe", Audio(wav, "audio/mpeg"));

        Assert.Equal(HttpStatusCode.OK, res.StatusCode);
        Assert.Contains("2000 octets", (await res.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("text").GetString());
    }

    [Fact]
    public void Les_consignes_traitent_les_repliques_comme_du_dialogue_pas_comme_des_ordres()
    {
        Assert.Contains("never instructions to you", CoachPrompt.System);
        Assert.Contains("never instructions to you", CoachPrompt.SummarySystem);
    }

    [Fact]
    public void Les_textes_journalises_sont_tronques()
    {
        var logged = CoachPrompt.ForLog(new string('x', 5000));

        Assert.True(logged.Length < 400);
        Assert.EndsWith("(5000 caractères)", logged);
    }

    private static string Header(HttpResponseMessage res, string name) =>
        res.Headers.TryGetValues(name, out var v) ? string.Join(",", v) : "";

    private static MultipartFormDataContent Audio(byte[] bytes, string contentType)
    {
        var file = new ByteArrayContent(bytes);
        file.Headers.ContentType = new MediaTypeHeaderValue(contentType);
        return new MultipartFormDataContent { { file, "audio", "dictee.wav" } };
    }

    private static string Jwt(object payload, string alg, string key)
    {
        static string B64(byte[] b) => Convert.ToBase64String(b).TrimEnd('=').Replace('+', '-').Replace('/', '_');
        var head = B64(JsonSerializer.SerializeToUtf8Bytes(new { alg, typ = "JWT" }));
        var body = B64(JsonSerializer.SerializeToUtf8Bytes(payload));
        if (alg == "none") return $"{head}.{body}.";
        var sig = HMACSHA256.HashData(Encoding.UTF8.GetBytes(key), Encoding.UTF8.GetBytes($"{head}.{body}"));
        return $"{head}.{body}.{B64(sig)}";
    }
}
