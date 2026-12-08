namespace CoachLangues.Api.Services.Exams;

/// <summary>
/// Modèles d'apprentissage, sans base ni réseau (testables seuls) :
/// - maîtrise par un modèle de type Elo : le niveau θ monte quand on réussit une question plus que prévu, descend
///   sinon ; la réussite prévue tient compte de la difficulté (1 à 3) et du hasard (1 chance sur 3 ou 4) ;
/// - révision espacée des erreurs (boîtes de Leitner) ;
/// - difficulté conseillée : celle où la réussite attendue est proche de 70 % (ni trop facile, ni décourageante).
/// </summary>
public static class ExamLearning
{
    /// <summary>Difficulté d'une question sur l'échelle de θ.</summary>
    public static double Hardness(int difficulty) => difficulty switch { 1 => -0.8, 3 => 0.8, _ => 0 };

    public static double Sigmoid(double x) => 1 / (1 + Math.Exp(-x));

    /// <summary>Probabilité de réussir une question, hasard compris.</summary>
    public static double Expected(double theta, int difficulty, int options)
    {
        var chance = 1.0 / Math.Max(2, options);
        return chance + (1 - chance) * Sigmoid(theta - Hardness(difficulty));
    }

    /// <summary>Pas d'apprentissage : grand au début (peu de réponses), plus stable ensuite.</summary>
    public static double Step(int answers) => Math.Max(0.15, 0.6 / (1 + answers / 15.0));

    /// <summary>Nouveau θ après une réponse.</summary>
    public static double Update(double theta, int answers, int difficulty, int options, bool correct) =>
        Math.Clamp(theta + Step(answers) * ((correct ? 1 : 0) - Expected(theta, difficulty, options)), -4, 4);

    /// <summary>Maîtrise affichée (0 à 100) : chance de réussir une question de difficulté moyenne sans deviner.</summary>
    public static int Percent(double theta) => (int)Math.Round(100 * Sigmoid(theta));

    /// <summary>En dessous de ce nombre de réponses, la maîtrise n'est pas affichée (trop incertaine).</summary>
    public const int MinAnswersToShow = 3;

    /// <summary>Difficulté (1 à 3) dont la réussite attendue est la plus proche de 70 %.</summary>
    public static int TargetDifficulty(double theta, int options = 4) =>
        new[] { 1, 2, 3 }.OrderBy(d => Math.Abs(Expected(theta, d, options) - 0.7)).First();

    // ---------- Révision espacée ----------

    public const int MaxBox = 5;

    /// <summary>Délai avant la prochaine révision d'une question arrivée dans cette boîte.</summary>
    public static TimeSpan Interval(int box) => box switch
    {
        <= 1 => TimeSpan.FromDays(1),
        2 => TimeSpan.FromDays(3),
        3 => TimeSpan.FromDays(7),
        4 => TimeSpan.FromDays(14),
        _ => TimeSpan.FromDays(30),
    };

    /// <summary>
    /// Boîte suivante après une révision : réussie → boîte suivante (null = acquise, retirée de la révision) ;
    /// ratée → retour en boîte 1.
    /// </summary>
    public static int? NextBox(int box, bool correct) => correct ? (box >= MaxBox ? null : box + 1) : 1;

    /// <summary>Une notion faible revient en révision après ce délai (plus tôt si elle est très faible).</summary>
    public static TimeSpan DrillInterval(double theta) => Sigmoid(theta) < 0.4 ? TimeSpan.FromDays(1) : TimeSpan.FromDays(2);

    /// <summary>Une notion est faible avec assez de réponses et moins de 60 % de maîtrise.</summary>
    public static bool IsWeak(double theta, int answers) => answers >= 4 && Sigmoid(theta) < 0.6;

    /// <summary>Seuil de réussite d'une vérification de leçon.</summary>
    public const double MasteryThreshold = 0.8;
}
