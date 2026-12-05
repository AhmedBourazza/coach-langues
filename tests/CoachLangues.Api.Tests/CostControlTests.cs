using CoachLangues.Api.Data;
using CoachLangues.Api.Services;
using CoachLangues.Api.Services.Live;

namespace CoachLangues.Api.Tests;

/// <summary>Réglages qui limitent ce qui est envoyé au modèle (sans base ni réseau).</summary>
public class CostControlTests
{
    private static List<ChatMessage> Conversation(int count) => Enumerable.Range(0, count)
        .Select(i => new ChatMessage { Role = i % 2 == 0 ? ChatRole.Assistant : ChatRole.User, Content = $"m{i}" }).ToList();

    [Fact]
    public void Seuls_les_derniers_messages_sont_envoyes_et_le_premier_est_du_partenaire()
    {
        var history = Conversation(30);
        var recent = CoachPrompt.Recent(history, 16);
        Assert.True(recent.Count <= 16);
        Assert.Equal(ChatRole.Assistant, recent[0].Role);
        Assert.Equal("m29", recent[^1].Content);
    }

    [Fact]
    public void Une_conversation_courte_est_envoyee_entiere()
    {
        var history = Conversation(6);
        Assert.Same(history, CoachPrompt.Recent(history, 16));
    }

    [Fact]
    public void Les_corrections_du_bilan_tiennent_sur_une_ligne()
    {
        var json = """[{"original":"veu","corrected":"veux","explanation":"long texte","kind":"error","category":"verb-form"}]""";
        Assert.Equal("veu → veux (verb-form)", CoachPrompt.CompactCorrections(json));
        Assert.Equal("", CoachPrompt.CompactCorrections("pas du json"));
    }

    [Theory]
    [InlineData("Oui", 1)]
    [InlineData("  non   merci ", 2)]
    [InlineData("je veux un café", 4)]
    public void Les_mots_d_une_replique_d_appel_sont_comptes(string line, int words) =>
        Assert.Equal(words, CallRelay.CountWords(line));
}
