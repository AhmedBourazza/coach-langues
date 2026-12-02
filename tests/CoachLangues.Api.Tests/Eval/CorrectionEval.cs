using System.Net.Http.Json;
using System.Text.Json;
using System.Text.Json.Nodes;
using CoachLangues.Api.Data;
using CoachLangues.Api.Services;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Logging.Abstractions;
using Xunit.Abstractions;

namespace CoachLangues.Api.Tests.Eval;

/// <summary>
/// Mesure la qualité des corrections sur un jeu de phrases d'apprenants (Eval/corpus.json), avec le vrai modèle.
/// Ne tourne que sur demande (appels payants / quotas) :
///   $env:REPLIQUE_EVAL = "1"; dotnet test --filter CorrectionEval
/// Variables facultatives : REPLIQUE_EVAL_MODELS (ex. "gemini-3.5-flash-lite,gemini-3.8-flash"), REPLIQUE_EVAL_SAMPLES.
/// Précision = corrections justes / corrections proposées ; rappel = fautes trouvées / fautes attendues ;
/// fausses alertes = phrases correctes qui ont reçu au moins une correction.
/// </summary>
public class CorrectionEval(ITestOutputHelper output)
{
    private record Item(string Target, string? Native, string Level, string Partner, string Line, List<List<string>> Expected);

    private sealed record Score(string Name, int Tp, int Fp, int Fn, int FalseAlarms, int CorrectLines, int Failures)
    {
        public double Precision => Tp + Fp == 0 ? 1 : (double)Tp / (Tp + Fp);
        public double Recall => Tp + Fn == 0 ? 1 : (double)Tp / (Tp + Fn);
        public double F05 => Precision + Recall == 0 ? 0 : 1.25 * Precision * Recall / (0.25 * Precision + Recall);
        public override string ToString() =>
            $"{Name,-44} précision {Precision:P0} · rappel {Recall:P0} · F0.5 {F05:P0} · fausses alertes {FalseAlarms}/{CorrectLines} · échecs {Failures}";
    }

    [Fact]
    public async Task Qualite_des_corrections()
    {
        if (Environment.GetEnvironmentVariable("REPLIQUE_EVAL") != "1") return;

        var secrets = new ConfigurationBuilder().AddUserSecrets<Program>().AddEnvironmentVariables().Build();
        var key = secrets["Gemini:ApiKey"] ?? throw new InvalidOperationException("Gemini:ApiKey manquante (user-secrets de l'API).");
        var items = JsonSerializer.Deserialize<List<Item>>(
            await File.ReadAllTextAsync(Path.Combine(AppContext.BaseDirectory, "Eval", "corpus.json")),
            new JsonSerializerOptions(JsonSerializerDefaults.Web))!;

        var http = new HttpClient { BaseAddress = new Uri("https://generativelanguage.googleapis.com/"), Timeout = TimeSpan.FromSeconds(90) };
        // Uniquement le modèle gratuit utilisé par l'application (Flash-Lite : 15 requêtes/min, 500/jour).
        var models = (Environment.GetEnvironmentVariable("REPLIQUE_EVAL_MODELS") ?? "gemini-3.5-flash-lite").Split(',');
        var samples = Environment.GetEnvironmentVariable("REPLIQUE_EVAL_SAMPLES") ?? "2";

        var results = new List<Score>
        {
            await Run("Avant : correction dans la réponse (lite)", items, 1, (i, s, u) => Baseline(http, key, i, s, u)),
        };
        foreach (var model in models)
        {
            foreach (var n in new[] { "1", samples }.Distinct())
            {
                var engine = new GeminiCoachService(http, new ConfigurationBuilder().AddInMemoryCollection(new Dictionary<string, string?>
                {
                    ["Gemini:ApiKey"] = key, ["Gemini:CorrectionModel"] = model, ["Corrections:Samples"] = n,
                }).Build(), NullLogger<GeminiCoachService>.Instance);
                results.Add(await Run($"Après : moteur, {model}, {n} essai(s)", items, int.Parse(n),
                    async (i, s, u) => (await engine.CheckLineAsync(s, u, i.Partner, i.Line, spoken: false)).Corrections));
            }
        }

        output.WriteLine("");
        foreach (var r in results) Log(r.ToString());
    }

    private async Task<Score> Run(string name, List<Item> items, int requestsPerLine, Func<Item, ConversationSession, User, Task<List<Correction>>> check)
    {
        int tp = 0, fp = 0, fn = 0, falseAlarms = 0, failures = 0;
        foreach (var item in items)
        {
            var user = new User { Email = "eval@example.test", NativeLanguage = item.Native ?? "fr", TargetLanguage = item.Target, Level = Enum.Parse<CefrLevel>(item.Level) };
            var session = new ConversationSession
            {
                TargetLanguage = item.Target, User = user,
                Scenario = new Scenario { Id = 1, Slug = "eval", Title = "Eval", Description = "Everyday conversation", AiRole = "A friendly person in an everyday situation." },
            };

            List<Correction> got;
            try { got = await Retry(() => check(item, session, user)); }
            catch (Exception ex)
            {
                failures++;
                Log($"[échec] {item.Line} : {ex.Message}");
                continue;
            }

            var errors = got.Where(c => c.Kind != Corrections.Suggestion).ToList();
            var matched = new HashSet<int>();
            foreach (var c in errors)
            {
                var hit = item.Expected.FindIndex(e => Matches(c, e[0], e[1]));
                if (hit >= 0 && matched.Add(hit)) tp++;
                else fp++;
            }
            fn += item.Expected.Count - matched.Count;
            if (item.Expected.Count == 0 && errors.Count > 0) falseAlarms++;

            if (errors.Count != matched.Count || matched.Count != item.Expected.Count)
                Log($"[{name[..5]}] {item.Line} → {string.Join(" | ", errors.Select(c => $"{c.Original} → {c.Corrected}"))}");
            // Offre gratuite Flash-Lite : 15 requêtes/minute. Une requête toutes les 4,5 s au plus.
            await Task.Delay(4500 * requestsPerLine);
        }
        return new Score(name, tp, fp, fn, falseAlarms, items.Count(i => i.Expected.Count == 0), failures);
    }

    /// <summary>Écrit dans la sortie du test et, si REPLIQUE_EVAL_LOG est défini, dans ce fichier (suivi en direct).</summary>
    private void Log(string line)
    {
        output.WriteLine(line);
        if (Environment.GetEnvironmentVariable("REPLIQUE_EVAL_LOG") is { Length: > 0 } path) File.AppendAllText(path, line + Environment.NewLine);
    }

    /// <summary>Une correction trouve une faute attendue si elle porte sur le même passage et va dans le même sens.</summary>
    private static bool Matches(Correction c, string original, string corrected)
    {
        string N(string s) => Corrections.Normalize(s);
        bool Overlaps(string a, string b) => a.Contains(b) || b.Contains(a);
        return Overlaps(N(c.Original), N(original)) && Overlaps(N(c.Corrected), N(corrected));
    }

    private static async Task<List<Correction>> Retry(Func<Task<List<Correction>>> call)
    {
        for (var attempt = 1; ; attempt++)
        {
            try { return await call(); }
            catch (CoachAiException) when (attempt < 4) { await Task.Delay(TimeSpan.FromSeconds(15 * attempt)); }
        }
    }

    /// <summary>L'ancien fonctionnement : un seul appel (modèle lite) qui répond ET corrige.</summary>
    private static async Task<List<Correction>> Baseline(HttpClient http, string key, Item item, ConversationSession session, User user)
    {
        var body = new JsonObject
        {
            ["systemInstruction"] = new JsonObject { ["parts"] = new JsonArray(
                new JsonObject { ["text"] = BaselinePrompt.System }, new JsonObject { ["text"] = CoachPrompt.Context(session, user) }) },
            ["contents"] = new JsonArray(
                Turn("user", CoachPrompt.Opening), Turn("model", item.Partner), Turn("user", item.Line)),
            ["generationConfig"] = new JsonObject
            {
                ["responseMimeType"] = "application/json",
                ["responseJsonSchema"] = JsonNode.Parse(BaselinePrompt.TurnSchema),
                ["maxOutputTokens"] = 2000,
            },
        };
        using var req = new HttpRequestMessage(HttpMethod.Post, "v1beta/models/gemini-3.5-flash-lite:generateContent") { Content = JsonContent.Create(body) };
        req.Headers.Add("x-goog-api-key", key);
        using var res = await http.SendAsync(req);
        if (!res.IsSuccessStatusCode) throw new CoachAiException($"HTTP {(int)res.StatusCode}");
        var root = JsonNode.Parse(await res.Content.ReadAsStringAsync())!;
        var text = root["candidates"]![0]!["content"]!["parts"]![0]!["text"]!.GetValue<string>();
        return JsonNode.Parse(text)!["corrections"]!.AsArray()
            .Select(c => new Correction(c!["original"]!.GetValue<string>(), c["corrected"]!.GetValue<string>(), c["explanation"]!.GetValue<string>()))
            .ToList();

        static JsonObject Turn(string role, string text) =>
            new() { ["role"] = role, ["parts"] = new JsonArray(new JsonObject { ["text"] = text }) };
    }
}
