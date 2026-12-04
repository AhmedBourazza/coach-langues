namespace CoachLangues.Api.Services;

/// <summary>
/// En-têtes de sécurité ajoutés à chaque réponse.
/// - CSP : seules les ressources du site lui-même peuvent être chargées ou exécutées (bloque l'essentiel des XSS) ;
/// - nosniff : le navigateur ne « devine » pas le type d'un fichier ;
/// - frame-ancestors / X-Frame-Options : le site ne peut pas être affiché dans une iframe (clickjacking) ;
/// - Referrer-Policy : les adresses visitées ne fuient pas vers d'autres sites ;
/// - Permissions-Policy : micro autorisé pour ce site seulement (dictée), caméra et position interdites.
/// </summary>
public class SecurityHeadersMiddleware(RequestDelegate next)
{
    // 'unsafe-inline' pour les styles uniquement : Angular injecte les styles des composants dans des balises <style>.
    // Aucun script en ligne. Seule exception externe : le bouton « Continuer avec Google » (accounts.google.com/gsi).
    private const string ContentSecurityPolicy =
        "default-src 'self'; " +
        "script-src 'self' https://accounts.google.com/gsi/client; " +
        "style-src 'self' 'unsafe-inline' https://accounts.google.com/gsi/style; " +
        "img-src 'self' data:; " +
        "font-src 'self'; " +
        "connect-src 'self' https://accounts.google.com/gsi/; " +
        "frame-src https://accounts.google.com/gsi/; " +
        "media-src 'self' blob:; " +
        "object-src 'none'; " +
        "base-uri 'self'; " +
        "form-action 'self'; " +
        "frame-ancestors 'none'";

    public Task Invoke(HttpContext context)
    {
        var headers = context.Response.Headers;
        headers.ContentSecurityPolicy = ContentSecurityPolicy;
        headers.XContentTypeOptions = "nosniff";
        headers.XFrameOptions = "DENY";
        headers["Referrer-Policy"] = "strict-origin-when-cross-origin";
        headers["Permissions-Policy"] = "microphone=(self), camera=(), geolocation=(), payment=()";
        headers["Cross-Origin-Opener-Policy"] = "same-origin-allow-popups"; // la fenêtre « Continuer avec Google » doit pouvoir répondre
        return next(context);
    }
}
