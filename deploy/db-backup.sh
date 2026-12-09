#!/usr/bin/env bash
# V10, point 2 bis : sauvegarde de la base du serveur (lancée chaque nuit par quai-backup.timer, installé par db-copy.sh).
# Les 7 dernières restent dans /opt/quai-backups (V13, point 9).
#   bash /opt/quai/deploy/db-backup.sh --check   relit la dernière sauvegarde dans une base d'essai, compte les écrans,
#                                                puis efface la base d'essai (rien n'est touché dans la vraie base)
set -euo pipefail
cd /opt/quai/deploy
DB=$(grep -E '^DB_NAME=' .env | tail -1 | cut -d= -f2- || true); DB=${DB:-metro}
D=/opt/quai-backups
mkdir -p "$D"
count() { docker compose exec -T mongo mongosh --quiet --eval "db.getSiblingDB('$1').devices.countDocuments()" | tr -d '\r'; }

if [ "${1:-}" = "--check" ]; then
  F=$(ls -1t "$D"/quai-*.archive.gz 2>/dev/null | head -1 || true)
  [ -n "$F" ] || { echo "Aucune sauvegarde pour l'instant."; exit 1; }
  docker compose exec -T mongo mongorestore --uri=mongodb://localhost:27017 --archive --gzip --nsFrom="$DB.*" --nsTo="verif.*" --drop --quiet < "$F"
  N=$(count verif)
  docker compose exec -T mongo mongosh --quiet --eval "db.getSiblingDB('verif').dropDatabase()" >/dev/null
  echo "Sauvegarde $(basename "$F") ($(du -h "$F" | cut -f1)) : $N écrans relus ; la base en a $(count "$DB")."
  exit 0
fi

F="$D/quai-$(date +%F).archive.gz"
docker compose exec -T mongo mongodump --db="$DB" --archive --gzip --quiet > "$F.tmp" && mv "$F.tmp" "$F"
ls -1t "$D"/quai-*.archive.gz | tail -n +8 | xargs -r rm -f
echo "Sauvegarde : $F ($(du -h "$F" | cut -f1))"
