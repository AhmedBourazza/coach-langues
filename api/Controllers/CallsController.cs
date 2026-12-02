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
public class CallsController(AppDbContext db, CallTicketService tickets, IConfiguration config) : ControllerBase
{
    private int MaxSecondsPerCall => config.GetValue("Calls:MaxSecondsPerCall", 600);
    private int FreeSecondsPerDay => config.GetValue("Plans:FreeCallSecondsPerDay", 180);
    private int PremiumSecondsPerDay => config.GetValue("Plans:PremiumCallSecondsPerDay", 1800);
    private int DemoSecondsPerDay => config.GetValue("Plans:DemoCallSecondsPerDay", 120);
    /// <summary>Plafond de secondes d'appel pour tout le site sur une journée (0 = sans limite).</summary>
    private int GlobalCallSecondsPerDay => config.GetValue("Plans:GlobalCallSecondsPerDay", 0);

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

        if (await GlobalCallSecondsLeftAsync(ct) < 10)
            return StatusCode(503, new { message = "La démo a atteint sa limite du jour. Reviens demain !", code = "global_quota" });

        var left = await SecondsLeftTodayAsync(session.User, ct);
        if (left < 10)
            return StatusCode(402, new
            {
                message = $"Tu as utilisé tes {DailyAllowance(session.User) / 60} minutes d'appel du jour. Continue à l'écrit ou reviens demain.",
                code = "call_quota_exceeded",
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
        if (left < 10)
        {
            HttpContext.Response.StatusCode = StatusCodes.Status402PaymentRequired;
            return;
        }

        relay.Language = ApiText.LanguageOf(HttpContext);
        using var socket = await HttpContext.WebSockets.AcceptWebSocketAsync();
        await relay.RunAsync(socket, t.UserId, t.SessionId, Math.Min(MaxSecondsPerCall, left), ct);
    }

    private int DailyAllowance(User user) =>
        user.IsPremium || config.GetValue("Plans:Unlimited", false) ? PremiumSecondsPerDay : user.IsDemo ? DemoSecondsPerDay : FreeSecondsPerDay;

    private async Task<int> GlobalCallSecondsLeftAsync(CancellationToken ct)
    {
        if (GlobalCallSecondsPerDay <= 0) return int.MaxValue;
        var today = DateTime.UtcNow.Date;
        var used = await db.Sessions.Where(s => s.StartedAt >= today).SumAsync(s => s.CallSeconds, ct);
        return GlobalCallSecondsPerDay - used;
    }

    private async Task<int> SecondsLeftTodayAsync(User user, CancellationToken ct)
    {
        var today = DateTime.UtcNow.Date;
        var used = await db.Sessions.Where(s => s.UserId == user.Id && s.StartedAt >= today).SumAsync(s => s.CallSeconds, ct);
        return Math.Max(0, DailyAllowance(user) - used);
    }
}
