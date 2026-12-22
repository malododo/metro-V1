#!/usr/bin/env bash
# V12 (1/12) : la veille du serveur, lancée par update.sh (toutes les 5 minutes), qui mesure une fois sur deux (10 min).
# Elle tourne HORS du programme qui répond aux téléphones : s'il se bloque, elle prévient quand même.
#  - mesure : la mémoire du conteneur « api », et le temps de 4 réponses (état, Autour de moi, carte de Paris, recherche),
#    demandées de l'intérieur du conteneur (sans passer par Internet)
#  - écrit /opt/quai-veille/etat.json (lu par la page Réglages › Labo › État du serveur)
#  - alerte : mémoire ≥ VEILLE_MEM % (80) ou une réponse ≥ VEILLE_SLOW s (3), deux mesures de suite → un e-mail à VEILLE_TO
#    (OptiGoassist@gmail.com) ; un seul par incident, puis un second quand tout va bien deux mesures de suite.
# L'e-mail part par le même chemin que ceux de l'appli (server.send_mail), dans un processus à part du conteneur.
# Aucun secret ici : les réglages d'envoi restent dans deploy/.env, lus par le conteneur.
set -uo pipefail
V=/opt/quai-veille; mkdir -p "$V"
NOW=$(date +%s); LAST=$(cat "$V/last" 2>/dev/null || echo 0)
[ $((NOW - LAST)) -lt 570 ] && exit 0
echo "$NOW" > "$V/last"
cd /opt/quai/deploy || exit 0
ENVF=/opt/quai/deploy/.env
get() { grep -E "^$1=" "$ENVF" 2>/dev/null | tail -1 | cut -d= -f2- | tr -d '"' ; }
TO=$(get VEILLE_TO); TO=${TO:-OptiGoassist@gmail.com}
MEMMAX=$(get VEILLE_MEM); MEMMAX=${MEMMAX:-80}
SLOW=$(get VEILLE_SLOW); SLOW=${SLOW:-3}
C=$(docker compose ps -q api 2>/dev/null | head -1)
MEM="null"; USAGE=""; TIMES="{}"; UP=0
# juste après un redémarrage (une mise à jour), le serveur se lance : on mesure au passage suivant (pas de fausse alerte)
if [ -n "$C" ]; then
  ST=$(docker inspect -f '{{.State.StartedAt}}' "$C" 2>/dev/null | cut -d. -f1)
  if [ -n "$ST" ] && [ $((NOW - $(date -d "${ST}Z" +%s 2>/dev/null || echo 0))) -lt 240 ]; then echo "$LAST" > "$V/last"; exit 0; fi
fi
if [ -n "$C" ]; then
  read -r MEM USAGE < <(docker stats --no-stream --format '{{.MemPerc}} {{.MemUsage}}' "$C" 2>/dev/null | sed 's/%//') || true
  TIMES=$(timeout 60 docker exec -i "$C" python - <<'PY' 2>/dev/null || echo '{}'
import json, time, urllib.request
out = {}
# V14 (22/12) : les réponses gardées en mémoire disparaissent à chaque mise à jour ; un premier appel pour rien les remet,
# puis on mesure (avant : une fausse alerte « le serveur peine » après deux envois de suite). Un serveur bloqué reste vu : les
# mesures d'après dépassent alors 3 s aussi.
try:
    urllib.request.urlopen("http://127.0.0.1:8000/api/around?lat=48.8566&lon=2.3522", timeout=12).read()
except Exception:
    pass
for name, path in [("etat", "/api/status"), ("autour", "/api/around?lat=48.8566&lon=2.3522"),
                   ("carte", "/api/map/network?lat=48.86&lon=2.35"), ("recherche", "/api/stations/search?q=chatelet&lat=48.86&lon=2.35")]:
    t0 = time.time()
    try:
        urllib.request.urlopen("http://127.0.0.1:8000" + path, timeout=12).read()
        out[name] = round(time.time() - t0, 2)
    except Exception:
        out[name] = None
print(json.dumps(out))
PY
)
  UP=1
fi
[ -z "$MEM" ] && MEM="null"
# bon ou mauvais ?
BAD=$(python3 - "$MEM" "$MEMMAX" "$SLOW" "$TIMES" "$UP" <<'PY'
import json, sys
mem, memmax, slow, times, up = sys.argv[1], float(sys.argv[2]), float(sys.argv[3]), json.loads(sys.argv[4] or "{}"), sys.argv[5] == "1"
why = []
if not up:
    why.append("le serveur ne tourne pas")
try:
    if mem != "null" and float(mem) >= memmax:
        why.append(f"mémoire à {float(mem):.0f} %")
except ValueError:
    pass
noms = {"etat": "l'état du serveur", "autour": "« Autour de moi »", "carte": "la carte", "recherche": "la recherche"}
for k, v in times.items():
    if v is None:
        why.append(f"{noms.get(k, k)} ne répond pas")
    elif v >= slow:
        why.append(f"{noms.get(k, k)} en {v:.1f} s".replace(".", ","))
print(" · ".join(why))
PY
)
PREV=$(cat "$V/state" 2>/dev/null || echo ok)
NBAD=$(cat "$V/nbad" 2>/dev/null || echo 0); NGOOD=$(cat "$V/ngood" 2>/dev/null || echo 0)
if [ -n "$BAD" ]; then NBAD=$((NBAD + 1)); NGOOD=0; else NGOOD=$((NGOOD + 1)); NBAD=0; fi
echo "$NBAD" > "$V/nbad"; echo "$NGOOD" > "$V/ngood"
mail() {  # $1 sujet, $2 texte
  [ -n "$C" ] || return 1
  timeout 90 docker exec -i -e VSUBJ="$1" -e VTEXT="$2" -e VTO="$TO" "$C" python - <<'PY' >/dev/null 2>&1
import asyncio, os, sys
sys.path.insert(0, "/app/backend")
import server
print(asyncio.run(server.send_mail(os.environ["VTO"], os.environ["VSUBJ"], os.environ["VTEXT"])))
PY
}
STATE=$PREV; SINCE=$(cat "$V/since" 2>/dev/null || echo "$NOW")
HUMAN=$(TZ=Europe/Paris date +%H:%M)
if [ "$PREV" = ok ] && [ "$NBAD" -ge 2 ]; then
  STATE=alerte; SINCE=$NOW; echo "$NOW" > "$V/since"
  mail "OptiGo · le serveur peine : $BAD" "Mémoire : ${USAGE:-?} (${MEM} %)
Temps de réponse (s) : $TIMES
Depuis : $HUMAN (deux mesures de suite, à 10 minutes d'écart)

L'appli marche peut-être encore, mais plus lentement.
Le détail : GitHub › Actions › Diagnostic serveur (partie « enquete »).
Un second message arrivera quand tout sera revenu." && echo "Veille : alerte envoyée ($BAD)" || echo "Veille : alerte, mais l'e-mail n'est pas parti"
elif [ "$PREV" = alerte ] && [ "$NGOOD" -ge 2 ]; then
  STATE=ok
  mail "OptiGo · tout est revenu à la normale" "Mémoire : ${USAGE:-?} (${MEM} %)
Temps de réponse (s) : $TIMES
Revenu à : $HUMAN" && echo "Veille : retour à la normale envoyé"
fi
echo "$STATE" > "$V/state"
python3 - "$MEM" "$USAGE" "$TIMES" "$STATE" "$NOW" "$TO" "$MEMMAX" "$SLOW" "$SINCE" > "$V/etat.json.new" <<'PY'
import json, sys
mem, usage, times, state, now, to, memmax, slow, since = sys.argv[1:10]
print(json.dumps({"mem_pct": None if mem == "null" else float(mem), "usage": usage, "times": json.loads(times or "{}"), "state": state,
                  "checked_at": int(now), "to": to, "mem_max": float(memmax), "slow": float(slow), "since": int(since)}))
PY
mv "$V/etat.json.new" "$V/etat.json"
