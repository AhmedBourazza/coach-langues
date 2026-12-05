using System.Globalization;
using System.Text.RegularExpressions;

namespace CoachLangues.Api.Services;

/// <summary>Résultat du contrôle de langue d'une réponse.</summary>
public enum LanguageVerdict
{
    /// <summary>Clairement dans la langue apprise.</summary>
    Target,
    /// <summary>Trop peu d'indices pour trancher (réponse courte, sans mots-outils) : le modèle donne son avis.</summary>
    Unsure,
    /// <summary>Écrite dans une autre langue.</summary>
    Other,
    /// <summary>Mélange la langue apprise et une autre langue.</summary>
    Mixed,
}

public record LanguageCheck(LanguageVerdict Verdict, IReadOnlyList<string> Foreign)
{
    public bool Rejected => Verdict is LanguageVerdict.Other or LanguageVerdict.Mixed;
}

/// <summary>
/// Vérifie qu'un texte est écrit dans la langue apprise, sans appel au modèle :
/// 1. l'alphabet (le français et l'anglais s'écrivent en lettres latines : de l'arabe dedans est une autre langue) ;
/// 2. les mots-outils propres à chaque langue (« the », « and » ; « le », « est » ; « el », « y » ; « der », « und »…),
///    qu'on ne glisse pas par hasard dans une phrase. Les noms propres, les nombres et les mots empruntés n'en font pas partie.
/// Une réponse très courte n'est jamais refusée sur ce seul critère (sauf alphabet étranger).
/// </summary>
public static partial class LanguageGuard
{
    /// <summary>Langues à alphabet latin que le site connaît (cibles et langues maternelles).</summary>
    private static readonly Dictionary<string, HashSet<string>> FunctionWords = new()
    {
        ["fr"] = Set("le les des du une est et je tu il elle nous vous ils elles ce cette ces mon ma mes ton ta tes son sa ses notre " +
                     "votre leur leurs dans pour avec sur pas ne qui quoi où mais au aux très aussi être avoir suis sont était étais " +
                     "ai avez avons fait chez sans peut veux voudrais oui bonjour merci j qu c l parce alors donc ici déjà toujours es y"),
        ["en"] = Set("the and is are was were be been have has had do does did i you he she it we they my your his her our their " +
                     "this that these those with for of to not what where when who why how can could would will should there here " +
                     "yes hello thanks please from at but very like want am don isn aren wasn didn doesn won"),
        ["es"] = Set("el los las una unos unas es está están y del por para con pero muy yo tú él ella nosotros ustedes mi mis su sus " +
                     "como qué dónde cuándo sí gracias hola hay tengo tiene quiero estoy soy eres también porque lo esto eso"),
        ["de"] = Set("der das und ist sind ich er sie wir ihr nicht ein eine einen mit für auf von zu den dem ja nein danke bitte " +
                     "hallo auch aber oder wie was wo warum haben habe bin bist mein meine dein sehr gut kein keine ist es"),
    };

    private static HashSet<string> Set(string words) => words.Split(' ', StringSplitOptions.RemoveEmptyEntries).ToHashSet();

    /// <summary>Langues cibles écrites en lettres latines.</summary>
    private static bool LatinTarget(string target) => target is "fr" or "en" or "es" or "de";

    /// <summary>
    /// Contrôle d'une réponse. <paramref name="allowed"/> : mots acceptés quelle que soit leur langue (mots du jeu, noms propres connus).
    /// </summary>
    public static LanguageCheck Check(string text, string target, IEnumerable<string>? allowed = null)
    {
        var allow = (allowed ?? []).SelectMany(a => Words(a)).Select(w => w.ToLowerInvariant()).ToHashSet();
        var words = Words(text).Where(w => !allow.Contains(w.ToLowerInvariant())).ToList();
        if (words.Count == 0) return new(LanguageVerdict.Target, []);

        // 1. Alphabet : un mot écrit dans un autre alphabet que celui de la langue apprise.
        if (LatinTarget(target))
        {
            var foreignScript = words.Where(w => !IsLatinWord(w)).ToList();
            var latin = words.Count - foreignScript.Count;
            if (foreignScript.Count > 0)
            {
                if (latin == 0 || foreignScript.Count >= latin) return new(LanguageVerdict.Other, foreignScript);
                // Un seul mot isolé dans une longue phrase peut être un nom propre écrit dans son alphabet.
                if (foreignScript.Count >= 2 || latin < 6) return new(LanguageVerdict.Mixed, foreignScript);
            }
        }

        // 2. Mots-outils : propres à une langue, fréquents, et jamais des noms propres.
        if (!FunctionWords.TryGetValue(target, out var own)) return new(LanguageVerdict.Unsure, []);
        var lower = words.Select(w => w.ToLowerInvariant()).ToList();
        var t = lower.Count(own.Contains);
        var (o, otherHits) = FunctionWords.Where(kv => kv.Key != target)
            .Select(kv => (Count: lower.Count(w => kv.Value.Contains(w) && !own.Contains(w)),
                Hits: words.Where(w => kv.Value.Contains(w.ToLowerInvariant()) && !own.Contains(w.ToLowerInvariant()))
                    .Distinct(StringComparer.OrdinalIgnoreCase).ToList()))
            .OrderByDescending(x => x.Count).First();

        if (words.Count < 3) return new(o >= 2 && t == 0 ? LanguageVerdict.Other : LanguageVerdict.Target, o >= 2 && t == 0 ? otherHits : []);
        if (o >= 2 && t == 0) return new(LanguageVerdict.Other, otherHits);
        if (o >= 2 && o >= 4 * t) return new(LanguageVerdict.Other, otherHits);
        if (o >= 2 && (double)o / (t + o) >= 0.3) return new(LanguageVerdict.Mixed, otherHits);
        if (t >= 2 && o <= 1) return new(LanguageVerdict.Target, []);
        return new(LanguageVerdict.Unsure, []);
    }

    /// <summary>
    /// Avis du modèle, qui repère aussi les noms et verbes d'une autre langue (« Is it a gato? »), invisibles pour les
    /// mots-outils. Il n'est suivi que sur des preuves : les mots étrangers qu'il cite doivent être dans le texte, sans
    /// majuscule au milieu de la phrase (nom propre) et hors des mots autorisés. « Tout dans une autre langue » n'est retenu
    /// que si le contrôle sans modèle n'avait pas déjà reconnu la langue apprise.
    /// </summary>
    public static LanguageCheck WithModelOpinion(LanguageCheck local, string text, string? modelVerdict, IEnumerable<string>? modelForeign,
        IEnumerable<string>? allowed = null)
    {
        if (local.Rejected) return local;
        var allow = (allowed ?? []).SelectMany(a => Words(a)).Select(w => w.ToLowerInvariant()).ToHashSet();
        var words = Words(text).ToList();
        var foreign = (modelForeign ?? [])
            .SelectMany(f => Words(f))
            .Where(f => !allow.Contains(f.ToLowerInvariant()))
            .Where(f => words.Select((w, i) => (w, i)).Any(x => x.w.Equals(f, StringComparison.OrdinalIgnoreCase) && (x.i == 0 || !char.IsUpper(x.w[0]))))
            .Distinct(StringComparer.OrdinalIgnoreCase).ToList();
        if (modelVerdict == "other" && words.Count >= 3 && local.Verdict == LanguageVerdict.Unsure) return new(LanguageVerdict.Other, foreign);
        if (foreign.Count > 0 && (modelVerdict is "mixed" or "other"))
            return new(foreign.Count >= words.Count ? LanguageVerdict.Other : LanguageVerdict.Mixed, foreign);
        return local with { Verdict = LanguageVerdict.Target };
    }

    /// <summary>
    /// Texte produit par le modèle et censé être dans la langue apprise (texte du Détective, phrase de l'histoire…) :
    /// refusé s'il contient un autre alphabet, ou s'il est clairement écrit ou mélangé avec une autre langue.
    /// </summary>
    public static bool IsInTarget(string? text, string target) =>
        !string.IsNullOrWhiteSpace(text) && !Check(text, target).Rejected;

    /// <summary>Mots du texte : suites de lettres (« j'ai » donne « j » et « ai » ; les chiffres ne comptent pas).</summary>
    public static IEnumerable<string> Words(string text) => WordPattern().Matches(text).Select(m => m.Value);

    private static bool IsLatinWord(string word) => word.All(c =>
        !char.IsLetter(c) || c < 0x0250 || (c >= 0x1E00 && c <= 0x1EFF) || CharUnicodeInfo.GetUnicodeCategory(c) == UnicodeCategory.NonSpacingMark);

    [GeneratedRegex(@"[\p{L}\p{M}]+")]
    private static partial Regex WordPattern();
}
