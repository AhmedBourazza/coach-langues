using System.Text.Json;
using CoachLangues.Api.Data;
using Microsoft.EntityFrameworkCore;

namespace CoachLangues.Api.Services;

/// <summary>
/// Réserve de parties déjà générées, partagée entre apprenants de même langue, langue maternelle et niveau.
/// Une partie n'est jamais reproposée au même joueur ; une part de parties neuves garde la réserve variée.
/// </summary>
public class GamePool(IConfiguration config)
{
    private int MinPool => config.GetValue("Games:PoolMin", 15);
    private int MaxPool => config.GetValue("Games:PoolMax", 200);
    private double FreshRate => Math.Clamp(config.GetValue("Games:PoolFreshRate", 0.2), 0, 1);

    /// <summary>
    /// Renvoie une partie (réutilisée ou générée par <paramref name="generate"/>) et son identifiant dans la réserve.
    /// <paramref name="stillValid"/> : contrôle refait sur une partie réutilisée (une partie qui ne le passe plus est retirée).
    /// </summary>
    public async Task<(T Content, Guid? ContentId)?> GetAsync<T>(
        AppDbContext db, string game, User user, Func<Task<T?>> generate, CancellationToken ct, Func<T, bool>? stillValid = null) where T : class
    {
        var target = user.TargetLanguage!;
        var native = user.NativeLanguage ?? "fr";
        var pool = db.GameContents.Where(c => c.Game == game && c.TargetLanguage == target && c.NativeLanguage == native && c.Level == user.Level);
        var size = await pool.CountAsync(ct);

        if (size >= MinPool && Random.Shared.NextDouble() >= FreshRate)
        {
            var seen = db.GameRounds.Where(r => r.UserId == user.Id && r.Game == game && r.ContentId != null).Select(r => r.ContentId!.Value);
            var reused = await pool.Where(c => !seen.Contains(c.Id)).OrderBy(_ => EF.Functions.Random()).FirstOrDefaultAsync(ct);
            if (reused is not null && JsonSerializer.Deserialize<T>(reused.Json, Games.Json) is { } content)
            {
                if (stillValid is null || stillValid(content)) return (content, reused.Id);
                db.GameContents.Remove(reused);
                await db.SaveChangesAsync(ct);
            }
        }

        var fresh = await generate();
        if (fresh is null) return null;
        if (size >= MaxPool) return (fresh, null);
        var entry = new GameContent
        {
            Game = game, TargetLanguage = target, NativeLanguage = native, Level = user.Level,
            Json = JsonSerializer.Serialize(fresh, Games.Json),
        };
        db.GameContents.Add(entry);
        await db.SaveChangesAsync(ct);
        return (fresh, entry.Id);
    }
}
