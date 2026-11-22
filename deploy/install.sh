#!/usr/bin/env bash
# Installe le serveur Quai d'heure sur un VPS Ubuntu 24.04 tout neuf (à lancer en root, une seule fois).
# Le dépôt est déjà cloné dans /opt/quai (voir deploy/README.md). Rien de secret ici : les clés vont dans deploy/.env.
set -euo pipefail
cd /opt/quai

echo "› Mises à jour du système et pare-feu"
apt-get update -y && apt-get upgrade -y
apt-get install -y ca-certificates curl git ufw unattended-upgrades
ufw allow OpenSSH && ufw allow 80/tcp && ufw allow 443/tcp && ufw --force enable

echo "› Docker"
if ! command -v docker >/dev/null; then curl -fsSL https://get.docker.com | sh; fi

echo "› Fichier des clés (deploy/.env)"
if [ ! -f deploy/.env ]; then
  cp deploy/env.example deploy/.env
  IP=$(curl -fsS -4 https://ifconfig.me || hostname -I | awk '{print $1}')
  sed -i "s/^DOMAIN=.*/DOMAIN=${IP}.sslip.io/" deploy/.env
fi
chmod 600 deploy/.env

echo "› Mise à jour automatique depuis GitHub (toutes les 5 minutes)"
cat > /etc/systemd/system/quai-update.service <<UNIT
[Unit]
Description=Quai d'heure : mise à jour depuis GitHub
[Service]
Type=oneshot
ExecStart=/opt/quai/deploy/update.sh
UNIT
cat > /etc/systemd/system/quai-update.timer <<UNIT
[Unit]
Description=Quai d'heure : regarde GitHub toutes les 5 minutes
[Timer]
OnBootSec=2min
OnUnitActiveSec=5min
[Install]
WantedBy=timers.target
UNIT
chmod +x deploy/update.sh
systemctl daemon-reload && systemctl enable --now quai-update.timer

echo
echo "C'est installé. Il reste à remplir les clés :  nano /opt/quai/deploy/.env"
echo "puis à lancer le serveur :                       cd /opt/quai/deploy && docker compose up -d --build"
