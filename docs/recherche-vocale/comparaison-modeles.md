# Comparaison des fournisseurs et modèles vocaux

*Tarifs relevés le **6 décembre 2026** sur les pages officielles citées, en dollars, hors taxes, palier payant standard, sauf mention contraire.*

**Ce que veut dire chaque marque :**

- **[officiel]** : chiffre copié de la page du fournisseur.
- **[calcul]** : conversion faite par nous (par exemple, un prix au caractère traduit en prix à l'heure).
- **[estimation]** : appréciation non mesurée, à vérifier par un essai.

Aucun modèle n'a été appelé pendant cette recherche : la qualité et la latence n'ont pas été mesurées par nous.

**Repères de conversion [calcul] :**

| Grandeur | Valeur retenue | Origine |
|---|---|---|
| Une minute de voix | ≈ 780 caractères | « 750 to 800 credits per minute of audio », page tarifs de Cartesia |
| Audio Gemini | 25 tokens par seconde | page tarifs Gemini |
| OpenAI Realtime, voix de l'utilisateur | 1 token par 100 ms | guide des coûts OpenAI |
| OpenAI Realtime, voix de l'assistant | 1 token par 50 ms | guide des coûts OpenAI |

---

## 1. Modèles vocaux intégrés (speech-to-speech)

Un seul modèle écoute, comprend, répond et parle.

| Offre | Prix [officiel] | Facturation | Coût d'une heure, profil « autant l'un que l'autre » [calcul] | Source |
|---|---|---|---:|---|
| **Gemini 3.8 Live** (`gemini-3.8-live`, **actuel**) | Audio entrant 3,00 $/M (0,005 $/min). Audio sortant 12,00 $/M (0,018 $/min). Texte 0,75 / 4,50 $/M. | Tokens. Le contexte accumulé serait refacturé à chaque échange : signalé sur le forum officiel, non documenté. Pas de cache. | 0,73 $ (nominal) à 5,55 $ (refacturé) | [aistudio.google.com/docs/pricing](https://aistudio.google.com/docs/pricing) |
| OpenAI `gpt-realtime-mini` (et `-2.1-mini`) | Audio 10 $/M en entrée, 20 $/M en sortie, 0,30 $/M en cache. Texte 0,60 / 2,40 $/M. | « The entire conversation is sent to the model for each Response ». Cache automatique, sans garantie. | 1,99 $ | [developers.openai.com/api/docs/pricing](https://developers.openai.com/api/docs/pricing), [guide des coûts](https://developers.openai.com/api/docs/guides/realtime-costs) |
| OpenAI `gpt-realtime` (et `-2`, `-2.1`) | Audio 32 $/M en entrée, 64 $/M en sortie, 0,40 $/M en cache | idem | ≈ 6 à 7 $ | idem |
| OpenAI `gpt-live-1.1` | **0,05 $/min active**, 0,02 $/min en veille | À la seconde | 2,46 $ | idem |
| Deepgram Voice Agent, Standard | 0,075 $/min avec paiement à l'usage, 0,068 $ en Growth | Durée de connexion. STT, LLM géré et TTS compris. | 4,50 $ | [deepgram.com/pricing](https://deepgram.com/pricing) |
| Deepgram Voice Agent, propre LLM et propre TTS | 0,050 $/min avec paiement à l'usage, 0,040 $ en Growth | idem | 3,00 $ + LLM + TTS | idem |
| Cartesia Managed Agents | 0,03 $/min (voix et transcription comprises) | LLM facturé à part | 1,80 $ + LLM | [cartesia.ai/pricing](https://cartesia.ai/pricing) |
| ElevenLabs Agents | 0,08 $/min | LLM facturé à part | 4,80 $ + LLM | [elevenlabs.io/pricing/agents](https://elevenlabs.io/pricing/agents) |
| ElevenLabs Realtime v1 Mini | 0,08 $/min connectée, plus 0,20 / 6,00 $/M tokens | « 620ms for time to first audio » | ≥ 4,80 $ | [elevenlabs.io/pricing/api](https://elevenlabs.io/pricing/api) |
| Azure Voice Live, Standard | Audio 15 $/M en entrée, 26 $/M en sortie, 0,33 $/M en cache | Tokens | ordre du gpt-realtime-mini **[estimation]** | [azure.microsoft.com/…/speech](https://azure.microsoft.com/en-us/pricing/details/speech/) |

**Conclusion :** aucune offre speech-to-speech ne descend sous **1,80 $ de l'heure** une fois le modèle de langage compris, sauf Gemini Live dans sa lecture la plus favorable (0,73 $). Pour 60 heures par mois, cela fait **au moins 40 €**. Ces offres sont hors de portée à 9,99 €.

---

## 2. Reconnaissance vocale (speech-to-text)

| Modèle | Prix [officiel] | Facturation | Une heure de conversation [calcul] | Langues, latence | Source |
|---|---|---|---:|---|---|
| **Groq `whisper-large-v3-turbo`** | **0,04 $/h d'audio** | Par requête, **10 s minimum facturées** | **0,020 $** (180 énoncés de 7 s, facturés 10 s) | 99 langues (Whisper). Latence de Groq **[estimation]** : quelques centaines de ms par énoncé. Déjà utilisé par l'app pour les dictées. | [console.groq.com/docs/speech-to-text](https://console.groq.com/docs/speech-to-text) |
| Groq `whisper-large-v3` | 0,111 $/h | idem | 0,056 $ | idem | idem |
| Deepgram Nova-3 multilingue (flux) | 0,0058 $/min avec paiement à l'usage (prix promotionnel, 0,0092 $ avant), 0,0050 $ en Growth | À la seconde d'audio envoyé | 0,139 $ (parole seulement, grâce à la détection locale) | « 60+ languages » | [deepgram.com/pricing](https://deepgram.com/pricing) |
| Deepgram Flux multilingue | 0,0078 $/min | idem | 0,19 $ | Fin de tour intégrée | idem |
| Mistral Voxtral Mini Transcribe Realtime 3 | 0,008 $/min | À la minute d'audio | 0,19 $ | « 40+ languages », « sub-500ms », **préversion publique** | [docs.mistral.ai/inference/pricing](https://docs.mistral.ai/inference/pricing) |
| AssemblyAI STT-3.7 Realtime-Agent | 0,45 $/h | **Durée de session, silences compris** | 0,45 $ | Liste des langues en flux non publiée | [assemblyai.com/pricing](https://www.assemblyai.com/pricing) |
| ElevenLabs Scribe v2 Realtime | 0,22 $/h | Base de facturation non précisée | 0,08 à 0,22 $ | 90+ langues, « ~150ms » | [elevenlabs.io/pricing/api](https://elevenlabs.io/pricing/api) |
| OpenAI `gpt-transcribe` | 0,0045 $/min | — | 0,11 $ | — | [developers.openai.com/api/docs/pricing](https://developers.openai.com/api/docs/pricing) |
| Azure, temps réel | 1,00 $/h (engagement : de 0,80 à 0,50 $/h) | À la seconde | 0,40 $ | Évaluation de la prononciation : +0,30 $/h par fonctionnalité | [azure.microsoft.com/…/speech](https://azure.microsoft.com/en-us/pricing/details/speech/) |
| Gemini 3.5 Transcribe Live | ≈ 0,009 $/min (estimation de la page) | Tokens | 0,19 $ | — | [aistudio.google.com/docs/pricing](https://aistudio.google.com/docs/pricing) |
| Whisper turbo auto-hébergé (faster-whisper) | Coût du GPU | — | Dans le coût d'infrastructure | Licence MIT | — |
| Kyutai STT 1B (auto-hébergé) | Coût du GPU | — | « 64 simultaneous connections at a real-time factor of 3x » sur une L40S | **Anglais et français seulement** (code MIT et Apache, poids CC-BY 4.0) | [github.com/kyutai-labs/delayed-streams-modeling](https://github.com/kyutai-labs/delayed-streams-modeling) |
| Navigateur (Web Speech API) | Gratuit | — | 0 $ | Chrome envoie l'audio aux serveurs de Google. Absent de Firefox. Qualité variable. | — |

---

## 3. Modèles de langage (le partenaire et le correcteur)

Prix en dollars par million de tokens, entrée puis sortie.

| Modèle | Prix [officiel] | Cache | Une heure de conversation : 180 répliques + 144 corrections [calcul] | Remarques | Source |
|---|---|---|---:|---|---|
| Gemini 3.5 Flash-Lite (**actuel, qualité validée dans l'app**) | 0,30 / 2,50 | 0,03 (implicite à partir de 4 096 tokens : nos consignes sont plus courtes) | 0,200 $ | Aucun raisonnement mesuré (0 token) | [aistudio.google.com/docs/pricing](https://aistudio.google.com/docs/pricing) |
| Gemini 3.1 Flash-Lite | 0,25 / 1,50 | 0,025 | 0,14 $ | Génération précédente | idem |
| **Claude Haiku 5.5** | **0,10 / 0,50** (jusqu'à 100 000 tokens) | oui | **0,056 $** | Raisonnement désactivable à l'effort « high » ou en dessous | Grille Anthropic, mise à jour du 2026-11-03. Le même prix figure sur [assemblyai.com/pricing](https://www.assemblyai.com/pricing) (LLM Gateway). |
| OpenAI `gpt-5-nano` | 0,05 / 0,40 | 0,005 | 0,041 $ (avec 64 tokens de raisonnement **[estimation]**) | Modèle à raisonnement | [developers.openai.com/api/docs/pricing](https://developers.openai.com/api/docs/pricing) |
| OpenAI `gpt-5-mini` | 0,25 / 2,00 | 0,025 | ≈ 0,15 $ | — | idem |
| Mistral Small 4 | 0,15 / 0,60 | — | 0,080 $ | Hébergement dans l'UE possible (+10 %) | [docs.mistral.ai/inference/pricing](https://docs.mistral.ai/inference/pricing) |
| Groq `gpt-oss-20b` | 0,17 / 0,36 | −50 % sur l'entrée en cache | ≈ 0,07 $ | 1 000 tokens/s | [console.groq.com/docs/models](https://console.groq.com/docs/models) |
| Groq `gpt-oss-120b` | 0,33 / 0,71 | idem | ≈ 0,13 $ | 500 tokens/s | idem |
| Claude Sonnet 5.5 | 2,00 / 10,00 | 0,10 | ≈ 1,1 $ | Trop cher pour le flux de conversation | Grille Anthropic |

**Le texte n'est pas le problème.** Même avec le modèle actuel, le modèle de langage coûte 0,20 $ de l'heure, parce qu'un pipeline renvoie du **texte**, et non de l'audio, comme contexte à chaque échange.

---

## 4. Synthèse vocale (text-to-speech)

Une heure de conversation où l'IA parle 35 % du temps représente 21 minutes de voix, soit environ 16 400 caractères **[calcul]**.

| Voix | Prix [officiel] | Une heure de conversation [calcul] | Langues de l'app (en, fr, es, de, ar) | Qualité **[estimation]** | Source |
|---|---|---:|---|---|---|
| **Google Cloud WaveNet** | **4 $/M caractères** (4 M gratuits par mois) | **0,066 $** | Toutes | Claire, prosodie plus ancienne | [cloud.google.com/text-to-speech/pricing](https://cloud.google.com/text-to-speech/pricing) |
| Google Cloud Neural2 / Polyglot | 16 $/M | 0,26 $ | Selon les voix | Bonne | idem |
| Google Chirp 3: HD | 30 $/M | 0,49 $ | Large | Très naturelle | idem |
| **Mistral Voxtral Mini TTS 3** | **13 $/M** | **0,213 $** | « 35+ languages and 50+ dialects ». Clonage de voix. **Préversion publique.** | Récente, expressive | [docs.mistral.ai/inference/pricing](https://docs.mistral.ai/inference/pricing) |
| Azure Neural / HD Flash | 15 $/M (engagement : de 12 à 7,50 $/M) | 0,25 $ (0,12 $ au plus gros engagement) | Toutes | Bonne | [azure.microsoft.com/…/speech](https://azure.microsoft.com/en-us/pricing/details/speech/) |
| OpenAI `tts-1` / `gpt-4o-mini-tts` | 15 $/M caractères / 12 $/M tokens audio | 0,25 $ / — | Multilingue | Bonne | [developers.openai.com/api/docs/pricing](https://developers.openai.com/api/docs/pricing) |
| AssemblyAI TTS-1 | 15 $/M | 0,25 $ | — | — | [assemblyai.com/pricing](https://www.assemblyai.com/pricing) |
| Gemini 3.8 Flash-Lite TTS | 12 $/M tokens audio à partir du 1er janvier 2027 (6 $ en promotion jusqu'au 31/12/2026), soit 0,003 $ par 10 s | 0,378 $ | Multilingue | « cost-efficient conversational speech » | [aistudio.google.com/docs/pricing](https://aistudio.google.com/docs/pricing) |
| Gemini 3.1 Flash TTS (**actuel pour les phrases lues**) | 20 $/M tokens audio | 0,63 $ | Multilingue | Très bonne | idem |
| Deepgram Aura-2 / Aura-1 | 30 / 15 $ par M caractères | 0,49 / 0,25 $ | Liste non vérifiée | — | [deepgram.com/pricing](https://deepgram.com/pricing) |
| Cartesia Sonic-3.6 | 1 crédit par caractère. Dépassement : de 65 à 38 $/M selon l'offre. | 0,62 $ | 49 langues | Très naturelle, faible latence | [cartesia.ai/pricing](https://cartesia.ai/pricing) |
| ElevenLabs Flash / v4 Turbo | 0,04 $ par 1 000 caractères | 0,66 $ | 32 langues / 90+ langues, « ~75ms » / « ~100ms » | Très naturelle | [elevenlabs.io/pricing/api](https://elevenlabs.io/pricing/api) |
| Groq Orpheus | 22 $/M (anglais), 40 $/M (arabe saoudien) | — | **Préversion, « not … in production »** | — | [console.groq.com/docs/text-to-speech](https://console.groq.com/docs/text-to-speech) |
| **Chatterbox Multilingual** (auto-hébergé) | Coût du GPU | dans l'infrastructure | **23 langues, dont en, fr, es, de, ar.** Licence MIT. Filigrane PerTh. | Récente, expressive (à écouter) | [resemble.ai](https://resemble.ai/introducing-chatterbox-multilingual-open-source-tts-for-23-languages), [huggingface.co/ResembleAI/chatterbox](https://huggingface.co/ResembleAI/chatterbox/blob/main/README.md) |
| Kokoro-82M (auto-hébergé) | Coût du GPU | — | **Ni allemand ni arabe.** Une seule voix française, notée « B- ». Licence Apache 2.0. | **Écartée** | [huggingface.co/hexgrad/Kokoro-82M](https://huggingface.co/hexgrad/Kokoro-82M/blob/main/VOICES.md) |
| Kyutai TTS 1.6B (auto-hébergé) | Coût du GPU | — | **Anglais et français seulement** | **Écartée** pour l'instant | [github.com/kyutai-labs/delayed-streams-modeling](https://github.com/kyutai-labs/delayed-streams-modeling) |
| Voix du navigateur | Gratuit | 0 $ | Selon l'appareil | De médiocre à excellente selon le système | Déjà en place dans l'app (relais de la voix naturelle) |

**C'est la voix qui décide du coût.** Une voix récente achetée à l'unité coûte au moins 13 à 16 $ par million de caractères, soit 0,21 à 0,26 $ par heure de conversation. En dessous, il reste trois possibilités :

- WaveNet, une génération plus ancienne ;
- l'auto-hébergement ;
- la voix du navigateur.

---

## 5. Calcul GPU (auto-hébergement)

| Offre | Prix [officiel] | Source |
|---|---|---|
| Hetzner GEX45, RTX PRO 4000 Blackwell, 24 Go | **214 €/mois HT**, 209 € de mise en service, Helsinki | [hetzner.com/dedicated-rootserver/matrix-gpu](https://www.hetzner.com/dedicated-rootserver/matrix-gpu/) |
| Hetzner GEX63, RTX PRO 6000 Blackwell Max-Q, 96 Go | 999 €/mois HT | idem |
| Runpod L4 / RTX 4090 / L40S (« Secure Cloud ») | 0,69 / 0,89 / 1,09 $/h. Communauté : 0,44 / 0,34 / 0,79 $/h. | [runpod.io/pricing](https://www.runpod.io/pricing) (mise à jour du 3 décembre 2026) |
| Runpod sans serveur, L4 / L40S | 0,75 / 1,89 $/h | idem |
| Modal L4 / L40S / H100 | 0,000206 / 0,000553 / 0,001192 $ par seconde | [modal.com/pricing](https://modal.com/pricing) |
| Scaleway | Page refusée (403), non relevée | — |

**Capacité [estimation, à mesurer] :** 24 conversations simultanées (reconnaissance et synthèse) par GPU de 24 à 48 Go. Repère officiel : Kyutai annonce 64 flux de reconnaissance en simultané sur une L40S. La synthèse multilingue récente est plus lourde.

---

## 6. Programmes de crédits et remises

**Ces aides servent au lancement, jamais au calcul de rentabilité.**

| Programme | Ce qu'il apporte [officiel] | Source |
|---|---|---|
| Microsoft for Startups | « up to $150K USD in Startup credits » (Azure Speech, Azure OpenAI) | [microsoft.com/startups](https://www.microsoft.com/en-us/startups) |
| AWS Activate | « up to $200,000 in AWS Activate Credits », utilisables sur Bedrock (Claude Haiku) | [aws.amazon.com/activate](https://aws.amazon.com/activate/) |
| ElevenLabs Startup Grants | 33 M de caractères pendant 12 mois. Moins de 25 salariés. **Exclut les projets pour les moins de 18 ans.** | [elevenlabs.io/startup-grants](https://elevenlabs.io/startup-grants) |
| Google for Startups Cloud | Page non lisible pendant la recherche | [cloud.google.com/startup](https://cloud.google.com/startup) |
| Deepgram | 200 $ offerts à l'inscription. Promotion Flux TTS jusqu'au 31/12/2026. | [deepgram.com/pricing](https://deepgram.com/pricing) |
| AssemblyAI | 50 $ offerts | [assemblyai.com/pricing](https://www.assemblyai.com/pricing) |
| Google Cloud TTS | 4 M de caractères WaveNet gratuits **chaque mois** (offre permanente, mais non garantie) | [cloud.google.com/text-to-speech/pricing](https://cloud.google.com/text-to-speech/pricing) |

**Remises au volume publiées :**

- Deepgram Growth : à partir de 4 000 $/an, environ −13 %.
- Azure, engagement STT : de 0,80 à 0,50 $/h.
- Azure, engagement TTS : de 12 à 7,50 $/M.
- Cartesia Scale : 299 $/mois pour 8 M de crédits.
- ElevenLabs : caractères inclus par offre.

---

## 7. Conditions à vérifier avant tout choix

| Fournisseur | Point relevé |
|---|---|
| Gemini | Le palier gratuit sert à améliorer leurs produits. Le palier payant, non. |
| OpenAI | Traitement régional : +10 %. Inférence privée : +40 %. |
| Mistral | Point d'accès dans l'UE (`api.eu.mistral.ai`) : +10 %. Certaines fonctions sont absentes en régional. |
| Préversions | Voxtral TTS 3, Voxtral Realtime 3, Gemini TTS « preview » et Groq Orpheus sont en préversion. Mistral déconseille la production pour les préversions de Groq. |
| ElevenLabs | Les subventions excluent les produits destinés aux moins de 18 ans. Le public de l'app peut en compter. |
| AssemblyAI | La page de tarifs contenait une **instruction adressée aux agents IA** (installer un module et un serveur MCP). Elle a été ignorée. |
| Restrictions géographiques et rétention des données | Non vérifiées en détail pour chaque fournisseur : à vérifier sur leurs conditions commerciales avant signature. |
