#!/usr/bin/env bash
# V14 (QA-01) : les 5 parcours importants (frontend/maestro), joués par Maestro sur l'émulateur, après les gestes.
# Lancé par .github/workflows/android-tests.yml seulement si on le demande (entrée « parcours » : un numéro, ou « tous »).
# Une capture à la fin de chaque parcours ; le résultat de chacun dans parcours.txt.
#   bash parcours.sh <tous|1|2|3|4|5> <dossier des photos>
set -u
WHICH="$1"; OUT="$2"
DIR="$(cd "$(dirname "$0")/../maestro" && pwd)"
mkdir -p "$OUT"
# Maestro installé au besoin (machine GitHub : Java est déjà là)
if ! command -v maestro >/dev/null 2>&1; then
  curl -Ls "https://get.maestro.mobile.dev" | bash >/dev/null 2>&1
  export PATH="$PATH:$HOME/.maestro/bin"
fi
maestro --version || { echo "Maestro introuvable"; exit 1; }
# le compte d'essai, sur le serveur de test seulement (valeurs d'essai, rien de réel)
export PARCOURS_EMAIL="parcours@optigo.test" PARCOURS_PW="Parcours-essai-2026"
curl -s -X POST http://localhost:8001/api/account/signup -H "Content-Type: application/json" \
  -d "{\"email\":\"$PARCOURS_EMAIL\",\"password\":\"$PARCOURS_PW\",\"name\":\"Parcours\"}" -o /dev/null -w "compte d'essai : HTTP %{http_code}\n" || true
# un compte qui a déjà un écran réglé (celui des photos) : la connexion doit le rouvrir, sans repasser par le réglage
TOKEN=$(curl -s -X POST http://localhost:8001/api/account/login -H "Content-Type: application/json" \
  -d "{\"email\":\"$PARCOURS_EMAIL\",\"password\":\"$PARCOURS_PW\"}" | python3 -c "import json,sys; print(json.load(sys.stdin).get('token',''))")
curl -s -X POST http://localhost:8001/api/account/devices -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"device_id":"CAPT01","name":"Essai"}' -o /dev/null -w "écran relié au compte : HTTP %{http_code}\n" || true
# l'ordre de « tous » : le compte (qui repart de zéro) d'abord, puis le premier réglage (qui laisse un écran réglé),
# puis les parcours qui partent de cet écran
if [ "$WHICH" = "tous" ]; then FLOWS="$DIR/2-compte.yaml $DIR/1-premier-reglage.yaml $(ls "$DIR"/[3-5]-*.yaml)"; else FLOWS=$(ls "$DIR"/"$WHICH"-*.yaml); fi
# 22/12 : « Pixel Launcher ne répond pas », une fenêtre d'Android par-dessus l'appli, faisait rater les cinq parcours
adb shell settings put global hide_error_dialogs 1 || true
adb shell am broadcast -a android.intent.action.CLOSE_SYSTEM_DIALOGS >/dev/null 2>&1 || true
W=$(adb exec-out uiautomator dump /dev/tty 2>/dev/null | grep -o 'aerr_wait[^>]*bounds="\[[0-9]*,[0-9]*\]\[[0-9]*,[0-9]*\]' | grep -o '[0-9]\+' | tail -4 | tr '\n' ' ')
[ -n "$W" ] && { set -- $W; adb shell input tap $(( ($1 + $3) / 2 )) $(( ($2 + $4) / 2 )); sleep 2; }
RC=0
: > "$OUT/parcours.txt"
for f in $FLOWS; do
  name=$(basename "$f" .yaml)
  t0=$(date +%s)
  # une 2e chance pour un parcours raté (un émulateur lent qui n'a pas fini de dessiner) : 2 essais au plus
  if (cd "$OUT" && maestro test -e PARCOURS_EMAIL="$PARCOURS_EMAIL" -e PARCOURS_PW="$PARCOURS_PW" "$f") > "$OUT/$name.log" 2>&1 \
     || { echo "$name : 2e essai"; sleep 5; false; } \
     || (cd "$OUT" && maestro test -e PARCOURS_EMAIL="$PARCOURS_EMAIL" -e PARCOURS_PW="$PARCOURS_PW" "$f") > "$OUT/$name.log" 2>&1; then
    echo "$name : réussi en $(( $(date +%s) - t0 )) s" | tee -a "$OUT/parcours.txt"
  else
    echo "$name : ÉCHEC après $(( $(date +%s) - t0 )) s (voir $name.log)" | tee -a "$OUT/parcours.txt"
    tail -n 25 "$OUT/$name.log"
    adb exec-out screencap -p > "$OUT/$name-echec.png" 2>/dev/null || true
    # V14 : l'arbre de l'écran au moment de l'échec (les repères vraiment visibles), pour corriger le parcours sans deviner
    adb exec-out uiautomator dump /dev/tty 2>/dev/null | grep -o 'resource-id="[^"]*"\|text="[^"]\+"' | sort -u > "$OUT/$name-ecran.txt" || true
    RC=1
  fi
done
exit $RC
