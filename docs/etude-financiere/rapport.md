# Étude financière — coût IA par utilisateur et offre Premium

*6 décembre 2026. Aucun appel aux modèles n'a été fait pendant l'étude. Rien n'a été changé dans l'application : prompts, modèles et comportements sont restés tels quels.*

**Fichiers de l'étude :**

- ce rapport ;
- [`modele.py`](modele.py), le modèle qui produit tous les chiffres ;
- [`resultats.md`](resultats.md), les tableaux complets.

Pour refaire les calculs avec d'autres hypothèses, modifiez la section `HYPOTHÈSES` de `modele.py`, puis lancez :

```
python docs/etude-financiere/modele.py > docs/etude-financiere/resultats.md
```

**Trois natures de chiffres**, toujours distinguées :

| Marque | Sens |
|---|---|
| **[mesuré]** | Tiré de la table `AiUsages` de la base locale : 125 vrais appels, les 4 et 5 décembre 2026, 17 comptes. |
| **[tarif]** | Grille officielle du fournisseur, vérifiée en ligne le 6 décembre 2026. |
| **[hypothèse]** | Valeur choisie, modifiable dans `modele.py`. |

Tout le reste est **calculé** à partir de ces trois sources.

---

## Recommandation en bref

> **Mise à jour du 6 décembre 2026 : voir la section J.** L'appel vocal passe en pipeline (transcription, réplique, voix Google Chirp 3 HD) au lieu de Gemini Live. Deux offres laissent **au moins 5 € de gain net par mois, même pour l'abonné qui épuise tous ses quotas** : **Premium à 9,99 €** (75 min d'appel par mois) et **Intensif à 14,99 €** (2 h 50). L'annuel passe à **114,99 €**. Les prix et quotas du tableau ci-dessous (première version, appel Gemini Live) sont remplacés par ceux de la section J.

| Question | Réponse |
|---|---|
| **Prix Premium** | **9,99 € TTC par mois** et **99,99 € TTC par an** (2 mois offerts, −17 %). |
| **Ce que comprend Premium** | Voix naturelle, appels vocaux en temps réel, scènes et jeux en volume, bilans, dictées. Le détail est en E. |
| **Limites** | 100 répliques/jour, 20 parties/jour et 100 dictées/jour. 40 phrases nouvelles en voix naturelle/jour (800/mois), les réécoutes étant gratuites. **30 min d'appel/mois**, 10 min/jour au plus, appels de 5 min au plus. |
| **Coût moyen d'un abonné** | **2,61 €/mois** si l'appel vocal est facturé une fois, **3,31 €/mois** dans l'hypothèse prudente. Abonné qui épuise tous les quotas chaque jour : 7,95 € à 10,81 €. |
| **Marge brute** | **55 à 63 % du HT** au prix mensuel : 4,55 € à 5,25 € par abonné et par mois, après TVA, frais Stripe et IA. **49 à 60 %** sur l'annuel. |
| **Rentabilité** | **10 % de conversion** : point mort entre **12 et 15 abonnés** (120 à 150 utilisateurs actifs). **5 %** : **22 à 140 abonnés** (440 à 2 800 actifs). **2 %** : **jamais**, avec l'offre gratuite proposée. |

**Deux préalables :**

1. **Mesurer le coût réel d'un appel vocal avant de lancer Premium.** L'application enregistre déjà l'usage réel de chaque appel dans `AiUsages`. Trois à cinq appels de test suffisent.
2. **Passer au palier payant de Gemini.** La production tourne aujourd'hui sur le palier gratuit :
   - `Legal__AiProviderMayTrain=true` ;
   - plafond global de 450 crédits/jour.

   Ce palier rend les coûts actuels nuls, mais il ne tient pas une offre payante. Ses quotas sont limités et les données servent à l'entraînement, ce qui est incompatible avec une promesse Premium.

---

## A. Coûts des fournisseurs

Tous les tarifs ont été vérifiés le 6 décembre 2026, en dollars par million de tokens sauf mention contraire, palier payant « Standard ».

| Modèle (usage dans l'app) | Entrée | Sortie | Autres | Source |
|---|---:|---:|---|---|
| `gemini-3.5-flash-lite` : scènes, corrections, bilans, jeux, secours de transcription | 0,30 $ (texte, image, vidéo, audio) | 2,50 $ (raisonnement compris) | Cache relu 0,03 $. Stockage du cache 1,00 $/M tokens/heure. Palier gratuit : gratuit. | [aistudio.google.com/docs/pricing](https://aistudio.google.com/docs/pricing) |
| `gemini-3.1-flash-tts-preview` : voix naturelle | 1,00 $ (texte) | 20,00 $ (audio) | Lot (Batch) : 0,50 $ / 10,00 $. Palier gratuit : gratuit. | idem |
| `gemini-3.8-live` : appels vocaux | 0,75 $ (texte), 3,00 $ ou 0,005 $/min (audio) | 4,50 $ (texte), 12,00 $ ou 0,018 $/min (audio) | Pas de cache, pas de lot. Palier gratuit : gratuit. | idem |
| Unité audio Gemini | « 25 tokens par seconde d'audio » | | | idem |
| Groq `whisper-large-v3-turbo` : dictées | 0,04 $ par heure d'audio | — | **Minimum facturé : 10 s par requête.** `whisper-large-v3` : 0,111 $/h. | [console.groq.com/docs/speech-to-text](https://console.groq.com/docs/speech-to-text) |
| `claude-opus-5-5` (branché, non actif) | 4,00 $ | 20,00 $ | Cache relu 0,20 $ (×0,05). Écriture 5 min 5,00 $ (×1,25). Écriture 1 h ×2. Minimum mis en cache : 512 tokens. | documentation Anthropic (vérifiée lors de l'audit précédent) |
| Recherche Google (grounding) | 5 000 requêtes/mois offertes, puis 14 $ / 1 000 | | | Non utilisée par l'app |

| Autres coûts | Tarif | Source |
|---|---|---|
| Stripe, cartes standard de l'EEE | **1,5 % + 0,25 €**. Cartes premium de l'EEE : 2,8 % + 0,25 €. Royaume-Uni : 2,5 % + 0,25 €. Internationales : 3,15 % + 0,25 €. Conversion de devise : +2 %. | [stripe.com/fr/pricing](https://stripe.com/fr/pricing) |
| Stripe Billing (abonnements) | **0,7 %** du volume, paiement à l'utilisation | [stripe.com/fr/billing/pricing](https://stripe.com/fr/billing/pricing) |
| Render, service web | 0.5c-512mb : 7 $/mois. 1c-2g : 25 $. 2c-4g : 85 $. 2c-8g : 135 $. | [render.com/pricing](https://render.com/pricing) |
| Render, abonnement d'espace | Hobby : 0 $. Pro : 25 $/mois. Bande passante : 5 Go puis 25 Go inclus selon le plan, puis 0,15 $/Go. | idem |
| Render Postgres | free : 0 $. 0.5c-1g : 19 $. 1c-2g : 40 $. 1c-4g : 55 $. 2c-8g : 100 $. 2c-16g : 160 $. Stockage : 0,30 $/Go. | idem |
| Neon (autre option) | Gratuit : 100 CU-heures/projet. Launch : 0,106 $/CU-heure et 0,35 $/Go-mois. | [neon.com/pricing](https://neon.com/pricing) (mise à jour du 2026-12-01) |
| Brevo (emails) | Gratuit : 300 emails/jour. Starter : 7 €/mois (dès 5 000 emails/mois). Standard : 15 €/mois. | [brevo.com/pricing](https://www.brevo.com/pricing/) |
| Taux de change | 1 € = 1,0801 $ (BCE, 4 décembre 2026) | [ecb.europa.eu](https://www.ecb.europa.eu/stats/policy_and_exchange_rates/euro_reference_exchange_rates/html/eurofxref-graph-usd.en.html) |
| TVA | 20 % (taux normal français) | — |

**Les tarifs codés dans l'app sont justes.** Les valeurs par défaut de `Pricing:*` dans `AiUsageLog` coïncident avec la grille officielle pour Flash-Lite, TTS, Live et Opus 5.5. Les `CostUsd` déjà enregistrés sont donc exacts au tarif payant.

**Point non documenté (risque n°1).** Sur le forum officiel Gemini, des développeurs signalent un mode de facturation des appels en temps réel : à chaque échange, tout le contexte accumulé (audio des échanges précédents compris) serait refacturé en entrée. La documentation tarifaire ne le dit pas. Le modèle calcule donc deux scénarios :

- **nominal** : chaque token est facturé une fois ;
- **refacturé** : le contexte est refacturé à chaque échange.

Le code additionne déjà les `usageMetadata` de chaque échange (`CallRelay`, action `call`). Une mesure réelle tranchera.

---

## B. Coût par fonctionnalité

Les optimisations de l'audit précédent sont déjà dans les mesures. Rien n'est compté deux fois :

| Optimisation | Effet sur ce modèle |
|---|---|
| Une seule correction par réplique (`Corrections:Samples=1`) | Déjà dans les mesures. |
| Historique limité à 16 messages | Pris en compte dans le calcul des répliques. |
| Réserve de contenus de jeux (`GamePool`) | Déjà dans la moyenne des appels « jeu ». |
| Cache de la voix (mémoire, base de 1 500 clips, génération unique des demandes simultanées) | Compté par l'hypothèse de 25 % de phrases déjà générées. |
| Cache implicite de Gemini | **Aucune remise comptée** : nos consignes (~1 000 tokens) sont sous le minimum de 4 096 tokens. |
| Cache Claude | Hors champ : Claude n'est pas le fournisseur actif. |

| Usage | Appels IA | Tokens entrée / sortie | Nature | Coût unitaire |
|---|---:|---|---|---:|
| Ouverture de scène | 1 | 693 / 76 | **[mesuré]** n=4 | 0,40 m$ |
| Réplique en scène, début : partenaire + correction | 2 | 650+1 098 / 80+165 | correction **[mesuré]** n=2, partenaire **[hypothèse]** | 1,14 m$ |
| Réplique en scène, fenêtre de 16 messages pleine | 2 | 1 400+1 098 / 80+165 | **[hypothèse]** | 1,36 m$ |
| Bilan de fin (12 répliques) | 1 | 2 000 / 450 | **[hypothèse]**, jamais mesuré | 1,73 m$ |
| **Scène complète** de 8 / 12 / 20 répliques | 18 / 26 / 42 | — | calcul | **11,9 / 17,5 / 28,6 m$** |
| Appel « jeu » (génération et jugement confondus) | 1 | 447 / 165 | **[mesuré]** n=109 | 0,55 m$ |
| **Partie de jeu** | 5 | — | **[hypothèse]** 5 appels (2,3 mesurés en dev, parties écourtées) | **2,7 m$** |
| **Phrase lue pour la 1ʳᵉ fois** (voix naturelle) | 1 | 24 / 157 audio (≈ 6,3 s) | **[mesuré]** n=10 | **3,16 m$** |
| Phrase demandée, avec 25 % déjà en cache | 0,75 | — | **[hypothèse]** | 2,37 m$ |
| **Dictée** Groq, 12 s (10 s facturées au minimum) | 1 | — | **[tarif]** + **[hypothèse]** durée | **0,13 m$** |
| Dictée par le secours Gemini, 12 s | 1 | 500 / 60 | **[hypothèse]** | 0,30 m$ |
| Correction pendant un appel | 1 | 1 098 / 165 | **[mesuré]** | 0,74 m$ |
| **Appel vocal** de 1 / 3 / 5 / 10 min, **nominal** | flux | 25 tokens/s, partenaire 45 % du temps | **[tarif]** + **[hypothèse]** | **16 / 45 / 74 / 147 m$** |
| **Appel vocal** de 1 / 3 / 5 / 10 min, **refacturé** | flux | un échange toutes les 10 s | **[hypothèse]** | **40 / 236 / 590 / 2 158 m$** |

*m$ = millième de dollar.*

**Par minute d'appel :**

- nominal : **0,015 $/min** ;
- refacturé : **0,08 $/min** pour un appel de 3 min, **0,22 $/min** pour un appel de 10 min.

Dans le scénario refacturé, le coût **croît avec le carré de la durée**.

**Le barème en crédits est déséquilibré.** Coût réel d'un crédit selon l'action :

| Action | Coût d'un crédit |
|---|---:|
| Texte, jeux | 0,55 à 0,64 m$ |
| Dictée | 0,13 m$ |
| **Voix naturelle** (1 crédit = 3 phrases) | **9,5 m$**, soit 15 fois le texte |
| Appel vocal, nominal | 1,2 m$ |
| Appel vocal, refacturé, appel de 10 min | 18 m$ |

---

## C. Coût par utilisateur

Hypothèses par jour actif, toutes **[hypothèse]** :

| Profil | Jours actifs/mois | Scènes × répliques | Parties | Dictées | Phrases voix | Appel |
|---|---:|---|---:|---:|---:|---|
| Occasionnel | 6 | 1 × 8 | 1 | 4 | 12 | — |
| Actif | 15 | 2 × 12 | 3 | 12 | 40 | 4 min (1 appel) |
| Intensif | 26 | 4 × 20 | 6 | 30 | 100 | 15 min (2 appels) |

Coût **sans plafond**, en euros :

| Profil | Scènes | Jeux | Dictées | Voix | Appels (nominal / refacturé) | **Jour actif** | **Semaine** | **Mois** | **An** |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| Occasionnel | 0,07 | 0,02 | 0,00 | 0,16 | 0 | 0,04 | 0,06 | **0,24** | 2,91 |
| Actif | 0,49 | 0,11 | 0,02 | 1,32 | 0,82 / 5,46 | 0,18 / 0,49 | 0,64 / 1,71 | **2,76 / 7,40** | 33 / 89 |
| Intensif | 2,76 | 0,40 | 0,10 | 5,71 | 5,30 / 60,25 | 0,55 / 2,66 | 3,29 / 15,97 | **14,26 / 69,21** | 171 / 831 |

Pour les profils actif et intensif, la deuxième valeur suppose l'appel vocal refacturé.

**Ce qu'il faut retenir :**

- Le **texte** (scènes, corrections, bilans, jeux, dictées) est bon marché : moins de 3,50 €/mois, même pour un intensif.
- Ce qui coûte, c'est la **voix** : la voix naturelle et surtout l'appel en temps réel.
- Sans plafond, un intensif qui appelle 15 min/jour coûte entre 14 € et 69 €/mois. Aucun prix grand public ne couvre cela.

---

## D. Simulations financières

Utilisateurs actifs du mois (MAU), **tous gratuits et sans plafond**. Mélange **[hypothèse]** : 60 % occasionnels, 30 % actifs, 10 % intensifs.

Infrastructure **[hypothèse sur tarifs vérifiés]** :

- jusqu'à 1 000 MAU : 1 service web et 1 base ;
- jusqu'à 10 000 MAU : 2 instances et une base plus grosse ;
- 50 000 MAU : 4 instances.

| MAU | IA/mois (nominal) | IA/mois (refacturé) | Infra/mois | Total par utilisateur |
|---:|---:|---:|---:|---:|
| 100 | 240 € | 929 € | 43 € | 2,83 € / 9,72 € |
| 500 | 1 200 € | 4 644 € | 43 € | 2,49 € / 9,37 € |
| 1 000 | 2 401 € | 9 288 € | 71 € | 2,47 € / 9,36 € |
| 5 000 | 12 005 € | 46 438 € | 174 € | 2,44 € / 9,32 € |
| 10 000 | 24 009 € | 92 877 € | 304 € | 2,43 € / 9,32 € |
| 50 000 | 120 047 € | 464 385 € | 613 € | 2,41 € / 9,30 € |

**Part de chaque fonctionnalité dans le coût IA :**

| Scénario | Voix naturelle | Appels | Scènes | Jeux | Dictées |
|---|---:|---:|---:|---:|---:|
| Nominal | **44 %** | **32 %** | 19 % | 3 % | 1 % |
| Refacturé | 11 % | **83 %** | 5 % | 1 % | 0 % |

**Les fonctionnalités qui menacent la rentabilité :**

1. **L'appel vocal en temps réel.** C'est le seul poste dont le coût peut exploser, avec la durée et le nombre d'appels.
2. **La voix naturelle.** C'est le premier poste en usage normal, et elle est sous-tarifée en crédits.

L'infrastructure pèse peu : 15 % du total à 100 utilisateurs, moins de 4 % dès 500.

---

## E. Proposition commerciale

Les quotas des deux offres s'appuient sur des mécanismes qui existent déjà :

- crédits du jour ;
- voix du navigateur quand la voix naturelle est refusée ;
- durée maximale d'un appel ;
- tranches de 10 s payées d'avance.

### Gratuit : « Découverte »

| Fonction | Limite | Coût |
|---|---|---|
| Scènes | 1 scène/jour, 8 répliques corrigées, avec bilan | Texte, bon marché |
| Jeux | 2 parties/jour | |
| Dictées | 10/jour | |
| Voix | **Voix du navigateur** (gratuite, déjà en place) | Coût nul |
| Appels vocaux | Non inclus | Option : un appel découverte unique de 2 min par compte vérifié, à 0,03 $ (nominal) ou 0,12 $ (refacturé) |
| Condition | Email vérifié avant d'utiliser l'IA au-delà d'un essai | Déjà développé, voir I |

**Coût moyen d'un gratuit : 0,17 €/mois.** C'est le chiffre qui rend le freemium viable. Avec la voix naturelle à 5 phrases/jour et 10 répliques, il monterait à 0,31 €/mois, et le point mort disparaîtrait sous 10 % de conversion.

### Premium

*Quotas de la première version, remplacés par la section J.*

| Fonction | Limite (« usage raisonnable » affiché) |
|---|---|
| Scènes | 100 répliques/jour (8 scènes), bilans illimités dans cette limite |
| Jeux | 20 parties/jour |
| Dictées | 100/jour |
| Voix naturelle | 40 phrases **nouvelles**/jour, 800/mois. **Réécoutes gratuites.** Au-delà : voix du navigateur, sans blocage. |
| **Appels vocaux** | **30 min/mois**, 10 min/jour au plus, **5 min par appel au plus**. Compteur visible. |
| Remise à zéro | Chaque jour à minuit UTC pour les quotas du jour. À la date anniversaire de l'abonnement pour les quotas du mois, y compris pour l'annuel. |

**Pas d'illimité réel.** Le texte est « large », mais plafonné. La voix et les appels sont comptés et affichés.

**Coût d'un abonné :**

| Cas | Nominal | Refacturé |
|---|---:|---:|
| Moyenne (25 % occasionnels, 50 % actifs, 25 % intensifs) **[hypothèse]** | **2,61 €/mois** | **3,31 €/mois** |
| Pire cas : tous les quotas épuisés 30 jours sur 30 | 7,95 € | 10,81 € |

---

## F. Recommandation tarifaire

Prix mensuel, coût IA moyen Premium compris :

| Prix TTC | HT | TVA | Stripe | Marge brute (nominal) | Marge brute (refacturé) |
|---:|---:|---:|---:|---:|---:|
| 4,99 € | 4,16 € | 0,83 € | 0,36 € | 1,19 € (28,7 %) | 0,49 € (11,9 %) |
| 6,99 € | 5,83 € | 1,17 € | 0,40 € | 2,81 € (48,3 %) | 2,12 € (36,3 %) |
| 7,99 € | 6,66 € | 1,33 € | 0,43 € | 3,63 € (54,5 %) | 2,93 € (44,0 %) |
| 8,99 € | 7,49 € | 1,50 € | 0,45 € | 4,44 € (59,2 %) | 3,74 € (49,9 %) |
| **9,99 €** | **8,33 €** | **1,66 €** | **0,47 €** | **5,25 € (63,0 %)** | **4,55 € (54,7 %)** |
| 12,99 € | 10,83 € | 2,16 € | 0,54 € | 7,68 € (71,0 %) | 6,98 € (64,5 %) |
| 14,99 € | 12,49 € | 2,50 € | 0,58 € | 9,31 € (74,5 %) | 8,61 € (68,9 %) |

**Prix minimal pour une marge brute cible** (sur le HT) :

| Marge cible | Nominal | Refacturé |
|---:|---:|---:|
| 60 % | 9,18 € | 11,42 € |
| 70 % | 12,53 € | 15,59 € |
| 75 % | 15,33 € | 19,08 € |
| 80 % | 19,75 € | 24,58 € |

Prix annuel :

| Annuel TTC | Remise | Marge brute/an (nominal) | Marge brute/an (refacturé) |
|---:|---:|---:|---:|
| 89,99 € | 25 % | 41,48 € (55,3 %) | 33,10 € (44,1 %) |
| **99,99 €** | **17 %** | **49,60 € (59,5 %)** | **41,21 € (49,5 %)** |
| 119,99 € (pour 12,99 €/mois) | 23 % | 65,82 € (65,8 %) | 57,44 € (57,4 %) |

### Pourquoi 9,99 € par mois et 99,99 € par an

*Première version : l'annuel à 99,99 € ne garantit plus 5 € de gain (section J).*

- **Le seuil des 60 % de marge.** 9,99 € est le premier prix sous 10 € qui atteint 60 % de marge brute dans le scénario nominal, et il reste au-dessus de 50 % dans le scénario prudent.
- **8,99 € ne suffit pas.** La marge n'est que de 50 à 59 %, et le point mort à 5 % de conversion grimpe à 154 abonnés (nominal) et 1 408 (refacturé).
- **Pourquoi pas 12,99 €.** Ce prix atteint 65 à 71 % de marge. Il ne se justifie que si Premium inclut davantage d'appel vocal, ce qui en ferait le produit d'appel.
- **Atteindre 70 à 80 %** demande 12,53 € à 24,58 €, ou moins d'appel vocal. Avec 15 min d'appel par mois, 9,99 € donne 62,5 à 64,9 % (tableau 8 bis de `resultats.md`).
- **L'annuel à 99,99 €** (2 mois offerts) garde environ 50 à 60 % de marge. À 89,99 € (−25 %), le scénario prudent tombe à 44 %.

---

## G. Rentabilité

Modèle complet à **9,99 € TTC, scénario prudent (refacturé)** : 0,17 € par gratuit, 4,55 € de marge brute par abonné.

| Conversion | MAU | Abonnés | CA HT/mois | Coûts (IA, Stripe, gratuits, infra) | **Résultat d'exploitation** |
|---:|---:|---:|---:|---:|---:|
| 2 % | 1 000 | 20 | 167 € | 317 € | **−151 €** |
| 2 % | 10 000 | 200 | 1 665 € | 2 763 € | **−1 098 €** |
| 2 % | 50 000 | 1 000 | 8 325 € | 12 906 € | **−4 581 €** |
| 5 % | 1 000 | 50 | 416 € | 425 € | −9 € |
| 5 % | 10 000 | 500 | 4 163 € | 3 843 € | **+319 €** (7,7 %) |
| 5 % | 50 000 | 2 500 | 20 813 € | 18 309 € | **+2 504 €** (12,0 %) |
| 10 % | 1 000 | 100 | 833 € | 605 € | **+227 €** (27,3 %) |
| 10 % | 10 000 | 1 000 | 8 325 € | 5 644 € | **+2 681 €** (32,2 %) |
| 15 % | 10 000 | 1 500 | 12 488 € | 7 445 € | **+5 043 €** (40,4 %) |
| 15 % | 50 000 | 7 500 | 62 438 € | 36 316 € | **+26 122 €** (41,8 %) |

Le tableau complet (16 lignes) est dans `resultats.md`.

**Point mort** (abonnés nécessaires, et MAU correspondants) :

| Prix | Scénario | 2 % | 5 % | 10 % | 15 % |
|---|---|---|---|---|---|
| 9,99 € | nominal | jamais | **22** (440) | **12** (120) | 11 (73) |
| 9,99 € | refacturé | jamais | **140** (2 800) | **15** (150) | 12 (80) |
| 8,99 € | refacturé | jamais | 1 408 (28 160) | 20 (200) | 16 (106) |
| 12,99 € | refacturé | jamais | 12 (240) | 8 (80) | 8 (53) |

**Comment lire ces chiffres :**

- Chaque abonné porte le coût de (1 − c) / c gratuits, où c est le taux de conversion.
- À 2 %, cela fait 49 gratuits × 0,17 € ≈ 8,5 € par abonné, plus que sa marge de 4,55 €. Le modèle ne se rentabilise alors qu'avec une offre gratuite encore plus étroite (moins de 0,09 €/mois et par gratuit) ou un essai limité dans le temps.
- Le « résultat d'exploitation » n'est **pas un bénéfice net**. Il est calculé avant :
  - cotisations sociales et impôt (statut à préciser, taux URSSAF à vérifier) ;
  - comptabilité, marketing, support, remboursements et litiges.
- TVA hors France : la TVA du pays du client s'applique via le guichet OSS au-delà du seuil européen des ventes à distance. Ce point est à vérifier avec un comptable.

---

## H. Risques

| Risque | Gravité | Pourquoi |
|---|---|---|
| **Appel vocal refacturé à chaque échange** | Critique | Coût quadratique : 3 min = 0,24 $, 10 min = 2,16 $. Avec 60 min/mois, la marge à 9,99 € tombe à 27 % ; avec 120 min, à 12 %. **Rien n'est mesuré à ce jour.** |
| **Voix naturelle sous-tarifée en crédits** | Élevé | 1 crédit = 3 phrases = 9,5 m$. Avec l'offre gratuite actuelle de 40 crédits/jour, un compte peut générer 120 phrases/jour, soit **10,55 €/mois** au palier payant. C'est le pire cas du barème actuel. |
| Appel vocal dans l'offre gratuite actuelle | Élevé | 40 crédits = 200 s d'appel/jour, soit 1,38 €/mois (nominal) à **7,90 €/mois** (refacturé) par compte gratuit. |
| **Comptes multiples** | Élevé | Les quotas sont par compte. L'email vérifié existe désormais, mais n'est pas encore exigé pour consommer. Turnstile n'est pas activé. |
| Bascule vers Claude Opus 5.5 | Élevé si activé | Une réplique coûte **10,9 fois plus** sans cache et 5,5 fois plus avec cache. Premium à 9,99 € n'est pas viable avec Claude comme fournisseur principal du texte. |
| Fin du palier gratuit Gemini | Certain dès le lancement payant | Coût IA aujourd'hui nul en production, mais plafonné à 450 crédits/jour pour tout le site. Le palier payant est indispensable (quotas, et données non utilisées pour l'entraînement). |
| Modèles en préversion (TTS `-preview`) | Moyen | Le tarif peut changer. La page annonce des hausses au 1er janvier 2027 pour d'autres modèles ; Flash-Lite 3.5 n'est pas concerné. |
| Taille de l'échantillon mesuré | Moyen | 125 appels, 2 jours, usage de développement. Aucune mesure pour le bilan, les dictées et les appels. Les hypothèses doivent être recalées après un mois de production payante. |
| Change euro/dollar | Faible à moyen | Les coûts IA sont en dollars. Une hausse de 10 % du dollar fait perdre 3 à 4 points de marge. |

---

## I. Recommandations : changements à envisager dans le code

*À développer **après** décision. Rien n'est implémenté dans cette mission.*

**Ce qui existe déjà et sert de base :**

- `CreditService` : solde du jour par compte, plafond global avec verrou PostgreSQL, sous-plafond démo, journal des dépenses avec remboursement en cas d'échec ;
- `CallGuard` : un seul appel par compte, avec bail ;
- `Calls:MaxSecondsPerCall` et tranches de 10 s payées d'avance ;
- `DemoGuard` (3 démos par IP et par jour) et `LoginGuard` ;
- limite d'envoi d'emails ;
- vérification de l'email ;
- voix du navigateur en relais ;
- `AiUsageLog`, qui enregistre le coût réel de chaque appel.

**Changements recommandés :**

1. **Coût réel par compte.** Ajouter `UserId`, et l'offre, à `AiUsage`. Aujourd'hui la table ne dit pas qui a consommé. On obtient alors le coût réel par compte, par jour et par abonnement, avec une requête SQL simple et un tableau de bord d'administration.
2. **Quotas par offre et par fonctionnalité.** Créer une table `PlanQuota` (offre, fonctionnalité, jour, mois) contrôlée dans `CreditService.TrySpendAsync`. Garder le journal existant, en ajoutant la période d'abonnement.
3. **Rééquilibrer la voix naturelle :** 1 crédit par phrase nouvelle, ou un quota distinct en phrases. Les réécoutes restent gratuites grâce aux caches existants.
4. **Appels vocaux.** Les compter en secondes par mois (quota distinct). Utiliser `Calls:MaxSecondsPerCall` par offre (300 s en Premium). Afficher un compteur avant et pendant l'appel.
5. **Mesurer avant de vendre.** Faire 3 à 5 appels de test de 2, 5 et 10 min au palier payant, puis comparer :
   - l'action `call` dans `AiUsages` ;
   - la facture de la console Google.

   Si la refacturation se confirme, garder des appels courts et, à tester, régler le seuil de compression de la fenêtre glissante (`contextWindowCompression`).
6. **Budget plafond par compte**, en filet de sécurité, au-delà des quotas : par exemple 3 fois le coût moyen, soit environ 9 €/mois pour un Premium. Au-delà, appliquer des **restrictions progressives** :
   1. voix naturelle → voix du navigateur ;
   2. appels suspendus ;
   3. texte ralenti.

   Jamais de baisse de qualité des réponses. L'utilisateur est toujours prévenu.
7. **Détection d'anomalies.** Une tâche quotidienne signale :
   - les comptes au-dessus du 99ᵉ centile de coût ou à plus de 3 fois leur moyenne sur 7 jours ;
   - les appels systématiquement coupés à la durée maximale ;
   - les demandes identiques répétées ;
   - les nombreuses inscriptions depuis une même IP.
8. **Comptes multiples :**
   - exiger l'email vérifié pour les crédits au-delà d'un essai ;
   - activer Turnstile à l'inscription ;
   - limiter les inscriptions par IP et par jour ;
   - préférer la connexion Google ;
   - donner l'appel découverte une seule fois, à un compte vérifié.
9. **Alertes :**
   - seuil de dépense globale du jour (par exemple 120 % de la prévision), avec email à l'administrateur via Brevo ;
   - alertes budgétaires et plafond de dépense côté Google Cloud et Groq ;
   - interrupteur par fonctionnalité (appels coupés) en plus de `Credits:GlobalDaily`.
10. **Remises à zéro.** Garder minuit UTC pour les quotas du jour. Utiliser le début de période de l'abonnement Stripe (`current_period_start`) pour les quotas du mois. Les abonnés annuels ont aussi un quota mensuel.
11. **Transparence.** Une page « Mon usage » affiche les quotas restants par fonctionnalité et la date de remise à zéro. Une limite atteinte n'est jamais silencieuse.

---

## J. Mise à jour du 6 décembre 2026 : offres à gain garanti

**Objectif fixé : au moins 5 € de gain net par abonné et par mois, même pour celui qui épuise tous ses quotas chaque mois.** Gain net = prix HT − frais Stripe − coût de tous les modèles − 0,10 € d'infrastructure. Les chiffres viennent de la section 12 de `resultats.md` (fonction `offers_section` de `modele.py`).

### Ce qui a changé

- **L'appel vocal passe en pipeline** : transcription Groq Whisper, réplique et correction Gemini 3.5 Flash-Lite, voix Google Cloud **Chirp 3 HD** (choisie au test d'écoute : WaveNet et la voix du navigateur sonnent « robot »). Chaque réplique ne reprend que les 24 dernières lignes de l'appel : **une minute coûte le même prix au début et à la fin**, contrairement au risque de refacturation de Gemini Live (section H).
- **Coût d'une heure d'appel**, hypothèses pessimistes (4 répliques par minute, 100 caractères par réplique, palier gratuit de la voix ignoré) : **0,93 € avec Chirp 3 HD**, 0,36 € avec WaveNet, 0,27 € avec une voix auto-hébergée. À comparer à 0,67 € à 5,10 € avec Gemini Live.
- **Mesures** : 11 répliques d'appels de test du 6 décembre 2026, valeurs les plus hautes retenues. Tarifs : Chirp 3 HD 30 $ et WaveNet 4 $ par million de caractères (tarifs officiels Google Cloud).
- **Hypothèses pessimistes sur le reste** : historique de scène toujours plein, dictées comptées au prix du secours Gemini, phrases lues de 80 caractères, aucun cache.

### Les offres

Les quotas sont **mensuels** : ce sont eux qui garantissent le gain. Une limite par jour peut rester plus haute, pour que l'abonné puisse beaucoup pratiquer un jour et peu le lendemain.

| Par mois | **Premium** 9,99 € (ou 114,99 €/an) | **Intensif** 14,99 € |
|---|---:|---:|
| Répliques de scène (avec correction) | 450 (≈ 15/jour) | 1 500 (≈ 50/jour) |
| Scènes (ouverture et bilan) | 45 | 150 |
| Parties de jeux | 90 (≈ 3/jour) | 240 (≈ 8/jour) |
| Dictées | 300 (≈ 10/jour) | 1 000 (≈ 33/jour) |
| Phrases lues en voix Chirp 3 HD (réécoutes gratuites) | 230 | 450 |
| **Appel vocal** | **75 min** (15 missions de 5 min) | **170 min** (≈ 1 mission de 6 min par jour) |
| Coût IA, pire cas | 2,64 € | 6,71 € |
| **Gain net minimum** | **5,11 €** (annuel : 5,01 €) | **5,11 €** |

### L'annuel

| Annuel TTC | Soit par mois | Remise | Gain net minimum / mois |
|---:|---:|---:|---:|
| 99,99 € | 8,33 € | 17 % | 4,00 € |
| 109,99 € | 9,17 € | 8 % | 4,67 € |
| **114,99 €** | **9,58 €** | **4 %** | **5,01 €** |

L'annuel à 99,99 € ne tient pas l'objectif. À 114,99 €, la remise n'est que de 4 % : son intérêt pour l'abonné tient surtout au paiement unique. Accepter environ 4 € de gain minimum sur l'annuel, en échange de l'argent encaissé d'avance, reste une option.

### L'essai gratuit de 7 jours

| Appel par jour | Coût maximal d'un essai | Coût des essais par abonné (2 % / 5 % / 10 % de conversion) |
|---:|---:|---:|
| 10 min | 1,21 € | 59,47 € / 23,06 € / 10,92 € |
| 5 min | 0,67 € | 32,80 € / 12,72 € / 6,02 € |

C'est un coût d'acquisition, payé une fois par essai, pas chaque mois. En pire cas (chaque essayeur utilise tout), 10 min par jour ne se rembourse en quelques mois qu'au-dessus de 5 % de conversion. **5 min par jour** (une mission par jour) divise ce risque par deux.

### Face à la concurrence (prix vérifiés le 6 décembre 2026)

- **ChatGPT** (page d'aide officielle) : 3 h de voix par 24 h sur Go et Plus, 15 h sur Pro à 100 $, illimité sur Pro à 200 $. Impossible à suivre sur le temps de parole.
- **Duolingo** (appel vidéo de l'abonnement Max) : appels illimités, mais **1 à 3 min par appel**.
- **Speak** et **Praktika** : aucun prix ni limite sur leurs sites. D'après des sites d'avis (App Store américain, non officiel) : Speak environ 17,99 $/mois, Praktika environ 9,99 à 11,99 $/mois, Duolingo Max environ 29,99 $/mois.

Conséquence : vendre des **missions** (objectif, appel court, bilan, révision des erreurs), pas des minutes. Le temps passé hors appel (scènes, jeux, dictées) coûte peu et peut être généreux.

### Ce qui reste à faire

1. **Mesurer de vrais appels longs** (plusieurs minutes). La borne de 0,93 €/h est prudente ; si le coût réel est plus bas, les minutes d'appel pourront augmenter.
2. **Coder les quotas mensuels par offre** (section I, points 2 et 4) et un compteur de minutes visible.
3. **Étape 7 (voix auto-hébergée)** : l'heure d'appel tomberait à environ 0,27 €, soit 4 à 5 h d'appel par mois possibles à 9,99 €.

