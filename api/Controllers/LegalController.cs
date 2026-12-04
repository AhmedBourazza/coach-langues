using CoachLangues.Api.Contracts;
using CoachLangues.Api.Services;
using Microsoft.AspNetCore.Mvc;

namespace CoachLangues.Api.Controllers;

/// <summary>
/// Informations des mentions légales. Elles viennent de la configuration du serveur (variables d'environnement
/// ou user-secrets) et ne sont jamais écrites dans le dépôt.
/// </summary>
[ApiController]
[Route("api/legal")]
public class LegalController(IConfiguration config, PrivacyMaintenance privacy) : ControllerBase
{
    [HttpGet]
    public LegalInfoDto Get()
    {
        string? V(string key) => string.IsNullOrWhiteSpace(config[$"Legal:{key}"]) ? null : config[$"Legal:{key}"]!.Trim();
        Response.Headers.CacheControl = "public, max-age=300";
        return new LegalInfoDto(
            V("PublisherName"), V("PublisherStatus"), V("PublisherAddress"), V("Siret"),
            V("ContactEmail"), V("PublicationDirector"),
            V("HostName"), V("HostAddress"), V("HostPhone"), V("HostCountry"),
            LegalTerms.Version, privacy.InactiveDays,
            config.GetValue("Legal:AiProviderMayTrain", false), config.GetValue("Demo:Enabled", false),
            string.IsNullOrWhiteSpace(config["Google:ClientId"]) ? null : config["Google:ClientId"]!.Trim());
    }
}
