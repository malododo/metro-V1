#!/usr/bin/env bash
# Le serveur netcup fait aussi les tâches GitHub (tests, mise à jour de l'appli…) : elles ne comptent plus dans les
# 2 000 minutes gratuites du mois. Une seule tâche à la fois, en basse priorité, avec 1,5 Go de mémoire au plus :
# l'appli, l'écran et le site passent toujours avant.
#   Usage (en root) :  bash /opt/quai/deploy/runner.sh <JETON>
#   Le jeton : GitHub › metro-V1 › Settings › Actions › Runners › New self-hosted runner › Linux (ligne « --token … »).
set -euo pipefail
TOKEN="${1:-}"
[ -n "$TOKEN" ] || { echo "Il manque le jeton : bash runner.sh <JETON>"; exit 1; }
REPO="https://github.com/malododo/metro-V1"
DIR=/opt/runner

echo "== Système : $(. /etc/os-release; echo "$PRETTY_NAME")"

# 1) 4 Go de mémoire de secours sur le disque (le serveur n'en a pas) : une tâche ne peut pas faire tomber l'appli
if ! swapon --show | grep -q /swapfile; then
  fallocate -l 4G /swapfile && chmod 600 /swapfile && mkswap /swapfile >/dev/null && swapon /swapfile
  grep -q '^/swapfile' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
  sysctl -q vm.swappiness=10 && echo 'vm.swappiness=10' > /etc/sysctl.d/99-swap.conf
  echo "== Mémoire de secours : 4 Go"
fi

# 2) Les outils dont les tâches ont besoin
export DEBIAN_FRONTEND=noninteractive
apt-get update -qq
apt-get install -y -qq git curl jq unzip zip tar build-essential python3 python3-venv python3-pip libicu-dev >/dev/null

# 3) Un utilisateur à part, qui a le droit d'utiliser Docker (la base de test des tâches tourne dans Docker)
id runner >/dev/null 2>&1 || useradd -m -s /bin/bash runner
usermod -aG docker runner
mkdir -p "$DIR" /opt/hostedtoolcache && chown -R runner:runner "$DIR" /opt/hostedtoolcache

# 4) Le programme officiel de GitHub, dernière version
VER=$(curl -fsSL https://api.github.com/repos/actions/runner/releases/latest | jq -r .tag_name | sed 's/^v//')
cd "$DIR"
if [ ! -f ./config.sh ]; then
  curl -fsSL -o runner.tgz "https://github.com/actions/runner/releases/download/v${VER}/actions-runner-linux-x64-${VER}.tar.gz"
  tar xzf runner.tgz && rm runner.tgz && chown -R runner:runner "$DIR"
  ./bin/installdependencies.sh >/dev/null
fi
sudo -u runner ./config.sh --unattended --replace --url "$REPO" --token "$TOKEN" --name netcup --labels netcup --work _work

# 5) Le service, avec ses limites : 1,5 Go, priorité basse pour le processeur et le disque
./svc.sh install runner >/dev/null
SVC=$(systemctl list-units --type=service --all --no-legend | awk '/actions.runner/{print $1; exit}')
mkdir -p "/etc/systemd/system/${SVC}.d"
cat > "/etc/systemd/system/${SVC}.d/limites.conf" <<EOF
[Service]
MemoryMax=1500M
MemorySwapMax=3G
CPUWeight=20
IOWeight=20
Nice=10
Environment=RUNNER_TOOL_CACHE=/opt/hostedtoolcache
EOF
systemctl daemon-reload
systemctl restart "$SVC"
sleep 3
systemctl is-active --quiet "$SVC" && echo "== C'est prêt : le runner « netcup » est en ligne." || { echo "== Le service ne démarre pas :"; systemctl status "$SVC" --no-pager | tail -15; }
