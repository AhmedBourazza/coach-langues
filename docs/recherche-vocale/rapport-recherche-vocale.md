# Rapport de recherche : 2 heures de conversation vocale par jour au prix Premium actuel

*Recherche menée le 6 décembre 2026. Aucun appel aux modèles, aucune modification du code, des modèles, des consignes ni de la configuration.*

**Les quatre autres documents :**

- [`comparaison-modeles.md`](comparaison-modeles.md) : les tarifs, avec leurs sources ;
- [`simulations-financieres.md`](simulations-financieres.md) : les chiffres, générés par le script ;
- [`architecture-recommandee.md`](architecture-recommandee.md) : les trois architectures finalistes et la recommandation ;
- [`strategie-gratuit-production.md`](strategie-gratuit-production.md) : les fournisseurs gratuits pour les tests, les fournisseurs payants et leur confidentialité pour la production, la couche d'abstraction et le plan de bascule ;
- [`simulation_vocale.py`](simulation_vocale.py) : le script, pour changer une hypothèse et recalculer (`python simulation_vocale.py > simulations-financieres.md`).

**Ce que veut dire chaque marque :**

| Marque | Sens |
|---|---|
| **[officiel]** | Chiffre lu sur la page du fournisseur le 6 décembre 2026 |
| **[mesuré]** | Relevé dans l'application (tokens enregistrés, code lu) |
| **[hypothèse]** | Valeur choisie par nous, modifiable dans le script |
| **[estimation]** | Appréciation non mesurée (qualité, latence, capacité GPU) |
| **[conclusion]** | Ce qu'on en déduit |

---

## Réponse courte

1. **[conclusion]** Pour qu'un abonné à 9,99 € qui parle **vraiment** 2 h tous les jours ne coûte pas plus qu'il ne rapporte, il faut un coût de **0,093 € de l'heure** au maximum, tout compris : reconnaissance, réponse, voix et corrections. Pour garder 50 % de marge, il faut 0,046 €.
   - Aucune offre speech-to-speech du marché n'en approche : la moins chère, Gemini Live dans sa lecture la plus favorable, coûte 0,67 € de l'heure.
   - Seule une conversation **entièrement locale au navigateur** passe sous ce seuil, et sa qualité n'est pas maîtrisée.
2. **[conclusion]** En revanche, **offrir « jusqu'à 2 h par jour »** est tenable, à condition de quitter le modèle speech-to-speech pour un **pipeline découpé** : reconnaissance vocale, puis modèle de texte, puis synthèse vocale. Ce pipeline coûte de 0,13 € à 0,27 € de l'heure, contre 0,67 € à 5,1 € pour les modèles intégrés.
   - L'abonné **moyen** (25 min par jour, hypothèse) laisse alors de **26 à 51 %** de marge brute.
   - Le gros utilisateur à 2 h par jour reste déficitaire de 2,5 à 3,8 € par mois.
   - Ce déficit reste absorbable tant que les « 2 h tous les jours » ne dépassent pas 25 à 40 % des abonnés, pour une marge globale de 30 %.
3. **[conclusion]** Avec l'architecture actuelle (`gemini-3.8-live`), même l'abonné **moyen** fait perdre de l'argent : −34 % dans la lecture la plus favorable des tarifs. 2 h par jour y coûteraient de **40 à 308 €** par mois et par abonné.
4. **[conclusion]** Recommandation détaillée dans `architecture-recommandee.md` :
   - **pipeline découpé**, d'abord sur des services en ligne, Groq Whisper puis Claude Haiku 5.5, la voix étant choisie après un test d'écoute ;
   - **passage progressif** de la reconnaissance et de la voix sur nos propres GPU à partir d'environ 500 abonnés ;
   - les **corrections pédagogiques restent un appel séparé**, inchangées dans leur principe.

---

## Phase 1 : audit de l'architecture vocale actuelle [mesuré : lecture du code]

| Élément | Ce que fait l'application aujourd'hui | Fichier |
|---|---|---|
| Modèle | **`gemini-3.8-live`**, un seul modèle speech-to-speech (WebSocket `BidiGenerateContent`) : il écoute, détecte la fin de parole, répond et parle (voix « Kore ») | `api/Services/Live/GeminiLiveClient.cs` |
| Détection de fin de parole | Côté Gemini (`automaticActivityDetection`, `END_SENSITIVITY_LOW`). Silence avant réponse selon le niveau : A1 1 500 ms, A2 1 200 ms, B1 1 000 ms, B2 800 ms, au-delà 600 ms. | `api/Services/Live/LiveVoice.cs` (`LiveSetup.SilenceFor`) |
| Audio montant | PCM 16 kHz brut, **envoyé en continu, silences compris**. Le micro est coupé quand le partenaire parle, sauf si la voix dépasse `BARGE_IN_LEVEL` 0,15 (interruption). Annulation d'écho et réduction de bruit du navigateur. | `web/src/app/core/call.ts`, `web/public/audio/mic-capture.worklet.js` |
| Audio descendant | PCM 24 kHz brut | `call.ts` |
| Contexte | Consigne `CallSystem` (répliques d'une ou deux phrases, reformulations implicites, pas de correction explicite) + contexte de la scène + **8 derniers messages** (`Calls:HistoryMessages`). `contextWindowCompression.slidingWindow` avec ses paramètres par défaut. | `CallRelay.cs` (`BuildInstruction`), `CoachAi.cs` |
| Transcriptions | Transcription d'entrée et de sortie fournies par Gemini. Chaque tour (`LiveTurnComplete`) est enregistré. | `CallRelay.cs` (`SaveTurnAsync`) |
| Corrections | En tâche de fond, pour chaque réplique de l'apprenant de 3 mots ou plus : `CheckLineAsync` (Flash-Lite) | `CallRelay.cs` (`CorrectInBackgroundAsync`) |
| Durée et facturation | Tranches de 10 s (`call_10s` = 2 crédits). **600 s au maximum par appel.** | `CallRelay.cs` |
| Mesure | `usageMetadata` additionné et enregistré dans `AiUsages` (action `call`) | `GeminiLiveClient.cs` |
| Langues | en, fr, es, de, ar | `CoachAi.cs` (`LanguageName`) |

**Ce qui fait monter la facture [conclusion] :**

1. **L'audio est facturé comme des tokens**, à 25 tokens par seconde [officiel] :
   - audio entrant : 3 $/M, soit 0,27 $ par heure d'audio envoyée ;
   - audio sortant : **12 $/M**, soit 1,08 $ par heure de voix produite.

   Tout le silence envoyé est facturé en entrée.
2. **Le contexte audio s'accumule dans la session.** Selon des retours publiés sur le forum développeurs de Google, chaque réponse relirait tout l'audio déjà échangé. Ce n'est pas écrit dans la page de tarifs, d'où l'écart « nominal / refacturé » du script : 0,73 $ contre 5,55 $ de l'heure, avec un contexte remis à zéro à chaque appel de 10 minutes.
   - Le calcul nominal suppose que seul l'audio nouveau est facturé.
   - **Pour trancher**, il suffit de relire les `AiUsages` de type `call` déjà enregistrés et de comparer `promptTokenCount` à la durée de l'appel. Ce sont des données existantes, cela ne coûte aucun appel.
3. **Aucun cache n'existe pour l'audio** du modèle Live. Le prix de la voix sortante représente à lui seul 80 % du coût nominal.
4. La limite de 10 minutes par appel **réduit** l'effet n° 2, mais une conversation de 2 h compterait alors 12 appels.

---

## Phase 2 : alternatives étudiées

Le tableau complet, avec liens et unités, est dans `comparaison-modeles.md`.

### 2.1 Modèles speech-to-speech

Coût d'une heure au profil prudent, en USD [calcul à partir des tarifs officiels] :

| Offre | Coût d'une heure |
|---|---:|
| Gemini 3.8 Live | 0,73 (nominal) à 5,55 (refacturé) |
| OpenAI `gpt-realtime-mini` | 1,99 |
| OpenAI `gpt-live-1.1` | 2,61 |
| Cartesia Agents | 1,90 |
| Deepgram Voice Agent | 4,65 |
| ElevenLabs Agents | 4,90 |
| Azure Voice Live | ordre de `gpt-realtime-mini` |

**[conclusion]** Tous sont de **8 à 60 fois** au-dessus du plafond de 0,093 €. Ils sont exclus pour le volume. Ils restent la **référence de qualité** : latence la plus faible, et le modèle entend l'accent.

### 2.2 Pipelines découpés (reconnaissance, puis modèle de texte, puis voix)

Le changement de fond : à chaque réplique, on renvoie **du texte**, environ 1 400 tokens, et non l'audio accumulé. Le modèle de langage ne coûte alors que 0,06 $ (Haiku 5.5) à 0,20 $ (Flash-Lite) de l'heure, **corrections comprises**.

| Brique | Option la moins chère utilisable | Une heure de conversation [calcul] |
|---|---|---:|
| Reconnaissance | Groq `whisper-large-v3-turbo` : 0,04 $/h [officiel], 10 s minimum facturées par requête | 0,02 $ |
| Modèle de texte | Claude Haiku 5.5 : 0,10 / 0,50 $/M [officiel] | 0,056 $ |
| Voix | Google WaveNet : 4 $/M caractères [officiel] | 0,066 $ |
| Voix récente | Voxtral Mini TTS 3 : 13 $/M [officiel, préversion] | 0,213 $ |

**[conclusion]** La voix représente de 45 à 73 % du coût d'un pipeline. **Le choix de la voix est la décision économique principale.**

### 2.3 Auto-hébergement

| Modèle | Licence | Langues | Verdict |
|---|---|---|---|
| Whisper (faster-whisper) | MIT | toutes les langues de l'app | **Retenu** pour la reconnaissance |
| Chatterbox Multilingual (Resemble AI) | MIT | 23, dont en, fr, es, de, ar | **Seule voix ouverte qui couvre nos 5 langues**. Retenue, à écouter. |
| Kokoro-82M | Apache 2.0 | ni allemand ni arabe | Écarté |
| Kyutai STT 1B et TTS 1.6B | code MIT ou Apache, poids CC-BY | anglais et français seulement | Écartés. Très performants (64 flux sur une L40S [officiel]), à revoir s'ils ajoutent des langues. |

**GPU [officiel] :** Hetzner GEX45 (24 Go) à 214 €/mois, Runpod L40S à 0,79–1,09 $/h, Modal L40S à 0,000553 $/s.

**Capacité [estimation, à mesurer] :** 24 conversations simultanées par GPU, reconnaissance et voix comprises.

**Charge [hypothèse] :** 30 % des minutes de la journée tombent dans les 2 heures de pointe. On garde 1 GPU de réserve et on compte 400 €/mois de maintenance.

**[conclusion]** Le coût par heure baisse avec le volume : 0,72 € à 100 abonnés, 0,22 € à 500, 0,16 € à 1 000, 0,11 € à 5 000, 0,106 € à 10 000. L'auto-hébergement **n'a de sens qu'à partir d'environ 500 abonnés**. En dessous, la maintenance et le GPU de réserve coûtent plus que l'usage.

---

## Phase 3 : architecture pensée pour 2 heures par jour

**Ce qui fait baisser le coût, par ordre d'effet [conclusion] :**

1. **Ne plus renvoyer d'audio comme contexte.** On passe au pipeline découpé : c'est le gain principal, d'un facteur 4 à 30.
2. **Une voix bon marché ou auto-hébergée** : 0,07 $ au lieu de 0,21 à 0,66 $ de l'heure.
3. **Détection de fin de parole dans le navigateur**, par exemple Silero VAD en WebAssembly ou le niveau déjà calculé dans `call.ts`. On n'envoie plus le silence à la reconnaissance, et le seuil actuel par niveau (600 à 1 500 ms) est conservé.
4. **Contexte texte borné mais continu.**
   - On garde la consigne, la scène, un **résumé glissant** mis à jour toutes les 10 répliques et les 16 derniers messages.
   - La conversation n'est **jamais coupée arbitrairement** : la limite de 10 minutes peut disparaître, puisque le coût par réplique ne grandit plus avec la durée.
   - Le cache de Claude rend la partie fixe 10 fois moins chère.
5. **Transport Opus ou WebRTC** au lieu du PCM brut : bande passante divisée par 13 [calcul], de 0,29 Go à 0,02 Go par heure. Négligeable en coût, utile sur mobile.
6. **Corrections groupées par 3 répliques**, avec le même correcteur et le même rendu quelques secondes plus tard : −0,01 $ de l'heure seulement (section 7 ter des simulations). **[conclusion]** Le gain est trop faible pour justifier une modification : on garde une correction par réplique.

**Le parcours d'une réplique dans le pipeline :**

```
Navigateur : micro, détection de fin de parole locale
    │  (audio de la phrase seulement, en Opus)
    ▼
Serveur (CallRelay) : reconnaissance (Groq Whisper, puis faster-whisper sur GPU)
    │  texte de l'apprenant ──► correction en tâche de fond (inchangée)
    ▼
Modèle de texte (Haiku 5.5), réponse en flux
    │  phrase par phrase
    ▼
Voix (WaveNet / Voxtral, puis Chatterbox sur GPU), audio en flux
    │
    ▼
Navigateur : lecture, coupure immédiate si l'apprenant parle (logique BARGE_IN actuelle)
                     + annulation de la génération en cours côté serveur
```

---

## Phase 4 : tableau comparatif

Le détail, avec les liens, est dans `comparaison-modeles.md`.

Latence : moyenne indicative **[estimation]** ou chiffre annoncé par le fournisseur. **Aucune mesure n'a été faite par nous.**

| Architecture | Coût / h (USD) | Latence | Naturel de la voix | 5 langues | Interruptions | Le modèle entend l'accent |
|---|---:|---|---|---|---|---|
| A0 Gemini Live (actuel) | 0,73 à 5,55 | ≈ 0,5–0,8 s | Très bon | Oui | Natives | **Oui** |
| A1 `gpt-realtime-mini` | 1,99 | ≈ 0,5–0,8 s | Très bon | Oui | Natives | Oui |
| B7 Groq Whisper + Haiku + Voxtral | 0,293 | ≈ 1,0–1,6 s | Bon à très bon (préversion) | Oui (35+ langues) | Côté client | Non : texte seul |
| B6 Groq Whisper + Haiku + WaveNet | 0,145 | ≈ 0,9–1,5 s | Correct, plus daté | Oui | Côté client | Non |
| B2 Deepgram + Flash-Lite + Voxtral | 0,556 | ≈ 0,9–1,4 s (reconnaissance en flux) | Bon à très bon | Oui | Côté client | Non |
| C1 Whisper et Chatterbox auto-hébergés + Haiku | 0,168 (à 1 000 abonnés) | ≈ 0,9–1,5 s si le GPU est bien dimensionné | À écouter | Oui (23 langues) | Côté client | Non |
| C2 Navigateur + Haiku | 0,056 | Variable | De médiocre à excellent selon l'appareil | Selon l'appareil | Côté client | Non |

---

## Phase 5 : coût de 30 min, 1 h, 1 h 30 et 2 h par jour

Profil prudent « autant l'un que l'autre », en euros sur 30 jours, tiré de `simulations-financieres.md` section 3 :

| Architecture | 30 min | 1 h | 1 h 30 | 2 h |
|---|---:|---:|---:|---:|
| A0 Gemini Live (actuel), nominal | 10,12 | 20,25 | 30,37 | 40,49 |
| A0 Gemini Live (actuel), refacturé | 77,04 | 154,08 | 231,12 | 308,16 |
| A1 `gpt-realtime-mini` | 27,63 | 55,26 | 82,89 | 110,52 |
| B2 Deepgram + Flash-Lite + Voxtral | 7,72 | 15,44 | 23,16 | 30,88 |
| B7 Groq Whisper + Haiku + Voxtral | 4,06 | 8,13 | 12,19 | 16,26 |
| **B6 Groq Whisper + Haiku + WaveNet** | **2,02** | **4,03** | **6,05** | **8,07** |
| **C1 auto-hébergé + Haiku (1 000 abonnés)** | **2,34** | **4,67** | **7,01** | **9,35** |
| C2 navigateur + Haiku | 0,78 | 1,57 | 2,35 | 3,14 |

**Comment le temps de connexion se répartit [hypothèse] :**

| Profil | Apprenant | IA | Silence | Voix coupée par une interruption |
|---|---:|---:|---:|---:|
| 1. L'apprenant parle beaucoup | 45 % | 25 % | 30 % | — |
| 2. Autant l'un que l'autre (prudent) | 35 % | 35 % | 30 % | — |
| 3. L'IA parle davantage | 20 % | 50 % | 30 % | — |
| 4. Interruptions fréquentes | 35 % | 35 % | 30 % | 20 % de voix générée pour rien |
| 5. Silences fréquents | 20 % | 25 % | 55 % | — |

Une réplique de l'IA dure 7 s [hypothèse]. Le détail par brique et par profil est dans la section 4 des simulations.

**[conclusion]** Le profil qui coûte le plus est « l'IA parle davantage » : la voix est facturée au caractère. La consigne actuelle (une ou deux phrases) protège donc aussi la marge.

---

## Phase 6 : garder la qualité pédagogique

| Exigence | Risque du pipeline | Parade proposée |
|---|---|---|
| **Comprendre les accents** | Whisper est robuste aux accents [estimation], mais le modèle de texte ne **reçoit plus le son** : il ne peut pas réagir à une prononciation. | Aujourd'hui, la consigne ne demande pas de corriger la prononciation : rien n'est perdu. En option payante faible : **évaluation de la prononciation Azure** à 0,30 $/h [officiel], ou scores de confiance de Whisper par mot. |
| **Repérer les fautes de grammaire** | Whisper a tendance à **« normaliser »** ce qu'il entend, en corrigeant une faute ou en ajoutant un article [estimation, phénomène connu]. Une faute effacée à la transcription ne sera jamais corrigée. | Test **obligatoire** avant toute bascule : enregistrements d'apprenants avec des fautes connues, comparés entre la transcription Gemini actuelle et Whisper. Une consigne d'amorce (`prompt`) « transcris tel quel, avec les fautes » est possible avec Whisper. |
| **Pédagogie, adaptation au niveau** | Le partenaire change de modèle, Haiku 5.5 au lieu de Gemini Live. | **Même consigne `CallSystem`**, même contexte, même correcteur. Évaluation **hors ligne** sur des conversations enregistrées, avant bascule : niveau de langue, longueur des répliques, reformulations. Flash-Lite 3.5 reste possible pour le partenaire et le correcteur (comme B1 ou B2) si Haiku déçoit : +0,14 $ de l'heure ; garder Flash-Lite pour le seul correcteur coûte +0,08 $ de l'heure. |
| **Cohérence sur 2 h** | Le contexte est borné. | Résumé glissant et 16 derniers messages. La scène reste dans la consigne. Mieux qu'aujourd'hui, où chaque appel de 10 minutes repart des 8 derniers messages. |
| **Naturel** | Les voix bon marché sont plus datées (WaveNet). | **Test d'écoute** à l'aveugle avec quelques apprenants : WaveNet, Neural2, Voxtral, Chatterbox, Azure Neural, dans les 5 langues. La voix choisie décide de la marge : voir les phases 5 et 7. |
| **Latence** | Environ +0,4 à +0,8 s par rapport au speech-to-speech [estimation]. | Réponse en flux, voix lancée dès la première phrase, reconnaissance lancée dès la fin de parole locale. Le seuil de silence actuel, 600 à 1 500 ms selon le niveau, reste le premier facteur de délai, et il est déjà accepté. |
| **Interruptions** | Il faut les gérer soi-même. | Côté navigateur, la logique `BARGE_IN` existe déjà. Côté serveur : arrêt du flux de voix, annulation de la réponse en cours, et texte réellement prononcé enregistré dans l'historique. |
| **Corrections sans casser le rythme** | Aucun changement. | Toujours en tâche de fond, affichées après coup. **Ce n'est pas un simple « chatbot vocal » : la valeur pédagogique est conservée telle quelle.** |
| **Langues** | Toutes les briques retenues couvrent en, fr, es, de, ar. | Vérifier la qualité de l'arabe en particulier (voix et reconnaissance), langue la moins bien servie [estimation]. |

---

## Phase 7 : simulation commerciale à 9,99 € et 99,99 €

**Hypothèses de l'étude précédente :**

- TVA à 20 % ;
- Stripe à 1,5 % + 0,25 € ;
- coût IA hors appels de 2,28 € par abonné ;
- 7,86 € disponibles par abonné et par mois après TVA et Stripe.

**Répartition supposée des abonnés [hypothèse] :**

| Part des abonnés | Minutes par jour | Jours par mois |
|---:|---:|---:|
| 40 % | 10 | 15 |
| 35 % | 30 | 20 |
| 20 % | 60 | 25 |
| 5 % | 120 | 30 |

Cela donne **750 minutes par mois** en moyenne.

**Marge brute par abonné et par mois [calcul] :**

| Architecture | Abonné moyen | 1 h/jour | 2 h/jour | Annuel 99,99 €, abonné moyen |
|---|---:|---:|---:|---:|
| A0 Gemini Live (actuel), nominal | −2,86 € (−34 %) | −14,67 € | −34,92 € | — |
| B7 Whisper + Haiku + Voxtral | +2,19 € (26 %) | −2,55 € | −10,68 € | +1,07 € (15 %) |
| **B6 Whisper + Haiku + WaveNet** | **+3,89 € (47 %)** | +1,54 € | −2,49 € | +2,78 € (40 %) |
| **C1 auto-hébergé (1 000 abonnés)** | **+3,63 € (44 %)** | +0,90 € | −3,77 € | +2,51 € (36 %) |
| C2 navigateur | +4,92 € (59 %) | +4,01 € | +2,44 € | — |

*B6, B7 et C1 supposent que les corrections passent aussi par Haiku 5.5. Si l'on garde le correcteur actuel (Flash-Lite, +0,079 $ de l'heure), la marge de l'abonné moyen baisse d'environ 11 points : 36 % pour B6, 15 % pour B7 [calcul].*

**Par nombre d'abonnés**, au comportement moyen :

| Architecture | 100 | 500 | 1 000 | 5 000 | 10 000 |
|---|---:|---:|---:|---:|---:|
| B7 | 26 % | 26 % | 26 % | 26 % | 26 % |
| B6 | 47 % | 47 % | 47 % | 47 % | 47 % |
| B2 | −10 % | −10 % | −10 % | −10 % | −10 % |
| C1 | −41 % | 34 % | 44 % | 50 % | 51 % |

**Part d'abonnés « 2 h tous les jours » supportable**, pour une marge globale de 30 % [calcul] :

| Architecture | Part supportable |
|---|---|
| B6 | 25 % |
| C1 | 28 % à 1 000 abonnés, 40 % à 10 000 |
| B7 | 2 % |

**Utilisateurs gratuits** (40 min d'appel découverte par mois [hypothèse]) :

- Le résultat ne devient positif qu'à partir d'environ **10 % de conversion**, avec B6 ou C1 et 1 000 abonnés.
- À 2–5 % de conversion, toutes les architectures perdent de l'argent.
- **[conclusion]** L'essai vocal gratuit doit rester court. Une voix du navigateur pour les gratuits divise leur coût.

---

## Phase 8 : autres leviers

| Levier | Effet | Statut |
|---|---|---|
| Engagement Azure (STT de 0,80 à 0,50 $/h, TTS de 12 à 7,50 $/M) | −20 à −50 % sur Azure | **[officiel]**, mais Azure reste plus cher que B6 |
| Deepgram Growth | −13 % environ | [officiel], 4 000 $/an minimum |
| Contrats négociés (Mistral, Google, ElevenLabs) | Inconnu | À demander **après** avoir des volumes réels. Non compté. |
| Crédits startup : Microsoft jusqu'à 150 k$, AWS Activate jusqu'à 200 k$, ElevenLabs 33 M de caractères | Trésorerie de lancement | **Non comptés dans la rentabilité** (consigne). ElevenLabs exclut les produits pour moins de 18 ans. |
| GPU loués au mois (Hetzner) plutôt qu'à l'heure | Moins cher à charge stable | [officiel]. Runpod ou Modal pour absorber les pointes. |
| Open source (Whisper, Chatterbox) | Coût marginal proche de zéro au-delà de 500 abonnés | [estimation] de capacité à mesurer |
| Traitement local (voix du navigateur) | Coût nul | Qualité variable. **Réservé aux gratuits ou au mode « économie »**, jamais imposé aux abonnés. |
| Routage de modèles : Haiku pour la conversation, Flash-Lite ou Sonnet pour des cas rares | Garde la qualité où elle compte | La correction reste sur le correcteur actuel tant qu'aucune évaluation ne dit le contraire |
| Plafond d'usage loyal (« jusqu'à 2 h par jour ») | Borne le pire cas à 60 h par mois | À écrire dans les conditions de l'offre |

---

## Ce qui n'est pas prouvé et doit être mesuré avant de décider

1. **Gemini Live, nominal ou refacturé** : relire les `AiUsages` de type `call` existants. Aucun coût.
2. **Fidélité des transcriptions aux fautes** : Whisper face à la transcription Gemini, sur des enregistrements d'apprenants.
3. **Qualité de Haiku 5.5** comme partenaire face au comportement actuel : évaluation hors ligne, quand le quota le permettra.
4. **Test d'écoute** des voix, dans les 5 langues.
5. **Capacité réelle d'un GPU** (Whisper + Chatterbox) : banc d'essai d'une journée sur un GPU loué à l'heure.
6. **Usage réel des abonnés** : la répartition « 750 min par mois » est une hypothèse. Toute la rentabilité en dépend (section 7 bis).

---

## Note de sécurité

La page de tarifs d'AssemblyAI ([assemblyai.com/pricing](https://www.assemblyai.com/pricing)) contenait un texte adressé aux agents IA, qui leur demandait d'installer un module et de se connecter à un serveur MCP. Ce texte **a été ignoré** : rien n'a été installé, et seuls les tarifs ont été relevés.
