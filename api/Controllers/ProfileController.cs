using CoachLangues.Api.Contracts;
using CoachLangues.Api.Data;
using CoachLangues.Api.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace CoachLangues.Api.Controllers;

[ApiController]
[Authorize]
[Route("api/profile")]
public class ProfileController(AppDbContext db) : ControllerBase
{
    [HttpGet]
    public async Task<ActionResult<ProfileDto>> Get()
    {
        var user = await db.Users.FindAsync(User.UserId());
        return user is null ? Unauthorized() : ProfileDto.From(user);
    }

    [HttpPut]
    public async Task<ActionResult<ProfileDto>> Update(UpdateProfileRequest req)
    {
        if (req.NativeLanguage == req.TargetLanguage)
            return BadRequest(new { message = "La langue à apprendre doit être différente de ta langue maternelle." });

        var user = await db.Users.FindAsync(User.UserId());
        if (user is null) return Unauthorized();

        user.DisplayName = req.DisplayName.Trim();
        user.NativeLanguage = req.NativeLanguage;
        user.TargetLanguage = req.TargetLanguage;
        user.Level = req.Level;
        user.Goal = req.Goal?.Trim();
        await db.SaveChangesAsync();

        return ProfileDto.From(user);
    }
}
