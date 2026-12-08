# Module TOEIC Listening & Reading : conception

S'appuie sur [recherche.md](recherche.md). Les règles d'examen viennent uniquement des documents ETS ; tout le reste est
un choix pédagogique de l'application, présenté comme tel.

## 1. Parcours pédagogique

```mermaid
flowchart LR
    A[Objectif<br/>score, date, minutes/jour] --> B[Diagnostic<br/>34 questions, ~22 min]
    B --> C[Bilan + plan personnalisé]
    C --> D[Parcours<br/>modules → chapitres → leçons]
    D --> E[Entraînement ciblé<br/>adaptatif, mixte, chronométré]
    E --> F[Révision<br/>erreurs + notions faibles]
    F --> D
    D --> G[Examen blanc<br/>200 questions ou mini-examen]
    G --> C
```

### Diagnostic

34 questions couvrant les 7 parties et les 3 niveaux de difficulté, chronométré comme l'examen (écoute une seule fois,
Reading en temps limité). Le bilan donne :

- une estimation indicative par section et au total (fourchette large : 34 questions seulement) ;
- les forces et les lacunes par **domaine** : compréhension orale, compréhension écrite, grammaire, vocabulaire ;
- la réussite par **partie** ;
- la **performance chronométrée** : temps moyen par question de Reading comparé au rythme conseillé ;
- un **plan** : parties prioritaires, ordre des leçons, séance type adaptée aux minutes par jour, jalons jusqu'à la date
  d'examen (mini-examens, examens blancs).

### Parcours : modules → chapitres → leçons

| Module | Chapitres (leçons) |
|---|---|
| 0. Méthode | Format et notation ; gérer son temps |
| 1. Listening | Part 1 (personnes / objets et passif) ; Part 2 (questions en Wh-, oui-non et choix, réponses indirectes) ; Part 3 (anticiper, idée générale et détails, intention et graphique) ; Part 4 (types d'exposés, détails et suite) |
| 2. Reading | Part 5 (formes de mots, verbes, connecteurs et prépositions, vocabulaire) ; Part 6 (cohérence du texte, phrase à insérer) ; Part 7 (repérer, inférer, textes multiples, messageries) |
| 3. Grammaire pour le TOEIC | Formes de mots, temps et voix, pronoms et relatifs, comparaisons, gérondif et infinitif — chacune reliée à la partie où elle sert |
| 4. Vocabulaire professionnel | Par contexte ETS : bureau et personnel, achats et finance, voyages et événements |

Chaque leçon a un **objectif précis** (« Choisir la bonne forme de mot en regardant ce qui entoure le blanc »), puis :

1. **Comprendre** : explication courte, format concerné, pièges.
2. **Stratégie** : 2 à 4 gestes concrets.
3. **Exemple guidé** : une question corrigée pas à pas ; pour l'écoute, la transcription est affichée (seul endroit où
   elle l'est avant la réponse).
4. **S'exercer** : questions progressives (facile → difficile), correction immédiate et détaillée.
5. **Vérifier** : 5 à 6 questions nouvelles, sans correction avant la fin ; ≥ 80 % = leçon maîtrisée.
6. **Recommandations** : leçon suivante, révision, ou reprise de la leçon.

## 2. Modes (toujours visibles)

| Mode | Couleur | Correction | Temps |
|---|---|---|---|
| Leçon | vert sauge | immédiate | libre |
| Entraînement | bleu | immédiate (ou à la fin en mode chronométré) | libre ou chronométré |
| Révision | moutarde | immédiate | libre |
| Diagnostic / Vérification | violet | à la fin | chronométré |
| Examen blanc | encre | à la fin | conditions d'examen |
| Statistiques | gris | — | — |

Un bandeau de mode (icône, nom, couleur) en haut de chaque séance, leçon et résultat dit ce que fait l'apprenant et
sur quoi (« Entraînement · Part 5 · Phrases à compléter ») ; sur les pages de choix, le titre (souligné de la couleur
de l'espace) et le lien de retour suffisent.

## 3. Choix clés

- **Contenu statique d'abord.** La banque de questions, les leçons et les examens blancs sont écrits à la main, en
  fichiers JSON versionnés avec le code, chargés au démarrage. Aucune interaction ordinaire ne dépend de l'IA ni ne
  coûte de crédit.
- **Réponses gardées par le serveur.** Le navigateur ne reçoit ni la bonne réponse ni la transcription avant d'avoir
  répondu (sauf exemple guidé). La correction est calculée côté serveur.
- **Audio** : chaque réplique est un segment synthétisé une seule fois (voix américaines, britanniques, australiennes,
  hommes et femmes), stocké en MP3 en base et partagé par tous. Sans voix du serveur, le navigateur lit avec ses voix.
  Le navigateur ne connaît que le nombre de segments et la voix de chacun ; il ne demande le texte d'un segment que
  pour le lire lui-même, quand le serveur n'a pas de voix (limite assumée : un apprenant averti peut alors le lire).
- **Estimation indicative** : conversion proportionnelle propre à l'application + marge selon le nombre de questions,
  toujours en fourchette, toujours « non officielle ». CECRL : seuils officiels d'ETS avec leur mise en garde.
- **Maîtrise adaptative** : modèle de type Elo par partie et par notion (difficulté des questions 1 à 3) ; la maîtrise
  affichée est la probabilité de réussir une question de difficulté moyenne.
- **Révision espacée** : chaque question ratée entre en boîte 1 (Leitner : 1, 3, 7, 14, 30 jours) ; une révision mêle
  les parties (entrelacement) et ajoute des questions neuves sur les notions les plus faibles.
- **Génération IA limitée et vérifiée** : seulement quand l'apprenant demande des questions neuves et qu'il n'en reste
  plus d'inédites dans la banque ; payée en crédits ; vérifiée par le code puis par une résolution à l'aveugle ; gardée
  dans une réserve partagée, jamais reproposée au même apprenant ; toujours marquée « générée par IA ».
- **Prêt pour d'autres examens, sans plus** : les tables portent une colonne `Exam` (« toeic ») et la définition de
  l'examen (sections, parties, temps, notation) est isolée. Pas de moteur générique tant qu'un deuxième examen
  n'existe pas.

## 4. Architecture

```mermaid
flowchart TB
    subgraph Contenu statique (api/Content/Toeic, JSON embarqué)
      C1[course.json<br/>modules, chapitres, leçons]
      C5[grammar-NN-*.json<br/>thèmes et fiches de grammaire]
      C2[items-*.json<br/>questions par partie et réserve]
      C3[forms.json<br/>diagnostic, examens blancs]
    end
    subgraph Services (api/Services/Exams)
      D[ToeicExam<br/>définition officielle, notation]
      K[ToeicCatalog<br/>chargement + validation]
      V[ItemValidator<br/>format, cohérence, doublons]
      S[ExamSessionService<br/>tentatives, correction, chrono]
      M[MasteryService<br/>Elo, révision espacée]
      P[PlanService<br/>diagnostic, plan, recommandations]
      A[ExamAudio<br/>segments, voix, MP3 en cache]
      G[ItemGenerator<br/>IA + validation + réserve]
    end
    C1 & C2 & C3 --> K --> V
    C5 --> K
    K --> S --> M --> P
    K --> A
    G --> V
    S --> DB[(PostgreSQL)]
```

### Données (nouvelles tables)

| Table | Rôle |
|---|---|
| `ExamProfiles` | (utilisateur, examen) : score visé, date d'examen, minutes par jour, date du diagnostic. |
| `ExamAttempts` | Une séance : type (diagnostic, leçon, vérification, entraînement, révision, mini-examen, examen blanc), référence, liste ordonnée des questions, état (section, échéance), résultat. |
| `ExamAnswers` | Une ligne par question répondue : choix, juste ou non, temps, partie, notion, difficulté, marquage. Base de toutes les statistiques. |
| `ExamMasteries` | Maîtrise par partie et par notion (θ d'Elo, nombre de réponses, prochaine révision de la notion). |
| `ExamReviews` | Révision espacée de chaque question ratée (boîte, prochaine date, échecs). |
| `ExamGeneratedItems` | Réserve partagée des questions générées et validées (rapport de validation, statistiques). |
| `ExamAudioClips` | Audio MP3 de chaque segment (clé = voix + texte), jamais évincé : contenu statique. |

Tout est supprimé avec le compte (cascade) et inclus dans l'export RGPD.

### API (`/api/exams/toeic`)

| Méthode | Route | Rôle |
|---|---|---|
| GET | `overview` | Tableau de bord : profil, estimation, maîtrise par partie, tendance, temps moyen, erreurs récurrentes, priorités, plan du jour. |
| PUT | `profile` | Score visé, date, minutes par jour, niveau du CECRL déclaré (A1 à C1, ou aucun) et dernier score TOEIC connu. |
| GET | `directions` | Annonces d'examen : 0 début du Listening, 1 à 7 les parties (lues au Listening, imprimées au Reading), 8 fin du Listening, 9 et 10 début du Reading avec ou sans chrono. Textes originaux : la consigne officielle d'ETS est protégée. |
| GET | `course` / `lessons/{id}` | Parcours avec l'état de chaque leçon ; contenu d'une leçon. |
| GET | `grammar` / `grammar/{id}` | Sommaire de la grammaire par thème ; une fiche avec ses voisines (404 « Fiche introuvable. »). |
| GET | `mocks` | Examens blancs et leur état. |
| POST | `attempts` | Démarre une séance (type, référence, partie, notions, chronométrée, questions neuves, difficulté 1 à 3 pour l'entraînement). Mini-examen avec `ref = parts:2,5` : test ciblé sur ces parties (chronométré par défaut, sans estimation de score ; référence invalide → 400 « Test inconnu. »). |
| GET | `attempts/{id}` | Reprise : questions sans réponse ni transcription, réponses déjà données, temps restant. |
| PUT | `attempts/{id}/answers` | Enregistre une réponse (et le marquage) ; en mode formatif, renvoie la correction. |
| POST | `attempts/{id}/reading` | Démarre le chrono du Reading (examen blanc). |
| POST | `attempts/{id}/submit` | Termine : note, maîtrise, révisions ; renvoie le résultat. |
| GET | `attempts/{id}/result` | Correction détaillée et analyse. |
| GET | `audio/{item}/{segment}` | Audio d'un segment (MP3) ; 503 → voix du navigateur. |
| GET | `audio/{item}/{segment}/text` | Texte d'un segment, seulement pour la voix du navigateur quand le serveur n'a pas de voix. |
| GET | `audio/directions/{n}` | Annonce parlée n° n (voix fixe du surveillant) ; 404 pour une consigne seulement imprimée. |

### Écrans (`/toeic`)

Une page = un objectif. L'accueil TOEIC ne montre que quatre espaces ; chacun a son écran, sa couleur et un simple lien
de retour (pas de seconde barre d'onglets). On choisit d'abord, les réglages viennent ensuite (divulgation
progressive).

- **Accueil** (`/toeic`) : la séance à reprendre s'il y en a une, puis quatre cartes : Profil, Apprendre, Pratiquer,
  Se tester, chacune avec un seul repère tiré des vraies données (niveau et objectif, leçons maîtrisées, partie à
  travailler d'abord, dernier examen). Au premier passage, la carte Profil est mise en avant (« Commence ici »).
- **Profil** (`/toeic/profil`) : niveau actuel, score visé (jours restants), dernier test ; progression (estimation
  face à l'objectif, tendance, maîtrise des 7 parties) ; historique des tests (positionnement, mini-examens, examens
  blancs) ; objectif et réglages (score, date, temps par jour, « Je connais déjà mon niveau » replié : niveau du CECRL,
  repères d'ETS indicatifs, ancien score) ; repasser le test de positionnement ; statistiques détaillées repliées
  (temps de lecture, compétences par domaine, chacune liée à l'entraînement ciblé). `?declarer` ouvre le formulaire.
  Le test de positionnement a son écran de lancement (`/toeic/diagnostic`).
- **Apprendre** (`/toeic/apprendre`) : la leçon à reprendre, les 7 parties groupées Listening / Reading (illustration,
  ce qu'on y fait, leçons maîtrisées), la grammaire et le vocabulaire (un lien par thème), puis la méthode d'examen
  (format de l'examen, gestion du temps).
- **Une partie** (`/toeic/apprendre/:n`) : un parcours vertical : 1. Comprendre la partie (un paragraphe qui dit ce qu'on
  y voit, ce qu'on y fait et combien de questions ; déplié tant que rien n'est commencé), puis chaque leçon avec son état, son
  objectif et un seul bouton sur l'étape en cours, enfin « Application » : s'entraîner sur toute la partie ou passer un
  test chronométré de cette partie. Partie précédente / suivante en bas.
- **Leçon** (`/toeic/lecon/:id`) : une étape à la fois : Comprendre → Méthodologie → Stratégies (pièges, vocabulaire)
  → Exemple guidé → Application (exercices corrigés aussitôt, puis vérification des acquis). Barre d'étapes cliquable,
  « Précédent » / « Suivant : … », leçon suivante à la fin. Les blocs de la leçon sont rangés par étape (texte,
  stratégie, pièges et glossaire, exemple) ; une étape sans contenu n'est pas affichée. Ancrages `#strategy`,
  `#practice`, `#check` conservés. L'étape Comprendre liste les fiches de grammaire qui détaillent les règles de la
  leçon.
- **Grammaire** (`/toeic/grammaire`, `/toeic/grammaire/:id`) : 37 fiches rangées en 9 thèmes (temps, voix passive et
  modaux, phrase, nature des mots, verbe + -ing / to, pronoms et déterminants, comparaison, mots de liaison et
  prépositions, pièges de vocabulaire), avec une recherche tolérante (accents, terminaisons). Une fiche : la règle par
  parties (texte, points, tableau, exemples anglais traduits), les erreurs fréquentes (faux / juste et pourquoi), le
  repère « Au TOEIC », trois questions corrigées aussitôt, l'entraînement sur la notion (`/toeic/pratiquer?ref=skill:…`),
  les leçons liées et la fiche précédente / suivante. Accès depuis Apprendre (un lien par thème), les Parts 5 et 6 et
  les leçons.
- **Le format de l'examen** (`/toeic/examen`) : chiffres clés, déroulé minuté, les 7 parties dépliables, jour J,
  résultats, FAQ, sources ETS ; chaque partie mène à son parcours dans Apprendre.
- **Pratiquer** (`/toeic/pratiquer`) : « Recommandé pour toi » démarre en un clic (partie la plus faible, choix du
  serveur) ; les erreurs à revoir quand il y en a ; les 7 parties (maîtrise) ; les erreurs récurrentes (notions les
  plus manquées, chacune avec « S'entraîner »). Choisir une partie (`?ref=part:N`) ouvre ses réglages : notion
  facultative, difficulté (adaptée, facile, moyenne, difficile), 5, 10 ou 20 questions, chrono au Reading ; le
  résumé et le bouton au bas du bloc ; lien vers la méthode de la partie ; génération de questions par IA repliée.
  `?ref=skill:x` et `?ref=review` présélectionnent.
- **Se tester** (`/toeic/se-tester`) : trois choix, chacun sur son écran de lancement (`?type=`) : l'examen blanc
  complet (`mock`, sujet, conditions, reprise), le test ciblé (`targeted`, une ou plusieurs parties, chronométré au
  rythme de l'examen ou non, correction et analyse à la fin, pas d'estimation de score) et le mini-examen (`mini`, les 7
  parties en format court, avec estimation). Puis les trois derniers résultats ; l'historique complet est dans le
  Profil. `?parts=5,6` présélectionne les parties d'un test ciblé.
- **Anciennes adresses** : `/toeic/niveau` et `/toeic/statistiques` → Profil, `/toeic/parcours` → Apprendre,
  `/toeic/entrainement` → Pratiquer (paramètres conservés), `/toeic/revision` → Pratiquer, erreurs à revoir choisies,
  `/toeic/examens` → Se tester (`?mini=1`, `?mock=` compris).
- **Séance** (leçon, entraînement, révision) : une question à la fois, correction immédiate détaillée.
- **Examen** (diagnostic, vérification, mini-examen, examen blanc) : chrono, palette des questions, marquage, navigation
  libre en Reading, écoute cadencée sans retour en Listening, confirmation de remise. Au diagnostic, au mini-examen et
  à l'examen blanc, une voix fixe annonce le Listening puis chaque partie (annonce affichée, qu'on peut passer ; sans
  voix, elle reste affichée jusqu'au clic) et la fin du Listening ; au Reading, la consigne de la section et de chaque
  partie est imprimée en tête, comme dans le livret. Un test ciblé n'annonce que ses parties (la consigne de section,
  qui décrit toutes les parties, est omise s'il ne les contient pas toutes). Quitter ramène à l'espace d'où vient la
  séance (la leçon, Pratiquer, Se tester ou le Profil).
- **Résultat** : retour vers l'espace d'origine (ou la leçon) ; estimation avec, juste dessous, « ce n'est pas un score officiel » (le pourquoi replié), CECRL,
  diagnostic, trois suggestions pour la suite (les autres repliées), détail par partie et par capacité replié,
  correction question par question.

## 5. Coût IA

| Poste | Coût |
|---|---|
| Leçons, entraînement sur la banque, révisions, examens blancs, statistiques, plan | aucun appel, aucun crédit |
| Audio des questions statiques | une synthèse par segment pour tout le site, puis gratuit ; plafond mensuel du compte de voix respecté |
| Questions neuves | seulement sur demande, quand la banque est épuisée pour ce réglage : 1 génération (modèle principal) + 1 résolution à l'aveugle (même modèle léger, sortie courte) ; servies ensuite à d'autres apprenants sans nouvel appel |
