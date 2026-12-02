using System.Net;
using CoachLangues.Api.Controllers;
using CoachLangues.Api.Data;
using CoachLangues.Api.Services;
using CoachLangues.Api.Tests.Infrastructure;
using Microsoft.EntityFrameworkCore;

namespace CoachLangues.Api.Tests;

/// <summary>Parcours guidé : déblocage, contenu gardé en base, test corrigé par le serveur, scène de l'unité.</summary>
public class UnitsTests(PostgresFixture postgres) : ApiTestBase(postgres)
{
    [Fact]
    public async Task Le_parcours_commence_par_la_premiere_unite_du_niveau()
    {
        var user = await NewUserAsync(level: CefrLevel.A1);
        var path = await user.GetAsync<PathDto>("/api/units");

        Assert.Equal(16, path.Units.Count);
        Assert.Equal(101, path.CurrentUnitId);
        Assert.Equal("available", path.Units[0].Status);
        Assert.All(path.Units.Skip(1), u => Assert.Equal("locked", u.Status));
    }

    [Fact]
    public async Task Une_unite_verrouillee_ne_s_ouvre_pas()
    {
        var user = await NewUserAsync(level: CefrLevel.A1);
        Assert.Equal(HttpStatusCode.Forbidden, (await user.Http.GetAsync("/api/units/102")).StatusCode);
    }

    [Fact]
    public async Task Le_contenu_est_verifie_et_garde_en_base_pour_tout_le_monde()
    {
        var alice = await NewUserAsync(level: CefrLevel.A1);
        var bob = await NewUserAsync(level: CefrLevel.A1);
        var before = FakeCoachAiService.LessonGenerations;

        var unit = await alice.GetAsync<UnitDetailDto>("/api/units/101");
        await bob.GetAsync<UnitDetailDto>("/api/units/101");

        Assert.Equal(before + 1, FakeCoachAiService.LessonGenerations);           // généré une seule fois
        Assert.DoesNotContain(unit.Content.Exercises, e => e.Prompt == "Incohérent"); // exercice incohérent écarté
        Assert.All(unit.Content.Quiz, q => { Assert.Null(q.AnswerIndex); Assert.Null(q.Answers); }); // réponses non envoyées
    }

    [Fact]
    public async Task Reussir_le_test_valide_l_unite_et_debloque_la_suivante()
    {
        var user = await NewUserAsync(level: CefrLevel.A1);
        await user.GetAsync<UnitDetailDto>("/api/units/101");
        await user.PostAsync<UnitStepsDto>("/api/units/101/lesson");

        var failed = await user.PostAsync<QuizResultDto>("/api/units/101/quiz", new { answers = new[] { "1", "is", "0", "am", "2" } });
        Assert.False(failed.Passed);
        Assert.Equal(40, failed.Score);

        var passed = await user.PostAsync<QuizResultDto>("/api/units/101/quiz", new { answers = new[] { "0", "AM", "0", "'m", "0" } });
        Assert.True(passed.Passed);
        Assert.Equal(102, passed.NextUnitId);

        var path = await user.GetAsync<PathDto>("/api/units");
        Assert.Equal("done", path.Units[0].Status);
        Assert.Equal("available", path.Units[1].Status);

        // Les mots de la leçon sont dans le carnet.
        var notebook = await user.GetAsync<VocabularyListDto>("/api/vocabulary");
        Assert.Contains(notebook.Items, w => w.Term == "word1");
    }

    [Fact]
    public async Task La_scene_de_l_unite_est_marquee_jouee_a_la_fin()
    {
        var user = await NewUserAsync(level: CefrLevel.A1);
        var session = await user.PostAsync<Contracts.SessionDto>("/api/sessions", new { scenarioId = 9, unitId = 101 });
        Assert.Equal(101, session.UnitId);
        await user.SendAsync(session.Id, "Hello, I am Ahmed");
        await user.PostAsync<Contracts.SessionSummaryDto>($"/api/sessions/{session.Id}/end");

        var path = await user.GetAsync<PathDto>("/api/units");
        Assert.True(path.Units[0].Steps.Scene);
    }

    [Fact]
    public async Task Une_scene_qui_ne_correspond_pas_a_l_unite_est_refusee()
    {
        var user = await NewUserAsync(level: CefrLevel.A1);
        var res = await user.PostRawAsync("/api/sessions", new { scenarioId = 1, unitId = 101 });
        Assert.Equal(HttpStatusCode.BadRequest, res.StatusCode);
    }

    [Fact]
    public void Les_formes_contractees_et_completes_sont_acceptees()
    {
        var e = new Exercise("translate", "Traduis", "Je suis content.", null, null, ["I am happy"], null, "");
        Assert.True(LessonService.IsCorrect(e, "I'm happy."));
        Assert.True(LessonService.IsCorrect(e, "i am HAPPY"));
        Assert.False(LessonService.IsCorrect(e, "I is happy"));
    }

    [Fact]
    public void Les_scenes_du_parcours_existent_et_restent_hors_de_la_grille()
    {
        var all = SeedData.Scenarios.Concat(Curriculum.UnitScenarios).ToList();
        Assert.All(Curriculum.Units, u => Assert.Contains(all, s => s.Id == u.ScenarioId));
        Assert.All(Curriculum.UnitScenarios, s => Assert.False(s.Listed));
        Assert.All(Curriculum.Units, u => Assert.Equal(3, u.Missions.Length));
    }
}
