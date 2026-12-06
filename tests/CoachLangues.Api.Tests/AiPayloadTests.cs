using System.Net;
using System.Runtime.CompilerServices;
using System.Text;
using System.Text.Json.Nodes;
using Anthropic;
using CoachLangues.Api.Data;
using CoachLangues.Api.Services;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Logging.Abstractions;

namespace CoachLangues.Api.Tests;

/// <summary>
/// Garde-fou des optimisations de coût : le contenu envoyé aux modèles (consignes, contexte, historique, schémas,
/// paramètres) doit rester exactement celui des instantanés enregistrés. Aucune requête ne sort : un faux transport
/// capture le corps et renvoie une réponse fictive.
/// Seule différence tolérée côté Claude : les marqueurs de cache (« cache_control »), qui ne changent pas la réponse.
/// Pour régénérer les instantanés (changement de prompt voulu) : variable UPDATE_AI_PAYLOADS=1.
/// </summary>
public class AiPayloadTests
{
    // ---------- Données fixes ----------

    private static readonly User Learner = new()
    {
        Id = Guid.Parse("11111111-1111-1111-1111-111111111111"), Email = "lea@example.test", DisplayName = "Léa",
        NativeLanguage = "fr", TargetLanguage = "en", Level = CefrLevel.A2, Goal = "voyage",
    };

    private static readonly ConversationSession Session = new()
    {
        Id = Guid.Parse("22222222-2222-2222-2222-222222222222"), UserId = Learner.Id, User = Learner, TargetLanguage = "en",
        Scenario = new Scenario { Id = 1, Slug = "cafe", Title = "At the café", Description = "Order a drink", AiRole = "A friendly waiter in a London café." },
    };

    private static ChatMessage Msg(ChatRole role, string text, string? corrections = null) =>
        new() { SessionId = Session.Id, Role = role, Content = text, CorrectionsJson = corrections };

    private static readonly List<ChatMessage> History =
    [
        Msg(ChatRole.Assistant, "Hello! What would you like to drink?"),
        Msg(ChatRole.User, "I want drink a coffee please", """[{"original":"want drink","corrected":"want to drink","explanation":"to + verbe","kind":"error","category":"grammar"}]"""),
        Msg(ChatRole.Assistant, "Sure, you'd like to drink a coffee. Milk or sugar?"),
        Msg(ChatRole.User, "With milk, thank you"),
    ];

    /// <summary>Texte de réponse qui convient à tous les appels (champs inconnus ignorés à la lecture).</summary>
    private const string AnyAnswer = """{"reply":"Here you go!","newWords":[],"corrections":[],"natural":null,"score":80,"headline":"Bien","strengths":[],"recurringErrors":[],"advice":"Continue","text":"hello","items":[]}""";

    // ---------- Gemini : corps strictement identiques ----------

    [Fact]
    public async Task Gemini_envoie_exactement_les_memes_requetes()
    {
        var bodies = await CaptureGemini(async ai =>
        {
            await ai.NextTurnAsync(Session, Learner, []);
            await ai.NextTurnAsync(Session, Learner, History);
            await ai.CheckLineAsync(Session, Learner, History[2].Content, History[3].Content, spoken: false);
            await ai.SummarizeAsync(Session, Learner, History);
            await ai.GenerateAsync(Games.InterpreterSystem, Games.LevelRequest(Learner, "en"), Games.InterpreterSchema, 3000);
            await ai.TranscribeAsync([1, 2, 3, 4], "audio/wav", "en");
        });
        Compare("gemini", bodies, stripCacheControl: false);
    }

    // ---------- Claude : identiques, aux marqueurs de cache près ----------

    [Fact]
    public async Task Claude_envoie_les_memes_requetes_aux_marqueurs_de_cache_pres()
    {
        var bodies = await CaptureClaude(async ai =>
        {
            await ai.NextTurnAsync(Session, Learner, []);
            await ai.NextTurnAsync(Session, Learner, History);
            await ai.CheckLineAsync(Session, Learner, History[2].Content, History[3].Content, spoken: false);
            await ai.SummarizeAsync(Session, Learner, History);
            await ai.GenerateAsync(Games.InterpreterSystem, Games.LevelRequest(Learner, "en"), Games.InterpreterSchema, 3000);
        });
        Compare("claude", bodies, stripCacheControl: true);
    }

    // ---------- Transport factice ----------

    private static async Task<List<string>> CaptureGemini(Func<GeminiCoachService, Task> run)
    {
        var handler = new CaptureHandler(_ => new JsonObject
        {
            ["candidates"] = new JsonArray { new JsonObject
            {
                ["content"] = new JsonObject { ["parts"] = new JsonArray { new JsonObject { ["text"] = AnyAnswer } } },
                ["finishReason"] = "STOP",
            } },
            ["usageMetadata"] = new JsonObject { ["promptTokenCount"] = 100, ["candidatesTokenCount"] = 10 },
        }.ToJsonString());
        var config = Config(new() { ["Gemini:ApiKey"] = "cle-factice", ["Corrections:Samples"] = "1" });
        var ai = new GeminiCoachService(new HttpClient(handler) { BaseAddress = new Uri("https://gemini.invalid/") }, config,
            NullLogger<GeminiCoachService>.Instance);
        await run(ai);
        return handler.Bodies;
    }

    private static async Task<List<string>> CaptureClaude(Func<ClaudeCoachService, Task> run)
    {
        var handler = new CaptureHandler(_ => new JsonObject
        {
            ["id"] = "msg_test", ["type"] = "message", ["role"] = "assistant", ["model"] = "claude-opus-5-5",
            ["content"] = new JsonArray { new JsonObject { ["type"] = "text", ["text"] = AnyAnswer } },
            ["stop_reason"] = "end_turn", ["stop_sequence"] = null,
            ["usage"] = new JsonObject
            {
                ["input_tokens"] = 100, ["output_tokens"] = 10,
                ["cache_creation_input_tokens"] = 0, ["cache_read_input_tokens"] = 0,
            },
        }.ToJsonString());
        var client = new AnthropicClient
        {
            ApiKey = "cle-factice", BaseUrl = "https://claude.invalid", MaxRetries = 0,
            HttpClient = new HttpClient(handler),
        };
        var ai = new ClaudeCoachService(client, Config(new()), NullLogger<ClaudeCoachService>.Instance);
        await run(ai);
        return handler.Bodies;
    }

    private static IConfiguration Config(Dictionary<string, string?> values) =>
        new ConfigurationBuilder().AddInMemoryCollection(values).Build();

    private sealed class CaptureHandler(Func<string, string> respond) : HttpMessageHandler
    {
        public List<string> Bodies { get; } = [];

        protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken ct)
        {
            var body = request.Content is null ? "" : await request.Content.ReadAsStringAsync(ct);
            lock (Bodies) Bodies.Add(body);
            return new HttpResponseMessage(HttpStatusCode.OK)
            {
                Content = new StringContent(respond(body), Encoding.UTF8, "application/json"),
            };
        }
    }

    // ---------- Instantanés ----------

    private static void Compare(string provider, List<string> bodies, bool stripCacheControl, [CallerFilePath] string source = "")
    {
        var actual = new JsonArray(bodies.Select(b => Normalize(b, stripCacheControl)).ToArray());
        var file = Path.Combine(Path.GetDirectoryName(source)!, "Fixtures", $"ai-payloads-{provider}.json");
        var text = actual.ToJsonString(new System.Text.Json.JsonSerializerOptions { WriteIndented = true });
        if (Environment.GetEnvironmentVariable("UPDATE_AI_PAYLOADS") == "1")
        {
            Directory.CreateDirectory(Path.GetDirectoryName(file)!);
            File.WriteAllText(file, text);
            return;
        }
        Assert.True(File.Exists(file), $"Instantané manquant : {file}");
        Assert.Equal(File.ReadAllText(file).ReplaceLineEndings("\n"), text.ReplaceLineEndings("\n"));
    }

    private static JsonNode? Normalize(string body, bool stripCacheControl)
    {
        var node = JsonNode.Parse(body);
        if (stripCacheControl) Strip(node);
        return node;
    }

    /// <summary>Retire les marqueurs de cache, à tous les niveaux du corps.</summary>
    internal static void Strip(JsonNode? node)
    {
        switch (node)
        {
            case JsonObject o:
                o.Remove("cache_control");
                foreach (var (_, child) in o.ToList()) Strip(child);
                break;
            case JsonArray a:
                foreach (var child in a) Strip(child);
                break;
        }
    }
}
