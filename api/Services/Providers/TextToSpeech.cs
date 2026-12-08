using System.Buffers.Binary;
using System.Text.Json;
using System.Text.Json.Nodes;
using CoachLangues.Api.Data;

namespace CoachLangues.Api.Services.Providers;

/// <summary>
/// Un moteur de voix naturelle. Le métier passe par <see cref="SpeechSynthesizer"/>, qui garde chaque phrase générée
/// (mémoire et base) et ne la génère qu'une fois.
/// </summary>
public interface ITextToSpeech
{
    /// <summary>Nom utilisé dans la configuration (« gemini-tts »).</summary>
    string Name { get; }

    /// <summary>Le moteur est configuré (clé présente).</summary>
    bool IsConfigured { get; }

    /// <summary>
    /// Identifie la voix produite pour cette langue (modèle, voix) : une même phrase avec la même étiquette donne le
    /// même audio, qui peut donc être réutilisé. Fait partie de la clé des phrases gardées en base.
    /// </summary>
    string CacheTag(string language);

    /// <summary>Audio WAV de la phrase, ou null si le service est indisponible (le navigateur lit alors avec sa voix).</summary>
    Task<byte[]?> SynthesizeAsync(string text, string language, CancellationToken ct);
}

/// <summary>Moteur de voix capable d'envoyer l'audio par morceaux pendant qu'il le génère (répliques d'appel).</summary>
public interface IStreamingTextToSpeech : ITextToSpeech
{
    /// <summary>La voix de cette langue peut être lue en flux.</summary>
    bool CanStream(string language);

    /// <summary>
    /// PCM 16 bits mono à 24 kHz, par morceaux dès qu'ils sont prêts. Aucun morceau si le service est indisponible :
    /// l'appelant essaie alors la génération en une fois, puis le moteur suivant. Ne lève pas d'erreur du service.
    /// </summary>
    IAsyncEnumerable<byte[]> StreamAsync(string text, string language, CancellationToken ct);
}

/// <summary>Voix Gemini (modèle TTS de l'API Gemini).</summary>
/// <remarks>Un refus « trop de requêtes » met ce moteur en pause une minute (pas le compte Gemini : la conversation a
/// ses propres limites).</remarks>
public class GeminiTextToSpeech(IHttpClientFactory http, AiUsageLog usageLog, IConfiguration config, ILogger<GeminiTextToSpeech> logger, QuotaGuard? quotas = null) : ITextToSpeech
{
    public const string HttpClientName = "tts";
    private const int SampleRate = 24000; // PCM 16 bits mono renvoyé par le modèle

    public string Name => "gemini-tts";

    private string? ApiKey => config["Gemini:ApiKey"] ?? Environment.GetEnvironmentVariable("GEMINI_API_KEY");
    private string Model => config["Gemini:TtsModel"] ?? "gemini-3.1-flash-tts-preview";
    private string Voice => config["Gemini:TtsVoice"] ?? config["Gemini:LiveVoice"] ?? "Kore";

    public bool IsConfigured => !string.IsNullOrEmpty(ApiKey);

    public string CacheTag(string language) => $"{Model}|{Voice}";

    /// <summary>Un mot ou une expression courte : sans contexte, le modèle peut le prononcer dans une autre langue
    /// (« retard » lu en anglais pour un apprenant de français). On précise alors la langue en toutes lettres.</summary>
    internal static bool IsShort(string text) => text.Split(' ', StringSplitOptions.RemoveEmptyEntries).Length <= 3;

    internal static string Prompt(string text, string language) =>
        IsShort(text) ? $"Say in {CoachPrompt.LanguageName(language)}, with a native accent: {text}" : text;

    private static readonly Dictionary<string, string> Locales = new()
        { ["en"] = "en-US", ["fr"] = "fr-FR", ["es"] = "es-ES", ["de"] = "de-DE", ["ar"] = "ar-EG", ["it"] = "it-IT", ["pt"] = "pt-BR" };

    /// <summary>Passe à false si le modèle refuse le champ languageCode : on n'envoie plus que la consigne écrite.</summary>
    private static volatile bool _languageCodeAccepted = true;

    public Task<byte[]?> SynthesizeAsync(string text, string language, CancellationToken ct) =>
        SynthesizeWithAsync(Prompt(text, language), Voice, Locales.GetValueOrDefault(language), text.Length, ct);

    /// <summary>
    /// Voix choisie (nom d'une voix Gemini) et consigne de lecture (accent) : répliques des questions d'examen.
    /// <paramref name="locale"/> : variante de la langue (en-GB, en-AU…).
    /// </summary>
    public Task<byte[]?> SynthesizeVoiceAsync(string text, string voice, string locale, string? instruction, CancellationToken ct) =>
        SynthesizeWithAsync(instruction is null ? text : $"{instruction}: {text}", voice, locale, text.Length, ct);

    private async Task<byte[]?> SynthesizeWithAsync(string prompt, string voice, string? languageCode, int characters, CancellationToken ct)
    {
        if (!IsConfigured) return null;
        try
        {
            JsonObject Body(bool withLanguageCode)
            {
                var speech = new JsonObject
                {
                    ["voiceConfig"] = new JsonObject { ["prebuiltVoiceConfig"] = new JsonObject { ["voiceName"] = voice } },
                };
                if (withLanguageCode && languageCode is not null) speech["languageCode"] = languageCode;
                return new JsonObject
                {
                    ["contents"] = new JsonArray { new JsonObject { ["parts"] = new JsonArray { new JsonObject { ["text"] = prompt } } } },
                    ["generationConfig"] = new JsonObject { ["responseModalities"] = new JsonArray { "AUDIO" }, ["speechConfig"] = speech },
                };
            }
            async Task<HttpResponseMessage> Send(bool withLanguageCode)
            {
                using var req = new HttpRequestMessage(HttpMethod.Post, $"v1beta/models/{Model}:generateContent") { Content = JsonContent.Create(Body(withLanguageCode)) };
                req.Headers.Add("x-goog-api-key", ApiKey);
                return await http.CreateClient(HttpClientName).SendAsync(req, ct);
            }

            var withCode = _languageCodeAccepted;
            var res = await Send(withCode);
            if (withCode && res.StatusCode == System.Net.HttpStatusCode.BadRequest)
            {
                logger.LogWarning("Le modèle de voix refuse languageCode : seule la consigne écrite précise la langue.");
                _languageCodeAccepted = false;
                res.Dispose();
                res = await Send(false);
            }
            using var _ = res;
            if (!res.IsSuccessStatusCode)
            {
                logger.LogWarning("Synthèse vocale indisponible (statut {Status})", (int)res.StatusCode);
                if (res.StatusCode == System.Net.HttpStatusCode.TooManyRequests) quotas?.MarkRateLimited(Name);
                return null;
            }
            using var doc = await JsonDocument.ParseAsync(await res.Content.ReadAsStreamAsync(ct), cancellationToken: ct);
            var data = FindAudio(doc.RootElement);
            if (data is null) return null;

            var wav = Wav(Convert.FromBase64String(data));
            RecordUsage(doc.RootElement, characters);
            return wav;
        }
        catch (Exception ex) when (ex is HttpRequestException or TaskCanceledException or JsonException or FormatException && !ct.IsCancellationRequested)
        {
            logger.LogWarning("Synthèse vocale indisponible ({Error})", ex.Message);
            return null;
        }
    }

    private void RecordUsage(JsonElement root, int characters)
    {
        if (!root.TryGetProperty("usageMetadata", out var u)) return;
        int Count(string name) => u.TryGetProperty(name, out var v) && v.TryGetInt32(out var n) ? n : 0;
        int input = Count("promptTokenCount"), output = Count("candidatesTokenCount");
        usageLog.Record(new AiUsage
        {
            Action = "tts", Model = Model, Provider = ProviderSettings.GeminiAccount, Characters = characters,
            InputTokens = input, OutputTokens = output, AudioOutputTokens = output,
            CostUsd = usageLog.TtsCost(input, output),
        });
    }

    private static string? FindAudio(JsonElement root)
    {
        if (!root.TryGetProperty("candidates", out var cands) || cands.GetArrayLength() == 0) return null;
        if (!cands[0].TryGetProperty("content", out var content) || !content.TryGetProperty("parts", out var parts)) return null;
        foreach (var p in parts.EnumerateArray())
            if (p.TryGetProperty("inlineData", out var inline) && inline.TryGetProperty("data", out var d)) return d.GetString();
        return null;
    }

    /// <summary>Ajoute l'en-tête WAV au PCM brut, pour que le navigateur le lise directement.</summary>
    internal static byte[] Wav(byte[] pcm)
    {
        var wav = new byte[44 + pcm.Length];
        var s = wav.AsSpan();
        "RIFF"u8.CopyTo(s); BinaryPrimitives.WriteInt32LittleEndian(s[4..], 36 + pcm.Length);
        "WAVE"u8.CopyTo(s[8..]); "fmt "u8.CopyTo(s[12..]);
        BinaryPrimitives.WriteInt32LittleEndian(s[16..], 16);
        BinaryPrimitives.WriteInt16LittleEndian(s[20..], 1);           // PCM
        BinaryPrimitives.WriteInt16LittleEndian(s[22..], 1);           // mono
        BinaryPrimitives.WriteInt32LittleEndian(s[24..], SampleRate);
        BinaryPrimitives.WriteInt32LittleEndian(s[28..], SampleRate * 2);
        BinaryPrimitives.WriteInt16LittleEndian(s[32..], 2);
        BinaryPrimitives.WriteInt16LittleEndian(s[34..], 16);
        "data"u8.CopyTo(s[36..]); BinaryPrimitives.WriteInt32LittleEndian(s[40..], pcm.Length);
        pcm.CopyTo(s[44..]);
        return wav;
    }
}

/// <summary>
/// Voix Google Cloud Text-to-Speech (WaveNet par défaut) : palier gratuit permanent chaque mois (4 M de caractères
/// WaveNet ou Standard, 1 M Neural2 ou Chirp 3 HD), puis facturation au caractère. Voix par langue dans
/// « GoogleTts:Voices:{langue} » (nom complet, ex. « fr-FR-Wavenet-F » ou « fr-FR-Chirp3-HD-Kore »).
/// </summary>
public class GoogleCloudTextToSpeech(IHttpClientFactory http, AiUsageLog usageLog, IConfiguration config, ILogger<GoogleCloudTextToSpeech> logger, QuotaGuard? quotas = null) : IStreamingTextToSpeech
{
    public const string HttpClientName = "google-tts";
    private const int SampleRate = 24000;

    public string Name => "google-tts";

    private string? ApiKey => string.IsNullOrWhiteSpace(config["GoogleTts:ApiKey"]) ? null : config["GoogleTts:ApiKey"]!.Trim();

    public bool IsConfigured => ApiKey is not null;

    /// <summary>Voix féminines WaveNet par défaut (à confirmer au test d'écoute ; remplaçables par configuration).</summary>
    private static readonly Dictionary<string, string> DefaultVoices = new()
    {
        ["en"] = "en-US-Wavenet-F", ["fr"] = "fr-FR-Wavenet-F", ["es"] = "es-ES-Wavenet-F",
        ["de"] = "de-DE-Wavenet-G", ["ar"] = "ar-XA-Wavenet-A",
    };

    private static readonly Dictionary<string, string> Locales = new()
        { ["en"] = "en-US", ["fr"] = "fr-FR", ["es"] = "es-ES", ["de"] = "de-DE", ["ar"] = "ar-XA", ["it"] = "it-IT", ["pt"] = "pt-BR" };

    /// <summary>Nom de la voix pour cette langue, ou null : le service choisit alors sa voix par défaut.</summary>
    internal string? VoiceFor(string language) =>
        config[$"GoogleTts:Voices:{language}"] is { Length: > 0 } configured ? configured : DefaultVoices.GetValueOrDefault(language);

    public string CacheTag(string language) => $"google-tts|{VoiceFor(language) ?? Locales.GetValueOrDefault(language, language)}";

    /// <summary>Tarif payant au million de caractères selon le type de voix (tarifs officiels du 6 décembre 2026).</summary>
    public double PricePerMillion(string? voice) => voice switch
    {
        null => config.GetValue("Pricing:GoogleTts:Standard", 4.0),
        _ when voice.Contains("Chirp3-HD") || voice.Contains("Chirp-HD") => config.GetValue("Pricing:GoogleTts:Chirp3HD", 30.0),
        _ when voice.Contains("Studio") => config.GetValue("Pricing:GoogleTts:Studio", 160.0),
        _ when voice.Contains("Neural2") || voice.Contains("Polyglot") => config.GetValue("Pricing:GoogleTts:Neural2", 16.0),
        _ => config.GetValue("Pricing:GoogleTts:Wavenet", 4.0), // WaveNet et Standard
    };

    /// <summary>La langue de la voix choisie (ex. « fr-FR » pour « fr-FR-Wavenet-F »), sinon celle de l'apprenant.</summary>
    private static string LocaleOf(string? voice, string language) =>
        voice is not null && voice.Split('-') is { Length: >= 3 } parts ? $"{parts[0]}-{parts[1]}" : Locales.GetValueOrDefault(language, language);

    // ---------- Lecture en flux (gRPC StreamingSynthesize, voix Chirp 3 HD seulement) ----------

    /// <summary>Un client gRPC par clé, partagé : la connexion reste ouverte d'une phrase à l'autre.</summary>
    private static readonly System.Collections.Concurrent.ConcurrentDictionary<string, Google.Cloud.TextToSpeech.V1.TextToSpeechClient> StreamClients = new();

    /// <summary>Passe à true si le service refuse la lecture en flux pour de bon (clé, droits) : génération en une fois.</summary>
    private static volatile bool _streamingRefused;

    private TimeSpan FirstChunkTimeout => TimeSpan.FromMilliseconds(config.GetValue("GoogleTts:StreamFirstChunkTimeoutMs", 2500));

    public bool CanStream(string language) =>
        IsConfigured && !_streamingRefused && config.GetValue("GoogleTts:Streaming", true)
        && VoiceFor(language) is { } voice && voice.Contains("Chirp3-HD");

    public async IAsyncEnumerable<byte[]> StreamAsync(string text, string language,
        [System.Runtime.CompilerServices.EnumeratorCancellation] CancellationToken ct)
    {
        if (!CanStream(language)) yield break;
        var voice = VoiceFor(language)!;
        using var guard = CancellationTokenSource.CreateLinkedTokenSource(ct);
        guard.CancelAfter(FirstChunkTimeout);
        var call = await OpenStreamAsync(voice, LocaleOf(voice, language), text, guard.Token, ct);
        if (call is null) yield break;
        try
        {
            var responses = call.GetResponseStream().GetAsyncEnumerator(guard.Token);
            byte[] odd = [];
            var first = true;
            while (await NextAsync(responses, voice, ct) is { } audio)
            {
                if (first)
                {
                    first = false;
                    guard.CancelAfter(Timeout.Infinite); // le son arrive : plus de délai
                    usageLog.Record(new AiUsage
                    {
                        Action = "tts", Model = voice, Provider = ProviderSettings.GoogleTtsAccount,
                        Characters = text.Length, CostUsd = usageLog.CharacterCost(text.Length, PricePerMillion(voice)),
                    });
                }
                // Échantillons de 16 bits : un octet isolé attend le morceau suivant.
                var pcm = odd.Length == 0 ? audio : [.. odd, .. audio];
                odd = pcm.Length % 2 == 0 ? [] : pcm[^1..];
                if (pcm.Length - odd.Length > 0) yield return pcm[..^odd.Length];
            }
        }
        finally
        {
            call.GrpcCall.Dispose();
        }
    }

    /// <summary>
    /// Ouvre le flux et envoie la configuration et le texte ; null si le service refuse ou tarde (<paramref name="callToken"/>
    /// expire). Seule l'annulation de <paramref name="ct"/> (réplique interrompue) remonte.
    /// </summary>
    private async Task<Google.Cloud.TextToSpeech.V1.TextToSpeechClient.StreamingSynthesizeStream?> OpenStreamAsync(
        string voice, string locale, string text, CancellationToken callToken, CancellationToken ct)
    {
        Google.Cloud.TextToSpeech.V1.TextToSpeechClient.StreamingSynthesizeStream? call = null;
        try
        {
            var client = StreamClients.GetOrAdd(ApiKey!, key => new Google.Cloud.TextToSpeech.V1.TextToSpeechClientBuilder { ApiKey = key }.Build());
            call = client.StreamingSynthesize(Google.Api.Gax.Grpc.CallSettings.FromCancellationToken(callToken));
            await call.WriteAsync(new Google.Cloud.TextToSpeech.V1.StreamingSynthesizeRequest
            {
                StreamingConfig = new Google.Cloud.TextToSpeech.V1.StreamingSynthesizeConfig
                {
                    Voice = new Google.Cloud.TextToSpeech.V1.VoiceSelectionParams { Name = voice, LanguageCode = locale },
                    StreamingAudioConfig = new Google.Cloud.TextToSpeech.V1.StreamingAudioConfig
                    {
                        AudioEncoding = Google.Cloud.TextToSpeech.V1.AudioEncoding.Pcm, SampleRateHertz = SampleRate,
                    },
                },
            });
            await call.WriteAsync(new Google.Cloud.TextToSpeech.V1.StreamingSynthesizeRequest
            {
                Input = new Google.Cloud.TextToSpeech.V1.StreamingSynthesisInput { Text = text },
            });
            await call.WriteCompleteAsync();
            return call;
        }
        catch (Exception ex)
        {
            call?.GrpcCall.Dispose();
            ct.ThrowIfCancellationRequested();
            Refused(ex, voice);
            return null;
        }
    }

    /// <summary>
    /// Morceau suivant ; null à la fin du flux, ou si le service échoue ou tarde (l'erreur est journalisée). Seule
    /// l'annulation de <paramref name="ct"/> (réplique interrompue) remonte.
    /// </summary>
    private async Task<byte[]?> NextAsync(IAsyncEnumerator<Google.Cloud.TextToSpeech.V1.StreamingSynthesizeResponse> responses, string voice, CancellationToken ct)
    {
        try
        {
            while (await responses.MoveNextAsync())
                if (responses.Current.AudioContent.Length > 0) return responses.Current.AudioContent.ToByteArray();
            return null;
        }
        catch (Exception ex)
        {
            ct.ThrowIfCancellationRequested();
            Refused(ex, voice);
            return null;
        }
    }

    private void Refused(Exception ex, string voice)
    {
        var status = (ex as Grpc.Core.RpcException)?.StatusCode;
        switch (status)
        {
            case Grpc.Core.StatusCode.ResourceExhausted:
                quotas?.MarkRateLimited(Name);
                break;
            case Grpc.Core.StatusCode.Unauthenticated or Grpc.Core.StatusCode.PermissionDenied or Grpc.Core.StatusCode.Unimplemented:
                _streamingRefused = true;
                logger.LogWarning("Lecture en flux refusée par Google Cloud ({Status}) : voix générée en une fois désormais", status);
                return;
        }
        var reason = status is Grpc.Core.StatusCode.Cancelled || ex is OperationCanceledException ? "trop lente" : status?.ToString() ?? ex.Message;
        logger.LogWarning("Voix Google Cloud en flux indisponible ({Error}, voix {Voice}) : génération en une fois", reason, voice);
    }

    public Task<byte[]?> SynthesizeAsync(string text, string language, CancellationToken ct)
    {
        var voice = VoiceFor(language);
        return SynthesizeWithAsync(text, voice, LocaleOf(voice, language), "LINEAR16", ct);
    }

    /// <summary>Voix nommée (ex. « en-GB-Chirp3-HD-Leda ») en MP3 : répliques des questions d'examen, gardées en base.</summary>
    public Task<byte[]?> SynthesizeMp3Async(string text, string voice, CancellationToken ct) =>
        SynthesizeWithAsync(text, voice, LocaleOf(voice, "en"), "MP3", ct);

    private async Task<byte[]?> SynthesizeWithAsync(string text, string? voice, string locale, string encoding, CancellationToken ct)
    {
        if (!IsConfigured) return null;
        var voiceNode = new JsonObject { ["languageCode"] = locale };
        if (voice is not null) voiceNode["name"] = voice;
        var audioConfig = new JsonObject { ["audioEncoding"] = encoding };
        if (encoding == "LINEAR16") audioConfig["sampleRateHertz"] = SampleRate;
        var body = new JsonObject
        {
            ["input"] = new JsonObject { ["text"] = text },
            ["voice"] = voiceNode,
            ["audioConfig"] = audioConfig,
        };
        try
        {
            using var req = new HttpRequestMessage(HttpMethod.Post, "v1/text:synthesize") { Content = JsonContent.Create(body) };
            req.Headers.Add("x-goog-api-key", ApiKey);
            using var res = await http.CreateClient(HttpClientName).SendAsync(req, ct);
            if (!res.IsSuccessStatusCode)
            {
                logger.LogWarning("Voix Google Cloud indisponible (statut {Status}, voix {Voice})", (int)res.StatusCode, voice ?? locale);
                if (res.StatusCode == System.Net.HttpStatusCode.TooManyRequests) quotas?.MarkRateLimited(Name);
                return null;
            }
            using var doc = await JsonDocument.ParseAsync(await res.Content.ReadAsStreamAsync(ct), cancellationToken: ct);
            if (!doc.RootElement.TryGetProperty("audioContent", out var content) || content.GetString() is not { Length: > 0 } data) return null;
            // LINEAR16 : le service renvoie déjà un WAV (en-tête compris) ; MP3 : un fichier MP3.
            var wav = Convert.FromBase64String(data);
            usageLog.Record(new AiUsage
            {
                Action = "tts", Model = voice ?? $"{locale}-default", Provider = ProviderSettings.GoogleTtsAccount,
                Characters = text.Length, CostUsd = usageLog.CharacterCost(text.Length, PricePerMillion(voice)),
            });
            return wav;
        }
        catch (Exception ex) when (ex is HttpRequestException or TaskCanceledException or JsonException or FormatException && !ct.IsCancellationRequested)
        {
            logger.LogWarning("Voix Google Cloud indisponible ({Error})", ex.Message);
            return null;
        }
    }
}
