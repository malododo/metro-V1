#!/usr/bin/env bash
# V12 (6/12), 3e essai — fait UNE seule fois, en root, par deploy/update.sh (journal : /opt/quai-once/20261206-base-3.log).
# Les deux premiers essais n'ont rien changé (sécurité : l'API est restée sur Atlas) : mongodump refuse « --db » quand
# l'adresse d'Atlas contient déjà un nom de base (même vide), et « --nsInclude » n'existe que pour mongorestore. On met
# donc le nom de la base DANS l'adresse (…mongodb.net/metro?…, authSource=admin comme chez Atlas), sans autre option.
#  1. La base passe de MongoDB Atlas à ce serveur (MongoDB 7 dans Docker, déjà prévu dans docker-compose.yml) :
#     l'API est arrêtée le temps de la copie (2-3 min, rien ne s'écrit pendant ce temps), chaque collection est comptée
#     des deux côtés ; seulement si tout est identique, l'API repart sur la base du serveur. Sinon, rien ne change.
#     L'adresse d'Atlas reste notée dans .env (MONGO_URL_ATLAS) pour revenir en arrière ; Atlas n'est pas touché.
# Rien de secret n'est écrit dans le journal (l'adresse de la base n'est jamais affichée).
set -uo pipefail
cd /opt/quai/deploy
DC="docker compose"
val() { (grep -E "^$1=" .env || true) | tail -1 | cut -d= -f2- | sed -e 's/^"//' -e 's/"$//'; }
SRC=$(val MONGO_URL)
DB=$(val DB_NAME); DB=${DB:-metro}
df -h / | sed 1d | awk '{print "Disque avant : utilisé "$3", libre "$4}'

health() {  # l'API répond-elle ? (jusqu'à 3 min)
  for _ in $(seq 1 36); do
    $DC exec -T api python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8000/health', timeout=5)" >/dev/null 2>&1 && return 0
    sleep 5
  done
  return 1
}
counts() {  # « collection:nombre » pour chaque collection, triées
  $DC exec -T mongo mongosh "$1" --quiet --eval "const d=db.getSiblingDB('$DB'); print(d.getCollectionNames().sort().map(c=>c+':'+d.getCollection(c).countDocuments()).join(' '))" 2>/dev/null | tr -d '\r' | tail -1
}

echo; echo "== 1. La base sur ce serveur"
case "$SRC" in
  mongodb://mongo:*) echo "Déjà sur ce serveur : rien à copier." ; MOVED=skip ;;
  "") echo "MONGO_URL est vide dans .env : rien n'est changé." ; MOVED=no ;;
  *)
    MOVED=no
    grep -q '^COMPOSE_PROFILES=' .env || echo 'COMPOSE_PROFILES=db' >> .env
    $DC up -d mongo
    ok=0; for _ in $(seq 1 60); do $DC exec -T mongo mongosh --quiet --eval 'db.runCommand({ping: 1}).ok' >/dev/null 2>&1 && { ok=1; break; }; sleep 2; done
    if [ "$ok" != 1 ]; then echo "MongoDB ne démarre pas sur ce serveur : la base reste sur Atlas."; else
      mkdir -p /opt/quai-backup && chmod 700 /opt/quai-backup
      F=/opt/quai-backup/atlas-$(date +%Y%m%d-%H%M).archive.gz
      echo "API arrêtée le temps de la copie ($(date -u +%H:%M) UTC)"
      $DC stop api
      SRCDB=$(printf '%s' "$SRC" | sed -E 's#^(mongodb(\+srv)?://[^/?]+)/?[^?]*#\1/'"$DB"'#')
      case "$SRCDB" in *authSource=*) ;; *\?*) SRCDB="$SRCDB&authSource=admin" ;; *) SRCDB="$SRCDB?authSource=admin" ;; esac
      if $DC exec -T mongo mongodump --uri="$SRCDB" --archive --gzip --quiet > "$F" 2>/opt/quai-once/dump.err && [ -s "$F" ]; then
        chmod 600 "$F"
        echo "Copie d'Atlas : $(du -h "$F" | cut -f1)"
        $DC exec -T mongo mongorestore --uri=mongodb://localhost:27017 --archive --gzip --drop --quiet < "$F"
        A=$(counts "$SRC"); B=$(counts "mongodb://localhost:27017")
        echo "Atlas       : $A"
        echo "Ce serveur  : $B"
        if [ -n "$A" ] && [ "$A" = "$B" ]; then
          SRC="$SRC" awk '/^MONGO_URL_ATLAS=/ {next}
            /^MONGO_URL=/ {print "MONGO_URL_ATLAS=" ENVIRON["SRC"]; print "MONGO_URL=mongodb://mongo:27017"; next} {print}' .env > .env.new
          chmod 600 .env.new && mv .env.new .env
          $DC up -d
          if health; then MOVED=yes; echo "L'API tourne sur la base du serveur."; else
            echo "L'API ne répond pas sur la base du serveur : retour sur Atlas."
            awk '/^MONGO_URL=/ {next} /^MONGO_URL_ATLAS=/ {sub(/^MONGO_URL_ATLAS=/, "MONGO_URL="); print; next} {print}' .env > .env.new
            chmod 600 .env.new && mv .env.new .env
            $DC up -d; health && echo "L'API est revenue sur Atlas."
          fi
        else
          echo "Les nombres ne collent pas : la base reste sur Atlas, rien n'est changé."
        fi
      else
        echo "La copie d'Atlas a échoué : la base reste sur Atlas. Raison : $(sed -E 's#mongodb(\+srv)?://[^ "]*#mongodb://•••#g' /opt/quai-once/dump.err | tail -2)"
      fi
      rm -f /opt/quai-once/dump.err
      $DC up -d api
      health && echo "API en ligne ($(date -u +%H:%M) UTC)"
    fi
    ;;
esac

echo; echo "== 2. Une copie de la base tout de suite"
if [ "$(val MONGO_URL)" = "mongodb://mongo:27017" ]; then
  mkdir -p /opt/quai-backup && chmod 700 /opt/quai-backup
  F=/opt/quai-backup/base-$(date +%Y%m%d).archive.gz
  if $DC exec -T mongo mongodump --db="$DB" --archive --gzip --quiet > "$F" && [ -s "$F" ]; then chmod 600 "$F"; touch /opt/quai-backup/.stamp; echo "Copie : $(du -h "$F" | cut -f1)"; else echo "Copie ratée"; fi
else
  echo "(la base est encore sur Atlas : pas de copie ici)"
fi

df -h / | sed 1d | awk '{print "Disque après : utilisé "$3", libre "$4}'
echo "Fini à $(date -u +%H:%M) UTC (base : $MOVED)"
