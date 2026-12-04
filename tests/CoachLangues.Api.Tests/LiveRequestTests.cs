using CoachLangues.Api.Data;
using CoachLangues.Api.Services.Live;

namespace CoachLangues.Api.Tests;

public class LiveRequestTests
{
    [Fact]
    public void Learner_requests_become_hidden_notes()
    {
        Assert.Contains("Repeat", CallRelay.LearnerRequest("{\"type\":\"repeat\"}"));
        Assert.Contains("slowly", CallRelay.LearnerRequest("{\"type\":\"slower\"}"));
        Assert.Null(CallRelay.LearnerRequest("{\"type\":\"other\"}"));
    }

    [Fact]
    public void Lower_levels_get_more_time_to_answer() =>
        Assert.True(LiveSetup.SilenceFor(CefrLevel.A1) > LiveSetup.SilenceFor(CefrLevel.C1));
}
