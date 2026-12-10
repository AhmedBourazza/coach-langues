<p align="center"><img src="web/public/favicon.svg" width="72" alt="Logo Réplique : un guillemet « vermillon"></p>

# Réplique

[![CI](https://github.com/AhmedBourazza/coach-langues/actions/workflows/ci.yml/badge.svg)](https://github.com/AhmedBourazza/coach-langues/actions/workflows/ci.yml)

**Donne la réplique.** Une application web pour apprendre à parler une langue étrangère en jouant des scènes de la vie
réelle : commander au restaurant, arriver à l'hôtel, passer un entretien d'embauche…

<p align="center">
  <a href="https://github.com/AhmedBourazza/coach-langues/raw/main/web/public/videos/replique-fr.mp4">
    <img src="docs/replique-demo.gif" width="300" alt="Aperçu animé de Réplique : scènes, corrections, appel vocal et jeux">
  </a>
</p>
<p align="center">
  ▶ Vidéo de présentation (30 s, avec le son) :
  <a href="https://github.com/AhmedBourazza/coach-langues/raw/main/web/public/videos/replique-fr.mp4">français</a> ·
  <a href="https://github.com/AhmedBourazza/coach-langues/raw/main/web/public/videos/replique-en.mp4">english</a> ·
  <a href="https://replique.web.app/">essayer la démo en ligne</a>
</p>

---

## Réplique en clair (sans jargon)

### L'idée

Pour apprendre à parler une langue, il faut… parler. Mais on a rarement quelqu'un sous la main, patient, disponible à
toute heure, qui ne juge pas. Réplique joue ce rôle : un **partenaire de scène** (joué par une intelligence
artificielle) te donne la réplique, comme un comédien qui répète avec toi. Au théâtre, « donner la réplique », c'est
justement ça.

### Ce que tu fais dans l'application

1. **Tu choisis une scène** : le restaurant, l'hôtel, le médecin, un entretien d'embauche…
2. **Tu parles ou tu écris.** Le partenaire te répond, en restant dans son rôle (serveur, réceptionniste, recruteur…).
3. **Tes erreurs sont corrigées au stylo rouge**, à côté de ta phrase, avec une explication dans ta langue et la
   version correcte à redire à voix haute.
4. **Tu peux l'appeler** : une vraie conversation à voix haute, comme au téléphone. L'écran montre à tout moment
   **qui a la parole** : quand c'est au partenaire, ton micro se met en pause ; quand c'est à toi, il t'écoute.
5. **À la fin, tu reçois un bilan** : ton temps de parole, ton débit, tes hésitations, les phrases à redire, et un
   conseil. La correction complète de chaque phrase reste dans la conversation.
6. **Tu joues** (7 jeux : messagerie vocale, qui suis-je, détective des fautes…) et **tu révises** les mots nouveaux
   dans ton carnet, en cartes, au bon moment pour ne pas les oublier.
7. **Tu prépares le TOEIC** (si tu apprends l'anglais) : l'accueil TOEIC ne propose que quatre espaces. **Profil**
   (niveau, objectif, progression, historique des tests, réglages), **Apprendre** (chaque partie de l'examen pas à
   pas : comprendre, méthode, stratégies, exemple guidé, application, et une **grammaire** de 37 fiches détaillées avec
   exemples traduits, erreurs fréquentes et questions corrigées), **Pratiquer** (une partie en un clic, la
   difficulté et le nombre de questions au choix, tes erreurs récurrentes) et **Se tester** (examens blancs où chaque
   partie est annoncée comme le jour J, tests ciblés sur les parties de ton choix, mini-examens). Ton niveau se mesure
   avec un test de positionnement ou se déclare ; l'estimation de ton score est toujours présentée comme indicative.

Le niveau s'adapte (de A1 débutant à C1 autonome) et l'interface existe en français, en anglais et en arabe.

### Ce qui se passe en coulisses

Pendant un appel, quatre « savoir-faire » s'enchaînent en moins d'une seconde :

```mermaid
flowchart LR
    A["🎙️ Tu parles"] --> B["Ta voix devient du texte<br/>(transcription)"]
    B --> C["Le partenaire écrit sa réponse<br/>(modèle de langage)"]
    C --> D["Une voix la lit<br/>(synthèse vocale)"]
    D --> E["🔊 Tu l'entends"]
    B -.-> F["Le stylo rouge relit ta phrase<br/>(en parallèle)"]
```

- **Comprendre ta voix.** Le son de ton micro est transformé en texte, fautes comprises : on ne « corrige » pas ce que
  tu as dit avant de l'avoir compris. Le texte reste dans la langue que tu as vraiment parlée : si tu passes au
  français, il n'est jamais traduit en anglais à ta place.
- **Répondre.** Un modèle de langage (une IA qui écrit du texte) joue le personnage. Il connaît la scène, ton niveau et
  ce qui a déjà été dit. Il ne te corrige jamais à voix haute, pour ne pas casser la conversation.
- **Parler.** Une voix de synthèse lit la réponse **phrase par phrase, dès que chaque phrase est écrite**, sans
  attendre la fin : c'est ce qui donne une réponse rapide.
- **Savoir qui parle.** L'application mesure le volume de ton micro. Quand tu te tais un court instant, un anneau se
  remplit autour de ton avatar : c'est le temps qu'attend le partenaire avant de répondre. Tu peux encore compléter ta
  phrase. Pendant qu'il parle, ton micro est en pause : pas de coupure, pas d'écho.
- **Corriger.** Un deuxième « relecteur » vérifie chacune de tes phrases en arrière-plan, sans ralentir l'appel.
  Quand tu raccroches, l'application attend la relecture de tes dernières phrases avant d'afficher le bilan. Une phrase
  dite dans une autre langue n'est jamais « sans faute » : le relecteur te donne sa version dans la langue que tu
  apprends, pour la redire.
- **Rester raisonnable.** Chaque action qui fait travailler l'IA coûte des **crédits**, rechargés chaque jour. Le coût
  est affiché sur chaque bouton avant de cliquer. Ça protège le budget du site et évite les surprises.
- **Protéger tes données.** Seul le texte de la conversation est gardé, jamais l'enregistrement de ta voix. Tu peux
  télécharger toutes tes données ou supprimer ton compte à tout moment.

---

## Les techniques utilisées

Cette partie s'adresse aux développeurs : comment les idées ci-dessus sont réalisées.

### Architecture

| Partie | Techno |
|---|---|
| Front | Angular 20 : composants autonomes (standalone), état en *signals*, Web Audio (AudioWorklet, AnalyserNode) |
| API | ASP.NET Core 10 (C#, .NET 10 LTS), WebSocket pour les appels, EF Core avec migrations |
| Base | PostgreSQL 16 dans tous les environnements (développement, tests, production) |
| IA | Google Gemini (texte, voix, Gemini Live), Groq (Whisper pour la transcription, modèle de relais), Google Cloud Text-to-Speech (voix Chirp 3 HD), Claude en option |
| Hébergement | Une seule image Docker (l'API sert aussi le site) sur Google Cloud Run, adresse publique via Firebase Hosting, base PostgreSQL hébergée (Neon) |

Les clés des fournisseurs d'IA ne quittent jamais le serveur : le navigateur ne parle qu'à l'API.

### Appel vocal en temps réel

**Deux moteurs interchangeables**, derrière le même contrat (`ILiveVoiceClient`) : le relais de l'appel (paiement,
sous-titres, script, corrections) ne change pas selon le moteur.

- **Gemini Live** (`Providers:Call:Use = gemini-live`) : un modèle « voix vers voix » qui écoute et répond directement.
- **Pipeline** (`Providers:Call:Use = pipeline`, utilisé en développement) : transcription, modèle de texte et voix de
  synthèse enchaînés, chacun remplaçable et doté d'un relais.

**Techniques de latence du pipeline** (`api/Services/Live/PipelineVoiceClient.cs`) :

- **Détection de fin de parole côté serveur** : seuil d'énergie (RMS) sur le PCM reçu, durée minimale de parole, et
  silence de fin qui dépend du niveau de l'apprenant (plus long pour un débutant).
- **Anticipation** : dès 400 ms de silence (`Calls:Pipeline:EarlyMs`), la phrase est transcrite et la réplique écrite
  en avance ; rien n'est envoyé avant la fin du silence prévu. Si l'apprenant reprend la parole, ce travail est jeté.
- **Réponse en flux** : le modèle écrit sa réplique par morceaux (SSE `streamGenerateContent`) ; chaque phrase est
  envoyée à la voix dès qu'elle est complète, et la voix est elle-même reçue en flux (gRPC *streaming* de Google
  Text-to-Speech). La première phrase est jouée pendant que le modèle écrit la suite.
- **Requêtes de couverture (*hedging*)** : si la transcription tarde (`Calls:Pipeline:HearHedgeMs`, 1,2 s), une
  seconde demande identique part et la première réponse gagne. Si le premier morceau du modèle principal tarde
  (`Calls:Pipeline:TextHedgeMs`, 1 s), le modèle de relais (Groq) est lancé en parallèle et le premier qui écrit est
  gardé.
- **Relais et quotas** : chaque fournisseur a une chaîne de secours (`Providers:*:Fallback`) et des plafonds déclarés
  (`Providers:Accounts`). Un compte proche de son quota ou saturé (erreur 429) passe la main au suivant ; en dernier
  recours, le navigateur lit la phrase avec sa propre voix, pour cette phrase seulement : la suivante redemande la voix
  naturelle, et la pause (30 s, puis de plus en plus longue jusqu'à 5 min) ne vient qu'après des échecs de suite.
- Mesure en développement : environ 0,8 s médiane entre la fin de parole et la première voix (détails dans
  `docs/recherche-vocale/`).

**Tour de parole** (`web/src/app/core/call.ts`) : l'état affiché (le partenaire prépare / parle, à toi, tu parles, pause,
micro coupé, fin d'appel) est calculé à partir de **signaux réels**, jamais d'animations décoratives :

- messages du serveur `thinking` (le partenaire prépare sa réplique) et `listening` (il rend la parole) ;
- détection de voix locale sur le micro, avec le même seuil que le serveur ;
- état de lecture de l'audio du partenaire (sources Web Audio ou voix du navigateur), puis 300 ms de marge pour l'écho ;
- durée de patience envoyée par le serveur (`patienceMs`), affichée en anneau pendant les pauses ;
- **pas d'interruption** : pendant que le partenaire parle, le micro n'envoie rien ;
- **minuteries de sécurité** : si un message se perd, la parole n'est jamais bloquée d'un côté.

**Audio dans le navigateur** : capture par AudioWorklet, rééchantillonnage à 16 kHz et conversion en PCM 16 bits, envoi
par trames de 100 ms ; la voix du partenaire (PCM 24 kHz) est planifiée sans trou entre les morceaux, et son niveau est
mesuré par un AnalyserNode pour animer les barres de voix.

**Corrections pendant l'appel** : chaque phrase de plus de 3 mots (`Calls:MinWordsToCorrect`) est relue en
arrière-plan par un appel séparé au modèle (sortie JSON structurée), sans ralentir la conversation. En fin d'appel, le
serveur annonce `closing` et attend les dernières relectures (`Calls:CorrectionWaitSeconds`, 8 s au plus) avant
`ended` : le bilan et la conversation sont complets, et l'attente n'est pas comptée dans le temps d'appel.

**Sécurité de l'appel** : WebSocket ouverte avec un ticket signé de 60 s **à usage unique** ; **un seul appel à la fois
par compte**, toutes instances confondues (bail en base, `Calls:LeaseSeconds`) ; appel payé par tranche de 10 s **au
moment où elle commence**, donc un arrêt brutal du serveur ne laisse au plus qu'une tranche déjà payée.

### Modèles de langage

- **Sorties structurées** : le partenaire, le correcteur, le bilan et les jeux répondent en JSON validé, jamais en
  texte libre à interpréter.
- **Garde de langue** (`LanguageGuard`) : un texte est vérifié dans la langue apprise **sans appel au modèle**
  (alphabet, mots-outils propres à chaque langue) ; le modèle n'est consulté qu'en cas de doute. Elle sert partout où
  l'apprenant parle ou écrit :
  - jeux : une réponse dans une autre langue est refusée ;
  - scènes et appels : la phrase reçoit une seule correction de catégorie « autre langue » (toute la phrase → sa
    version dans la langue apprise, que le correcteur écrit sur consigne `LANGUAGE SWITCH`), à redire ; jamais
    « sans faute », même si la relecture du modèle échoue (`Corrections.WithLanguageCheck`) ;
  - « Répète après moi » et « Redis-le » : la transcription signale l'autre langue (`otherLanguage`), et l'apprenant
    est invité à répéter la phrase telle qu'il l'entend.
- **Transcription fidèle** (`WhisperSpeechToText`) : la langue n'est jamais imposée à Whisper. Imposée, ou suggérée par
  un contexte écrit dans la langue apprise, il **traduit** ce qui est dit dans une autre langue. Il détecte donc la
  langue : langue apprise → une seule requête, avec le contexte pour l'orthographe des mots attendus ; autre langue →
  nouvelle écoute sans contexte, gardée telle quelle si la garde de langue confirme et que l'écoute est sûre
  (`avg_logprob` moyen des segments) ; sinon c'est un accent mal reconnu, transcrit dans la langue apprise.
- **Contexte limité** : seuls les derniers messages sont renvoyés au modèle (`Scenes:HistoryMessages` 16,
  `Calls:HistoryMessages` 8). Avec Claude, la consigne et la conversation sont mises en cache chez le fournisseur.
- **Résilience** : nouvelles tentatives avec attente sur les erreurs 429/5xx et disjoncteur (Polly) pour les requêtes
  ordinaires ; pas de nouvel essai pour les répliques d'appel (le relais prend la main tout de suite).
- **Réserve de parties** : les parties de jeu générées sont réutilisées entre apprenants de même langue et de même
  niveau, jamais deux fois pour le même joueur (`Games:Pool*`).
- **Voix naturelle** : Google Cloud Text-to-Speech (voix Chirp 3 HD par langue), puis la voix Gemini en relais, en
  développement comme en production, avec un plafond mensuel de caractères aligné sur le palier gratuit de Google
  (`Providers:Accounts:google-tts`). La voix Gemini seule ne suffit pas : en offre gratuite, Google la limite à
  10 phrases par jour pour tout le site.
- **Voix mise en cache** : une phrase lue à voix haute n'est générée qu'une fois (mémoire et base), même demandée
  plusieurs fois en même temps.

### Crédits, plafonds et coûts

- Un solde par utilisateur, remis à zéro chaque jour, plus un **plafond pour tout le site** et un sous-plafond pour les
  comptes démo. Le plafond global est strict même avec plusieurs serveurs : les dépenses passent par un verrou
  PostgreSQL commun (vérification et enregistrement seulement).
- Toutes les dépenses suivent le même chemin (solde, plafonds) **avant** la requête au modèle ; une requête qui échoue
  est remboursée.
- Chaque appel au modèle est mesuré (tokens d'entrée, de sortie, de raisonnement, audio, cache) dans `AiUsages`, avec
  un coût **estimé** d'après des tarifs réglables (`Pricing:*`). Les requêtes envoyées aux modèles sont comparées à
  des instantanés (`AiPayloadTests`). Audit : `docs/audit-cout-ia.md` ; étude financière : `docs/etude-financiere/`.

### Comptes et sécurité

- Jeton JWT portant un **tampon de sécurité** vérifié à chaque requête (révocation des sessions au changement de mot de
  passe ou au rattachement d'un compte Google) ; mot de passe hashé avec `PasswordHasher` d'ASP.NET Identity.
- Vérification de l'email par lien signé (HMAC, 24 h, sans table).
- **Mot de passe oublié** : lien signé valable 1 h et à usage unique (la signature dépend du mot de passe actuel), porté
  après `#` pour ne jamais apparaître dans les journaux d'un serveur ; même réponse que le compte existe ou non, au
  plus 3 liens par heure et par adresse. **Changement de mot de passe** depuis le profil (mot de passe actuel exigé,
  verrouillage après 5 échecs) et **déconnexion de tous les appareils** : les deux révoquent les autres sessions.
- Mots de passe : 8 caractères minimum, refus des mots de passe courants, trop répétitifs ou égaux à l'email ou au
  prénom (ASVS 2.1.7, NIST 800-63B) ; hachage PBKDF2 mis à niveau automatiquement à la connexion.
- Limitation de débit par utilisateur et par IP (message de refus traduit, délai dans `Retry-After`) ; anti-robot
  optionnel (Turnstile) pour la démo.
- Démo : l'adresse IP n'est jamais stockée, seulement une empreinte HMAC purgée le lendemain.
- En-têtes de sécurité HTTP sur **toutes** les réponses, erreurs comprises (`SecurityHeadersMiddleware` : CSP stricte,
  `frame-ancestors 'none'`, `nosniff`, CORP, HSTS un an) ; réponses de l'API jamais mises en cache (`no-store`) ;
  erreur imprévue : réponse JSON neutre, sans détail interne ; corps de requête limité à 1 Mo (une requête refusée
  ainsi garde son code, 413 ou 400, et n'est pas journalisée comme une panne) ; expressions régulières bornées dans
  le temps.
- Vérifié par des tests : chaque route de l'API exige une session sauf une liste publique explicite, accès aux données
  d'un autre compte impossible, jetons falsifiés refusés, aucun fichier du serveur lisible (tests de bout en bout
  contre le vrai serveur). Workflow « Sécurité » : CodeQL, dépendances vulnérables, secrets dans l'historique.

### Apprentissage

- **Niveaux CECRL** (A1 à C1) : longueur des phrases, vocabulaire, exigence des corrections et silence attendu avant la
  réponse s'adaptent au niveau.
- **Répétition espacée** : le carnet de mots suit la méthode de Leitner (5 boîtes).
- **Redire la bonne version** : chaque correction propose de répéter la phrase corrigée au micro, avec un score mot à mot
  (pour une phrase dite dans une autre langue : sa version dans la langue apprise).
- **Préparation au TOEIC Listening & Reading** (détails dans [docs/toeic/conception.md](docs/toeic/conception.md),
  sources dans [docs/toeic/recherche.md](docs/toeic/recherche.md)) : modes séparés et toujours signalés (apprendre,
  s'entraîner, revoir ses erreurs, s'évaluer, examen blanc, statistiques) ; maîtrise par partie et par notion mise à
  jour à chaque réponse ; erreurs revues à 1, 3, 7, 14 puis 30 jours ; plan du jour selon l'objectif, la date
  d'examen et le temps disponible. Une page = un objectif : l'accueil n'affiche que quatre espaces, chacun avec un
  repère tiré des vraies données et un simple lien de retour. Profil : niveau, objectif, dernier test, progression
  (estimation face à l'objectif, tendance, 7 parties), historique des tests, réglages, statistiques détaillées
  repliées. Apprendre : les 7 parties, chacune en parcours (comprendre la partie, ses leçons dans l'ordre,
  application), et des leçons en cinq étapes affichées une à une (comprendre, méthodologie, stratégies, exemple guidé,
  application) ; une grammaire en 9 thèmes et 37 fiches (règle, tableaux, exemples traduits, erreurs fréquentes, repère
  TOEIC, trois questions corrigées aussitôt), reliée aux leçons et à l'entraînement par notion. Pratiquer : séance recommandée en un clic, puis par partie : notion facultative, difficulté (adaptée,
  facile, moyenne, difficile), nombre de questions, chrono au Reading ; erreurs à revoir et erreurs récurrentes.
  Se tester : examen blanc complet, test ciblé sur une ou plusieurs parties (chronométré, analyse par partie, sans
  estimation de score) et mini-examen, chacun avec son écran de lancement. Les anciennes adresses (`/toeic/niveau`,
  `/toeic/parcours`, `/toeic/entrainement`, `/toeic/revision`, `/toeic/examens`, `/toeic/statistiques`) mènent au
  nouvel espace correspondant.

### Interface

- **Indicateurs fidèles aux états réels** : chargements propres à chaque opération (l'encre qui s'écrit pendant que le
  partenaire répond, les répliques qui s'enchaînent à l'ouverture d'une scène, le stylo rouge qui relit pendant
  l'analyse, une scène animée dans l'univers de chaque jeu), plutôt qu'une barre générique.
- **Écran d'appel en duo** : chaque interlocuteur a son identité (moutarde pour le partenaire, vert pour l'apprenant),
  un bandeau désigne celui qui a la parole, le fil de l'appel garde ce qui a été dit et l'état de chaque correction.
- **Thèmes clair et sombre**, mouvements réduits respectés (`prefers-reduced-motion`), mise en page adaptée au mobile.
- **Trois langues d'interface** (français, anglais, arabe avec écriture de droite à gauche).
- **Identité** : la salle de répétition. Papier crème et encre (thème clair), scène sous projecteur (thème sombre) ;
  conversations mises en page comme un script, corrections annotées en marge, carnet de mots en fiches bristol, bilan
  présenté comme une critique de journal. Typographies auto-hébergées : Fraunces (titres, répliques), Atkinson
  Hyperlegible (texte), IBM Plex Mono (indications de régie), Caveat (annotations au stylo).

### Tests

- **API** (`tests/CoachLangues.Api.Tests`, xUnit) : l'API réelle en mémoire, une base PostgreSQL neuve par classe de
  tests (Testcontainers) et de **faux fournisseurs** à la place des vrais (faux coach, faux Gemini Live, faux moteurs
  du pipeline) : gratuits, sans clé, sans aucune requête sortante, réponses identiques à chaque fois.
- **Front** (Karma, Jasmine, Chrome sans interface) : protections des pages, jeton, corrections surlignées, jeux,
  conversion audio, **modèle de tour de parole de l'appel** (horloge simulée), relais de la voix du serveur, bilan,
  pages légales.
- **De bout en bout** (`web/e2e`, Playwright dans Chrome, contre l'API locale qui sert le site compilé) : chaque page
  en thème clair et sombre, sur ordinateur, tablette et téléphone, avec contrôle WCAG 2.2 A/AA (axe-core), absence de
  débordement horizontal, d'erreur JavaScript, de violation de CSP et de requête en échec ; parcours du compte
  (inscription, connexion, changement de mot de passe, déconnexion partout, réinitialisation, suppression) ; scène
  simulée (aucun appel d'IA) ; contrôles de sécurité contre le vrai serveur Kestrel (en-têtes, jetons falsifiés,
  taille des requêtes, CORS, lecture de fichiers du serveur).
- **Charge** (`perf/`, k6) : capacité d'une instance palier par palier et usage mêlé, dans les conditions de l'offre
  gratuite de Render ; résultats dans [perf/README.md](perf/README.md).
- **CI** (`.github/workflows/ci.yml`) : compilation et tests de l'API et du front, puis tests de bout en bout, à chaque
  push et pull request ; `security.yml` : CodeQL (C#, TypeScript), dépendances vulnérables (NuGet, npm livrés) et
  secrets dans l'historique (gitleaks), aussi chaque semaine.

---

## Fonctionnalités en détail

- **Scènes** : thèmes de conversation affichés au-dessus du chat, corrections expliquées dans la langue maternelle,
  mots nouveaux relevés automatiquement, niveau modifiable à tout moment.
- **Critique de fin de scène** : score, points forts, erreurs récurrentes, conseil et mots appris.
- **Appel en direct** : bouton « Appeler » dans une scène. Le partenaire parle en premier, ne peut pas être interrompu
  et ne corrige pas à voix haute ; chaque échange est ajouté au script avec ses corrections au stylo rouge. Seule la
  transcription est conservée. 10 min au plus par appel (`Calls:MaxSecondsPerCall`), payé par tranche de 10 s
  (2 crédits par défaut) ; si le solde ou le plafond du site est atteint, l'appel se termine (motif « credits »).
- **Crédits du jour** : `Credits:FreeDaily` (60 par défaut dans le code, 40 sur la démo en ligne via `deploy/cloudrun/settings.yaml`),
  `Credits:DemoDaily` (20), plafond du site `Credits:GlobalDaily` (450), sous-plafond démo `Credits:DemoGlobalDaily`
  (150 ; 0 = sans sous-plafond). Coût réglable par action (`Credits:Costs:scene_start`, `scene_message`,
  `scene_summary`, `game_start`, `game_turn`, `transcribe`, `tts`, `call_10s`, `call_correction`) ; un crédit ≈ une
  requête. Les corrections pendant un appel sont payées comme les autres (sans crédit, la réplique reste sans
  correction) ; la critique de fin n'est jamais refusée faute de crédits personnels, mais reste soumise aux plafonds
  du site. Le solde est visible en permanence dans la barre de navigation.
- **Jeux** (7) : messagerie, qui suis-je, fais-moi deviner, l'interprète, détective des fautes, répète après moi
  (*shadowing*), histoire à deux voix.
- **Mon vocabulaire** : liste des mots et révision en cartes par répétition espacée.
- **Mon oral** : défi du jour et évolution des statistiques d'appel (temps de parole, débit, hésitations).
- **Voix** : dictée au micro (le texte reconnu se place dans le champ pour être relu avant l'envoi), lecture des
  réponses et prononciation des mots, à un débit adapté au niveau. La dictée utilise la reconnaissance vocale du
  navigateur quand elle existe (Chrome, Edge, Safari ; l'audio est alors transcrit par Google, Microsoft ou Apple) ;
  sinon, la voix est transcrite par l'API (`POST /api/speech/transcribe`) : Whisper via Groq en principal, Gemini en
  secours, dans la langue réellement parlée (`otherLanguage` vaut vrai quand ce n'est pas la langue apprise). La lecture
  utilise une voix naturelle générée par l'API (`POST /api/speech/speak`) ; les phrases déjà lues sont gratuites, les
  nouvelles coûtent 1 crédit toutes les 3 ; sans crédit ou en cas de panne, le navigateur lit cette phrase avec sa
  propre voix.
- **Offre gratuite** : tout passe par les crédits du jour ; une conversation compte au plus
  `Plans:MaxMessagesPerSession` messages (40).
- **TOEIC L&R** (`/toeic`, pour les apprenants d'anglais) : contenu original écrit à la main (`api/Content/Toeic` :
  18 leçons, 177 questions d'entraînement, un test de positionnement de 34 questions, 2 examens blancs de
  200 questions au format officiel), jamais de matériel ETS. Chaque question a sa consigne, ses options, la bonne
  réponse, l'explication, la raison de chaque option fausse, la notion, la difficulté et un conseil. Écoute en
  plusieurs accents (US, GB, AU) : chaque passage est synthétisé une fois pour tout le site, gardé en base et en
  mémoire ; sans voix du serveur, le navigateur lit le passage ; sans voix anglaise non plus, un message clair permet
  de réessayer ou de passer. La transcription n'apparaît qu'après la réponse (sauf exemple guidé d'une leçon). Examen
  blanc : écoute cadencée jouée une fois, Reading de 75 min chronométré par le serveur, palette des questions,
  questions marquées, remise confirmée, correction détaillée et estimation par section. Comme le jour J, une voix fixe
  de surveillant annonce le Listening puis chaque partie (annonce qu'on peut passer) et chaque partie du Reading
  commence par sa consigne imprimée ; ces consignes sont écrites pour l'application (le texte officiel d'ETS est
  protégé). Les illustrations de la page « L'examen » sont dessinées pour l'application : les photos sont interdites en
  salle et les documents d'ETS sont protégés. L'estimation est une
  fourchette indicative : ETS ne publie pas sa table de conversion. Questions neuves sur demande (`exam_generate`,
  2 crédits) : écrites par le modèle, vérifiées à l'aveugle par un second appel, puis marquées « générée par IA » et
  réutilisées par tous ; tout le reste (correction, score, révision, plan) se calcule sans IA. Endpoints sous
  `/api/exams/toeic` : tableau de bord, profil (objectif, niveau déclaré, ancien score), parcours, leçons, séances
  (`attempts` : réponses, Reading, remise, résultat), annonces (`directions`), audio et génération.
- **Compte** : mot de passe oublié (lien par email, `/mot-de-passe-oublie` puis `/nouveau-mot-de-passe`), changement
  du mot de passe et déconnexion de tous les appareils depuis le profil ; un compte créé avec Google peut recevoir
  un lien pour choisir un mot de passe. Endpoints : `POST /api/auth/forgot-password`, `POST /api/auth/reset-password`,
  `POST /api/profile/password`, `POST /api/profile/logout-everywhere`.

## Lancer en local

Prérequis : SDK .NET 10, Node.js 22 et Docker.

1. **Clés API**, stockées hors du code (`dotnet user-secrets`, jamais dans le dépôt) :
   ```powershell
   cd api
   dotnet user-secrets set "Gemini:ApiKey" "<ta clé>"            # aistudio.google.com → « Get API key »
   dotnet user-secrets set "Jwt:Key" "<chaîne aléatoire d'au moins 32 caractères>"
   ```
   Facultatif, pour l'appel en pipeline et ses relais : `Speech:WhisperApiKey` et `Groq:ApiKey` (Groq),
   `GoogleTts:ApiKey` (Google Cloud Text-to-Speech). Pour utiliser Claude : `"Ai:Provider": "claude"` dans
   `appsettings.json` et `Anthropic:ApiKey`.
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
dotnet test                          # API : 341 tests sur un PostgreSQL jetable (Docker doit être démarré)
cd web; npm run test:ci              # Front : 97 tests dans Chrome sans interface
cd web; npm run e2e                  # Bout en bout : 156 tests sur 3 formats d’écran (API locale démarrée, voir docs/exploitation.md)
```

## Structure

```
api/
  Controllers/      Auth (mot de passe, Google, démo), Profile, Scenarios, Sessions (conversation + critique), Vocabulary,
                    Games (7 jeux), Calls (ticket + WebSocket), Speech (dictée, voix), Speaking (statistiques d'oral),
                    Credits, Legal, Toeic (préparation à l'examen)
  Content/Toeic/    contenu TOEIC original (leçons, questions, test de positionnement, examens blancs), embarqué dans l'API
  Data/             Entités EF, DbContext, scénarios de départ, migrations
  Services/         ICoachAiService + CoachPrompt, GeminiCoachService, ClaudeCoachService, Corrections, LanguageGuard,
                    Credits (crédits et plafonds), DemoGuard, Games/WordGames/Voicemail/GamePool,
                    SpeechTranscriber, SpeechSynthesizer, AiUsageLog, Email (Brevo), LoginGuard, Privacy, TokenService,
                    PasswordReset (lien de réinitialisation, politique de mots de passe)
  Services/Live/    Appels vocaux : CallRelay (relais navigateur ⇄ moteur vocal), GeminiLiveClient, PipelineVoiceClient
                    (transcription → modèle en flux → voix en flux), CallGuard (un appel à la fois), CallTicketService
  Services/Providers/  Fournisseurs et relais : ProviderSettings, QuotaGuard, GroqCoachService, SpeechToText, TextToSpeech
  Services/Exams/   TOEIC : ToeicExam (format, parties, estimation), ToeicCatalog + ItemValidator (contenu vérifié au
                    démarrage), ExamSessions (séances, correction, chrono), ExamLearning (maîtrise, révision espacée),
                    ExamInsights (tableau de bord, plan), ExamAudio (voix multi-accents en cache), ItemGenerator
web/src/app/
  core/             AuthService, ApiService, intercepteur JWT, guards, crédits, appel (call.ts : audio et tour de parole),
                    loaders contextuels, voix, corrections, i18n (fr, en, ar)
  pages/            accueil, login, mot de passe oublié / nouveau, onboarding, scènes + écran d'appel, jeux, oral,
                    carnet, compte, pages légales, page 404
  toeic/            module TOEIC : accueil (quatre espaces), profil (niveau, objectif, historique, statistiques),
                    apprendre (parties et leçons en étapes, grammaire), le format de l'examen (guide illustré), pratiquer
                    (révision comprise), se tester (examen blanc, test ciblé, mini-examen), séance (annonces, écoute
                    cadencée, chrono, palette), bilan, lecture audio, illustrations
web/e2e/            tests de bout en bout (Playwright) : pages, accessibilité, parcours, sécurité
tests/CoachLangues.Api.Tests/   tests d'intégration de l'API
perf/               tests de charge (k6) et résultats
scripts/            sauvegarde et restauration de la base (PowerShell + Docker)
docs/               exploitation (sauvegardes, e2e, charge), audit des coûts d'IA, étude financière, recherche vocale,
                    TOEIC (recherche et conception)
```

## Configuration (`api/appsettings.json`)

- `Ai:Provider` — `gemini` (défaut) ou `claude` ; `Gemini:Model` (défaut `gemini-3.5-flash-lite`), `Gemini:LiveModel`,
  `Anthropic:Model` / `Anthropic:Effort`
- `Providers:Call:Use` — `gemini-live` (production) ou `pipeline` (développement) ; `Providers:Stt`, `Providers:Tts`,
  `Providers:Chat` — moteur principal et relais (`Use`, `Fallback`) ; `Providers:Accounts:<compte>` — offre (`Tier`)
  et plafonds (`Limits:Daily|Monthly:Requests|Tokens|AudioSeconds|Characters`). Voix : `google-tts` puis `gemini-tts`
  par défaut ; `Providers:Tts:Use = none` coupe toute voix du serveur (le navigateur lit avec la sienne)
- `Calls:MaxSecondsPerCall` (600), `Calls:LeaseSeconds` (30), `Calls:HistoryMessages` (8), `Calls:MinWordsToCorrect` (3),
  `Calls:CorrectionWaitSeconds` (8) ; pipeline : `Calls:Pipeline:MinRms` (650), `MinSpeechMs` (250),
  `MaxUtteranceMs` (30 000), `EarlyMs` (400), `HearHedgeMs` (1 200), `TextHedgeMs` (1 000)
- `GoogleTts:Voices:<langue>` — voix Google par langue (ex. `en-US-Chirp3-HD-Aoede`)
- `Credits:*` — voir « Crédits du jour » ; `Plans:Unlimited` (false, aucun plafond par utilisateur en développement),
  `Plans:MaxMessagesPerSession` (40)
- `Demo:Enabled` (false), `Demo:MaxPerIpPerDay` (3, 0 = sans limite), `Demo:LifetimeHours` (24)
- `Captcha:Provider` (vide = désactivé ; `turnstile`) et `Captcha:SecretKey` — vérification anti-robot avant de créer
  une démo (le navigateur envoie alors `captchaToken` à `POST /api/auth/demo` ; widget à ajouter côté front)
- `Speech:WhisperApiKey`, `Speech:WhisperBaseUrl` (`https://api.groq.com/openai/v1/`), `Speech:WhisperModel`
  (`whisper-large-v3-turbo`) — transcription

> Offres gratuites des fournisseurs d'IA : elles peuvent utiliser les conversations pour améliorer leurs produits, et
> leurs quotas sont limités. Elles ne servent qu'aux essais avec des données non sensibles ; avant d'ouvrir l'app au
> public, passer sur les offres payantes (et le mentionner dans la politique de confidentialité / RGPD).

## Conformité (RGPD, LCEN, règlement IA)

- Pages publiques : `/confidentialite`, `/conditions`, `/mentions-legales`, liées dans le pied de page de chaque écran.
- Inscription : acceptation des conditions obligatoire (date et version enregistrées), 15 ans minimum.
- Vérification de l'email : à l'inscription par mot de passe, un lien signé (HMAC, 24 h, lié à l'adresse du compte,
  sans table) est envoyé par Brevo ; il ouvre `/verifier-email` et passe `Users.EmailVerified` à vrai. Renvoi depuis le
  profil (3 par heure). Un échec d'envoi ne bloque pas l'inscription. Sans `Brevo__ApiKey`, rien ne part (en
  développement, l'email s'affiche dans le journal de l'API).
- Connexion Google sur un compte inscrit par mot de passe dont l'email n'a pas été vérifié : le mot de passe est
  effacé au rattachement (quelqu'un a pu s'inscrire avec l'email d'un autre) et les sessions déjà ouvertes sont
  révoquées (tampon de sécurité `Users.SecurityStamp`).
- Mon compte (`/compte`) : téléchargement de toutes ses données (JSON) et suppression définitive du compte.
- Conservation : comptes inactifs depuis 2 ans supprimés automatiquement (`Privacy:InactiveAccountDays`).
- Mention « Partenaire IA » dans les scènes et les appels.
- Identité de l'éditeur et de l'hébergeur : à renseigner **sur le serveur** (jamais dans le dépôt), par exemple
  `Legal__PublisherName`, `Legal__PublisherStatus`, `Legal__PublisherAddress`, `Legal__Siret`, `Legal__ContactEmail`,
  `Legal__PublicationDirector`, `Legal__HostName`, `Legal__HostAddress`, `Legal__HostPhone`, `Legal__HostCountry`.
  Les champs vides s'affichent « [à renseigner] ».

## Mise en ligne (démo publique)

Adresse : **https://replique.web.app**

- `Dockerfile` : une seule image, l'API sert aussi le site Angular.
- **Google Cloud Run** (`europe-west1`, Belgique) : le service `replique`, mis en veille sans visite et relancé en
  quelques secondes ; 1 processeur, 512 Mo, au plus 2 instances, requêtes jusqu'à 60 min (appels vocaux).
- **Firebase Hosting** (`deploy/cloudrun/firebase.json`) : donne l'adresse courte `replique.web.app` et relaie tout vers
  Cloud Run. Firebase ne relaie pas les WebSocket : l'API renvoie avec le ticket d'appel l'adresse directe du service
  (`App__CallSocketUrl`, autorisée dans la CSP), où le navigateur ouvre l'appel. Derrière ces deux relais,
  `ReverseProxy__ForwardLimit=2` pour lire la vraie IP du client.
- Réglages publics : `deploy/cloudrun/settings.yaml`. Déploiement complet (image, Cloud Run, Firebase) :
  `.\deploy\cloudrun\deploy.ps1 -Secrets C:\chemin\vers\secrets.yaml`.
- Base PostgreSQL hébergée (Neon) : `ConnectionStrings__Default` accepte aussi une URL `postgresql://…`.
- Secrets, dans un fichier hors du dépôt : `ConnectionStrings__Default`, `Jwt__Key`, `Gemini__ApiKey`,
  `Speech__WhisperApiKey`, `GoogleTts__ApiKey` (voix naturelle ; sans elle, la voix Gemini gratuite s'arrête après
  10 phrases par jour), `Legal__ContactEmail`, `Brevo__ApiKey` et `Email__From` (adresse d'expéditeur validée dans
  Brevo).
- `App__PublicUrl` (adresse publique du site) sert à construire les liens envoyés par email. La connexion Google exige
  cette même adresse dans les « Origines JavaScript autorisées » du client OAuth.
- Bouton « Essayer la démo » (`Demo__Enabled`) : compte temporaire avec `Credits__DemoDaily` crédits par jour, effacé
  après 24 h ; au plus `Demo__MaxPerIpPerDay` démos par connexion et par jour.
- `render.yaml` : ancienne configuration Render (offre gratuite, veille après 15 min et réveil d'environ une minute).

## Montée en charge (plusieurs utilisateurs, plusieurs serveurs)

- **API sans état** : authentification par jeton JWT, aucune session en mémoire → on peut lancer plusieurs instances
  derrière un équilibreur de charge (même `Jwt:Key` partout). Seul l'appel en cours vit sur une instance (WebSocket),
  et le bail en base empêche d'en ouvrir un second ailleurs.
- **PostgreSQL** : clés étrangères et contraintes de validation en base. Chaque instance ouvre au plus
  `Database:MaxPoolSize` connexions (30 par défaut) : garder *nombre d'instances × MaxPoolSize* sous `max_connections`
  (100 par défaut), ou passer par un pooler (PgBouncer, pooler de l'hébergeur) au-delà de 3 instances. Nouvelles
  tentatives automatiques sur erreur passagère, migrations appliquées au démarrage avec verrou.
- **Limitation de débit** : 20 actions coûteuses par minute et par utilisateur, 10 tentatives de connexion par minute et
  par IP (`RateLimits:*`). Derrière un proxy : `ReverseProxy__Enabled=true` pour lire la vraie IP du client. Les
  compteurs sont propres à chaque instance.
- **Santé** : `GET /health` (vérifie la base) pour l'hébergeur ou l'équilibreur de charge.
- **Front** : fichiers statiques (`ng build`), à servir depuis un CDN.

Tests de charge k6 de l'image de production, détails dans [perf/README.md](perf/README.md) :
- **Offre gratuite de Render** (0,1 processeur) : ~24 lectures/s confortables (p95 < 200 ms), saturation vers
  36 lectures/s ; une connexion par mot de passe occupe ~0,5 s de l'instance ; réveil après veille ~15 s (image
  ReadyToRun) au lieu de ~25 s. De l'ordre d'une centaine d'utilisateurs actifs simultanés, pas des milliers.
- **1 processeur** : 720 lectures/s à p95 190 ms, 10 connexions/s à p95 93 ms, 0 erreur ; de l'ordre de 3 000
  utilisateurs actifs simultanés par instance (estimation à partir d'un modèle d'usage). Au-delà, plusieurs
  instances, et la base devient le goulot.

Mesures locales plus anciennes (PostgreSQL 16 dans Docker, poste de développement, processeur non bridé) :
- 2 instances démarrées en même temps sur une base vide : migrations appliquées une seule fois (verrou EF).
- 120 inscriptions simultanées sur 2 instances : 0 erreur.
- 6 000 lectures authentifiées, 100 clients, 2 instances : ~3 400 req/s, p99 74 ms, 0 erreur.

## Prochaines étapes

- Réponses des scènes écrites affichées au fur et à mesure (comme dans les appels)
- Widget anti-robot (Turnstile) côté front pour la démo, si `Captcha:Provider` est activé
- Paiement
