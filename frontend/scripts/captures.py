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

    # 3. La carte (arrêts et lignes) autour du domicile de démonstration
    page = open_page(ctx, "/carte", 12000)
    shot(page, "carte", "la carte, 12 s après l'ouverture")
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
