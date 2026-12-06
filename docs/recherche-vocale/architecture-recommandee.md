# Architecture vocale recommandée

*6 décembre 2026. Les coûts viennent de [`simulations-financieres.md`](simulations-financieres.md), au profil prudent « autant l'un que l'autre », avec 1 € = 1,0801 $. Les tarifs et leurs sources sont dans [`comparaison-modeles.md`](comparaison-modeles.md). Les marques [officiel], [hypothèse], [estimation] et [conclusion] ont le même sens que dans le rapport.*

## Le seuil à respecter

Après TVA et Stripe, un abonné à 9,99 € laisse **7,86 €** par mois. Une fois retiré le coût IA hors appels (2,28 €, étude précédente), il reste **5,58 €** pour la voix [calcul].

| Usage réel | Coût maximal par heure, marge nulle | Coût maximal par heure, marge de 50 % |
|---|---:|---:|
| 30 min/jour | 0,372 € | 0,186 € |
| 1 h/jour | 0,186 € | 0,093 € |
| 2 h/jour | **0,093 €** | 0,046 € |

---

## Les trois architectures finalistes

### Architecture 1 : pipeline en ligne, de « Groq Whisper » à « Claude Haiku 5.5 », voix au choix (B6 ou B7)

**Fonctionnement :**

- Le navigateur détecte la fin de parole et envoie la phrase seule, en Opus.
- `CallRelay` l'envoie à la reconnaissance, puis appelle le partenaire en flux.
- La voix est générée phrase par phrase.
- La correction, en tâche de fond, reste **inchangée**.

**Fournisseurs et modèles exacts :**

| Rôle | Modèle | Prix [officiel] |
|---|---|---|
| Reconnaissance | Groq `whisper-large-v3-turbo` | 0,04 $/h, 10 s minimum par requête |
| Partenaire | Claude Haiku 5.5 (`claude-haiku-5-5`) | 0,10 / 0,50 $/M tokens |
| Correcteur | Gemini 3.5 Flash-Lite, l'actuel. Haiku 5.5 seulement si l'évaluation le valide. | 0,30 / 2,50 $/M tokens |
| Voix **B6** | Google Cloud TTS WaveNet | 4 $/M caractères |
| Voix **B7** | Mistral Voxtral Mini TTS 3 (préversion) | 13 $/M caractères |

*Dans le script, les corrections de B6, B7 et C1 sont comptées au prix de Haiku 5.5. **Si le correcteur actuel (Flash-Lite) est conservé, il faut ajouter +0,079 $ de l'heure** [calcul]. Les marges de l'abonné moyen deviennent alors 36 % pour B6 et 15 % pour B7, environ 33 % pour C1 à 1 000 abonnés. 2 h par jour coûtent 4,4 € de plus par mois. L'évaluation du correcteur sur Haiku vaut donc environ 11 points de marge.*

**Ce que coûte chaque version :**

| | B6 (WaveNet) | B7 (Voxtral) |
|---|---:|---:|
| Coût d'une heure | **0,145 $** (0,134 €) | **0,293 $** (0,271 €) |
| 2 h/jour pendant 30 jours | **8,07 €** | **16,26 €** |
| Marge, abonné moyen | **47 %** | 26 % |
| Marge, 1 h/jour | 19 % | −31 % |
| Marge, 2 h/jour | −30 % | −128 % |
| Part d'abonnés « 2 h tous les jours » supportable pour 30 % de marge | **25 %** | 2 % |

**Qualité et latence [estimation] :**

- Le partenaire, les consignes et les corrections restent les mêmes.
- Le modèle n'entend plus l'accent, puisqu'il travaille sur le texte.
- B6 a une voix claire mais datée. B7 a une voix récente et expressive.
- La latence est d'environ 0,9 à 1,6 s après la fin de parole, contre 0,5 à 0,8 s aujourd'hui.

**Intégration :** moyenne.

- **Éléments à ajouter :**
  - trois interfaces (`ISpeechToText`, `IPartnerModel`, `ITextToSpeech`) dans `api/Services/Live/` ;
  - un `PipelineCallRelay` à côté du `CallRelay` actuel ;
  - la détection de fin de parole dans `call.ts` ;
  - l'annulation d'une réponse en cours quand l'apprenant interrompt ;
  - l'encodage Opus.
- **Estimation [estimation] :** 2 à 3 semaines pour un développeur, tests compris.

| Avantages | Inconvénients | Risques |
|---|---|---|
| Aucune infrastructure à gérer | Plus de latence | Fautes « normalisées » par Whisper (à tester) |
| Rentable dès le premier abonné | Plus de pièces à surveiller : 3 fournisseurs | Voxtral TTS et Groq sont soumis à des préversions ou à des hausses de prix |
| Chaque brique est remplaçable | Plus de compréhension directe de l'accent | Arabe moins bien servi |

**Coût de migration :** le développement seul, sans engagement fournisseur. Gemini Live reste disponible en secours, derrière un réglage.

---

### Architecture 2 : hybride auto-hébergé (C1), Whisper et Chatterbox sur nos GPU, Haiku 5.5 par API

**Fonctionnement :** le même pipeline que l'architecture 1. Seules la reconnaissance et la voix changent : elles passent sur un service Python interne. faster-whisper `large-v3-turbo` et Chatterbox Multilingual, tous deux sous licence MIT, tournent sur des GPU Hetzner GEX45 loués au mois. Les pointes peuvent passer sur Runpod ou Modal.

**Fournisseurs et modèles exacts :**

| Rôle | Choix | Prix [officiel] |
|---|---|---|
| GPU | Hetzner GEX45, RTX PRO 4000 Blackwell, 24 Go | 214 €/mois, 209 € de mise en service |
| Reconnaissance | faster-whisper `large-v3-turbo` | sur nos GPU |
| Voix | Chatterbox Multilingual (23 langues, dont nos 5) | sur nos GPU |
| Partenaire | Claude Haiku 5.5 | 0,10 / 0,50 $/M tokens |
| Correcteur | inchangé | — |

**Ce que ça coûte :**

- **Une heure, à 1 000 abonnés :** **0,168 $** (0,156 € tout compris), dont **0,10 €** de GPU et de maintenance.
- **Une heure selon le volume :**

| Abonnés | Coût d'une heure |
|---:|---:|
| 100 | 0,72 € |
| 500 | 0,22 € |
| 5 000 | 0,11 € |
| 10 000 | 0,106 € |

- **2 h/jour pendant 30 jours :** **9,35 €** à 1 000 abonnés.
- **Marge selon la taille :**

| Abonnés | Marge |
|---:|---:|
| 100 | −41 % |
| 500 | 34 % |
| 1 000 | 44 % |
| 5 000 | 50 % |
| 10 000 | 51 % |

- **Gros utilisateurs supportables** pour 30 % de marge : **28 %** des abonnés à 1 000 abonnés, **40 %** à 10 000.

**Qualité et latence [estimation] :**

- La voix Chatterbox n'a jamais été écoutée par nous : **test d'écoute obligatoire**.
- Une voix propre est possible (clonage). Un filigrane audio PerTh est intégré.
- La latence est comparable à l'architecture 1 si le GPU est bien dimensionné. Elle peut se dégrader en pointe si le nombre de GPU est sous-estimé.

**Intégration :** élevée.

- **Ajouts nécessaires :**
  - un service Python (WebSocket ou gRPC) ;
  - le déploiement des GPU ;
  - la supervision et la montée en charge ;
  - la gestion des pannes, avec bascule vers l'architecture 1.
- **Estimation [estimation] :** 2 à 3 semaines après l'architecture 1, puis environ 400 €/mois de maintenance [hypothèse].

| Avantages | Inconvénients | Risques |
|---|---|---|
| Coût marginal le plus bas à grande échelle | Exploitation GPU à notre charge | Capacité par GPU à mesurer (24 conversations : estimation) |
| Indépendant des prix fournisseurs | Perd de l'argent sous 500 abonnés | GPU à Helsinki : vérifier la latence depuis le Maroc et la France |
| Données vocales gardées chez nous | | Qualité de Chatterbox en arabe inconnue |

**Coût de migration :** 209 € de mise en service, 214 €/mois par GPU, 1 GPU de réserve, le développement. Réversible : l'architecture 1 reste le secours.

---

### Architecture 3 : pipeline « qualité maximale » (B2), reconnaissance Deepgram Nova-3 en flux, Gemini 3.5 Flash-Lite, Voxtral TTS

**Fonctionnement :**

- La reconnaissance est **en flux** : le texte arrive pendant que l'apprenant parle, avec une fin de tour plus rapide.
- Le partenaire est le modèle texte déjà validé dans l'application.
- La voix est récente.

**Prix [officiel] :**

| Rôle | Modèle | Prix |
|---|---|---|
| Reconnaissance | Deepgram Nova-3 multilingue | 0,0058 $/min |
| Partenaire et correcteur | Gemini 3.5 Flash-Lite | 0,30 / 2,50 $/M tokens |
| Voix | Voxtral Mini TTS 3 | 13 $/M caractères |

**Ce que ça coûte :**

| Indicateur | Valeur |
|---|---:|
| Coût d'une heure | **0,556 $** (0,515 €) |
| 2 h/jour pendant 30 jours | **30,88 €** |
| Marge, abonné moyen | **−10 %** à toutes les tailles |

**Qualité et latence [estimation] :** la meilleure des trois. La latence est d'environ 0,9 à 1,4 s, et Flash-Lite est le modèle que l'on connaît déjà.

**Intégration :** comme l'architecture 1, plus la gestion du flux Deepgram.

| Avantages | Inconvénients | Risques |
|---|---|---|
| Meilleure qualité perçue sans speech-to-speech | **Non rentable à 9,99 €** | Promotion Deepgram (0,0058 $ au lieu de 0,0092 $) temporaire |
| Le partenaire ne change pas | | |

**Son rôle :** une **référence de qualité** pour les tests à l'aveugle, ou une option d'un forfait plus cher. Pas l'offre à 9,99 €.

---

## Les trois classements

| Rang | Rapport qualité/prix | Qualité seule | Long terme |
|---:|---|---|---|
| 1 | **B6** (0,145 $/h, 47 % de marge) | **B2** (reconnaissance en flux, voix récente, partenaire connu) | **C1** (coût le plus bas au-delà de 1 000 abonnés, indépendance) |
| 2 | **C1** (0,168 $/h à 1 000 abonnés, 44 à 51 %) | **B7** (voix récente) | **B6 / B7** (secours et lancement) |
| 3 | **B7** (0,293 $/h, 26 %) | **C1** ou **B6**, selon le test d'écoute | **B2** (forfait supérieur éventuel) |

*Gemini Live, l'architecture actuelle, reste la référence absolue de latence et de compréhension de l'accent. Elle est hors classement, car non rentable même pour l'abonné moyen (−34 % dans la lecture favorable).*

---

## Recommandation ferme

**Si j'étais responsable technique et financier de Coach-Langues, je ferais ceci.** [conclusion]

### 1. Je quitterais le speech-to-speech pour le pipeline découpé

Je garderais la même consigne, le même contexte et le même correcteur. C'est la seule voie qui rend la voix rentable, avec ou sans 2 h par jour. **Gemini Live reste en secours** derrière un réglage, sans le supprimer.

### 2. Je lancerais l'architecture 1, avec la voix choisie par un test d'écoute

- **Par défaut, WaveNet (B6)** : 47 % de marge, et 25 % d'abonnés à 2 h par jour supportables.
- **Voxtral (B7) seulement si WaveNet est jugée trop datée par les apprenants**, en acceptant 26 % de marge jusqu'au passage à l'étape 3.
- **Neural2** (16 $/M) est le compromis intermédiaire à inclure dans le test.

### 3. Je passerais à l'architecture 2 (C1) vers 500 abonnés

Chatterbox doit d'abord passer le test d'écoute et un banc d'essai de capacité. On garde l'architecture 1 en secours automatique. À partir de 500 abonnés, C1 devient moins chère que B7, et elle rejoint B6 vers 1 000 abonnés, avec une meilleure voix si le test d'écoute le confirme.

### 4. J'annoncerais « jusqu'à 2 h de conversation par jour »

C'est un **plafond d'usage loyal**, écrit dans les conditions, et non une promesse de rentabilité par utilisateur.

- **Ce que dit la règle des 30 jours :** 2 h × 30 jours à 9,99 € n'est **pas** rentable par abonné. Avec B6, il manque 2,49 €, avec C1, 3,77 €. Aucune architecture de qualité ne l'est (phase 7). **La preuve :** il faudrait 0,093 € de l'heure, alors que la meilleure architecture de qualité coûte 0,134 €.
- **L'offre reste rentable globalement** tant que moins de 25 % (B6) à 40 % (C1, 10 000 abonnés) des abonnés utilisent réellement tout le plafond. C'est à surveiller chaque mois dans `AiUsages`.
- **Si la part de gros utilisateurs dépasse ce seuil, trois solutions, sans toucher à la qualité :**
  1. une formule « Intensif » plus chère, au-delà de 1 h par jour ;
  2. le plafond réduit à 1 h 30 ;
  3. le passage anticipé à C1.

### 5. Je ne compterais pas sur les crédits startup

Ils serviraient seulement à financer les tests et le banc d'essai GPU.

---

## Plan de migration (sans toucher à la production tant que les tests ne sont pas validés)

| Étape | Contenu | Coût | Condition pour passer à la suivante |
|---|---|---|---|
| 0. Mesures gratuites | Relire les `AiUsages` de type `call` (nominal ou refacturé). Fixer la répartition réelle des minutes par abonné. Collecter, avec accord, quelques enregistrements d'apprenants avec des fautes connues. | 0 € | Données disponibles |
| 1. Tests hors ligne | Quand le quota le permet : Whisper face à la transcription Gemini sur les fautes ; Haiku 5.5 face à Flash-Lite sur les conversations enregistrées ; test d'écoute WaveNet / Neural2 / Voxtral / Chatterbox. | Quelques dollars d'API, 1 jour de GPU loué | Fautes conservées, niveau respecté, voix acceptée |
| 2. Pipeline en ligne | Architecture 1 derrière un réglage par utilisateur, en commençant par des comptes de test. Gemini Live reste par défaut. | 2 à 3 semaines de développement | Latence et satisfaction au moins égales aux appels actuels sur un petit groupe |
| 3. Bascule | Pipeline par défaut, limite de 10 minutes par appel retirée, plafond de 2 h par jour annoncé | — | Coût réel par heure conforme au script (à ±30 %) |
| 4. Auto-hébergement | Architecture 2 à partir d'environ 500 abonnés, avec repli automatique sur l'architecture 1 | 209 € + 214 €/mois par GPU + maintenance | Banc d'essai de capacité validé |

**Ce qui pourrait remettre en cause cette recommandation :**

1. Whisper efface trop de fautes. Il faudrait alors passer à une reconnaissance en flux plus fidèle (Deepgram, Voxtral), ce qui donne +0,12 à +0,17 $ de l'heure, et réduit la marge à environ 30 %.
2. Haiku 5.5 déçoit comme partenaire. On revient alors à Flash-Lite, pour +0,14 $ de l'heure.
3. Les apprenants rejettent toutes les voix bon marché. Il faut alors accepter B7 et des marges proches de 26 %, ou augmenter le prix.
4. L'usage réel dépasse nettement 750 minutes par mois en moyenne.
