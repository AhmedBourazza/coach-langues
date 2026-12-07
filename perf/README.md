# Tests de charge (k6)

Deux scripts, lancés depuis l'image officielle `grafana/k6` (rien à installer à part Docker) contre une instance
**dédiée** de l'API : jamais contre la production, jamais contre la base de développement.

| Script | Ce qu'il mesure |
|---|---|
| `capacity.js` | La capacité d'une instance, palier par palier, à débit imposé : pages « Aujourd'hui » par seconde (6 lectures d'API chacune), puis connexions par mot de passe par seconde. Le débit ne baisse pas quand le serveur ralentit : le palier où il ne suit plus se voit nettement. |
| `load.js` | Un usage mêlé : des utilisateurs qui naviguent (lectures, pauses de lecture), des connexions en continu et des visiteurs qui chargent le site, en même temps. |

Les actions qui appellent un modèle d'IA ne sont pas mesurées : leur débit est borné par les quotas des fournisseurs et
par les crédits, pas par le serveur.

## Lancer

```powershell
# 1. Base dédiée, vide (les migrations s'appliquent au démarrage)
docker exec coach-langues-postgres-1 createdb -U replique replique_perf

# 2. L'image de production, dans les conditions de l'offre gratuite de Render (0,1 processeur, 512 Mo, 10 connexions)
docker build -t replique-perf:local .
$key = [Convert]::ToBase64String((1..48 | ForEach-Object { Get-Random -Maximum 256 }))
docker run -d --name replique-perf --cpus=0.1 --memory=512m -p 127.0.0.1:5060:10000 `
  -e "ConnectionStrings__Default=Host=host.docker.internal;Port=55432;Database=replique_perf;Username=replique;Password=replique-dev" `
  -e "Jwt__Key=$key" -e Database__MaxPoolSize=10 -e RateLimits__AuthPerMinute=100000 `
  -e Privacy__BackgroundCleanup=false -e Demo__Enabled=false replique-perf:local

# 3. Les mesures
docker run --rm -i -e BASE=http://host.docker.internal:5060 -v ${PWD}/perf:/perf:ro grafana/k6 run /perf/capacity.js
docker run --rm -i -e BASE=http://host.docker.internal:5060 -e PEAK=60 -e LOGIN_RATE=1 -v ${PWD}/perf:/perf:ro grafana/k6 run /perf/load.js

# 4. Ménage
docker rm -f replique-perf; docker exec coach-langues-postgres-1 dropdb -U replique replique_perf
```

`RateLimits__AuthPerMinute` est relevé **sur cette instance seulement** : tous les utilisateurs virtuels de k6 partagent
une seule adresse IP, la limite de 10 connexions par minute et par IP les bloquerait tous. La limite elle-même est
vérifiée par les tests de l'API (`RateLimitTests`).

## Résultats (07/12/2026)

Poste : Windows 11, 16 cœurs ; PostgreSQL 16 dans Docker sur le même poste (latence réseau vers la base quasi nulle,
plus faible qu'en production, où la base est hébergée ailleurs). Image construite depuis le `Dockerfile` du dépôt,
environnement `Production`.

### Offre gratuite de Render : 0,1 processeur, 512 Mo, 10 connexions à la base

**Capacité palier par palier** (`capacity.js`, 40 s par palier, 0 erreur sur toutes les mesures). Une « page » =
les 6 lectures d'API de la page Aujourd'hui, envoyées en parallèle.

| Palier | Instance chaude (image d'origine) | Démarrage à froid, image d'origine | Démarrage à froid, image ReadyToRun |
|---|---|---|---|
| 1 page/s (6 lectures/s) | p95 188 ms | p95 4,3 s (compilation à la volée) | p95 3,6 s (idem) |
| 2 pages/s (12 lectures/s) | p95 187 ms | p95 402 ms | p95 493 ms |
| 4 pages/s (24 lectures/s) | p95 188 ms | p95 549 ms | p95 99 ms |
| 6 pages/s (36 lectures/s) | **p95 447 ms, p99 953 ms** | p95 265 ms | p95 94 ms |
| 1 connexion/s seule | p95 790 ms | p95 8,6 s | p95 1,3 s |

Lecture :
- Le plancher d'environ 190 ms vient du quota de processeur : 10 ms de calcul par tranche de 100 ms ; une page de
  6 lectures en parallèle dépasse souvent la tranche et attend la suivante.
- Une connexion coûte ~50 ms de calcul (PBKDF2, 100 000 itérations, le minimum recommandé) : sur 0,1 processeur,
  ~0,5 s par connexion. Une connexion par seconde occupe donc la moitié de l'instance.
- Juste après un démarrage, la première minute est lente le temps que .NET optimise le code chaud. Les écarts entre
  séries (jusqu'à ×3 au même palier) montrent le bruit de mesure sur un processeur aussi bridé : retenir des ordres
  de grandeur.

**Usage mêlé** (`load.js`, PEAK=60, 1 connexion/s, 10 chargements du site/s) : 60 utilisateurs qui chargent chacun une
page toutes les 2 à 3 s demandent ~84 lectures/s, environ 3 fois la capacité mesurée. Résultat : 0 erreur sur
3 679 requêtes, mais lectures p95 16 s et connexions p95 18,7 s. L'instance sature ; rien ne casse, tout attend.

**Réveil après mise en veille** (l'offre gratuite endort l'instance après 15 min sans visite), 3 essais :

| | `/health` répond | 1re page Aujourd'hui | Total |
|---|---|---|---|
| Image d'origine | 13,8 – 13,9 s | 10,9 – 12,2 s | ~25 s |
| Image ReadyToRun (adoptée dans le `Dockerfile`) | 9,0 – 9,1 s | 5,9 – 8,2 s | ~15 – 17 s |

ReadyToRun compile le code de l'API et de ses bibliothèques à la construction de l'image (+40 Mo d'image) ; .NET
réoptimise ensuite le code chaud comme d'habitude.

**Ce que ça veut dire** : l'offre gratuite tient ~24 lectures/s confortablement, soit de l'ordre d'une centaine
d'utilisateurs actifs en même temps s'ils ouvrent une page toutes les 30 s (estimation à partir de ce modèle
d'usage, pas une mesure d'utilisateurs réels), et beaucoup moins pendant une vague de connexions. Elle ne tient pas
des milliers d'utilisateurs simultanés.

### Même image sur 1 processeur (1 Go, 30 connexions à la base)

| Palier | p95 | p99 | Erreurs |
|---|---|---|---|
| 10 à 80 pages/s (60 à 480 lectures/s) | 13 – 26 ms | 17 – 315 ms | 0 |
| **120 pages/s (720 lectures/s)** | **190 ms** | 370 ms | 0 — API à 104 % d'un processeur, PostgreSQL à 87 % |
| 180 et 240 pages/s demandées | 3,1 s | 3,4 s | 0 — débit plafonné vers 600 lectures/s, le reste attend |
| 5 et 10 connexions/s | 93 ms | 111 – 125 ms | 0 |

Avec 10 fois plus de processeur, la capacité est multipliée par 20 à 30 (le bridage à 0,1 processeur coûte plus que sa
part). Avec le même modèle d'usage (une page toutes les 30 s), une instance à 1 processeur sert de l'ordre de
3 000 utilisateurs actifs simultanés : estimation, pas mesure d'utilisateurs réels.

**Pour des milliers d'utilisateurs** : passer à une offre payante d'au moins 1 processeur, puis ajouter des instances
(l'API est sans état, voir « Montée en charge » dans le README). La base devient alors le goulot : à 720 lectures/s,
PostgreSQL est déjà à 87 % d'un processeur, car chaque requête fait deux lectures (le tampon de sécurité du jeton,
puis les données). Pistes, à mesurer avant d'adopter : regrouper les 6 lectures de la page Aujourd'hui en une seule,
garder le tampon de sécurité quelques secondes en mémoire (au prix d'une révocation retardée d'autant sur les autres
instances), un pooler de connexions (PgBouncer) au-delà de 3 instances.

## Performance du site (Lighthouse 12, profil mobile simulé)

Page d'accueil. « Avant » : la production (ancienne version, servie par Cloudflare en HTTP/2 et compressée).
« Après » : le build de cet audit servi localement derrière un proxy HTTP/2 compressé (Caddy), pour des conditions
de transport comparables. Serveurs différents : ordre de grandeur, pas mesure stricte.

| | Avant (production) | Après (local, HTTP/2) |
|---|---|---|
| Performance | 81, 81 | 83, 86 |
| LCP (plus grand élément affiché) | 4,5 – 4,7 s | 3,8 s |
| CLS (décalages de mise en page) | 0,012 – 0,045 | 0 – 0,012 |
| Images trop grandes pour leur affichage | 766 Kio | 61 Kio |
| SEO | 92 (robots.txt invalide) | 100 |
| Accessibilité, bonnes pratiques | 100, 100 | 100, 100 |

Ce qui a changé : versions réduites des photos (320 et 640 px, `srcset`/`sizes`) ; zone de page d'au moins un écran
de haut (le pied de page ne remonte plus pendant le chargement) ; `robots.txt` servi tel quel au lieu de la page
HTML ; cache d'un an pour les fichiers à empreinte du build.

Reste à faire : la feuille de style globale (112 Ko non compressés, ~100 Ko inutilisés par page) bloque le premier
affichage ; la découper par page demande de déplacer les styles dans les composants (chantier à part).
