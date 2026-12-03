using CoachLangues.Api.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace CoachLangues.Api.Controllers;

/// <summary>Crédits du jour : solde, coût de chaque action et heure de remise à zéro.</summary>
[ApiController]
[Authorize]
[Route("api/credits")]
public class CreditsController(Data.AppDbContext db, CreditService credits) : ControllerBase
{
    [HttpGet]
    public async Task<ActionResult<CreditsDto>> Get(CancellationToken ct)
    {
        var user = await db.Users.FindAsync([User.UserId()], ct);
        if (user is null) return Unauthorized();
        return await credits.BalanceAsync(user, ct);
    }
}
