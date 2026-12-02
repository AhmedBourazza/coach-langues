using CoachLangues.Api.Data;
using CoachLangues.Api.Services;

namespace CoachLangues.Api.Tests;

/// <summary>Tests unitaires des consignes envoyées au modèle (sans base ni réseau).</summary>
public class CoachPromptTests
{
    [Fact]
    public void Chaque_niveau_a_des_regles_differentes()
    {
        var rules = Enum.GetValues<CefrLevel>().Select(CoachPrompt.LevelRules).ToList();

        Assert.Equal(rules.Count, rules.Distinct().Count());
        Assert.Contains("max 8 words", CoachPrompt.LevelRules(CefrLevel.A1));
        Assert.Contains("idiomatic", CoachPrompt.LevelRules(CefrLevel.C1));
    }

    [Fact]
    public void Le_contexte_contient_le_niveau_actuel_et_les_langues()
    {
        var scenario = SeedData.Scenarios[0];
        var user = new User { Email = "a@example.test", NativeLanguage = "fr", TargetLanguage = "en", Level = CefrLevel.B2 };
        var session = new ConversationSession { Scenario = scenario, TargetLanguage = "en" };

        var context = CoachPrompt.Context(session, user);

        Assert.Contains("LEARNER LEVEL: B2", context);
        Assert.Contains("Target language (the language you speak): English", context);
        Assert.Contains("native language (for explanations and translations): French", context);
        Assert.Contains(scenario.AiRole, context);
    }

    [Fact]
    public void Le_bilan_est_normalise()
    {
        var raw = new SessionFeedback(140, "  Bravo  ", null!, null!, null!);

        var f = CoachPrompt.Normalize(raw);

        Assert.Equal(100, f.Score);
        Assert.Equal("Bravo", f.Headline);
        Assert.Empty(f.Strengths);
        Assert.Empty(f.RecurringErrors);
        Assert.Equal("", f.Advice);
    }

    [Fact]
    public void Une_conversation_doit_se_terminer_par_l_apprenant()
    {
        var history = new List<ChatMessage> { new() { Role = ChatRole.Assistant, Content = "Hi" } };

        Assert.Throws<CoachAiException>(() => CoachPrompt.EnsureEndsWithLearner(history));
        CoachPrompt.EnsureEndsWithLearner([]); // début de conversation : autorisé
    }
}
