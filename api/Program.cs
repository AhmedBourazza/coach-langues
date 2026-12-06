using System.Security.Claims;
using System.Text;
using System.Text.Json.Serialization;
using System.Threading.RateLimiting;
using Anthropic;
using CoachLangues.Api.Data;
using CoachLangues.Api.Services;
using CoachLangues.Api.Services.Providers;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.AspNetCore.HttpOverrides;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.EntityFrameworkCore;
using Microsoft.IdentityModel.Tokens;

var builder = WebApplication.CreateBuilder(args);
var config = builder.Configuration;

// Serveur web : ne pas annoncer la technologie, et limiter la taille des requêtes à 1 Mo
// (la dictée a sa propre limite, plus haute, sur son endpoint).
builder.WebHost.ConfigureKestrel(k =>
{
    k.AddServerHeader = false;
    k.Limits.MaxRequestBodySize = 1024 * 1024;
});

builder.Services.AddControllers(o => o.Filters.Add<TranslateMessagesFilter>())
    .AddJsonOptions(o => o.JsonSerializerOptions.Converters.Add(new JsonStringEnumConverter()));
builder.Services.AddOpenApi();

// ---------- Base de données : PostgreSQL dans tous les environnements ----------
// Développement / test : base Docker locale (docker compose up -d), voir appsettings.Development.json.
// Production : ConnectionStrings__Default="Host=…;Database=…;Username=…;Password=…" (secret de l'hébergeur).
// L'adresse peut aussi être une URL postgresql://… (format des hébergeurs, ex. Neon) ou venir de DATABASE_URL.
var rawConnection = config.GetConnectionString("Default");
if (string.IsNullOrWhiteSpace(rawConnection)) rawConnection = config["DATABASE_URL"];
if (string.IsNullOrWhiteSpace(rawConnection))
    throw new InvalidOperationException("Configure 'ConnectionStrings:Default' avec une chaîne de connexion PostgreSQL.");
var connectionString = ConnectionStrings.Normalize(rawConnection);

// Plafond de connexions par instance : (nombre d'instances × plafond) doit rester sous max_connections
// de PostgreSQL (100 par défaut). Au-delà, la base refuse les connexions (« too many clients »).
// Les requêtes en surplus attendent une connexion libre dans le pool au lieu d'échouer.
var npgsqlBuilder = new Npgsql.NpgsqlConnectionStringBuilder(connectionString);
if (!connectionString.Contains("Maximum Pool Size", StringComparison.OrdinalIgnoreCase)
    && !connectionString.Contains("Max Pool Size", StringComparison.OrdinalIgnoreCase))
    npgsqlBuilder.MaxPoolSize = config.GetValue("Database:MaxPoolSize", 30);

builder.Services.AddDbContextPool<AppDbContext>(o =>
    o.UseNpgsql(npgsqlBuilder.ConnectionString, npgsql => npgsql.EnableRetryOnFailure(maxRetryCount: 3)));

builder.Services.AddHealthChecks().AddDbContextCheck<AppDbContext>("database");

// ---------- Authentification JWT (sans état : chaque instance de l'API peut servir chaque requête) ----------
var jwtKey = config["Jwt:Key"];
if (string.IsNullOrEmpty(jwtKey) || jwtKey.Length < 32)
    throw new InvalidOperationException("Configure 'Jwt:Key' (32 caractères minimum) via user-secrets ou variables d'environnement.");

builder.Services.AddAuthentication(JwtBearerDefaults.AuthenticationScheme)
    .AddJwtBearer(o =>
{
    o.TokenValidationParameters = new TokenValidationParameters
    {
        ValidateIssuer = true,
        ValidIssuer = config["Jwt:Issuer"],
        ValidateAudience = true,
        ValidAudience = config["Jwt:Audience"],
        ValidateIssuerSigningKey = true,
        IssuerSigningKey = new SymmetricSecurityKey(Encoding.UTF8.GetBytes(jwtKey)),
        ValidAlgorithms = [SecurityAlgorithms.HmacSha256], // seul l'algorithme utilisé pour signer est accepté
        RequireExpirationTime = true,
        ClockSkew = TimeSpan.FromMinutes(1),
    };
    // Révocation : un jeton dont le tampon de sécurité ne correspond plus à celui du compte (ou d'un compte supprimé)
    // est refusé. Une lecture par clé primaire à chaque requête authentifiée.
    o.Events = new JwtBearerEvents
    {
        OnTokenValidated = async ctx =>
        {
            var principal = ctx.Principal!;
            var id = principal.FindFirstValue(ClaimTypes.NameIdentifier) ?? principal.FindFirstValue("sub");
            var stamp = principal.FindFirstValue(TokenService.StampClaim) ?? "";
            var db = ctx.HttpContext.RequestServices.GetRequiredService<AppDbContext>();
            var current = Guid.TryParse(id, out var userId)
                ? await db.Users.Where(u => u.Id == userId).Select(u => u.SecurityStamp).FirstOrDefaultAsync(ctx.HttpContext.RequestAborted)
                : null;
            if (current is null || current != stamp) ctx.Fail("Session révoquée.");
        },
    };
});
builder.Services.AddAuthorization();

builder.Services.AddScoped<IPasswordHasher<User>, PasswordHasher<User>>();
builder.Services.AddSingleton<TokenService>();
builder.Services.AddScoped<LoginGuard>();
builder.Services.AddScoped<PrivacyMaintenance>();
builder.Services.AddScoped<CreditService>();
builder.Services.AddScoped<DemoGuard>();
// Anti-robot de la démo : désactivé par défaut, « turnstile » pour Cloudflare Turnstile (Captcha:SecretKey).
if (string.Equals(builder.Configuration["Captcha:Provider"], "turnstile", StringComparison.OrdinalIgnoreCase))
    builder.Services.AddSingleton<IHumanCheck, TurnstileHumanCheck>();
else
    builder.Services.AddSingleton<IHumanCheck, NoHumanCheck>();
builder.Services.AddSingleton<IGoogleTokenValidator, GoogleTokenValidator>();
// Emails transactionnels (vérification d'adresse) : Brevo dès que Brevo:ApiKey est renseignée, sinon aucun envoi.
builder.Services.AddHttpClient(BrevoEmailSender.HttpClientName, c =>
{
    c.BaseAddress = new Uri("https://api.brevo.com/");
    c.Timeout = TimeSpan.FromSeconds(15);
});
if (!string.IsNullOrWhiteSpace(config["Brevo:ApiKey"]))
    builder.Services.AddSingleton<IEmailSender, BrevoEmailSender>();
else
    builder.Services.AddSingleton<IEmailSender, LogEmailSender>();
builder.Services.AddSingleton<EmailVerification>();
// Transcription de la voix (Whisper, API compatible OpenAI) : délai court, pas de nouvel essai,
// le moteur de secours prend le relais en cas d'échec.
builder.Services.AddHttpClient(SpeechTranscriber.HttpClientName, c =>
{
    c.BaseAddress = new Uri(config["Speech:WhisperBaseUrl"] ?? "https://api.groq.com/openai/v1/");
    c.Timeout = TimeSpan.FromSeconds(20);
});
builder.Services.AddScoped<ISpeechToText, WhisperSpeechToText>();
builder.Services.AddScoped<ISpeechToText, ChatModelSpeechToText>();
builder.Services.AddScoped<SpeechTranscriber>();
builder.Services.AddMemoryCache(o => o.SizeLimit = 64 * 1024 * 1024); // audio des phrases déjà lues
builder.Services.AddHttpClient(SpeechSynthesizer.HttpClientName, c =>
{
    c.BaseAddress = new Uri("https://generativelanguage.googleapis.com/");
    c.Timeout = TimeSpan.FromSeconds(25);
});
builder.Services.AddScoped<ITextToSpeech, GeminiTextToSpeech>();
builder.Services.AddHttpClient(GoogleCloudTextToSpeech.HttpClientName, c =>
{
    c.BaseAddress = new Uri("https://texttospeech.googleapis.com/");
    c.Timeout = TimeSpan.FromSeconds(20);
});
builder.Services.AddScoped<ITextToSpeech, GoogleCloudTextToSpeech>();
builder.Services.AddSingleton<QuotaGuard>();
builder.Services.AddScoped<SpeechSynthesizer>();
builder.Services.AddSingleton<AiUsageLog>();
builder.Services.AddSingleton<GamePool>();
if (config.GetValue("Privacy:BackgroundCleanup", true))
    builder.Services.AddHostedService<PrivacyMaintenanceService>(); // comptes inactifs ou de démo, traces de connexion périmées

// Appels vocaux en direct (relais WebSocket vers Gemini Live).
builder.Services.AddSingleton<CoachLangues.Api.Services.Live.CallTicketService>();
// Moteur d'appel : Gemini Live (voix à voix) ou pipeline (transcription, modèle de conversation, voix).
builder.Services.AddSingleton<CoachLangues.Api.Services.Live.GeminiLiveClient>();
builder.Services.AddSingleton<CoachLangues.Api.Services.Live.ICallEngines, CoachLangues.Api.Services.Live.CallEngines>();
builder.Services.AddSingleton<CoachLangues.Api.Services.Live.PipelineVoiceClient>();
builder.Services.AddSingleton<CoachLangues.Api.Services.Live.ILiveVoiceClient>(sp => new CoachLangues.Api.Services.Providers.ProviderSettings(sp.GetRequiredService<IConfiguration>()).Call == "pipeline"
    ? sp.GetRequiredService<CoachLangues.Api.Services.Live.PipelineVoiceClient>()
    : sp.GetRequiredService<CoachLangues.Api.Services.Live.GeminiLiveClient>());
builder.Services.AddScoped<CoachLangues.Api.Services.Live.CallRelay>();
builder.Services.AddScoped<CoachLangues.Api.Services.Live.CallGuard>();

// ---------- Limitation de débit ----------
// "ai" : par utilisateur, protège le quota et le coût du modèle de langage.
// "auth" : par adresse IP, freine les tentatives de mot de passe en série.
// Compteurs en mémoire, propres à chaque instance de l'API.
var aiPerMinute = config.GetValue("RateLimits:AiPerMinute", 20);
var authPerMinute = config.GetValue("RateLimits:AuthPerMinute", 10);
builder.Services.AddRateLimiter(o =>
{
    o.RejectionStatusCode = StatusCodes.Status429TooManyRequests;
    o.OnRejected = async (ctx, ct) =>
    {
        if (ctx.Lease.TryGetMetadata(MetadataName.RetryAfter, out var retryAfter))
            ctx.HttpContext.Response.Headers.RetryAfter = ((int)Math.Ceiling(retryAfter.TotalSeconds)).ToString();
        await ctx.HttpContext.Response.WriteAsJsonAsync(
            new { message = "Trop de requêtes. Patiente quelques secondes avant de réessayer." }, ct);
    };
    o.AddPolicy("ai", http => RateLimitPartition.GetTokenBucketLimiter(
        http.User.FindFirstValue(ClaimTypes.NameIdentifier) ?? ClientIp(http),
        _ => new TokenBucketRateLimiterOptions
        {
            TokenLimit = aiPerMinute,
            TokensPerPeriod = aiPerMinute,
            ReplenishmentPeriod = TimeSpan.FromMinutes(1),
            QueueLimit = 0,
            AutoReplenishment = true,
        }));
    o.AddPolicy("tts", http => RateLimitPartition.GetTokenBucketLimiter(
        http.User.FindFirstValue(ClaimTypes.NameIdentifier) ?? ClientIp(http),
        _ => new TokenBucketRateLimiterOptions
        {
            TokenLimit = 40, TokensPerPeriod = 40, ReplenishmentPeriod = TimeSpan.FromMinutes(1),
            QueueLimit = 0, AutoReplenishment = true,
        }));
    // "email" : renvoi du lien de vérification, 3 par heure et par compte (chaque envoi coûte et peut servir à spammer).
    o.AddPolicy("email", http => RateLimitPartition.GetFixedWindowLimiter(
        http.User.FindFirstValue(ClaimTypes.NameIdentifier) ?? ClientIp(http),
        _ => new FixedWindowRateLimiterOptions { PermitLimit = 3, Window = TimeSpan.FromHours(1), QueueLimit = 0 }));
    o.AddPolicy("auth", http => RateLimitPartition.GetFixedWindowLimiter(
        ClientIp(http),
        _ => new FixedWindowRateLimiterOptions
        {
            PermitLimit = authPerMinute,
            Window = TimeSpan.FromMinutes(1),
            QueueLimit = 0,
        }));
});

// Derrière un proxy ou un équilibreur de charge (hébergeur), récupère la vraie IP du client.
// À n'activer que si l'API n'est joignable QUE via ce proxy : ReverseProxy__Enabled=true
var behindProxy = config.GetValue("ReverseProxy:Enabled", false);
if (behindProxy)
{
    builder.Services.Configure<ForwardedHeadersOptions>(o =>
    {
        o.ForwardedHeaders = ForwardedHeaders.XForwardedFor | ForwardedHeaders.XForwardedProto;
        o.KnownNetworks.Clear();
        o.KnownProxies.Clear();
    });
}

// ---------- Fournisseurs (section "Providers") : moteurs, ordre de relais, offre gratuite ou payante ----------
// En production, l'API refuse de démarrer si un compte sollicité est déclaré gratuit (données de test seulement).
var providers = new ProviderSettings(config);
var providerReport = ProviderGuard.Check(providers, builder.Environment.IsProduction());
if (providerReport.Errors.Count > 0)
    throw new InvalidOperationException("Configuration des fournisseurs invalide :\n- " + string.Join("\n- ", providerReport.Errors));
builder.Services.AddSingleton(providers);

// ---------- Modèle de langage : "gemini" (par défaut) ou "claude" ----------
var aiProvider = providers.Chat;
if (aiProvider == "claude")
{
    // La clé vient de 'Anthropic:ApiKey' (user-secrets) ou de la variable ANTHROPIC_API_KEY.
    // Le SDK réessaie déjà les erreurs passagères (429, 5xx).
    builder.Services.AddSingleton(_ =>
    {
        var apiKey = config["Anthropic:ApiKey"];
        return string.IsNullOrEmpty(apiKey) ? new AnthropicClient() : new AnthropicClient { ApiKey = apiKey };
    });
    builder.Services.AddScoped<ClaudeCoachService>();
}
else
{
    builder.Services.AddHttpClient<GeminiCoachService>(c =>
        {
            c.BaseAddress = new Uri("https://generativelanguage.googleapis.com/");
            c.Timeout = TimeSpan.FromSeconds(90); // au-delà du délai total ci-dessous
        })
        // Réessaie les erreurs passagères (429, 5xx, coupures réseau) avec attente croissante,
        // et coupe le circuit si Gemini est en panne plutôt que d'empiler les requêtes.
        .AddStandardResilienceHandler(o =>
        {
            o.Retry.MaxRetryAttempts = 2;
            o.AttemptTimeout.Timeout = TimeSpan.FromSeconds(30);
            o.TotalRequestTimeout.Timeout = TimeSpan.FromSeconds(75);
            o.CircuitBreaker.SamplingDuration = TimeSpan.FromSeconds(60);
        });
    // Répliques d'appel en flux : pas de nouvel essai (le relais prend la main tout de suite).
    builder.Services.AddHttpClient(GeminiCoachService.StreamHttpClientName, c =>
    {
        c.BaseAddress = new Uri("https://generativelanguage.googleapis.com/");
        c.Timeout = TimeSpan.FromSeconds(30);
    });
}

// Relais du modèle de conversation (Providers:Chat:Fallback = ["groq"]) : prend la main quand le modèle principal
// est saturé ou que son quota est atteint. Sans relais, le modèle principal seul, comme avant.
builder.Services.AddHttpClient<GroqCoachService>(c =>
{
    c.BaseAddress = new Uri(config["Groq:BaseUrl"] ?? "https://api.groq.com/openai/v1/");
    c.Timeout = TimeSpan.FromSeconds(45);
});
builder.Services.AddScoped<ICoachAiService>(sp =>
{
    ICoachAiService primary = aiProvider == "claude" ? sp.GetRequiredService<ClaudeCoachService>() : sp.GetRequiredService<GeminiCoachService>();
    var relay = providers.ChatFallback.FirstOrDefault(r => providers.Account(providers.AccountOf(r)).Usable);
    return relay is null
        ? primary
        : new FallbackCoachAiService(primary, providers.ChatAccount, sp.GetRequiredService<GroqCoachService>(), providers.AccountOf(relay),
            sp.GetRequiredService<QuotaGuard>(), sp.GetRequiredService<ILogger<FallbackCoachAiService>>(),
            TimeSpan.FromMilliseconds(config.GetValue("Calls:Pipeline:TextHedgeMs", 1000)));
});

var app = builder.Build();
foreach (var warning in providerReport.Warnings) app.Logger.LogWarning("{Warning}", warning);

// Applique les migrations EF au démarrage (crée la base si besoin ; verrou EF si plusieurs instances démarrent ensemble).
using (var scope = app.Services.CreateScope())
    DatabaseInitializer.Migrate(
        scope.ServiceProvider.GetRequiredService<AppDbContext>(),
        scope.ServiceProvider.GetRequiredService<ILogger<Program>>());

if (behindProxy) app.UseForwardedHeaders();

// En-têtes de sécurité sur toutes les réponses (API et, en production, le site Angular servi par l'API).
app.UseMiddleware<SecurityHeadersMiddleware>();
if (!app.Environment.IsDevelopment() && !app.Environment.IsEnvironment("Testing"))
    app.UseHsts(); // le navigateur n'utilisera plus que HTTPS pour ce domaine

if (app.Environment.IsDevelopment())
    app.MapOpenApi();

// Fichiers du site (production) servis avant le routage, pour ne pas être capturés par la route de repli.
var serveSite = Directory.Exists(Path.Combine(app.Environment.ContentRootPath, "wwwroot"));
if (serveSite)
{
    app.UseDefaultFiles();
    app.UseStaticFiles();
}
app.UseRouting();

app.UseWebSockets(new WebSocketOptions { KeepAliveInterval = TimeSpan.FromSeconds(20) });
app.UseAuthentication();
app.UseRateLimiter();
app.UseAuthorization();

app.MapHealthChecks("/health");
app.MapControllers();

// En production, l'API sert aussi le site Angular (wwwroot) : une seule adresse, un seul service.
// Toute adresse hors /api renvoie index.html (le routeur Angular prend le relais).
if (serveSite)
    app.MapFallbackToFile("{*path:regex(^(?!api/|health).*$)}", "index.html");

app.Run();

static string ClientIp(HttpContext http) => http.Connection.RemoteIpAddress?.ToString() ?? "inconnue";

/// <summary>Rendu public pour les tests d’intégration (WebApplicationFactory).</summary>
public partial class Program;
