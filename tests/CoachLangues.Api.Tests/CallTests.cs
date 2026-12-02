using System.Net;
using System.Net.Http.Json;
using System.Net.WebSockets;
using System.Text;
using System.Text.Json;
using CoachLangues.Api.Controllers;
using CoachLangues.Api.Data;
using CoachLangues.Api.Services.Live;
using CoachLangues.Api.Tests.Infrastructure;
using Microsoft.AspNetCore.TestHost;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;

namespace CoachLangues.Api.Tests;

/// <summary>Appels vocaux en direct, avec un faux Gemini Live.</summary>
public class CallTests(PostgresFixture postgres) : ApiTestBase(postgres)
{
    [Fact]
    public async Task Un_appel_complet_est_transcrit_enregistre_et_corrige()
    {
        var user = await NewUserAsync();
        var session = await user.StartSessionAsync();
        var ticket = await user.PostAsync<CallTicketDto>($"/api/sessions/{session.Id}/call");
        Assert.Equal(180, ticket.SecondsLeftToday); // 3 minutes par jour en offre gratuite

        using var ws = await ConnectAsync(Factory, ticket.Ticket);
        var ready = await ReceiveJsonAsync(ws);
        Assert.Equal("ready", ready.GetProperty("type").GetString());

        // Le partenaire parle en premier, sans attendre l'apprenant : il reprend sa dernière question.
        var opening = (await ReceiveUntilAsync(ws, "turn")).Last().Json!.Value;
        Assert.Equal("So, what would you like?", opening.GetProperty("partner").GetString());
        Assert.Equal("", opening.GetProperty("learner").GetString());
        Assert.Contains("repeat or rephrase your last question", Assert.Single(Factory.LiveVoice.Kickoffs));

        await ws.SendAsync(new byte[3200], WebSocketMessageType.Binary, true, CancellationToken.None); // 100 ms de micro

        var received = await ReceiveUntilAsync(ws, "correction");
        Assert.Contains(received, m => m.Audio is { Length: 4800 });                                   // voix du partenaire
        Assert.Contains(received, m => m.Json?.GetProperty("type").GetString() == "caption");          // sous-titres
        var turn = received.Single(m => m.Json?.GetProperty("type").GetString() == "turn").Json!.Value;
        Assert.Equal($"Hello, {FakeCoachAiService.WrongFragment} a pizza", turn.GetProperty("learner").GetString());
        Assert.Equal("Sure, one pizza coming!", turn.GetProperty("partner").GetString());
        var correction = received.Last().Json!.Value;
        Assert.Equal(FakeCoachAiService.FixedFragment, correction.GetProperty("corrections")[0].GetProperty("corrected").GetString());

        await ws.SendAsync(Encoding.UTF8.GetBytes("{\"type\":\"hangup\"}"), WebSocketMessageType.Text, true, CancellationToken.None);
        var ended = (await ReceiveUntilAsync(ws, "ended")).Last().Json!.Value;
        Assert.Equal("hangup", ended.GetProperty("reason").GetString());

        // Tout est dans le script, avec la correction, et la durée est comptée.
        var reloaded = await user.GetAsync<Contracts.SessionDto>($"/api/sessions/{session.Id}");
        var spoken = reloaded.Messages.Single(m => m.Content.Contains("a pizza") && m.Role == ChatRole.User);
        Assert.Equal(FakeCoachAiService.FixedFragment, Assert.Single(spoken.Corrections).Corrected);
        Assert.Contains(reloaded.Messages, m => m.Role == ChatRole.Assistant && m.Content == "Sure, one pizza coming!");
        await Factory.WithDbAsync(async db =>
            Assert.True((await db.Sessions.SingleAsync(s => s.Id == session.Id)).CallSeconds >= 1));

        // Le partenaire connaît le rôle, le niveau et la conversation déjà écrite, et ne corrige pas à voix haute.
        var instruction = Factory.LiveVoice.LastSetup!.SystemInstruction;
        Assert.Contains("Never correct the learner explicitly", instruction);
        Assert.Contains("LEARNER LEVEL: A2", instruction);
        Assert.Contains(session.Messages[0].Content, instruction);
    }

    [Fact]
    public async Task L_appel_est_coupe_a_la_duree_maximale()
    {
        await using var factory = new ApiFactory(Postgres.NewDatabase(), settings: new Dictionary<string, string> { ["Calls:MaxSecondsPerCall"] = "1" });
        var user = await ApiClient.NewUserAsync(factory);
        var session = await user.StartSessionAsync();
        var ticket = await user.PostAsync<CallTicketDto>($"/api/sessions/{session.Id}/call");
        Assert.Equal(1, ticket.MaxSeconds);

        using var ws = await ConnectAsync(factory, ticket.Ticket);
        var ended = (await ReceiveUntilAsync(ws, "ended")).Last().Json!.Value;

        Assert.Equal("time", ended.GetProperty("reason").GetString());
    }

    [Fact]
    public async Task Plus_de_minutes_aujourd_hui_plus_d_appel()
    {
        var user = await NewUserAsync();
        var session = await user.StartSessionAsync();
        await Factory.WithDbAsync(db => db.Sessions.Where(s => s.Id == session.Id)
            .ExecuteUpdateAsync(u => u.SetProperty(s => s.CallSeconds, 175)));

        var res = await user.PostRawAsync($"/api/sessions/{session.Id}/call");

        Assert.Equal(HttpStatusCode.PaymentRequired, res.StatusCode);
        Assert.Contains("3 minutes d'appel", await ApiClient.MessageOf(res));
    }

    [Fact]
    public async Task On_ne_peut_pas_appeler_dans_la_scene_d_un_autre_ni_dans_une_scene_terminee()
    {
        var alice = await NewUserAsync();
        var bob = await NewUserAsync();
        var session = await alice.StartSessionAsync();

        Assert.Equal(HttpStatusCode.NotFound, (await bob.PostRawAsync($"/api/sessions/{session.Id}/call")).StatusCode);
        await alice.PostAsync<Contracts.SessionSummaryDto>($"/api/sessions/{session.Id}/end");
        Assert.Equal(HttpStatusCode.BadRequest, (await alice.PostRawAsync($"/api/sessions/{session.Id}/call")).StatusCode);
    }

    [Theory]
    [InlineData("")]
    [InlineData("pas-un-ticket")]
    [InlineData("tampered")]
    [InlineData("expired")]
    public async Task Sans_ticket_valide_pas_de_connexion(string kind)
    {
        var user = await NewUserAsync();
        var session = await user.StartSessionAsync();
        var tickets = Factory.Services.GetRequiredService<CallTicketService>();
        var ticket = kind switch
        {
            "tampered" => Tamper(tickets.Create(Guid.NewGuid(), session.Id)),
            "expired" => Expired(session.Id, user.Profile!.Id),
            _ => kind,
        };

        var ex = await Assert.ThrowsAnyAsync<Exception>(() => ConnectAsync(Factory, ticket));
        Assert.Contains("401", ex.Message);
    }

    [Fact]
    public void Le_ticket_est_lie_a_l_utilisateur_et_a_la_scene()
    {
        var tickets = Factory.Services.GetRequiredService<CallTicketService>();
        var (userId, sessionId) = (Guid.NewGuid(), Guid.NewGuid());

        Assert.Equal((userId, sessionId), tickets.Validate(tickets.Create(userId, sessionId)));
        // Changer la scène dans le ticket casse la signature.
        var parts = tickets.Create(userId, sessionId).Split('.');
        parts[1] = Guid.NewGuid().ToString("N");
        Assert.Null(tickets.Validate(string.Join('.', parts)));
    }

    private PostgresFixture Postgres { get; } = postgres;

    private string Expired(Guid sessionId, Guid userId)
    {
        // Ticket signé avec la bonne clé mais déjà expiré.
        var key = System.Security.Cryptography.SHA256.HashData(Encoding.UTF8.GetBytes(
            "call-ticket:" + Factory.Services.GetRequiredService<IConfiguration>()["Jwt:Key"]));
        var payload = $"{userId:N}.{sessionId:N}.{DateTimeOffset.UtcNow.AddMinutes(-1).ToUnixTimeSeconds()}";
        var sig = Convert.ToHexString(System.Security.Cryptography.HMACSHA256.HashData(key, Encoding.UTF8.GetBytes(payload))).ToLowerInvariant();
        return $"{payload}.{sig}";
    }

    private static string Tamper(string ticket) => ticket[..^1] + (ticket[^1] == 'a' ? 'b' : 'a');

    private static Task<WebSocket> ConnectAsync(ApiFactory factory, string ticket) =>
        factory.Server.CreateWebSocketClient()
            .ConnectAsync(new Uri($"ws://localhost/api/calls/ws?ticket={Uri.EscapeDataString(ticket)}"), CancellationToken.None);

    private sealed record Frame(JsonElement? Json, byte[]? Audio);

    private static async Task<JsonElement> ReceiveJsonAsync(WebSocket ws) =>
        (await ReceiveAsync(ws)).Json ?? throw new InvalidOperationException("trame binaire inattendue");

    private static async Task<Frame> ReceiveAsync(WebSocket ws)
    {
        using var cts = new CancellationTokenSource(TimeSpan.FromSeconds(10));
        var buffer = new byte[64 * 1024];
        using var message = new MemoryStream();
        WebSocketReceiveResult result;
        do
        {
            result = await ws.ReceiveAsync(buffer, cts.Token);
            message.Write(buffer, 0, result.Count);
        } while (!result.EndOfMessage);
        return result.MessageType == WebSocketMessageType.Binary
            ? new Frame(null, message.ToArray())
            : new Frame(JsonDocument.Parse(message.ToArray()).RootElement.Clone(), null);
    }

    /// <summary>Lit les trames jusqu'au message JSON du type demandé (inclus).</summary>
    private static async Task<List<Frame>> ReceiveUntilAsync(WebSocket ws, string type)
    {
        var frames = new List<Frame>();
        while (true)
        {
            var frame = await ReceiveAsync(ws);
            frames.Add(frame);
            if (frame.Json?.GetProperty("type").GetString() == type) return frames;
        }
    }
}
