<#
.SYNOPSIS
  Restaure une sauvegarde de Réplique (fichier de backup-db.ps1) dans une base PostgreSQL.

.DESCRIPTION
  La base cible est lue dans REPLIQUE_RESTORE_URL. Par sécurité, le script refuse une base qui contient déjà des
  comptes, sauf avec -Force : on restaure d'abord dans une base NEUVE, on vérifie, puis on bascule l'application
  (ConnectionStrings__Default) vers elle. Les migrations EF déjà présentes dans la sauvegarde sont reconnues par
  l'API au démarrage (table __EFMigrationsHistory) : rien n'est réappliqué.

.EXAMPLE
  $env:REPLIQUE_RESTORE_URL = "postgresql://replique:…@localhost:55432/replique_restauree"
  ./scripts/restore-db.ps1 -File .\backups\replique-20261207-031500.dump
#>
param(
  [Parameter(Mandatory = $true)][string]$File,
  [switch]$Force,
  [string]$Image = "postgres:16-alpine"
)
$ErrorActionPreference = "Stop"
if (-not $env:REPLIQUE_RESTORE_URL) { throw "Renseigne d'abord `$env:REPLIQUE_RESTORE_URL (base cible, postgresql://…)." }
$path = (Resolve-Path $File).Path
$dir = Split-Path $path
$name = Split-Path $path -Leaf
$tools = (Resolve-Path $PSScriptRoot).Path
function Invoke-DbTool([string]$command, [string]$arg = "") {
  docker run --rm -e "DB_URL=$($env:REPLIQUE_RESTORE_URL)" -v "${dir}:/backup" -v "${tools}:/scripts:ro" $Image sh /scripts/db-tools.sh $command $arg
  if ($LASTEXITCODE -ne 0) { throw "$command a échoué (code $LASTEXITCODE)." }
}

if ("$(Invoke-DbTool has-users)".Trim() -eq "t" -and -not $Force) {
  throw "La base cible contient déjà des comptes. Restaure dans une base neuve, ou relance avec -Force en connaissance de cause."
}
Invoke-DbTool restore $name | Out-Null
Write-Host "Restauration terminée : $(Invoke-DbTool summary)"
