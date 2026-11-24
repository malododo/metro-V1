"""Photos de la carte de la VRAIE appli (version web) branchée sur le VRAI serveur (netcup), pour vérifier la carte avec
les vraies données (le banc des captures n'a pas les tracés du réseau). Lancé par .github/workflows/diag-carte.yml.

    python .github/diag/carte_photos.py <adresse de l'appli web> <dossier de sortie>
"""
import sys
from pathlib import Path

from playwright.sync_api import sync_playwright

APP, OUT = sys.argv[1].rstrip("/"), Path(sys.argv[2])
OUT.mkdir(parents=True, exist_ok=True)
INIT = """
localStorage.setItem("tutorial_seen", JSON.stringify("1"));
localStorage.setItem("lang_pref", JSON.stringify("fr"));
"""
VIEWS = (
    ("carte-paris", 2.35, 48.86, 10.3, "Paris de loin : plus d'étoile de traits gris"),
    ("carte-paris-proche", 2.345, 48.865, 12.4, "Paris un peu plus près : métro, RER, tram"),
    ("carte-trinite", 2.3354, 48.8762, 15.6, "Trinité – Notre-Dame-de-Lorette : la ligne 12 entière"),
    ("carte-tram", 2.2900, 48.8330, 14.2, "porte de Versailles : le tram (T2, T3a) plus fin que le métro (12)"),
)


def map_frame(page):
    for fr in page.frames:
        try:
            if fr.evaluate("() => typeof map !== 'undefined' && !!map"):
                return fr
        except Exception:  # noqa: BLE001
            pass
    return None


with sync_playwright() as p:
    browser = p.chromium.launch(args=["--use-gl=swiftshader", "--enable-webgl", "--ignore-gpu-blocklist"])
    ctx = browser.new_context(viewport={"width": 393, "height": 852}, device_scale_factor=2, is_mobile=True,
                              has_touch=True, locale="fr-FR", timezone_id="Europe/Paris")
    ctx.add_init_script(INIT)
    page = ctx.new_page()
    page.on("console", lambda m: print("console:", m.text[:200]) if m.type in ("error", "warning") and "GPU stall" not in m.text else None)
    page.on("response", lambda r: print("réponse:", r.status, r.url[:140]) if "/api/map" in r.url else None)
    page.on("requestfailed", lambda r: print("échec:", r.url[:140], r.failure) if "/api/" in r.url else None)
    page.goto(f"{APP}/carte", wait_until="networkidle", timeout=120000)
    page.wait_for_timeout(30000)
    fr = map_frame(page)
    print("carte trouvée :", bool(fr))
    if fr:
        print("sources :", fr.evaluate("() => Object.keys(map.getStyle().sources)"))
        print("traits du réseau affichés :", fr.evaluate("() => map.querySourceFeatures('qh-net').length"))
        print("couche qh-line :", fr.evaluate("() => { const l = map.getLayer('qh-line'); return l ? {vis: map.getLayoutProperty('qh-line', 'visibility'), filtre: JSON.stringify(map.getFilter('qh-line')).slice(0, 200), dessinés: map.queryRenderedFeatures({layers: ['qh-line']}).length, zoom: map.getZoom(), source: (map.getSource('qh-net')._data || {}).features ? map.getSource('qh-net')._data.features.length : typeof map.getSource('qh-net')._data} : 'absente' }"))
        print("état :", fr.evaluate("() => ({api: typeof API !== 'undefined' ? API : null, ready: typeof ready !== 'undefined' ? ready : null, "
                                    "whole: typeof whole !== 'undefined' ? Object.keys(whole).map(k => [k, whole[k].data.length]) : null, "
                                    "busy: typeof wholeBusy !== 'undefined' ? wholeBusy : null, url: location.href.slice(0, 80)})"))
    for i, (name, lon, lat, z, note) in enumerate(VIEWS, 1):
        if fr:
            fr.evaluate(f"() => map.jumpTo({{center: [{lon}, {lat}], zoom: {z}}})")
        page.wait_for_timeout(12000)
        page.screenshot(path=str(OUT / f"{i:02d}-{name}.png"))
        print("photo", name, ":", note, flush=True)
    browser.close()
