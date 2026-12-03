using CoachLangues.Api.Data;
using CoachLangues.Api.Services;
using CoachLangues.Api.Services.Live;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.EntityFrameworkCore;

namespace CoachLangues.Api.Controllers;

public record CallTicketDto(string Ticket, int MaxSeconds, int SecondsLeftToday);

/// <summary>Appels vocaux en direct avec le partenaire de scène.</summary>
[ApiController]
public class CallsController(AppDbContext db, CallTicketService tickets, CreditService credits, IConfiguration config) : ControllerBase
{
    private int MaxSecondsPerCall => config.GetValue("Calls:MaxSecondsPerCall", 600);

    /// <summary>Délivre un ticket (60 s) pour ouvrir l'appel de cette scène, si le quota du jour le permet.</summary>
    [HttpPost("api/sessions/{id:guid}/call")]
    [Authorize]
    [EnableRateLimiting("ai")]
    public async Task<ActionResult<CallTicketDto>> Ticket(Guid id, CancellationToken ct)
    {
        var userId = User.UserId();
        var session = await db.Sessions.Include(s => s.User).SingleOrDefaultAsync(s => s.Id == id && s.UserId == userId, ct);
        if (session is null) return NotFound();
        if (session.EndedAt is not null) return BadRequest(new { message = "Cette scène est terminée." });

        var left = await SecondsLeftTodayAsync(session.User, ct);
        if (left < Math.Min(10, MaxSecondsPerCall))
            return StatusCode(402, new
            {
                message = $"Plus assez de crédits aujourd'hui : il en faut {credits.Cost(CreditActions.Call10s)}. Ils reviennent demain.",
                code = "credits_exhausted",
            });

        return new CallTicketDto(tickets.Create(userId, id), Math.Min(MaxSecondsPerCall, left), left);
    }

    /// <summary>Connexion WebSocket de l'appel (authentifiée par le ticket, les navigateurs ne pouvant pas envoyer d'en-tête).</summary>
    [HttpGet("api/calls/ws")]
    public async Task Connect([FromQuery] string? ticket, [FromServices] CallRelay relay, CancellationToken ct)
    {
        if (!HttpContext.WebSockets.IsWebSocketRequest)
        {
            HttpContext.Response.StatusCode = StatusCodes.Status400BadRequest;
            return;
        }
        if (tickets.Validate(ticket) is not { } t)
        {
            HttpContext.Response.StatusCode = StatusCodes.Status401Unauthorized;
            return;
        }

        var user = await db.Users.FindAsync([t.UserId], ct);
        var left = user is null ? 0 : await SecondsLeftTodayAsync(user, ct);
        if (left < Math.Min(10, MaxSecondsPerCall))
        {
            HttpContext.Response.StatusCode = StatusCodes.Status402PaymentRequired;
            return;
        }

        relay.Language = ApiText.LanguageOf(HttpContext);
        using var socket = await HttpContext.WebSockets.AcceptWebSocketAsync();
        await relay.RunAsync(socket, t.UserId, t.SessionId, Math.Min(MaxSecondsPerCall, left), ct);
    }

    /// <summary>Secondes d'appel que les crédits restants permettent (10 s par tranche).</summary>
    private async Task<int> SecondsLeftTodayAsync(User user, CancellationToken ct)
    {
        var cost = credits.Cost(CreditActions.Call10s);
        var left = await credits.LeftAsync(user, ct);
        return cost == 0 || left == int.MaxValue ? MaxSecondsPerCall : (int)Math.Min(MaxSecondsPerCall, left / cost * 10L);
    }
}
