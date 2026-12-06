namespace CoachLangues.Api.Services.Providers;

/// <summary>Offre d'un compte fournisseur : gratuite (tests, données synthétiques) ou payante (production).</summary>
public enum ProviderTier { Undeclared, Free, Paid }

/// <summary>Un compte chez un fournisseur (une clé API) : actif ou non, et son offre.</summary>
public sealed record ProviderAccount(string Name, bool Enabled, ProviderTier Tier, bool HasKey)
{
    /// <summary>Utilisable : clé présente et compte activé.</summary>
    public bool Usable => Enabled && HasKey;
}

/// <summary>
/// Configuration centralisée des fournisseurs (section « Providers ») : quel moteur sert à quoi, dans quel ordre,
/// et l'offre de chaque compte. Les clés restent où elles sont (Gemini:ApiKey, Speech:WhisperApiKey, Anthropic:ApiKey).
/// Sans section « Providers », le comportement est celui d'avant : Whisper puis le modèle de conversation pour
/// la transcription, la voix Gemini, le modèle de conversation choisi par « Ai:Provider ».
/// </summary>
public sealed class ProviderSettings(IConfiguration config)
{
    /// <summary>Comptes connus : nom → clé de configuration qui porte la clé API (et variable d'environnement de repli).</summary>
    public static readonly IReadOnlyDictionary<string, (string Setting, string? EnvVar)> Accounts = new Dictionary<string, (string, string?)>
    {
        [GeminiAccount] = ("Gemini:ApiKey", "GEMINI_API_KEY"),
        [AnthropicAccount] = ("Anthropic:ApiKey", "ANTHROPIC_API_KEY"),
        [WhisperAccount] = ("Speech:WhisperApiKey", null),
    };

    public const string GeminiAccount = "gemini";
    public const string AnthropicAccount = "anthropic";
    /// <summary>Le compte Whisper (Groq par défaut, ou toute API compatible OpenAI via Speech:WhisperBaseUrl).</summary>
    public const string WhisperAccount = "whisper";

    /// <summary>Moteurs de transcription connus.</summary>
    public static readonly IReadOnlySet<string> SttEngines = new HashSet<string> { "whisper", "chat-model" };
    /// <summary>Moteurs de voix connus ; « none » : pas de voix naturelle (le navigateur lit avec sa propre voix).</summary>
    public static readonly IReadOnlySet<string> TtsEngines = new HashSet<string> { "gemini-tts", "none" };
    public static readonly IReadOnlySet<string> ChatEngines = new HashSet<string> { "gemini", "claude" };

    public ProviderAccount Account(string name)
    {
        var section = config.GetSection($"Providers:Accounts:{name}");
        var tier = section["Tier"]?.Trim().ToLowerInvariant() switch
        {
            "free" => ProviderTier.Free,
            "paid" => ProviderTier.Paid,
            null or "" => ProviderTier.Undeclared,
            var other => throw new InvalidOperationException($"Providers:Accounts:{name}:Tier « {other} » : attendu « free » ou « paid »."),
        };
        var (setting, envVar) = Accounts.TryGetValue(name, out var keys) ? keys : ($"{name}:ApiKey", null);
        var key = config[setting];
        if (string.IsNullOrWhiteSpace(key) && envVar is not null) key = Environment.GetEnvironmentVariable(envVar);
        return new ProviderAccount(name, section.GetValue("Enabled", true), tier, !string.IsNullOrWhiteSpace(key));
    }

    /// <summary>Modèle de conversation : Providers:Chat:Use, sinon l'ancien réglage Ai:Provider, sinon Gemini.</summary>
    public string Chat => (config["Providers:Chat:Use"] ?? config["Ai:Provider"] ?? "gemini").Trim().ToLowerInvariant();

    public string ChatAccount => Chat == "claude" ? AnthropicAccount : GeminiAccount;

    /// <summary>Moteurs de transcription, dans l'ordre d'essai (le suivant prend le relais si le précédent échoue).</summary>
    public IReadOnlyList<string> Stt => Chain("Providers:Stt", "whisper", ["chat-model"]);

    /// <summary>Moteur de voix naturelle.</summary>
    public string Tts => (config["Providers:Tts:Use"] ?? "gemini-tts").Trim().ToLowerInvariant();

    /// <summary>Compte utilisé par un moteur de transcription ou de voix.</summary>
    public string AccountOf(string engine) => engine switch
    {
        "whisper" => WhisperAccount,
        "chat-model" => ChatAccount,
        "gemini-tts" => GeminiAccount,
        _ => engine,
    };

    private IReadOnlyList<string> Chain(string section, string defaultUse, string[] defaultFallback)
    {
        var use = config[$"{section}:Use"] ?? defaultUse;
        var fallbackSection = config.GetSection($"{section}:Fallback");
        var fallback = fallbackSection.Exists() ? fallbackSection.Get<string[]>() ?? [] : defaultFallback;
        return new[] { use }.Concat(fallback)
            .Select(e => e.Trim().ToLowerInvariant()).Where(e => e.Length > 0).Distinct().ToList();
    }

    /// <summary>Comptes réellement sollicités par l'application avec cette configuration (clé présente, compte activé).</summary>
    public IReadOnlyList<ProviderAccount> ActiveAccounts()
    {
        var names = new HashSet<string> { ChatAccount, GeminiAccount }; // Gemini : appels en direct (Gemini Live)
        foreach (var engine in Stt) names.Add(AccountOf(engine));
        if (Tts != "none") names.Add(AccountOf(Tts));
        return names.Select(Account).Where(a => a.Usable).OrderBy(a => a.Name).ToList();
    }
}

/// <summary>
/// Vérifie la configuration des fournisseurs au démarrage. En production, l'API refuse de démarrer si un compte
/// sollicité est déclaré gratuit : les offres gratuites peuvent réutiliser les données (Gemini gratuit, par
/// exemple) et ne doivent recevoir que des données de test.
/// </summary>
public static class ProviderGuard
{
    public sealed record Report(IReadOnlyList<string> Errors, IReadOnlyList<string> Warnings);

    public static Report Check(ProviderSettings settings, bool isProduction)
    {
        var errors = new List<string>();
        var warnings = new List<string>();

        foreach (var engine in settings.Stt.Where(e => !ProviderSettings.SttEngines.Contains(e)))
            errors.Add($"Moteur de transcription inconnu « {engine} » (Providers:Stt) : {string.Join(", ", ProviderSettings.SttEngines)}.");
        if (!ProviderSettings.TtsEngines.Contains(settings.Tts))
            errors.Add($"Moteur de voix inconnu « {settings.Tts} » (Providers:Tts:Use) : {string.Join(", ", ProviderSettings.TtsEngines)}.");
        if (!ProviderSettings.ChatEngines.Contains(settings.Chat))
            errors.Add($"Modèle de conversation inconnu « {settings.Chat} » (Providers:Chat:Use ou Ai:Provider) : gemini, claude.");
        if (!settings.Account(settings.ChatAccount).Enabled)
            errors.Add($"Le compte « {settings.ChatAccount} » du modèle de conversation est désactivé : aucune conversation possible.");
        if (errors.Count > 0) return new Report(errors, warnings);

        if (!isProduction) return new Report(errors, warnings);
        foreach (var account in settings.ActiveAccounts())
        {
            if (account.Tier == ProviderTier.Free)
                errors.Add($"Production : le compte « {account.Name} » est déclaré gratuit (Providers:Accounts:{account.Name}:Tier = free). " +
                           "Les offres gratuites ne doivent recevoir que des données de test : utilisez une clé payante, ou désactivez ce compte.");
            else if (account.Tier == ProviderTier.Undeclared)
                warnings.Add($"Production : offre du compte « {account.Name} » non déclarée (Providers:Accounts:{account.Name}:Tier = paid attendu).");
        }
        return new Report(errors, warnings);
    }
}
