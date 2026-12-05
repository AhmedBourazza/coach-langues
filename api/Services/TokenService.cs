using System.IdentityModel.Tokens.Jwt;
using System.Security.Claims;
using System.Text;
using CoachLangues.Api.Data;
using Microsoft.IdentityModel.Tokens;

namespace CoachLangues.Api.Services;

public class TokenService(IConfiguration config)
{
    /// <summary>Nom de la revendication qui porte le tampon de sécurité de l'utilisateur.</summary>
    public const string StampClaim = "stamp";

    public string CreateToken(User user)
    {
        var key = new SymmetricSecurityKey(Encoding.UTF8.GetBytes(config["Jwt:Key"]!));
        var token = new JwtSecurityToken(
            issuer: config["Jwt:Issuer"],
            audience: config["Jwt:Audience"],
            claims:
            [
                new Claim(JwtRegisteredClaimNames.Sub, user.Id.ToString()),
                new Claim(JwtRegisteredClaimNames.Email, user.Email),
                new Claim(StampClaim, user.SecurityStamp),
            ],
            expires: DateTime.UtcNow.AddDays(7),
            signingCredentials: new SigningCredentials(key, SecurityAlgorithms.HmacSha256));
        return new JwtSecurityTokenHandler().WriteToken(token);
    }
}

public static class ClaimsExtensions
{
    public static Guid UserId(this ClaimsPrincipal principal) =>
        Guid.Parse(principal.FindFirstValue(ClaimTypes.NameIdentifier)
                   ?? principal.FindFirstValue(JwtRegisteredClaimNames.Sub)
                   ?? throw new UnauthorizedAccessException());
}
