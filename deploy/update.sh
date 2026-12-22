#!/usr/bin/env bash
# Appelé toutes les 5 minutes : si la branche main a changé sur GitHub, on récupère et on reconstruit le serveur.
set -euo pipefail
cd /opt/quai
export GIT_SSH_COMMAND="ssh -i /root/.ssh/quai -o StrictHostKeyChecking=accept-new"
# V10, point 8 bis : les mises à jour de l'appli (branche « ota », publiée par GitHub › Actions › « Publier la mise à
# jour de l'appli »), recopiées dans /opt/quai-ota/current. Le dossier /opt/quai-ota ne bouge jamais (le serveur le voit
# en /ota) : on remplace seulement current, d'un coup. Fait AVANT la reconstruction du serveur et dans sa propre
# fonction : une erreur ici est écrite dans le journal (journalctl -u quai-update) mais n'arrête rien d'autre.
ota_copy() {
  git fetch -q origin +refs/heads/ota:refs/remotes/origin/ota || { echo "OTA : impossible de lire la branche ota"; return 1; }
  local NEW; NEW=$(git rev-parse origin/ota)
  # on recopie aussi si l'ancienne copie est vide (une copie ratée avait laissé .rev sans le dossier updates)
  [ "$NEW" = "$(cat /opt/quai-ota/current/.rev 2>/dev/null || true)" ] && [ -d /opt/quai-ota/current/updates ] && return 0
  mkdir -p /opt/quai-ota
  rm -rf /opt/quai-ota/next /opt/quai-ota/old
  mkdir /opt/quai-ota/next
  git archive "$NEW" | tar -x -C /opt/quai-ota/next || { echo "OTA : copie ratée"; return 1; }
  [ -d /opt/quai-ota/next/updates ] || { echo "OTA : copie vide"; return 1; }
  echo "$NEW" > /opt/quai-ota/next/.rev
  if [ -d /opt/quai-ota/current ]; then mv /opt/quai-ota/current /opt/quai-ota/old; fi
  mv /opt/quai-ota/next /opt/quai-ota/current
  rm -rf /opt/quai-ota/old
  echo "Mises à jour de l'appli : $(git rev-parse --short "$NEW")"
}
ota_copy || true

# V11 (1/12) : les cartes préparées par GitHub (workflow cartes.yml, branche « cartes »), recopiées comme les mises à
# jour de l'appli : /opt/quai-cartes ne bouge jamais (le serveur le voit en /cartes-root), on remplace current d'un coup
cartes_copy() {
  git fetch -q origin +refs/heads/cartes:refs/remotes/origin/cartes 2>/dev/null || return 0
  local NEW; NEW=$(git rev-parse origin/cartes)
  [ "$NEW" = "$(cat /opt/quai-cartes/current/.rev 2>/dev/null || true)" ] && return 0
  mkdir -p /opt/quai-cartes
  rm -rf /opt/quai-cartes/next /opt/quai-cartes/old
  mkdir /opt/quai-cartes/next
  git archive "$NEW" | tar -x -C /opt/quai-cartes/next || { echo "Cartes : copie ratée"; return 1; }
  echo "$NEW" > /opt/quai-cartes/next/.rev
  if [ -d /opt/quai-cartes/current ]; then mv /opt/quai-cartes/current /opt/quai-cartes/old; fi
  mv /opt/quai-cartes/next /opt/quai-cartes/current
  rm -rf /opt/quai-cartes/old
  echo "Cartes : $(git rev-parse --short "$NEW")"
}
cartes_copy || true

{
git fetch -q origin main
if [ "$(git rev-parse HEAD)" != "$(git rev-parse origin/main)" ]; then
  git reset -q --hard origin/main
  cd deploy && docker compose up -d --build && docker image prune -f >/dev/null
  # V11 (1/12) : Caddy relit sa configuration (sinon un changement du Caddyfile n'était pris qu'au redémarrage du serveur)
  docker compose exec -T caddy caddy reload --config /etc/caddy/Caddyfile >/dev/null 2>&1 || true
  echo "Serveur mis à jour : $(git rev-parse --short HEAD)"
fi
cd /opt/quai
# V14 (NET-02, 22/12) : Caddy voit le Caddyfile par un montage de ce seul fichier ; « git reset » en écrit un nouveau, et le
# conteneur gardait l'ancien (« reload » relisait donc l'ancien : les en-têtes de sécurité n'étaient jamais arrivés). On
# compare, on vérifie le nouveau, et on recrée Caddy (2 à 3 s). S'il est refusé, l'ancien continue.
caddy_refresh() {
  cd /opt/quai/deploy
  docker compose exec -T caddy cat /etc/caddy/Caddyfile </dev/null 2>/dev/null | cmp -s - Caddyfile && return 0
  if ! docker compose run --rm --no-deps -T caddy caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile </dev/null >/tmp/caddy-validate.txt 2>&1; then
    echo "Caddyfile refusé, l'ancien reste :"; tail -3 /tmp/caddy-validate.txt; return 0
  fi
  docker compose up -d --no-deps --force-recreate caddy </dev/null && echo "Caddy : nouvelle configuration"
}
(caddy_refresh) || true
bash deploy/web-copy.sh || echo "Version navigateur : copie ratée, l'ancienne reste"  # V14 (SITE-01) : n'arrête plus la suite (sauvegardes…)
# V12 (1/12) : la veille du serveur (mémoire, temps de réponse, e-mail d'alerte) ; elle mesure toutes les 10 minutes
bash deploy/veille.sh || true
# V14 (STAB-04) : une fois par mois, la dernière sauvegarde est relue dans une base d'essai (résultat daté)
bash deploy/db-backup.sh --mensuel </dev/null || true
# V12 (6/12) : les tâches à faire UNE seule fois (deploy/once/*.sh), lancées ici en root, chacune une fois pour toutes
# (même si elle échoue : elle dit pourquoi, on en écrit une autre). Le journal, sans aucun secret (les adresses de base
# sont masquées), est lisible dans /opt/quai-once, y compris par le runner de GitHub qui le relève.
mkdir -p /opt/quai-once && chmod 755 /opt/quai-once
for t in /opt/quai/deploy/once/*.sh; do
  [ -f "$t" ] || continue
  n=$(basename "$t" .sh)
  [ -f "/opt/quai-once/$n.done" ] && continue
  touch "/opt/quai-once/$n.done"
  echo "Tâche unique : $n"
  (bash "$t" 2>&1 || echo "(sortie en erreur)") | sed -E 's#mongodb(\+srv)?://[^ "]*#mongodb://•••#g' > "/opt/quai-once/$n.log" || true
  chmod 644 "/opt/quai-once/$n.log" || true
done
# V11 (D24) : une fois par semaine, le ménage de Docker (relevé du 29/11 : 7,9 Go de volumes sans conteneur, 1 Go de cache de construction ;
# l'image des captures reste). Les volumes nommés en service (base, caches, Caddy) ne sont pas touchés.
STAMP=/opt/quai-prune.stamp
if [ ! -f "$STAMP" ] || [ -n "$(find "$STAMP" -mtime +6 2>/dev/null)" ]; then
  docker image prune -f >/dev/null 2>&1 || true   # seulement les images orphelines (celle des captures reste)
  docker builder prune -f --filter "until=168h" >/dev/null 2>&1 || true
  docker volume prune -f --filter "label!=com.docker.compose.project" >/dev/null 2>&1 || true   # jamais ceux de docker compose
  touch "$STAMP"
  echo "Ménage Docker fait"
fi
# V11 (Q01) : une copie de la base chaque nuit (relevé du 29/11 : aucune sauvegarde trouvée). L'adresse de la base est
# lue dans deploy/.env sans jamais être affichée ; les copies restent sur ce serveur, lisibles par root seulement.
# V13, point 9 : les 7 dernières seulement (une semaine), et un petit relevé sans secret pour le diagnostic.
BK=/opt/quai-backup
BSTAMP=$BK/.stamp
if [ ! -f "$BSTAMP" ] || [ -n "$(find "$BSTAMP" -mmin +1380 2>/dev/null)" ]; then
  MURL=$( (grep -E '^MONGO_URL=' /opt/quai/deploy/.env 2>/dev/null || true) | head -1 | cut -d= -f2- | sed -e 's/^"//' -e 's/"$//')
  if [ -n "$MURL" ]; then
    mkdir -p "$BK" && chmod 700 "$BK"
    F="$BK/base-$(date +%Y%m%d).archive.gz"
    # V12 (6/12) : la base est sur ce serveur (conteneur « mongo », sans port ouvert) : la copie se fait dans son conteneur
    if [ "${MURL#mongodb://mongo:}" != "$MURL" ]; then
      DBN=$( (grep -E '^DB_NAME=' /opt/quai/deploy/.env 2>/dev/null || true) | tail -1 | cut -d= -f2-); DBN=${DBN:-metro}
      BOK=0; (cd /opt/quai/deploy && docker compose exec -T mongo mongodump --db="$DBN" --archive --gzip --quiet > "$F.tmp") && [ -s "$F.tmp" ] && mv "$F.tmp" "$F" && BOK=1
      rm -f "$F.tmp"
    else
      BOK=0; docker run --rm --network host -v "$BK:/b" mongo:7 mongodump --quiet --uri "$MURL" --gzip --archive="/b/$(basename "$F")" >/dev/null 2>&1 && BOK=1
    fi
    if [ "$BOK" = 1 ]; then
      chmod 600 "$F"; touch "$BSTAMP"; echo "Copie de la base faite"
      ls -1t "$BK"/base-*.archive.gz 2>/dev/null | tail -n +8 | xargs -r rm -f
    else
      echo "Copie de la base ratée"
    fi
  fi
  unset MURL
fi
# V13, point 9 : le relevé des sauvegardes (noms, tailles, dates) et où est la base — jamais d'adresse ni de mot de passe
{
  echo "Relevé du $(date '+%d/%m %H:%M')"
  if grep -qE '^MONGO_URL=("?)mongodb://mongo:' /opt/quai/deploy/.env 2>/dev/null; then echo "Base : sur ce serveur"; else echo "Base : ailleurs (Atlas ?)"; fi
  if grep -qE '^MONGO_URL_ATLAS=.+' /opt/quai/deploy/.env 2>/dev/null; then echo "Secours Atlas noté dans .env : oui"; else echo "Secours Atlas noté dans .env : non"; fi
  echo "Sauvegardes ($BK) :"
  ls -lht --time-style='+%d/%m %H:%M' "$BK"/base-*.archive.gz 2>/dev/null | awk '{n=$NF; sub(/.*\//, "", n); print "  "$6" "$7"  "$5"  "n}' || true
  [ -n "$(ls "$BK"/base-*.archive.gz 2>/dev/null)" ] || echo "  (aucune)"
} > /opt/quai-once/sauvegardes.txt 2>/dev/null && chmod 644 /opt/quai-once/sauvegardes.txt || true
exit 0
}
