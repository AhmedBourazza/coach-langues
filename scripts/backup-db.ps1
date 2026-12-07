<#
.SYNOPSIS
  Sauvegarde de la base PostgreSQL de Réplique (format « custom » de pg_dump, compressé, restaurable table par table).

.DESCRIPTION
  La chaîne de connexion est lue dans la variable d'environnement REPLIQUE_DB_URL (jamais en argument : elle
  resterait dans l'historique du terminal), au format postgresql://utilisateur:motdepasse@hôte:port/base?sslmode=require.
  pg_dump tourne dans l'image officielle postgres:16-alpine : rien à installer à part Docker.
  Le fichier produit contient des données personnelles : le garder chiffré, hors du dépôt, et le supprimer à la fin
  de la durée de conservation prévue par la politique de confidentialité.

.EXAMPLE
  $env:REPLIQUE_DB_URL = "postgresql://…"      # copiée depuis le tableau de bord de l'hébergeur de la base
  ./scripts/backup-db.ps1 -OutDir D:\sauvegardes
#>
param(
  [string]$OutDir = (Join-Path $PSScriptRoot "..\backups"),
  [string]$Image = "postgres:16-alpine"
)
$ErrorActionPreference = "Stop"
if (-not $env:REPLIQUE_DB_URL) { throw "Renseigne d'abord `$env:REPLIQUE_DB_URL (chaîne de connexion postgresql://…)." }

New-Item -ItemType Directory -Force $OutDir | Out-Null
$name = "replique-{0:yyyyMMdd-HHmmss}.dump" -f (Get-Date).ToUniversalTime()
$dir = (Resolve-Path $OutDir).Path
$tools = (Resolve-Path $PSScriptRoot).Path

# --no-owner / --no-privileges (dans db-tools.sh) : restaurable sur une autre base, avec un autre propriétaire.
docker run --rm -e "DB_URL=$($env:REPLIQUE_DB_URL)" -v "${dir}:/backup" -v "${tools}:/scripts:ro" $Image sh /scripts/db-tools.sh dump $name
if ($LASTEXITCODE -ne 0) { throw "pg_dump a échoué (code $LASTEXITCODE)." }

# Contrôle immédiat : le fichier se relit et contient bien les données des comptes.
docker run --rm -v "${dir}:/backup" -v "${tools}:/scripts:ro" $Image sh /scripts/db-tools.sh check $name
if ($LASTEXITCODE -ne 0) { throw "Sauvegarde illisible ou incomplète : $(Join-Path $dir $name)" }
$size = [math]::Round((Get-Item (Join-Path $dir $name)).Length / 1KB)
Write-Host "Sauvegarde vérifiée : $(Join-Path $dir $name) ($size Ko)"
