# Fournisseurs gratuits pour les tests, payants pour la production

*Recherche du 6 décembre 2026, sans aucun appel aux modèles et sans modification du code. Les marques [officiel], [calcul], [hypothèse], [estimation] et [conclusion] ont le même sens que dans [`rapport-recherche-vocale.md`](rapport-recherche-vocale.md). Les citations sont traduites ou abrégées. Les liens mènent aux pages lues ce jour-là.*

---

## Réponse courte [conclusion]

1. **On peut tout tester gratuitement, sans crédit de bienvenue, avec des fournisseurs qui sont aussi ceux de la production.**

   | Usage pendant les tests | Fournisseur | Ce qui est gratuit |
   |---|---|---|
   | Reconnaissance | **Groq Whisper** (plan gratuit) | 8 h d'audio par jour |
   | Voix | **Google Cloud Text-to-Speech** (palier gratuit permanent) | 4 M de caractères WaveNet par mois, 1 M de caractères Chirp 3 HD par mois |
   | Réponse | **Gemini** (quotas gratuits), avec **Groq `gpt-oss-20b`** en relais | — |
   | Conversation vocale de référence | **Gemini Live** (quotas gratuits) | — |

   Pour passer en production, on change de **clé**, pas de **code**.
2. **Une seule brique ne peut pas être testée gratuitement : Claude Haiku 5.5**, recommandé dans `architecture-recommandee.md`. Anthropic n'a pas d'offre gratuite. Son évaluation devient donc **la première étape de la phase 2**, avec quelques dollars. Si elle échoue, Gemini Flash-Lite payant prend le relais, et celui-là aura déjà été testé gratuitement.
3. **Les conditions gratuites de Gemini posent deux problèmes de fond :**
   - **Les données gratuites servent à Google.** Les prompts et les réponses envoyés gratuitement servent à améliorer ses produits, et des **réviseurs humains** peuvent les lire. En dev, il faut donc **uniquement des données synthétiques**.
   - **Restriction d'âge.** Les conditions de l'API Gemini, gratuite **comme payante**, interdisent un service « pouvant être consulté par des personnes de moins de 18 ans ». **Si Coach-Langues accepte des mineurs, l'API Gemini ne peut pas servir en production, même payante.** C'est un argument de plus pour Claude Haiku et Google Cloud TTS en production, sous réserve de vérifier leurs propres règles sur les mineurs.
4. **Production :** pour chaque fournisseur retenu, une garantie **contractuelle** de non-entraînement a été trouvée : Anthropic, Groq, Google payant (Gemini payant, Vertex AI, Cloud Speech), OpenAI et Azure. **Ce n'est pas automatique ailleurs :**
   - **Deepgram :** les données servent par défaut, sauf `mip_opt_out=true` à chaque requête.
   - **Mistral :** un interrupteur à désactiver.
   - **Cartesia :** un formulaire de demande.
   - **AssemblyAI :** aucune possibilité de refus sur l'offre gratuite.
   - **ElevenLabs :** la non-conservation est réservée à l'offre Entreprise.

---

## 1. Phase 1 : offres gratuites permanentes

Les crédits de bienvenue ponctuels sont écartés comme offres permanentes : Deepgram (200 $), AssemblyAI (50 $), Cerebras (5 $ pendant 30 jours), crédits startup.

### 1.1 Retenus

| Fournisseur et brique | Quota gratuit [officiel] | Ce que ça permet de tester [calcul] | Diffusion en continu | Données et conditions [officiel] | Passage au payant |
|---|---|---|---|---|---|
| **Groq, `whisper-large-v3-turbo`** (reconnaissance) | 20 req/min, **2 000 req/jour**, **7 200 s d'audio par heure**, **28 800 s par jour** ([rate-limits](https://console.groq.com/docs/rate-limits), onglet *Free Plan Limits*) | **8 h de parole d'apprenant par jour** : largement assez | Non : un fichier par phrase, ce qui convient au pipeline avec détection de fin de parole dans le navigateur | Contrat de services, § 4.2 : interdiction d'utiliser les entrées et sorties pour l'entraînement. Rien n'est conservé par défaut, sauf jusqu'à 30 jours pour les abus. Conservation nulle activable par tous. Accord de traitement des données (DPA) avec clauses contractuelles types (CCT) européennes. ([your-data](https://console.groq.com/docs/your-data.md), [contrat](https://console.groq.com/docs/legal/services-agreement), [DPA](https://console.groq.com/docs/legal/customer-data-processing-addendum)) | Même API et même code : plan Developer, 0,04 $/h, 400 req/min. **Déjà utilisé par l'app pour les dictées.** |
| **Groq, `openai/gpt-oss-20b`** (modèle de texte de relais) | 30 req/min, 1 000 req/jour, 8 000 tokens/min, **200 000 tokens/jour** | Environ 140 répliques par jour à 1 400 tokens d'entrée : **≈ 45 min de conversation par jour**. Relais quand le quota Gemini est épuisé. | Oui (réponses en flux) | Mêmes conditions que ci-dessus | Plan Developer, 0,17 / 0,36 $/M |
| **Gemini API** : `gemini-3.5-flash-lite`, `gemini-3.8-live`, `gemini-3.1-flash-tts-preview`, `gemini-3.8-flash-lite-tts`, `gemini-3.5-transcribe-live` | « Free of charge » pour tous ces modèles ([pricing](https://aistudio.google.com/docs/pricing)). **Plafonds par projet affichés dans AI Studio**, non publiés modèle par modèle. Ils se remettent à zéro à minuit, heure du Pacifique ([rate-limits](https://aistudio.google.com/docs/rate-limits)). | **Toute l'application actuelle**, y compris l'appel Live de référence. C'est ce quota qui est épuisé en ce moment. | Oui (Live, WebSocket) | **Gratuit : « Used to improve our products : Yes ».** Des réviseurs humains peuvent lire les échanges. « Ne transmettez aucune information sensible, confidentielle ou personnelle. » **Exception :** pour un développeur résidant dans l'EEE, au Royaume-Uni ou en Suisse, les règles de données du payant s'appliquent aussi au gratuit. **Moins de 18 ans : interdit**, gratuit comme payant. ([conditions](https://aistudio.google.com/docs/terms)) | Même clé de projet, facturation activée. **Obligatoire** pour des utilisateurs de l'EEE : « Vous ne pouvez utiliser que les Services payants » pour eux. |
| **Google Cloud Text-to-Speech** (voix) | Palier mensuel permanent : Standard et **WaveNet 4 M de caractères**, Neural2, Polyglot, **Chirp 3 HD** et Studio 1 M chacun. Les voix Gemini TTS de Cloud n'ont pas de palier gratuit. ([tarifs](https://cloud.google.com/text-to-speech/pricing)) | WaveNet : ≈ **85 h de voix d'IA par mois**. Chirp 3 HD ou Neural2 : ≈ **21 h** chacune, assez pour le **test d'écoute**. | Oui (synthèse en flux pour Chirp 3 HD [estimation, à confirmer]) | Conditions Google Cloud, avec l'avenant de traitement des données Cloud. Compte de facturation exigé, même à 0 €. | Même API, au-delà du palier : WaveNet 4 $/M, Neural2 16 $/M, Chirp 3 HD 30 $/M |
| **Google Cloud Speech-to-Text** (reconnaissance, en secours) | Minutes gratuites par mois et par compte, affichées « 0,00 $ (Free) » sans quantité lisible ([tarifs](https://cloud.google.com/speech-to-text/pricing)) | À vérifier dans la console | Oui | **Pas de journalisation par défaut.** Les données ne servent à l'entraînement que si on active la journalisation en échange d'une remise. ([data-logging](https://docs.cloud.google.com/speech-to-text/docs/data-logging)) | Même API, 0,016 $/min |
| **Azure Speech, palier F0** | **5 h de reconnaissance par mois**, **0,5 M de caractères** de voix neuronale par mois ([tarifs](https://azure.microsoft.com/en-us/pricing/details/speech/)). **1 seule reconnaissance simultanée**, 20 synthèses par minute, non ajustable ([quotas](https://learn.microsoft.com/en-us/azure/ai-services/speech-service/speech-services-quotas-and-limits)). | Tests ponctuels de voix (≈ 10 h par mois) et **évaluation de la prononciation** | Oui | Temps réel : « aucune donnée n'est stockée » ([STT](https://learn.microsoft.com/en-us/legal/cognitive-services/speech-service/speech-to-text/data-privacy-security), [TTS](https://learn.microsoft.com/en-us/legal/cognitive-services/speech-service/text-to-speech/data-privacy-security)). Le DPA Microsoft s'applique. | Même ressource, palier S0 |
| **Open source local** : faster-whisper, Chatterbox Multilingual, Silero VAD | Gratuit, sur la machine du développeur | Le pipeline auto-hébergé (C1) et la **capacité réelle d'un GPU** | Oui | **Aucune donnée ne sort** : on peut y passer de vrais enregistrements avec l'accord de la personne | Même service Python, déployé sur un GPU Hetzner |

### 1.2 Utilisables en appoint

| Fournisseur | Quota [officiel] | Limites | Pourquoi seulement en appoint |
|---|---|---|---|
| Cloudflare Workers AI | **10 000 « neurons » par jour**, remis à zéro à 00:00 UTC ([tarifs](https://developers.cloudflare.com/workers-ai/platform/pricing/)) | Whisper turbo : 46,63 neurons par minute, soit ≈ 214 min/jour [calcul]. Deepgram Nova-3 : ≈ 21 min/jour. Aura-1 : ≈ 7 300 caractères/jour. Reconnaissance : 720 req/min ([limites](https://developers.cloudflare.com/workers-ai/platform/limits/)). | Conditions de données non vérifiées. MeloTTS ne couvre pas toutes nos langues [estimation]. La page contenait une instruction adressée aux agents IA, ignorée. |
| OpenRouter, modèles `:free` | 20 req/min, **50 req/jour** (1 000 seulement après un achat de 10 crédits) ([limites](https://openrouter.ai/docs/api-reference/limits)) | Trop peu | Conditions de données propres à chaque fournisseur, souvent avec journalisation |
| Cartesia, offre Free | 20 000 crédits par mois, soit ≈ 26 min de voix [calcul]. 2 synthèses simultanées. ([tarifs](https://cartesia.ai/pricing)) | « Commercial use needs a paid plan » | Entraîne sur les contenus, sauf demande de retrait ([confidentialité](https://cartesia.ai/legal/privacy)) |
| ElevenLabs, offre Free | 10 000 crédits par mois, soit ≈ 10 min ([tarifs](https://elevenlabs.io/pricing)) | Pas de licence commerciale | Mode sans conservation réservé à l'offre Entreprise ([ZRM](https://elevenlabs.io/docs/developers/resources/zero-retention-mode)) |

### 1.3 Écartés pour la phase gratuite

| Fournisseur | Raison [officiel] |
|---|---|
| **Anthropic (Claude)** | Aucun palier gratuit : les paliers vont de Start à Custom ([rate-limits](https://platform.claude.com/docs/en/api/rate-limits)) |
| **Mistral** | Le « Free mode » ne comprend « aucun usage de l'API » : les requêtes échouent avec un code 402 ([usage-limits](https://docs.mistral.ai/admin/billing-usage/usage-limits.md)) |
| **OpenAI** | Aucun quota gratuit trouvé. La ligne « Free » de la page des limites ne donne aucun crédit. ([rate-limits](https://developers.openai.com/api/docs/guides/rate-limits)) |
| **Hugging Face Inference Providers** | Crédits mensuels des comptes gratuits : « None » ([tarifs](https://huggingface.co/docs/inference-providers/pricing)). Les **modèles** restent téléchargeables gratuitement pour un usage local. |
| **Deepgram, AssemblyAI, Cerebras** | Crédits de bienvenue ponctuels seulement ([Deepgram](https://deepgram.com/pricing), [AssemblyAI](https://www.assemblyai.com/pricing), [Cerebras](https://inference-docs.cerebras.ai/support/rate-limits)). En plus, AssemblyAI : « les utilisateurs gratuits ne peuvent pas refuser » le partage de leurs données ([FAQ](https://assemblyai.com/docs/faq/how-to-opt-out-of-data-sharing-for-our-model-improvement-program)). |

**Ces quotas suffisent-ils pour une validation sérieuse ? [conclusion]** Oui pour la reconnaissance (8 h par jour) et pour la voix (85 h WaveNet et 21 h Chirp 3 HD par mois). Pour le modèle de texte, ils sont serrés : les quotas Gemini, plus 45 min par jour de relais Groq. Ils suffisent pour un développeur et des tests automatisés, pas pour un test avec 20 personnes en même temps. Il ne faut **pas multiplier les projets ou les comptes** pour contourner les plafonds : les conditions des fournisseurs l'interdisent [estimation, d'après l'usage courant de ces conditions].

---

## 2. Phase 2 : confidentialité des offres payantes

| Fournisseur et offre | Entraînement sur nos données | Conservation | Conservation nulle (ZDR) | DPA | UE |
|---|---|---|---|---|---|
| **Anthropic, API** | **Interdit par contrat** : « Anthropic may not train models on Customer Content » ([conditions commerciales](https://www.anthropic.com/legal/commercial-terms)) | **Aucune par défaut**, sauf pour les « Covered Models » (Fable et Mythos : 30 jours ; Haiku n'en fait pas partie). Contenus signalés : jusqu'à 2 ans. ([rétention](https://platform.claude.com/docs/en/manage-claude/api-and-data-retention)) | Sur demande au service commercial | Intégré aux conditions. **Anthropic Ireland** contracte pour l'EEE. | `inference_geo` existe (« us », « global ») ; **région UE non confirmée** |
| **Groq** | **Interdit par contrat** (§ 4.2) | Aucune par défaut, jusqu'à 30 jours pour les abus | Activable par tous dans la console | Oui, avec CCT européennes, contractant **Groq UK** pour l'EEE | Traitement aux États-Unis « et dans d'autres pays ». Un point d'accès `api.eu.groqcloud.com` apparaît dans la console mais **n'est pas documenté**. |
| **Google, Gemini API payante** | Non : « n'utilise pas vos prompts… ni vos réponses pour améliorer ses produits » | « Pendant une durée limitée » pour les abus, durée non précisée, « dans tout pays » | — | Avenant Google « processor terms » | Non garanti. **Moins de 18 ans interdit.** |
| **Google, Vertex AI** (mêmes modèles Gemini) | Non, sans autorisation préalable | Cache ≤ 24 h, désactivable ([gouvernance](https://docs.cloud.google.com/vertex-ai/generative-ai/docs/data-governance)) | Oui (journalisation pour abus désactivable, cache coupé) | Avenant Cloud | Points d'accès régionaux [à confirmer par modèle]. Règles sur les mineurs à vérifier dans les conditions Cloud. |
| **Google Cloud TTS et STT** | STT : non, sauf journalisation activée volontairement. TTS : conditions Cloud [à confirmer]. | STT : pas de journalisation par défaut | — | Avenant Cloud | Régions disponibles [à confirmer] |
| **OpenAI, API** | Non (tableau : « No » pour tous les points d'accès) | 30 jours pour les abus | Sur approbation. Éligibles : `/v1/realtime`, `/v1/audio/*`, `/v1/responses`… ([your-data](https://developers.openai.com/api/docs/guides/your-data)) | Oui | **Oui** : `eu.api.openai.com`, +10 % sur les modèles récents ([résidence](https://developers.openai.com/api/docs/guides/data-residency)) |
| **Azure Speech et Azure OpenAI** | Azure OpenAI : non. Speech temps réel : rien n'est stocké. | Temps réel : aucune | Surveillance des abus modifiable sur demande. **N'existera plus pour les modèles publiés après le 1er novembre 2026.** ([Azure OpenAI](https://learn.microsoft.com/en-us/azure/ai-foundry/responsible-ai/openai/data-privacy)) | DPA Microsoft | **Oui** (géographie choisie, zone de données UE) |
| **Mistral** | **Oui, sauf refus** via l'interrupteur « Data usage for improving our services » ([aide](https://help.mistral.ai/en/articles/455207-can-i-opt-out-of-my-input-or-output-data-being-used-for-training)). Le DPA prévoit l'entraînement « unless Customer… opted-out ». | Durée du contrat | Sur demande, à l'usage, pour l'audio aussi. **Exclut les préversions** (Voxtral TTS 3) ([ZDR](https://docs.mistral.ai/admin/monitor-comply/zero-data-retention)). | Oui, société française ([DPA](https://legal.mistral.ai/terms/data-processing-addendum)) | Hébergement non précisé dans le DPA |
| **Deepgram** | **Oui par défaut** : « We may also use Your Content to improve » ([CGU](https://deepgram.com/tos) § 3.2). Refus avec `mip_opt_out=true` **à chaque requête** ([MIP](https://developers.deepgram.com/docs/the-deepgram-model-improvement-partnership-program)). | Durée du traitement si refus | — | — | — |
| **ElevenLabs** | — | — | Offre Entreprise seulement | — | — |
| **Cartesia** | **Oui par défaut**, refus sur formulaire | — | Non trouvé | — | — |

**Obligations RGPD à prévoir pour la production [conclusion, non juridique] :**

1. **Signer ou accepter le DPA** de chaque fournisseur retenu, et tenir la **liste des sous-traitants** dans la politique de confidentialité, à côté de Brevo et de l'hébergeur.
2. **Encadrer les transferts hors UE** : CCT pour Groq, Anthropic, Google et OpenAI. Le signaler dans la politique de confidentialité.
3. **Minimisation :** n'envoyer que la phrase et le contexte de la scène. Jamais d'email, de nom ni d'identifiant de compte dans les requêtes aux modèles.
4. **Conservation nulle** activée là où elle est gratuite (Groq). Demandée à Anthropic quand le volume le justifie.
5. **Voix :** un enregistrement vocal est une donnée personnelle. Ce n'est pas une donnée biométrique tant qu'il ne sert pas à identifier la personne. Il ne faut **pas conserver l'audio** des appels côté application, seulement le texte, comme aujourd'hui.
6. **Mineurs :** décider qui peut s'inscrire, puis choisir des fournisseurs dont les conditions l'autorisent. Gemini API exclut les moins de 18 ans. Les règles d'Anthropic et de Google Cloud sont à vérifier avant le lancement.

---

## 3. Architecture pour basculer sans réécrire

**L'existant [mesuré : lecture du code] :**

- `ICoachAiService` existe déjà, avec deux implémentations, Gemini et Claude, choisies par `Ai:Provider` dans `Program.cs`.
- `ILiveVoiceClient` isole Gemini Live.
- `SpeechTranscriber` appelle une API Whisper compatible OpenAI (Groq), configurable par `Speech:WhisperApiKey` et `Speech:WhisperModel`.
- `SpeechSynthesizer` appelle Gemini TTS.
- `AiUsageLog` enregistre tokens et coûts, avec des tarifs dans `Pricing:*`.

La base est donc bonne. Il manque une couche uniforme pour la reconnaissance et la voix, la notion de **palier** (gratuit ou payant) et le suivi des quotas.

### 3.1 Interfaces (dans `api/Services/Providers/`)

```csharp
public interface ISpeechToText   { string Name { get; } Task<SttResult> TranscribeAsync(ReadOnlyMemory<byte> audio, string mime, string language, string? hint, CancellationToken ct); }
public interface ITextToSpeech   { string Name { get; } IAsyncEnumerable<ReadOnlyMemory<byte>> SynthesizeAsync(string text, string language, string voice, CancellationToken ct); }
public interface IChatModel      { string Name { get; } IAsyncEnumerable<string> StreamReplyAsync(ChatRequest request, CancellationToken ct); }   // utilisé par ICoachAiService
public interface ILiveVoiceClient { /* existant : Gemini Live, référence de qualité */ }
```

**Implémentations prévues :**

| Interface | Implémentations |
|---|---|
| `ISpeechToText` | `GroqWhisperStt` (l'actuel `SpeechTranscriber`, extrait), `GoogleCloudStt`, `LocalWhisperStt` (service Python local) |
| `ITextToSpeech` | `GoogleCloudTts`, `GeminiTts` (l'actuel `SpeechSynthesizer`, extrait), `LocalChatterboxTts` |
| `IChatModel` | `GeminiChat`, `ClaudeChat`, `GroqChat` |

Le métier (scènes, corrections, appels, crédits) ne connaît **que les interfaces**. Une fabrique `ProviderRouter` choisit l'implémentation selon la configuration et l'état des quotas.

### 3.2 Configuration centralisée

Une seule section, dans `appsettings.{Environment}.json`. Les clés n'y figurent pas.

```json
"Providers": {
  "Stt":  { "Use": "groq",   "Fallback": ["google-stt"] },
  "Chat": { "Use": "gemini", "Fallback": ["groq-chat"], "Corrections": "gemini" },
  "Tts":  { "Use": "google-tts", "Voice": "wavenet", "Fallback": ["gemini-tts"] },
  "Call": { "Engine": "live" },
  "Catalog": {
    "groq":       { "Enabled": true, "Tier": "free", "Model": "whisper-large-v3-turbo", "DailyLimit": { "AudioSeconds": 28800, "Requests": 2000 } },
    "groq-chat":  { "Enabled": true, "Tier": "free", "Model": "openai/gpt-oss-20b",     "DailyLimit": { "Tokens": 200000 } },
    "gemini":     { "Enabled": true, "Tier": "free", "Model": "gemini-3.5-flash-lite" },
    "google-tts": { "Enabled": true, "Tier": "free", "MonthlyLimit": { "Characters": 4000000 } },
    "claude":     { "Enabled": false, "Tier": "paid", "Model": "claude-haiku-5-5" }
  }
}
```

`Call:Engine` vaut `live` (Gemini Live, l'existant) ou `pipeline`.

**Règles :**

- **Développement :** `appsettings.Development.json`, avec `Tier: free` partout. Clés dans les **user-secrets**, comme la clé Brevo aujourd'hui.
- **Production :** `appsettings.Production.json`, avec `Tier: paid`. Clés dans les **variables d'environnement Render**, nommées `Providers__Catalog__groq__ApiKey`, etc.
- **Clés et projets séparés.** Un projet Google sans facturation pour le dev, un projet facturé pour la production. Deux organisations Groq. Une clé ne passe **jamais** d'un environnement à l'autre.
- **Garde-fou au démarrage.** En environnement `Production`, l'API **refuse de démarrer** si un fournisseur activé est en `Tier: free`. Il est ainsi impossible d'envoyer des données réelles à une offre gratuite par erreur.
- **Désactiver un fournisseur** (`Enabled: false`) bascule automatiquement sur le premier relais disponible, sans changement métier.

### 3.3 Quotas, consommation et coûts par fournisseur

**Champs à ajouter à `AiUsage` :**

- `Provider` (`groq`, `gemini`, `google-tts`…) ;
- `Tier` (`free` ou `paid`) ;
- `AudioSeconds` (reconnaissance) ;
- `Characters` (voix).

Le coût est calculé à partir de `Pricing:{fournisseur}:{modèle}`, le mécanisme actuel étendu. En gratuit, le coût est noté 0 $, et le « coût équivalent payant » est enregistré à part, pour savoir ce que les tests auraient coûté.

**`QuotaGuard` :**

- Il additionne la consommation du jour ou du mois par fournisseur, à partir de `AiUsage`, avec un cache en mémoire.
- À **80 %** du quota gratuit, il journalise un avertissement. À **100 %**, il passe au relais.
- Sans relais, il renvoie un message clair : « quota de test atteint, réessayez demain ». Jamais d'erreur 500.
- En production, les mêmes compteurs servent de **plafonds budgétaires**, en dollars par jour et par fournisseur.

**Page d'administration :** la consommation et le coût par fournisseur, par jour et par fonctionnalité. Cela prolonge la mesure déjà faite pour l'étude financière.

### 3.4 Données de test

- En dev : comptes de démonstration et scènes de la base de dev, **conversations écrites ou enregistrées par l'équipe**, aucune copie de la base de production.
- Les enregistrements d'apprenants réels, utiles pour tester la fidélité des transcriptions aux fautes, ne passent que par le **Whisper local**, ou par un fournisseur payant sans entraînement, avec l'accord écrit de la personne.

---

## 4. Tableau comparatif

| Composant | Fournisseur gratuit pour les tests | Quota gratuit [officiel] | Fournisseur payant pour la production | Tarif [officiel] | Garantie de confidentialité [officiel] |
|---|---|---|---|---|---|
| **Reconnaissance (STT)** | Groq `whisper-large-v3-turbo`. Secours : Whisper local. | 2 000 req/jour, 7 200 s/h, 28 800 s/jour | **Groq**, même modèle, plan Developer. Alternative UE : Azure Speech. | 0,04 $/h, 10 s minimum par requête. Azure : 1 $/h. | Groq : non-entraînement contractuel, conservation nulle activable, DPA avec CCT, traitement aux États-Unis. Azure : rien n'est stocké en temps réel, UE possible. |
| **Modèle de texte (LLM)** | Gemini 3.5 Flash-Lite (quota gratuit). Relais : Groq `gpt-oss-20b`. | Gemini : plafonds par projet dans AI Studio. Groq : 1 000 req/jour et 200 000 tokens/jour. | **Claude Haiku 5.5**, après une évaluation payante de quelques dollars. Repli : Gemini Flash-Lite payant, de préférence sur Vertex AI. | Haiku : 0,10 / 0,50 $/M. Flash-Lite : 0,30 / 2,50 $/M. | Anthropic : non-entraînement contractuel, rien n'est conservé par défaut, DPA, Anthropic Ireland. Gemini payant : pas d'amélioration produit, **interdit aux moins de 18 ans**. |
| **Synthèse vocale (TTS)** | Google Cloud TTS (WaveNet, Neural2, Chirp 3 HD). Gemini TTS gratuit. Chatterbox local. | WaveNet et Standard : 4 M de caractères par mois. Neural2 et Chirp 3 HD : 1 M par mois. | **Google Cloud TTS**, voix choisie au test d'écoute. Puis Chatterbox auto-hébergé vers 500 abonnés. | WaveNet 4 $/M, Neural2 16 $/M, Chirp 3 HD 30 $/M | Conditions et avenant Google Cloud [non-entraînement pour TTS à confirmer]. Auto-hébergé : aucune donnée ne sort. |
| **Conversation vocale en continu** | Gemini Live (`gemini-3.8-live`, quota gratuit) comme référence. Pipeline local : Silero VAD, faster-whisper, Chatterbox. | Gemini : plafonds par projet. Local : illimité. | **Pipeline maison** (Groq, Haiku, Google TTS) relayé par `CallRelay` en WebSocket. Gemini Live payant gardé en secours uniquement. | Pipeline : ≈ 0,15 à 0,29 $/h selon la voix. Gemini Live : 0,73 $/h et plus. | Celles de chaque brique. Gemini Live : mêmes réserves que Gemini, dont la règle des moins de 18 ans. |

---

## 5. Plan de migration entre les deux phases

| Étape | Phase | Contenu | Coût | Fin de l'étape |
|---|---|---|---|---|
| 1 | Gratuit | Extraire les interfaces `ISpeechToText`, `ITextToSpeech`, `IChatModel`, la section `Providers` et le garde-fou de démarrage, **sans changer le comportement**. Gemini, Groq Whisper et Gemini TTS restent actifs. | 0 € | Tests existants verts, instantanés des requêtes identiques |
| 2 | Gratuit | Ajouter `GoogleCloudTts`, `GroqChat`, `QuotaGuard` et les champs `Provider`, `Tier`, `AudioSeconds`, `Characters` dans `AiUsage` | 0 € | Le relais fonctionne quand Gemini renvoie un 429 |
| 3 | Gratuit | Construire le pipeline d'appel (`Call:Engine = pipeline`) : détection de fin de parole dans le navigateur, Groq Whisper, Gemini Flash-Lite, Google TTS. Données synthétiques seulement. | 0 € | Latence et coupures mesurées. Gemini Live reste en place. |
| 4 | Gratuit | Test d'écoute (WaveNet, Neural2, Chirp 3 HD, Gemini TTS, Chatterbox local) et test de fidélité des transcriptions aux fautes (Whisper local, enregistrements de l'équipe) | 0 € | Voix et moteur de reconnaissance choisis |
| 5 | **Payant** | Créer les comptes de production séparés. Accepter les DPA. Activer la conservation nulle chez Groq. Remplir la liste des sous-traitants. **Évaluer Claude Haiku 5.5** sur les conversations synthétiques. | Quelques dollars (évaluation) | Haiku validé, sinon Flash-Lite payant retenu |
| 6 | Payant | `appsettings.Production.json` en `Tier: paid`, clés Render, plafonds budgétaires dans `QuotaGuard`. Pipeline activé pour un petit groupe, puis pour tous. | Usage réel | Coût par heure conforme au script, à ±30 % |
| 7 | Payant | Auto-hébergement de la reconnaissance et de la voix vers 500 abonnés (voir `architecture-recommandee.md`) | GPU | Banc d'essai validé |

**Ce qui change au passage en production : uniquement de la configuration.**

- les clés ;
- `Tier` ;
- éventuellement `Chat.Use: claude` ;
- les plafonds.

Le code des scènes, des corrections, des crédits et des appels ne change pas.

---

## À vérifier avant la production

1. **L'application est-elle déjà ouverte à de vrais utilisateurs avec une clé Gemini gratuite ?** Si oui, c'est contraire aux conditions pour des utilisateurs de l'EEE, et leurs échanges peuvent servir à Google. Il faut alors activer la facturation sur ce projet ou basculer.
2. **Mineurs :** fixer l'âge minimal d'inscription, puis vérifier les règles d'Anthropic et de Google Cloud (TTS, Vertex AI).
3. **Région UE** pour Anthropic (`inference_geo`), Groq (point d'accès européen) et Vertex AI : à confirmer avec chaque fournisseur si l'hébergement en UE devient une exigence.
4. **Google Cloud TTS** : confirmer par écrit le non-entraînement dans les conditions spécifiques du service.
5. **Quotas Gemini gratuits** : relever ceux du projet dans AI Studio, page « Rate limits ». Ils ne sont pas publiés modèle par modèle.

---

## Étape 1 réalisée (6 décembre 2026)

**Ce qui est en place, sans changement de comportement :**

| Fichier ou réglage | Contenu |
|---|---|
| `api/Services/Providers/ProviderSettings.cs` | Section `Providers` et `ProviderGuard` |
| `SpeechToText.cs` | `ISpeechToText`, avec `whisper` et `chat-model` |
| `TextToSpeech.cs` | `ITextToSpeech`, avec `gemini-tts` |
| `SpeechTranscriber` et `SpeechSynthesizer` | Passent par ces interfaces |

**Forme retenue, plus simple que l'esquisse de la section 3.2 :**

- **Les clés ne bougent pas** (`Gemini:ApiKey`, `Speech:WhisperApiKey`, `Anthropic:ApiKey`). Les variables Render actuelles restent donc valables.
- **L'offre se déclare par compte**, dans `Providers:Accounts:{gemini|whisper|anthropic}`, avec deux champs : `Tier` (`free` ou `paid`) et `Enabled`.
- **Le choix des moteurs :**

| Réglage | Valeurs |
|---|---|
| `Providers:Stt:Use` et `Fallback` | `whisper`, `chat-model` |
| `Providers:Tts:Use` | `gemini-tts`, `none` |
| `Providers:Chat:Use` | `gemini`, `claude`. Sans ce réglage, l'ancien `Ai:Provider` s'applique. |

- **En développement**, `appsettings.Development.json` déclare `gemini` et `whisper` en `free`.
- **En production :**
  - un compte sollicité déclaré `free` **empêche le démarrage** ;
  - un compte non déclaré donne seulement un avertissement dans les journaux.
- **Une fois la facturation activée**, ajouter sur Render : `Providers__Accounts__gemini__Tier=paid` et `Providers__Accounts__whisper__Tier=paid`.
- **`IChatModel`, en réponses diffusées en continu**, viendra avec le pipeline d'appel (étape 3). Aujourd'hui, `ICoachAiService` joue déjà ce rôle.

## Étape 2 réalisée (6 décembre 2026)

**Nouveaux moteurs :**

| Fichier | Contenu |
|---|---|
| `api/Services/Providers/TextToSpeech.cs` | `GoogleCloudTextToSpeech` (moteur `google-tts`), sortie WAV 24 kHz |
| `api/Services/Providers/GroqCoachService.cs` | `GroqCoachService`, relais de conversation compatible OpenAI (`openai/gpt-oss-20b`), et `FallbackCoachAiService` |
| `api/Services/Providers/QuotaGuard.cs` | Plafonds par compte, alerte à 80 %, bascule à 100 %, pause d'une minute après un refus « trop de requêtes » |

**Voix Google Cloud :**

- **Voix par défaut**, voix WaveNet : `en-US-Wavenet-F`, `fr-FR-Wavenet-F`, `es-ES-Wavenet-F`, `de-DE-Wavenet-G` et `ar-XA-Wavenet-A`. Chacune se remplace par `GoogleTts:Voices:{langue}` (par exemple `fr-FR-Chirp3-HD-Kore`).
- **Cache :** l'étiquette contient la voix. Changer de voix ne ressert donc pas l'ancien audio.
- **En cas d'échec,** le moteur rend la main et le suivant de la chaîne lit (voix Gemini, puis le navigateur).
- **À vérifier :** l'authentification de Cloud Text-to-Speech par **clé d'API** n'est pas confirmée par la documentation consultée. Si Google la refuse, la voix Gemini prend le relais automatiquement.

**Relais de conversation :**

- **Ce que le relais prend en charge :** il reçoit les mêmes consignes, le même contexte et les mêmes schémas de réponse.
- **Schéma en mode non strict :** nos schémas ont des champs facultatifs, que le mode strict refuse.
- **Raisonnement :** `reasoning_effort` est réglé à `low`, et le raisonnement n'est pas renvoyé.
- **Quand il s'active :**
  - le modèle principal refuse pour « trop de requêtes » ;
  - ou le quota déclaré du modèle principal est atteint.
- **La transcription reste au modèle principal.**
- **En production,** un relais déclaré `free` empêche le démarrage, comme tout compte gratuit sollicité.

**Quotas :**

- **Déclaration**, dans `Providers:Accounts:{compte}:Limits:{Daily|Monthly}:{Requests|Tokens|AudioSeconds|Characters}`.
- **Calcul de la consommation :** elle est relue dans `AiUsages`, par fournisseur, depuis le début du jour ou du mois (UTC), et gardée en mémoire 15 secondes.
- **Un moteur dont le quota est atteint** passe en fin de chaîne. Il n'est donc sollicité qu'en dernier recours.

**Mesure :**

- **`AiUsages` reçoit quatre nouvelles colonnes :** `Provider`, `Tier`, `AudioSeconds` et `Characters`. La migration est `AiUsageProvider`.
- **La colonne de coût** contient toujours le **prix payant équivalent**, même sur une offre gratuite. `Tier` indique si l'appel a réellement été facturé. Le passage en production se chiffre donc directement à partir de la phase de test.
- **Whisper** enregistre désormais chaque transcription : la durée vient de `verbose_json`, et le minimum facturé de 10 secondes est appliqué.

**Configuration de développement** (`appsettings.Development.json`) :

- **Voix :** `google-tts`, puis `gemini-tts`.
- **Conversation :** relais `groq`.
- **Plafonds**, repris des quotas gratuits officiels de la section 1 :
  - Whisper : 2 000 requêtes et 8 h d'audio par jour ;
  - Groq : 1 000 requêtes et 200 000 jetons par jour ;
  - Google TTS : 4 millions de caractères par mois.
- **Clés à ajouter** dans les secrets utilisateur : `Groq:ApiKey` et `GoogleTts:ApiKey`. Sans clé, le moteur est simplement ignoré.

**Tests :**

- **Garantie :** aucun appel réel, tout passe par de faux transports.
- **Ce qu'ils couvrent :**
  - la requête envoyée au relais ;
  - la bascule en cas de saturation, et l'absence de bascule sur une autre erreur ;
  - la requête envoyée à Google ;
  - le relais Google vers Gemini ;
  - le contournement de Google quand son quota est atteint ;
  - le contrôle de démarrage ;
  - le coût minimal de Whisper.

## Étape 3 réalisée (6 décembre 2026)

**Choix du moteur d'appel :** `Providers:Call:Use`.

| Valeur | Où | Fonctionnement |
|---|---|---|
| `gemini-live` | Par défaut, donc en production | Voix à voix, inchangé |
| `pipeline` | `appsettings.Development.json` | Transcription (chaîne `Stt`), modèle de conversation (`Chat`, avec son relais), voix (chaîne `Tts`) |

**Fichier :** `api/Services/Live/PipelineVoiceClient.cs`.

**Ce qui ne change pas :**

- Le pipeline respecte le même contrat que Gemini Live (`ILiveVoiceClient`).
- `CallRelay` reste identique : paiement par tranches de 10 s, sous-titres, script, correction en tâche de fond, durée maximale.
- Le navigateur n'est pas modifié.

**Ce qui diffère de l'esquisse de l'architecture 1 :**

- **La fin de parole est détectée sur le serveur**, pas dans le navigateur.
  - Méthode : énergie de trames de 20 ms, au-dessus du bruit de fond suivi en continu.
  - Silence toléré : celui de l'appel actuel, de 1,5 s en A1 à 0,6 s en C1/C2.
  - Une phrase ne compte qu'après 250 ms de voix : une toux ou un clic ne coupent pas le partenaire.
  - Conséquence : le micro reste en PCM 16 kHz, comme aujourd'hui. L'encodage Opus et la détection dans le navigateur pourront venir plus tard, pour réduire le débit montant.
- **La réplique du partenaire est générée d'un bloc**, puis lue **phrase par phrase**.
  - Les voix de toutes les phrases sont demandées en même temps, et chacune est envoyée dès qu'elle est prête.
  - Une réplique diffusée en continu par le modèle reste une optimisation possible si la latence mesurée l'exige.
- **Les répliques d'appel ne sont pas gardées dans la table des voix.** Elles sont uniques, et les garder conserverait des extraits de conversation.

**Comportement :**

| Situation | Effet |
|---|---|
| L'apprenant reprend la parole avant la fin de la transcription | Il n'avait pas fini : les deux morceaux sont transcrits ensemble. |
| L'apprenant coupe la parole pendant la réplique | La voix s'arrête. Ce qui a déjà été dit est gardé dans le script et dans le contexte du modèle (marqué « — »). |
| Le modèle échoue | La phrase entendue est gardée, et l'appel continue. |
| Une transcription ne contient aucun mot | Elle est ignorée (bruit, souffle). |
| « Répète » ou « Plus lentement », et le démarrage | Consignes écrites au partenaire, comme avec Gemini Live |

- **Le modèle est prévenu** que sa réplique est lue par une voix de synthèse, et que les phrases de l'apprenant viennent d'une reconnaissance automatique.
- **Mesure :** chaque réplique est enregistrée dans `AiUsages` sous l'action `call_turn`. La transcription et la voix sont enregistrées par leurs moteurs.

**Latence :** chaque tour écrit dans les journaux de l'API une ligne « Appel (pipeline) : première voix … ms après la fin de parole ». Elle donne la transcription, la réplique et la voix séparément. Le silence d'attente de fin de parole s'y ajoute.

**Reste à faire pour clore l'étape :** passer quelques appels de test en développement, avec des données synthétiques seulement, et relever ces lignes et les coupures ressenties.

**Tests :**

- **Données :** un micro synthétique (sons et silences générés) et de faux moteurs.
- **Ce qu'ils couvrent :**
  - la détection de fin de parole ;
  - les phrases transcrites ensemble ;
  - l'interruption ;
  - l'échec du modèle ;
  - le passage à 24 kHz ;
  - un appel complet à travers l'API, jusqu'à la correction.

### Mesures de l'étape 3 (6 décembre 2026, appels de test en développement)

**Ce qui a été mesuré :** 4 appels de test avec des contenus inventés, soit 16 répliques de l'apprenant, plus les ouvertures.

| Mesure, après la fin de parole détectée | Valeur |
|---|---|
| Première voix, médiane | **≈ 0,79 s** |
| Première voix, de la plus rapide à la plus lente | 0,56 à 1,04 s, plus 1 cas à 2,9 s |
| Transcription Whisper (Groq) | 0,17 à 0,37 s, sauf ce cas : 2,3 s |
| Réplique `gemini-3.5-flash-lite` | 0,36 à 0,62 s |
| Corrections | Trouvées en tâche de fond, sans ralentir l'appel |

- **À ajouter au délai ressenti :** l'attente du silence de fin de parole (1,2 s au niveau A2).
- **Ressenti de l'apprenant :** réponses rapides et pertinentes, mais **voix robotique**.

**Pourquoi la voix est robotique :** la voix Gemini gratuite a refusé toutes les demandes (« trop de requêtes »). Toutes les phrases ont donc été lues par la voix du navigateur.

**Conclusion :** l'objectif de latence de l'architecture 1 (0,9 à 1,6 s) est tenu, et même dépassé. Le point faible est la voix, ce qui fait de l'étape 4 (test d'écoute) la priorité.

**Options de voix sans facturation :**
- les voix « Natural » de Microsoft Edge, accessibles par le navigateur ;
- Chatterbox en local, avec une carte NVIDIA.

**Option avec facturation (carte) :** Google Cloud WaveNet ou Chirp 3 HD.
