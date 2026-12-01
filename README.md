# Parlo — coach de langues par IA

Application web B2C : l'utilisateur pratique une langue en conversation avec une IA (Claude)
qui joue des situations réelles, corrige ses erreurs et relève le vocabulaire utile.

## Stack

| Partie | Techno |
|---|---|
| API | ASP.NET Core 9 (C#), EF Core, SQLite en dev |
| Auth | JWT (mot de passe hashé avec `PasswordHasher` d'ASP.NET Identity) |
| IA | Google Gemini par défaut (API REST `generateContent`), Claude en option ; sorties JSON structurées |
| Front | Angular 20 (composants standalone, signals) |

## Lancer en local

1. **Clé API Gemini** (gratuite, à créer sur aistudio.google.com → « Get API key »), stockée hors du code :
   ```powershell
   cd api
   dotnet user-secrets set "Gemini:ApiKey" "<ta clé>"
   ```
   Pour utiliser Claude à la place : `"Ai:Provider": "claude"` dans `appsettings.json` et `dotnet user-secrets set "Anthropic:ApiKey" "<ta clé>"`.
   (Le secret `Jwt:Key` est déjà configuré pour le dev.)
2. **API** : `dotnet run --launch-profile http` dans `api/` → http://localhost:5049
3. **Front** : `npm start` dans `web/` → http://localhost:4200 (les appels `/api` sont relayés vers l'API).

## Structure

```
api/
  Controllers/   Auth, Profile, Scenarios, Sessions
  Data/          Entités EF, DbContext, scénarios de départ
  Services/      ICoachAiService + CoachPrompt (prompt commun), GeminiCoachService, ClaudeCoachService, TokenService (JWT)
web/src/app/
  core/          AuthService, ApiService, interceptor JWT, guards, modèles
  pages/         login, onboarding, scénarios, chat
```

## Configuration (`api/appsettings.json`)

- `Ai:Provider` — `gemini` (défaut) ou `claude`
- `Gemini:Model` — modèle Gemini (défaut `gemini-3.5-flash-lite`)
- `Anthropic:Model` / `Anthropic:Effort` — utilisés seulement si le fournisseur est `claude`

> Offre gratuite de Gemini : Google peut utiliser les conversations pour améliorer ses produits,
> et les quotas sont limités. Avant d'ouvrir l'app au public, passe sur l'offre payante
> (à mentionner aussi dans la politique de confidentialité / RGPD).
- `Plans:FreeDailySessions` — sessions gratuites par jour (défaut 3)

## Prochaines étapes

- Semaine 3 : voix (speech-to-text + text-to-speech), streaming des réponses, bilan de fin de session
- Semaine 4 : révision du vocabulaire (répétition espacée), paiement Stripe, migrations EF + PostgreSQL pour la prod
