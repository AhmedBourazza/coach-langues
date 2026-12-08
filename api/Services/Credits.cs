using CoachLangues.Api.Data;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace CoachLangues.Api.Services;

/// <summary>Actions payantes en crédits. Une action ≈ une requête au modèle (offre gratuite : quota de requêtes par jour).</summary>
public static class CreditActions
{
    public const string SceneStart = "scene_start";
    public const string SceneMessage = "scene_message";
    public const string SceneSummary = "scene_summary";
    public const string GameStart = "game_start";
    public const string GameTurn = "game_turn";
    public const string Transcribe = "transcribe";
    public const string Call10s = "call_10s";
    public const string CallCorrection = "call_correction";
    public const string Tts = "tts";
    /// <summary>Questions d'examen neuves générées par le modèle (seulement quand la banque est épuisée).</summary>
    public const string ExamGenerate = "exam_generate";
    /// <summary>Redire une phrase donnée (« Redis-le », « Répète après moi ») : gratuit jusqu'à Credits:FreeRepeatsDaily
    /// essais par jour (inscrit au journal avec un montant nul), puis payé comme une dictée.</summary>
    public const string Repeat = "repeat";

    /// <summary>Coûts par défaut, modifiables par configuration (Credits:Costs:scene_message = 2…).</summary>
    public static readonly IReadOnlyDictionary<string, int> Defaults = new Dictionary<string, int>
    {
        [SceneStart] = 1,     // réplique d'ouverture
        [SceneMessage] = 2,   // réponse du partenaire + correction
        [SceneSummary] = 1,   // bilan de fin
        [GameStart] = 1,      // génération de la partie
        [GameTurn] = 1,       // une réponse jugée
        [Transcribe] = 1,     // une dictée
        [Tts] = 1,            // 3 phrases lues à voix haute pour la première fois (les phrases déjà lues sont gratuites)
        [Call10s] = 2,        // 10 secondes d'appel (la voix en temps réel est le poste le plus cher)
        [CallCorrection] = 1, // correction au stylo rouge d'une réplique dite pendant un appel
        [ExamGenerate] = 2,   // une série de questions d'examen neuves : génération + vérification à l'aveugle
    };
}

public record CreditsDto(int? Daily, int Used, int? Left, Dictionary<string, int> Costs, DateTime ResetsAt);

/// <summary>Une dépense enregistrée (rendue si l'action échoue). En cas de refus : la réponse HTTP, son code et son message.</summary>
public record CreditSpendResult(Guid? SpendId, ActionResult? Error, string? Code = null, string? Message = null);

/// <summary>
/// Crédits du jour : un solde par utilisateur (configurable par offre), remis à zéro chaque jour à minuit UTC,
/// et un plafond global du site qui protège le quota gratuit du modèle.
/// Chaque action est inscrite dans un journal : le solde est toujours exact et vérifiable.
/// </summary>
public class CreditService(AppDbContext db, IConfiguration config)
{
    private bool UnlimitedEverywhere => config.GetValue("Plans:Unlimited", false);
    private int FreeDaily => config.GetValue("Credits:FreeDaily", 60);
    private int DemoDaily => config.GetValue("Credits:DemoDaily", 20);
    /// <summary>Crédits pour tout le site sur une journée (0 = sans limite). Par défaut sous le quota gratuit du modèle (~500 requêtes/jour).</summary>
    private int GlobalDaily => config.GetValue("Credits:GlobalDaily", 450);
    /// <summary>Part du plafond global que les comptes démo peuvent consommer ensemble (0 = pas de sous-plafond) :
    /// la démo ne peut pas épuiser le budget des vrais inscrits.</summary>
    private int DemoGlobalDaily => config.GetValue("Credits:DemoGlobalDaily", 150);

    /// <summary>Clé du verrou PostgreSQL qui sérialise les dépenses quand un plafond global s'applique.</summary>
    private const long GlobalLockKey = 0x5245504C49515545; // « REPLIQUE »

    public int Cost(string action) => Math.Max(0, config.GetValue($"Credits:Costs:{action}", CreditActions.Defaults[action]));

    public Dictionary<string, int> Costs() => CreditActions.Defaults.Keys.ToDictionary(k => k, Cost);

    /// <summary>Solde du jour, ou null si l'utilisateur n'a pas de limite.</summary>
    public int? DailyAllowance(User user) => user.IsPremium || UnlimitedEverywhere ? null : user.IsDemo ? DemoDaily : FreeDaily;

    private static DateTime Today => DateTime.UtcNow.Date;

    private Task<int> UsedTodayAsync(Guid userId, CancellationToken ct) =>
        db.CreditSpends.Where(s => s.UserId == userId && s.CreatedAt >= Today).SumAsync(s => s.Amount, ct);

    public async Task<CreditsDto> BalanceAsync(User user, CancellationToken ct)
    {
        var used = await UsedTodayAsync(user.Id, ct);
        var daily = DailyAllowance(user);
        return new CreditsDto(daily, used, daily is { } d ? Math.Max(0, d - used) : null, Costs(), Today.AddDays(1));
    }

    /// <summary>Crédits restants à l'utilisateur, plafond global (et sous-plafond démo) compris (int.MaxValue si sans limite).</summary>
    public async Task<int> LeftAsync(User user, CancellationToken ct)
    {
        var own = DailyAllowance(user) is { } d ? Math.Max(0, d - await UsedTodayAsync(user.Id, ct)) : int.MaxValue;
        var demo = user.IsDemo && DemoGlobalDaily > 0 ? Math.Max(0, DemoGlobalDaily - await DemoUsedTodayAsync(ct)) : int.MaxValue;
        return Math.Min(Math.Min(own, demo), await GlobalLeftAsync(ct));
    }

    private Task<int> DemoUsedTodayAsync(CancellationToken ct) =>
        db.CreditSpends.Where(s => s.CreatedAt >= Today && db.Users.Any(u => u.Id == s.UserId && u.IsDemo)).SumAsync(s => s.Amount, ct);

    /// <summary>Crédits restants pour tout le site aujourd'hui (int.MaxValue sans plafond global).</summary>
    public async Task<int> GlobalLeftAsync(CancellationToken ct) =>
        GlobalDaily > 0 ? Math.Max(0, GlobalDaily - await db.CreditSpends.Where(s => s.CreatedAt >= Today).SumAsync(s => s.Amount, ct)) : int.MaxValue;

    public const string GlobalQuotaMessage = "La démo a atteint sa limite du jour. Reviens demain !";

    /// <summary>
    /// Dépense le coût de l'action, sous un verrou PostgreSQL : des requêtes simultanées ne peuvent pas dépasser le solde.
    /// Avec un plafond global, le verrou est commun à tout le site (sinon deux utilisateurs pourraient le dépasser
    /// ensemble) ; il ne couvre que la vérification et l'enregistrement de la dépense (deux requêtes indexées).
    /// Renvoie l'erreur à renvoyer au navigateur si le solde ne suffit pas.
    /// </summary>
    /// <param name="userBalance">Faux : seuls les plafonds du site comptent (bilan de fin, jamais refusé à l'utilisateur).</param>
    public async Task<CreditSpendResult> TrySpendAsync(User user, string action, CancellationToken ct, int units = 1, bool userBalance = true)
    {
        var amount = Cost(action) * units;
        if (amount == 0) return new CreditSpendResult(null, null);

        var lockKey = GlobalDaily > 0 || (user.IsDemo && DemoGlobalDaily > 0) ? GlobalLockKey : BitConverter.ToInt64(user.Id.ToByteArray(), 0);
        var strategy = db.Database.CreateExecutionStrategy();
        return await strategy.ExecuteAsync(async () =>
        {
            await using var tx = await db.Database.BeginTransactionAsync(ct);
            await db.Database.ExecuteSqlInterpolatedAsync($"SELECT pg_advisory_xact_lock({lockKey})", ct);

            if (GlobalDaily > 0 && await db.CreditSpends.Where(s => s.CreatedAt >= Today).SumAsync(s => s.Amount, ct) + amount > GlobalDaily)
                return new CreditSpendResult(null, new ObjectResult(new { message = GlobalQuotaMessage, code = "global_quota" }) { StatusCode = 503 },
                    "global_quota", GlobalQuotaMessage);

            if (user.IsDemo && DemoGlobalDaily > 0 && await DemoUsedTodayAsync(ct) + amount > DemoGlobalDaily)
                return new CreditSpendResult(null, new ObjectResult(new { message = GlobalQuotaMessage, code = "global_quota" }) { StatusCode = 503 },
                    "global_quota", GlobalQuotaMessage);

            if (userBalance && DailyAllowance(user) is { } daily && await UsedTodayAsync(user.Id, ct) + amount > daily)
            {
                var message = $"Plus assez de crédits aujourd'hui : il en faut {amount}. Ils reviennent demain.";
                return new CreditSpendResult(null, new ObjectResult(new { message, code = "credits_exhausted" }) { StatusCode = 402 },
                    "credits_exhausted", message);
            }

            var spend = new CreditSpend { UserId = user.Id, Action = action, Amount = amount };
            db.CreditSpends.Add(spend);
            await db.SaveChangesAsync(ct);
            await tx.CommitAsync(ct);
            return new CreditSpendResult(spend.Id, null);
        });
    }

    /// <summary>Essais gratuits par jour pour redire une phrase : l'exercice le plus utile ne coûte rien (0 = toujours payant).</summary>
    private int FreeRepeatsDaily => config.GetValue("Credits:FreeRepeatsDaily", 60);

    /// <summary>
    /// Un essai gratuit pour redire une phrase, inscrit au journal avec un montant nul (il compte dans la limite du jour,
    /// pas dans le solde). Null quand les essais gratuits du jour sont épuisés : l'essai est alors payé comme une dictée.
    /// </summary>
    public async Task<CreditSpendResult?> TryFreeRepeatAsync(User user, CancellationToken ct)
    {
        if (FreeRepeatsDaily <= 0 ||
            await db.CreditSpends.CountAsync(s => s.UserId == user.Id && s.Action == CreditActions.Repeat && s.CreatedAt >= Today, ct) >= FreeRepeatsDaily)
            return null;
        var spend = new CreditSpend { UserId = user.Id, Action = CreditActions.Repeat, Amount = 0 };
        db.CreditSpends.Add(spend);
        await db.SaveChangesAsync(ct);
        return new CreditSpendResult(spend.Id, null);
    }

    /// <summary>Rend les crédits d'une action qui a échoué (le modèle n'a pas répondu).</summary>
    public async Task RefundAsync(Guid? spendId)
    {
        if (spendId is { } id)
            await db.CreditSpends.Where(s => s.Id == id).ExecuteDeleteAsync(CancellationToken.None);
    }
}
