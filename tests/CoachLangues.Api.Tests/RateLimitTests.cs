using System.Net;
using System.Net.Http.Json;
using CoachLangues.Api.Tests.Infrastructure;

namespace CoachLangues.Api.Tests;

/// <summary>Limites de débit, avec des seuils abaissés pour les tests (3 par minute).</summary>
[Collection(ApiCollection.Name)]
public class RateLimitTests(PostgresFixture postgres) : IAsyncLifetime
{
    private readonly ApiFactory _factory = new(postgres.NewDatabase(), aiPerMinute: 3, authPerMinute: 3);

    public Task InitializeAsync() => Task.CompletedTask;
    public async Task DisposeAsync() => await _factory.DisposeAsync();

    [Fact]
    public async Task Les_tentatives_de_connexion_sont_limitees_par_adresse()
    {
        var http = _factory.CreateClient();
        var codes = new List<HttpStatusCode>();
        for (var i = 0; i < 5; i++)
            codes.Add((await http.PostAsJsonAsync("/api/auth/login", new { email = "x@example.test", password = "mauvais-mdp" })).StatusCode);

        Assert.Equal([HttpStatusCode.Unauthorized, HttpStatusCode.Unauthorized, HttpStatusCode.Unauthorized,
                      HttpStatusCode.TooManyRequests, HttpStatusCode.TooManyRequests], codes);
    }

    [Fact]
    public async Task Le_refus_est_explique_dans_la_langue_du_site()
    {
        var http = _factory.CreateClient();
        http.DefaultRequestHeaders.AcceptLanguage.Clear();
        http.DefaultRequestHeaders.AcceptLanguage.ParseAdd("en");
        HttpResponseMessage res = null!;
        for (var i = 0; i < 4; i++)
            res = await http.PostAsJsonAsync("/api/auth/login", new { email = "x@example.test", password = "mauvais-mdp" });

        Assert.Equal(HttpStatusCode.TooManyRequests, res.StatusCode);
        Assert.Equal("Too many requests. Wait a few seconds before trying again.", await ApiClient.MessageOf(res));
    }

    [Fact]
    public async Task Les_actions_couteuses_sont_limitees_par_utilisateur_sans_gener_les_autres()
    {
        // 2 inscriptions : sous la limite « auth » de 3 (chaque test a sa propre API, donc ses propres compteurs).
        var alice = await ApiClient.NewUserAsync(_factory);
        var bob = await ApiClient.NewUserAsync(_factory);

        var codes = new List<HttpStatusCode>();
        for (var i = 0; i < 4; i++)
            codes.Add((await alice.PostRawAsync($"/api/sessions/{Guid.NewGuid()}/end")).StatusCode);
        var res = await alice.PostRawAsync($"/api/sessions/{Guid.NewGuid()}/end");
        var bobRes = await bob.PostRawAsync($"/api/sessions/{Guid.NewGuid()}/end");

        Assert.Equal([HttpStatusCode.NotFound, HttpStatusCode.NotFound, HttpStatusCode.NotFound, HttpStatusCode.TooManyRequests], codes);
        Assert.Equal(HttpStatusCode.TooManyRequests, res.StatusCode);
        Assert.True(res.Headers.RetryAfter is not null, "l'en-tête Retry-After indique quand réessayer");
        Assert.Equal(HttpStatusCode.NotFound, bobRes.StatusCode);
    }
}
