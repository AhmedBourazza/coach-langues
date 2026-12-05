using System.Diagnostics;
using System.Net.WebSockets;
using System.Text;
using System.Text.Json;
using CoachLangues.Api.Data;
using Microsoft.EntityFrameworkCore;

namespace CoachLangues.Api.Services.Live;

/// <summary>
/// Relais d'un appel vocal : navigateur ⇄ API ⇄ modèle vocal.
/// - le micro du navigateur (PCM 16 kHz, trames binaires) est transmis au modèle ;
/// - la voix du partenaire (PCM 24 kHz) est renvoyée au navigateur en trames binaires ;
/// - les transcriptions arrivent en messages JSON (sous-titres) et chaque échange est enregistré dans le script ;
/// - chaque phrase de l'apprenant est corrigée en arrière-plan (stylo rouge) ;
/// - l'appel est coupé à la durée maximale ; sa durée est décomptée des crédits du jour.
/// </summary>
public class CallRelay(
    AppDbContext db, ILiveVoiceClient live, CreditService credits, IServiceScopeFactory scopes, IConfiguration config, ILogger<CallRelay> logger,
    AiUsageLog usageLog)
{
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);

    /// <summary>Langue du site, pour les messages d'erreur envoyés pendant l'appel.</summary>
    public string Language { get; set; } = "en";

    public async Task RunAsync(WebSocket browser, Guid userId, Guid sessionId, int maxSeconds, CancellationToken requestAborted)
    {
        var session = await db.Sessions
            .Include(s => s.Scenario).Include(s => s.User).Include(s => s.Messages)
            .SingleOrDefaultAsync(s => s.Id == sessionId && s.UserId == userId, requestAborted);
        var sender = new BrowserSender(browser);
        if (session is null || session.EndedAt is not null)
        {
            await sender.JsonAsync(new { type = "error", message = ApiText.Translate("Scène introuvable ou terminée.", Language) });
            await CloseAsync(browser);
            return;
        }

        var setup = new LiveSetup(BuildInstruction(session), config["Gemini:LiveVoice"] ?? "Kore", LiveSetup.SilenceFor(session.User.Level));
        ILiveVoiceSession call;
        try
        {
            call = await live.ConnectAsync(setup, requestAborted);
        }
        catch (CoachAiException ex)
        {
            await sender.JsonAsync(new { type = "error", message = ApiText.Translate(ex.Message, Language) });
            await CloseAsync(browser);
            return;
        }

        using var cts = CancellationTokenSource.CreateLinkedTokenSource(requestAborted);
        var clock = Stopwatch.StartNew();
        var usage = new UsageTotals();
        var learner = new StringBuilder();
        var partner = new StringBuilder();
        var endReason = "hangup";

        await sender.JsonAsync(new { type = "ready", maxSeconds, role = session.Scenario.Title });

        await using (call)
        {
            var upstream = PumpMicrophoneAsync(browser, call, cts.Token);
            var timer = Task.Delay(TimeSpan.FromSeconds(maxSeconds), cts.Token)
                .ContinueWith(t => { if (!t.IsCanceled) endReason = "time"; }, TaskScheduler.Default);
            var downstream = Task.Run(async () =>
            {
                await foreach (var ev in call.ReadEventsAsync(cts.Token))
                {
                    switch (ev)
                    {
                        case LiveAudio audio:
                            await sender.BinaryAsync(audio.Pcm24k);
                            break;
                        case LiveInputTranscript heard:
                            learner.Append(heard.Text);
                            await sender.JsonAsync(new { type = "caption", who = "learner", text = learner.ToString().Trim() });
                            break;
                        case LiveOutputTranscript said:
                            partner.Append(said.Text);
                            await sender.JsonAsync(new { type = "caption", who = "partner", text = partner.ToString().Trim() });
                            break;
                        case LiveInterrupted:
                            await sender.JsonAsync(new { type = "interrupted" });
                            break;
                        case LiveTurnComplete:
                            await SaveTurnAsync(session, learner, partner, sender);
                            break;
                        case LiveUsage u:
                            usage.Add(u);
                            break;
                        case LiveGoAway:
                            endReason = "service";
                            return;
                    }
                }
                if (endReason == "hangup" && !cts.IsCancellationRequested) endReason = "service";
            }, cts.Token);

            // Le partenaire parle en premier : il relance la conversation dès que l'appel commence.
            try { await call.SendTextAsync(KickOff(session), cts.Token); }
            catch (Exception ex) when (ex is OperationCanceledException or WebSocketException) { }

            await Task.WhenAny(upstream, downstream, timer);
            await cts.CancelAsync();
            try { await Task.WhenAll(upstream, downstream); } catch { /* arrêt de l'appel */ }
        }

        // Ce qui a été dit avant la coupure est conservé.
        await SaveTurnAsync(session, learner, partner, sender);

        var seconds = (int)Math.Ceiling(clock.Elapsed.TotalSeconds);
        session.CallSeconds += seconds;
        await db.SaveChangesAsync(CancellationToken.None);
        // Durée de l'appel décomptée des crédits du jour (par tranches de 10 s entamées).
        if (seconds > 0)
            await credits.ChargeAsync(userId, CreditActions.Call10s, (seconds + 9) / 10, CancellationToken.None);

        var cost = usageLog.LiveCost(usage.Prompt, usage.AudioPrompt, usage.Response, usage.AudioResponse);
        logger.LogInformation(
            "Appel terminé ({Reason}) : {Seconds} s, tokens entrée {In} (audio {AudioIn}), sortie {Out} (audio {AudioOut}), coût estimé {Cost:F4} $ (soit {PerMinute:F4} $/min)",
            endReason, seconds, usage.Prompt, usage.AudioPrompt, usage.Response, usage.AudioResponse,
            cost, seconds > 0 ? cost / seconds * 60 : 0);
        if (usage.Prompt + usage.Response > 0)
            usageLog.Record(new AiUsage
            {
                Action = "call", Model = config["Gemini:LiveModel"] ?? "gemini-3.8-live",
                InputTokens = (int)Math.Min(int.MaxValue, usage.Prompt), OutputTokens = (int)Math.Min(int.MaxValue, usage.Response),
                AudioInputTokens = (int)Math.Min(int.MaxValue, usage.AudioPrompt), AudioOutputTokens = (int)Math.Min(int.MaxValue, usage.AudioResponse),
                CostUsd = cost,
            });

        await sender.JsonAsync(new { type = "ended", reason = endReason, seconds });
        await CloseAsync(browser);
    }

    /// <summary>Micro du navigateur → modèle. S'arrête quand le navigateur raccroche ou ferme la connexion.</summary>
    private static async Task PumpMicrophoneAsync(WebSocket browser, ILiveVoiceSession call, CancellationToken ct)
    {
        var buffer = new byte[64 * 1024];
        var lastRequest = DateTime.MinValue;
        try
        {
            while (browser.State == WebSocketState.Open && !ct.IsCancellationRequested)
            {
                using var frame = new MemoryStream();
                WebSocketReceiveResult result;
                do
                {
                    result = await browser.ReceiveAsync(buffer, ct);
                    if (result.MessageType == WebSocketMessageType.Close) return;
                    frame.Write(buffer, 0, result.Count);
                    if (frame.Length > 256 * 1024) return; // trame anormale : on coupe
                } while (!result.EndOfMessage);

                if (result.MessageType == WebSocketMessageType.Binary)
                    await call.SendAudioAsync(frame.ToArray(), ct);
                else
                {
                    var text = Encoding.UTF8.GetString(frame.ToArray());
                    if (text.Contains("\"hangup\"")) return;
                    // « Répète » / « Plus lentement » : une consigne discrète au partenaire (au plus une toutes les 2 s).
                    if (LearnerRequest(text) is { } note && DateTime.UtcNow - lastRequest > TimeSpan.FromSeconds(2))
                    {
                        lastRequest = DateTime.UtcNow;
                        await call.SendTextAsync(note, ct);
                    }
                }
            }
        }
        catch (Exception ex) when (ex is OperationCanceledException or WebSocketException) { }
    }

    /// <summary>Enregistre l'échange qui vient de se terminer et lance la correction de la phrase de l'apprenant.</summary>
    private async Task SaveTurnAsync(ConversationSession session, StringBuilder learner, StringBuilder partner, BrowserSender sender)
    {
        var learnerText = learner.ToString().Trim();
        var partnerText = partner.ToString().Trim();
        learner.Clear();
        partner.Clear();
        if (learnerText.Length == 0 && partnerText.Length == 0) return;

        // Ce à quoi l'apprenant répond : la dernière réplique du partenaire enregistrée avant ce tour.
        var previousPartnerLine = await db.Messages.Where(m => m.SessionId == session.Id && m.Role == ChatRole.Assistant)
            .OrderByDescending(m => m.CreatedAt).Select(m => m.Content).FirstOrDefaultAsync(CancellationToken.None);

        var now = DateTime.UtcNow;
        ChatMessage? learnerMessage = null;
        if (learnerText.Length > 0)
        {
            learnerMessage = new ChatMessage { SessionId = session.Id, Role = ChatRole.User, Content = Clip(learnerText), CorrectionsJson = null, CreatedAt = now };
            db.Messages.Add(learnerMessage);
        }
        if (partnerText.Length > 0)
            db.Messages.Add(new ChatMessage { SessionId = session.Id, Role = ChatRole.Assistant, Content = Clip(partnerText), CreatedAt = now.AddMilliseconds(1) });
        await db.SaveChangesAsync(CancellationToken.None);

        await sender.JsonAsync(new { type = "turn", learner = learnerText, partner = partnerText, learnerMessageId = learnerMessage?.Id });
        // Les répliques très courtes (« Oui », « Merci ») ne valent pas un appel au correcteur.
        if (learnerMessage is not null && CountWords(learnerText) >= config.GetValue("Calls:MinWordsToCorrect", 3))
            _ = CorrectInBackgroundAsync(session.Id, session.UserId, learnerMessage.Id, learnerText, previousPartnerLine, sender);
    }

    public static int CountWords(string text) => text.Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries).Length;

    /// <summary>Correction au stylo rouge, sans ralentir l'appel (contexte de base séparé).</summary>
    private async Task CorrectInBackgroundAsync(Guid sessionId, Guid userId, Guid messageId, string line, string? partnerLine, BrowserSender sender)
    {
        try
        {
            using var scope = scopes.CreateScope();
            var scopedDb = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var ai = scope.ServiceProvider.GetRequiredService<ICoachAiService>();
            var session = await scopedDb.Sessions.Include(s => s.Scenario).Include(s => s.User)
                .SingleAsync(s => s.Id == sessionId && s.UserId == userId);

            var check = await ai.CheckLineAsync(session, session.User, partnerLine, line, spoken: true);
            var correctionsJson = JsonSerializer.Serialize(check.Corrections);
            await scopedDb.Messages.Where(m => m.Id == messageId)
                .ExecuteUpdateAsync(u => u.SetProperty(m => m.CorrectionsJson, correctionsJson).SetProperty(m => m.NaturalText, check.Natural));
            await sender.JsonAsync(new { type = "correction", messageId, corrections = check.Corrections, natural = check.Natural });
        }
        catch (Exception ex)
        {
            logger.LogWarning(ex, "Correction d'une phrase d'appel impossible");
        }
    }

    /// <summary>Consignes d'appel + contexte de la scène + fin de la conversation déjà écrite.</summary>
    private string BuildInstruction(ConversationSession session)
    {
        // Les derniers échanges suffisent à reprendre le fil ; la consigne est refacturée à chaque tour de parole.
        var history = session.Messages.OrderBy(m => m.CreatedAt).TakeLast(Math.Clamp(config.GetValue("Calls:HistoryMessages", 8), 0, 40))
            .Select(m => $"{(m.Role == ChatRole.User ? "LEARNER" : "YOU")}: {m.Content}");
        var transcript = string.Join("\n", history);
        return $"""
            {CoachPrompt.CallSystem}

            {CoachPrompt.Context(session, session.User)}

            CONVERSATION SO FAR (continue it naturally; if empty, greet the learner in character):
            {(transcript.Length > 0 ? transcript : "(nothing yet)")}
            """;
    }

    /// <summary>Consigne de démarrage (jamais affichée) : reprendre la dernière question, ou accueillir l'apprenant.</summary>
    internal static string KickOff(ConversationSession session) =>
        session.Messages.Any(m => m.Role == ChatRole.Assistant)
            ? "[The learner has just picked up the phone. Speak first, in character and in the target language: " +
              "briefly repeat or rephrase your last question so the conversation continues. Never mention this note.]"
            : "[The learner has just picked up the phone. Speak first, in character and in the target language: " +
              "greet them and open the scene with one short question. Never mention this note.]";

    /// <summary>Consigne envoyée quand l'apprenant appuie sur « Répète » ou « Plus lentement ».</summary>
    public static string? LearnerRequest(string frame) =>
        frame.Contains("\"repeat\"")
            ? "[The learner did not catch that. Repeat your last sentence, a little more slowly and clearly, then wait. Never mention this note.]"
            : frame.Contains("\"slower\"")
                ? "[The learner asks you to speak more slowly. From now on use slower speech, short sentences and simple words. " +
                  "Say your last sentence again that way. Never mention this note.]"
                : null;

    private static string Clip(string text) => text.Length > 2000 ? text[..2000] : text;

    private static async Task CloseAsync(WebSocket ws)
    {
        try
        {
            if (ws.State is WebSocketState.Open or WebSocketState.CloseReceived)
                await ws.CloseAsync(WebSocketCloseStatus.NormalClosure, "fin", CancellationToken.None);
        }
        catch (WebSocketException) { }
    }

    /// <summary>Envois vers le navigateur, un à la fois (un WebSocket n'accepte pas d'envois simultanés).</summary>
    private sealed class BrowserSender(WebSocket ws)
    {
        private readonly SemaphoreSlim _lock = new(1, 1);

        public Task JsonAsync(object payload) =>
            SendAsync(JsonSerializer.SerializeToUtf8Bytes(payload, Json), WebSocketMessageType.Text);

        public Task BinaryAsync(byte[] data) => SendAsync(data, WebSocketMessageType.Binary);

        private async Task SendAsync(byte[] data, WebSocketMessageType type)
        {
            await _lock.WaitAsync();
            try
            {
                if (ws.State == WebSocketState.Open)
                    await ws.SendAsync(data, type, true, CancellationToken.None);
            }
            catch (WebSocketException) { /* navigateur parti */ }
            catch (ObjectDisposedException) { }
            finally { _lock.Release(); }
        }
    }

    /// <summary>Totaux de tokens de l'appel (le coût est calculé par <see cref="AiUsageLog"/>).</summary>
    private sealed class UsageTotals
    {
        public long Prompt, Response, AudioPrompt, AudioResponse;

        public void Add(LiveUsage u)
        {
            Prompt += u.PromptTokens;
            Response += u.ResponseTokens;
            AudioPrompt += u.AudioPromptTokens;
            AudioResponse += u.AudioResponseTokens;
        }
    }
}
