using CoachLangues.Api.Controllers;
using CoachLangues.Api.Tests.Infrastructure;

namespace CoachLangues.Api.Tests;

/// <summary>Oral : bilans d'appel, défi du jour (une minute de parole) et série.</summary>
public class SpeakingTests(PostgresFixture postgres) : ApiTestBase(postgres)
{
    [Fact]
    public async Task Le_defi_du_jour_compte_le_temps_de_parole_des_appels()
    {
        var user = await NewUserAsync();
        var before = await user.GetAsync<SpeakingDto>("/api/speaking");
        Assert.False(before.Challenge.DoneToday);
        Assert.Equal(0, before.Challenge.Streak);
        Assert.Equal(60, before.Challenge.GoalSeconds);
        Assert.True(before.Challenge.ScenarioId > 0);

        // Deux minutes d'appel, dont 40 s de parole de l'apprenant : le défi compte sa parole, pas la durée de l'appel.
        await user.PostRawAsync("/api/speaking/calls", new { seconds = 120, speakingSeconds = 40, wordsPerMinute = 90, wordsPerTurn = 7, fillers = 2, talkShare = 45, mistakes = 1 });
        var middle = await user.GetAsync<SpeakingDto>("/api/speaking");
        Assert.Equal(40, middle.Challenge.SecondsToday);
        Assert.False(middle.Challenge.DoneToday);

        await user.PostRawAsync("/api/speaking/calls", new { seconds = 90, speakingSeconds = 9999, wordsPerMinute = 9999, wordsPerTurn = 8, fillers = 0, talkShare = 50, mistakes = 0 });

        var after = await user.GetAsync<SpeakingDto>("/api/speaking");
        Assert.True(after.Challenge.DoneToday);
        Assert.Equal(1, after.Challenge.Streak);
        Assert.Equal(130, after.Challenge.SecondsToday);
        Assert.Equal(2, after.Calls);
        Assert.Equal(90, after.History[1].SpeakingSeconds);   // borné à la durée de l'appel
        Assert.Equal(400, after.History[1].WordsPerMinute);
    }
}
