using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using System.Text.Json.Serialization;
using CoachLangues.Api.Contracts;
using CoachLangues.Api.Data;

namespace CoachLangues.Api.Tests.Infrastructure;

/// <summary>Client HTTP d'un utilisateur de test, avec quelques raccourcis.</summary>
public sealed class ApiClient(HttpClient http)
{
    public static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web)
    {
        Converters = { new JsonStringEnumConverter() },
    };

    public HttpClient Http { get; } = http;
    public ProfileDto? Profile { get; private set; }

    /// <summary>Crée un compte (et, par défaut, remplit le profil) puis garde le jeton pour la suite.</summary>
    public static async Task<ApiClient> NewUserAsync(ApiFactory factory, bool withProfile = true, CefrLevel level = CefrLevel.A2)
    {
        var client = new ApiClient(factory.CreateClient());
        var email = $"user-{Guid.NewGuid():N}@example.test";
        var auth = await client.PostAsync<AuthResponse>("/api/auth/register", new { email, password = "Motdepasse-123", displayName = "Testeur", acceptTerms = true });
        client.Http.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", auth.Token);
        client.Profile = auth.Profile;
        if (withProfile)
            client.Profile = await client.PutAsync<ProfileDto>("/api/profile",
                new { displayName = "Testeur", nativeLanguage = "fr", targetLanguage = "en", level, goal = "voyage" });
        return client;
    }

    public async Task<T> GetAsync<T>(string url)
    {
        var res = await Http.GetAsync(url);
        await EnsureSuccess(res);
        return (await res.Content.ReadFromJsonAsync<T>(Json))!;
    }

    public async Task<T> PostAsync<T>(string url, object? body = null)
    {
        var res = await Http.PostAsJsonAsync(url, body ?? new { }, Json);
        await EnsureSuccess(res);
        return (await res.Content.ReadFromJsonAsync<T>(Json))!;
    }

    public async Task<T> PutAsync<T>(string url, object body)
    {
        var res = await Http.PutAsJsonAsync(url, body, Json);
        await EnsureSuccess(res);
        return (await res.Content.ReadFromJsonAsync<T>(Json))!;
    }

    public Task<HttpResponseMessage> PostRawAsync(string url, object? body = null) => Http.PostAsJsonAsync(url, body ?? new { }, Json);

    public Task<SessionDto> StartSessionAsync(int scenarioId = 1) => PostAsync<SessionDto>("/api/sessions", new { scenarioId });

    public Task<TurnResponse> SendAsync(Guid sessionId, string text) => PostAsync<TurnResponse>($"/api/sessions/{sessionId}/messages", new { text });

    private static async Task EnsureSuccess(HttpResponseMessage res)
    {
        if (!res.IsSuccessStatusCode)
            throw new HttpRequestException($"{(int)res.StatusCode} {res.StatusCode}: {await res.Content.ReadAsStringAsync()}", null, res.StatusCode);
    }

    public static async Task<string?> MessageOf(HttpResponseMessage res)
    {
        try { return (await res.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("message").GetString(); }
        catch { return null; }
    }
}

/// <summary>Base des classes de tests : une API (et une base) neuve par classe.</summary>
[Collection(ApiCollection.Name)]
public abstract class ApiTestBase : IAsyncLifetime
{
    protected ApiTestBase(PostgresFixture postgres) => Factory = new ApiFactory(postgres.NewDatabase());

    protected ApiFactory Factory { get; }

    public Task InitializeAsync()
    {
        _ = Factory.Server; // démarre l'API (et applique les migrations)
        return Task.CompletedTask;
    }

    public async Task DisposeAsync() => await Factory.DisposeAsync();

    protected Task<ApiClient> NewUserAsync(bool withProfile = true, CefrLevel level = CefrLevel.A2) =>
        ApiClient.NewUserAsync(Factory, withProfile, level);

    protected static HttpStatusCode Status(HttpResponseMessage res) => res.StatusCode;
}
