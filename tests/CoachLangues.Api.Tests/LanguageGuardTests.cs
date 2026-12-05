using System.Net;
using System.Text.Json;
using CoachLangues.Api.Controllers;
using CoachLangues.Api.Data;
using CoachLangues.Api.Services;
using CoachLangues.Api.Tests.Infrastructure;
using Microsoft.EntityFrameworkCore;

namespace CoachLangues.Api.Tests;

/// <summary>Contrôle de langue sans modèle : la réponse doit être dans la langue apprise, sans faux positifs.</summary>
public class LanguageGuardTests
{
    [Theory]
    // Langue apprise, avec ou sans fautes : acceptée.
    [InlineData("Je voudrais une chambre double pour deux nuits.", "fr", LanguageVerdict.Target)]
    [InlineData("J'ai être choqué mais je suis allé au travail.", "fr", LanguageVerdict.Target)]
    [InlineData("I want eat a pizza with my friends tonight.", "en", LanguageVerdict.Target)]
    // Réponses très courtes : jamais refusées sur les mots-outils.
    [InlineData("Oui", "fr", LanguageVerdict.Target)]
    [InlineData("the cat", "fr", LanguageVerdict.Target)]
    [InlineData("OK", "en", LanguageVerdict.Target)]
    // Noms propres et emprunts : acceptés.
    [InlineData("Je m'appelle Mohammed et j'habite à Casablanca.", "fr", LanguageVerdict.Target)]
    [InlineData("Ce week-end, je vais manger une pizza avec Sarah.", "fr", LanguageVerdict.Target)]
    [InlineData("My friend Jean-Pierre lives in Marseille.", "en", LanguageVerdict.Target)]
    // Toute la réponse dans une autre langue : refusée.
    [InlineData("Je voudrais une chambre pour deux nuits.", "en", LanguageVerdict.Other)]
    [InlineData("I would like a double room for two nights.", "fr", LanguageVerdict.Other)]
    [InlineData("أريد غرفة مزدوجة من فضلك", "fr", LanguageVerdict.Other)]
    [InlineData("Quiero una habitación para dos personas, por favor.", "fr", LanguageVerdict.Other)]
    [InlineData("Ich möchte ein Zimmer für zwei Nächte, bitte.", "en", LanguageVerdict.Other)]
    // Mélange de deux langues : refusé.
    [InlineData("Je veux réserver une chambre من 12 إلى 15 juillet.", "fr", LanguageVerdict.Mixed)]
    [InlineData("Je mange un كسكس", "fr", LanguageVerdict.Mixed)]
    [InlineData("Je pense que the meeting is very important.", "fr", LanguageVerdict.Mixed)]
    public void Verdict(string text, string target, LanguageVerdict expected)
    {
        var verdict = LanguageGuard.Check(text, target).Verdict;
        // Accepté : clairement dans la langue apprise, ou trop peu d'indices (le modèle donne alors son avis).
        if (expected == LanguageVerdict.Target) Assert.Contains(verdict, new[] { LanguageVerdict.Target, LanguageVerdict.Unsure });
        else Assert.Equal(expected, verdict);
    }

    [Fact]
    public void Un_mot_isole_dans_un_autre_alphabet_au_milieu_d_une_longue_phrase_peut_etre_un_nom_propre() =>
        Assert.Equal(LanguageVerdict.Target,
            LanguageGuard.Check("Hier, mon ami محمد est venu chez moi pour regarder le match à la télévision.", "fr").Verdict);

    [Fact]
    public void Les_mots_etrangers_sont_renvoyes_pour_les_montrer() =>
        Assert.Equal(["من", "إلى"], LanguageGuard.Check("Je veux réserver une chambre من 12 إلى 15 juillet.", "fr").Foreign);

    [Fact]
    public void Avis_du_modele_suivi_seulement_sur_des_mots_presents_et_qui_ne_sont_pas_des_noms_propres()
    {
        var local = LanguageGuard.Check("Is it a gato?", "en");
        Assert.Equal(LanguageVerdict.Mixed, LanguageGuard.WithModelOpinion(local, "Is it a gato?", "mixed", ["gato"]).Verdict);
        // Mot inventé par le modèle (absent du texte) ou nom propre : ignoré.
        Assert.Equal(LanguageVerdict.Target, LanguageGuard.WithModelOpinion(local, "Is it a gato?", "mixed", ["perro"]).Verdict);
        var named = LanguageGuard.Check("I met Pedro at the station.", "en");
        Assert.Equal(LanguageVerdict.Target, LanguageGuard.WithModelOpinion(named, "I met Pedro at the station.", "mixed", ["Pedro"]).Verdict);
        // « Autre langue » sans preuve, alors que le texte est clairement dans la langue apprise : ignoré.
        var clear = LanguageGuard.Check("I would like a coffee, please.", "en");
        Assert.Equal(LanguageVerdict.Target, LanguageGuard.WithModelOpinion(clear, "I would like a coffee, please.", "other", []).Verdict);
    }

    [Fact]
    public void Detective_une_faute_ecrite_dans_une_autre_langue_est_ecartee()
    {
        var mixed = new Games.DetectiveDraft("t", "Je veux réserver une chambre du 12 au 15 juillet. Merci beaucoup pour votre aide.",
            [new("من 12 إلى", "du 12 au", "تاريخ"), new("veut", "veux", "conjugaison"), new("chambres", "chambre", "accord")]);
        var clean = new Games.DetectiveDraft("t", "Je veux réserver une chambre du 12 au 15 juillet. Merci beaucoup pour votre aide.",
            [new("veut", "veux", "conjugaison"), new("chambres", "chambre", "accord"), new("à", "du", "préposition")]);

        var built = Games.BuildDetective([mixed, clean, clean], "fr")!;
        Assert.DoesNotContain(built, t => t.Text.Contains("من"));
        Assert.All(built, t => Assert.True(LanguageGuard.IsInTarget(t.Text, "fr")));
    }

    [Fact]
    public void Detective_un_texte_correct_qui_melange_deux_langues_est_ecarte()
    {
        var draft = new Games.DetectiveDraft("t", "Je finis le rapport si nous remettons cela على لاحقا. Merci d'avance.",
            [new("finit", "finis", "conjugaison"), new("rapports", "rapport", "accord")]);
        Assert.Null(Games.BuildDetective([draft, draft, draft], "fr"));
    }
}

/// <summary>Les jeux refusent une réponse qui n'est pas dans la langue apprise : rien n'est compté ni dépensé.</summary>
public class GameLanguageTests(PostgresFixture postgres) : ApiTestBase(postgres)
{
    private static async Task<int?> CreditsLeft(ApiClient user) => (await user.GetAsync<CreditsDto>("/api/credits")).Left;

    [Fact]
    public async Task Qui_suis_je_une_question_dans_une_autre_langue_est_refusee_sans_compter()
    {
        var user = await NewUserAsync();
        var round = await user.PostAsync<WhoAmIRoundDto>("/api/games/whoami");
        var before = await CreditsLeft(user);

        var res = await user.PostRawAsync($"/api/games/whoami/{round.Id}/ask", new { text = "Est-ce que c'est un animal qui vit dans la maison ?" });
        Assert.Equal(HttpStatusCode.UnprocessableEntity, res.StatusCode);
        var body = JsonDocument.Parse(await res.Content.ReadAsStringAsync()).RootElement;
        Assert.Equal("wrong_language", body.GetProperty("code").GetString());

        Assert.Equal(before, await CreditsLeft(user)); // refusé avant l'appel au modèle : rien de dépensé
        await Factory.WithDbAsync(async db =>
        {
            var state = JsonSerializer.Deserialize<WhoAmIState>((await db.GameRounds.SingleAsync(r => r.Id == round.Id)).StateJson, Games.Json)!;
            Assert.Empty(state.Turns); // la question n'est pas comptée
        });

        // Une question dans la bonne langue, même fautive, passe.
        var ok = await user.PostAsync<AskResultDto>($"/api/games/whoami/{round.Id}/ask", new { text = "It fly?" });
        Assert.Equal(WordGames.MaxQuestions - 1, ok.QuestionsLeft);
    }

    [Fact]
    public async Task Qui_suis_je_un_mot_etranger_repere_par_le_modele_est_refuse_et_le_credit_rendu()
    {
        var user = await NewUserAsync();
        var round = await user.PostAsync<WhoAmIRoundDto>("/api/games/whoami");
        var before = await CreditsLeft(user);

        var res = await user.PostRawAsync($"/api/games/whoami/{round.Id}/ask", new { text = "Is it a gato?", spoken = true });
        Assert.Equal(HttpStatusCode.UnprocessableEntity, res.StatusCode);
        var body = JsonDocument.Parse(await res.Content.ReadAsStringAsync()).RootElement;
        Assert.Equal("mixed_language", body.GetProperty("code").GetString());
        Assert.Equal("gato", body.GetProperty("foreign")[0].GetString());
        Assert.Equal(before, await CreditsLeft(user));
    }

    [Fact]
    public async Task Interprete_recopier_la_phrase_d_origine_n_est_pas_une_traduction()
    {
        var user = await NewUserAsync();
        var round = await user.PostAsync<InterpreterRoundDto>("/api/games/interpreter");
        var res = await user.PostRawAsync($"/api/games/interpreter/{round.Id}/answer", new { index = 0, text = "J'ai faim, je voudrais manger quelque chose." });
        Assert.Equal(HttpStatusCode.UnprocessableEntity, res.StatusCode);

        // La question reste ouverte : la bonne réponse est ensuite jugée normalement.
        var ok = await user.PostAsync<InterpreterResultDto>($"/api/games/interpreter/{round.Id}/answer", new { index = 0, text = "I am hungry" });
        Assert.Equal(100, ok.Points);
    }

    [Fact]
    public async Task Fais_moi_deviner_une_description_en_arabe_ne_compte_pas_comme_essai()
    {
        var user = await NewUserAsync();
        var round = await user.PostAsync<DescribeRoundDto>("/api/games/describe");
        var res = await user.PostRawAsync($"/api/games/describe/{round.Id}/attempt", new { index = 0, text = "شيء نستعمله عندما تمطر" });
        Assert.Equal(HttpStatusCode.UnprocessableEntity, res.StatusCode);

        var hit = await user.PostAsync<DescribeResultDto>($"/api/games/describe/{round.Id}/attempt", new { index = 0, text = "It helps you stay dry outside" });
        Assert.True(hit.Found);
        Assert.Equal(WordGames.DescribeAttempts - 1, hit.AttemptsLeft); // le refus n'a pas pris d'essai
    }

    [Fact]
    public async Task Histoire_une_phrase_qui_melange_deux_langues_n_avance_pas_l_histoire()
    {
        var user = await NewUserAsync();
        var round = await user.PostAsync<StoryRoundDto>("/api/games/story", new { starter = 0 });
        var res = await user.PostRawAsync($"/api/games/story/{round.Id}/turn", new { text = "I opened the door and je suis entré dans la maison." });
        Assert.Equal(HttpStatusCode.UnprocessableEntity, res.StatusCode);

        var ok = await user.PostAsync<StoryResultDto>($"/api/games/story/{round.Id}/turn", new { text = "I looked around the room carefully." });
        Assert.Equal(WordGames.StoryTurns - 1, ok.TurnsLeft);
    }

    [Fact]
    public async Task Une_reponse_vide_est_refusee()
    {
        var user = await NewUserAsync();
        var round = await user.PostAsync<StoryRoundDto>("/api/games/story", new { starter = 0 });
        var res = await user.PostRawAsync($"/api/games/story/{round.Id}/turn", new { text = "   " });
        Assert.Equal(HttpStatusCode.BadRequest, res.StatusCode);
    }

    [Fact]
    public async Task Histoire_un_debut_inconnu_ne_coute_pas_de_credit()
    {
        var user = await NewUserAsync();
        var before = await CreditsLeft(user);
        var res = await user.PostRawAsync("/api/games/story", new { starter = 99 });
        Assert.Equal(HttpStatusCode.BadRequest, res.StatusCode);
        Assert.Equal(before, await CreditsLeft(user));
    }
}
