using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using CoachLangues.Api.Services;
using CoachLangues.Api.Tests.Infrastructure;

namespace CoachLangues.Api.Tests;

/// <summary>Messages de l'API dans la langue du site (anglais par défaut, français, arabe).</summary>
public class LocalizationTests(PostgresFixture postgres) : ApiTestBase(postgres)
{
    [Theory]
    [InlineData(null, "Incorrect email or password.")]
    [InlineData("en-US,en;q=0.9", "Incorrect email or password.")]
    [InlineData("fr-FR,fr;q=0.9", "Email ou mot de passe incorrect.")]
    [InlineData("ar", "البريد الإلكتروني أو كلمة المرور غير صحيحة.")]
    [InlineData("de-DE", "Incorrect email or password.")]
    public async Task Le_message_suit_la_langue_demandee(string? acceptLanguage, string expected)
    {
        var http = Factory.CreateClient();
        http.DefaultRequestHeaders.AcceptLanguage.Clear();
        if (acceptLanguage is not null) http.DefaultRequestHeaders.AcceptLanguage.ParseAdd(acceptLanguage);

        var res = await http.PostAsJsonAsync("/api/auth/login", new { email = "personne@example.test", password = "Motdepasse-123" });

        Assert.Equal(HttpStatusCode.Unauthorized, res.StatusCode);
        var body = await res.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal(expected, body.GetProperty("message").GetString());
    }

    [Fact]
    public void Les_nombres_et_messages_imbriques_sont_conserves()
    {
        Assert.Equal("Not enough credits left today: this needs 2. They come back tomorrow.",
            ApiText.Translate("Plus assez de crédits aujourd'hui : il en faut 2. Ils reviennent demain.", "en"));
        Assert.Equal("Conversation ended, but the review couldn't be generated: Invalid response, try again.",
            ApiText.Translate("Conversation terminée, mais le bilan n'a pas pu être généré : Réponse invalide, réessaie.", "en"));
        Assert.Equal("message inconnu", ApiText.Translate("message inconnu", "ar"));
    }

    [Fact]
    public async Task Les_autres_champs_de_la_reponse_sont_gardes()
    {
        await using var factory = new ApiFactory(Postgres.NewDatabase(), settings: new Dictionary<string, string> { ["Credits:FreeDaily"] = "1" });
        var user = await ApiClient.NewUserAsync(factory);
        user.Http.DefaultRequestHeaders.AcceptLanguage.Clear();
        user.Http.DefaultRequestHeaders.AcceptLanguage.ParseAdd("en");

        await user.StartSessionAsync();
        var res = await user.PostRawAsync("/api/sessions", new { scenarioId = 2 });

        var body = await res.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal("credits_exhausted", body.GetProperty("code").GetString());
        Assert.StartsWith("Not enough credits left today: this needs 1", body.GetProperty("message").GetString());
    }

    private PostgresFixture Postgres { get; } = postgres;
}
