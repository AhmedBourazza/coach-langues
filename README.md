<p align="center"><img src="web/public/favicon.svg" width="72" alt="Logo Réplique : un guillemet « vermillon"></p>

# Réplique

[![CI](https://github.com/AhmedBourazza/coach-langues/actions/workflows/ci.yml/badge.svg)](https://github.com/AhmedBourazza/coach-langues/actions/workflows/ci.yml)

**Donne la réplique.** Application web B2C pour pratiquer une langue en jouant des scènes de la vie réelle :
un partenaire de scène te répond, corrige tes phrases au stylo rouge, note les mots à retenir et rédige la critique de ta performance.

<p align="center">
  <a href="https://github.com/AhmedBourazza/coach-langues/raw/main/web/public/videos/replique-fr.mp4">
    <img src="docs/replique-demo.gif" width="300" alt="Aperçu animé de Réplique : scènes, corrections, appel vocal et jeux">
  </a>
</p>
<p align="center">
  ▶ Vidéo de présentation (30 s, avec le son) :
  <a href="https://github.com/AhmedBourazza/coach-langues/raw/main/web/public/videos/replique-fr.mp4">français</a> ·
  <a href="https://github.com/AhmedBourazza/coach-langues/raw/main/web/public/videos/replique-en.mp4">english</a> ·
  <a href="https://replique-jf4q.onrender.com/">essayer la démo en ligne</a>
</p>

## Identité

- **Nom** : au théâtre, « donner la réplique », c'est jouer face à quelqu'un qui répète. C'est le rôle du coach.
- **Logo** : un guillemet français « vermillon, le signe du dialogue (`web/public/favicon.svg`, composant `app-logo`).
- **Univers** : la salle de répétition. Papier crème et encre (thème clair), scène sous projecteur (thème sombre) ;
  conversations mises en page comme un script, corrections annotées en marge, carnet de mots en fiches bristol,
  bilan présenté comme une critique de journal avec un tampon pour le score.
- **Photos** de l'accueil : `web/public/images/` (WebP).
- **Typographies** (auto-hébergées, sans appel à Google Fonts) : Fraunces (titres, répliques), Atkinson Hyperlegible (texte),
  IBM Plex Mono (indications de régie), Caveat (annotations au stylo).

## Fonctionnalités

- **Coach** : thèmes de conversation (restaurant, hôtel, entretien d'embauche…) affichés au-dessus du chat,
  corrections expliquées dans la langue maternelle, mots nouveaux relevés automatiquement.
- **Niveau A1 à C1** : longueur des phrases, vocabulaire et exigence des corrections s'adaptent au niveau,
  modifiable à tout moment depuis la page du coach.
- **Bilan de fin de conversation** : score, points forts, erreurs récurrentes, conseil et mots appris.
- **Appel en direct** : bouton « 📞 Appeler » dans une scène. Conversation vocale temps réel avec le partenaire
  (Gemini Live, `gemini-3.8-live`) : il répond en moins d'une seconde, on peut lui couper la parole, il ne corrige
  pas à voix haute ; chaque échange est ajouté au script avec ses corrections au stylo rouge. Le navigateur passe par
  l'API (WebSocket `/api/calls/ws`, ticket signé de 60 s **à usage unique**) : la clé Gemini ne quitte jamais le serveur,
  seule la transcription est conservée. **Un seul appel à la fois par compte**, toutes instances confondues (bail en base
  prolongé à chaque tranche, `Calls:LeaseSeconds` 30). L'appel est **payé par tranche de 10 s au moment où elle
  commence** (2 crédits par défaut) : la première avant l'ouverture, les suivantes pendant l'appel, avec vérification
  du solde et du plafond global ; s'ils sont atteints, l'appel se termine (motif « credits »). Un arrêt brutal du serveur
  ne laisse donc au plus qu'une tranche entamée, déjà payée. 10 min max par appel (`Calls:MaxSecondsPerCall`).
  Coût mesuré : environ 0,015 $/min.
- **Crédits du jour** : un solde unique par utilisateur, remis à zéro à minuit UTC (`Credits:FreeDaily` : 60 par défaut
  dans le code, 40 sur la démo en ligne via `render.yaml` ; `Credits:DemoDaily` 20 pour un compte démo), et un plafond
  pour tout le site (`Credits:GlobalDaily`, 450) qui protège le quota gratuit du modèle. Les comptes démo n'en
  consomment ensemble qu'une part (`Credits:DemoGlobalDaily`, 150 ; 0 = pas de sous-plafond), pour laisser le reste
  aux inscrits. Le plafond global est strict : les dépenses passent par un verrou PostgreSQL commun (vérification et
  enregistrement seulement), même avec plusieurs instances.
  Chaque action avec le modèle a un coût réglable (`Credits:Costs:scene_start`, `scene_message`, `scene_summary`,
  `game_start`, `game_turn`, `transcribe`, `tts`, `call_10s`, `call_correction`) ; un crédit ≈ une requête.
  Toutes les dépenses passent par la même vérification (solde et plafonds), avant la requête au modèle : la voix
  lue à voix haute (1 crédit payé avant la 3e phrase nouvelle), les corrections pendant un appel (sans crédit, la
  réplique reste sans correction) et le bilan de fin (jamais refusé faute de crédits personnels, mais soumis aux
  plafonds du site). Une requête qui échoue est remboursée. Le solde est visible en
  permanence dans la barre de navigation et le coût s'affiche sur chaque bouton avant de cliquer.
- **Mon vocabulaire** : liste des mots et révision en flashcards par répétition espacée (Leitner, 5 boîtes).
- **Voix** : dictée au micro (le texte reconnu se place dans le champ pour être relu avant l'envoi),
  lecture des réponses du coach et prononciation des mots, à un débit adapté au niveau.
  La dictée utilise la reconnaissance vocale du navigateur quand elle existe (Chrome, Edge, Safari ;
  l'audio est alors transcrit par Google, Microsoft ou Apple). Sur les autres navigateurs (Brave, Firefox…),
  la voix est enregistrée puis transcrite par l'API (`POST /api/speech/transcribe`), fautes comprises :
  moteur principal **Whisper via Groq** (`Speech:WhisperApiKey`, `Speech:WhisperBaseUrl`
  `https://api.groq.com/openai/v1/`, `Speech:WhisperModel` `whisper-large-v3-turbo`), Gemini en secours
  (clé Whisper absente ou service indisponible).
  La lecture utilise une voix naturelle générée par l'API (`POST /api/speech/speak`, `Gemini:TtsModel`) : chaque phrase
  n'est générée qu'une fois puis gardée en mémoire et en base (`Tts:MaxStoredClips`, 1500 par défaut) ; les phrases
  déjà lues sont gratuites, les nouvelles coûtent 1 crédit toutes les 3. Sans crédit ou en cas de panne, le navigateur
  lit avec sa propre voix.
- **Maîtrise des coûts du modèle** : chaque appel est mesuré (tokens d'entrée, de sortie, de raisonnement et audio,
  coût estimé en $) dans la table `AiUsages`, avec des tarifs réglables (`Pricing:TextInput`, `TextOutput`, `TtsInput`,
  `TtsAudioOutput`, `LiveAudioInput`, `ClaudeCacheRead`…), cache du fournisseur compris (`CacheReadTokens`,
  `CacheWriteTokens`). Avec Claude, la conversation et la consigne du correcteur sont mises en cache (relues à 0,05 ×
  le prix d'entrée, sans effet sur les réponses). Une phrase lue à voix haute n'est générée qu'une fois, même demandée
  plusieurs fois en même temps. Audit détaillé : `docs/audit-cout-ia.md` ; les requêtes envoyées aux modèles sont
  comparées à des instantanés (`AiPayloadTests`). Le raisonnement interne de Gemini est réglé au minimum (`Gemini:ThinkingLevel`,
  vide = réglage du modèle). Seuls les derniers messages sont renvoyés au modèle (`Scenes:HistoryMessages` 16,
  `Calls:HistoryMessages` 8). Pendant un appel, les répliques de moins de 3 mots ne sont pas corrigées
  (`Calls:MinWordsToCorrect`) et le micro n'envoie rien pendant que le partenaire parle, sauf si on lui coupe la parole.
  Les parties de jeu générées sont mises en réserve et réutilisées entre apprenants de même langue et de même niveau,
  jamais deux fois pour le même joueur (`Games:PoolMin` 15, `Games:PoolMax` 200, `Games:PoolFreshRate` 0,2).
- **Offre gratuite** : tout passe par les crédits du jour (aucune limite séparée du nombre de conversations) ;
  une conversation compte au plus `Plans:MaxMessagesPerSession` messages (40).

## Stack

| Partie | Techno |
|---|---|
| API | ASP.NET Core 9 (C#), EF Core avec migrations, PostgreSQL dans tous les environnements |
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
2. **Base** : `docker compose up -d` à la racine (PostgreSQL 16 sur le port 55432).
3. **API** : `dotnet run --launch-profile http` dans `api/` → http://localhost:5049
   (les migrations sont appliquées automatiquement au démarrage).
4. **Front** : `npm install` puis `npm start` dans `web/` → http://localhost:4200 (les appels `/api` sont relayés vers l'API).

### Modifier le modèle de données

```powershell
dotnet tool restore
cd api
dotnet ef migrations add NomDeLaMigration -o Data/Migrations
```

## Tests

```powershell
dotnet test                          # API : 202 tests sur un PostgreSQL jetable (Docker doit être démarré)
cd web; npm run test:ci              # Front : 42 tests dans Chrome sans interface
```

- **API** (`tests/CoachLangues.Api.Tests`) : l'API réelle en mémoire, une base PostgreSQL neuve par classe de tests
  (Testcontainers) et un faux coach à la place de Gemini (gratuit, sans clé, réponses identiques à chaque fois).
  Couvre comptes (dont connexion Google et rattachement, vérification de l'email), accès privé, conversation et critique, crédits et plafonds
  (concurrence comprise), démo, appels vocaux (faux Gemini Live : ticket à usage unique, un appel à la fois, paiement
  par tranche), jeux, voix, corrections, contrôle de langue, isolation entre utilisateurs, carnet et répétition
  espacée, limites de débit, confidentialité, migrations à jour et contraintes de la base.
- **Front** : protections des pages, jeton, messages d'erreur, corrections surlignées, jeux, conversion audio pour la
  dictée, écran de critique, pages légales.
- **CI** (`.github/workflows/ci.yml`) : compilation et tests de l'API et du front à chaque push et pull request.

## Structure

```
api/
  Controllers/   Auth (mot de passe, Google, démo), Profile, Scenarios, Sessions (conversation + bilan), Vocabulary,
                 Games (7 jeux), Calls (ticket + WebSocket), Speech (dictée, voix), Speaking (statistiques d'oral),
                 Credits, Legal
  Data/          Entités EF, DbContext, scénarios de départ, migrations
  Services/      ICoachAiService + CoachPrompt, GeminiCoachService, ClaudeCoachService, Corrections, LanguageGuard,
                 Credits (crédits et plafonds), DemoGuard (démo par connexion, anti-robot), Games/WordGames/Voicemail/GamePool,
                 SpeechTranscriber (Whisper, Gemini en secours), SpeechSynthesizer (voix naturelle), AiUsageLog,
                 Email (Brevo, lien de vérification signé), LoginGuard, Privacy (nettoyage), TokenService (JWT)
  Services/Live/ Appels vocaux : CallRelay (relais navigateur ⇄ Gemini Live), CallGuard (ticket unique, un appel à la fois),
                 CallTicketService, GeminiLiveClient
web/src/app/
  core/          AuthService, ApiService, interceptor JWT, guards, crédits, appel (call.ts), voix, corrections, i18n (fr, en, ar)
  pages/         accueil, login, onboarding, scènes + appel, jeux, oral, carnet, compte, pages légales
tests/CoachLangues.Api.Tests/   tests d'intégration de l'API
```

## Configuration (`api/appsettings.json`)

- `Ai:Provider` — `gemini` (défaut) ou `claude`
- `Gemini:Model` — modèle Gemini (défaut `gemini-3.5-flash-lite`)
- `Anthropic:Model` / `Anthropic:Effort` — utilisés seulement si le fournisseur est `claude`
- `Credits:FreeDaily` (60), `Credits:DemoDaily` (20), `Credits:GlobalDaily` (450, 0 = sans plafond),
  `Credits:DemoGlobalDaily` (150, 0 = sans sous-plafond), `Credits:Costs:<action>` — voir « Crédits du jour »
- `Plans:Unlimited` (false) — aucun plafond par utilisateur (développement) ; `Plans:MaxMessagesPerSession` (40)
- `Calls:MaxSecondsPerCall` (600), `Calls:LeaseSeconds` (30) — durée max d'un appel, bail d'un appel en cours
- `Demo:Enabled` (false), `Demo:MaxPerIpPerDay` (3, 0 = sans limite), `Demo:LifetimeHours` (24)
- `Captcha:Provider` (vide = désactivé ; `turnstile`) et `Captcha:SecretKey` — vérification anti-robot avant de créer
  une démo (le navigateur envoie alors `captchaToken` à `POST /api/auth/demo` ; widget à ajouter côté front)
- `Speech:WhisperApiKey`, `Speech:WhisperBaseUrl`, `Speech:WhisperModel` — transcription de la dictée

> Offre gratuite de Gemini : Google peut utiliser les conversations pour améliorer ses produits,
> et les quotas sont limités. Avant d'ouvrir l'app au public, passer sur l'offre payante
> (et le mentionner dans la politique de confidentialité / RGPD).

## Conformité (RGPD, LCEN, règlement IA)

- Pages publiques : `/confidentialite`, `/conditions`, `/mentions-legales`, liées dans le pied de page de chaque écran.
- Inscription : acceptation des conditions obligatoire (date et version enregistrées), 15 ans minimum.
- Vérification de l'email : à l'inscription par mot de passe, un lien signé (HMAC, 24 h, lié à l'adresse du compte,
  sans table) est envoyé par Brevo ; il ouvre `/verifier-email` et passe `Users.EmailVerified` à vrai. Renvoi depuis le
  profil (3 par heure). Un échec d'envoi ne bloque pas l'inscription. Sans `Brevo__ApiKey`, rien ne part (en
  développement, l'email s'affiche dans le journal de l'API).
- Connexion Google sur un compte inscrit par mot de passe dont l'email n'a pas été vérifié : le mot de passe est
  effacé au rattachement (quelqu'un a pu s'inscrire avec l'email d'un autre) ; `Users.EmailVerified` passe à vrai.
  Les sessions déjà ouvertes avec ce mot de passe sont révoquées : chaque jeton porte le tampon de sécurité du compte
  (`Users.SecurityStamp`), vérifié à chaque requête ; il change à ce moment-là.
- Démo : l'adresse IP n'est jamais stockée, seulement une empreinte HMAC (clé du serveur) pour le compteur du jour,
  purgée le lendemain.
- Mon compte (`/compte`) : téléchargement de toutes ses données (JSON) et suppression définitive du compte.
- Conservation : comptes inactifs depuis 2 ans supprimés automatiquement (`Privacy:InactiveAccountDays`).
- Mention « Partenaire IA » dans les scènes et les appels.
- Identité de l'éditeur et de l'hébergeur : à renseigner **sur le serveur** (jamais dans le dépôt), par exemple
  `Legal__PublisherName`, `Legal__PublisherStatus`, `Legal__PublisherAddress`, `Legal__Siret`, `Legal__ContactEmail`,
  `Legal__PublicationDirector`, `Legal__HostName`, `Legal__HostAddress`, `Legal__HostPhone`, `Legal__HostCountry`.
  Les champs vides s'affichent « [à renseigner] ».

## Mise en ligne (démo publique)

- `Dockerfile` : une seule image, l'API sert aussi le site Angular.
- `render.yaml` : service web Render (offre gratuite, Francfort), vérification sur `/health`.
- Base PostgreSQL hébergée (ex. Neon) : `ConnectionStrings__Default` accepte aussi une URL `postgresql://…`.
- Secrets à saisir chez l'hébergeur : `ConnectionStrings__Default`, `Gemini__ApiKey`, `Legal__ContactEmail`,
  `Brevo__ApiKey` et `Email__From` (adresse d'expéditeur validée dans Brevo) ; `Jwt__Key` est générée par Render.
  `App__PublicUrl` (adresse publique du site) sert à construire les liens envoyés par email.
- Bouton « Essayer la démo » (`Demo__Enabled`) : compte temporaire avec `Credits__DemoDaily` crédits par jour, effacé
  après 24 h ; au plus `Demo__MaxPerIpPerDay` démos par connexion et par jour.
- Plafonds par jour pour protéger le budget du modèle : `Credits__GlobalDaily` pour tout le site et
  `Credits__DemoGlobalDaily` pour l'ensemble des comptes démo.

## Montée en charge (plusieurs utilisateurs, plusieurs serveurs)

- **API sans état** : authentification par jeton JWT, aucune session en mémoire → on peut lancer plusieurs instances
  derrière un équilibreur de charge (même `Jwt:Key` partout).
- **PostgreSQL** (dev, test et production) : `ConnectionStrings__Default`. Clés étrangères et contraintes de validation en base.
  Chaque instance ouvre au plus `Database:MaxPoolSize` connexions (30 par défaut) : garder
  *nombre d'instances × MaxPoolSize* sous `max_connections` de PostgreSQL (100 par défaut),
  ou passer par un pooler (PgBouncer, pooler de l'hébergeur) au-delà de 3 instances. Pool de connexions,
  nouvelles tentatives automatiques sur erreur passagère, migrations appliquées au démarrage avec verrou
  (plusieurs instances peuvent démarrer en même temps). Base locale : `docker compose up -d`.
- **Limitation de débit** : 20 actions coûteuses par minute et par utilisateur (conversation, critique, dictée),
  10 tentatives de connexion par minute et par IP (`RateLimits:*`). Derrière un proxy : `ReverseProxy__Enabled=true`
  pour lire la vraie IP du client. Les compteurs sont propres à chaque instance.
- **Modèle de langage** : nouvelles tentatives avec attente sur les erreurs 429/5xx et disjoncteur si le service est en panne.
  Le vrai plafond reste le quota du fournisseur : l'offre gratuite de Gemini ne suffit pas pour un usage public.
- **Santé** : `GET /health` (vérifie la base) pour l'hébergeur ou l'équilibreur de charge.
- **Front** : fichiers statiques (`ng build`), à servir depuis un CDN.

Mesures locales (PostgreSQL 16 dans Docker, poste de développement) :
- 2 instances démarrées en même temps sur une base vide : migrations appliquées une seule fois (verrou EF).
- 120 inscriptions simultanées sur 2 instances : 0 erreur.
- 6 000 lectures authentifiées, 100 clients, 2 instances : ~3 400 req/s, p99 74 ms, 0 erreur.

## Prochaines étapes

- Réponses affichées au fur et à mesure (streaming)
- Widget anti-robot (Turnstile) côté front pour la démo, si `Captcha:Provider` est activé
- Paiement
