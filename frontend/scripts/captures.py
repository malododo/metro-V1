"""Captures de la VRAIE appli, pour montrer l'avancement (lancé par .github/workflows/captures.yml).

La version web de l'appli (mêmes composants, mêmes polices que sur le téléphone, exportée par Expo) est ouverte dans
Chromium à la taille d'un téléphone (393 × 852 points), branchée sur le vrai serveur lancé à côté avec des données de
démonstration (pas de clé PRIM sur GitHub). Rien n'est dessiné à la main : ce sont des captures de l'appli qui tourne.
Limites : c'est le rendu web, pas l'APK sur Android (les bulles natives, la barre d'état et les notifications n'y sont pas).

    python scripts/captures.py <adresse de l'appli web> <code de l'écran> <dossier de sortie>
"""
import json
import sys
import time
from pathlib import Path

from playwright.sync_api import sync_playwright

APP, CODE, OUT = sys.argv[1].rstrip("/"), sys.argv[2], Path(sys.argv[3])
OUT.mkdir(parents=True, exist_ok=True)
# ce que l'appli garde sur le téléphone (AsyncStorage → localStorage sur le web, valeurs en JSON)
INIT = f"""
localStorage.setItem("device_id", {json.dumps(json.dumps(CODE))});
localStorage.setItem("tutorial_seen", {json.dumps(json.dumps("1"))});
localStorage.setItem("lang_pref", {json.dumps(json.dumps("fr"))});
"""
done: list[str] = []


def shot(page, name: str, note: str):
    path = OUT / f"{len(done) + 1:02d}-{name}.png"
    page.screenshot(path=str(path))
    done.append(f"{path.name} : {note}")
    print("capture", path.name, flush=True)


def open_page(ctx, route: str, wait_ms: int = 4000):
    page = ctx.new_page()
    page.goto(f"{APP}{route}", wait_until="networkidle", timeout=90000)
    page.wait_for_timeout(wait_ms)
    return page


with sync_playwright() as p:
    browser = p.chromium.launch()
    ctx = browser.new_context(viewport={"width": 393, "height": 852}, device_scale_factor=2, is_mobile=True, has_touch=True,
                              locale="fr-FR", timezone_id="Europe/Paris")
    ctx.add_init_script(INIT)

    # 1. L'accueil, en ligne
    page = open_page(ctx, "/dashboard", 6000)
    shot(page, "accueil", "l'accueil, serveur joignable (données de démonstration)")
    # 1 bis. Les aperçus Horloge et Maison (pour les maquettes du point 9), puis retour à Transport
    for mode, note in (("clock", "l'accueil, écran Horloge choisi"), ("home", "l'accueil, écran Maison choisi")):
        try:
            page.get_by_test_id(f"mode-{mode}").click()
            page.wait_for_timeout(4000)
            shot(page, f"accueil-{mode}", note)
        except Exception as e:  # noqa: BLE001
            done.append(f"appui sur {mode} impossible : {e}"[:200])
    try:
        page.get_by_test_id("mode-transport").click()
        page.wait_for_timeout(3000)
    except Exception:  # noqa: BLE001
        pass

    # 2. Le même accueil sans réseau, 7 minutes plus tard : minutes recomptées, ligne « Hors ligne »
    page.clock.install()
    page.reload(wait_until="networkidle")
    page.wait_for_timeout(6000)
    ctx.set_offline(True)
    page.clock.run_for("07:00")
    page.wait_for_timeout(3000)
    shot(page, "accueil-hors-ligne", "le même accueil sans réseau, 7 min plus tard (heure du navigateur avancée)")
    ctx.set_offline(False)
    page.close()

    # 3. La carte (arrêts et lignes) autour du domicile de démonstration, et ce que la page de la carte a en mémoire
    logs: list[str] = []
    page = ctx.new_page()
    page.on("console", lambda m: logs.append(f"[{m.type}] {m.text}"[:300]))
    page.goto(f"{APP}/carte", wait_until="networkidle", timeout=90000)
    page.wait_for_timeout(15000)
    shot(page, "carte", "la carte, 15 s après l'ouverture")
    state = []
    for fr in page.frames:
        try:
            state.append(fr.evaluate("""() => typeof map === 'undefined' ? null : ({ zoom: map && map.getZoom(), ready, raster,
                appStops: appStops.length, whole: Object.keys(whole).map(k => k + ':' + whole[k].data.length),
                dump: stopsDump ? stopsDump.d.st.length : null, cover: stopsDump ? stopsDump.e.b : null,
                net: map && map.getSource('qh-net') ? 'ok' : 'absente', bus: map && map.getSource('qh-bus') ? 'ok' : 'absente',
                styleLoaded: map && map.isStyleLoaded(), loaded: map && map.loaded(),
                qhLayers: map ? map.getStyle().layers.filter(l => /^qh-(st|hub|bus|line|net)/.test(l.id)).map(l => l.id + ':' + (map.getLayoutProperty(l.id, 'visibility') || 'visible') + ':' + (l.minzoom || 0)) : null,
                drawn: map ? map.queryRenderedFeatures().filter(f => /^qh-/.test(f.layer.id)).length : null,
                drawnAll: map ? map.queryRenderedFeatures().length : null,
                netSource: map ? map.querySourceFeatures('qh-net').length : null,
                busSource: map ? map.querySourceFeatures('qh-bus').length : null,
                sampleWhole: Object.keys(whole).length ? JSON.stringify(whole[Object.keys(whole)[0]].data.slice(0, 2).map(f => f.properties)).slice(0, 400) : null,
                sampleApp: appStops.length ? JSON.stringify(appStops.slice(0, 2)).slice(0, 300) : null })"""))
        except Exception as e:  # noqa: BLE001
            state.append(f"cadre illisible : {e}"[:200])
    (OUT / "carte-diagnostic.txt").write_text(json.dumps(state, ensure_ascii=False, indent=1) + "\n\n" + "\n".join(logs[-80:]), encoding="utf-8")
    page.close()

    # 4. Réglages, et la page Confidentialité (ligne « Rapports de plantage »)
    page = open_page(ctx, "/settings", 3000)
    shot(page, "reglages", "Réglages")
    page.close()
    page = open_page(ctx, "/reglages/confidentialite", 3000)
    shot(page, "confidentialite", "Réglages › Confidentialité")
    page.close()
    browser.close()

(OUT / "LISEZ-MOI.txt").write_text("Captures de la vraie appli (version web, taille téléphone), " + time.strftime("%Y-%m-%d %H:%M UTC", time.gmtime()) + "\n" + "\n".join(done) + "\n", encoding="utf-8")
print("\n".join(done))
