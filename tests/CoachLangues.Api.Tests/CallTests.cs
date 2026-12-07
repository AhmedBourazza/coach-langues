using System.Net;
using System.Net.Http.Json;
using System.Net.WebSockets;
using System.Text;
using System.Text.Json;
using CoachLangues.Api.Controllers;
using CoachLangues.Api.Data;
using CoachLangues.Api.Services;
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
        Assert.Equal(600, ticket.MaxSeconds); // appels gratuits dans ces tests : durée maximale d'un appel

        using var ws = await ConnectAsync(Factory, ticket.Ticket);
        var ready = await ReceiveJsonAsync(ws);
        Assert.Equal("ready", ready.GetProperty("type").GetString());
        Assert.True(ready.GetProperty("patienceMs").GetInt32() > 0); // silence attendu avant la réponse, affiché pendant les pauses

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
        Assert.True(turn.GetProperty("checking").GetBoolean());
        // Tour de parole annoncé au navigateur : le partenaire prépare sa réplique avant sa voix, puis rend la parole.
        var thinking = received.FindIndex(m => m.Json?.GetProperty("type").GetString() == "thinking");
        Assert.InRange(thinking, 0, received.FindIndex(m => m.Audio is { Length: 4800 }));

        await ws.SendAsync(Encoding.UTF8.GetBytes("{\"type\":\"hangup\"}"), WebSocketMessageType.Text, true, CancellationToken.None);
        var closing = await ReceiveUntilAsync(ws, "ended");
        Assert.Contains(received.Concat(closing), m => m.Json?.GetProperty("type").GetString() == "listening");
        var ended = closing.Last().Json!.Value;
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

        var valid = tickets.Validate(tickets.Create(userId, sessionId));
        Assert.Equal((userId, sessionId), (valid!.UserId, valid.SessionId));
        Assert.NotEqual(valid.Nonce, tickets.Validate(tickets.Create(userId, sessionId))!.Nonce); // chaque ticket est unique
        // Changer la scène dans le ticket casse la signature.
        var parts = tickets.Create(userId, sessionId).Split('.');
        parts[1] = Guid.NewGuid().ToString("N");
        Assert.Null(tickets.Validate(string.Join('.', parts)));
    }

    // ---------- Budget des appels ----------

    /// <summary>Appels payants (1 crédit par tranche de 10 s), solde et plafond global réglables.</summary>
    private ApiFactory PaidCalls(int daily = 100, int globalDaily = 0) => new(Postgres.NewDatabase(), settings: new Dictionary<string, string>
    {
        ["Credits:FreeDaily"] = daily.ToString(),
        ["Credits:GlobalDaily"] = globalDaily.ToString(),
        [$"Credits:Costs:{CreditActions.Call10s}"] = "1",
    });

    private static Task<int> CallCreditsAsync(ApiFactory factory, Guid userId)
    {
        var total = 0;
        return factory.WithDbAsync(async db => total = await db.CreditSpends
                .Where(c => c.UserId == userId && c.Action == CreditActions.Call10s).SumAsync(c => c.Amount))
            .ContinueWith(_ => total);
    }

    [Fact]
    public async Task Un_ticket_ne_sert_qu_une_fois()
    {
        var user = await NewUserAsync();
        var session = await user.StartSessionAsync();
        var ticket = await user.PostAsync<CallTicketDto>($"/api/sessions/{session.Id}/call");

        using (var first = await ConnectAsync(Factory, ticket.Ticket))
        {
            Assert.Equal("ready", (await ReceiveJsonAsync(first)).GetProperty("type").GetString());
            await first.SendAsync(Encoding.UTF8.GetBytes("{\"type\":\"hangup\"}"), WebSocketMessageType.Text, true, CancellationToken.None);
            await ReceiveUntilAsync(first, "ended");
        }

        var ex = await Assert.ThrowsAnyAsync<Exception>(() => ConnectAsync(Factory, ticket.Ticket));
        Assert.Contains("401", ex.Message);
    }

    [Fact]
    public async Task Un_seul_appel_a_la_fois_par_utilisateur()
    {
        var user = await NewUserAsync();
        var session = await user.StartSessionAsync();
        var ticket = await user.PostAsync<CallTicketDto>($"/api/sessions/{session.Id}/call");
        using var first = await ConnectAsync(Factory, ticket.Ticket);
        Assert.Equal("ready", (await ReceiveJsonAsync(first)).GetProperty("type").GetString());

        // Pas de nouveau ticket pendant l'appel…
        var refused = await user.PostRawAsync($"/api/sessions/{session.Id}/call");
        Assert.Equal(HttpStatusCode.Conflict, refused.StatusCode);
        Assert.Contains("déjà en cours", await ApiClient.MessageOf(refused));

        // … et un ticket obtenu avant (ou forgé côté serveur) ne permet pas d'ouvrir une seconde connexion.
        var spare = Factory.Services.GetRequiredService<CallTicketService>().Create(user.Profile!.Id, session.Id);
        using var second = await ConnectAsync(Factory, spare);
        var error = await ReceiveJsonAsync(second);
        Assert.Equal("error", error.GetProperty("type").GetString());
        Assert.Equal("call_in_progress", error.GetProperty("code").GetString());

        // Une fois le premier raccroché, la place se libère.
        await first.SendAsync(Encoding.UTF8.GetBytes("{\"type\":\"hangup\"}"), WebSocketMessageType.Text, true, CancellationToken.None);
        await ReceiveUntilAsync(first, "ended");
        await WaitUntilAsync(async () => (await user.PostRawAsync($"/api/sessions/{session.Id}/call")).IsSuccessStatusCode);
    }

    [Fact]
    public async Task L_appel_est_paye_par_tranche_et_s_arrete_quand_le_solde_est_epuise()
    {
        await using var factory = PaidCalls(daily: 100);
        var user = await ApiClient.NewUserAsync(factory);
        var session = await user.StartSessionAsync();
        var ticket = await user.PostAsync<CallTicketDto>($"/api/sessions/{session.Id}/call");

        using var ws = await ConnectAsync(factory, ticket.Ticket);
        Assert.Equal("ready", (await ReceiveJsonAsync(ws)).GetProperty("type").GetString());
        Assert.Equal(1, await CallCreditsAsync(factory, user.Profile!.Id)); // première tranche payée avant de parler

        // Le solde est vidé pendant l'appel (une autre activité, un autre onglet…) : la tranche suivante est refusée.
        await factory.WithDbAsync(async db =>
        {
            db.CreditSpends.Add(new CreditSpend { UserId = user.Profile!.Id, Action = CreditActions.GameTurn, Amount = 200 });
            await db.SaveChangesAsync();
        });
        var ended = (await ReceiveUntilAsync(ws, "ended")).Last().Json!.Value;

        Assert.Equal("credits", ended.GetProperty("reason").GetString());
        Assert.Equal(1, await CallCreditsAsync(factory, user.Profile!.Id)); // rien de plus n'a été débité
        await factory.WithDbAsync(async db =>
            Assert.InRange((await db.Sessions.SingleAsync(s => s.Id == session.Id)).CallSeconds, 9, 15));
    }

    [Fact]
    public async Task Le_plafond_global_bloque_et_arrete_les_appels()
    {
        await using var factory = PaidCalls(daily: 100, globalDaily: 20);
        var user = await ApiClient.NewUserAsync(factory);
        var session = await user.StartSessionAsync();
        var someoneElse = await ApiClient.NewUserAsync(factory);
        var ticket = await user.PostAsync<CallTicketDto>($"/api/sessions/{session.Id}/call");

        using (var ws = await ConnectAsync(factory, ticket.Ticket))
        {
            Assert.Equal("ready", (await ReceiveJsonAsync(ws)).GetProperty("type").GetString());
            // D'autres utilisateurs épuisent le budget du site pendant l'appel.
            await factory.WithDbAsync(async db =>
            {
                db.CreditSpends.Add(new CreditSpend { UserId = someoneElse.Profile!.Id, Action = CreditActions.GameTurn, Amount = 20 });
                await db.SaveChangesAsync();
            });
            var ended = (await ReceiveUntilAsync(ws, "ended")).Last().Json!.Value;
            Assert.Equal("credits", ended.GetProperty("reason").GetString());
        }

        // Budget du site épuisé : plus de ticket, et un ticket déjà délivré est refusé à la connexion.
        var refused = await user.PostRawAsync($"/api/sessions/{session.Id}/call");
        Assert.Equal(HttpStatusCode.ServiceUnavailable, refused.StatusCode);
        var tickets = factory.Services.GetRequiredService<CallTicketService>();
        await WaitUntilAsync(async () =>
        {
            // (juste après « ended », la place d'appel peut ne pas encore être libérée : on réessaie)
            using var again = await ConnectAsync(factory, tickets.Create(user.Profile!.Id, session.Id));
            var error = await ReceiveJsonAsync(again);
            return error.GetProperty("type").GetString() == "error" && error.GetProperty("code").GetString() == "global_quota";
        });
    }

    /// <summary>La place d'appel est libérée juste après « ended » : on laisse un court délai.</summary>
    private static async Task WaitUntilAsync(Func<Task<bool>> condition)
    {
        for (var i = 0; i < 50; i++)
        {
            if (await condition()) return;
            await Task.Delay(100);
        }
        Assert.Fail("condition jamais remplie");
    }

    private PostgresFixture Postgres { get; } = postgres;

    private string Expired(Guid sessionId, Guid userId)
    {
        // Ticket signé avec la bonne clé mais déjà expiré.
        var key = System.Security.Cryptography.SHA256.HashData(Encoding.UTF8.GetBytes(
            "call-ticket:" + Factory.Services.GetRequiredService<IConfiguration>()["Jwt:Key"]));
        var payload = $"{userId:N}.{sessionId:N}.{Guid.NewGuid():N}.{DateTimeOffset.UtcNow.AddMinutes(-1).ToUnixTimeSeconds()}";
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
        using var cts = new CancellationTokenSource(TimeSpan.FromSeconds(25)); // une tranche d'appel dure 10 s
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

    // ---------- Corrections pendant l'appel ----------

    private ApiFactory CorrectionsCost(int daily) => new(Postgres.NewDatabase(), settings: new Dictionary<string, string>
    {
        ["Credits:FreeDaily"] = daily.ToString(),
        [$"Credits:Costs:{CreditActions.CallCorrection}"] = "1",
    });

    /// <summary>Appel avec une phrase fautive, puis raccroché ; renvoie toutes les trames reçues.</summary>
    private static async Task<List<Frame>> OneTurnCallAsync(ApiFactory factory, ApiClient user, Guid sessionId, bool waitCorrection)
    {
        var ticket = await user.PostAsync<CallTicketDto>($"/api/sessions/{sessionId}/call");
        using var ws = await ConnectAsync(factory, ticket.Ticket);
        var frames = await ReceiveUntilAsync(ws, "turn"); // réplique d'ouverture du partenaire
        await ws.SendAsync(new byte[3200], WebSocketMessageType.Binary, true, CancellationToken.None);
        frames.AddRange(await ReceiveUntilAsync(ws, waitCorrection ? "correction" : "turn"));
        if (!waitCorrection) await Task.Delay(500); // laisse le temps à une correction (qui ne doit pas être faite)
        await ws.SendAsync(Encoding.UTF8.GetBytes("{\"type\":\"hangup\"}"), WebSocketMessageType.Text, true, CancellationToken.None);
        frames.AddRange(await ReceiveUntilAsync(ws, "ended"));
        return frames;
    }

    [Fact]
    public async Task Une_phrase_dite_dans_une_autre_langue_pendant_l_appel_n_est_pas_sans_faute()
    {
        await using var factory = new ApiFactory(Postgres.NewDatabase());
        factory.LiveVoice.LearnerSays = ["Je me sens très ", "très fatigué."];
        var user = await ApiClient.NewUserAsync(factory);
        var session = await user.StartSessionAsync(); // anglais

        var frames = await OneTurnCallAsync(factory, user, session.Id, waitCorrection: true);

        var fix = Assert.Single(frames, f => f.Json?.GetProperty("type").GetString() == "correction").Json!.Value;
        var correction = Assert.Single(fix.GetProperty("corrections").EnumerateArray());
        Assert.Equal(Corrections.OtherLanguage, correction.GetProperty("category").GetString());
        Assert.Equal(FakeCoachAiService.OtherLanguageNatural, correction.GetProperty("corrected").GetString());
    }

    [Fact]
    public async Task En_raccrochant_les_dernieres_phrases_sont_corrigees_avant_la_fin_de_l_appel()
    {
        await using var factory = new ApiFactory(Postgres.NewDatabase(), settings: new Dictionary<string, string> { ["Fake:CheckLineDelayMs"] = "1500" });
        var user = await ApiClient.NewUserAsync(factory);
        var session = await user.StartSessionAsync();

        // Raccroché juste après la phrase, pendant que le stylo rouge la relit encore.
        var frames = await OneTurnCallAsync(factory, user, session.Id, waitCorrection: false);

        var types = frames.Select(f => f.Json?.GetProperty("type").GetString()).ToList();
        var closing = types.IndexOf("closing");
        var correction = types.IndexOf("correction");
        Assert.InRange(closing, 0, correction);             // le navigateur sait que l'appel se termine sur une relecture
        Assert.InRange(correction, 0, types.IndexOf("ended")); // la correction arrive avant la fin : bilan complet
        var fix = frames[correction].Json!.Value;
        Assert.False(fix.TryGetProperty("skipped", out _));
        Assert.Equal(FakeCoachAiService.FixedFragment, fix.GetProperty("corrections")[0].GetProperty("corrected").GetString());
        // … et elle est déjà dans la conversation quand le script est rechargé.
        var reloaded = await user.GetAsync<Contracts.SessionDto>($"/api/sessions/{session.Id}");
        var spoken = reloaded.Messages.Single(m => m.Role == ChatRole.User && m.Content.Contains("a pizza"));
        Assert.False(spoken.Unchecked);
        Assert.Equal(FakeCoachAiService.FixedFragment, Assert.Single(spoken.Corrections).Corrected);
    }

    [Fact]
    public async Task Une_correction_pendant_l_appel_coute_un_credit()
    {
        await using var factory = CorrectionsCost(daily: 10);
        var user = await ApiClient.NewUserAsync(factory);
        var session = await user.StartSessionAsync(); // 1 crédit

        await OneTurnCallAsync(factory, user, session.Id, waitCorrection: true);

        await factory.WithDbAsync(async db => Assert.Equal(1, await db.CreditSpends
            .CountAsync(c => c.UserId == user.Profile!.Id && c.Action == CreditActions.CallCorrection)));
    }

    [Fact]
    public async Task Sans_credit_la_replique_est_gardee_sans_correction()
    {
        await using var factory = CorrectionsCost(daily: 1);
        var user = await ApiClient.NewUserAsync(factory);
        var session = await user.StartSessionAsync(); // le seul crédit du jour

        var frames = await OneTurnCallAsync(factory, user, session.Id, waitCorrection: false);

        // Le navigateur est prévenu qu'aucune correction ne viendra : la phrase n'est ni corrigée ni déclarée sans faute.
        var turn = frames.Last(f => f.Json?.GetProperty("type").GetString() == "turn").Json!.Value;
        Assert.True(turn.GetProperty("checking").GetBoolean());
        var notice = Assert.Single(frames, f => f.Json?.GetProperty("type").GetString() == "correction").Json!.Value;
        Assert.True(notice.GetProperty("skipped").GetBoolean());
        Assert.Equal(0, notice.GetProperty("corrections").GetArrayLength());
        var reloaded = await user.GetAsync<Contracts.SessionDto>($"/api/sessions/{session.Id}");
        Assert.Contains(reloaded.Messages, m => m.Role == ChatRole.User && m.Content.Contains("a pizza"));
        await factory.WithDbAsync(async db => Assert.Equal(1, await db.CreditSpends.SumAsync(c => c.Amount)));
    }
}
