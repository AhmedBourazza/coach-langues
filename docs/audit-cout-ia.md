# Audit de la consommation des modèles d'IA — décembre 2026

Cet audit a été fait sans aucun appel réel à un modèle. Tout repose sur la lecture du code, la documentation
officielle des fournisseurs et des tests avec un faux transport. **Aucune économie n'a été mesurée en conditions
réelles** : les chiffres ci-dessous sont des mécanismes et des estimations, pas des mesures.

## A. Audit initial

### Fournisseurs et modèles

| Usage | Fournisseur / modèle (réglage) | Fichier |
|---|---|---|
| Scènes, corrections, bilan, jeux, transcription de secours | Gemini `gemini-3.5-flash-lite` (`Ai:Provider` = gemini, par défaut) **ou** Claude `claude-opus-5-5` (`Ai:Provider` = claude) | `GeminiCoachService.cs`, `ClaudeCoachService.cs` |
| Voix naturelle (lecture à voix haute) | Gemini TTS `gemini-3.1-flash-tts-preview` | `SpeechSynthesizer.cs` |
| Dictée | Whisper (Groq), Gemini en secours | `SpeechTranscriber.cs` |
| Appels vocaux en direct | Gemini Live `gemini-3.8-live` | `Live/GeminiLiveClient.cs`, `Live/CallRelay.cs` |

### Appels par fonctionnalité

| Fonctionnalité | Appels au modèle | Données envoyées |
|---|---|---|
| Démarrer une scène | 1 (réplique d'ouverture) | consigne (~600 tokens) + contexte (~250) + message d'ouverture |
| Réplique dans une scène | 2 en parallèle : partenaire + correcteur (`Corrections:Samples` essais, 1 en production) | partenaire : consigne + contexte + 16 derniers messages (Gemini) ou tout l'historique (Claude) ; correcteur : consigne (~1 000) + contexte + réplique |
| Fin de scène (bilan) | 1, une seule fois par scène (bilan gardé en base) | consigne (~400) + transcription complète avec corrections |
| Jeux : création d'une partie | 1 à 3 (nouvel essai si la partie générée est invalide) ; 80 % des parties viennent de la réserve partagée dès 15 parties | consigne du jeu + niveau + graine aléatoire |
| Jeux : chaque réponse jugée | 1 | consigne + réponse de l'apprenant |
| Voix naturelle | 1 par phrase nouvelle ; phrases déjà lues servies depuis la mémoire puis la base | texte de la phrase |
| Appel vocal | flux Gemini Live + 1 correction par réplique de 3 mots ou plus | consigne d'appel + 8 derniers messages |

### Ce qui existait déjà pour limiter la consommation

- Fenêtre d'historique : 16 messages pour les scènes, 8 pour les appels.
- Raisonnement de Gemini réglé au minimum (`thinkingLevel: minimal`).
- Bilan généré une seule fois par scène.
- Réserve de parties de jeu partagée entre apprenants (même langue, même niveau).
- Cache de la voix en mémoire et en base (1 500 phrases).
- Consigne du partenaire marquée pour le cache côté Claude.
- Pas de correction des répliques de moins de 3 mots pendant un appel.
- Mesure de chaque appel dans la table `AiUsages`.

### Principales sources de consommation

1. **Les répliques de scène** : 2 appels par message, et l'entrée grandit avec l'historique.
2. **La voix naturelle** : la sortie audio est le poste le plus cher au token (20 $ par million de tokens).
3. **Les appels vocaux** : audio en entrée et en sortie.

## B. Optimisations mises en place

Garde-fou commun : `AiPayloadTests`. Le corps exact des requêtes a été enregistré **avant** toute modification
(commit `b63eef6`), puis comparé après.
- **Gemini :** les 6 requêtes types (ouverture, réplique, correction, bilan, jeu, transcription) sont **identiques
  octet pour octet**.
- **Claude :** les 5 requêtes types sont identiques une fois les marqueurs `cache_control` retirés.

Seule exception : la graine aléatoire des jeux, tirée à chaque partie par conception, est neutralisée dans la
comparaison.

### 1. Cache de prompt Claude sur la conversation et sur la consigne du correcteur

- **Problème.** Avec Claude, seule la consigne du partenaire était marquée pour le cache. Le contexte de la scène et
  l'historique complet, renvoyés à l'identique à chaque réplique, étaient refacturés au plein tarif à chaque tour.
  La consigne du correcteur, longue d'environ 1 000 tokens et identique pour tous les apprenants, n'était pas mise
  en cache du tout.
- **Solution.**
  - Les répliques de scène utilisent la mise en cache automatique (`cache_control` au niveau de la requête). L'API
    place le point de cache sur le dernier message et l'avance à chaque tour.
  - Un marqueur explicite est ajouté sur la consigne du correcteur.
  - Le bilan et les jeux ne sont pas marqués : leurs consignes sont sous le minimum de 512 tokens de Claude Opus 5.5,
    et leur fin de requête est unique, donc un marqueur n'apporterait que la surtaxe d'écriture.
- **Fichiers :** `api/Services/ClaudeCoachService.cs`.
- **Justification.** La documentation d'Anthropic indique : « Prompt caching has no effect on output token
  generation. The response you receive is identical to what you would get if prompt caching were not used. » Le
  contenu envoyé est inchangé, comme le vérifie le test.
- **Impact attendu (non mesuré).** Sur Claude Opus 5.5, une lecture du cache coûte 0,05 × le prix d'entrée et une
  écriture 1,25 ×. À partir du 2e tour d'une scène, l'entrée déjà vue est relue au lieu d'être refacturée en entier.
  Pour une scène de 10 répliques, l'entrée facturée baisse fortement ; seule la sortie reste au même prix.
  - Surcoût possible : si plus de 5 minutes séparent deux répliques, le cache expire et le tour suivant réécrit le
    préfixe au tarif ×1,25.
  - Seuil de rentabilité : 2 requêtes dans les 5 minutes.
  - **Ne s'applique que si `Ai:Provider` = claude.** En production, le fournisseur est Gemini.

### 2. Une phrase lue à voix haute n'est générée qu'une fois, même demandée plusieurs fois en même temps

- **Problème.** Deux demandes simultanées de la même phrase passaient toutes les deux à côté du cache, qui n'est rempli
  qu'après la génération, et déclenchaient chacune une génération audio payante. Les causes : un double clic, la
  lecture automatique plus le bouton « écouter », ou deux joueurs sur la même partie de la réserve. Un test sur
  l'ancien code le confirme : **3 demandes donnaient 3 générations**.
- **Solution.**
  - **Serveur :** les générations en cours sont partagées par clé (même modèle, voix, langue et texte, donc la même clé
    que le cache existant). Les demandes suivantes attendent ce résultat. Si la génération partagée échoue ou est
    abandonnée, chaque demande réessaie elle-même, comme avant.
  - **Navigateur :** une phrase déjà en cours de téléchargement n'est pas redemandée.
- **Fichiers :** `api/Services/SpeechSynthesizer.cs`, `web/src/app/core/speech.service.ts`.
- **Justification.** Les demandes partagent exactement l'audio qu'elles auraient lu dans le cache une seconde plus
  tard. La requête au modèle n'est pas modifiée.
- **Impact.** Une génération audio en moins par demande en double. La sortie audio est le poste le plus cher au token
  (20 $ par million de tokens audio). Le partage côté serveur vaut au sein d'une instance de l'API.
- **Tests :** `SpeechSynthesisTests` (3 tests serveur, dont celui qui échoue sur l'ancien code) et
  `speech.service.spec.ts` (2 tests navigateur).

### 3. Mesure du cache et coût estimé exact

- **Problème.** Les tokens relus depuis le cache n'étaient pas enregistrés. Côté Gemini, le coût estimé les comptait
  au plein tarif. Côté Claude, rien n'était enregistré dans `AiUsages`, seulement une ligne de journal.
- **Solution.**
  - Deux colonnes dans `AiUsages` : `CacheReadTokens` et `CacheWriteTokens` (migration `AiUsageCacheTokens`).
  - Gemini : lecture de `cachedContentTokenCount`.
  - Claude : chaque appel est enregistré, cache compris.
  - Tarifs réglables : `Pricing:TextCachedInput`, `ClaudeInput`, `ClaudeOutput`, `ClaudeCacheRead`,
    `ClaudeCacheWrite`.
- **Fichiers :** `AiUsageLog.cs`, `GeminiCoachService.cs`, `ClaudeCoachService.cs`, `Data/Entities.cs`, la migration.
- **Justification.** Il s'agit de comptabilité uniquement, sans aucun effet sur les requêtes (test d'égalité des
  corps).
- **Impact.** Aucune économie en soi. Cela permettra de **mesurer** les économies réelles des points 1 et 2 dès que
  le quota sera rétabli.

## C. Pistes non mises en œuvre (à valider par des tests IA)

| Piste | Gain possible | Pourquoi elle n'est pas appliquée |
|---|---|---|
| **Cache implicite Gemini** | Aucun aujourd'hui | Automatique sur Gemini 2.5 et plus, sans code à écrire. Mais le minimum est de 4 096 tokens pour les modèles Flash récents (documentation Gemini) et nos requêtes en font environ 1 000 à 2 000. Il faudrait regrouper beaucoup plus de contenu fixe en tête de requête, donc **changer les prompts**. |
| **Historique des scènes avec Gemini** | Cache des longues scènes | La fenêtre glissante de 16 messages change le début de la requête à chaque tour une fois dépassée, ce qui empêche le cache même au-dessus du seuil. La modifier change ce que voit le modèle. |
| **Cache explicite Gemini** (`cachedContents`) | Faible | Coût de stockage à l'heure, et minimum de tokens non atteint. |
| **Raccourcir les consignes**, réduire `maxOutputTokens`, comparer `Corrections:Samples`, changer de modèle ou de niveau de raisonnement | Variable | Interdit sans comparaison de qualité. |
| **Ordre du contexte** (mettre le contexte de scène après la consigne fixe côté Gemini) | Préfixe commun plus long | Change l'ordre du prompt. |
| **Nouvel essai sur 429 « quota du jour épuisé »** | Aucun token (les refus ne sont pas facturés) | Le gestionnaire de résilience réessaie 2 fois. Ce n'est pas une dépense, juste de la charge inutile. À traiter pour la fiabilité, pas pour le coût. |
| **Délai par essai de 30 s, puis nouvel essai** | Évite une double facturation rare | Une génération qui dépasse 30 s est abandonnée puis relancée, alors que la première peut avoir été facturée. Fréquence inconnue sans mesure ; allonger le délai change le comportement en cas de panne. |
| **Double clic sur « Terminer » ou sur « Envoyer »** | 1 bilan ou 1 réplique en double | Deux requêtes simultanées peuvent générer deux fois. Le front désactive déjà les boutons pendant l'envoi ; un verrou serveur serait possible, mais aucun double n'a été observé. |
| **Batch API (Claude, −50 %)** | Fort sur la génération de parties | Les parties sont générées à la demande. Il faudrait les pré-générer en lot, ce qui change le fonctionnement de la réserve. |

## D. Bilan

- **Économies garanties par le mécanisme :**
  - Plus de génération audio en double pour une même phrase demandée en même temps (prouvé par test : 3 générations
    devenaient 1).
  - Avec Claude, la relecture du cache est facturée 0,05 × au lieu de 1 × pour tout ce qui précède dans une scène, et
    pour la consigne du correcteur, dès que deux requêtes partagent ce début en moins de 5 minutes.
- **Réduction du coût sans réduction du nombre de tokens :** le cache Claude. Le modèle reçoit et lit exactement les
  mêmes tokens ; seul leur prix change.
- **Économies potentielles non mesurées :** le montant réel dépend du trafic (doubles demandes de voix, rythme des
  répliques). La table `AiUsages` permet désormais de les chiffrer.
- **À mesurer quand le quota sera rétabli :**
  1. Avec Claude, vérifier sur deux répliques successives que `CacheReadTokens > 0` dans `AiUsages`.
  2. Suivre la part `CacheReadTokens / InputTokens`.
  3. Évaluer les pistes de la partie C par comparaison de qualité.
- **Gemini, fournisseur actuel :** aucune requête n'a changé. Gemini ne profite pas du cache aujourd'hui, à cause de
  son seuil de 4 096 tokens.

Sources :
- [Anthropic, prompt caching](https://platform.claude.com/docs/en/build-with-claude/prompt-caching)
- [Gemini API, context caching](https://ai.google.dev/gemini-api/docs/caching)
