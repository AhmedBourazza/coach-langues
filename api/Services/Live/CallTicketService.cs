using System.Security.Cryptography;
using System.Text;

namespace CoachLangues.Api.Services.Live;

/// <summary>
/// Ticket d'appel : un navigateur ne peut pas envoyer d'en-tête Authorization en ouvrant un WebSocket.
/// L'API délivre donc (à un utilisateur connecté) un ticket signé, valable 60 secondes et lié à une scène,
/// que le navigateur présente à l'ouverture du WebSocket. Sans état : valable sur toutes les instances.
/// </summary>
public class CallTicketService(IConfiguration config)
{
    private static readonly TimeSpan Lifetime = TimeSpan.FromSeconds(60);

    private byte[] Key => SHA256.HashData(Encoding.UTF8.GetBytes("call-ticket:" + config["Jwt:Key"]));

    public string Create(Guid userId, Guid sessionId)
    {
        var payload = $"{userId:N}.{sessionId:N}.{DateTimeOffset.UtcNow.Add(Lifetime).ToUnixTimeSeconds()}";
        return $"{payload}.{Sign(payload)}";
    }

    /// <summary>Renvoie (utilisateur, scène) si le ticket est intact et non expiré, sinon null.</summary>
    public (Guid UserId, Guid SessionId)? Validate(string? ticket)
    {
        var parts = ticket?.Split('.');
        if (parts is not { Length: 4 }) return null;
        var payload = string.Join('.', parts[..3]);
        if (!CryptographicOperations.FixedTimeEquals(Encoding.ASCII.GetBytes(Sign(payload)), Encoding.ASCII.GetBytes(parts[3])))
            return null;
        if (!long.TryParse(parts[2], out var exp) || DateTimeOffset.UtcNow.ToUnixTimeSeconds() > exp) return null;
        return Guid.TryParseExact(parts[0], "N", out var user) && Guid.TryParseExact(parts[1], "N", out var session)
            ? (user, session) : null;
    }

    private string Sign(string payload) =>
        Convert.ToHexString(HMACSHA256.HashData(Key, Encoding.UTF8.GetBytes(payload))).ToLowerInvariant();
}
