using System.Text.Json;
using CoachLangues.Api.Controllers;
using CoachLangues.Api.Data;
using CoachLangues.Api.Services;
using CoachLangues.Api.Tests.Infrastructure;
using Microsoft.EntityFrameworkCore;

namespace CoachLangues.Api.Tests;

/// <summary>
/// Jeux : le texte écrit ou dicté par l'apprenant est renvoyé et gardé tel quel, à part de sa version corrigée.
/// </summary>
public class CorrectionIntegrityTests(PostgresFixture postgres) : ApiTestBase(postgres)
{
    [Fact]
    public async Task Histoire_la_phrase_originale_reste_intacte_et_la_version_corrigee_est_a_part()
    {
        var user = await NewUserAsync();
        var round = await user.PostAsync<StoryRoundDto>("/api/games/story", new { starter = 0 });
        const string line = "I goed to the kitchen to find a candle.";

        var r = await user.PostAsync<StoryResultDto>($"/api/games/story/{round.Id}/turn", new { text = $"  {line} ", spoken = true });

        Assert.Equal(line, r.Original);
        Assert.Equal("I went to the kitchen to find a candle.", r.Corrected);
        Assert.True(r.Spoken);
        Assert.Equal("goed", Assert.Single(r.Corrections).Original);

        // En base : la phrase de l'apprenant, pas sa correction.
        await Factory.WithDbAsync(async db =>
        {
            var saved = await db.GameRounds.SingleAsync(g => g.Id == round.Id);
            var state = JsonSerializer.Deserialize<StoryState>(saved.StateJson, Games.Json)!;
            var mine = Assert.Single(state.Lines, l => l.Who == "me");
            Assert.Equal(line, mine.Text);
            Assert.True(mine.Spoken);
        });
    }

    [Fact]
    public async Task Histoire_une_phrase_sans_faute_a_une_version_corrigee_identique()
    {
        var user = await NewUserAsync();
        var round = await user.PostAsync<StoryRoundDto>("/api/games/story", new { starter = 1 });
        var r = await user.PostAsync<StoryResultDto>($"/api/games/story/{round.Id}/turn", new { text = "I looked around the room carefully." });

        Assert.Empty(r.Corrections);
        Assert.Equal(r.Original, r.Corrected);
        Assert.False(r.Spoken);
    }

    [Fact]
    public async Task Qui_suis_je_la_question_est_renvoyee_telle_quelle_avec_sa_correction()
    {
        var user = await NewUserAsync();
        var round = await user.PostAsync<WhoAmIRoundDto>("/api/games/whoami");
        var r = await user.PostAsync<AskResultDto>($"/api/games/whoami/{round.Id}/ask", new { text = "It fly?", spoken = true });

        Assert.Equal("It fly?", r.Original);
        Assert.Equal("Does it fly?", r.Corrected);
        Assert.True(r.Spoken);
    }

    [Fact]
    public async Task Interprete_la_traduction_dictee_est_gardee_et_la_correction_est_a_part()
    {
        var user = await NewUserAsync();
        var round = await user.PostAsync<InterpreterRoundDto>("/api/games/interpreter");
        var r = await user.PostAsync<InterpreterResultDto>($"/api/games/interpreter/{round.Id}/answer", new { index = 0, text = "I hungry", spoken = true });

        Assert.Equal("I hungry", r.Original);
        Assert.Equal("I am hungry", r.Corrected);
        Assert.True(r.Spoken);

        // Même réponse renvoyée une deuxième fois : toujours l'original enregistré.
        var again = await user.PostAsync<InterpreterResultDto>($"/api/games/interpreter/{round.Id}/answer", new { index = 0, text = "autre chose" });
        Assert.Equal("I hungry", again.Original);
    }

    [Fact]
    public async Task Fais_moi_deviner_la_description_est_renvoyee_telle_quelle()
    {
        var user = await NewUserAsync();
        var round = await user.PostAsync<DescribeRoundDto>("/api/games/describe");
        var banned = await user.PostAsync<DescribeResultDto>($"/api/games/describe/{round.Id}/attempt", new { index = 0, text = "You use it when it rains" });
        Assert.Equal("You use it when it rains", banned.Original);

        var r = await user.PostAsync<DescribeResultDto>($"/api/games/describe/{round.Id}/attempt", new { index = 0, text = "It helps you stay dry outside", spoken = true });
        Assert.Equal("It helps you stay dry outside", r.Original);
        Assert.Equal(r.Original, r.Corrected);
        Assert.True(r.Spoken);
    }

    [Theory]
    [InlineData(true, "speech transcription")]
    [InlineData(false, "was typed")]
    public void La_consigne_de_correction_dit_si_le_texte_a_ete_dicte(bool spoken, string expected)
    {
        var user = new User { Email = "a@b.c", TargetLanguage = "en", NativeLanguage = "fr" };
        var state = new StoryState(0, [new StoryLine("ai", "Once upon a time.", [], null)]);
        Assert.Contains(expected, WordGames.StoryRequest(user, "en", state, "I goed home.", false, spoken));
        Assert.Contains(expected, WordGames.AskRequest(user, "en", new WhoAmISecret("cat", "animal", []), "It fly?", spoken));
        Assert.Contains(expected, WordGames.GuessRequest(user, "en", ["It is big"], [], spoken));
    }

    [Theory]
    [InlineData("C'est un parapluie ?", "parapluie", true)]
    [InlineData("Is it an umbrella?", "umbrella", true)]
    [InlineData("Is it umbrellas?", "umbrella", true)]
    [InlineData("Est-ce que ça sert quand il pleut ?", "parapluie", false)]
    [InlineData("Is it a catalogue?", "cat", false)]
    public void Qui_suis_je_une_question_qui_nomme_le_mot_compte_comme_trouvee(string text, string word, bool expected) =>
        Assert.Equal(expected, WordGames.NamesSecret(text, word));

    [Fact]
    public void Fais_moi_deviner_le_robot_recoit_tout_l_echange_dans_l_ordre()
    {
        var user = new User { Email = "a@b.c", TargetLanguage = "fr", NativeLanguage = "en" };
        var request = WordGames.GuessRequest(user, "fr", ["c'est la préparation des plats", "non le verbe"], ["la cuisine"]);
        var first = request.IndexOf("LEARNER: c'est la préparation des plats", StringComparison.Ordinal);
        var guess = request.IndexOf("YOU (wrong): la cuisine", StringComparison.Ordinal);
        var last = request.IndexOf("LEARNER'S LAST MESSAGE: non le verbe", StringComparison.Ordinal);
        Assert.True(first >= 0 && guess > first && last > guess, request);
    }
}
