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

{
git fetch -q origin main
if [ "$(git rev-parse HEAD)" != "$(git rev-parse origin/main)" ]; then
  git reset -q --hard origin/main
  cd deploy && docker compose up -d --build && docker image prune -f >/dev/null
  echo "Serveur mis à jour : $(git rev-parse --short HEAD)"
fi
cd /opt/quai
bash deploy/web-copy.sh
exit 0
}
