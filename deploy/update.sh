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
