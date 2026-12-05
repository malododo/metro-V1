#!/usr/bin/env bash
# V10, point 2 bis : la base de données passe de MongoDB Atlas au serveur netcup. À lancer une seule fois, APRÈS l'arrêt
# de Render :  bash /opt/quai/deploy/db-copy.sh
# Rien de secret n'est affiché : l'adresse d'Atlas est lue dans deploy/.env, puis gardée en secours (MONGO_URL_ATLAS).
set -euo pipefail
cd /opt/quai/deploy
val() { grep -E "^$1=" .env | tail -1 | cut -d= -f2- || true; }
SRC=$(val MONGO_URL)
DB=$(val DB_NAME); DB=${DB:-metro}
case "$SRC" in
  mongodb://mongo:*) echo "La base est déjà sur ce serveur."; exit 0 ;;
  "") echo "MONGO_URL est vide dans deploy/.env : rien à copier."; exit 1 ;;
esac
mkdir -p /opt/quai-backups

echo "› La base sur ce serveur (MongoDB 7, mémoire limitée)"
grep -q '^COMPOSE_PROFILES=' .env || echo 'COMPOSE_PROFILES=db' >> .env
docker compose up -d mongo
until docker compose exec -T mongo mongosh --quiet --eval 'db.runCommand({ping: 1}).ok' >/dev/null 2>&1; do sleep 2; done

echo "› Copie depuis Atlas (quelques minutes)"
F=/opt/quai-backups/atlas-$(date +%F-%H%M).archive.gz
SRCDB=$(printf '%s' "$SRC" | sed -E 's#^(mongodb(\+srv)?://[^/?]+)/?[^?]*#\1/'"$DB"'#')  # V12 : la base dans l'adresse (mongodump n'a pas --nsInclude)
case "$SRCDB" in *authSource=*) ;; *\?*) SRCDB="$SRCDB&authSource=admin" ;; *) SRCDB="$SRCDB?authSource=admin" ;; esac
docker compose exec -T mongo mongodump --uri="$SRCDB" --archive --gzip --quiet > "$F"
docker compose exec -T mongo mongorestore --uri=mongodb://localhost:27017 --archive --gzip --drop --quiet < "$F"

A=$(docker compose exec -T mongo mongosh "$SRC" --quiet --eval "db.getSiblingDB('$DB').devices.countDocuments()" | tr -d '\r')
B=$(docker compose exec -T mongo mongosh --quiet --eval "db.getSiblingDB('$DB').devices.countDocuments()" | tr -d '\r')
echo "  Écrans : $A sur Atlas, $B sur ce serveur"
if [ "$A" != "$B" ]; then echo "Les nombres ne collent pas : le serveur reste sur Atlas, rien n'est changé."; exit 1; fi

echo "› Le serveur prend sa propre base (Atlas reste noté en secours dans .env, ligne MONGO_URL_ATLAS)"
SRC="$SRC" awk '/^MONGO_URL_ATLAS=/ {next}
  /^MONGO_URL=/ {print "MONGO_URL_ATLAS=" ENVIRON["SRC"]; print "MONGO_URL=mongodb://mongo:27017"; next} {print}' .env > .env.new
chmod 600 .env.new && mv .env.new .env
docker compose up -d

echo "› Sauvegarde chaque nuit à 3 h 30 (les 14 dernières, dans /opt/quai-backups)"
cat > /etc/systemd/system/quai-backup.service <<UNIT
[Unit]
Description=OptiGo : sauvegarde de la base
[Service]
Type=oneshot
ExecStart=/usr/bin/env bash /opt/quai/deploy/db-backup.sh
UNIT
cat > /etc/systemd/system/quai-backup.timer <<UNIT
[Unit]
Description=OptiGo : sauvegarde de la base chaque nuit
[Timer]
OnCalendar=*-*-* 03:30
Persistent=true
[Install]
WantedBy=timers.target
UNIT
systemctl daemon-reload && systemctl enable --now quai-backup.timer
bash /opt/quai/deploy/db-backup.sh
echo
echo "C'est fait. Vérifie demain :  bash /opt/quai/deploy/db-backup.sh --check"
echo "Retour à Atlas si besoin : dans .env, remettre l'adresse de MONGO_URL_ATLAS dans MONGO_URL, puis docker compose up -d"
