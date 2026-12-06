using CoachLangues.Api.Services.Providers;
using Microsoft.Extensions.Configuration;

namespace CoachLangues.Api.Tests;

/// <summary>Configuration centralisée des fournisseurs, et refus des offres gratuites en production.</summary>
public class ProviderTests
{
    private static ProviderSettings Settings(params (string Key, string Value)[] values) =>
        new(new ConfigurationBuilder()
            .AddInMemoryCollection(values.Select(v => new KeyValuePair<string, string?>(v.Key, v.Value)))
            .Build());

    [Fact]
    public void Sans_section_providers_le_comportement_reste_celui_d_avant()
    {
        var s = Settings(("Ai:Provider", "claude"));

        Assert.Equal(["whisper", "chat-model"], s.Stt);
        Assert.Equal("gemini-tts", s.Tts);
        Assert.Equal("claude", s.Chat);
        Assert.Equal(ProviderSettings.AnthropicAccount, s.AccountOf("chat-model"));
    }

    [Fact]
    public void Providers_chat_l_emporte_sur_l_ancien_reglage()
    {
        var s = Settings(("Ai:Provider", "claude"), ("Providers:Chat:Use", "gemini"));
        Assert.Equal("gemini", s.Chat);
    }

    [Fact]
    public void L_ordre_de_transcription_suit_la_configuration()
    {
        var s = Settings(("Providers:Stt:Use", "chat-model"), ("Providers:Stt:Fallback:0", "whisper"));
        Assert.Equal(["chat-model", "whisper"], s.Stt);
    }

    [Fact]
    public void En_production_un_compte_gratuit_sollicite_empeche_le_demarrage()
    {
        var s = Settings(("Gemini:ApiKey", "cle"), ("Providers:Accounts:gemini:Tier", "free"));

        var report = ProviderGuard.Check(s, isProduction: true);

        Assert.Contains(report.Errors, e => e.Contains("« gemini »") && e.Contains("gratuit"));
    }

    [Fact]
    public void En_developpement_un_compte_gratuit_est_permis()
    {
        var s = Settings(("Gemini:ApiKey", "cle"), ("Providers:Accounts:gemini:Tier", "free"),
            ("Speech:WhisperApiKey", "cle"), ("Providers:Accounts:whisper:Tier", "free"));

        var report = ProviderGuard.Check(s, isProduction: false);

        Assert.Empty(report.Errors);
        Assert.Empty(report.Warnings);
    }

    [Fact]
    public void En_production_les_comptes_payants_demarrent_sans_remarque()
    {
        var s = Settings(("Gemini:ApiKey", "cle"), ("Providers:Accounts:gemini:Tier", "paid"),
            ("Speech:WhisperApiKey", "cle"), ("Providers:Accounts:whisper:Tier", "paid"));

        var report = ProviderGuard.Check(s, isProduction: true);

        Assert.Empty(report.Errors);
        Assert.Empty(report.Warnings);
    }

    [Fact]
    public void En_production_une_offre_non_declaree_donne_un_avertissement_sans_bloquer()
    {
        var s = Settings(("Speech:WhisperApiKey", "cle"));

        var report = ProviderGuard.Check(s, isProduction: true);

        Assert.Empty(report.Errors);
        Assert.Contains(report.Warnings, w => w.Contains("« whisper »"));
    }

    [Fact]
    public void Un_compte_gratuit_desactive_ou_sans_cle_ne_bloque_pas_la_production()
    {
        var s = Settings(("Speech:WhisperApiKey", "cle"), ("Providers:Accounts:whisper:Tier", "free"),
            ("Providers:Accounts:whisper:Enabled", "false"));

        var report = ProviderGuard.Check(s, isProduction: true);

        Assert.DoesNotContain(report.Errors, e => e.Contains("« whisper »"));
    }

    [Fact]
    public void Un_compte_gratuit_qui_n_est_pas_sollicite_ne_bloque_pas_la_production()
    {
        // La clé Claude est présente mais la conversation passe par Gemini.
        var s = Settings(("Anthropic:ApiKey", "cle"), ("Providers:Accounts:anthropic:Tier", "free"),
            ("Providers:Chat:Use", "gemini"));

        var report = ProviderGuard.Check(s, isProduction: true);

        Assert.DoesNotContain(report.Errors, e => e.Contains("« anthropic »"));
    }

    [Theory]
    [InlineData("Providers:Stt:Use", "inconnu")]
    [InlineData("Providers:Tts:Use", "inconnu")]
    [InlineData("Providers:Chat:Use", "inconnu")]
    [InlineData("Providers:Accounts:gemini:Enabled", "false")]
    public void Une_configuration_incoherente_est_refusee_dans_tous_les_environnements(string key, string value)
    {
        var report = ProviderGuard.Check(Settings((key, value)), isProduction: false);
        Assert.NotEmpty(report.Errors);
    }

    [Fact]
    public void Une_offre_mal_ecrite_est_signalee()
    {
        var s = Settings(("Speech:WhisperApiKey", "cle"), ("Providers:Accounts:whisper:Tier", "gratuit"));
        Assert.Throws<InvalidOperationException>(() => s.Account("whisper"));
    }
}
