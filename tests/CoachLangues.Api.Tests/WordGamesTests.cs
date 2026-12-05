using System.Net;
using CoachLangues.Api.Controllers;
using CoachLangues.Api.Services;
using CoachLangues.Api.Tests.Infrastructure;

namespace CoachLangues.Api.Tests;

/// <summary>Qui suis-je ?, Fais-moi deviner, Histoire à deux voix.</summary>
public class WordGamesTests(PostgresFixture postgres) : ApiTestBase(postgres)
{
    [Fact]
    public async Task Qui_suis_je_le_secret_reste_sur_le_serveur_jusqu_a_la_fin()
    {
        var user = await NewUserAsync();
        var round = await user.PostAsync<WhoAmIRoundDto>("/api/games/whoami");
        Assert.Equal("C'est un animal", round.Category);

        var question = await user.PostAsync<AskResultDto>($"/api/games/whoami/{round.Id}/ask", new { text = "It fly?" });
        Assert.Equal("no", question.Answer);
        Assert.Equal("question-form", Assert.Single(question.Corrections).Category);
        Assert.Null(question.Secret);                     // pas encore révélé

        var hint = await user.PostAsync<HintDto>($"/api/games/whoami/{round.Id}/hint");
        Assert.Equal("It says meow.", hint.Hint);
        Assert.Equal(1, hint.HintsLeft);                  // l'indice contenant le mot a été retiré

        var guess = await user.PostAsync<AskResultDto>($"/api/games/whoami/{round.Id}/ask", new { text = "Is it a cat?" });
        Assert.True(guess.Solved);
        Assert.Equal("cat", guess.Secret);

        var end = await user.PostAsync<FinishDto>($"/api/games/whoami/{round.Id}/finish", new { score = 100 });
        Assert.Equal(100 - 4 - 10, end.Score);            // 2 questions, 1 indice ; score du navigateur ignoré
    }

    [Fact]
    public async Task Fais_moi_deviner_les_mots_interdits_sont_refuses_par_le_serveur()
    {
        var user = await NewUserAsync();
        var round = await user.PostAsync<DescribeRoundDto>("/api/games/describe");
        Assert.Equal("umbrella", round.Words[0].Word);

        var banned = await user.PostAsync<DescribeResultDto>($"/api/games/describe/{round.Id}/attempt", new { index = 0, text = "You use it when it rains" });
        Assert.True(banned.Rejected);
        Assert.Equal("rain", banned.ForbiddenWord);
        Assert.Equal(WordGames.DescribeAttempts, banned.AttemptsLeft); // un refus ne coûte pas d'essai

        var miss = await user.PostAsync<DescribeResultDto>($"/api/games/describe/{round.Id}/attempt", new { index = 0, text = "It is a thing with a handle" });
        Assert.False(miss.Found);
        var hit = await user.PostAsync<DescribeResultDto>($"/api/games/describe/{round.Id}/attempt", new { index = 0, text = "It helps you stay dry outside" });
        Assert.True(hit.Found);                            // « an umbrella » = « umbrella »

        var end = await user.PostAsync<FinishDto>($"/api/games/describe/{round.Id}/finish", new { score = 0 });
        Assert.Equal(17, end.Score);                       // 1 mot sur 5, trouvé au 2e essai (20 − 3)
    }

    [Theory]
    [InlineData("They are umbrellas", "umbrella")]
    [InlineData("You can OPEN it", "open")]
    [InlineData("A thing for bad weather", null)]
    public void Mots_interdits_formes_proches(string text, string? expected)
    {
        var w = new DescribeWord("umbrella", ["rain", "open"], "parapluie");
        Assert.Equal(expected, WordGames.ForbiddenUsed(text, w));
    }

    [Fact]
    public async Task Histoire_a_deux_voix_corrige_et_continue_puis_s_arrete()
    {
        var user = await NewUserAsync();
        var round = await user.PostAsync<StoryRoundDto>("/api/games/story", new { starter = 0 });
        Assert.Equal("It was a dark and quiet night.", round.Opening);

        StoryResultDto last = null!;
        for (var i = 0; i < WordGames.StoryTurns; i++)
            last = await user.PostAsync<StoryResultDto>($"/api/games/story/{round.Id}/turn", new { text = i == 0 ? "I goed to the kitchen to find a candle." : "I looked around the room carefully." });
        Assert.True(last.Done);
        Assert.Equal(0, last.TurnsLeft);

        var extra = await user.PostRawAsync($"/api/games/story/{round.Id}/turn", new { text = "One more." });
        Assert.Equal(HttpStatusCode.BadRequest, extra.StatusCode);

        var end = await user.PostAsync<FinishDto>($"/api/games/story/{round.Id}/finish", new { score = 0 });
        Assert.Equal((int)Math.Round((85 + 5 * 100) / 6.0), end.Score);
    }

    [Fact]
    public async Task Un_debut_d_histoire_inconnu_est_refuse()
    {
        var user = await NewUserAsync();
        Assert.Equal(HttpStatusCode.BadRequest, (await user.PostRawAsync("/api/games/story", new { starter = 99 })).StatusCode);
    }
}
