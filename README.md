<p align="center"><img src="web/public/favicon.svg" width="72" alt="Logo Réplique : un guillemet « vermillon"></p>

# Réplique

**Donne la réplique.** Application web B2C pour pratiquer une langue en jouant des scènes de la vie réelle :
un partenaire de scène te répond, corrige tes phrases au stylo rouge, note les mots à retenir et rédige la critique de ta performance.

## Identité

- **Nom** : au théâtre, « donner la réplique », c'est jouer face à quelqu'un qui répète. C'est le rôle du coach.
- **Logo** : un guillemet français « vermillon, le signe du dialogue (`web/public/favicon.svg`, composant `app-logo`).
- **Univers** : la salle de répétition. Papier crème et encre (thème clair), scène sous projecteur (thème sombre) ;
  conversations mises en page comme un script, corrections annotées en marge, carnet de mots en fiches bristol,
  bilan présenté comme une critique de journal avec un tampon pour le score.
- **Photos** de l'accueil (`web/public/images/`) : [Unsplash](https://unsplash.com/license), licence Unsplash —
  Toa Heftiba, Vitaly Gariev, Helena Lopes, Resume Genius, LinkedIn Sales Solutions.
- **Typographies** (auto-hébergées, sans appel à Google Fonts) : Fraunces (titres, répliques), Atkinson Hyperlegible (texte),
  IBM Plex Mono (indications de régie), Caveat (annotations au stylo).

## Fonctionnalités

- **Coach** : thèmes de conversation (restaurant, hôtel, entretien d'embauche…) affichés au-dessus du chat,
  corrections expliquées dans la langue maternelle, mots nouveaux relevés automatiquement.
- **Niveau A1 à C1** : longueur des phrases, vocabulaire et exigence des corrections s'adaptent au niveau,
  modifiable à tout moment depuis la page du coach.
- **Bilan de fin de conversation** : score, points forts, erreurs récurrentes, conseil et mots appris.
- **Mon vocabulaire** : liste des mots et révision en flashcards par répétition espacée (Leitner, 5 boîtes).
- **Voix** : dictée au micro (le texte reconnu se place dans le champ pour être relu avant l'envoi),
  lecture des réponses du coach et prononciation des mots, à un débit adapté au niveau.
  La dictée utilise la reconnaissance vocale du navigateur quand elle existe (Chrome, Edge, Safari ;
  l'audio est alors transcrit par Google, Microsoft ou Apple). Sur les autres navigateurs (Brave, Firefox…),
  la voix est enregistrée puis transcrite par l'API (`POST /api/speech/transcribe`, Gemini), fautes comprises.
  La lecture utilise la synthèse vocale du navigateur et fonctionne partout.
- **Offre gratuite** : nombre de conversations par jour limité.

## Stack

| Partie | Techno |
|---|---|
| API | ASP.NET Core 9 (C#), EF Core avec migrations, SQLite en dev |
| Auth | JWT (mot de passe hashé avec `PasswordHasher` d'ASP.NET Identity) |
| Modèle de langage | Google Gemini par défaut (API REST `generateContent`), Claude en option ; sorties JSON structurées |
| Front | Angular 20 (composants standalone, signals) |

## Lancer en local

1. **Clé API Gemini** (à créer sur aistudio.google.com → « Get API key »), stockée hors du code :
   ```powershell
   cd api
   dotnet user-secrets set "Gemini:ApiKey" "<ta clé>"
   dotnet user-secrets set "Jwt:Key" "<chaîne aléatoire d'au moins 32 caractères>"
   ```
   Pour utiliser Claude à la place : `"Ai:Provider": "claude"` dans `appsettings.json` et `dotnet user-secrets set "Anthropic:ApiKey" "<ta clé>"`.
2. **API** : `dotnet run --launch-profile http` dans `api/` → http://localhost:5049
   (la base SQLite est créée et migrée automatiquement au démarrage).
3. **Front** : `npm install` puis `npm start` dans `web/` → http://localhost:4200 (les appels `/api` sont relayés vers l'API).

### Modifier le modèle de données

```powershell
dotnet tool restore
cd api
dotnet ef migrations add NomDeLaMigration -o Data/Migrations
```

## Structure

```
api/
  Controllers/   Auth, Profile, Scenarios, Sessions (conversation + bilan), Vocabulary
  Data/          Entités EF, DbContext, scénarios de départ, migrations
  Services/      ICoachAiService + CoachPrompt (consignes communes), GeminiCoachService, ClaudeCoachService, TokenService (JWT)
web/src/app/
  core/          AuthService, ApiService, interceptor JWT, guards, modèles
  pages/         login, onboarding, coach (+ bilan), vocabulaire
```

## Configuration (`api/appsettings.json`)

- `Ai:Provider` — `gemini` (défaut) ou `claude`
- `Gemini:Model` — modèle Gemini (défaut `gemini-3.5-flash-lite`)
- `Anthropic:Model` / `Anthropic:Effort` — utilisés seulement si le fournisseur est `claude`
- `Plans:FreeDailySessions` — conversations gratuites par jour (défaut 3)

> Offre gratuite de Gemini : Google peut utiliser les conversations pour améliorer ses produits,
> et les quotas sont limités. Avant d'ouvrir l'app au public, passer sur l'offre payante
> (et le mentionner dans la politique de confidentialité / RGPD).

## Prochaines étapes

- Réponses affichées au fur et à mesure (streaming)
- Mise en production : PostgreSQL, hébergement, paiement, politique de confidentialité
