using System.Net;
using System.Net.Http.Json;
using CoachLangues.Api.Tests.Infrastructure;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Routing;
using Microsoft.Extensions.DependencyInjection;

namespace CoachLangues.Api.Tests;

/// <summary>
/// Contrôle d'accès de toutes les routes (OWASP API1 / API5) : chaque route exige une connexion, sauf une liste
/// publique connue ; les ressources d'un autre utilisateur restent invisibles (404, jamais 403 ni les données).
/// </summary>
public class AccessControlTests(PostgresFixture postgres) : ApiTestBase(postgres)
{
    /// <summary>Routes ouvertes sans connexion, et pourquoi.</summary>
    private static readonly HashSet<string> Public =
    [
        "POST api/auth/register", "POST api/auth/login", "POST api/auth/demo", "POST api/auth/google",
        "POST api/auth/verify-email",                                  // lien reçu par email, ouvert sur n'importe quel appareil
        "POST api/auth/forgot-password", "POST api/auth/reset-password", // l'utilisateur ne peut pas se connecter
        "GET api/legal",                                               // mentions légales
        "GET api/calls/ws",                                            // WebSocket : authentifié par un ticket signé à usage unique
    ];

    private List<(string Key, bool RequiresAuth)> Routes()
    {
        var sources = Factory.Services.GetRequiredService<IEnumerable<EndpointDataSource>>();
        return sources.SelectMany(s => s.Endpoints).OfType<RouteEndpoint>()
            .Where(e => e.RoutePattern.RawText?.StartsWith("api/") == true)
            .SelectMany(e => (e.Metadata.GetMetadata<Microsoft.AspNetCore.Routing.HttpMethodMetadata>()?.HttpMethods ?? ["ANY"])
                .Select(m => (Key: $"{m} {e.RoutePattern.RawText}",
                    RequiresAuth: e.Metadata.GetOrderedMetadata<IAuthorizeData>().Any() && e.Metadata.GetMetadata<IAllowAnonymous>() is null)))
            .ToList();
    }

    [Fact]
    public void Toute_route_hors_liste_publique_exige_une_connexion()
    {
        var routes = Routes();
        Assert.True(routes.Count > 40, $"seulement {routes.Count} routes trouvées");

        var open = routes.Where(r => !r.RequiresAuth).Select(r => r.Key).ToList();
        Assert.Empty(open.Except(Public));
        // La liste publique ne doit pas garder de route disparue (elle se relit à chaque ajout).
        Assert.Empty(Public.Except(open));
    }

    [Fact]
    public async Task Sans_jeton_chaque_route_protegee_repond_401()
    {
        var http = Factory.CreateClient();
        foreach (var (key, _) in Routes().Where(r => r.RequiresAuth))
        {
            var parts = key.Split(' ', 2);
            var url = "/" + System.Text.RegularExpressions.Regex.Replace(parts[1], @"\{[^}]+\}", m =>
                m.Value.Contains("guid") ? Guid.NewGuid().ToString() : m.Value.Contains("game") ? "interpreter" : "1");
            using var req = new HttpRequestMessage(new HttpMethod(parts[0]), url);
            if (parts[1] == "api/speech/transcribe")
                req.Content = new MultipartFormDataContent { { new ByteArrayContent("RIFF0000WAVE0000"u8.ToArray()), "audio", "a.wav" } };
            else if (parts[0] is "POST" or "PUT") req.Content = JsonContent.Create(new { });
            var res = await http.SendAsync(req);
            Assert.True(res.StatusCode == HttpStatusCode.Unauthorized, $"{key} → {(int)res.StatusCode}");
        }
    }

    [Fact]
    public async Task La_scene_d_un_autre_est_invisible_quelle_que_soit_l_action()
    {
        var alice = await NewUserAsync();
        var bob = await NewUserAsync();
        var scene = await alice.StartSessionAsync();
        await alice.SendAsync(scene.Id, "I would like a table for two.");

        var attempts = new[]
        {
            bob.Http.GetAsync($"/api/sessions/{scene.Id}"),
            bob.Http.GetAsync($"/api/sessions/{scene.Id}/summary"),
            bob.PostRawAsync($"/api/sessions/{scene.Id}/messages", new { text = "Hello" }),
            bob.PostRawAsync($"/api/sessions/{scene.Id}/end"),
            bob.PostRawAsync($"/api/sessions/{scene.Id}/call"),
        };
        foreach (var res in await Task.WhenAll(attempts))
            Assert.Equal(HttpStatusCode.NotFound, res.StatusCode);

        // La scène de Bob en cours n'est pas celle d'Alice, et l'export de Bob ne la contient pas.
        Assert.Equal(HttpStatusCode.NoContent, (await bob.Http.GetAsync("/api/sessions/current")).StatusCode);
        Assert.DoesNotContain(scene.Id.ToString(), await bob.Http.GetStringAsync("/api/profile/export"));
        Assert.Equal(3, (await alice.GetAsync<CoachLangues.Api.Contracts.SessionDto>($"/api/sessions/{scene.Id}")).Messages.Count); // intacte
    }

    [Fact]
    public async Task Les_reponses_de_l_api_ne_sont_jamais_mises_en_cache()
    {
        var user = await NewUserAsync();
        var res = await user.Http.GetAsync("/api/profile");

        Assert.Equal("no-store", res.Headers.CacheControl?.ToString());
        Assert.Equal("same-origin", res.Headers.GetValues("Cross-Origin-Resource-Policy").Single());
    }

    [Fact]
    public async Task Les_en_tetes_de_securite_sont_aussi_poses_sur_les_erreurs()
    {
        var res = await Factory.CreateClient().GetAsync("/api/profile"); // 401

        Assert.Equal(HttpStatusCode.Unauthorized, res.StatusCode);
        Assert.Contains("frame-ancestors 'none'", res.Headers.GetValues("Content-Security-Policy").Single());
    }
}
