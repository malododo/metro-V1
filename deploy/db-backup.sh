#!/usr/bin/env bash
# V10, point 2 bis : sauvegarde de la base du serveur (lancée chaque nuit par quai-backup.timer, installé par db-copy.sh).
# Les 7 dernières restent dans /opt/quai-backups (V13, point 9).
#   bash /opt/quai/deploy/db-backup.sh --check   relit la dernière sauvegarde dans une base d'essai, compte les écrans,
#                                                puis efface la base d'essai (rien n'est touché dans la vraie base)
#   bash /opt/quai/deploy/db-backup.sh --mensuel la même chose, une fois par mois (V14, STAB-04 ; appelée par update.sh) :
#                                                le résultat, daté, dans /opt/quai-veille/restauration.json (page État du
#                                                serveur) et dans restaurations.log ; un e-mail si l'essai rate
set -euo pipefail
cd /opt/quai/deploy
DB=$(grep -E '^DB_NAME=' .env | tail -1 | cut -d= -f2- || true); DB=${DB:-metro}
D=/opt/quai-backups
mkdir -p "$D"
# la sauvegarde la plus récente : celle de chaque nuit est faite par update.sh dans /opt/quai-backup (base-AAAAMMJJ) ;
# ce script-ci range les siennes dans $D
latest() { ls -1t /opt/quai-backup/base-*.archive.gz "$D"/quai-*.archive.gz 2>/dev/null | head -1 || true; }
count() { docker compose exec -T mongo mongosh --quiet --eval "db.getSiblingDB('$1').devices.countDocuments()" | tr -d '\r'; }

if [ "${1:-}" = "--check" ]; then
  F=$(latest)
  [ -n "$F" ] || { echo "Aucune sauvegarde pour l'instant."; exit 1; }
  docker compose exec -T mongo mongorestore --uri=mongodb://localhost:27017 --archive --gzip --nsFrom="$DB.*" --nsTo="verif.*" --drop --quiet < "$F"
  N=$(count verif)
  docker compose exec -T mongo mongosh --quiet --eval "db.getSiblingDB('verif').dropDatabase()" >/dev/null
  echo "Sauvegarde $(basename "$F") ($(du -h "$F" | cut -f1)) : $N écrans relus ; la base en a $(count "$DB")."
  exit 0
fi

if [ "${1:-}" = "--mensuel" ]; then
  V=/opt/quai-veille; mkdir -p "$V"
  MOIS="$(date +%Y-%m) b"                              # « b » : le premier essai (21/12) s'était mal lancé, il est refait
  [ "$(cat "$V/restauration.mois" 2>/dev/null || true)" = "$MOIS" ] && exit 0
  F=$(latest)
  [ -n "$F" ] || exit 0                              # pas encore de sauvegarde : on verra demain
  echo "$MOIS" > "$V/restauration.mois"              # un seul essai par mois, même s'il rate (l'e-mail le dit)
  OUT=$(bash /opt/quai/deploy/db-backup.sh --check 2>&1 </dev/null) && OK=true || OK=false
  # « N écrans relus ; la base en a M » : bon si on relit au moins un écran, et presque autant que la vraie base
  read -r LUS BASE < <(echo "$OUT" | sed -nE 's/.* : ([0-9]+) écrans relus ; la base en a ([0-9]+)\..*/\1 \2/p' | tail -1) || true
  LUS=${LUS:-0}; BASE=${BASE:-0}
  if [ "$LUS" -lt 1 ] || [ $((LUS * 10)) -lt $((BASE * 8)) ]; then OK=false; fi
  WHY=$([ "$OK" = true ] || echo "$OUT" | tail -3 | sed -E 's#mongodb(\+srv)?://[^ "]*#mongodb://•••#g' | cut -c1-300)
  python3 - "$OK" "$LUS" "$BASE" "$(basename "$F")" "$(date +%s)" "$WHY" > "$V/restauration.json.new" <<'PY'
import json, sys
ok, lus, base, f, at, why = sys.argv[1:7]
print(json.dumps({"ok": ok == "true", "ecrans": int(lus), "base": int(base), "fichier": f, "at": int(at), "pourquoi": why or None}))
PY
  mv "$V/restauration.json.new" "$V/restauration.json"
  echo "$(date '+%F %H:%M') · $([ "$OK" = true ] && echo réussie || echo RATÉE) · $(basename "$F") · $LUS écrans relus, $BASE dans la base" | tee -a "$V/restaurations.log"
  if [ "$OK" != true ]; then
    C=$(docker compose ps -q api 2>/dev/null | head -1)
    TO=$( (grep -E '^VEILLE_TO=' .env || true) | tail -1 | cut -d= -f2- | tr -d '"'); TO=${TO:-OptiGoassist@gmail.com}
    [ -n "$C" ] && timeout 90 docker exec -i -e VTO="$TO" -e VTEXT="La sauvegarde $(basename "$F") ne se relit pas bien : $LUS écrans relus, $BASE dans la base.

À regarder sur le serveur : bash /opt/quai/deploy/db-backup.sh --check" "$C" python - <<'PY' >/dev/null 2>&1 || true
import asyncio, os, sys
sys.path.insert(0, "/app/backend")
import server
print(asyncio.run(server.send_mail(os.environ["VTO"], "OptiGo · la restauration d'essai a raté", os.environ["VTEXT"])))
PY
  fi
  exit 0
fi

F="$D/quai-$(date +%F).archive.gz"
docker compose exec -T mongo mongodump --db="$DB" --archive --gzip --quiet > "$F.tmp" && mv "$F.tmp" "$F"
ls -1t "$D"/quai-*.archive.gz | tail -n +8 | xargs -r rm -f
echo "Sauvegarde : $F ($(du -h "$F" | cut -f1))"
