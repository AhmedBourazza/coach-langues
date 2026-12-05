using System.Security.Cryptography;
using System.Text;

namespace CoachLangues.Api.Services.Live;

/// <summary>Contenu d'un ticket valide : l'utilisateur, la scène, et l'identifiant unique à consommer.</summary>
public record CallTicket(Guid UserId, Guid SessionId, Guid Nonce);

/// <summary>
/// Ticket d'appel : un navigateur ne peut pas envoyer d'en-tête Authorization en ouvrant un WebSocket.
/// L'API délivre donc (à un utilisateur connecté) un ticket signé, valable 60 secondes et lié à une scène,
/// que le navigateur présente à l'ouverture du WebSocket. La signature se vérifie sans état ; l'identifiant unique
/// (nonce) est consommé en base à la connexion (<see cref="CallGuard"/>) : un ticket ne sert qu'une fois.
/// </summary>
public class CallTicketService(IConfiguration config)
{
    private static readonly TimeSpan Lifetime = TimeSpan.FromSeconds(60);

    private byte[] Key => SHA256.HashData(Encoding.UTF8.GetBytes("call-ticket:" + config["Jwt:Key"]));

    public string Create(Guid userId, Guid sessionId)
    {
        var payload = $"{userId:N}.{sessionId:N}.{Guid.NewGuid():N}.{DateTimeOffset.UtcNow.Add(Lifetime).ToUnixTimeSeconds()}";
        return $"{payload}.{Sign(payload)}";
    }

    /// <summary>Renvoie le contenu du ticket s'il est intact et non expiré, sinon null (sans vérifier s'il a déjà servi).</summary>
    public CallTicket? Validate(string? ticket)
    {
        var parts = ticket?.Split('.');
        if (parts is not { Length: 5 }) return null;
        var payload = string.Join('.', parts[..4]);
        if (!CryptographicOperations.FixedTimeEquals(Encoding.ASCII.GetBytes(Sign(payload)), Encoding.ASCII.GetBytes(parts[4])))
            return null;
        if (!long.TryParse(parts[3], out var exp) || DateTimeOffset.UtcNow.ToUnixTimeSeconds() > exp) return null;
        return Guid.TryParseExact(parts[0], "N", out var user) && Guid.TryParseExact(parts[1], "N", out var session)
               && Guid.TryParseExact(parts[2], "N", out var nonce)
            ? new CallTicket(user, session, nonce) : null;
    }

    private string Sign(string payload) =>
        Convert.ToHexString(HMACSHA256.HashData(Key, Encoding.UTF8.GetBytes(payload))).ToLowerInvariant();
}
