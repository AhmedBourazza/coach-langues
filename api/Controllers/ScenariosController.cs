using CoachLangues.Api.Contracts;
using CoachLangues.Api.Data;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace CoachLangues.Api.Controllers;

[ApiController]
[Authorize]
[Route("api/scenarios")]
public class ScenariosController(AppDbContext db) : ControllerBase
{
    [HttpGet]
    public async Task<List<ScenarioDto>> List() =>
        (await db.Scenarios.Where(s => s.Listed).OrderBy(s => s.Id).ToListAsync()).Select(ScenarioDto.From).ToList();
}
