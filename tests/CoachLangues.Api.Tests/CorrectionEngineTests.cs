using CoachLangues.Api.Data;
using CoachLangues.Api.Services;

namespace CoachLangues.Api.Tests;

/// <summary>Vérifications du moteur de correction qui ne dépendent pas du modèle.</summary>
public class CorrectionEngineTests
{
    private const string Line = "Yesterday I go to the cinema and I want eat a pizza.";

    private static readonly User Learner = new() { Email = "a@b.test", NativeLanguage = "fr", TargetLanguage = "en", Level = CefrLevel.A2 };
    private static readonly ConversationSession EnglishScene = new() { TargetLanguage = "en", User = Learner };

    [Fact]
    public void Le_correcteur_ne_recoit_la_consigne_de_changement_de_langue_que_pour_une_autre_langue()
    {
        Assert.Contains("LANGUAGE SWITCH", Corrections.Request(EnglishScene, Learner, null, "Je me sens très fatigué.", spoken: true));
        Assert.Contains("LANGUAGE SWITCH", Corrections.Request(EnglishScene, Learner, null, "نعم، أشعر بالغثيان.", spoken: true));
        Assert.DoesNotContain("LANGUAGE SWITCH", Corrections.Request(EnglishScene, Learner, null, "I want eat a pizza.", spoken: true));
    }

    [Fact]
    public void Une_version_restee_dans_l_autre_langue_n_est_pas_proposee()
    {
        var check = Corrections.WithLanguageCheck(new LineCheck([], "Je me sens très fatigué."), "Je me sens très fatigué.", "en");
        var fix = Assert.Single(check!.Corrections);
        Assert.Equal(Corrections.OtherLanguage, fix.Category);
        Assert.Equal("", fix.Corrected);
        Assert.Null(check.Natural);
    }

    [Fact]
    public void Une_phrase_dans_la_langue_apprise_garde_sa_relecture()
    {
        var original = new LineCheck([new("want eat", "want to eat", "…")], null);
        Assert.Same(original, Corrections.WithLanguageCheck(original, "I want eat a pizza.", "en"));
        Assert.Null(Corrections.WithLanguageCheck(null, "I want eat a pizza.", "en")); // non relue reste non relue
    }

    [Fact]
    public void Une_correction_qui_ne_change_rien_est_rejetee()
    {
        var kept = Corrections.Clean("Yes, I would like a chocolate cake.",
            [new("Yes, I would like a chocolate cake.", "Yes, I would like a chocolate cake", "…")], CefrLevel.B1);
        Assert.Empty(kept);
    }

    [Fact]
    public void Un_passage_absent_de_la_phrase_est_rejete()
    {
        var kept = Corrections.Clean(Line, [new("he goes", "he went", "…")], CefrLevel.B1);
        Assert.Empty(kept);
    }

    [Fact]
    public void Une_reecriture_de_toute_la_phrase_est_rejetee()
    {
        var kept = Corrections.Clean(Line,
            [new("Yesterday I go to the cinema and I want eat a pizza", "Yesterday I went to the cinema and wanted to eat a pizza", "…")],
            CefrLevel.B1);
        Assert.Empty(kept);
    }

    [Fact]
    public void Les_vraies_corrections_sont_gardees_sans_doublon_ni_chevauchement()
    {
        var kept = Corrections.Clean(Line,
        [
            new("go", "went", "passé", "error", "verb-tense"),
            new("Go", "went", "doublon", "error", "verb-tense"),
            new("want eat", "want to eat", "to + verbe", "error", "verb-form"),
            new("want", "wanted", "chevauche", "error", "verb-tense"),
        ], CefrLevel.B1);

        Assert.Equal(["go", "want eat"], kept.Select(c => c.Original));
        Assert.Equal("verb-form", kept[1].Category);
    }

    [Fact]
    public void Les_debutants_ont_au_plus_une_suggestion()
    {
        List<Correction> suggestions =
        [
            new("I want", "I'd like", "plus poli", Corrections.Suggestion, "register"),
            new("a pizza", "one pizza", "…", Corrections.Suggestion, "naturalness"),
        ];
        Assert.Single(Corrections.Clean(Line, suggestions, CefrLevel.A2));
        Assert.Equal(2, Corrections.Clean(Line, suggestions, CefrLevel.B2).Count);
    }

    [Fact]
    public void La_version_naturelle_n_apparait_que_si_elle_apporte_quelque_chose()
    {
        const string line = "I want eat a pizza.";
        List<Correction> fixes = [new("want eat", "want to eat", "…")];

        Assert.Null(Corrections.CleanNatural(line, "", fixes));
        Assert.Null(Corrections.CleanNatural(line, "I want to eat a pizza", fixes));        // = phrase corrigée
        Assert.Null(Corrections.CleanNatural(line, "I would love to order the biggest pizza on the menu with extra cheese and a drink", fixes)); // sens changé
        Assert.Equal("I'd like a pizza, please.", Corrections.CleanNatural(line, " I'd like a pizza, please. ", fixes));
    }

    [Fact]
    public void Une_categorie_inconnue_est_ignoree_et_la_ponctuation_ne_compte_pas()
    {
        var kept = Corrections.Clean("I want eat, please", [new("want eat,", "want to eat,", "…", "error", "inventée")], CefrLevel.A2);
        var c = Assert.Single(kept);
        Assert.Null(c.Category);
    }

    [Fact]
    public void Le_vote_ne_garde_que_ce_que_les_deux_essais_proposent()
    {
        List<Correction> a = [new("go", "went", "x"), new("a pizza", "the pizza", "y")];
        List<Correction> b = [new("Go", "went", "z"), new("want eat", "want to eat", "w")];

        var voted = Corrections.Vote(a, b);

        Assert.Equal("go", Assert.Single(voted).Original);
        Assert.Equal(a, Corrections.Vote(a, null));   // un essai raté : l'autre suffit
    }
}
