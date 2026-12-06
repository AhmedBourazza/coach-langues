using System.Collections.Concurrent;
using CoachLangues.Api.Data;
using Microsoft.EntityFrameworkCore;

namespace CoachLangues.Api.Services.Providers;

/// <summary>État du quota d'un compte : normal, presque atteint (80 %), atteint (le relais prend la main).</summary>
public enum QuotaLevel { Ok, Nearly, Exhausted }

/// <summary>
/// Suit la consommation de chaque compte fournisseur (mesures de <see cref="AiUsage"/>) face à ses plafonds déclarés :
/// « Providers:Accounts:{compte}:Limits:Daily|Monthly:Requests|Tokens|AudioSeconds|Characters ».
/// En développement, ce sont les quotas gratuits ; en production, des plafonds budgétaires. Un compte sans plafond
/// n'est jamais bloqué. Un refus « trop de requêtes » du fournisseur le met aussi de côté une minute.
/// Les journées et les mois sont comptés en temps universel (UTC).
/// </summary>
public class QuotaGuard(IServiceScopeFactory scopes, IConfiguration config, ILogger<QuotaGuard> logger, TimeProvider? clock = null)
{
    private const double NearlyShare = 0.8;
    private static readonly TimeSpan CacheFor = TimeSpan.FromSeconds(15);
    private static readonly TimeSpan RateLimitPause = TimeSpan.FromMinutes(1);
    private static readonly string[] Metrics = ["Requests", "Tokens", "AudioSeconds", "Characters"];

    private readonly TimeProvider _clock = clock ?? TimeProvider.System;
    private readonly ConcurrentDictionary<string, (DateTime At, QuotaLevel Level)> _cache = new();
    private readonly ConcurrentDictionary<string, DateTime> _rateLimitedUntil = new();
    /// <summary>Alertes déjà journalisées (compte, période, niveau) : une seule par période.</summary>
    private readonly ConcurrentDictionary<string, byte> _alerted = new();

    private DateTime Now => _clock.GetUtcNow().UtcDateTime;

    /// <summary>Le fournisseur a répondu « trop de requêtes » : le compte passe après ses relais pendant une minute.</summary>
    public void MarkRateLimited(string account)
    {
        _rateLimitedUntil[account] = Now + RateLimitPause;
        logger.LogWarning("Compte « {Account} » saturé (trop de requêtes) : relais pendant {Seconds} s", account, RateLimitPause.TotalSeconds);
    }

    /// <summary>Compte ou moteur en pause après un refus « trop de requêtes » (voir <see cref="MarkRateLimited"/>).</summary>
    public bool IsPaused(string key) => _rateLimitedUntil.TryGetValue(key, out var until) && until > Now;

    public async Task<QuotaLevel> LevelAsync(string account, CancellationToken ct = default)
    {
        if (_rateLimitedUntil.TryGetValue(account, out var until) && until > Now) return QuotaLevel.Exhausted;
        var limits = Limits(account);
        if (limits.Count == 0) return QuotaLevel.Ok;
        if (_cache.TryGetValue(account, out var hit) && Now - hit.At < CacheFor) return hit.Level;

        var level = QuotaLevel.Ok;
        foreach (var period in limits.GroupBy(l => l.Period))
        {
            var since = period.Key == "Daily" ? Now.Date : new DateTime(Now.Year, Now.Month, 1, 0, 0, 0, DateTimeKind.Utc);
            var used = await UsedAsync(account, since, ct);
            foreach (var (_, metric, max) in period)
            {
                var share = used[metric] / max;
                var reached = share >= 1 ? QuotaLevel.Exhausted : share >= NearlyShare ? QuotaLevel.Nearly : QuotaLevel.Ok;
                if (reached > QuotaLevel.Ok && _alerted.TryAdd($"{account}|{period.Key}|{since:yyyyMMdd}|{metric}|{reached}", 0))
                    logger.LogWarning("Quota « {Account} » {Period} : {Metric} {Used:N0} / {Max:N0} ({Share:P0}){Relay}",
                        account, period.Key == "Daily" ? "du jour" : "du mois", metric, used[metric], max, share,
                        reached == QuotaLevel.Exhausted ? " : passage au relais" : "");
                if (reached > level) level = reached;
            }
        }
        _cache[account] = (Now, level);
        return level;
    }

    /// <summary>Plafonds déclarés d'un compte : (période, mesure, maximum).</summary>
    public IReadOnlyList<(string Period, string Metric, double Max)> Limits(string account)
    {
        var list = new List<(string, string, double)>();
        foreach (var period in new[] { "Daily", "Monthly" })
            foreach (var metric in Metrics)
                if (config.GetValue<double?>($"Providers:Accounts:{account}:Limits:{period}:{metric}") is > 0 and var max)
                    list.Add((period, metric, max));
        return list;
    }

    private async Task<Dictionary<string, double>> UsedAsync(string account, DateTime since, CancellationToken ct)
    {
        using var scope = scopes.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var totals = await db.AiUsages
            .Where(u => u.Provider == account && u.CreatedAt >= since)
            .GroupBy(_ => 1)
            .Select(g => new
            {
                Requests = g.Count(),
                Tokens = g.Sum(u => (long)u.InputTokens + u.OutputTokens + u.ThinkingTokens),
                AudioSeconds = g.Sum(u => u.AudioSeconds),
                Characters = g.Sum(u => (long)u.Characters),
            })
            .FirstOrDefaultAsync(ct);
        return new Dictionary<string, double>
        {
            ["Requests"] = totals?.Requests ?? 0,
            ["Tokens"] = totals?.Tokens ?? 0,
            ["AudioSeconds"] = totals?.AudioSeconds ?? 0,
            ["Characters"] = totals?.Characters ?? 0,
        };
    }

    /// <summary>
    /// Range des moteurs selon leur compte : ceux dont le quota est atteint passent en dernier (on les essaie encore
    /// si tous les autres échouent, plutôt que de ne rien répondre).
    /// </summary>
    public async Task<List<T>> OrderAsync<T>(IEnumerable<T> engines, Func<T, string> accountOf, CancellationToken ct)
    {
        var ready = new List<T>();
        var exhausted = new List<T>();
        foreach (var engine in engines)
            (await LevelAsync(accountOf(engine), ct) == QuotaLevel.Exhausted ? exhausted : ready).Add(engine);
        return [.. ready, .. exhausted];
    }
}
