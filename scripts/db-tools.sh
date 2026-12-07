#!/bin/sh
# Outils de sauvegarde exécutés DANS le conteneur postgres:16-alpine (appelés par backup-db.ps1 et restore-db.ps1).
# La chaîne de connexion arrive par la variable DB_URL, jamais en argument (elle resterait dans l'historique).
set -eu
cmd="$1"; file="${2:-}"
case "$cmd" in
  dump)    pg_dump --format=custom --compress=9 --no-owner --no-privileges --dbname="$DB_URL" --file="/backup/$file" ;;
  check)   pg_restore --list "/backup/$file" | grep -q 'TABLE DATA public Users' ;;
  has-users)
    psql --dbname="$DB_URL" -tA -c 'SELECT to_regclass($$public."Users"$$) IS NOT NULL' | grep -q t || { echo f; exit 0; }
    psql --dbname="$DB_URL" -tA -c 'SELECT EXISTS (SELECT 1 FROM "Users")' ;;
  restore) pg_restore --clean --if-exists --no-owner --no-privileges --exit-on-error --dbname="$DB_URL" "/backup/$file" ;;
  summary)
    psql --dbname="$DB_URL" -tA -c 'SELECT (SELECT count(*) FROM "Users") || $$ comptes, $$ || (SELECT count(*) FROM "Sessions") || $$ scènes, $$ || (SELECT count(*) FROM "Messages") || $$ répliques, $$ || (SELECT count(*) FROM "Vocabulary") || $$ mots, $$ || (SELECT count(*) FROM "__EFMigrationsHistory") || $$ migrations$$' ;;
  *) echo "commande inconnue : $cmd" >&2; exit 2 ;;
esac
