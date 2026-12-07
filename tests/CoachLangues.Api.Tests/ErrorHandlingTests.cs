using System.Collections.Concurrent;
using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using CoachLangues.Api.Tests.Infrastructure;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.TestHost;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;

namespace CoachLangues.Api.Tests;

/// <summary>
/// Gestionnaire d'erreurs hors développement : réponse JSON neutre ; seules les vraies pannes sont inscrites comme
/// erreurs au journal. Une requête refusée par le serveur lui-même (trop lourde, mal formée) n'en est pas une.
/// </summary>
public class ErrorHandlingTests(PostgresFixture postgres) : ApiTestBase(postgres)
{
    [Theory]
    [InlineData(StatusCodes.Status413PayloadTooLarge, "too_large")]
    [InlineData(StatusCodes.Status400BadRequest, "bad_request")]
    public async Task Requete_refusee_par_le_serveur_garde_son_code_sans_erreur_au_journal(int status, string code)
    {
        var (res, errors) = await FailWithAsync(new BadHttpRequestException("refusée", status));

        Assert.Equal(status, (int)res.StatusCode);
        Assert.Equal(code, (await res.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("code").GetString());
        Assert.DoesNotContain(errors, e => e is BadHttpRequestException);
    }

    [Fact]
    public async Task Vraie_panne_reponse_neutre_et_erreur_au_journal()
    {
        var (res, errors) = await FailWithAsync(new InvalidOperationException("détail interne"));

        Assert.Equal(HttpStatusCode.InternalServerError, res.StatusCode);
        var body = await res.Content.ReadAsStringAsync();
        Assert.Contains("server_error", body);
        Assert.DoesNotContain("détail interne", body);
        Assert.Contains(errors, e => e is InvalidOperationException { Message: "détail interne" });
    }

    /// <summary>Une requête dont le traitement lève l'exception donnée : la réponse, et les exceptions journalisées en erreur.</summary>
    private async Task<(HttpResponseMessage Response, IReadOnlyCollection<Exception?> Errors)> FailWithAsync(Exception exception)
    {
        var log = new ErrorLog();
        await using var app = Factory.WithWebHostBuilder(b => b.ConfigureTestServices(s =>
        {
            s.AddSingleton<ILoggerProvider>(log);
            s.AddSingleton<IStartupFilter>(new FailAt("/test/panne", exception));
        }));
        var res = await app.CreateClient().GetAsync("/test/panne");
        return (res, log.Errors.ToArray());
    }

    /// <summary>Ajoute, au bout du pipeline de l'API (donc sous son gestionnaire d'erreurs), une adresse qui échoue.</summary>
    private sealed class FailAt(string path, Exception exception) : IStartupFilter
    {
        public Action<IApplicationBuilder> Configure(Action<IApplicationBuilder> next) => app =>
        {
            next(app);
            app.Map(path, branch => branch.Run(_ => throw exception));
        };
    }

    /// <summary>Garde les exceptions journalisées au niveau erreur ou au-dessus.</summary>
    private sealed class ErrorLog : ILoggerProvider, ILogger
    {
        public ConcurrentQueue<Exception?> Errors { get; } = new();
        public ILogger CreateLogger(string categoryName) => this;
        public IDisposable? BeginScope<TState>(TState state) where TState : notnull => null;
        public bool IsEnabled(LogLevel logLevel) => logLevel >= LogLevel.Error;

        public void Log<TState>(LogLevel logLevel, EventId eventId, TState state, Exception? exception,
            Func<TState, Exception?, string> formatter)
        {
            if (IsEnabled(logLevel)) Errors.Enqueue(exception);
        }

        public void Dispose() { }
    }
}
