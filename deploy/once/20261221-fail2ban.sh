#!/usr/bin/env bash
# V14 (lot 6, « Ouvert », accord de Malo le 21/12 : « 2 oui ») — fait UNE seule fois, en root, par deploy/update.sh
# (journal : /opt/quai-once/20261221-fail2ban.log).
# fail2ban : une adresse qui rate 6 connexions SSH en 10 minutes est bloquée 1 heure (de plus en plus longtemps si elle
# recommence, 1 semaine au plus). La façon de se connecter ne change pas (mot de passe ou clé). Se débloquer soi-même :
# attendre, ou depuis la console du site de netcup : fail2ban-client unban --all
set -uo pipefail
export DEBIAN_FRONTEND=noninteractive
apt-get -qq update && apt-get -qq install -y fail2ban python3-systemd >/dev/null || { echo "installation impossible"; exit 1; }
cat > /etc/fail2ban/jail.d/quai.local <<'CONF'
[DEFAULT]
backend = systemd
ignoreip = 127.0.0.1/8 ::1 172.16.0.0/12
banaction = ufw
findtime = 10m
maxretry = 6
bantime = 1h
bantime.increment = true
bantime.maxtime = 1w

[sshd]
enabled = true
CONF
if ! fail2ban-client -t >/tmp/f2b.txt 2>&1; then
  echo "réglage refusé, retiré :"; tail -3 /tmp/f2b.txt; rm -f /etc/fail2ban/jail.d/quai.local; systemctl disable --now fail2ban >/dev/null 2>&1; exit 1
fi
systemctl enable fail2ban >/dev/null 2>&1; systemctl restart fail2ban; sleep 4
echo "fail2ban : $(systemctl is-active fail2ban)"
fail2ban-client status sshd | sed -E 's/([0-9]{1,3}\.){3}[0-9]{1,3}/•/g' | head -12
