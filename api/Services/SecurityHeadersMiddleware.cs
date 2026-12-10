namespace CoachLangues.Api.Services;

/// <summary>
/// En-têtes de sécurité ajoutés à chaque réponse.
/// - CSP : seules les ressources du site lui-même peuvent être chargées ou exécutées (bloque l'essentiel des XSS) ;
/// - nosniff : le navigateur ne « devine » pas le type d'un fichier ;
/// - frame-ancestors / X-Frame-Options : le site ne peut pas être affiché dans une iframe (clickjacking) ;
/// - Referrer-Policy : les adresses visitées ne fuient pas vers d'autres sites ;
/// - Permissions-Policy : micro autorisé pour ce site seulement (dictée), caméra et position interdites.
/// </summary>
public class SecurityHeadersMiddleware(RequestDelegate next, IConfiguration config)
{
    // 'unsafe-inline' pour les styles uniquement : Angular injecte les styles des composants dans des balises <style>.
    // Aucun script en ligne. Seule exception externe : le bouton « Continuer avec Google » (accounts.google.com/gsi).
    private const string BasePolicy =
        "default-src 'self'; " +
        "script-src 'self' https://accounts.google.com/gsi/client; " +
        "style-src 'self' 'unsafe-inline' https://accounts.google.com/gsi/style; " +
        "img-src 'self' data:; " +
        "font-src 'self'; " +
        "connect-src 'self' https://accounts.google.com/gsi/{CALLS}; " +
        "frame-src https://accounts.google.com/gsi/; " +
        "media-src 'self' blob:; " +
        "object-src 'none'; " +
        "base-uri 'self'; " +
        "form-action 'self'; " +
        "frame-ancestors 'none'";

    // Appels : quand le site passe par un relais qui ne transmet pas les WebSocket (ex. Firebase Hosting), le
    // navigateur ouvre l'appel directement sur l'adresse du service (App:CallSocketUrl), autorisée ici.
    private readonly string ContentSecurityPolicy =
        BasePolicy.Replace("{CALLS}", CallSocket.Url(config) is { } origin ? " " + origin : "");

    public Task Invoke(HttpContext context)
    {
        // Posés juste avant l'envoi de la réponse : ils restent présents même quand une erreur imprévue fait
        // réécrire la réponse par le gestionnaire d'erreurs (qui efface les en-têtes déjà posés).
        context.Response.OnStarting(state =>
        {
            var http = (HttpContext)state;
            var headers = http.Response.Headers;
            headers.ContentSecurityPolicy = ContentSecurityPolicy;
            headers.XContentTypeOptions = "nosniff";
            headers.XFrameOptions = "DENY";
            headers["Referrer-Policy"] = "strict-origin-when-cross-origin";
            headers["Permissions-Policy"] = "microphone=(self), camera=(), geolocation=(), payment=()";
            headers["Cross-Origin-Opener-Policy"] = "same-origin-allow-popups"; // la fenêtre « Continuer avec Google » doit pouvoir répondre
            headers["Cross-Origin-Resource-Policy"] = "same-origin"; // nos fichiers ne sont pas chargeables par d'autres sites
            // Réponses de l'API (données personnelles) : jamais gardées par un cache partagé ni par le navigateur,
            // sauf si l'action a choisi elle-même (voix déjà lue : cache privé).
            if (http.Request.Path.StartsWithSegments("/api") && !headers.ContainsKey("Cache-Control"))
                headers.CacheControl = "no-store";
            return Task.CompletedTask;
        }, context);
        return next(context);
    }
}

/// <summary>Adresse de l'appel (WebSocket) quand elle diffère de celle du site : App:CallSocketUrl, en wss:// seulement.</summary>
public static class CallSocket
{
    public static string? Url(IConfiguration config) =>
        Uri.TryCreate(config["App:CallSocketUrl"], UriKind.Absolute, out var uri) && uri.Scheme == "wss"
            ? uri.GetLeftPart(UriPartial.Authority)
            : null;
}
