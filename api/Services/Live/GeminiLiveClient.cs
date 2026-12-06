using System.Net.WebSockets;
using System.Runtime.CompilerServices;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;

namespace CoachLangues.Api.Services.Live;

/// <summary>
/// Client du Gemini Live API (WebSocket BidiGenerateContent) : audio en continu dans les deux sens,
/// transcription des deux voix, détection automatique de la fin de parole.
/// </summary>
public class GeminiLiveClient(IConfiguration config, ILogger<GeminiLiveClient> logger) : ILiveVoiceClient
{
    private const string Endpoint =
        "wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent";

    public async Task<ILiveVoiceSession> ConnectAsync(LiveSetup setup, CancellationToken ct)
    {
        var apiKey = config["Gemini:ApiKey"] ?? Environment.GetEnvironmentVariable("GEMINI_API_KEY");
        if (string.IsNullOrEmpty(apiKey))
        {
            logger.LogError("Clé Gemini:ApiKey manquante");
            throw new CoachAiException("Le service vocal est indisponible pour le moment.");
        }
        var model = config["Gemini:LiveModel"] ?? "gemini-3.8-live";

        var ws = new ClientWebSocket();
        ws.Options.KeepAliveInterval = TimeSpan.FromSeconds(20);
        try
        {
            await ws.ConnectAsync(new Uri($"{Endpoint}?key={Uri.EscapeDataString(apiKey)}"), ct);

            var setupMessage = new JsonObject
            {
                ["setup"] = new JsonObject
                {
                    ["model"] = $"models/{model}",
                    ["generationConfig"] = new JsonObject
                    {
                        ["responseModalities"] = new JsonArray("AUDIO"),
                        ["speechConfig"] = new JsonObject
                        {
                            ["voiceConfig"] = new JsonObject
                            {
                                ["prebuiltVoiceConfig"] = new JsonObject { ["voiceName"] = setup.Voice },
                            },
                        },
                    },
                    ["systemInstruction"] = new JsonObject
                    {
                        ["parts"] = new JsonArray(new JsonObject { ["text"] = setup.SystemInstruction }),
                    },
                    // Patience : on attend une vraie pause avant de considérer que l'apprenant a fini.
                    ["realtimeInputConfig"] = new JsonObject
                    {
                        ["automaticActivityDetection"] = new JsonObject
                        {
                            ["endOfSpeechSensitivity"] = "END_SENSITIVITY_LOW",
                            ["silenceDurationMs"] = setup.SilenceMs,
                        },
                    },
                    ["inputAudioTranscription"] = new JsonObject(),
                    ["outputAudioTranscription"] = new JsonObject(),
                    ["contextWindowCompression"] = new JsonObject { ["slidingWindow"] = new JsonObject() },
                },
            };
            await SendJsonAsync(ws, setupMessage, ct);

            // Le service répond « setupComplete » avant d'accepter de l'audio.
            var first = await ReceiveJsonAsync(ws, ct)
                ?? throw new CoachAiException("Le service vocal a fermé la connexion.");
            if (first["setupComplete"] is null)
            {
                logger.LogError("Réponse inattendue de Gemini Live : {Message}", CoachPrompt.ForLog(first.ToJsonString()));
                throw new CoachAiException("Le service vocal est indisponible pour le moment.");
            }
            return new Session(ws, logger);
        }
        catch (Exception ex) when (ex is WebSocketException or OperationCanceledException && !ct.IsCancellationRequested)
        {
            ws.Dispose();
            logger.LogError(ex, "Connexion à Gemini Live impossible");
            throw new CoachAiException("Le service vocal est indisponible pour le moment.", ex);
        }
        catch
        {
            ws.Dispose();
            throw;
        }
    }

    private static Task SendJsonAsync(ClientWebSocket ws, JsonNode message, CancellationToken ct) =>
        ws.SendAsync(Encoding.UTF8.GetBytes(message.ToJsonString()), WebSocketMessageType.Text, true, ct);

    /// <summary>Lit un message complet (texte ou binaire contenant du JSON) ; null si la connexion se ferme.</summary>
    private static async Task<JsonNode?> ReceiveJsonAsync(ClientWebSocket ws, CancellationToken ct)
    {
        var buffer = new byte[64 * 1024];
        using var message = new MemoryStream();
        while (true)
        {
            var result = await ws.ReceiveAsync(buffer, ct);
            if (result.MessageType == WebSocketMessageType.Close) return null;
            message.Write(buffer, 0, result.Count);
            if (result.EndOfMessage) break;
        }
        return JsonNode.Parse(message.ToArray());
    }

    private sealed class Session(ClientWebSocket ws, ILogger logger) : ILiveVoiceSession
    {
        private readonly SemaphoreSlim _sendLock = new(1, 1);

        public async Task SendAudioAsync(ReadOnlyMemory<byte> pcm16k, CancellationToken ct)
        {
            var message = new JsonObject
            {
                ["realtimeInput"] = new JsonObject
                {
                    ["audio"] = new JsonObject
                    {
                        ["data"] = Convert.ToBase64String(pcm16k.Span),
                        ["mimeType"] = "audio/pcm;rate=16000",
                    },
                },
            };
            await _sendLock.WaitAsync(ct);
            try { await SendJsonAsync(ws, message, ct); }
            finally { _sendLock.Release(); }
        }

        public async Task SendTextAsync(string text, CancellationToken ct)
        {
            var message = new JsonObject
            {
                ["clientContent"] = new JsonObject
                {
                    ["turns"] = new JsonArray(new JsonObject
                    {
                        ["role"] = "user",
                        ["parts"] = new JsonArray(new JsonObject { ["text"] = text }),
                    }),
                    ["turnComplete"] = true,
                },
            };
            await _sendLock.WaitAsync(ct);
            try { await SendJsonAsync(ws, message, ct); }
            finally { _sendLock.Release(); }
        }

        public async IAsyncEnumerable<LiveEvent> ReadEventsAsync([EnumeratorCancellation] CancellationToken ct)
        {
            while (ws.State == WebSocketState.Open && !ct.IsCancellationRequested)
            {
                JsonNode? msg;
                try { msg = await ReceiveJsonAsync(ws, ct); }
                catch (WebSocketException ex)
                {
                    logger.LogWarning(ex, "Connexion Gemini Live interrompue");
                    yield break;
                }
                if (msg is null) yield break;

                if (msg["serverContent"] is { } content)
                {
                    if (content["interrupted"]?.GetValue<bool>() == true) yield return new LiveInterrupted();
                    if (content["inputTranscription"]?["text"]?.GetValue<string>() is { Length: > 0 } heard)
                        yield return new LiveInputTranscript(heard);
                    if (content["outputTranscription"]?["text"]?.GetValue<string>() is { Length: > 0 } said)
                        yield return new LiveOutputTranscript(said);
                    if (content["modelTurn"]?["parts"] is JsonArray parts)
                        foreach (var part in parts)
                            if (part?["inlineData"]?["data"]?.GetValue<string>() is { Length: > 0 } data)
                                yield return new LiveAudio(Convert.FromBase64String(data));
                    if (content["turnComplete"]?.GetValue<bool>() == true)
                    {
                        yield return new LiveTurnComplete();
                        yield return new LiveListening();
                    }
                }
                if (msg["usageMetadata"] is { } usage)
                    yield return new LiveUsage(
                        Int(usage["promptTokenCount"]), Int(usage["responseTokenCount"]),
                        Modality(usage["promptTokensDetails"], "AUDIO"), Modality(usage["responseTokensDetails"], "AUDIO"));
                if (msg["goAway"] is not null) yield return new LiveGoAway();
            }
        }

        public async ValueTask DisposeAsync()
        {
            try
            {
                if (ws.State == WebSocketState.Open)
                    await ws.CloseAsync(WebSocketCloseStatus.NormalClosure, "fin de l'appel", CancellationToken.None);
            }
            catch (WebSocketException) { /* déjà fermée */ }
            ws.Dispose();
            _sendLock.Dispose();
        }

        private static int Int(JsonNode? n) => n is null ? 0 : n.GetValue<int>();

        private static int Modality(JsonNode? details, string modality) =>
            details is JsonArray arr
                ? arr.Where(d => d?["modality"]?.GetValue<string>() == modality)
                     .Sum(d => Int(d?["tokenCount"] ?? d?["token_count"]))
                : 0;
    }
}
