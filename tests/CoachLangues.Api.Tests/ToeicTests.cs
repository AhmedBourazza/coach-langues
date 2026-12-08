using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using CoachLangues.Api.Controllers;
using CoachLangues.Api.Data;
using CoachLangues.Api.Services;
using CoachLangues.Api.Services.Exams;
using CoachLangues.Api.Services.Providers;
using CoachLangues.Api.Tests.Infrastructure;
using Microsoft.AspNetCore.TestHost;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace CoachLangues.Api.Tests;

/// <summary>
/// Préparation au TOEIC, de bout en bout : diagnostic, leçons et vérifications, entraînement, révision espacée,
/// examens blancs chronométrés par le serveur, contrôle d'accès, audio et génération de questions (faux modèle).
/// </summary>
public class ToeicTests(PostgresFixture postgres) : ApiTestBase(postgres)
{
    private const string Base = "/api/exams/toeic";
    private static readonly ToeicCatalog Catalog = new();
    private PostgresFixture Postgres { get; } = postgres;

    private static int Key(string itemId, int q) => Catalog.Items[itemId].Questions[q].Answer;
    private static int Wrong(string itemId, int q) => (Key(itemId, q) + 1) % Catalog.Items[itemId].Questions[q].Options.Count;

    private static Task<AttemptView> StartAsync(ApiClient user, string kind, string? reference = null, int? count = null, bool? timed = null) =>
        user.PostAsync<AttemptView>($"{Base}/attempts", new { kind, @ref = reference, count, timed });

    private static Task<HttpResponseMessage> StartRawAsync(ApiClient user, string kind, string? reference = null) =>
        user.PostRawAsync($"{Base}/attempts", new { kind, @ref = reference });

    private static Task<HttpResponseMessage> AnswerRawAsync(ApiClient user, Guid id, string itemId, int question, int? choice, int seconds = 12) =>
        user.Http.PutAsJsonAsync($"{Base}/attempts/{id}/answers", new { itemId, question, choice, seconds }, ApiClient.Json);

    private static Task<AnswerView> AnswerAsync(ApiClient user, Guid id, string itemId, int question, int? choice, int seconds = 12) =>
        user.PutAsync<AnswerView>($"{Base}/attempts/{id}/answers", new { itemId, question, choice, seconds });

    private static async Task AssertError(HttpResponseMessage res, HttpStatusCode status, string message, string? code = null)
    {
        Assert.Equal(status, res.StatusCode);
        var body = await res.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal(message, body.GetProperty("message").GetString());
        if (code is not null) Assert.Equal(code, body.GetProperty("code").GetString());
    }

    [Fact]
    public async Task Un_nouvel_apprenant_commence_par_le_diagnostic_et_fixe_son_objectif()
    {
        var user = await NewUserAsync();
        var overview = await user.GetAsync<OverviewView>(Base);
        Assert.False(overview.PlacementDone);
        Assert.Null(overview.Estimate);
        Assert.Equal("placement", overview.Plan[0].Kind);
        Assert.Equal(Catalog.Course.Lessons.Count(), overview.LessonsTotal);

        var examDate = DateOnly.FromDateTime(DateTime.UtcNow).AddDays(60);
        var profile = await user.PutAsync<ExamProfileView>($"{Base}/profile", new { targetScore = 785, examDate, minutesPerDay = 30 });
        Assert.Equal((785, 30, 60), (profile.TargetScore!.Value, profile.MinutesPerDay, profile.DaysLeft!.Value));
        Assert.Equal(785, (await user.GetAsync<OverviewView>(Base)).Profile!.TargetScore);

        await AssertError(await user.Http.PutAsJsonAsync($"{Base}/profile", new { targetScore = 993, minutesPerDay = 30 }),
            HttpStatusCode.BadRequest, "Score visé entre 10 et 990, par pas de 5.");
        await AssertError(await user.Http.PutAsJsonAsync($"{Base}/profile", new { targetScore = 700, minutesPerDay = 2 }),
            HttpStatusCode.BadRequest, "Temps d'étude entre 5 et 240 minutes par jour.");
        // Messages traduits selon la langue du site.
        await AssertError(await user.Http.PutAsJsonAsync($"{Base}/profile?lang=en", new { targetScore = 993, minutesPerDay = 30 }),
            HttpStatusCode.BadRequest, "Target score between 10 and 990, in steps of 5.");
    }

    [Fact]
    public async Task L_apprenant_indique_son_niveau_ou_son_dernier_score_ou_dit_qu_il_ne_sait_pas()
    {
        var user = await NewUserAsync();
        var profile = await user.PutAsync<ExamProfileView>($"{Base}/profile", new { targetScore = 785, minutesPerDay = 20, level = "B1", knownScore = 605 });
        Assert.Equal(("B1", 605), (profile.Level, profile.KnownScore!.Value));
        Assert.Equal("B1", (await user.GetAsync<OverviewView>(Base)).Profile!.Level);

        // « Je ne sais pas » : ni niveau ni score, le test de positionnement le mesurera.
        profile = await user.PutAsync<ExamProfileView>($"{Base}/profile", new { targetScore = 785, minutesPerDay = 20 });
        Assert.Null(profile.Level);
        Assert.Null(profile.KnownScore);

        await AssertError(await user.Http.PutAsJsonAsync($"{Base}/profile", new { targetScore = 785, minutesPerDay = 20, level = "C2" }),
            HttpStatusCode.BadRequest, "Niveau inconnu.");
        await AssertError(await user.Http.PutAsJsonAsync($"{Base}/profile", new { targetScore = 785, minutesPerDay = 20, knownScore = 993 }),
            HttpStatusCode.BadRequest, "Score TOEIC entre 10 et 990, par pas de 5.");
        await AssertError(await user.Http.PutAsJsonAsync($"{Base}/profile?lang=en", new { targetScore = 785, minutesPerDay = 20, level = "Z9" }),
            HttpStatusCode.BadRequest, "Unknown level.");
    }

    [Fact]
    public async Task Le_diagnostic_ne_revele_rien_avant_la_remise_puis_donne_niveau_et_lacunes()
    {
        var user = await NewUserAsync();
        var attempt = await StartAsync(user, "placement");
        var form = Catalog.Forms["placement"];
        Assert.Equal(form.ItemIds.Sum(id => Catalog.Items[id].Questions.Count), attempt.Questions);
        Assert.False(attempt.Feedback);
        Assert.False(attempt.Timed);

        // Ni clé, ni explication, ni phrases entendues des Parts 1 et 2 dans ce que reçoit le navigateur.
        var raw = await user.Http.GetStringAsync($"{Base}/attempts/{attempt.Id}");
        foreach (var item in form.ItemIds.Select(id => Catalog.Items[id]))
            foreach (var q in item.Questions)
            {
                Assert.DoesNotContain(JsonEncoded(q.Explanation), raw);
                if (item.Part <= 2) Assert.All(q.Options, o => Assert.DoesNotContain(JsonEncoded(o), raw));
            }
        Assert.All(attempt.Items.Where(i => i.Part <= 2).SelectMany(i => i.Questions), q => Assert.Null(q.Options));
        Assert.All(attempt.Items, i => Assert.Null(i.Reveal));

        // Écoute toute fausse, lecture toute juste : aucune correction pendant le test.
        foreach (var item in attempt.Items)
            foreach (var q in item.Questions)
            {
                var answer = await AnswerAsync(user, attempt.Id, item.Id, q.Index, item.Part <= 4 ? Wrong(item.Id, q.Index) : Key(item.Id, q.Index));
                Assert.Null(answer.Correct);
                Assert.Null(answer.Reveal);
                Assert.Null(answer.Transcript);
            }

        // Reprise : la séance en cours est rendue telle quelle.
        var resumed = await StartAsync(user, "placement");
        Assert.Equal(attempt.Id, resumed.Id);
        Assert.Equal(attempt.Questions, resumed.Answers.Count);

        var result = await user.PostAsync<ResultView>($"{Base}/attempts/{attempt.Id}/submit");
        var listening = result.Result.Listening!;
        var reading = result.Result.Reading!;
        Assert.Equal(0, listening.Correct);
        Assert.Equal(reading.Total, reading.Correct);
        Assert.Equal((5, 495), (listening.Estimate!.Mid, reading.Estimate!.Mid));
        Assert.Equal(("<A1", "C1"), (listening.Cefr, reading.Cefr));
        Assert.NotNull(result.Result.Estimate);
        var diagnosis = result.Result.Diagnosis!;
        Assert.Equal("<A1", diagnosis.Level);
        Assert.Contains(diagnosis.Gaps, s => ToeicExam.Skill(s)!.Domain == "listening");
        Assert.DoesNotContain(diagnosis.Gaps, s => ToeicExam.Skill(s)!.Domain != "listening");
        Assert.Equal(100, diagnosis.Domains.Single(d => d.Domain == "grammar").Percent);
        // Après la remise : corrections complètes, transcription de l'écoute comprise.
        Assert.All(result.Items, c => Assert.NotNull(c.Item.Reveal));
        Assert.All(result.Items.Where(c => c.Item.Part <= 4), c => Assert.NotNull(c.Item.Reveal!.Transcript));
        Assert.Equal(result.Result.Correct, result.Items.SelectMany(c => c.Answers).Count(a => a.Correct == true));

        await AssertError(await AnswerRawAsync(user, attempt.Id, attempt.Items[0].Id, 0, 0), HttpStatusCode.Conflict, "Cette séance est terminée.", "submitted");

        var overview = await user.GetAsync<OverviewView>(Base);
        Assert.True(overview.PlacementDone);
        Assert.Equal("placement", overview.EstimateKind);
        Assert.NotEqual("placement", overview.Plan[0].Kind);
        // Les erreurs du diagnostic entrent en révision espacée.
        Assert.Equal(listening.Total, overview.ReviewsTotal);
        Assert.Contains(overview.Parts, p => p.Key == "part:5" && p.Answers > 0);
    }

    [Fact]
    public async Task La_grammaire_liste_ses_fiches_par_theme_et_sert_chaque_fiche_avec_ses_voisines()
    {
        var user = await NewUserAsync();
        var themes = await user.GetAsync<List<GrammarThemeView>>($"{Base}/grammar");
        Assert.Equal(Catalog.Grammar.Count, themes.Count);
        var ids = themes.SelectMany(t => t.Sheets).Select(s => s.Id).ToList();
        Assert.Equal(Catalog.GrammarSheets.Count(), ids.Count);
        Assert.Contains("present-perfect", ids);

        var first = await user.GetAsync<GrammarSheetView>($"{Base}/grammar/{ids[0]}");
        Assert.Null(first.Previous);
        Assert.Equal(ids[1], first.Next!.Id);
        Assert.NotEmpty(first.Sections);
        var perfect = await user.GetAsync<GrammarSheetView>($"{Base}/grammar/present-perfect");
        Assert.Equal("verb", perfect.Skill);
        Assert.Contains("l-p5-verbs", perfect.Lessons);
        Assert.Equal(themes[0].Title, perfect.Theme);
        Assert.NotEmpty(perfect.Checks);
        Assert.NotEmpty(perfect.Mistakes);
        await AssertError(await user.Http.GetAsync($"{Base}/grammar/inconnue"), HttpStatusCode.NotFound, "Fiche introuvable.");
    }

    [Fact]
    public async Task Une_lecon_corrige_chaque_reponse_et_la_verification_la_valide()
    {
        var user = await NewUserAsync();
        var course = await user.GetAsync<CourseView>($"{Base}/course");
        Assert.Equal(Catalog.Course.Lessons.Count(), course.Modules.Sum(m => m.Total));

        const string lessonId = "l-p3-detail";
        var lesson = await user.GetAsync<LessonView>($"{Base}/lessons/{lessonId}");
        var example = lesson.Blocks.First(b => b.Example is not null).Example!;
        Assert.NotNull(example.Reveal!.Transcript); // leçon guidée : l'exemple se lit avec sa transcription
        await AssertError(await user.Http.GetAsync($"{Base}/lessons/inconnue"), HttpStatusCode.NotFound, "Leçon introuvable.");

        var practice = await StartAsync(user, "lesson", lessonId);
        Assert.True(practice.Feedback);
        Assert.DoesNotContain(practice.Items, i => i.Id == example.Id);
        var set = practice.Items.First(i => i.Part == 3);
        var first = await AnswerAsync(user, practice.Id, set.Id, 0, Key(set.Id, 0));
        Assert.True(first.Correct);
        Assert.False(string.IsNullOrWhiteSpace(first.Reveal!.Explanation));
        Assert.Null(first.Reveal.Why![first.Reveal.Answer]);
        Assert.All(first.Reveal.Why.Where((_, i) => i != first.Reveal.Answer), w => Assert.False(string.IsNullOrWhiteSpace(w)));
        Assert.Null(first.Transcript); // transcription seulement quand les 3 questions ont une réponse
        // Une réponse corrigée ne se change plus.
        var again = await AnswerAsync(user, practice.Id, set.Id, 0, Wrong(set.Id, 0));
        Assert.Equal((true, Key(set.Id, 0)), (again.Correct!.Value, again.Choice!.Value));
        await AnswerAsync(user, practice.Id, set.Id, 1, Key(set.Id, 1));
        var last = await AnswerAsync(user, practice.Id, set.Id, 2, Wrong(set.Id, 2));
        Assert.False(last.Correct);
        Assert.NotNull(last.Transcript);
        await user.PostAsync<ResultView>($"{Base}/attempts/{practice.Id}/submit");
        Assert.Equal("started", (await user.GetAsync<LessonView>($"{Base}/lessons/{lessonId}")).Status);

        var check = await StartAsync(user, "check", lessonId);
        Assert.False(check.Feedback);
        Assert.Equal(Catalog.Lesson(lessonId)!.CheckCount, check.Questions);
        Assert.Empty(check.Items.Select(i => i.Id).Intersect(practice.Items.Select(i => i.Id))); // d'autres questions que l'entraînement
        foreach (var item in check.Items)
            foreach (var q in item.Questions)
                await AnswerAsync(user, check.Id, item.Id, q.Index, Key(item.Id, q.Index));
        var result = await user.PostAsync<ResultView>($"{Base}/attempts/{check.Id}/submit");
        Assert.True(result.Result.Passed);

        var after = await user.GetAsync<LessonView>($"{Base}/lessons/{lessonId}");
        Assert.Equal(("mastered", 100), (after.Status, after.BestCheck!.Value));
        Assert.Equal(1, (await user.GetAsync<OverviewView>(Base)).LessonsMastered);
    }

    [Fact]
    public async Task L_entrainement_cible_une_partie_ou_une_notion()
    {
        var user = await NewUserAsync();
        var part5 = await StartAsync(user, "practice", "part:5", count: 5);
        Assert.All(part5.Items, i => Assert.Equal(5, i.Part));
        Assert.Equal(5, part5.Questions);
        Assert.True(part5.Feedback);
        Assert.Equal(Catalog.Practice.Count(i => i.Part == 5) - 5, part5.FreshLeft);

        var graphic = await StartAsync(user, "practice", "skill:graphic", count: 3);
        Assert.All(graphic.Items, i => Assert.Contains(Catalog.Items[i.Id].Questions, q => q.Skill == "graphic"));

        // Chronométré : correction à la fin, chrono du Reading lancé tout de suite (pas d'écoute).
        var timed = await StartAsync(user, "practice", "part:7", count: 6, timed: true);
        Assert.False(timed.Feedback);
        Assert.True(timed.Timed);
        Assert.Equal("reading", timed.Phase);
        Assert.InRange(timed.ReadingRemaining!.Value, 1, timed.ReadingSeconds!.Value);

        await AssertError(await StartRawAsync(user, "practice", "part:9"), HttpStatusCode.BadRequest, "Entraînement inconnu.");
        await AssertError(await StartRawAsync(user, "quiz"), HttpStatusCode.BadRequest, "Type de séance inconnu.");
        await AssertError(await StartRawAsync(user, "mock", "mock-9"), HttpStatusCode.NotFound, "Examen blanc introuvable.");
    }

    [Fact]
    public async Task Une_erreur_revient_en_revision_espacee_jusqu_a_etre_acquise()
    {
        var user = await NewUserAsync();
        await AssertError(await StartRawAsync(user, "review"), HttpStatusCode.Conflict,
            "Rien à réviser pour le moment : reviens plus tard ou entraîne-toi librement.", "nothing_due");

        var practice = await StartAsync(user, "practice", "part:5", count: 3);
        var missed = practice.Items[0];
        await AnswerAsync(user, practice.Id, missed.Id, 0, Wrong(missed.Id, 0));

        ExamReview? review = null;
        await Factory.WithDbAsync(async db =>
        {
            review = await db.ExamReviews.SingleAsync();
            // Le lendemain : la question est à revoir.
            await db.ExamReviews.ExecuteUpdateAsync(r => r.SetProperty(x => x.NextReviewAt, DateTime.UtcNow.AddMinutes(-1)));
        });
        Assert.Equal((missed.Id, 1), (review!.ItemId, review.Box));
        Assert.InRange(review.NextReviewAt, DateTime.UtcNow.AddHours(23), DateTime.UtcNow.AddHours(25));

        var session = await StartAsync(user, "review");
        Assert.Equal(missed.Id, Assert.Single(session.Items).Id);
        var answer = await AnswerAsync(user, session.Id, missed.Id, 0, Key(missed.Id, 0));
        Assert.True(answer.Correct);

        await Factory.WithDbAsync(async db => review = await db.ExamReviews.SingleAsync());
        Assert.Equal(2, review!.Box); // boîte suivante : revue dans 3 jours
        Assert.InRange(review.NextReviewAt, DateTime.UtcNow.AddDays(2.9), DateTime.UtcNow.AddDays(3.1));
        await user.PostAsync<ResultView>($"{Base}/attempts/{session.Id}/submit");
        Assert.Equal(HttpStatusCode.Conflict, (await StartRawAsync(user, "review")).StatusCode);
    }

    [Fact]
    public async Task L_examen_blanc_suit_le_format_et_son_chrono_est_tenu_par_le_serveur()
    {
        var user = await NewUserAsync();
        var mocks = await user.GetAsync<List<MockView>>($"{Base}/mocks");
        Assert.True(mocks.Count >= 2);
        Assert.All(mocks, m => Assert.Equal(200, m.Questions));

        var mock = await StartAsync(user, "mock", "mock-1");
        Assert.True(mock.Timed);
        Assert.False(mock.Feedback);
        Assert.Equal((200, "listening", 75 * 60), (mock.Questions, mock.Phase, mock.ReadingSeconds!.Value));
        Assert.Null(mock.ReadingRemaining);
        Assert.Equal(Enumerable.Range(1, 7), mock.Items.Select(i => i.Part).Distinct());

        var listeningItem = mock.Items.First(i => i.Part == 1).Id;
        var readingItem = mock.Items.First(i => i.Part == 5).Id;
        await AssertError(await AnswerRawAsync(user, mock.Id, readingItem, 0, 0), HttpStatusCode.Conflict,
            "Commence d'abord la partie lecture.", "reading_not_started");
        await AnswerAsync(user, mock.Id, listeningItem, 0, Key(listeningItem, 0));
        Assert.Equal(mock.Id, (await StartAsync(user, "mock", "mock-1")).Id); // reprise de l'examen en cours

        var reading = await user.PostAsync<AttemptView>($"{Base}/attempts/{mock.Id}/reading");
        Assert.Equal("reading", reading.Phase);
        Assert.InRange(reading.ReadingRemaining!.Value, 75 * 60 - 30, 75 * 60);
        await AssertError(await AnswerRawAsync(user, mock.Id, listeningItem, 0, 0), HttpStatusCode.Conflict,
            "La partie écoute est close.", "listening_closed");
        await AnswerAsync(user, mock.Id, readingItem, 0, Key(readingItem, 0));

        // Le chrono expire (délai de grâce dépassé) : plus de réponse, remise automatique à la prochaine visite.
        await Factory.WithDbAsync(db => db.ExamAttempts.Where(a => a.Id == mock.Id)
            .ExecuteUpdateAsync(a => a.SetProperty(x => x.ReadingDeadline, DateTime.UtcNow.AddSeconds(-ExamSessions.GraceSeconds - 5))));
        await AssertError(await AnswerRawAsync(user, mock.Id, readingItem, 0, 1), HttpStatusCode.Conflict, "Le temps est écoulé.", "time_up");
        Assert.True((await user.GetAsync<AttemptView>($"{Base}/attempts/{mock.Id}")).Submitted);

        var result = (await user.GetAsync<ResultView>($"{Base}/attempts/{mock.Id}/result")).Result;
        Assert.Equal((2, 200, 198), (result.Correct, result.Total, result.Unanswered));
        Assert.Equal((100, 100), (result.Listening!.Total, result.Reading!.Total));
        Assert.NotNull(result.Estimate);
        Assert.Equal(75 * 60, result.ReadingUsedSeconds);
        Assert.Equal(Enumerable.Range(1, 7), result.Parts.Select(p => p.Part));

        var after = await user.GetAsync<List<MockView>>($"{Base}/mocks");
        Assert.Equal(mock.Id, after.Single(m => m.Id == "mock-1").Last!.Id);
        Assert.Contains((await user.GetAsync<List<AttemptSummary>>($"{Base}/attempts?kind=mock")), a => a.Id == mock.Id);
    }

    [Fact]
    public async Task Le_mini_examen_couvre_les_sept_parties_avec_un_chrono_proportionne()
    {
        var user = await NewUserAsync();
        var mini = await StartAsync(user, "mini");
        Assert.True(mini.Timed);
        Assert.Equal(Enumerable.Range(1, 7), mini.Items.Select(i => i.Part).Distinct().Order());
        Assert.InRange(mini.Questions, 30, 45);
        var readingQuestions = mini.Items.Where(i => i.Part >= 5).SelectMany(i => i.Questions.Select(_ => i.Part));
        Assert.Equal(ToeicExam.ReadingSecondsFor(readingQuestions), mini.ReadingSeconds);
    }

    [Fact]
    public async Task Le_test_cible_ne_porte_que_sur_les_parties_choisies_sans_estimation_de_score()
    {
        var user = await NewUserAsync();
        var test = await StartAsync(user, "mini", "parts:2,5");
        Assert.False(test.Feedback);
        Assert.True(test.Timed);
        Assert.Equal([2, 5], test.Items.Select(i => i.Part).Distinct().Order());
        Assert.InRange(test.Questions, 16, 26);
        Assert.Equal(ToeicExam.ReadingSecondsFor(test.Items.Where(i => i.Part >= 5).SelectMany(i => i.Questions.Select(_ => i.Part))), test.ReadingSeconds);

        // Sans chrono à la demande : le Reading se fait alors à son rythme.
        var untimed = await StartAsync(user, "mini", "parts:6", timed: false);
        Assert.False(untimed.Timed);
        Assert.All(untimed.Items, i => Assert.Equal(6, i.Part));

        // Une seule partie de Reading, même avec beaucoup de questions : pas d'estimation de score (elle serait trompeuse).
        var part5 = await StartAsync(user, "mini", "parts:5");
        await user.PostAsync<AttemptView>($"{Base}/attempts/{part5.Id}/reading", new { });
        foreach (var item in part5.Items)
            foreach (var q in item.Questions) await AnswerAsync(user, part5.Id, item.Id, q.Index, Key(item.Id, q.Index));
        var result = (await user.PostAsync<ResultView>($"{Base}/attempts/{part5.Id}/submit", new { })).Result;
        Assert.True(result.Total >= 10);
        Assert.Null(result.Reading!.Estimate);
        Assert.Null(result.Estimate);

        foreach (var bad in new[] { "parts:", "parts:8", "parts:1,1", "part:1", "x" })
            await AssertError(await StartRawAsync(user, "mini", bad), HttpStatusCode.BadRequest, "Test inconnu.");
    }

    [Fact]
    public async Task L_entrainement_respecte_la_difficulte_choisie()
    {
        var user = await NewUserAsync();
        foreach (var level in new[] { 1, 3 })
        {
            var practice = await user.PostAsync<AttemptView>($"{Base}/attempts", new { kind = "practice", @ref = "part:5", count = 5, difficulty = level, fresh = true });
            Assert.All(practice.Items, i => Assert.Equal(level, i.Difficulty));
        }
    }

    [Fact]
    public async Task Les_seances_d_un_autre_apprenant_sont_invisibles()
    {
        var alice = await NewUserAsync();
        var bob = await NewUserAsync();
        var attempt = await StartAsync(alice, "practice", "part:5", count: 3);
        var item = attempt.Items[0].Id;

        foreach (var res in new[]
                 {
                     await bob.Http.GetAsync($"{Base}/attempts/{attempt.Id}"),
                     await AnswerRawAsync(bob, attempt.Id, item, 0, 0),
                     await bob.PostRawAsync($"{Base}/attempts/{attempt.Id}/reading"),
                     await bob.PostRawAsync($"{Base}/attempts/{attempt.Id}/submit"),
                     await bob.Http.GetAsync($"{Base}/attempts/{attempt.Id}/result"),
                 })
            await AssertError(res, HttpStatusCode.NotFound, "Séance introuvable.");
        Assert.Empty(await bob.GetAsync<List<AttemptSummary>>($"{Base}/attempts"));
        Assert.Null((await alice.GetAsync<AttemptView>($"{Base}/attempts/{attempt.Id}")).Answers.FirstOrDefault());

        // Questions hors séance ou réponse hors des options.
        await AssertError(await AnswerRawAsync(alice, attempt.Id, "p7-01", 0, 0), HttpStatusCode.NotFound, "Question introuvable.");
        await AssertError(await AnswerRawAsync(alice, attempt.Id, item, 0, 7), HttpStatusCode.BadRequest, "Réponse invalide, réessaie.");
        await AssertError(await alice.Http.GetAsync($"{Base}/attempts/{attempt.Id}/result"), HttpStatusCode.Conflict,
            "Cette séance n'est pas encore terminée.", "not_submitted");
    }

    [Fact]
    public async Task Sans_voix_naturelle_le_navigateur_lit_le_texte_avec_le_bon_accent()
    {
        await using var factory = new ApiFactory(Postgres.NewDatabase(), settings: new Dictionary<string, string> { ["Providers:Tts:Use"] = "none" });
        var user = await ApiClient.NewUserAsync(factory);
        var item = Catalog.Items["p2-wh-01"];

        Assert.Equal(HttpStatusCode.NoContent, (await user.Http.GetAsync($"{Base}/audio/p2-wh-01/0")).StatusCode);
        var text = await user.GetAsync<SegmentTextDto>($"{Base}/audio/p2-wh-01/0/text");
        Assert.Equal(item.Lines![0].Text, text.Text);
        Assert.Equal(ExamAudio.Voices[item.Lines[0].Voice].Locale, text.Locale);
        Assert.StartsWith("en-", text.Locale);

        Assert.Equal(HttpStatusCode.NotFound, (await user.Http.GetAsync($"{Base}/audio/p5-wf-01/0")).StatusCode); // pas d'audio en lecture
        Assert.Equal(HttpStatusCode.NotFound, (await user.Http.GetAsync($"{Base}/audio/p2-wh-01/9")).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await user.Http.GetAsync($"{Base}/audio/inconnu/0")).StatusCode);

        // Annonces d'examen : celles du Listening sont lues par la voix fixe du surveillant, celles du Reading sont
        // seulement imprimées (pas d'audio).
        var directions = await user.GetAsync<List<ExamDirection>>($"{Base}/directions");
        Assert.Equal(Enumerable.Range(0, 11), directions.Select(d => d.Number));
        var part1 = directions.Single(d => d.Number == 1);
        Assert.Equal(HttpStatusCode.NoContent, (await user.Http.GetAsync($"{Base}/audio/{ExamDirections.ItemId}/1")).StatusCode);
        var spoken = await user.GetAsync<SegmentTextDto>($"{Base}/audio/{ExamDirections.ItemId}/1/text");
        Assert.Equal((part1.Text, ExamDirections.Voice), (spoken.Text, spoken.Voice));
        Assert.StartsWith("en-", spoken.Locale);
        Assert.Equal(HttpStatusCode.NotFound, (await user.Http.GetAsync($"{Base}/audio/{ExamDirections.ItemId}/5")).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await user.Http.GetAsync($"{Base}/audio/{ExamDirections.ItemId}/42")).StatusCode);

        // Enchaîner les enregistrements (et précharger les suivants) ne bute pas sur la limite de la synthèse à la demande :
        // 100 passages en rafale, audio puis texte, comme un examen blanc parcouru vite.
        for (var i = 0; i < 50; i++)
        {
            Assert.Equal(HttpStatusCode.NoContent, (await user.Http.GetAsync($"{Base}/audio/p2-wh-01/{i % 4}")).StatusCode);
            Assert.Equal(HttpStatusCode.OK, (await user.Http.GetAsync($"{Base}/audio/p2-wh-01/{i % 4}/text")).StatusCode);
        }
    }

    /// <summary>Faux modèle de voix : compte les synthèses demandées.</summary>
    private sealed class CountingTts : HttpMessageHandler
    {
        public int Calls;

        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken ct)
        {
            Interlocked.Increment(ref Calls);
            var pcm = Convert.ToBase64String(new byte[4800]);
            return Task.FromResult(new HttpResponseMessage(HttpStatusCode.OK)
            {
                Content = JsonContent.Create(new
                {
                    candidates = new[] { new { content = new { parts = new[] { new { inlineData = new { mimeType = "audio/pcm", data = pcm } } } } } },
                    usageMetadata = new { promptTokenCount = 10, candidatesTokenCount = 100 },
                }),
            });
        }
    }

    [Fact]
    public async Task L_audio_d_une_replique_est_synthetise_une_seule_fois_pour_tout_le_site()
    {
        var tts = new CountingTts();
        await using var factory = new ApiFactory(Postgres.NewDatabase(), settings: new Dictionary<string, string>
        {
            ["Gemini:ApiKey"] = "cle-de-test", ["Providers:Tts:Use"] = "gemini-tts",
        });
        await using var app = factory.WithWebHostBuilder(b => b.ConfigureTestServices(s =>
            s.AddHttpClient(GeminiTextToSpeech.HttpClientName).ConfigurePrimaryHttpMessageHandler(() => tts)));
        var alice = await ApiClient.NewUserAsync(factory);
        var bob = await ApiClient.NewUserAsync(factory);
        var http = app.CreateClient();

        async Task<HttpResponseMessage> Get(ApiClient user)
        {
            using var req = new HttpRequestMessage(HttpMethod.Get, $"{Base}/audio/p3-01/0");
            req.Headers.Authorization = user.Http.DefaultRequestHeaders.Authorization;
            return await http.SendAsync(req);
        }

        var first = await Get(alice);
        Assert.Equal(HttpStatusCode.OK, first.StatusCode);
        Assert.Equal("audio/wav", first.Content.Headers.ContentType!.MediaType);
        Assert.Equal(HttpStatusCode.OK, (await Get(bob)).StatusCode);
        Assert.Equal(1, tts.Calls);
        await factory.WithDbAsync(async db => Assert.Equal(1, await db.ExamAudioClips.CountAsync()));
    }

    [Fact]
    public async Task Les_questions_generees_sont_verifiees_partagees_et_ne_coutent_que_si_elles_sont_creees()
    {
        await using var factory = new ApiFactory(Postgres.NewDatabase(), settings: new Dictionary<string, string> { ["Credits:FreeDaily"] = "10" });
        var user = await ApiClient.NewUserAsync(factory);
        async Task<int> Left() => (await user.GetAsync<CreditsDto>("/api/credits")).Left!.Value;

        await AssertError(await user.PostRawAsync($"{Base}/generate", new { part = 1 }), HttpStatusCode.BadRequest,
            "Partie non disponible pour la génération.");

        // Stock vide : le modèle écrit 5 questions ; 3 passent la résolution à l'aveugle (clé différente, question ambiguë).
        var created = await user.PostAsync<GenerateResult>($"{Base}/generate", new { part = 5 });
        Assert.Equal((3, 3, true), (created.Generated, created.Available, created.Spent));
        var cost = (await user.GetAsync<CreditsDto>("/api/credits")).Costs[CreditActions.ExamGenerate];
        Assert.True(cost > 0);
        Assert.Equal(10 - cost, await Left());
        await factory.WithDbAsync(async db =>
        {
            var rows = await db.ExamGeneratedItems.ToListAsync();
            Assert.Equal(3, rows.Count(r => r.Status == "ok"));
            Assert.Contains(rows, r => r.Status == "rejected" && r.Report!.Contains("clé"));
            Assert.Contains(rows, r => r.Status == "rejected" && r.Report!.Contains("ambiguë"));
        });

        // Tant que le stock a des questions jamais vues : gratuit, sans appel au modèle.
        var free = await user.PostAsync<GenerateResult>($"{Base}/generate", new { part = 5 });
        Assert.Equal((0, 3, false), (free.Generated, free.Available, free.Spent));
        var spent = await Left();

        // Les questions écrites à la main sont toutes vues : l'entraînement sert les questions générées.
        await factory.WithDbAsync(async db =>
        {
            var attempt = new ExamAttempt { UserId = (await db.Users.SingleAsync()).Id, Exam = "toeic", Kind = "practice", EntriesJson = "[]", SubmittedAt = DateTime.UtcNow };
            db.ExamAttempts.Add(attempt);
            db.ExamAnswers.AddRange(Catalog.Practice.Where(i => i.Part == 5).Select(i => new ExamAnswer
            {
                AttemptId = attempt.Id, UserId = attempt.UserId, Exam = "toeic", ItemId = i.Id, Part = 5, Skill = i.Questions[0].Skill, Choice = 0,
            }));
            await db.SaveChangesAsync();
        });
        var practice = await StartAsync(user, "practice", "part:5", count: 3);
        Assert.All(practice.Items, i => Assert.True(i.Generated && i.Id.StartsWith(ExamSessions.GeneratedPrefix)));
        foreach (var item in practice.Items)
        {
            var answer = await AnswerAsync(user, practice.Id, item.Id, 0, 0);
            Assert.True(answer.Correct);
            Assert.Contains("La bonne réponse est", answer.Reveal!.Explanation);
        }

        // Stock épuisé pour cet apprenant : le modèle ne renvoie que des doublons → rien de gardé, crédits rendus.
        await AssertError(await user.PostRawAsync($"{Base}/generate", new { part = 5 }), HttpStatusCode.ServiceUnavailable,
            "Aucune question nouvelle n'a passé les vérifications. Réessaie plus tard.", "generation_rejected");
        Assert.Equal(spent, await Left());
    }

    [Fact]
    public async Task Une_panne_du_modele_pendant_la_generation_rend_les_credits()
    {
        await using var factory = new ApiFactory(Postgres.NewDatabase(), settings: new Dictionary<string, string>
        {
            ["Credits:FreeDaily"] = "10", ["Fake:ExamGenerationError"] = "true",
        });
        var user = await ApiClient.NewUserAsync(factory);
        var res = await user.PostRawAsync($"{Base}/generate", new { part = 7 });
        Assert.Equal(HttpStatusCode.ServiceUnavailable, res.StatusCode);
        Assert.Equal(10, (await user.GetAsync<CreditsDto>("/api/credits")).Left);
        await factory.WithDbAsync(async db => Assert.Equal(0, await db.ExamGeneratedItems.CountAsync()));
    }

    [Fact]
    public async Task Les_donnees_toeic_sont_exportees_et_effacees_avec_le_compte()
    {
        var user = await NewUserAsync();
        await user.PutAsync<ExamProfileView>($"{Base}/profile", new { targetScore = 650, minutesPerDay = 20, level = "A2", knownScore = 450 });
        var practice = await StartAsync(user, "practice", "part:5", count: 3);
        var item = practice.Items[0].Id;
        await AnswerAsync(user, practice.Id, item, 0, Wrong(item, 0));

        var export = await user.Http.GetFromJsonAsync<JsonElement>("/api/profile/export");
        var exams = export.GetProperty("exams");
        Assert.Equal(650, exams.GetProperty("profiles")[0].GetProperty("targetScore").GetInt32());
        Assert.Equal("A2", exams.GetProperty("profiles")[0].GetProperty("level").GetString());
        Assert.Equal(450, exams.GetProperty("profiles")[0].GetProperty("knownScore").GetInt32());
        Assert.Equal(item, exams.GetProperty("attempts")[0].GetProperty("answers")[0].GetProperty("itemId").GetString());
        Assert.Equal(item, exams.GetProperty("reviews")[0].GetProperty("itemId").GetString());
        Assert.True(exams.GetProperty("mastery").GetArrayLength() > 0);

        Assert.Equal(HttpStatusCode.NoContent, (await user.PostRawAsync("/api/profile/delete", new { password = "Motdepasse-123" })).StatusCode);
        await Factory.WithDbAsync(async db =>
        {
            Assert.Equal(0, await db.ExamProfiles.CountAsync());
            Assert.Equal(0, await db.ExamAttempts.CountAsync());
            Assert.Equal(0, await db.ExamAnswers.CountAsync());
            Assert.Equal(0, await db.ExamMasteries.CountAsync());
            Assert.Equal(0, await db.ExamReviews.CountAsync());
        });
    }

    private static string JsonEncoded(string text) => JsonSerializer.Serialize(text)[1..^1];
}

/// <summary>Calculs sans base : estimation indicative, niveaux CECRL, maîtrise, révision espacée, bilan d'une séance.</summary>
public class ToeicScoringTests
{
    [Fact]
    public void L_estimation_est_proportionnelle_bornee_et_plus_large_avec_peu_de_questions()
    {
        Assert.Equal((5, 495), (ToeicExam.Estimate(0, 100)!.Low, ToeicExam.Estimate(100, 100)!.High));
        Assert.Equal(250, ToeicExam.Estimate(50, 100)!.Mid);
        Assert.Equal(495, ToeicExam.Estimate(100, 100)!.Mid);
        Assert.Null(ToeicExam.Estimate(0, 0));
        Assert.True(ToeicExam.Margin(15, 30) > ToeicExam.Margin(50, 100));
        Assert.All(new[] { ToeicExam.Estimate(37, 100)!, ToeicExam.Estimate(8, 17)! }, e =>
        {
            Assert.True(e.Low <= e.Mid && e.Mid <= e.High);
            Assert.Equal(0, e.Mid % 5);
        });

        var total = ToeicExam.Total(new ScoreRange(300, 320, 340), new ScoreRange(260, 280, 300), 20, 20);
        Assert.Equal(600, total.Mid);
        Assert.InRange(total.High - total.Mid, 25, 30); // marges indépendantes : √(20² + 20²) ≈ 28
    }

    [Theory]
    [InlineData("listening", 274, "A2")]
    [InlineData("listening", 275, "B1")]
    [InlineData("listening", 490, "C1")]
    [InlineData("reading", 455, "C1")]
    [InlineData("reading", 385, "B2")]
    [InlineData("reading", 55, "<A1")]
    public void Les_niveaux_cecrl_suivent_les_reperes_publies(string section, int score, string level) =>
        Assert.Equal(level, ToeicExam.Cefr(section, score));

    [Fact]
    public void La_maitrise_monte_plus_pour_une_question_difficile_reussie_et_baisse_plus_pour_une_facile_ratee()
    {
        Assert.True(ExamLearning.Update(0, 10, 3, 4, true) > ExamLearning.Update(0, 10, 1, 4, true));
        Assert.True(ExamLearning.Update(0, 10, 1, 4, false) < ExamLearning.Update(0, 10, 3, 4, false));
        Assert.True(ExamLearning.Expected(-4, 3, 3) >= 1.0 / 3); // le hasard ne descend jamais sous 1 chance sur 3
        Assert.Equal(1, ExamLearning.TargetDifficulty(-3));
        Assert.Equal(3, ExamLearning.TargetDifficulty(3));
    }

    [Fact]
    public void La_revision_espacee_suit_les_boites_de_leitner()
    {
        Assert.Equal(2, ExamLearning.NextBox(1, true));
        Assert.Equal(1, ExamLearning.NextBox(4, false));
        Assert.Null(ExamLearning.NextBox(ExamLearning.MaxBox, true));
        Assert.Equal([1, 3, 7, 14, 30], Enumerable.Range(1, 5).Select(b => (int)ExamLearning.Interval(b).TotalDays));
    }

    private static (Dictionary<string, ExamItem> Items, List<ExamAnswer> Answers) Answers(int part, int count, int correct)
    {
        var catalog = new ToeicCatalog();
        var items = catalog.Practice.Where(i => i.Part == part).Take(count).ToDictionary(i => i.Id);
        var answers = items.Values.Select((i, n) => new ExamAnswer
        {
            ItemId = i.Id, Exam = "toeic", Part = part, Skill = i.Questions[0].Skill, Question = 0, Choice = 0, Correct = n < correct, Seconds = 15,
        }).ToList();
        return (items, answers);
    }

    [Fact]
    public void Le_bilan_n_estime_un_score_qu_en_evaluation_avec_assez_de_questions()
    {
        var (items, answers) = Answers(5, 12, 9);
        var practice = ExamSessions.Compute(new ExamAttempt { Exam = "toeic", Kind = "practice", EntriesJson = "[]" }, items, answers, DateTime.UtcNow);
        Assert.Null(practice.Reading!.Estimate);
        Assert.Equal((9, 12), (practice.Reading.Correct, practice.Reading.Total));

        var mini = ExamSessions.Compute(new ExamAttempt { Exam = "toeic", Kind = "mini", EntriesJson = "[]" }, items, answers, DateTime.UtcNow);
        Assert.NotNull(mini.Reading!.Estimate);
        Assert.Null(mini.Estimate); // pas d'écoute : pas de total

        var (few, fewAnswers) = Answers(5, 6, 6);
        Assert.Null(ExamSessions.Compute(new ExamAttempt { Exam = "toeic", Kind = "mini", EntriesJson = "[]" }, few, fewAnswers, DateTime.UtcNow).Reading!.Estimate);
    }

    [Theory]
    [InlineData(5, 4, true)]
    [InlineData(5, 3, false)]
    public void Une_verification_est_reussie_a_partir_de_80_pour_cent(int count, int correct, bool passed)
    {
        var (items, answers) = Answers(5, count, correct);
        Assert.Equal(passed, ExamSessions.Compute(new ExamAttempt { Exam = "toeic", Kind = "check", EntriesJson = "[]" }, items, answers, DateTime.UtcNow).Passed);
    }

    [Fact]
    public void Le_temps_du_reading_suit_le_rythme_conseille()
    {
        Assert.Equal(60, ToeicExam.ReadingSecondsFor([5, 5, 5]));
        Assert.Equal(180, ToeicExam.ReadingSecondsFor([7, 7]));
        Assert.Equal(60, ToeicExam.ReadingSecondsFor([5]));
    }
}
