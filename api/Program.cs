using System.Text;
using System.Text.Json.Serialization;
using Anthropic;
using CoachLangues.Api.Data;
using CoachLangues.Api.Services;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using Microsoft.IdentityModel.Tokens;

var builder = WebApplication.CreateBuilder(args);
var config = builder.Configuration;

builder.Services.AddControllers()
    .AddJsonOptions(o => o.JsonSerializerOptions.Converters.Add(new JsonStringEnumConverter()));
builder.Services.AddOpenApi();

builder.Services.AddDbContext<AppDbContext>(o =>
    o.UseSqlite(config.GetConnectionString("Default") ?? "Data Source=coach.db"));

// Authentification JWT
var jwtKey = config["Jwt:Key"];
if (string.IsNullOrEmpty(jwtKey) || jwtKey.Length < 32)
    throw new InvalidOperationException("Configure 'Jwt:Key' (32 caractères minimum) via user-secrets ou variables d'environnement.");

builder.Services.AddAuthentication(JwtBearerDefaults.AuthenticationScheme)
    .AddJwtBearer(o => o.TokenValidationParameters = new TokenValidationParameters
    {
        ValidateIssuer = true,
        ValidIssuer = config["Jwt:Issuer"],
        ValidateAudience = true,
        ValidAudience = config["Jwt:Audience"],
        ValidateIssuerSigningKey = true,
        IssuerSigningKey = new SymmetricSecurityKey(Encoding.UTF8.GetBytes(jwtKey)),
    });
builder.Services.AddAuthorization();

builder.Services.AddScoped<IPasswordHasher<User>, PasswordHasher<User>>();
builder.Services.AddSingleton<TokenService>();

// Fournisseur d'IA : "gemini" (par défaut) ou "claude".
var aiProvider = (config["Ai:Provider"] ?? "gemini").ToLowerInvariant();
if (aiProvider == "claude")
{
    // La clé vient de 'Anthropic:ApiKey' (user-secrets) ou de la variable ANTHROPIC_API_KEY.
    builder.Services.AddSingleton(_ =>
    {
        var apiKey = config["Anthropic:ApiKey"];
        return string.IsNullOrEmpty(apiKey) ? new AnthropicClient() : new AnthropicClient { ApiKey = apiKey };
    });
    builder.Services.AddScoped<ICoachAiService, ClaudeCoachService>();
}
else
{
    builder.Services.AddHttpClient<ICoachAiService, GeminiCoachService>(c =>
    {
        c.BaseAddress = new Uri("https://generativelanguage.googleapis.com/");
        c.Timeout = TimeSpan.FromSeconds(60);
    });
}

var app = builder.Build();

// Applique les migrations EF au démarrage (crée la base si besoin).
using (var scope = app.Services.CreateScope())
    DatabaseInitializer.Migrate(
        scope.ServiceProvider.GetRequiredService<AppDbContext>(),
        scope.ServiceProvider.GetRequiredService<ILogger<Program>>());

if (app.Environment.IsDevelopment())
    app.MapOpenApi();

app.UseAuthentication();
app.UseAuthorization();
app.MapControllers();

app.Run();
