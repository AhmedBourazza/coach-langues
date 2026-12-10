using System.Net.WebSockets;
using System.Text.Json;
using CoachLangues.Api.Data;
using CoachLangues.Api.Services;
using CoachLangues.Api.Services.Live;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.EntityFrameworkCore;

namespace CoachLangues.Api.Controllers;

/// <summary><paramref name="SocketUrl"/> : adresse où ouvrir l'appel si elle diffère du site (sinon null).</summary>
public record CallTicketDto(string Ticket, int MaxSeconds, int SecondsLeftToday, string? SocketUrl = null);

/// <summary>Appels vocaux en direct avec le partenaire de scène.</summary>
[ApiController]
public class CallsController(AppDbContext db, CallTicketService tickets, CallGuard guard, CreditService credits, IConfiguration config) : ControllerBase
{
    public const string InProgressMessage = "Un appel est déjà en cours sur ce compte. Raccroche-le avant d'en ouvrir un autre.";

    private int MaxSecondsPerCall => config.GetValue("Calls:MaxSecondsPerCall", 600);

    /// <summary>Délivre un ticket (60 s, usage unique) pour ouvrir l'appel de cette scène, si le quota du jour le permet.</summary>
    [HttpPost("api/sessions/{id:guid}/call")]
    [Authorize]
    [EnableRateLimiting("ai")]
    public async Task<ActionResult<CallTicketDto>> Ticket(Guid id, CancellationToken ct)
    {
        var userId = User.UserId();
        var session = await db.Sessions.Include(s => s.User).SingleOrDefaultAsync(s => s.Id == id && s.UserId == userId, ct);
        if (session is null) return NotFound();
        if (session.EndedAt is not null) return BadRequest(new { message = "Cette scène est terminée." });
        if (await guard.IsBusyAsync(userId, ct))
            return Conflict(new { message = InProgressMessage, code = "call_in_progress" });

        var cost = credits.Cost(CreditActions.Call10s);
        if (cost > 0 && await credits.GlobalLeftAsync(ct) < cost)
            return StatusCode(503, new { message = CreditService.GlobalQuotaMessage, code = "global_quota" });
        var left = await SecondsLeftTodayAsync(session.User, ct);
        if (left < Math.Min(CallRelay.SliceSeconds, MaxSecondsPerCall))
            return StatusCode(402, new
            {
                message = $"Plus assez de crédits aujourd'hui : il en faut {cost}. Ils reviennent demain.",
                code = "credits_exhausted",
            });

        return new CallTicketDto(tickets.Create(userId, id), Math.Min(MaxSecondsPerCall, left), left, CallSocket.Url(config));
    }

    /// <summary>
    /// Connexion WebSocket de l'appel (authentifiée par le ticket, les navigateurs ne pouvant pas envoyer d'en-tête).
    /// Avant d'accepter : le ticket est consommé, la place d'appel de l'utilisateur est prise et la première tranche
    /// de 10 s est payée. Les tranches suivantes sont payées pendant l'appel (<see cref="CallRelay"/>).
    /// </summary>
    [HttpGet("api/calls/ws")]
    public async Task Connect([FromQuery] string? ticket, [FromServices] CallRelay relay, CancellationToken ct)
    {
        if (!HttpContext.WebSockets.IsWebSocketRequest)
        {
            HttpContext.Response.StatusCode = StatusCodes.Status400BadRequest;
            return;
        }
        var user = tickets.Validate(ticket) is { } t && await guard.ConsumeTicketAsync(t.Nonce, ct)
            ? await db.Users.FindAsync([t.UserId], ct) : null;
        if (user is null)
        {
            HttpContext.Response.StatusCode = StatusCodes.Status401Unauthorized;
            return;
        }
        var call = tickets.Validate(ticket)!;
        var language = ApiText.LanguageOf(HttpContext);

        var callId = Guid.NewGuid();
        if (!await guard.TryStartAsync(user.Id, callId, ct))
        {
            await RefuseAsync("call_in_progress", InProgressMessage, language);
            return;
        }
        try
        {
            var left = await SecondsLeftTodayAsync(user, ct);
            var first = await credits.TrySpendAsync(user, CreditActions.Call10s, ct);
            if (first.Error is not null)
            {
                await RefuseAsync(first.Code ?? "credits_exhausted", first.Message ?? CreditService.GlobalQuotaMessage, language);
                return;
            }

            relay.Language = language;
            using var socket = await HttpContext.WebSockets.AcceptWebSocketAsync();
            await relay.RunAsync(socket, call.UserId, call.SessionId, Math.Min(MaxSecondsPerCall, Math.Max(left, CallRelay.SliceSeconds)), callId, ct);
        }
        finally
        {
            await guard.EndAsync(user.Id, callId);
        }
    }

    /// <summary>Refus après vérification du ticket : le navigateur ne lit pas le statut HTTP d'un WebSocket, on accepte
    /// donc la connexion le temps d'envoyer un message d'erreur avec son code, puis on la ferme.</summary>
    private async Task RefuseAsync(string code, string message, string language)
    {
        using var socket = await HttpContext.WebSockets.AcceptWebSocketAsync();
        var payload = JsonSerializer.SerializeToUtf8Bytes(new { type = "error", code, message = ApiText.Translate(message, language) },
            new JsonSerializerOptions(JsonSerializerDefaults.Web));
        try
        {
            await socket.SendAsync(payload, WebSocketMessageType.Text, true, CancellationToken.None);
            await socket.CloseOutputAsync(WebSocketCloseStatus.PolicyViolation, code, CancellationToken.None);
        }
        catch (WebSocketException) { /* navigateur parti */ }
    }

    /// <summary>Secondes d'appel que les crédits restants permettent (une tranche de 10 s par coût d'appel).</summary>
    private async Task<int> SecondsLeftTodayAsync(User user, CancellationToken ct)
    {
        var cost = credits.Cost(CreditActions.Call10s);
        var left = await credits.LeftAsync(user, ct);
        return cost == 0 || left == int.MaxValue ? MaxSecondsPerCall : (int)Math.Min(MaxSecondsPerCall, left / cost * (long)CallRelay.SliceSeconds);
    }
}
