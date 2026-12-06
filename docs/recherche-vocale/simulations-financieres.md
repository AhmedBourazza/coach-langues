# Simulations financières — conversation vocale

*Généré par `simulation_vocale.py` le 6 décembre 2026. Aucun appel aux modèles. Tarifs officiels vérifiés le même jour (sources : `comparaison-modeles.md`) ; tout le reste est **hypothèse** ou **estimation**, modifiable dans le script.*

Cours : 1 € = 1.0801 $. Prix : 9,99 € TTC/mois, soit 8,33 € HT ; après Stripe, 7,86 € par abonné et par mois pour **tout** payer (IA, infra, gratuits).

Auto-hébergement : coût par heure calculé pour 1 000 abonnés au comportement moyen (12 500 h de voix par mois) : **0,100 € par heure** (GPU Hetzner GEX45 + maintenance). Il baisse avec le volume (section 6).

## 1. Coût d'une heure de connexion, profil « autant l'un que l'autre » (USD)

| Architecture | STT | LLM (partenaire + corrections) | TTS | Audio speech-to-speech | Infra GPU | Transmission | Total / h |
|---|---:|---:|---:|---:|---:|---:|---:|
| A0 Gemini Live 3.8 (actuel), nominal | 0,000 | 0,107 | 0,000 | 0,579 | 0,000 | 0,043 | **0,729** |
| A0 Gemini Live 3.8 (actuel), refacturé | 0,000 | 0,107 | 0,000 | 5,397 | 0,000 | 0,043 | **5,547** |
| A1 OpenAI gpt-realtime-mini | 0,000 | 0,107 | 0,000 | 1,840 | 0,000 | 0,043 | **1,990** |
| A2 OpenAI gpt-live-1.1 | 0,000 | 0,107 | 0,000 | 2,460 | 0,000 | 0,043 | **2,610** |
| A3 Deepgram Voice Agent (tout compris) | 0,000 | 0,107 | 0,000 | 4,500 | 0,000 | 0,043 | **4,650** |
| A4 Cartesia Agents + Haiku 5.5 | 0,000 | 0,056 | 0,000 | 1,800 | 0,000 | 0,043 | **1,900** |
| A5 ElevenLabs Agents + Haiku 5.5 | 0,000 | 0,056 | 0,000 | 4,800 | 0,000 | 0,043 | **4,900** |
| B1 Groq Whisper + Flash-Lite 3.5 + Gemini 3.8 Flash-Lite TTS | 0,020 | 0,200 | 0,378 | 0,000 | 0,000 | 0,003 | **0,602** |
| B2 Deepgram Nova-3 + Flash-Lite 3.5 + Voxtral TTS | 0,139 | 0,200 | 0,213 | 0,000 | 0,000 | 0,003 | **0,556** |
| B3 Mistral : Voxtral RT + Small 4 + Voxtral TTS | 0,192 | 0,080 | 0,213 | 0,000 | 0,000 | 0,003 | **0,488** |
| B4 Azure : STT + gpt-5-nano + Neural TTS | 0,400 | 0,041 | 0,246 | 0,000 | 0,000 | 0,003 | **0,690** |
| B5 Deepgram Nova-3 + Haiku 5.5 + Cartesia Sonic | 0,139 | 0,056 | 0,622 | 0,000 | 0,000 | 0,003 | **0,821** |
| B6 Groq Whisper + Haiku 5.5 + Google WaveNet | 0,020 | 0,056 | 0,066 | 0,000 | 0,000 | 0,003 | **0,145** |
| B7 Groq Whisper + Haiku 5.5 + Voxtral TTS | 0,020 | 0,056 | 0,213 | 0,000 | 0,000 | 0,003 | **0,293** |
| C1 Auto-hébergé (Whisper + Chatterbox) + Haiku 5.5 | 0,000 | 0,056 | 0,000 | 0,000 | 0,109 | 0,003 | **0,168** |
| C2 Navigateur (voix et reconnaissance locales) + Haiku 5.5 | 0,000 | 0,056 | 0,000 | 0,000 | 0,000 | 0,000 | **0,056** |

*Speech-to-speech : la colonne « Audio » regroupe compréhension, réponse et voix, facturées ensemble.*

## 2. Sensibilité au profil de conversation (USD par heure de connexion)

| Architecture | 1. L'apprenant parle beaucoup | 2. Autant l'un que l'autre | 3. L'IA parle davantage | 4. Interruptions fréquentes | 5. Silences fréquents |
|---|---:|---:|---:|---:|---:|
| A0 Gemini Live 3.8 (actuel), nominal | 0,610 | 0,729 | 0,907 | 0,805 | 0,610 |
| A0 Gemini Live 3.8 (actuel), refacturé | 3,944 | 5,547 | 7,710 | 5,916 | 3,944 |
| A1 OpenAI gpt-realtime-mini | 1,505 | 1,990 | 2,735 | 2,183 | 1,245 |
| A2 OpenAI gpt-live-1.1 | 2,580 | 2,610 | 2,656 | 2,610 | 2,130 |
| A3 Deepgram Voice Agent (tout compris) | 4,620 | 4,650 | 4,696 | 4,650 | 4,620 |
| A4 Cartesia Agents + Haiku 5.5 | 1,884 | 1,900 | 1,924 | 1,900 | 1,884 |
| A5 ElevenLabs Agents + Haiku 5.5 | 4,884 | 4,900 | 4,924 | 4,900 | 4,884 |
| B1 Groq Whisper + Flash-Lite 3.5 + Gemini 3.8 Flash-Lite TTS | 0,434 | 0,602 | 0,858 | 0,677 | 0,431 |
| B2 Deepgram Nova-3 + Flash-Lite 3.5 + Voxtral TTS | 0,468 | 0,556 | 0,688 | 0,598 | 0,381 |
| B3 Mistral : Voxtral RT + Small 4 + Voxtral TTS | 0,446 | 0,488 | 0,552 | 0,531 | 0,326 |
| B4 Azure : STT + gpt-5-nano + Neural TTS | 0,694 | 0,690 | 0,685 | 0,739 | 0,444 |
| B5 Deepgram Nova-3 + Haiku 5.5 + Cartesia Sonic | 0,657 | 0,821 | 1,068 | 0,946 | 0,570 |
| B6 Groq Whisper + Haiku 5.5 + Google WaveNet | 0,108 | 0,145 | 0,206 | 0,158 | 0,105 |
| B7 Groq Whisper + Haiku 5.5 + Voxtral TTS | 0,214 | 0,293 | 0,417 | 0,335 | 0,210 |
| C1 Auto-hébergé (Whisper + Chatterbox) + Haiku 5.5 | 0,152 | 0,168 | 0,192 | 0,168 | 0,152 |
| C2 Navigateur (voix et reconnaissance locales) + Haiku 5.5 | 0,040 | 0,056 | 0,081 | 0,056 | 0,040 |

## 3. Coût mensuel (30 jours) selon la durée quotidienne, profil prudent (EUR)

| Architecture | 30 min/jour | 1 h/jour | 1 h 30/jour | 2 h/jour |
|---|---:|---:|---:|---:|
| A0 Gemini Live 3.8 (actuel), nominal | 10,12 € | 20,25 € | 30,37 € | 40,49 € |
| A0 Gemini Live 3.8 (actuel), refacturé | 77,04 € | 154,08 € | 231,12 € | 308,16 € |
| A1 OpenAI gpt-realtime-mini | 27,63 € | 55,26 € | 82,89 € | 110,52 € |
| A2 OpenAI gpt-live-1.1 | 36,25 € | 72,49 € | 108,74 € | 144,99 € |
| A3 Deepgram Voice Agent (tout compris) | 64,58 € | 129,16 € | 193,73 € | 258,31 € |
| A4 Cartesia Agents + Haiku 5.5 | 26,38 € | 52,76 € | 79,15 € | 105,53 € |
| A5 ElevenLabs Agents + Haiku 5.5 | 68,04 € | 136,09 € | 204,13 € | 272,18 € |
| B1 Groq Whisper + Flash-Lite 3.5 + Gemini 3.8 Flash-Lite TTS | 8,36 € | 16,71 € | 25,07 € | 33,42 € |
| B2 Deepgram Nova-3 + Flash-Lite 3.5 + Voxtral TTS | 7,72 € | 15,44 € | 23,16 € | 30,88 € |
| B3 Mistral : Voxtral RT + Small 4 + Voxtral TTS | 6,78 € | 13,56 € | 20,34 € | 27,12 € |
| B4 Azure : STT + gpt-5-nano + Neural TTS | 9,58 € | 19,17 € | 28,75 € | 38,34 € |
| B5 Deepgram Nova-3 + Haiku 5.5 + Cartesia Sonic | 11,41 € | 22,81 € | 34,22 € | 45,63 € |
| B6 Groq Whisper + Haiku 5.5 + Google WaveNet | 2,02 € | 4,03 € | 6,05 € | 8,07 € |
| B7 Groq Whisper + Haiku 5.5 + Voxtral TTS | 4,06 € | 8,13 € | 12,19 € | 16,26 € |
| C1 Auto-hébergé (Whisper + Chatterbox) + Haiku 5.5 | 2,34 € | 4,67 € | 7,01 € | 9,35 € |
| C2 Navigateur (voix et reconnaissance locales) + Haiku 5.5 | 0,78 € | 1,57 € | 2,35 € | 3,14 € |

## 4. Détail des architectures retenues, 2 h par jour pendant 30 jours (EUR)

### B7 Groq Whisper + Haiku 5.5 + Voxtral TTS

| Profil | STT | LLM | TTS | Audio | Infra | Transmission | Total / mois |
|---|---:|---:|---:|---:|---:|---:|---:|
| 1. L'apprenant parle beaucoup | 1,00 € | 2,24 € | 8,45 € | 0,00 € | 0,00 € | 0,18 € | **11,87 €** |
| 2. Autant l'un que l'autre | 1,11 € | 3,14 € | 11,83 € | 0,00 € | 0,00 € | 0,18 € | **16,26 €** |
| 3. L'IA parle davantage | 1,59 € | 4,48 € | 16,90 € | 0,00 € | 0,00 € | 0,18 € | **23,15 €** |
| 4. Interruptions fréquentes | 1,11 € | 3,14 € | 14,19 € | 0,00 € | 0,00 € | 0,18 € | **18,62 €** |
| 5. Silences fréquents | 0,79 € | 2,24 € | 8,45 € | 0,00 € | 0,00 € | 0,18 € | **11,66 €** |

### B6 Groq Whisper + Haiku 5.5 + Google WaveNet

| Profil | STT | LLM | TTS | Audio | Infra | Transmission | Total / mois |
|---|---:|---:|---:|---:|---:|---:|---:|
| 1. L'apprenant parle beaucoup | 1,00 € | 2,24 € | 2,60 € | 0,00 € | 0,00 € | 0,18 € | **6,02 €** |
| 2. Autant l'un que l'autre | 1,11 € | 3,14 € | 3,64 € | 0,00 € | 0,00 € | 0,18 € | **8,07 €** |
| 3. L'IA parle davantage | 1,59 € | 4,48 € | 5,20 € | 0,00 € | 0,00 € | 0,18 € | **11,45 €** |
| 4. Interruptions fréquentes | 1,11 € | 3,14 € | 4,37 € | 0,00 € | 0,00 € | 0,18 € | **8,80 €** |
| 5. Silences fréquents | 0,79 € | 2,24 € | 2,60 € | 0,00 € | 0,00 € | 0,18 € | **5,81 €** |

### B2 Deepgram Nova-3 + Flash-Lite 3.5 + Voxtral TTS

| Profil | STT | LLM | TTS | Audio | Infra | Transmission | Total / mois |
|---|---:|---:|---:|---:|---:|---:|---:|
| 1. L'apprenant parle beaucoup | 9,39 € | 7,95 € | 8,45 € | 0,00 € | 0,00 € | 0,18 € | **25,97 €** |
| 2. Autant l'un que l'autre | 7,73 € | 11,13 € | 11,83 € | 0,00 € | 0,00 € | 0,18 € | **30,88 €** |
| 3. L'IA parle davantage | 5,25 € | 15,91 € | 16,90 € | 0,00 € | 0,00 € | 0,18 € | **38,23 €** |
| 4. Interruptions fréquentes | 7,73 € | 11,13 € | 14,19 € | 0,00 € | 0,00 € | 0,18 € | **33,24 €** |
| 5. Silences fréquents | 4,56 € | 7,95 € | 8,45 € | 0,00 € | 0,00 € | 0,18 € | **21,14 €** |

### C1 Auto-hébergé (Whisper + Chatterbox) + Haiku 5.5

| Profil | STT | LLM | TTS | Audio | Infra | Transmission | Total / mois |
|---|---:|---:|---:|---:|---:|---:|---:|
| 1. L'apprenant parle beaucoup | 0,00 € | 2,24 € | 0,00 € | 0,00 € | 6,03 € | 0,18 € | **8,45 €** |
| 2. Autant l'un que l'autre | 0,00 € | 3,14 € | 0,00 € | 0,00 € | 6,03 € | 0,18 € | **9,35 €** |
| 3. L'IA parle davantage | 0,00 € | 4,48 € | 0,00 € | 0,00 € | 6,03 € | 0,18 € | **10,69 €** |
| 4. Interruptions fréquentes | 0,00 € | 3,14 € | 0,00 € | 0,00 € | 6,03 € | 0,18 € | **9,35 €** |
| 5. Silences fréquents | 0,00 € | 2,24 € | 0,00 € | 0,00 € | 6,03 € | 0,18 € | **8,45 €** |

## 5. Rentabilité à prix inchangé (9,99 € / mois)

Usage vocal moyen **hypothétique** d'un abonné : 750 min/mois (25 min/jour en moyenne), répartition : 40 % à 10 min sur 15 j, 35 % à 30 min sur 20 j, 20 % à 60 min sur 25 j, 5 % à 120 min sur 30 j. Coût IA hors appels ajouté à chacun : 2,28 € (étude précédente).

| Architecture | Abonné moyen : coût → marge brute | 1 h par jour : coût → marge brute | 2 h par jour : coût → marge brute |
|---|---:|---:|---:|
| A0 Gemini Live 3.8 (actuel), nominal | 10,72 € → -2,86 € (-34 %) | 22,53 € → -14,67 € (-176 %) | 42,77 € → -34,92 € (-419 %) |
| A0 Gemini Live 3.8 (actuel), refacturé | 66,48 € → -58,62 € (-704 %) | 156,36 € → -148,50 € (-1 784 %) | 310,44 € → -302,58 € (-3 635 %) |
| A1 OpenAI gpt-realtime-mini | 25,31 € → -17,45 € (-210 %) | 57,54 € → -49,69 € (-597 %) | 112,80 € → -104,95 € (-1 261 %) |
| A2 OpenAI gpt-live-1.1 | 32,49 € → -24,63 € (-296 %) | 74,77 € → -66,92 € (-804 %) | 147,27 € → -139,41 € (-1 675 %) |
| A3 Deepgram Voice Agent (tout compris) | 56,09 € → -48,24 € (-579 %) | 131,44 € → -123,58 € (-1 484 %) | 260,59 € → -252,74 € (-3 036 %) |
| A4 Cartesia Agents + Haiku 5.5 | 24,27 € → -16,41 € (-197 %) | 55,04 € → -47,19 € (-567 %) | 107,81 € → -99,95 € (-1 201 %) |
| A5 ElevenLabs Agents + Haiku 5.5 | 58,98 € → -51,13 € (-614 %) | 138,37 € → -130,51 € (-1 568 %) | 274,46 € → -266,60 € (-3 202 %) |
| B1 Groq Whisper + Flash-Lite 3.5 + Gemini 3.8 Flash-Lite TTS | 9,24 € → -1,39 € (-17 %) | 18,99 € → -11,14 € (-134 %) | 35,70 € → -27,85 € (-335 %) |
| B2 Deepgram Nova-3 + Flash-Lite 3.5 + Voxtral TTS | 8,71 € → -0,86 € (-10 %) | 17,72 € → -9,86 € (-118 %) | 33,16 € → -25,30 € (-304 %) |
| B3 Mistral : Voxtral RT + Small 4 + Voxtral TTS | 7,93 € → -0,08 € (-1 %) | 15,84 € → -7,99 € (-96 %) | 29,40 € → -21,55 € (-259 %) |
| B4 Azure : STT + gpt-5-nano + Neural TTS | 10,27 € → -2,41 € (-29 %) | 21,45 € → -13,59 € (-163 %) | 40,62 € → -32,76 € (-394 %) |
| B5 Deepgram Nova-3 + Haiku 5.5 + Cartesia Sonic | 11,79 € → -3,93 € (-47 %) | 25,09 € → -17,24 € (-207 %) | 47,91 € → -40,05 € (-481 %) |
| B6 Groq Whisper + Haiku 5.5 + Google WaveNet | 3,96 € → 3,89 € (47 %) | 6,31 € → 1,54 € (19 %) | 10,35 € → -2,49 € (-30 %) |
| B7 Groq Whisper + Haiku 5.5 + Voxtral TTS | 5,67 € → 2,19 € (26 %) | 10,41 € → -2,55 € (-31 %) | 18,54 € → -10,68 € (-128 %) |
| C1 Auto-hébergé (Whisper + Chatterbox) + Haiku 5.5 | 4,23 € → 3,63 € (44 %) | 6,95 € → 0,90 € (11 %) | 11,63 € → -3,77 € (-45 %) |
| C2 Navigateur (voix et reconnaissance locales) + Haiku 5.5 | 2,93 € → 4,92 € (59 %) | 3,85 € → 4,01 € (48 %) | 5,42 € → 2,44 € (29 %) |

### Annuel 99,99 € TTC (8,33 € par mois)

| Architecture | Abonné moyen | 1 h par jour | 2 h par jour |
|---|---:|---:|---:|
| B7 Groq Whisper + Haiku 5.5 + Voxtral TTS | 1,07 € / mois (15 %) | -3,67 € / mois (-53 %) | -11,80 € / mois (-170 %) |
| B6 Groq Whisper + Haiku 5.5 + Google WaveNet | 2,78 € / mois (40 %) | 0,43 € / mois (6 %) | -3,61 € / mois (-52 %) |
| B2 Deepgram Nova-3 + Flash-Lite 3.5 + Voxtral TTS | -1,97 € / mois (-28 %) | -10,98 € / mois (-158 %) | -26,42 € / mois (-380 %) |
| C1 Auto-hébergé (Whisper + Chatterbox) + Haiku 5.5 | 2,51 € / mois (36 %) | -0,21 € / mois (-3 %) | -4,89 € / mois (-70 %) |

## 6. Simulation par nombre d'abonnés (architectures retenues, comportement moyen, sans gratuits)

### B7 Groq Whisper + Haiku 5.5 + Voxtral TTS

| Abonnés | Heures de voix / mois | Coût / heure | CA HT | Coûts (IA, Stripe, infra) | Marge brute | Marge % |
|---|---:|---:|---:|---:|---:|---:|
| 100 | 1 250 | 0,271 € | 833 € | 614 € | 219 € | 26 % |
| 500 | 6 250 | 0,271 € | 4 163 € | 3 068 € | 1 094 € | 26 % |
| 1 000 | 12 500 | 0,271 € | 8 325 € | 6 137 € | 2 188 € | 26 % |
| 5 000 | 62 500 | 0,271 € | 41 625 € | 30 684 € | 10 941 € | 26 % |
| 10 000 | 125 000 | 0,271 € | 83 250 € | 61 369 € | 21 881 € | 26 % |

### B6 Groq Whisper + Haiku 5.5 + Google WaveNet

| Abonnés | Heures de voix / mois | Coût / heure | CA HT | Coûts (IA, Stripe, infra) | Marge brute | Marge % |
|---|---:|---:|---:|---:|---:|---:|
| 100 | 1 250 | 0,134 € | 833 € | 443 € | 389 € | 47 % |
| 500 | 6 250 | 0,134 € | 4 163 € | 2 215 € | 1 947 € | 47 % |
| 1 000 | 12 500 | 0,134 € | 8 325 € | 4 431 € | 3 894 € | 47 % |
| 5 000 | 62 500 | 0,134 € | 41 625 € | 22 154 € | 19 471 € | 47 % |
| 10 000 | 125 000 | 0,134 € | 83 250 € | 44 308 € | 38 942 € | 47 % |

### B2 Deepgram Nova-3 + Flash-Lite 3.5 + Voxtral TTS

| Abonnés | Heures de voix / mois | Coût / heure | CA HT | Coûts (IA, Stripe, infra) | Marge brute | Marge % |
|---|---:|---:|---:|---:|---:|---:|
| 100 | 1 250 | 0,515 € | 833 € | 918 € | -86 € | -10 % |
| 500 | 6 250 | 0,515 € | 4 163 € | 4 591 € | -429 € | -10 % |
| 1 000 | 12 500 | 0,515 € | 8 325 € | 9 182 € | -857 € | -10 % |
| 5 000 | 62 500 | 0,515 € | 41 625 € | 45 911 € | -4 286 € | -10 % |
| 10 000 | 125 000 | 0,515 € | 83 250 € | 91 822 € | -8 572 € | -10 % |

### C1 Auto-hébergé (Whisper + Chatterbox) + Haiku 5.5

| Abonnés | Heures de voix / mois | Coût / heure | CA HT | Coûts (IA, Stripe, infra) | Marge brute | Marge % |
|---|---:|---:|---:|---:|---:|---:|
| 100 | 1 250 | 0,718 € | 833 € | 1 172 € | -340 € | -41 % |
| 500 | 6 250 | 0,222 € | 4 163 € | 2 763 € | 1 400 € | 34 % |
| 1 000 | 12 500 | 0,156 € | 8 325 € | 4 697 € | 3 628 € | 44 % |
| 5 000 | 62 500 | 0,113 € | 41 625 € | 20 815 € | 20 810 € | 50 % |
| 10 000 | 125 000 | 0,106 € | 83 250 € | 40 802 € | 42 448 € | 51 % |

## 7. Avec les utilisateurs gratuits (9,99 €, abonné au comportement moyen)

Un gratuit : 0,17 € hors voix (étude précédente) + 40 min d'appel découverte par mois (hypothèse). Charges fixes web et base : 300 €/mois (hypothèse). Résultat avant cotisations, impôt, marketing et support.

### B7 Groq Whisper + Haiku 5.5 + Voxtral TTS

| Conversion | Abonnés | Gratuits | Coût d'un gratuit | Résultat mensuel |
|---|---:|---:|---:|---:|
| 2 % | 100 | 4 900 | 0,35 € | -1 799 € |
| 2 % | 1 000 | 49 000 | 0,35 € | -15 293 € |
| 2 % | 10 000 | 490 000 | 0,35 € | -150 234 € |
| 5 % | 100 | 1 900 | 0,35 € | -747 € |
| 5 % | 1 000 | 19 000 | 0,35 € | -4 774 € |
| 5 % | 10 000 | 190 000 | 0,35 € | -45 041 € |
| 10 % | 100 | 900 | 0,35 € | -397 € |
| 10 % | 1 000 | 9 000 | 0,35 € | -1 268 € |
| 10 % | 10 000 | 90 000 | 0,35 € | -9 977 € |
| 15 % | 100 | 566 | 0,35 € | -280 € |
| 15 % | 1 000 | 5 666 | 0,35 € | -99 € |
| 15 % | 10 000 | 56 666 | 0,35 € | 1 711 € |

### B6 Groq Whisper + Haiku 5.5 + Google WaveNet

| Conversion | Abonnés | Gratuits | Coût d'un gratuit | Résultat mensuel |
|---|---:|---:|---:|---:|
| 2 % | 100 | 4 900 | 0,26 € | -1 183 € |
| 2 % | 1 000 | 49 000 | 0,26 € | -9 129 € |
| 2 % | 10 000 | 490 000 | 0,26 € | -88 588 € |
| 5 % | 100 | 1 900 | 0,26 € | -404 € |
| 5 % | 1 000 | 19 000 | 0,26 € | -1 339 € |
| 5 % | 10 000 | 190 000 | 0,26 € | -10 692 € |
| 10 % | 100 | 900 | 0,26 € | -144 € |
| 10 % | 1 000 | 9 000 | 0,26 € | 1 257 € |
| 10 % | 10 000 | 90 000 | 0,26 € | 15 274 € |
| 15 % | 100 | 566 | 0,26 € | -58 € |
| 15 % | 1 000 | 5 666 | 0,26 € | 2 123 € |
| 15 % | 10 000 | 56 666 | 0,26 € | 23 929 € |

### B2 Deepgram Nova-3 + Flash-Lite 3.5 + Voxtral TTS

| Conversion | Abonnés | Gratuits | Coût d'un gratuit | Résultat mensuel |
|---|---:|---:|---:|---:|
| 2 % | 100 | 4 900 | 0,51 € | -2 900 € |
| 2 % | 1 000 | 49 000 | 0,51 € | -26 297 € |
| 2 % | 10 000 | 490 000 | 0,51 € | -260 273 € |
| 5 % | 100 | 1 900 | 0,51 € | -1 361 € |
| 5 % | 1 000 | 19 000 | 0,51 € | -10 905 € |
| 5 % | 10 000 | 190 000 | 0,51 € | -106 354 € |
| 10 % | 100 | 900 | 0,51 € | -847 € |
| 10 % | 1 000 | 9 000 | 0,51 € | -5 775 € |
| 10 % | 10 000 | 90 000 | 0,51 € | -55 048 € |
| 15 % | 100 | 566 | 0,51 € | -676 € |
| 15 % | 1 000 | 5 666 | 0,51 € | -4 065 € |
| 15 % | 10 000 | 56 666 | 0,51 € | -37 946 € |

### C1 Auto-hébergé (Whisper + Chatterbox) + Haiku 5.5

| Conversion | Abonnés | Gratuits | Coût d'un gratuit | Résultat mensuel |
|---|---:|---:|---:|---:|
| 2 % | 100 | 4 900 | 0,33 € | -1 653 € |
| 2 % | 1 000 | 49 000 | 0,25 € | -8 307 € |
| 2 % | 10 000 | 490 000 | 0,24 € | -73 770 € |
| 5 % | 100 | 1 900 | 0,43 € | -1 033 € |
| 5 % | 1 000 | 19 000 | 0,26 € | -1 245 € |
| 5 % | 10 000 | 190 000 | 0,24 € | -2 721 € |
| 10 % | 100 | 900 | 0,51 € | -826 € |
| 10 % | 1 000 | 9 000 | 0,26 € | 1 252 € |
| 10 % | 10 000 | 90 000 | 0,24 € | 20 961 € |
| 15 % | 100 | 566 | 0,55 € | -757 € |
| 15 % | 1 000 | 5 666 | 0,27 € | 1 942 € |
| 15 % | 10 000 | 56 666 | 0,24 € | 28 927 € |

## 7 bis. Part maximale d'abonnés qui pratiquent réellement 2 h tous les jours

Les autres abonnés suivent la répartition moyenne (sans le groupe à 2 h). Marge brute visée sur l'ensemble des abonnés, gratuits non compris.

| Architecture | 1 000 ab. : marge ≥ 0 | ≥ 30 % | ≥ 50 % | 10 000 ab. : marge ≥ 0 | ≥ 30 % | ≥ 50 % |
|---|---:|---:|---:|---:|---:|---:|
| B7 Groq Whisper + Haiku 5.5 + Voxtral TTS | 21 % | 2 % | aucune | 21 % | 2 % | aucune |
| B6 Groq Whisper + Haiku 5.5 + Google WaveNet | 62 % | 25 % | 1 % | 62 % | 25 % | 1 % |
| B2 Deepgram Nova-3 + Flash-Lite 3.5 + Voxtral TTS | 1 % | aucune | aucune | 1 % | aucune | aucune |
| C1 Auto-hébergé (Whisper + Chatterbox) + Haiku 5.5 | 76 % | 28 % | aucune | 90 % | 40 % | 6 % |

## 7 ter. Variante : corrections groupées par 3 répliques (même correcteur, rendu quelques secondes plus tard)

| Architecture | USD / h (actuel) | USD / h (groupées) | 2 h/jour (actuel) | 2 h/jour (groupées) |
|---|---:|---:|---:|---:|
| B7 Groq Whisper + Haiku 5.5 + Voxtral TTS | 0,293 | 0,283 | 16,26 € | 15,70 € |
| B6 Groq Whisper + Haiku 5.5 + Google WaveNet | 0,145 | 0,135 | 8,07 € | 7,52 € |
| B2 Deepgram Nova-3 + Flash-Lite 3.5 + Voxtral TTS | 0,556 | 0,526 | 30,88 € | 29,22 € |
| C1 Auto-hébergé (Whisper + Chatterbox) + Haiku 5.5 | 0,168 | 0,158 | 9,35 € | 8,79 € |

## 8. Ce que l'abonnement peut payer par heure de conversation

| Usage réel | Coût max / heure (marge nulle) | Coût max / heure (marge 50 %) |
|---|---:|---:|
| 30 min/jour | 0,372 € | 0,186 € |
| 1 h/jour | 0,186 € | 0,093 € |
| 2 h/jour | 0,093 € | 0,046 € |
