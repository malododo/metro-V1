#!/usr/bin/env bash
# Appelé toutes les 5 minutes : si la branche main a changé sur GitHub, on récupère et on reconstruit le serveur.
set -euo pipefail
cd /opt/quai
export GIT_SSH_COMMAND="ssh -i /root/.ssh/quai -o StrictHostKeyChecking=accept-new"
git fetch -q origin main
if [ "$(git rev-parse HEAD)" != "$(git rev-parse origin/main)" ]; then
  git reset -q --hard origin/main
  cd deploy && docker compose up -d --build && docker image prune -f >/dev/null
  echo "Serveur mis à jour : $(git rev-parse --short HEAD)"
fi

# V10, point 8 bis : les mises à jour de l'appli (branche « ota », publiée par GitHub › Actions › « Publier la mise à
# jour de l'appli »), recopiées dans /opt/quai-ota/current. Le dossier /opt/quai-ota ne bouge jamais (le serveur le voit
# en /ota) : on remplace seulement current, d'un coup.
if git fetch -q origin ota 2>/dev/null; then
  NEW=$(git rev-parse FETCH_HEAD)
  if [ "$NEW" != "$(cat /opt/quai-ota/current/.rev 2>/dev/null || true)" ]; then
    mkdir -p /opt/quai-ota
    rm -rf /opt/quai-ota/next /opt/quai-ota/old
    mkdir /opt/quai-ota/next
    git archive "$NEW" | tar -x -C /opt/quai-ota/next
    echo "$NEW" > /opt/quai-ota/next/.rev
    [ -d /opt/quai-ota/current ] && mv /opt/quai-ota/current /opt/quai-ota/old
    mv /opt/quai-ota/next /opt/quai-ota/current
    rm -rf /opt/quai-ota/old
    echo "Mises à jour de l'appli : $(git rev-parse --short "$NEW")"
  fi
fi
