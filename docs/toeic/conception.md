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
de l'intention) et le lien de retour vers « Mon parcours » suffisent.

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
| GET | `mocks` | Examens blancs et leur état. |
| POST | `attempts` | Démarre une séance (type, référence, partie, notions, chronométrée, questions neuves). |
| GET | `attempts/{id}` | Reprise : questions sans réponse ni transcription, réponses déjà données, temps restant. |
| PUT | `attempts/{id}/answers` | Enregistre une réponse (et le marquage) ; en mode formatif, renvoie la correction. |
| POST | `attempts/{id}/reading` | Démarre le chrono du Reading (examen blanc). |
| POST | `attempts/{id}/submit` | Termine : note, maîtrise, révisions ; renvoie le résultat. |
| GET | `attempts/{id}/result` | Correction détaillée et analyse. |
| GET | `audio/{item}/{segment}` | Audio d'un segment (MP3) ; 503 → voix du navigateur. |
| GET | `audio/{item}/{segment}/text` | Texte d'un segment, seulement pour la voix du navigateur quand le serveur n'a pas de voix. |
| GET | `audio/directions/{n}` | Annonce parlée n° n (voix fixe du surveillant) ; 404 pour une consigne seulement imprimée. |

### Écrans (`/toeic`)

Pas de seconde barre d'onglets : la barre principale de Réplique mène à « Mon parcours », qui ouvre trois intentions
(apprendre, pratiquer, se tester) ; chaque page a un simple lien de retour. Mon niveau, le format de l'examen et les
statistiques sont des espaces transversaux, accessibles depuis le tableau de bord (et entre eux), pas des onglets.

- **Mon parcours** (`/toeic`) : objectif et estimation sur une même échelle de 10 à 990 (niveau, jours restants, temps
  par jour, lien « Modifier ») ; au centre, la séance à reprendre ou, à défaut, la prochaine étape du plan (au premier
  passage : « Passer le test de positionnement » ou « Je connais mon niveau ») ; puis les trois intentions, chacune avec
  un repère tiré des vraies données (leçons maîtrisées, erreurs à revoir ou partie la plus faible, dernier examen) ;
  « Ensuite » : l'étape du plan suivante quand une séance attend.
- **Mon niveau** (`/toeic/niveau`) : niveau mesuré et estimation en tête s'ils existent, sinon le test de
  positionnement en action principale ; « Je connais déjà mon niveau » replié (niveau du CECRL avec ce qu'on sait faire
  et la fourchette TOEIC, repères minimaux d'ETS présentés comme indicatifs, ancien score) ; objectif (score, date,
  temps par jour, valeurs par défaut) résumé en une liste une fois enregistré, modifiable.
- **Le format de l'examen** (`/toeic/examen`) : chiffres clés, déroulé minuté (formalités, Listening au rythme de
  l'enregistrement, Reading avec la répartition conseillée 10 / 8 / 55 min présentée comme un repère), les 7 parties en
  lignes dépliables (ce qu'on a, ce qu'on fait, une astuce, illustration, lien pour s'entraîner), puis replis pour le
  jour J, l'après (résultats, relevé, validité, CECRL) et 12 questions fréquentes, et les sources ETS. Illustrations
  dessinées pour l'application (photos interdites en salle, documents ETS protégés).
- **Statistiques** : maîtrise des 7 parties, tendance, erreurs récurrentes, historique.
- **Apprendre** (`/toeic/parcours`) : la leçon à reprendre (ou la suivante) en tête, puis une bibliothèque par
  compétence et par partie : une étagère par module (progression), une ligne par leçon avec son état (à faire, en
  cours, maîtrisée), son meilleur score et sa durée.
- **Leçon** : étapes Comprendre → Stratégie → Exemple → S'exercer → Vérifier.
- **Pratiquer** (`/toeic/entrainement`) : un seul écran. À gauche, que travailler : la partie la plus faible (choix du
  serveur), les erreurs à revoir (quand il y en a), puis les 7 parties groupées Listening / Reading (numéro, nom, ce
  qu'on y fait, maîtrise). À droite, les réglages de la partie choisie : notion facultative (celles de la partie),
  nombre de questions, chrono au Reading, « Comment se passe la Part N ? » et options avancées repliés. Le
  récapitulatif (partie, notion, nombre, mode de correction) et le bouton restent visibles au bas de l'écran.
  `?ref=part:N`, `?ref=skill:x` et `?ref=review` présélectionnent ; l'ancienne adresse `/toeic/revision` y mène.
- **Se tester** (`/toeic/examens`) : l'examen blanc complet (format officiel) avec le choix du sujet, ses conditions
  avant de commencer et sa correction ; le mini-examen, signalé comme format court ; les derniers résultats. Le test
  de positionnement appartient à Mon niveau.
- **Séance** (leçon, entraînement, révision) : une question à la fois, correction immédiate détaillée.
- **Examen** (diagnostic, vérification, mini-examen, examen blanc) : chrono, palette des questions, marquage, navigation
  libre en Reading, écoute cadencée sans retour en Listening, confirmation de remise. Au diagnostic, au mini-examen et
  à l'examen blanc, une voix fixe annonce le Listening puis chaque partie (annonce affichée, qu'on peut passer ; sans
  voix, elle reste affichée jusqu'au clic) et la fin du Listening ; au Reading, la consigne de la section et de chaque
  partie est imprimée en tête, comme dans le livret.
- **Résultat** : estimation avec, juste dessous, « ce n'est pas un score officiel » (le pourquoi replié), CECRL,
  diagnostic, trois suggestions pour la suite (les autres repliées), détail par partie et par capacité replié,
  correction question par question.

## 5. Coût IA

| Poste | Coût |
|---|---|
| Leçons, entraînement sur la banque, révisions, examens blancs, statistiques, plan | aucun appel, aucun crédit |
| Audio des questions statiques | une synthèse par segment pour tout le site, puis gratuit ; plafond mensuel du compte de voix respecté |
| Questions neuves | seulement sur demande, quand la banque est épuisée pour ce réglage : 1 génération (modèle principal) + 1 résolution à l'aveugle (même modèle léger, sortie courte) ; servies ensuite à d'autres apprenants sans nouvel appel |
