# Résultats du modèle financier (générés par modele.py)

Cours : 1 € = 1.0801 $ (BCE, 4 décembre 2026). « nominal » : appel vocal facturé une fois par token ; « refacturé » : contexte de l'appel refacturé à chaque échange (risque à mesurer).

## 1. Coût unitaire par fonctionnalité

| Usage | Appels IA | Tokens entrée / sortie | Source | Coût (millièmes de $) |
|---|---:|---:|---:|---:|
| Ouverture de scène | 1 (partenaire) | 693 / 76 | mesuré (n=4) | 0,398 |
| Réplique en scène (1ʳᵉ) | 2 (partenaire + correction) | 650+1098 / 80+165 | mesuré + hypothèse | 1,137 |
| Réplique en scène (fenêtre pleine) | 2 | 1400+1098 / 80+165 | hypothèse | 1,362 |
| Bilan de fin (12 répliques) | 1 | 2000 / 450 | hypothèse (jamais mesuré) | 1,725 |
| Scène complète de 8 / 12 / 20 répliques | 18 / 26 / 42 | — | calcul | 11,94 / 17,51 / 28,64 |
| Appel « jeu » (moyenne génération + jugement) | 1 | 447 / 165 | mesuré (n=109) | 0,547 |
| Partie de jeu (5 appels) | 5 | — | hypothèse | 2,733 |
| Phrase lue pour la 1ʳᵉ fois (TTS) | 1 | 24 / 157 audio | mesuré (n=10) | 3,164 |
| Phrase demandée (cache 25 %) | 0,75 | — | hypothèse | 2,373 |
| Dictée Groq (12 s, min. 10 s facturées) | 1 | — | tarif + hypothèse | 0,133 |
| Dictée secours Gemini (12 s) | 1 | 500 / 60 | hypothèse | 0,300 |
| Correction pendant un appel | 1 | 1098 / 165 | mesuré (n=2) | 0,742 |
| Appel vocal de 1 min (nominal / refacturé) | flux | — | tarif + hypothèses | 15,7 / 39,6 |
| Appel vocal de 3 min (nominal / refacturé) | flux | — | tarif + hypothèses | 44,7 / 236,3 |
| Appel vocal de 5 min (nominal / refacturé) | flux | — | tarif + hypothèses | 73,8 / 589,6 |
| Appel vocal de 10 min (nominal / refacturé) | flux | — | tarif + hypothèses | 146,5 / 2 158,0 |

Par minute d'appel : nominal 0,0146 $ ; refacturé 0,0788 $ (appel de 3 min) à 0,2158 $ (appel de 10 min).

## 2. Crédits : coût réel d'un crédit selon l'action

| Action | Coût d'un crédit (millièmes de $) |
|---|---:|
| scene_message (2 crédits) | 0,643 |
| game_turn / game_start (1 crédit) | 0,547 |
| transcribe (1 crédit) | 0,133 |
| tts (1 crédit = 3 phrases nouvelles) | 9,492 |
| call_10s (2 crédits) — nominal | 1,221 |
| call_10s (2 crédits) — refacturé, appel de 10 min | 17,983 |

## 3. Profils sans plafond (nominal) — coût par fonctionnalité, en euros

| Profil | Scènes (texte) | Jeux | Dictées | Voix (TTS) | Appels vocaux | / jour actif | / semaine | / mois | / an |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| Occasionnel | 0,066 | 0,015 | 0,003 | 0,158 | 0,000 | 0,0404 | 0,056 | 0,243 | 2,91 |
| Actif | 0,486 | 0,114 | 0,022 | 1,318 | 0,823 | 0,1842 | 0,638 | 2,764 | 33,16 |
| Intensif | 2,758 | 0,395 | 0,096 | 5,712 | 5,302 | 0,5486 | 3,291 | 14,263 | 171,16 |

## 3. Profils sans plafond (refacturé) — coût par fonctionnalité, en euros

| Profil | Scènes (texte) | Jeux | Dictées | Voix (TTS) | Appels vocaux | / jour actif | / semaine | / mois | / an |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| Occasionnel | 0,066 | 0,015 | 0,003 | 0,158 | 0,000 | 0,0404 | 0,056 | 0,243 | 2,91 |
| Actif | 0,486 | 0,114 | 0,022 | 1,318 | 5,463 | 0,4936 | 1,709 | 7,404 | 88,84 |
| Intensif | 2,758 | 0,395 | 0,096 | 5,712 | 60,249 | 2,6619 | 15,972 | 69,210 | 830,52 |

## 4. Hypothèses des profils (par jour actif)

| Profil | Jours actifs / mois | Scènes | Répliques / scène | Parties | Dictées | Phrases TTS | Min. d'appel | Appels |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| Occasionnel | 6 | 1 | 8 | 1 | 4 | 12 | 0 | 0 |
| Actif | 15 | 2 | 12 | 3 | 12 | 40 | 4 | 1 |
| Intensif | 26 | 4 | 20 | 6 | 30 | 100 | 15 | 2 |

## 5. Simulation par nombre d'utilisateurs actifs (MAU), tous gratuits et sans plafond

### nominal (mélange Occasionnel 60 %, Actif 30 %, Intensif 10 %)

| MAU | IA / mois | Infra / mois | Total / mois | Par utilisateur | dont appels | dont TTS |
|---|---:|---:|---:|---:|---:|---:|
| 100 | 240,09 € | 42,74 € | 282,83 € | 2,83 € | 77,71 € | 106,16 € |
| 500 | 1 200,47 € | 42,74 € | 1 243,21 € | 2,49 € | 388,55 € | 530,80 € |
| 1 000 | 2 400,94 € | 71,18 € | 2 472,12 € | 2,47 € | 777,09 € | 1 061,60 € |
| 5 000 | 12 004,70 € | 173,76 € | 12 178,47 € | 2,44 € | 3 885,47 € | 5 308,00 € |
| 10 000 | 24 009,40 € | 304,12 € | 24 313,53 € | 2,43 € | 7 770,94 € | 10 615,99 € |
| 50 000 | 120 047,02 € | 612,62 € | 120 659,63 € | 2,41 € | 38 854,69 € | 53 079,97 € |

Part de chaque fonctionnalité : Scènes (texte) 19,2 %, Jeux 3,4 %, Dictées 0,8 %, Voix (TTS) 44,2 %, Appels vocaux 32,4 %

### refacturé (mélange Occasionnel 60 %, Actif 30 %, Intensif 10 %)

| MAU | IA / mois | Infra / mois | Total / mois | Par utilisateur | dont appels | dont TTS |
|---|---:|---:|---:|---:|---:|---:|
| 100 | 928,77 € | 42,74 € | 971,51 € | 9,72 € | 766,39 € | 106,16 € |
| 500 | 4 643,85 € | 42,74 € | 4 686,59 € | 9,37 € | 3 831,93 € | 530,80 € |
| 1 000 | 9 287,70 € | 71,18 € | 9 358,88 € | 9,36 € | 7 663,85 € | 1 061,60 € |
| 5 000 | 46 438,49 € | 173,76 € | 46 612,26 € | 9,32 € | 38 319,26 € | 5 308,00 € |
| 10 000 | 92 876,98 € | 304,12 € | 93 181,11 € | 9,32 € | 76 638,52 € | 10 615,99 € |
| 50 000 | 464 384,92 € | 612,62 € | 464 997,54 € | 9,30 € | 383 192,60 € | 53 079,97 € |

Part de chaque fonctionnalité : Scènes (texte) 5,0 %, Jeux 0,9 %, Dictées 0,2 %, Voix (TTS) 11,4 %, Appels vocaux 82,5 %

## 6. Coût d'un utilisateur selon l'offre (EUR / mois)

| Offre | Appels | Scènes (texte) | Jeux | Dictées | Voix (TTS) | Appels vocaux | Total |
|---|---:|---:|---:|---:|---:|---:|---:|
| Gratuit (quotas proposés) | nominal | 0,118 | 0,045 | 0,011 | 0,000 | 0,000 | 0,174 |
| Gratuit (quotas proposés) | refacturé | 0,118 | 0,045 | 0,011 | 0,000 | 0,000 | 0,174 |
| Premium (quotas proposés) | nominal | 0,949 | 0,159 | 0,036 | 1,138 | 0,324 | 2,607 |
| Premium (quotas proposés) | refacturé | 0,949 | 0,159 | 0,036 | 1,138 | 1,023 | 3,306 |
| Premium, pire cas (tous quotas épuisés 30 j) | nominal | 3,890 | 1,518 | 0,370 | 1,758 | 0,410 | 7,946 |
| Premium, pire cas (tous quotas épuisés 30 j) | refacturé | 3,890 | 1,518 | 0,370 | 1,758 | 3,275 | 10,811 |

## 7. Grille de prix mensuels — coût IA moyen d'un abonné 2,61 € (nominal)

| Prix TTC | HT | TVA 20 % | Frais Stripe | Coût IA | Marge brute | Marge / HT |
|---|---:|---:|---:|---:|---:|---:|
| 4,99 € | 4,16 € | 0,83 € | 0,36 € | 2,61 € | 1,19 € | 28,7 % |
| 6,99 € | 5,83 € | 1,17 € | 0,40 € | 2,61 € | 2,81 € | 48,3 % |
| 7,99 € | 6,66 € | 1,33 € | 0,43 € | 2,61 € | 3,63 € | 54,5 % |
| 8,99 € | 7,49 € | 1,50 € | 0,45 € | 2,61 € | 4,44 € | 59,2 % |
| 9,99 € | 8,33 € | 1,66 € | 0,47 € | 2,61 € | 5,25 € | 63,0 % |
| 12,99 € | 10,83 € | 2,16 € | 0,54 € | 2,61 € | 7,68 € | 71,0 % |
| 14,99 € | 12,49 € | 2,50 € | 0,58 € | 2,61 € | 9,31 € | 74,5 % |

Prix TTC minimal pour une marge brute cible : 60 % → 9,18 €, 70 % → 12,53 €, 75 % → 15,33 €, 80 % → 19,75 €


## 7. Grille de prix mensuels — coût IA moyen d'un abonné 3,31 € (refacturé)

| Prix TTC | HT | TVA 20 % | Frais Stripe | Coût IA | Marge brute | Marge / HT |
|---|---:|---:|---:|---:|---:|---:|
| 4,99 € | 4,16 € | 0,83 € | 0,36 € | 3,31 € | 0,49 € | 11,9 % |
| 6,99 € | 5,83 € | 1,17 € | 0,40 € | 3,31 € | 2,12 € | 36,3 % |
| 7,99 € | 6,66 € | 1,33 € | 0,43 € | 3,31 € | 2,93 € | 44,0 % |
| 8,99 € | 7,49 € | 1,50 € | 0,45 € | 3,31 € | 3,74 € | 49,9 % |
| 9,99 € | 8,33 € | 1,66 € | 0,47 € | 3,31 € | 4,55 € | 54,7 % |
| 12,99 € | 10,83 € | 2,16 € | 0,54 € | 3,31 € | 6,98 € | 64,5 % |
| 14,99 € | 12,49 € | 2,50 € | 0,58 € | 3,31 € | 8,61 € | 68,9 % |

Prix TTC minimal pour une marge brute cible : 60 % → 11,42 €, 70 % → 15,59 €, 75 % → 19,08 €, 80 % → 24,58 €

## 8. Abonnement annuel (un paiement par an)

| Mensuel | Annuel TTC | Remise | Soit / mois | Frais Stripe / an | Marge brute / an (nominal) | Marge brute / an (refacturé) |
|---|---:|---:|---:|---:|---:|---:|
| 6,99 € | 59,99 € | 28 % | 5,00 € | 1,57 € | 17,14 € (34,3 %) | 8,76 € (17,5 %) |
| 8,99 € | 79,99 € | 26 % | 6,67 € | 2,01 € | 33,37 € (50,1 %) | 24,98 € (37,5 %) |
| 9,99 € | 89,99 € | 25 % | 7,50 € | 2,23 € | 41,48 € (55,3 %) | 33,10 € (44,1 %) |
| 9,99 € | 99,99 € | 17 % | 8,33 € | 2,45 € | 49,60 € (59,5 %) | 41,21 € (49,5 %) |
| 12,99 € | 119,99 € | 23 % | 10,00 € | 2,89 € | 65,82 € (65,8 %) | 57,44 € (57,4 %) |

## 8 bis. Sensibilité : marge brute selon le quota d'appel vocal (appels de 5 min max)

| Quota d'appel | IA moy. (nominal) | Marge 8,99 | Marge 9,99 | Pire cas | IA moy. (refacturé) | Marge 8,99 | Marge 9,99 | Pire cas |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| 0 min / mois | 2,28 € | 63,6 % | 66,9 % | 7,54 € | 2,28 € | 63,6 % | 66,9 % | 7,54 € |
| 15 min / mois | 2,46 € | 61,2 % | 64,9 % | 7,74 € | 2,65 € | 58,6 % | 62,5 % | 9,17 € |
| 30 min / mois | 2,61 € | 59,2 % | 63,0 % | 7,95 € | 3,31 € | 49,9 % | 54,7 % | 10,81 € |
| 60 min / mois | 2,91 € | 55,2 % | 59,4 % | 8,36 € | 5,61 € | 19,1 % | 27,0 % | 14,09 € |
| 120 min / mois | 3,11 € | 52,5 % | 57,0 % | 9,18 € | 6,84 € | 2,7 % | 12,2 % | 20,64 € |

## 9. Modèle complet : 9,99 € TTC (appels refacturés : hypothèse prudente)

Par abonné : HT 8,33 €, Stripe 0,47 €, IA 3,31 €, marge brute 4,55 € / mois. Par utilisateur gratuit : 0,17 € / mois.

| Conversion | MAU | Abonnés | CA HT / mois | Coûts / mois (IA, Stripe, gratuits, infra) | Résultat d'exploitation* | Sur CA HT |
|---|---:|---:|---:|---:|---:|---:|
| 2 % | 1 000 | 20 | 166,50 € | 317,06 € | -150,56 € | -90,4 % |
| 2 % | 5 000 | 100 | 832,50 € | 1 403,14 € | -570,64 € | -68,5 % |
| 2 % | 10 000 | 200 | 1 665,00 € | 2 762,88 € | -1 097,88 € | -65,9 % |
| 2 % | 50 000 | 1000 | 8 325,00 € | 12 906,41 € | -4 581,41 € | -55,0 % |
| 5 % | 1 000 | 50 | 416,25 € | 425,10 € | -8,85 € | -2,1 % |
| 5 % | 5 000 | 250 | 2 081,25 € | 1 943,36 € | 137,89 € | 6,6 % |
| 5 % | 10 000 | 500 | 4 162,50 € | 3 843,32 € | 319,18 € | 7,7 % |
| 5 % | 50 000 | 2500 | 20 812,50 € | 18 308,59 € | 2 503,91 € | 12,0 % |
| 10 % | 1 000 | 100 | 832,50 € | 605,17 € | 227,33 € | 27,3 % |
| 10 % | 5 000 | 500 | 4 162,50 € | 2 843,73 € | 1 318,77 € | 31,7 % |
| 10 % | 10 000 | 1000 | 8 325,00 € | 5 644,05 € | 2 680,95 € | 32,2 % |
| 10 % | 50 000 | 5000 | 41 625,00 € | 27 312,24 € | 14 312,76 € | 34,4 % |
| 15 % | 1 000 | 150 | 1 248,75 € | 785,24 € | 463,51 € | 37,1 % |
| 15 % | 5 000 | 750 | 6 243,75 € | 3 744,09 € | 2 499,66 € | 40,0 % |
| 15 % | 10 000 | 1500 | 12 487,50 € | 7 444,78 € | 5 042,72 € | 40,4 % |
| 15 % | 50 000 | 7500 | 62 437,50 € | 36 315,88 € | 26 121,62 € | 41,8 % |

* Avant cotisations sociales, impôt et frais non modélisés (comptabilité, marketing, support) : ce n'est pas un bénéfice net.

## 10. Point mort selon le prix, la conversion et le scénario d'appel

Coût mensuel d'un utilisateur gratuit (quotas proposés) : 0,17 €. Charges fixes : infrastructure du palier atteint.

| Appels | Prix TTC | Conversion 2 % | 5 % | 10 % | 15 % |
|---|---:|---:|---:|---:|---:|
| nominal | 7,99 € | jamais (-4,89 € / abonné) | 1898 (37 960 MAU) | 21 (210 MAU) | 17 (113 MAU) |
| nominal | 8,99 € | jamais (-4,08 € / abonné) | 154 (3 080 MAU) | 15 (150 MAU) | 13 (86 MAU) |
| nominal | 9,99 € | jamais (-3,27 € / abonné) | 22 (440 MAU) | 12 (120 MAU) | 11 (73 MAU) |
| nominal | 12,99 € | jamais (-0,84 € / abonné) | 10 (200 MAU) | 7 (70 MAU) | 7 (46 MAU) |
| refacturé | 7,99 € | jamais (-5,59 € / abonné) | jamais (-0,38 € / abonné) | 32 (320 MAU) | 23 (153 MAU) |
| refacturé | 8,99 € | jamais (-4,78 € / abonné) | 1408 (28 160 MAU) | 20 (200 MAU) | 16 (106 MAU) |
| refacturé | 9,99 € | jamais (-3,97 € / abonné) | 140 (2 800 MAU) | 15 (150 MAU) | 12 (80 MAU) |
| refacturé | 12,99 € | jamais (-1,53 € / abonné) | 12 (240 MAU) | 8 (80 MAU) | 8 (53 MAU) |

Lecture : abonnés nécessaires (et utilisateurs actifs du mois correspondants) pour couvrir IA, Stripe, gratuits et infrastructure.

## 10 bis. Offre gratuite actuelle (40 crédits / jour en production) : un compte qui dépense tout sur une seule action

| Action | Coût / jour | Coût / mois (30 j) |
|---|---:|---:|
| Scènes (2 crédits / réplique) | 0,025 € | 0,75 € |
| Jeux (1 crédit / appel) | 0,020 € | 0,61 € |
| Dictées (1 crédit) | 0,005 € | 0,15 € |
| Voix naturelle (1 crédit / 3 phrases nouvelles) | 0,352 € | 10,55 € |
| Appel vocal, nominal (2 crédits / 10 s → 200 s) | 0,046 € | 1,38 € |
| Appel vocal, refacturé (un appel de 200 s) | 0,263 € | 7,90 € |

## 11. Variante : Claude Opus 5.5 comme fournisseur du texte (déjà branché, non actif)

| Réplique en scène (partenaire + correction) | Coût (millièmes de $) | Rapport à Gemini |
|---|---:|---:|
| Gemini 3.5 Flash-Lite | 1,347 | 1 |
| Claude Opus 5.5, sans cache | 14,692 | 10,9 |
| Claude Opus 5.5, cache relu (si la partie stable dépasse 512 tokens) | 7,472 | 5,5 |

## 12. Offres à gain garanti (appel en pipeline, voix Chirp 3 HD)

Minute d'appel en pipeline (pessimiste : 4 répliques/min, 100 caractères par réplique) : 0,93 € de l'heure avec Chirp 3 HD, 0,36 € avec WaveNet, 0,27 € sans la voix (voix auto-hébergée). Phrase lue : 80 caractères.

| Offre | Prix TTC | Quotas par mois | Scènes (texte) | Jeux | Dictées | Voix (TTS) | Appels vocaux | IA pire cas / mois | Gain net minimum / mois |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| Premium mensuel | 9,99 € | 450 répliques, 45 scènes, 90 parties, 300 dictées, 230 phrases lues, 75 min d'appel | 0,65 | 0,23 | 0,08 | 0,51 | 1,17 | 2,64 € | 5,11 € |
| Premium annuel | 114,99 € | 450 répliques, 45 scènes, 90 parties, 300 dictées, 230 phrases lues, 75 min d'appel | 0,65 | 0,23 | 0,08 | 0,51 | 1,17 | 2,64 € | 5,01 € |
| Intensif mensuel | 14,99 € | 1500 répliques, 150 scènes, 240 parties, 1000 dictées, 450 phrases lues, 170 min d'appel | 2,18 | 0,61 | 0,28 | 1,00 | 2,64 | 6,71 € | 5,11 € |

Gain net = HT − frais Stripe − IA − 0,10 € d'infrastructure, pour un abonné qui épuise tous ses quotas. Objectif : au moins 5,00 €.

| Premium annuel TTC | Soit / mois | Remise sur 12 × 9,99 € | Gain net minimum / mois |
|---|---:|---:|---:|
| 99,99 € | 8,33 € | 17 % | 4,00 € |
| 109,99 € | 9,17 € | 8 % | 4,67 € |
| 114,99 € | 9,58 € | 4 % | 5,01 € |
| 119,99 € | 10,00 € | 0 % | 5,35 € |

- Essai gratuit de 7 jours, 10 min d'appel par jour (Chirp 3 HD) : 1,21 € au plus par essai, payé une seule fois. Coût des essais par abonné : 59,47 € à 2 % de conversion, 23,06 € à 5 % de conversion, 10,92 € à 10 % de conversion.
- Essai gratuit de 7 jours, 5 min d'appel par jour (Chirp 3 HD) : 0,67 € au plus par essai, payé une seule fois. Coût des essais par abonné : 32,80 € à 2 % de conversion, 12,72 € à 5 % de conversion, 6,02 € à 10 % de conversion.
