#!/usr/bin/env bash
# V11 suite : lancé par .github/workflows/android-tests.yml une fois l'émulateur démarré. Installe l'appli (APK de test),
# la prépare comme l'appareil de démonstration (sans passer par l'installation), puis essaie les gestes.
#   bash android-run.sh <apk> <dossier des photos> <journal du serveur>
set -u
APK="$1"; OUT="$2"; LOG="$3"
PKG=com.emergent.metroeink.cero7c
mkdir -p "$OUT"

adb wait-for-device
adb install -r -g "$APK" || { echo "::error::l'APK ne s'installe pas"; exit 1; }
# les serveurs de la machine vus depuis le téléphone : Metro (le JavaScript) et notre serveur de démonstration
adb reverse tcp:8081 tcp:8081
# V12 : un journal du téléphone assez grand pour garder, jusqu'à la fin, ce que la carte écrit à l'ouverture (QhMapTune)
adb logcat -G 16M || true
adb reverse tcp:8001 tcp:${RELAI:-8001}  # (le relais vers les vrais horaires pour les photos « À voir »)
for p in ACCESS_FINE_LOCATION ACCESS_COARSE_LOCATION POST_NOTIFICATIONS; do adb shell pm grant $PKG android.permission.$p 2>/dev/null || true; done
adb emu geo fix 2.3470 48.8606 || true
# pas de fenêtre « … ne répond pas » (l'émulateur est lent, ce n'est pas l'appli)
adb shell settings put global hide_error_dialogs 1 || true

# Ce que l'appli garde sur le téléphone (AsyncStorage = la base « RKStorage »), comme les captures web : l'appareil de
# démonstration, le tutoriel vu, le français, les nouveautés vues
python3 - "$RUNNER_TEMP/RKStorage" <<'PY'
import json, os, sqlite3, sys
f = sys.argv[1]
if os.path.exists(f): os.remove(f)
db = sqlite3.connect(f)
db.execute("CREATE TABLE catalystLocalStorage (key TEXT PRIMARY KEY, value TEXT NOT NULL)")
for k, v in {"device_id": "CAPT01", "tutorial_seen": "1", "lang_pref": "fr", "news_seen": "14.0", "map_offline_offer": "1"}.items():
    db.execute("INSERT INTO catalystLocalStorage VALUES (?, ?)", (k, json.dumps(v)))
db.execute("PRAGMA user_version = 1")
db.commit(); db.close()
PY
# et les réglages de développement : le JavaScript comme dans la vraie appli (sans le mode développeur, compacté)
cat > "$RUNNER_TEMP/prefs.xml" <<XML
<?xml version='1.0' encoding='utf-8' standalone='yes' ?>
<map>
    <boolean name="js_dev_mode_debug" value="false" />
    <boolean name="js_minify_debug" value="true" />
</map>
XML
adb push "$RUNNER_TEMP/RKStorage" /data/local/tmp/RKStorage >/dev/null
adb push "$RUNNER_TEMP/prefs.xml" /data/local/tmp/prefs.xml >/dev/null
adb shell chmod 644 /data/local/tmp/RKStorage /data/local/tmp/prefs.xml
adb shell "run-as $PKG sh -c 'mkdir -p databases shared_prefs && cp /data/local/tmp/RKStorage databases/RKStorage && rm -f databases/RKStorage-journal databases/RKStorage-wal && cp /data/local/tmp/prefs.xml shared_prefs/${PKG}_preferences.xml'" \
  || echo "::warning::impossible de préparer l'appli (run-as)"
adb shell "run-as $PKG ls -la databases shared_prefs" || true

adb logcat -c || true
# V14 (23/12) : le journal est gardé au fil de l'eau, pour l'avoir même si le téléphone simulé s'éteint
(timeout 5400 adb logcat -v time ReactNativeJS:V ReactNative:W AndroidRuntime:E DEBUG:V libc:F Mbgl:W MapLibre:W '*:S' > "$OUT/journal-direct.txt" 2>&1 &)
adb shell am start -W -n "$PKG/.MainActivity" || true
if [ "${SKIP_GESTES:-false}" = "true" ]; then
  echo "gestes sautés (seulement les parcours)"; sleep 20; RC=0
else
  python3 "$(dirname "$0")/android_gestures.py" "$OUT" "$LOG"
  RC=$?
fi
timeout 60 adb logcat -d -v brief ReactNativeJS:V ReactNative:W AndroidRuntime:E '*:S' > "$OUT/journal-appli.txt" 2>&1 || true
tail -n 60 "$OUT/journal-appli.txt" || true
exit $RC
