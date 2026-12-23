"""Captures de la VRAIE appli, pour montrer l'avancement (lancé par .github/workflows/captures.yml).

La version web de l'appli (mêmes composants, mêmes polices que sur le téléphone, exportée par Expo) est ouverte dans
Chromium à la taille d'un téléphone (393 × 852 points), branchée sur le vrai serveur lancé à côté avec des données de
démonstration (pas de clé PRIM sur GitHub). Rien n'est dessiné à la main : ce sont des captures de l'appli qui tourne.
Limites : c'est le rendu web, pas l'APK sur Android (les bulles natives, la barre d'état et les notifications n'y sont pas).

    python scripts/captures.py <adresse de l'appli web> <code de l'écran> <dossier de sortie>
"""
import json
import re
from datetime import datetime, timedelta
import os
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
localStorage.setItem("news_seen", {json.dumps(json.dumps("12.2"))});
"""
done: list[str] = []
# V10 (minutes GitHub) : « [captures:horaires,carte] » dans le message du commit ne refait que ces parties-là ;
# « [captures] » seul refait tout. Parties : accueil lieux tuto telephone lieu programme transport horaires carte maj sombre
# V11 : reveils11 style11 gare11 ; V11 suite : v11s v11t v11u v11v v11s4 v11s6 v11s8 ; V11 suite n°2 : v11n2
ONLY = {x.strip() for x in os.environ.get("ONLY", "").split(",") if x.strip()}


# V14 (QA-04) : les parties longues ne tournent que si on les demande
ON_DEMAND = {"v14lot7", "v14lot9", "carte", "v14tailles", "v14voir", "v14memoire"}


def want(tag: str) -> bool:
    # la carte web du banc ne dessine pas les lignes : seulement si on la demande
    return tag in ONLY if (tag in ON_DEMAND or ONLY) else True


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
    # V11 : sur le serveur netcup, le navigateur tourne dans le conteneur de Playwright (PW_WS) ; ailleurs, lancé ici
    # La carte a besoin de WebGL : dans le conteneur, sans carte graphique, Chromium le fait au processeur (SwiftShader),
    # à demander explicitement ; sinon l'appli montre l'ancienne carte en images (fond gris, sans lignes)
    GL = ["--enable-unsafe-swiftshader", "--use-angle=swiftshader", "--ignore-gpu-blocklist", "--enable-webgl"]
    browser = (p.chromium.connect(os.environ["PW_WS"], headers={"x-playwright-launch-options": json.dumps({"args": GL})})
               if os.environ.get("PW_WS") else p.chromium.launch(args=GL))
    ctx = browser.new_context(viewport={"width": 393, "height": 852}, device_scale_factor=2, is_mobile=True, has_touch=True,
                              locale="fr-FR", timezone_id="Europe/Paris")
    ctx.add_init_script(INIT)

    def tap(page, test_id: str, wait_ms: int = 1200) -> bool:
        try:
            page.get_by_test_id(test_id).first.click(timeout=8000)
            page.wait_for_timeout(wait_ms)
            return True
        except Exception as e:  # noqa: BLE001
            why = " ".join(str(e).split())
            # V11 : la raison complète (une seule fois par bouton), puis un appui forcé
            if not any(d.startswith(f"appui sur {test_id}") for d in done):
                try:
                    rects = page.evaluate("(id) => [...document.querySelectorAll(`[data-testid='${id}']`)].map(e => { const r = e.getBoundingClientRect(); return [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height), getComputedStyle(e).visibility]; })", test_id)
                except Exception as e3:  # noqa: BLE001
                    rects = str(e3)[:100]
                done.append(f"appui sur {test_id} difficile : {len(rects) if isinstance(rects, list) else '?'} élément(s) {rects} — {why[-300:]}")
            try:
                page.get_by_test_id(test_id).first.click(timeout=4000, force=True)
                page.wait_for_timeout(wait_ms)
                return True
            except Exception as e2:  # noqa: BLE001
                done.append(f"appui sur {test_id} impossible : {str(e2)[:200]}")
                return False

    def scroll_end(page, test_id: str = "dashboard-scroll"):
        try:
            page.get_by_test_id(test_id).first.evaluate("el => el.scrollTo(0, el.scrollHeight)")
            page.wait_for_timeout(500)
            page.mouse.move(196, 500)  # V11 : et à la molette, si la page défile dans une boîte intérieure
            for _ in range(8):
                page.mouse.wheel(0, 900)
                page.wait_for_timeout(120)
            page.wait_for_timeout(900)
        except Exception as e:  # noqa: BLE001
            done.append(f"défilement de {test_id} impossible : {e}"[:200])

    def scroll_all(page):
        page.evaluate("() => document.querySelectorAll('div').forEach(d => { if (d.scrollHeight > d.clientHeight + 40) d.scrollTop = d.scrollHeight; })")
        page.wait_for_timeout(1200)

    if want("accueil"):
        # V10, point 9 : le nouvel accueil (cadre en noyer, « Au mur », liste, 4 bulles, annulation)
        page = open_page(ctx, "/dashboard", 6000)
        shot(page, "accueil", "point 9 : l'accueil, clair (cadre, « Au mur · vu il y a … », choix de l'écran, liste, bulles)")
        scroll_end(page)
        shot(page, "accueil-bas", "point 9 : le bas de l'accueil (Affichage, Mes lieux, Programme, Écran ; Message, Dessin, Réveil, Fond noir)")
        page.get_by_test_id("dashboard-scroll").first.evaluate("el => el.scrollTo(0, 0)")
        if tap(page, "mode-clock", 1300):
            shot(page, "accueil-horloge-annuler", "point 9 : Horloge choisie ; la bulle « Annuler » pendant 5 s")
            if tap(page, "home-toast-undo", 3500):
                shot(page, "accueil-annule", "point 9 : après « Annuler », retour à Transport")
        if tap(page, "mode-home", 3500):
            shot(page, "accueil-maison", "point 9 : l'écran Maison dans son cadre")
        tap(page, "mode-transport", 3000)
        scroll_end(page)
        if tap(page, "quick-dark", 1300):
            shot(page, "accueil-fond-noir", "point 9 : la bulle Fond noir allumée (« Activé ») et « Fond noir activé · Annuler »")
            tap(page, "home-toast-undo", 2500)
        page.close()

    if want("accueil"):
        # V10, point 9 : la bannière d'une perturbation. Le serveur de démonstration n'en a pas : la réponse du serveur est
        # complétée dans le navigateur avec une perturbation sur le RER A (c'est l'appli qui la dessine, rien n'est collé).
        ALERT = {"id": "capt-rer-a", "kind": "perturbation", "title": "RER A", "text": "Trafic ralenti entre Nation et La Défense",
                 "short": "Trafic ralenti entre Nation et La Défense", "tiny": "Ralenti entre Nation et La Défense",
                 "line_codes": ["A"], "line_labels": ["RER A"], "level": 2, "upcoming": False}

        def with_alert(route):
            try:
                resp = route.fetch()
                data = resp.json()
                if isinstance(data, dict) and "device" in data:
                    data["alert_banner"] = ALERT
                    data["alerts"] = [ALERT] + list(data.get("alerts") or [])
                route.fulfill(response=resp, json=data)
            except Exception:  # noqa: BLE001
                route.continue_()

        page = ctx.new_page()
        page.route("**/dashboard/**", with_alert)
        page.goto(f"{APP}/dashboard", wait_until="networkidle", timeout=90000)
        page.wait_for_timeout(6000)
        shot(page, "accueil-perturbation", "point 9 : une perturbation — petite bannière sous le titre (× la cache 8 h, un toucher ouvre Info trafic)")
        if tap(page, "screen-alert", 2500):
            shot(page, "accueil-perturbation-info", "point 9 : un toucher sur la bannière ouvre Info trafic")
        page.close()

    if want("accueil"):
        # Le même accueil sans réseau, 7 minutes plus tard : minutes recomptées, ligne « Hors ligne »
        page = open_page(ctx, "/dashboard", 1000)
        page.clock.install()
        page.reload(wait_until="networkidle")
        page.wait_for_timeout(6000)
        ctx.set_offline(True)
        page.clock.run_for("07:00")
        page.wait_for_timeout(3000)
        shot(page, "accueil-hors-ligne", "le même accueil sans réseau, 7 min plus tard (heure du navigateur avancée)")
        ctx.set_offline(False)
        page.close()

    if want("lieux"):
        # V10, point 10 : « Mes lieux » (ex-Mes départs) : les lieux, les lignes suivies dans l'ordre, le temps de marche
        page = open_page(ctx, "/departs", 5000)
        shot(page, "mes-lieux", "point 10 : Mes lieux, le haut (les lieux)")
        try:
            page.mouse.wheel(0, 1400)
            page.wait_for_timeout(1200)
            page.evaluate("() => document.querySelectorAll('div').forEach(d => { if (d.scrollHeight > d.clientHeight + 40) d.scrollTop = d.scrollHeight; })")
            page.wait_for_timeout(1200)
        except Exception:  # noqa: BLE001
            pass
        shot(page, "mes-lieux-bas", "point 10 : Mes lieux, le bas (lignes suivies dans l'ordre de l'écran, temps de marche)")
        page.close()
        page = open_page(ctx, "/reglages/transport", 3500)
        shot(page, "reglages-transport", "Réglages › Transport : le groupe s'appelle maintenant « Mes lieux »")
        page.close()

    if want("tuto"):
        # V10, point 16 : la présentation, trois bulles sur le vrai accueil (un téléphone qui ne l'a pas encore vue)
        fresh = browser.new_context(viewport={"width": 393, "height": 852}, device_scale_factor=2, is_mobile=True, has_touch=True,
                                    locale="fr-FR", timezone_id="Europe/Paris")
        fresh.add_init_script(INIT.replace('localStorage.setItem("tutorial_seen"', '// localStorage.setItem("tutorial_seen"'))
        page = open_page(fresh, "/dashboard", 7000)
        for n in (1, 2, 3):
            try:
                page.get_by_test_id(f"home-tour-{n}").first.wait_for(timeout=8000)
                page.wait_for_timeout(700)
                shot(page, f"tuto-{n}", f"point 16 : bulle {n} sur 3 (le reste assombri, « Passer » toujours là)")
                tap(page, "home-tour-next", 600)
            except Exception as e:  # noqa: BLE001
                done.append(f"bulle {n} absente : {e}"[:200])
                break
        page.close()
        fresh.close()

    if want("telephone"):
        # V10, point 14 : la page Téléphone allégée
        page = open_page(ctx, "/dashboard", 5000)
        if tap(page, "home-tab-telephone", 2500):
            shot(page, "telephone", "point 14 : la page Téléphone allégée (Où allez-vous ?, Autour de moi, Vos lignes, Raccourcis)")
            scroll_end(page, "phone-scroll")
            shot(page, "telephone-bas", "point 14 : le bas de la page Téléphone (plus d'« Aujourd'hui » ni de « Personnaliser cette page »)")
            # V10, point 15 : les raccourcis. Appui long sur « Carte » : la tuile soulevée, le reste effacé, le menu
            def long_press(test_id: str) -> bool:
                try:
                    page.get_by_test_id(test_id).first.click(delay=900, timeout=8000)
                    page.wait_for_timeout(700)
                    return True
                except Exception as e:  # noqa: BLE001
                    done.append(f"appui long sur {test_id} impossible : {e}"[:200])
                    return False
            if long_press("phone-map"):
                shot(page, "raccourci-menu", "point 15 : appui long sur un raccourci : il se soulève, le reste s'efface, Changer / Déplacer / Retirer")
                if tap(page, "shortcut-menu-change", 1400):
                    shot(page, "raccourci-changer", "point 15 : « Changer » : la liste des autres raccourcis")
                    page.keyboard.press("Escape")
                    page.wait_for_timeout(900)
            if long_press("phone-timetables") and tap(page, "shortcut-menu-remove", 1200):
                shot(page, "raccourci-retire", "point 15 : « Retirer » : la place devient « Ajouter »")
            tap(page, "home-tab-ecran", 800)  # l'accueil rouvre ensuite sur Écran, comme avant
        page.close()

    if want("lieu"):
        # « Ajouter un lieu », du début à la fin : la feuille Nouveau lieu, l'adresse, la carte, la page du lieu créé
        page = open_page(ctx, "/departs", 5000)
        if tap(page, "place-new", 1500):
            shot(page, "lieu-1-feuille", "Ajouter un lieu : son type en un toucher (Domicile, Travail, École, Autre)")
            tap(page, "new-place-kind-star", 800)  # V12.1 : « Autre » demande un nom
            try:
                page.get_by_test_id("new-place-name").first.fill("Salle de sport")
                page.wait_for_timeout(600)
                shot(page, "lieu-2-nom", "Ajouter un lieu : un nom tapé à la main")
            except Exception as e:  # noqa: BLE001
                done.append(f"nom impossible : {e}"[:200])
            if tap(page, "new-place-next", 4000):
                try:
                    page.get_by_test_id("place-address-input").first.fill("12 rue des Abbesses")
                    page.wait_for_timeout(5000)
                    shot(page, "lieu-3-adresse", "point 10 : l'adresse, la bonne en premier (près de vos lieux, le bon numéro)")
                except Exception as e:  # noqa: BLE001
                    done.append(f"adresse impossible : {e}"[:200])
                if tap(page, "place-address-0", 6000):
                    page.wait_for_timeout(3000)
                    shot(page, "lieu-4-page", "point 10 : une seule page, un + par arrêt")
                    scroll_all(page)
                    shot(page, "lieu-5-page-bas", "point 10 : jusqu'à 5, 10, 20 min, « Chercher une autre station »")
                    if tap(page, "place-stop-0", 3000):
                        shot(page, "lieu-6-suivre", "point 10 : le + : la ligne et sa direction")
                        if tap(page, "follow-go", 3000):
                            page.wait_for_timeout(1500)
                            shot(page, "lieu-7-suivie", "point 10 : la ligne est suivie")
                    if tap(page, "place-reach-20", 3000):
                        shot(page, "lieu-8-20min", "point 10 : jusqu'à 20 min à pied : d'autres lignes")
                    if tap(page, "place-search-station", 1500):
                        try:
                            page.get_by_test_id("station-search-input").first.fill("Gare du Nord")
                            page.wait_for_timeout(5000)
                            shot(page, "lieu-9-chercher", "point 10 : chercher une station, même loin")
                            if tap(page, "station-search-0", 3500):
                                shot(page, "lieu-10-loin", "point 10 : la ligne, la direction, le temps pour y aller")
                        except Exception as e:  # noqa: BLE001
                            done.append(f"recherche impossible : {e}"[:200])
        page.close()

    if want("programme"):
        # V10, point 11 : le Programme (Semaine / Week-end, la barre de la journée, les moments, la nuit), puis ce qui est
        # sorti de « Veille et nuit » : le fond noir, le capteur, l'écran allumé et la pause (Écran), l'absence (Mes lieux)
        page = open_page(ctx, "/reglages/planning?from=home", 4000)
        shot(page, "programme", "point 11 : le Programme, sans moment encore (le reste du temps, la nuit, « Ajouter un moment »)")
        if tap(page, "moment-add", 1400):
            shot(page, "programme-moment", "point 11 : « Ajouter un moment » : l'écran, les heures")
            if tap(page, "slot-save", 2500):
                shot(page, "programme-semaine", "point 11 : Semaine, avec un moment (la barre : Nuit, Transport, Horloge)")
                if tap(page, "planning-tab-weekend", 1200):
                    shot(page, "programme-weekend", "point 11 : Week-end (le moment de la semaine n'y est pas)")
        page.close()
        page = open_page(ctx, "/reglages/ecran?from=ecran", 4500)
        scroll_all(page)
        shot(page, "ecran-fond-noir-veille", "point 11 : Réglages de l'écran › Écran : Fond noir la nuit, Capteur de lumière, Écran allumé, Pause")
        page.close()
        page = open_page(ctx, "/departs", 4500)
        scroll_all(page)
        shot(page, "mes-lieux-absence", "point 11 : en bas de Mes lieux, l'absence (« Je pars en voyage »)")
        page.close()

    if want("transport"):
        # V10, points 12 et 13 : Transport (aperçu, Style, lignes à ranger, séparation), la page Style, la page Maison
        page = open_page(ctx, "/reglages/transport?from=ecran", 5000)
        shot(page, "transport", "point 12 : Transport : l'aperçu, Style, Lignes sur l'écran, les lignes dans l'ordre")
        scroll_all(page)
        shot(page, "transport-bas", "point 12 : le bas de Transport : options du style, Séparation, Informations")
        page.close()
        page = open_page(ctx, "/reglages/style", 7000)
        shot(page, "style", "point 12 : Style : les vrais rendus (Quai, Épuré, Tableau, Magazine, Londres, Gare)")
        scroll_all(page)
        shot(page, "style-bas", "point 12 : Style, le bas de la page")
        page.close()
        page = open_page(ctx, "/screen-editor?screen=home", 6000)
        shot(page, "maison", "point 13 : Maison : la séparation sous l'aperçu (Traits, Cadres, Rien), plus de « Décrivez une case »")
        page.close()

    if want("horaires"):
        # V10, point 17 (en léger) : la fiche d'un métro, « toutes les … min en ce moment » au-dessus des horaires
        page = open_page(ctx, "/horaires?line=main&via=list", 6000)
        shot(page, "horaires-metro", "point 17 : la fiche d'un métro, comme avant, avec « toutes les … min en ce moment »")
        page.close()

    if want("horaires"):
        # un RER : la fiche comme avant, et « Les prochains trains » qui ouvre les trains et leurs arrêts
        import json as _json, urllib.parse as _up
        rer = {"station": {"id": "mock:rer:nation", "name": "Nation", "lat": 48.8483, "lon": 2.3958},
               "line": {"id": "mock:line:A", "code": "A", "color": "#E3051C", "text_color": "#FFFFFF", "mode": "rer"}}
        page = open_page(ctx, f"/horaires?any={_up.quote(_json.dumps(rer))}&via=station", 7000)
        shot(page, "horaires-rer", "point 17 : la fiche d'un RER, avec « Les prochains trains »")
        if tap(page, "timetable-trains-open", 1500):
            shot(page, "horaires-rer-trains", "point 17 : « Les prochains trains » : un train par colonne, « — » s'il ne s'arrête pas")
        page.close()

    if want("reglages-tel"):
        # V10 : Réglages du téléphone, version B (six lignes, des pages réunies)
        page = open_page(ctx, "/settings", 4000)
        shot(page, "tel-reglages", "Réglages du téléphone : le compte, puis six lignes")
        page.close()
        for path, name, what in (
            ("/reglages/notifications", "tel-alertes", "Alertes : les notifications et le réveil du téléphone"),
            ("/widgets", "tel-widgets", "Widgets et tableau"),
            ("/reglages/apparence", "tel-apparence", "Apparence et langue : thème, couleur, icône, langue, accessibilité"),
            ("/reglages/donnees", "tel-donnees", "Données et carte : horaires, carte hors ligne, confidentialité"),
            ("/reglages/apropos", "tel-infos", "Aide et infos"),
        ):
            page = open_page(ctx, path, 4000)
            shot(page, name, what)
            scroll_all(page)
            shot(page, name + "-bas", what + " (le bas)")
            page.close()

    if want("v105"):
        # V10.5 : Agenda (version B), Widgets (version B), Programme, l'accueil Téléphone (version C), Personnaliser,
        # le tutoriel refait
        for path, name, what in (
            ("/reglages/agenda", "v105-agenda", "Agenda : l'anniversaire d'abord, le prochain rendez-vous, les tâches"),
            ("/widgets", "v105-widgets", "Widgets : rangés par moment, Ajouter ou Posé"),
            ("/reglages/planning", "v105-programme", "Programme : « Le reste du temps » dit seulement son écran"),
        ):
            page = open_page(ctx, path, 4500)
            shot(page, name, what)
            scroll_all(page)
            shot(page, name + "-bas", what + " (le bas)")
            page.close()
        page = open_page(ctx, "/dashboard", 6000)
        if tap(page, "home-tab-telephone", 160):
            shot(page, "v105-transition", "Passage Écran → Téléphone, en pleine transition : les deux pages glissent d'un bloc")
            page.wait_for_timeout(2400)
            shot(page, "v105-accueil-tel", "Accueil Téléphone, version C : le bandeau, la carte des lignes à cheval")
            scroll_all(page)
            shot(page, "v105-accueil-tel-bas", "Accueil Téléphone : les raccourcis en carrés, Personnaliser")
            if tap(page, "phone-customize", 1500):
                shot(page, "v105-personnaliser", "Personnaliser cette page : les blocs, Mes lignes, les raccourcis")
            tap(page, "home-tab-ecran", 800)
        page.close()
        page = open_page(ctx, "/reglages/apropos", 3500)
        if tap(page, "row-tutorial", 5000):
            page.wait_for_timeout(2500)
            shot(page, "v105-tuto-1", "Tutoriel : la découpe arrondie, la bulle à pointe")
            if tap(page, "home-tour-next", 1500):
                shot(page, "v105-tuto-2", "Tutoriel : étape 2")
                if tap(page, "home-tour-next", 1500):
                    shot(page, "v105-tuto-3", "Tutoriel : étape 3, « Passer » à gauche quand la roue est à droite")
        page.close()

    if want("maquette"):
        # V10.5 : l'accueil Téléphone avec les données de la maquette C3 (Entrée ; Nation, la 1 et le RER A ; Domicile,
        # Travail, Vacances ; autour de moi la 1, la 2 et la 6). La réponse du serveur de démonstration est complétée dans
        # le navigateur ; c'est l'appli qui dessine tout.
        L1 = {"id": "C01371", "code": "1", "color": "#FFCD00", "text_color": "#000000", "mode": "metro"}
        L2 = {"id": "C01372", "code": "2", "color": "#003CA6", "text_color": "#FFFFFF", "mode": "metro"}
        L6 = {"id": "C01376", "code": "6", "color": "#6ECA97", "text_color": "#000000", "mode": "metro"}
        LA = {"id": "C01742", "code": "A", "color": "#E2231A", "text_color": "#FFFFFF", "mode": "rer"}
        WORKS = {"id": "capt-a-we", "kind": "travaux", "title": "RER A", "text": "Travaux ce week-end", "short": "ce week-end",
                 "tiny": "ce week-end", "line_codes": ["A"], "line_labels": ["RER A"], "level": 0, "upcoming": True}
        PLACES = [{"id": "home", "name": "Domicile", "icon": "house", "address": {"lat": 48.848, "lon": 2.396, "label": "Nation"}},
                  {"id": "work", "name": "Travail", "icon": "briefcase", "address": {"lat": 48.892, "lon": 2.238, "label": "La Défense"}},
                  {"id": "vac", "name": "Vacances", "icon": "tree-palm", "address": {"lat": 43.70, "lon": 7.27, "label": "Nice"}}]

        def maquette(route):
            try:
                resp = route.fetch()
                data = resp.json()
                if isinstance(data, dict) and "device" in data:
                    base = dict((data.get("transit") or [{}])[0])
                    rows = []
                    for line, dest, mins in ((L1, "La Défense", 3), (LA, "Marne-la-Vallée", 7)):
                        e = dict(base)
                        e.update({"line": line, "station": "Nation", "direction": dest, "state": "ok", "minutes": mins, "far": False})
                        rows.append(e)
                    data["transit"] = rows
                    data["alerts"] = [WORKS]
                    data["alert_banner"] = None
                    data["demo"] = False
                route.fulfill(response=resp, json=data)
            except Exception:  # noqa: BLE001
                route.continue_()

        def with_places(route):
            try:
                resp = route.fetch()
                data = resp.json()
                if isinstance(data, dict) and "device_id" in data:
                    data["places"] = PLACES
                route.fulfill(response=resp, json=data)
            except Exception:  # noqa: BLE001
                route.continue_()

        def around(route):
            st = {"id": "nation", "name": "Nation", "distance_m": 120, "walk_minutes": 2,
                  "lines": [{"line": L, "directions": [{"destination": d, "minutes": [m, m + 5]}]} for L, d, m in
                            ((L1, "La Défense", 3), (L2, "Porte Dauphine", 4), (L6, "Charles de Gaulle – Étoile", 6))]}
            route.fulfill(json={"demo": False, "stations": [st]})

        mctx = browser.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2, is_mobile=True, has_touch=True,
                                   locale="fr-FR", timezone_id="Europe/Paris", permissions=["geolocation"],
                                   geolocation={"latitude": 48.848, "longitude": 2.396})
        mctx.add_init_script(INIT + f"""
localStorage.setItem("my_devices", {json.dumps(json.dumps(json.dumps([{"id": CODE, "name": "Entrée"}])))});
localStorage.setItem("home_page", {json.dumps(json.dumps("1"))});
localStorage.setItem("around_open", {json.dumps(json.dumps("0"))});
""")
        page = mctx.new_page()
        page.route("**/dashboard/**", maquette)
        page.route("**/around?**", around)
        page.route(re.compile(rf"/devices/{CODE}(\?.*)?$"), with_places)
        page.goto(f"{APP}/dashboard", wait_until="networkidle", timeout=90000)
        page.wait_for_timeout(6000)
        tap(page, "home-tab-telephone", 2500)
        shot(page, "maquette-accueil-tel", "Accueil Téléphone avec les données de la maquette C3, à comparer à l'image")
        page.close()
        mctx.close()

    if want("musique"):
        # V10 : « Du téléphone » sans lecture des notifications : Spotify, Deezer (Last.fm) et Gmail lus par le serveur
        page = open_page(ctx, "/reglages/notifs", 4000)
        shot(page, "musique-avant", "Du téléphone : la musique et les mails")
        if tap(page, "notifs-music", 1500):
            shot(page, "musique-on", "En écoute allumé : Spotify, Deezer et autres (Last.fm)")
            if tap(page, "notifs-lastfm", 1000):
                shot(page, "musique-lastfm", "Le pseudo Last.fm à taper")
            tap(page, "notifs-music", 800)  # remis comme avant
        page.close()

    if want("reglages"):
        # V10 : Réglages de l'écran (option A) — les pages réunies : Agenda, Notifications, Envoyer à l'écran,
        # Réveils et son, L'objet ; puis Aspect de l'écran
        page = open_page(ctx, "/mon-ecran", 4000)
        shot(page, "reglages-ecran", "Réglages de l'écran : Écrans, Ce que l'écran montre, L'objet")
        scroll_all(page)
        shot(page, "reglages-ecran-bas", "Réglages de l'écran : le bas")
        page.close()
        for path, name, what in (
            ("/reglages/agenda", "agenda", "Agenda : l'agenda, les anniversaires, les tâches"),
            ("/reglages/notifs", "notifs", "Du téléphone : la musique (Spotify, Last.fm) et Gmail"),
            ("/reglages/envoyer", "envoyer", "Envoyer à l'écran : l'onglet Message"),
            ("/reglages/reveils", "reveils-son", "Réveils et son"),
            ("/reglages/objet", "objet", "L'objet : état, Wi-Fi, batterie, code"),
            ("/reglages/ecran", "aspect", "Aspect de l'écran"),
        ):
            page = open_page(ctx, path, 4500)
            shot(page, name, what)
            scroll_all(page)
            shot(page, name + "-bas", what + " (le bas)")
            if name == "envoyer":
                for tab in ("dessin", "photo"):
                    page.evaluate("() => document.querySelectorAll('div').forEach(d => { d.scrollTop = 0; })")
                    if tap(page, "send-tab-" + tab, 1500):
                        shot(page, "envoyer-" + tab, "Envoyer à l'écran : l'onglet " + tab)
            page.close()

    if want("nouveautes"):
        # V10 : la carte « OptiGo 10 est là » de l'accueil, puis la page Nouveautés (grandes cartes avec image)
        page = open_page(ctx, "/dashboard", 6000)
        shot(page, "accueil-nouveautes", "l'accueil avec la carte « OptiGo 10 est là »")
        page.close()
        page = open_page(ctx, "/reglages/nouveautes", 5000)
        shot(page, "nouveautes", "Nouveautés : le bandeau OptiGo 10 et les premières cartes")
        scroll_all(page)
        shot(page, "nouveautes-bas", "Nouveautés : le bas")
        page.close()

    if want("carte"):
        # V10 : la carte. Paris de loin (plus d'étoile de traits gris), puis Trinité de près (la ligne 12 n'est plus coupée,
        # le tram plus fin que le métro)
        def map_frame(page):
            for fr in page.frames:
                try:
                    if fr.evaluate("() => typeof map !== 'undefined' && !!map"):
                        return fr
                except Exception:  # noqa: BLE001
                    pass
            return None

        page = ctx.new_page()
        page.goto(f"{APP}/carte", wait_until="networkidle", timeout=90000)
        page.wait_for_timeout(20000)
        fr = map_frame(page)
        for name, lon, lat, z, note in (("carte-paris", 2.35, 48.86, 10.3, "la carte de Paris de loin : plus de traits gris tout droits"),
                                        ("carte-trinite", 2.3354, 48.8762, 16.2, "Trinité – Notre-Dame-de-Lorette de près : la ligne 12 entière"),
                                        ("carte-tram", 2.2900, 48.8330, 14.6, "porte de Versailles : le tram (T2, T3a) plus fin que le métro (12)")):
            if fr:
                try:
                    fr.evaluate(f"() => map.jumpTo({{center: [{lon}, {lat}], zoom: {z}}})")
                except Exception as e:  # noqa: BLE001
                    done.append(f"carte : {e}"[:200])
            page.wait_for_timeout(9000)
            shot(page, name, note)
        page.close()

    if want("maj"):
        # V10, point 8 bis : Réglages › Mise à jour de l'appli. Sur le web les mises à jour n'existent pas : la page montre
        # « arrivent dans l'appli Android », et ?apercu=… ses autres états avec un exemple (la vraie page, des données d'exemple)
        page = open_page(ctx, "/settings", 4000)
        scroll_all(page)
        shot(page, "maj-reglages", "Réglages : « Mise à jour de l’appli » au-dessus d’« À propos » (la pastille rouge apparaît quand une mise à jour attend)")
        page.close()
        for kind, note in (("disponible", "une mise à jour attend : version, poids, nouveautés, « Télécharger et installer »"),
                           ("telechargement", "le téléchargement, avec sa barre"),
                           ("prete", "prête : « Redémarrer maintenant » ou « Plus tard »"),
                           ("ajour", "à jour : l’heure de la dernière vérification, « Rechercher »"),
                           ("", "sur le web (ou en développement) : pas de mises à jour, la page le dit")):
            page = open_page(ctx, "/reglages/mise-a-jour" + (f"?apercu={kind}" if kind else ""), 3500)
            shot(page, f"maj-{kind or 'web'}", "Mise à jour de l’appli : " + note)
            page.close()

    # ------------------------------------------------------------------ V11
    import requests  # noqa: E402

    API = os.environ.get("API", "http://localhost:8001/api").rstrip("/")

    def put(body: dict):
        try:
            requests.put(f"{API}/devices/{CODE}", json=body, timeout=30).raise_for_status()
        except Exception as e:  # noqa: BLE001
            done.append(f"réglage {list(body)} impossible : {e}"[:200])

    def object_sync():  # l'objet passe voir le serveur : il lit les réveils (« confirmé à … »)
        try:
            requests.post(f"{API}/device/{CODE}/sync", json={"wifi_ok": True}, timeout=30)
        except Exception as e:  # noqa: BLE001
            done.append(f"synchro de l'objet impossible : {e}"[:200])

    ALARMS = [
        {"id": "a1", "label": "", "enabled": True, "time": "07:00", "days": [0, 1, 2, 3, 4], "snooze_minutes": 9, "gentle": True, "traffic_advance": 0},
        {"id": "a2", "label": "Week-end", "enabled": False, "time": "09:30", "days": [5, 6], "snooze_minutes": 9, "gentle": True, "traffic_advance": 0},
    ]
    if want("reveils11"):
        # D28 : sous chaque réveil, ce que l'objet a confirmé ; règle 14 : les explications derrière « En savoir plus »
        put({"alarms": ALARMS})
        object_sync()
        page = open_page(ctx, "/reglages/reveils", 4500)
        shot(page, "v11-reveils-confirme", "D28 : chaque réveil dit « Allumé / Éteint sur l’objet · confirmé à HH:MM » (l’objet vient de les lire)")
        if tap(page, "sound-ringtone-page", 3000):
            shot(page, "v11-sonnerie", "Son › Sonnerie : sa page (sonnerie, volume, votre son, clic, carillon)")
        page.close()
        put({"alarms": [ALARMS[0], {**ALARMS[1], "enabled": True}]})  # l'appli change un réveil : l'objet ne l'a pas encore lu
        page = open_page(ctx, "/reglages/reveils", 4500)
        shot(page, "v11-reveils-envoi", "D28 : juste après un changement, « Envoi à l’objet… » tant que l’objet ne l’a pas relu")
        page.close()
        object_sync()

    if want("style11"):
        # D26 : « Sur mesure » sous les six styles, qui ouvre l'éditeur existant
        page = open_page(ctx, "/reglages/style", 6000)
        scroll_all(page)
        shot(page, "v11-style-sur-mesure", "D26 : la carte « Sur mesure » sous les six styles")
        if tap(page, "style-custom", 3500):
            shot(page, "v11-sur-mesure-editeur", "D26 : elle ouvre l’éditeur de cases (Sur mesure)")
        page.close()

    if want("gare11"):
        # D17 / C05 / C06 : l'onglet Départs / Arrivées, « ? » quand la voie n'est pas affichée, l'état dans sa colonne
        put({"transport_style": "gare", "gare": {"id": "sncf:87686006", "name": "Paris Gare de Lyon", "board": "departs"}})
        page = open_page(ctx, "/reglages/transport", 7000)
        shot(page, "v11-gare-departs", "D17 : Transport › style Gare, onglet « Départs » ; colonnes Heure, Train, Destination, Voie, État")
        if tap(page, "transport-gare-board-arrivees", 6000):
            shot(page, "v11-gare-arrivees", "D17 : onglet « Arrivées » : la gare d’origine dans la colonne « Provenance »")
        scroll_all(page)
        shot(page, "v11-gare-options", "V11 : en style Gare, seulement les options de la gare (plus de « Mes lignes », Séparation ni Informations)")
        page.close()
        put({"transport_style": "epure"})

    if want("v13anim"):
        # V13, point 20 : une courte vidéo des transitions (accueils, aperçu des écrans, pages, retour). Dans le navigateur :
        # le glissement des pages n'est pas celui du téléphone (ios_from_right n'existe que sur Android et iOS).
        try:
            vctx = browser.new_context(viewport={"width": 393, "height": 852}, device_scale_factor=1, is_mobile=True, has_touch=True,
                                       locale="fr-FR", timezone_id="Europe/Paris", record_video_dir=str(OUT / "video"),
                                       record_video_size={"width": 393, "height": 852})
            vctx.add_init_script(INIT)
            page = vctx.new_page()
            page.goto(f"{APP}/dashboard", wait_until="load", timeout=90000)
            page.wait_for_timeout(7000)
            for tid, ms in (("mode-clock", 1600), ("mode-home", 1600), ("mode-transport", 1600), ("home-tab-telephone", 1800),
                            ("home-tab-ecran", 1800), ("open-settings", 1800), ("subpage-back", 1600), ("frame-transport", 1800),
                            ("subpage-back", 1600)):
                tap(page, tid, ms)
            video = page.video
            page.close()
            vctx.close()
            if video:
                path = OUT / f"{len(done) + 1:02d}-v13anim-transitions.webm"
                video.save_as(str(path))
                done.append(f"{path.name} : la vidéo des transitions")
            import shutil
            shutil.rmtree(OUT / "video", ignore_errors=True)
        except Exception as e:  # noqa: BLE001
            done.append(f"vidéo impossible : {e}"[:200])

    if want("v13resize"):
        # 12/12 : changer la taille d’un raccourci comme la vidéo HyperOS 4 de Malo (la case s’étire, l’arc sur son coin), en vidéo
        try:
            vctx = browser.new_context(viewport={"width": 393, "height": 852}, device_scale_factor=1, is_mobile=False, has_touch=False,
                                       locale="fr-FR", timezone_id="Europe/Paris", record_video_dir=str(OUT / "video2"),
                                       record_video_size={"width": 393, "height": 852})
            vctx.add_init_script(INIT)
            page = vctx.new_page()
            page.goto(f"{APP}/dashboard", wait_until="load", timeout=90000)
            page.wait_for_timeout(7000)
            tap(page, "home-tab-telephone", 2500)
            page.wait_for_timeout(3000)
            bb = page.evaluate("""() => {
                const els = [...document.querySelectorAll("[data-testid^='phone-']")]
                  .filter(e => !/^phone-(scroll|block|line)/.test(e.dataset.testid));
                for (const e of els) { const r = e.getBoundingClientRect();
                  if (r.width > 60 && r.height > 50 && r.top > 80 && r.bottom < innerHeight - 40) return {x: r.x, y: r.y, width: r.width, height: r.height}; }
                return null; }""")
            if not bb:
                shot(page, "v13resize-0-ecran", "Raccourci introuvable : l'écran tel quel")
            if bb:
                page.mouse.move(bb["x"] + bb["width"] / 2, bb["y"] + bb["height"] / 2)
                page.mouse.down()
                page.wait_for_timeout(900)
                page.mouse.up()
                page.wait_for_timeout(1200)
                arc = page.get_by_test_id("tile-arc").first.bounding_box()
                if arc:
                    x0, y0 = arc["x"] + 20, arc["y"] + 20
                    page.mouse.move(x0, y0)
                    page.mouse.down()
                    for i in range(1, 41):
                        page.mouse.move(x0 + i * 4, y0 + i * 2.2)
                        page.wait_for_timeout(30)
                    page.wait_for_timeout(300)
                    shot(page, "v13resize-1-pendant", "Pendant le geste : la case s’étire à la taille visée (vidéo HyperOS)")
                    page.mouse.up()
                    page.wait_for_timeout(1200)
                    shot(page, "v13resize-2-apres", "Au lâcher : le raccourci prend sa nouvelle taille")
            video = page.video
            page.close()
            vctx.close()
            if video:
                path = OUT / f"{len(done) + 1:02d}-v13resize.webm"
                video.save_as(str(path))
                done.append(f"{path.name} : la vidéo du changement de taille")
            import shutil
            shutil.rmtree(OUT / "video2", ignore_errors=True)
        except Exception as e:  # noqa: BLE001
            done.append(f"vidéo du changement de taille impossible : {e}"[:200])

    if want("v13send"):
        # 9/12 : Envoyer à l'écran selon la maquette A (Message, Dessin, Photo), et Réveils et son peaufiné
        page = open_page(ctx, "/reglages/envoyer", 8000)
        try:
            page.get_by_test_id("message-input").first.fill("Bonne journée !")
            page.wait_for_timeout(1200)
        except Exception as e:  # noqa: BLE001
            done.append(f"champ du message introuvable : {e}"[:160])
        shot(page, "v13send-1-message", "Envoyer à l'écran : Message")
        for i, (lab, name) in enumerate((("Dessin", "dessin"), ("Photo", "photo")), start=2):
            try:
                page.get_by_text(lab, exact=True).first.click(timeout=8000)
                page.wait_for_timeout(1500)
            except Exception as e:  # noqa: BLE001
                done.append(f"onglet {lab} introuvable : {e}"[:160])
            shot(page, f"v13send-{i}-{name}", f"Envoyer à l'écran : {lab}")
        page.close()
        page = open_page(ctx, "/reglages/reveils", 8000)
        shot(page, "v13send-4-reveils", "Réveils et son")
        page.close()

    if want("v13installer"):
        # 9/12 : L'objet › Installer le programme (maquette validée par Malo), les deux chemins
        page = open_page(ctx, "/reglages/installer", 8000)
        shot(page, "v13installer-1-navigateur", "Installer le programme : depuis le navigateur")
        try:
            page.get_by_text("Avec Arduino").first.click(timeout=8000)
            page.wait_for_timeout(1200)
        except Exception as e:  # noqa: BLE001
            done.append(f"« Avec Arduino » introuvable : {e}"[:160])
        shot(page, "v13installer-2-arduino", "Installer le programme : avec Arduino")
        if tap(page, "install-where", 1500):
            shot(page, "v13installer-3-voir-ou", "Voir où : la partition")
        page.close()
        page = open_page(ctx, "/reglages/objet", 8000)
        shot(page, "v13installer-4-objet", "L'objet : la ligne Installer le programme")
        page.close()

    if want("v13plaque"):
        # 9/12 : les deux nouveaux cadrans 1900 choisis par Malo, « La plaque » et « L'indicateur », dans Réglages › Horloge
        put({"clock_style": "plaque", "clock_options": {"mine": ["plaque", "indicateur", "nouveau", "digital"]}})
        page = open_page(ctx, "/reglages/horloge", 8000)
        shot(page, "v13plaque-1-la-plaque", "Horloge : La plaque")
        page.close()
        put({"clock_style": "indicateur"})
        page = open_page(ctx, "/reglages/horloge", 8000)
        shot(page, "v13plaque-2-l-indicateur", "Horloge : L'indicateur")
        page.close()
        put({"clock_style": "plaque", "clock_options": {"mine": ["plaque", "indicateur", "nouveau", "digital"], "dark": True}})
        page = open_page(ctx, "/reglages/horloge", 8000)
        shot(page, "v13plaque-3-blanc-sur-noir", "La plaque, blanc sur noir")
        page.close()
        page = open_page(ctx, "/reglages/mes-cadrans", 8000)
        shot(page, "v13plaque-4-mes-cadrans", "Mes cadrans, avec les deux nouveaux")
        page.close()
        put({"clock_style": "digital", "clock_options": {"mine": None, "dark": False}})

    if want("v13faces1900"):
        # 10/12 (Malo : « aucune personnalisation pour les écrans 1900 » et « ça me met pas la bonne ») : les réglages de
        # la plaque (Fond) et de l'indicateur (Ampoules), puis « Ajouter un cadran » › 1900 qui ajoute bien celui du milieu
        mine = ["plaque", "indicateur", "nouveau"]
        for st, faces, name, note in (
            ("plaque", {"plaque": {"bg": "plain"}}, "v13faces1900-1-plaque-uni", "Horloge › La plaque, Fond : Uni"),
            ("indicateur", {"indicateur": {"bulbs": "one"}}, "v13faces1900-2-indicateur-une", "Horloge › L'indicateur, Ampoules : Une seule"),
        ):
            put({"clock_style": st, "clock_options": {"mine": mine, "faces": faces}})
            page = open_page(ctx, "/reglages/horloge", 8000)
            shot(page, name + "-haut", note)
            try:
                page.mouse.move(196, 600)
                page.mouse.wheel(0, 420)
                page.wait_for_timeout(900)
            except Exception:  # noqa: BLE001
                pass
            shot(page, name, note + " (les réglages)")
            page.close()
        put({"clock_style": "digital", "clock_options": {"mine": ["digital"], "faces": {}}})
        page = open_page(ctx, "/reglages/horloge", 8000)
        try:
            tap(page, "clock-add-card", 900)
            tap(page, "clock-add-card", 1500)
            tap(page, "addface-family-1900", 1500)
            pager = page.get_by_test_id("addface-pager").first
            w = pager.evaluate("el => el.firstElementChild ? el.firstElementChild.firstElementChild.getBoundingClientRect().width + 10 : 0")
            pager.evaluate(f"el => el.scrollTo({{left: {w} * 3}})")
            page.wait_for_timeout(1500)
            shot(page, "v13faces1900-3-ajouter-plaque", "Ajouter un cadran › 1900 : La plaque au milieu")
            tap(page, "addface-add", 2000)
            shot(page, "v13faces1900-4-ajoutee", "La plaque ajoutée à Mes cadrans")
        except Exception as e:  # noqa: BLE001
            done.append(f"(ajout : {e})")
        page.close()
        put({"clock_style": "digital", "clock_options": {"mine": None, "faces": {}}})

    if want("v1331"):
        # 11/12 (12.5.31) : les raccourcis redessinés dans le cadre ajusté, Réglages v2, Mes écrans et sa feuille ⓘ,
        # la feuille du trajet descendue jusqu'à la pilule
        page = open_page(ctx, "/dashboard", 5000)
        if tap(page, "home-tab-telephone", 2500):
            try:
                page.get_by_test_id("phone-shortcuts").first.scroll_into_view_if_needed(timeout=4000)
            except Exception:  # noqa: BLE001
                pass
            page.wait_for_timeout(1200)
            shot(page, "v1331-1-raccourcis", "Mes transports : les raccourcis redessinés, dans le cadre ajusté")
            tap(page, "home-tab-ecran", 800)
        page.close()
        page = open_page(ctx, "/settings", 5000)
        shot(page, "v1331-2-reglages", "Réglages : 10 lignes ; Mes écrans un peu plus haute")
        page.close()
        page = open_page(ctx, "/reglages/objets", 5000)
        shot(page, "v1331-3-ecrans", "Réglages › Mes écrans : l'état de chaque écran ; Chez un proche")
        try:
            page.locator('[data-testid^="screen-info-"]').first.click(timeout=5000)
            page.wait_for_timeout(1400)
            shot(page, "v1331-4-ecran-i", "ⓘ : nom, code ; Régler cet écran, Partager avec un proche ; Retirer cet écran")
        except Exception as e:  # noqa: BLE001
            done.append(f"v1331 ⓘ impossible : {e}"[:200])
        page.close()
        IPL2 = [{"id": "work", "name": "Travail", "icon": "briefcase", "address": {"lat": 48.8422, "lon": 2.3211, "label": "Montparnasse"}}]

        def with_iplaces2(route):
            try:
                resp = route.fetch()
                data = resp.json()
                if isinstance(data, dict) and "device_id" in data:
                    data["places"] = IPL2
                route.fulfill(response=resp, json=data)
            except Exception:  # noqa: BLE001
                route.continue_()
        page = ctx.new_page()
        page.route(re.compile(rf"/devices/{CODE}(\?.*)?$"), with_iplaces2)
        page.goto(f"{APP}/itineraire", wait_until="networkidle", timeout=90000)
        page.wait_for_timeout(12000)
        if tap(page, "journey-thumb", 3000):
            shot(page, "v1331-5-trajet", "Le trajet agrandi : la feuille et sa pilule")
            if tap(page, "journey-grab", 1800):
                shot(page, "v1331-6-pilule", "Feuille descendue : seule la pilule reste ; la carte prend tout l'écran")
                if tap(page, "journey-grab", 1500):
                    shot(page, "v1331-7-remontee", "Un toucher sur la pilule : la feuille revient")
        page.close()

    if want("v1335"):
        # 11/12 (12.5.35) : la carte ouverte pour choisir (ajouter une ligne, les horaires) : seulement la barre de choix
        page = open_page(ctx, "/carte?want=lines&pick=1", 9000)
        shot(page, "v1335-1-ajouter-ligne", "Ajouter une ligne › Choisir sur la carte : la barre de choix, Annuler, sans les boutons de la carte")
        page.close()
        page = open_page(ctx, "/carte?want=lines&for=timetable", 9000)
        shot(page, "v1335-2-horaires", "Horaires › Choisir sur la carte : la même barre")
        page.close()

    if want("v1334"):
        # 11/12 (12.5.34) : Nouveau moment, maquette v13-heure A (Début / Fin en lignes, la petite roue)
        page = open_page(ctx, "/reglages/planning?from=home", 4000)
        if tap(page, "moment-add", 1400):
            tap(page, "slot-screen-clock", 600)
            shot(page, "v1334-1-moment", "Nouveau moment : les 4 moments, Début / Fin, la durée ; la feuille plus courte")
            if tap(page, "slot-start", 1000):
                shot(page, "v1334-2-roue", "Début touché : la petite roue par quart d'heure")
        page.close()

    if want("v1333"):
        # 11/12 (12.5.33) : la carte du trajet (seul le morceau pris), la feuille à mi-hauteur puis tout en haut ;
        # la feuille de la Carte tirée vers le haut ; les raccourcis (Rentrer large)
        def drag(page, test_id, dy, steps=12):
            try:
                bb = page.get_by_test_id(test_id).first.bounding_box(timeout=4000)
                x, y = bb["x"] + bb["width"] / 2, bb["y"] + bb["height"] / 2
                page.mouse.move(x, y)
                page.mouse.down()
                for k in range(1, steps + 1):
                    page.mouse.move(x, y + dy * k / steps)
                    page.wait_for_timeout(16)
                page.mouse.up()
                page.wait_for_timeout(1200)
                return True
            except Exception as e:  # noqa: BLE001
                done.append(f"v1333 glisser {test_id} : {e}"[:200])
                return False
        page = open_page(ctx, "/itineraire", 12000)
        shot(page, "v1333-1-trajet", "Trajet : la vignette ne montre que le morceau pris")
        if tap(page, "journey-thumb", 3500):
            shot(page, "v1333-2-mi", "Carte agrandie : la feuille à mi-hauteur")
            if drag(page, "journey-grab", -500):
                shot(page, "v1333-3-haut", "La feuille tirée tout en haut : le conseil, Partir, les autres trajets")
            if drag(page, "journey-grab", 900):
                shot(page, "v1333-4-pilule", "Tirée vers le bas : la pilule ; la carte entière")
        page.close()
        page = open_page(ctx, "/carte", 9000)
        shot(page, "v1333-5-carte", "La Carte au repos")
        drag(page, "map-rest", -220)
        shot(page, "v1333-6-carte-haut", "Feuille tirée vers le haut : toujours collée en bas")
        page.close()
        page = open_page(ctx, "/dashboard", 5000)
        if tap(page, "home-tab-telephone", 2500):
            try:
                page.get_by_test_id("phone-shortcuts").first.scroll_into_view_if_needed(timeout=4000)
            except Exception:  # noqa: BLE001
                pass
            page.wait_for_timeout(1200)
            shot(page, "v1333-7-raccourcis", "Les raccourcis : rien de coupé")
        page.close()

    if want("v1332"):
        # 11/12 (12.5.32) : la page Trajet unique (maquette v13-trajet-beau) : la réponse, l'heure dans la page,
        # la recherche (tes lieux, récents), les résultats en tapant ; puis la carte agrandie et sa pilule
        IPL3 = [{"id": "home", "name": "Maison", "icon": "house", "address": {"lat": 48.8845, "lon": 2.3381, "label": "Abbesses"}},
                {"id": "work", "name": "Travail", "icon": "briefcase", "address": {"lat": 48.8422, "lon": 2.3211, "label": "Montparnasse"}},
                {"id": "sch", "name": "École", "icon": "school", "address": {"lat": 48.8462, "lon": 2.3324, "label": "12 rue d’Assas"}}]

        def with_iplaces3(route):
            try:
                resp = route.fetch()
                data = resp.json()
                if isinstance(data, dict) and "device_id" in data:
                    data["places"] = IPL3
                route.fulfill(response=resp, json=data)
            except Exception:  # noqa: BLE001
                route.continue_()
        page = open_page(ctx, "/dashboard", 5000)
        if tap(page, "home-tab-telephone", 2500):
            try:
                page.get_by_test_id("phone-shortcuts").first.scroll_into_view_if_needed(timeout=4000)
            except Exception:  # noqa: BLE001
                pass
            page.wait_for_timeout(1000)
            try:
                bb = page.get_by_test_id("phone-timetables").first.bounding_box(timeout=4000)
                page.mouse.move(bb["x"] + bb["width"] / 2, bb["y"] + bb["height"] / 2)
                page.mouse.down()
                page.wait_for_timeout(700)
                page.mouse.up()
                page.wait_for_timeout(500)
            except Exception as e:  # noqa: BLE001
                done.append(f"v1332 appui long impossible : {e}"[:200])
            if tap(page, "shortcut-menu-edit", 1200) and tap(page, "phone-shortcuts-add", 1800):
                shot(page, "v1332-0a-ajouter", "Ajouter un raccourci : chaque case montre le vrai raccourci dessiné")
                if tap(page, "shortcut-picker-velib", 1500) or tap(page, "shortcut-picker-lastMetro", 1500):
                    shot(page, "v1332-0b-apercu", "Un raccourci choisi : son aperçu à la taille choisie")
        page.close()
        page = ctx.new_page()
        page.route(re.compile(rf"/devices/{CODE}(\?.*)?$"), with_iplaces3)
        page.goto(f"{APP}/itineraire", wait_until="networkidle", timeout=90000)
        page.wait_for_timeout(12000)
        shot(page, "v1332-1-reponse", "Trajet : Départ / Arrivée, Maintenant, « Partez dans » en grand, la vignette, les ronds")
        if tap(page, "journey-mode-arrive", 2500):
            shot(page, "v1332-2-heure", "« Arriver à » : le jour et l'heure dans la page")
            tap(page, "journey-mode-now", 1500)
        try:
            page.mouse.wheel(0, 900)
            page.wait_for_timeout(1200)
            shot(page, "v1332-3-autres", "Plus bas : Autres trajets, Plus tard")
            page.mouse.wheel(0, -2000)
            page.wait_for_timeout(800)
        except Exception:  # noqa: BLE001
            pass
        if tap(page, "journey-to", 1800):
            shot(page, "v1332-4-chercher", "Arrivée touchée : le champ bleu, Tes lieux en cases, Récents")
            try:
                page.get_by_test_id("route-to-input").first.fill("Chât")
                page.wait_for_timeout(3500)
                shot(page, "v1332-5-resultats", "En tapant : les stations (ligne) et les adresses (distance)")
            except Exception as e:  # noqa: BLE001
                done.append(f"v1332 saisie impossible : {e}"[:200])
            if tap(page, "journey-place-2", 6000) or tap(page, "journey-place-1", 6000):
                shot(page, "v1332-6-choisi", "Un lieu choisi : la réponse revient aussitôt")
        if tap(page, "journey-thumb", 3000):
            shot(page, "v1332-7-carte", "La vignette touchée : la carte et sa feuille")
            if tap(page, "journey-grab", 1800):
                shot(page, "v1332-8-pilule", "Feuille descendue jusqu'à la pilule")
        page.close()
        page = ctx.new_page()
        page.route(re.compile(rf"/devices/{CODE}(\?.*)?$"), with_iplaces3)
        page.goto(f"{APP}/itineraire?here=1&pick=to", wait_until="networkidle", timeout=90000)
        page.wait_for_timeout(8000)
        shot(page, "v1332-9-ouvert", "Ouvert par « Où allez-vous ? » : on écrit l'arrivée tout de suite")
        page.close()

    if want("v13itin"):
        # 10/12 (point 32, « L'heure de partir ») : l'itinéraire sur la carte, la réponse et sa marge, les autres trajets,
        # « Arriver à » demain (réveil et départ), Me prévenir, Prévenir la maison, le réveil de trajet, La maison
        IPL = [{"id": "home", "name": "Maison", "icon": "house", "address": {"lat": 48.8845, "lon": 2.3381, "label": "Abbesses"}},
               {"id": "work", "name": "Travail", "icon": "briefcase", "address": {"lat": 48.8422, "lon": 2.3211, "label": "Montparnasse"}},
               {"id": "sch", "name": "École", "icon": "school", "address": {"lat": 48.8462, "lon": 2.3324, "label": "12 rue d’Assas"}}]

        def with_iplaces(route):
            try:
                resp = route.fetch()
                data = resp.json()
                if isinstance(data, dict) and "device_id" in data:
                    data["places"] = IPL
                route.fulfill(response=resp, json=data)
            except Exception:  # noqa: BLE001
                route.continue_()

        def iopen(route, wait=7000):
            pg = ctx.new_page()
            pg.route(re.compile(rf"/devices/{CODE}(\?.*)?$"), with_iplaces)
            pg.goto(f"{APP}{route}", wait_until="networkidle", timeout=90000)
            pg.wait_for_timeout(wait)
            return pg

        page = iopen("/itineraire", 12000)
        shot(page, "v13itin-1-reponse", "Itinéraire › Vers Travail : la réponse (Partez dans…), Partir, Prévenir · Sur l'objet · La maison · Partager")
        if tap(page, "journey-more", 1500):
            page.get_by_test_id("journey-others").first.scroll_into_view_if_needed(timeout=4000)
            page.wait_for_timeout(600)
            shot(page, "v13itin-2-autres", "Les autres trajets, du plus sûr au moins sûr")
        if tap(page, "journey-act-warn", 1800):
            shot(page, "v13itin-3-prevenir", "Me prévenir : pour partir, pour descendre, si le trajet change, aussi sur l'objet")
        page.close()
        page = iopen("/itineraire")
        if tap(page, "journey-act-home", 1500):
            shot(page, "v13itin-4-maison", "Prévenir la maison")
        page.close()
        page = iopen("/itineraire")
        tap(page, "journey-back", 1500)
        shot(page, "v13itin-5-depart", "Itinéraire : d'où, où, quand, tes lieux, récents")
        page.close()
        tom = (datetime.now() + timedelta(days=1)).strftime("%Y-%m-%d")
        page = iopen(f"/itineraire?at=arrive:{tom}T09:00", 9000)
        shot(page, "v13itin-6-demain", "Arriver à 9:00 demain : le réveil et le départ, calculés ensemble")
        try:
            page.get_by_test_id("journey-answer").first.scroll_into_view_if_needed(timeout=4000)
            page.wait_for_timeout(600)
            shot(page, "v13itin-7-marge", "Demain : le trajet et sa marge")
        except Exception:  # noqa: BLE001
            pass
        page.close()
        trip = {"from_id": "2.33810;48.88450", "from_name": "Maison", "to_id": "2.32110;48.84220", "to_name": "Travail", "arrive_by": "09:00",
                "prep": 45, "max_advance": 20, "on_object": True, "who": "Malo", "ring": True}
        put({"alarms": [{"id": "trip-moi", "label": "Travail", "enabled": True, "time": "07:52", "days": [0, 1, 2, 3, 4], "snooze_minutes": 9,
                         "gentle": True, "traffic_advance": 20, "trip": trip},
                        {"id": "trip-lea", "label": "Léa · Lycée", "enabled": True, "time": "07:40", "days": [0, 1, 2, 3, 4], "snooze_minutes": 9,
                         "gentle": True, "traffic_advance": 20, "trip": {**trip, "to_name": "Lycée", "who": "Léa", "ring": False, "on_object": False}}]})
        try:
            requests.post(f"{API}/devices/{CODE}/members", json={"name": "Léa"}, timeout=30)
        except Exception:  # noqa: BLE001
            pass
        page = open_page(ctx, "/reglages/reveil-trajet?id=trip-moi", 6000)
        shot(page, "v13itin-8-reveil", "Réglages › Réveils › Réveil de trajet")
        page.close()
        page = open_page(ctx, "/reglages/reveils", 5000)
        shot(page, "v13itin-9-reveils", "Réveils : le réveil de trajet dans la liste")
        page.close()
        page = open_page(ctx, "/reglages/maison", 5000)
        shot(page, "v13itin-10-la-maison", "Réglages › La maison")
        page.close()
        put({"alarms": [{"id": "a1", "label": "", "enabled": False, "time": "07:00", "days": [0, 1, 2, 3, 4], "snooze_minutes": 9, "gentle": True, "traffic_advance": 0}]})

    if want("v13carte"):
        # V13 (10/12) : la carte refaite — au repos, la recherche, « Sur la carte », Réglages › Carte
        page = open_page(ctx, "/carte?want=lines", 20000)
        shot(page, "v13carte-1-repos", "La carte au repos : la feuille basse")
        if tap(page, "map-rest-search", 2500):
            try:
                page.get_by_test_id("map-search").first.fill("Pigalle")
                page.wait_for_timeout(5000)
            except Exception as e:  # noqa: BLE001
                done.append(f"recherche : {e}"[:200])
            shot(page, "v13carte-2-chercher", "Chercher : stations puis adresses")
            tap(page, "map-search-cancel", 1500)
        if tap(page, "map-layers", 2500):
            shot(page, "v13carte-3-calques", "Le bouton des calques : « Sur la carte »")
        page.close()
        page = open_page(ctx, "/reglages/carte", 8000)
        shot(page, "v13carte-4-reglages", "Réglages › Carte")
        page.close()
    if want("v13cadres"):
        # V13 (09/12) : les vignettes des cadrans dans leur cadre en noyer (coins concentriques, sans trait gris)
        page = open_page(ctx, "/reglages/mes-cadrans", 8000)
        shot(page, "v13cadres-1-mes-cadrans", "Mes cadrans : les vignettes dans le cadre en noyer")
        page.close()
        page = open_page(ctx, "/reglages/horloge", 8000)
        shot(page, "v13cadres-2-horloge", "Horloge : la grande vignette")
        page.close()

    if want("v13haut"):
        # V13 (09/12) : sous l'heure, la couleur du bandeau qui s'efface en douceur quand la page défile
        page = open_page(ctx, "/dashboard", 9000)
        page.get_by_test_id("dashboard-scroll").first.evaluate("el => el.scrollTo(0, 260)")
        page.wait_for_timeout(1200)
        shot(page, "v13haut-1-mon-ecran", "Mon écran, défilé : le haut s'efface sous l'heure")
        if tap(page, "home-tab-telephone", 2500):
            page.get_by_test_id("phone-scroll").first.evaluate("el => el.scrollTo(0, 300)")
            page.wait_for_timeout(1200)
            shot(page, "v13haut-2-mes-transports", "Mes transports, défilé")
            tap(page, "home-tab-ecran", 800)
        page.close()

    if want("v13gare"):
        # V13 (09/12) : dans une grande gare, les grandes lignes ou les RER et Transilien ; le hall avant la voie
        for tr, name in (("grandes", "v13gare-1-grandes-lignes"), ("rer", "v13gare-2-rer"), ("tous", "v13gare-3-tous")):
            put({"transport_style": "gare", "gare": {"id": "sncf:87686006", "name": "Paris Gare de Lyon", "board": "departs", "trains": tr}})
            page = open_page(ctx, "/reglages/transport", 9000)
            shot(page, name, f"Transport › Gare, trains : {tr}")
            if tr == "grandes" and tap(page, "transport-gare-trains", 2500):
                shot(page, "v13gare-1b-menu-trains", "Le menu « Trains » ouvert")
            page.close()
        # V13 (09/12) : avec le texte agrandi (Taille du texte, crans 4 et 6), plus rien ne se chevauche
        for step in (4, 6):
            put({"transport_style": "gare", "text_step": step, "gare": {"id": "sncf:87686006", "name": "Paris Gare de Lyon", "board": "departs", "trains": "grandes"}})
            page = open_page(ctx, "/reglages/transport", 9000)
            shot(page, f"v13gare-5-texte-{step}", f"Gare, texte agrandi (cran {step})")
            page.close()
        put({"text_step": 3})
        page = open_page(ctx, "/gare?id=sncf%3A87686006&name=Paris%20Gare%20de%20Lyon", 9000)
        tap(page, "gare-trains-grandes", 7000)
        shot(page, "v13gare-4-horaires", "Horaires › Paris Gare de Lyon, Grandes lignes")
        page.close()
        put({"transport_style": "epure"})

    if want("v11b"):
        # V11, deuxième série : chaque page comparée à sa maquette (doc V11)
        put({"transport_style": "epure", "card_style": "filets"})
        page = open_page(ctx, "/dashboard", 6000)
        shot(page, "v11b-mon-ecran", "D02 · C03 : Mon écran — Affichage « Épuré », Mes lieux, Programme, L’objet « Connecté » ; barre Mon écran · Mes transports")
        scroll_end(page)
        shot(page, "v11b-mon-ecran-bas", "C02 : on fait défiler jusqu’aux tuiles Message, Dessin, Réveil, Fond noir, au-dessus de la barre")
        if tap(page, "home-tab-telephone", 2500):
            shot(page, "v11b-mes-transports", "D02 · C01 : Mes transports a son titre, à la même hauteur que Mon écran")
        page.close()
        for route, name, note in (
            ("/reglages/style", "v11b-style", "D26 : la tuile « Sur mesure » sous les six styles"),
            ("/reglages/transport", "v11b-transport", "D13 : Transport court — Style, Options (avec la ligne Séparation), Informations"),
            ("/reglages/separations", "v11b-separation", "D13 : la sous-page Séparation, avec les mêmes choix"),
            ("/settings", "v11b-reglages", "D13 · D16 : Réglages en quatre familles"),
            ("/mon-ecran", "v11b-reglages-ecran", "D13 · D16 : Réglages de l’écran, « Messages du téléphone »"),
            ("/reglages/notifications", "v11b-notifications", "D15 : Notifications — autorisées, Combien, Mes départs, Mes lignes, Le reste"),
            ("/departs", "v11b-mes-lieux", "D13 : le nombre de lignes et leur ordre, maintenant dans Mes lieux"),
        ):
            page = open_page(ctx, route, 6000)
            if route in ("/reglages/style", "/reglages/transport", "/departs"):
                scroll_all(page)
            shot(page, name, note)
            page.close()
        page = open_page(ctx, "/gare?id=sncf%3A87686006&name=Paris%20Gare%20de%20Lyon", 9000)
        shot(page, "v11b-gare-departs", "D17 : Horaires › Paris Gare de Lyon, Départs")
        if tap(page, "gare-tab-arrivees", 7000):
            shot(page, "v11b-gare-arrivees", "D17 : Arrivées, « de » la gare d’origine")
        page.close()

    if want("v11c"):
        # V11, troisième série : Personnaliser (BUG 3), Maison d'origine (D23), langue (D10), présentation (D21)
        page = open_page(ctx, "/dashboard", 6000)
        if tap(page, "home-tab-telephone", 2000):
            scroll_end(page, "phone-scroll")
            if tap(page, "phone-customize", 2000):
                shot(page, "v11c-personnaliser", "BUG 3 : la feuille « Personnaliser cette page », avec les interrupteurs de l’appli")
                try:
                    page.mouse.move(196, 700)
                    for _ in range(6):
                        page.mouse.wheel(0, 500)
                        page.wait_for_timeout(150)
                    page.wait_for_timeout(800)
                except Exception:  # noqa: BLE001
                    pass
                shot(page, "v11c-personnaliser-bas", "BUG 3 : la feuille défile jusqu’en bas (Minutes à droite, Ajouter une ligne)")
        page.close()
        page = open_page(ctx, "/dashboard", 6000)
        if tap(page, "home-tab-ecran", 1500) and tap(page, "mode-home", 3500):
            shot(page, "v11c-maison", "D23 : Maison s’ouvre sans rien activer")
        page.close()
        page = open_page(ctx, "/reglages/langue", 3000)
        shot(page, "v11c-langue", "D10 : « Comme le téléphone », la langue réelle dessous")
        page.close()
        tour = browser.new_context(viewport={"width": 393, "height": 852}, device_scale_factor=2, is_mobile=True, has_touch=True, locale="fr-FR", timezone_id="Europe/Paris")
        tour.add_init_script(INIT.replace('localStorage.setItem("tutorial_seen", "\\"1\\"");', ""))
        tour.add_init_script('localStorage.removeItem("tutorial_seen");')
        page = open_page(tour, "/dashboard", 7000)
        for k in range(1, 7):
            page.wait_for_timeout(1200)
            shot(page, f"v11c-tuto-{k}", f"D21 : présentation, étape {k} sur 6")
            if k < 6 and not tap(page, "home-tour-next", 600):
                break
        page.close()
        tour.close()

    def long_press(page, test_id: str, wait_ms: int = 1500) -> bool:
        try:
            el = page.get_by_test_id(test_id).first
            box = el.bounding_box()
            page.mouse.move(box["x"] + box["width"] / 2, box["y"] + box["height"] / 2)
            page.mouse.down()
            page.wait_for_timeout(900)
            page.mouse.up()
            page.wait_for_timeout(wait_ms)
            return True
        except Exception as e:  # noqa: BLE001
            done.append(f"appui long sur {test_id} impossible : {e}"[:200])
            return False

    if want("v11d"):
        # V11, quatrième série : Widgets (D14 · D01) et raccourcis (D18)
        page = open_page(ctx, "/widgets", 6000)
        shot(page, "v11d-widgets-tous", "D14 : Widgets › Tous — chaque widget à sa vraie forme")
        scroll_all(page)
        shot(page, "v11d-widgets-tous-bas", "D14 : le bas de « Tous » : les autres widgets et « Pour tous les widgets »")
        page.close()
        page = open_page(ctx, "/widgets?tab=creer", 5000)
        try:
            page.get_by_test_id("widget-creer-texte").first.fill("mon métro du matin et la météo")
            page.wait_for_timeout(3500)
        except Exception as e:  # noqa: BLE001
            done.append(f"phrase du widget impossible : {e}"[:200])
        shot(page, "v11d-widgets-creer", "D14 : Widgets › Créer — la phrase, ce qui est compris, l’aperçu")
        page.close()
        page = open_page(ctx, "/dashboard", 6000)
        if tap(page, "home-tab-telephone", 2500):
            if long_press(page, "phone-leave"):
                shot(page, "v11d-raccourci-menu", "D18 : appui long sur un raccourci de Mes transports")
        if tap(page, "home-tab-ecran", 2000):
            scroll_end(page)
            if long_press(page, "quick-alarm"):
                shot(page, "v11d-tuile-menu", "D18 : appui long sur la tuile Réveil de Mon écran")
        page.close()

    if want("v11e"):
        # V11, cinquième série : Nouveautés (D32), le résumé après une mise à jour
        page = open_page(ctx, "/reglages/nouveautes", 5000)
        shot(page, "v11e-nouveautes", "D32 : Nouveautés à la façon d’HyperOS 4 — la version, une grande carte par nouveauté, une illustration dessinée")
        for k in range(1, 4):
            try:
                page.get_by_test_id(f"news-{k}").first.scroll_into_view_if_needed()
                page.wait_for_timeout(900)
            except Exception:  # noqa: BLE001
                scroll_all(page)
            shot(page, f"v11e-nouveautes-{k + 1}", f"D32 : Nouveautés, carte {k + 1}" if k < 3 else "D32 : corrections et versions précédentes, repliées")
        page.close()
        fresh = browser.new_context(viewport={"width": 393, "height": 852}, device_scale_factor=2, is_mobile=True, has_touch=True, locale="fr-FR", timezone_id="Europe/Paris")
        fresh.add_init_script(INIT)
        fresh.add_init_script('localStorage.removeItem("news_seen");')
        page = open_page(fresh, "/dashboard", 7000)
        shot(page, "v11e-resume-maj", "D32 : après la mise à jour, « OptiGo 11 est là », trois choses à savoir (une seule fois)")
        page.close()
        fresh.close()

    if want("v11f"):
        # V11 : hors ligne (D22) — le navigateur coupé du réseau, la page relit ses données au bout de 30 s
        off = browser.new_context(viewport={"width": 393, "height": 852}, device_scale_factor=2, is_mobile=True, has_touch=True, locale="fr-FR", timezone_id="Europe/Paris")
        off.add_init_script(INIT)
        page = open_page(off, "/dashboard", 6000)
        tap(page, "home-tab-telephone", 2000)
        off.set_offline(True)
        page.evaluate("() => window.dispatchEvent(new Event('offline'))")
        page.wait_for_timeout(36000)
        shot(page, "v11f-hors-ligne", "D22 : hors ligne — l’heure des données gardées, « Horaire prévu », Trafic grisé et expliqué")
        off.set_offline(False)
        page.close()
        off.close()

    if want("v11g"):
        # V11 (C08 · D30) : une station touchée sur la carte → la fiche courte (prochains départs, Y aller, Suivre la ligne).
        # Le banc ne sait pas « toucher » un point de la carte : on envoie à l'appli le même message que la carte quand
        # on touche une station (une vraie station du serveur, ses vraies lignes).
        try:
            st = requests.get(f"{API}/stations/nearby", params={"lat": 48.8762, "lon": 2.3354}, timeout=30).json()["stations"][0]
            page = ctx.new_page()
            # diagnostic du fond de carte : messages de la carte, requêtes du fond (OpenFreeMap) et erreurs de la page
            diag = []
            page.add_init_script("window.addEventListener('message', (e) => { try { const d = e.data && e.data.__qh; if (d) (window.__qhlog = window.__qhlog || []).push(String(d).slice(0, 300)) } catch (x) {} })")
            page.on("console", lambda m: diag.append(f"console {m.type}: {m.text}"[:240]) if m.type in ("error", "warning") else None)
            page.on("requestfailed", lambda r: diag.append(f"échec {r.url[:120]} : {r.failure}"[:240]))
            page.on("response", lambda r: diag.append(f"{r.status} {r.url[:140]}") if ("openfreemap" in r.url or "qhc" in r.url) and len([d for d in diag if d[:3].isdigit()]) < 12 else None)
            page.goto(f"{APP}/carte?want=lines", wait_until="networkidle", timeout=90000)
            page.wait_for_timeout(15000)
            try:
                for d in (page.evaluate("() => window.__qhlog || []") or []):
                    if '"log"' in d or '"error"' in d or '"ready"' in d:
                        diag.append(f"carte → appli : {d}"[:240])
            except Exception as e:  # noqa: BLE001
                diag.append(f"journal de la carte illisible : {e}"[:200])
            done.extend(["DIAG " + d for d in diag[:40]])
            gl = page.evaluate("() => { const c = document.createElement('canvas'); return !!(c.getContext('webgl2') || c.getContext('webgl')) }")
            done.append(f"WebGL dans le navigateur du banc : {'oui' if gl else 'non'}")
            frame = next((fr for fr in page.frames if fr != page.main_frame), None)

            def fly(lat, lon, z, wait=7000):
                # la carte reçoit ce que l'appli lui envoie (window.qh) : on la déplace comme le ferait un doigt
                if frame:
                    try:
                        frame.evaluate("([a, b, z]) => window.qh({type: 'fly', p: {lat: a, lon: b}, zoom: z})", [lat, lon, z])
                    except Exception:  # noqa: BLE001
                        pass
                page.wait_for_timeout(wait)

            # C07 : de très loin, aucune station : la consigne le dit ; un peu plus près, seulement les grandes stations
            fly(48.8566, 2.3422, 9.4, 9000)
            shot(page, "v11g-carte-loin", "C07 : de très loin — la consigne dit « Rapprochez-vous pour voir les stations »")
            fly(48.8640, 2.3422, 11.6, 9000)
            shot(page, "v11g-carte-grandes", "C07 · D25 : de loin, seulement les grandes stations (plusieurs lignes), posées sur leurs lignes")
            fly(st["lat"], st["lon"], 15.2, 8000)
            msg = json.dumps({"type": "stop", "id": st["id"], "st": {"id": st["id"], "name": st["name"], "lat": st["lat"], "lon": st["lon"], "lines": st["lines"]}})
            sent = False
            if frame:
                try:
                    frame.evaluate("(m) => window.parent.postMessage({__qh: m}, '*')", msg)
                    sent = True
                except Exception:  # noqa: BLE001
                    pass
            page.wait_for_timeout(7000)
            shot(page, "v11g-carte-fiche", f"C08 · D30 · M01 : la fiche courte de {st['name']} — ses lignes ressortent, prochains départs, « Y aller », « Suivre la ligne »" + ("" if sent else " (message non envoyé)"))
            if tap(page, "map-card-close", 3000):
                shot(page, "v11g-carte-retour", "M03 : fiche fermée — la carte revient où elle était, toutes les lignes à nouveau")
            page.close()
        except Exception as e:  # noqa: BLE001
            done.append(f"fiche de la carte impossible : {e}"[:200])

    if want("q02"):
        # V11 (Q02) : passer d'un accueil à l'autre. Des glissements du doigt en biais (0° à 55°), lents et rapides, depuis
        # chaque accueil ; on note l'accueil affiché après, et si la page a défilé. Puis l'aperçu des trois écrans : il
        # garde ses glissements (l'accueil ne change pas).
        import math

        page = open_page(ctx, "/dashboard", 6000)
        # diagnostic : où est la barre du bas, et qu'est-ce qui la cache ?
        try:
            info = page.evaluate("""() => {
              const el = document.querySelector('[data-testid="home-tab-ecran"]');
              if (!el) return 'absent';
              const r = el.getBoundingClientRect();
              const chain = [];
              for (let x = el; x && x !== document.body; x = x.parentElement) {
                const cs = getComputedStyle(x);
                if (cs.display === 'none' || cs.visibility !== 'visible' || x.getBoundingClientRect().width === 0) chain.push((x.dataset.testid || x.tagName) + ':' + cs.display + '/' + cs.visibility + '/' + Math.round(x.getBoundingClientRect().width) + 'x' + Math.round(x.getBoundingClientRect().height));
              }
              return JSON.stringify({x: r.x, y: r.y, w: r.width, h: r.height, chain: chain.slice(0, 6)});
            }""")
            done.append(f"q02 barre : {info}"[:600])
        except Exception as e:  # noqa: BLE001
            done.append(f"q02 barre : {e}"[:300])
        shot(page, "q02-depart", "Q02 : l'accueil au départ du test")

        def on_phone():
            # l'accueil affiché : celui dont la page est à sa place (x ≈ 0) dans le cadre
            try:
                x = page.evaluate("() => { const e = document.querySelector('[data-testid=\"home-page-telephone\"]'); return e ? e.getBoundingClientRect().x : null; }")
                return None if x is None else abs(x) < 40
            except Exception:  # noqa: BLE001
                return None

        cdp = None
        try:
            cdp = page.context.new_cdp_session(page)  # de vrais toucher du doigt (et pas la souris)
        except Exception as e:  # noqa: BLE001
            done.append(f"q02 : pas de toucher du doigt simulé ({e})"[:200])

        def scrolled(tid):
            # tout ce qui a défilé dans la page (la boîte qui défile n'est pas toujours celle qui porte le nom)
            try:
                return page.evaluate("() => [...document.querySelectorAll('div')].reduce((a, d) => a + d.scrollTop, 0)")
            except Exception:  # noqa: BLE001
                return 0

        def drag(x0, y0, dist, angle, fast):
            dx = dist * math.cos(math.radians(angle))
            dy = dist * math.sin(math.radians(angle))
            steps = 6 if fast else 24
            if cdp is not None:
                cdp.send("Input.dispatchTouchEvent", {"type": "touchStart", "touchPoints": [{"x": x0, "y": y0}]})
                for k in range(1, steps + 1):
                    page.wait_for_timeout(8 if fast else 16)
                    cdp.send("Input.dispatchTouchEvent", {"type": "touchMove", "touchPoints": [{"x": x0 + dx * k / steps, "y": y0 + dy * k / steps}]})
                cdp.send("Input.dispatchTouchEvent", {"type": "touchEnd", "touchPoints": []})
            else:
                page.mouse.move(x0, y0)
                page.mouse.down()
                for k in range(1, steps + 1):
                    page.mouse.move(x0 + dx * k / steps, y0 + dy * k / steps)
                    page.wait_for_timeout(8 if fast else 16)
                page.mouse.up()
            page.wait_for_timeout(900)

        rows = []
        for start_phone in (False, True):
            for angle in (0, 10, 20, 30, 40, 55, 70):
                for fast in (False, True):
                    # l'onglet de la barre du bas, touché à sa place (le banc le voyait parfois « invisible »)
                    page.mouse.click(234 if start_phone else 158, 811)
                    page.wait_for_timeout(900)
                    if on_phone() != start_phone:  # l'onglet n'a pas pris : on note, le geste ne compterait pas
                        rows.append((("Mes transports → Mon écran" if start_phone else "Mon écran → Mes transports"), angle, "rapide" if fast else "lent", None, None))
                        continue
                    tid = "phone-scroll" if start_phone else "dashboard-scroll"
                    page.evaluate("() => document.querySelectorAll('div').forEach(d => { if (d.scrollTop) d.scrollTop = 0; })")
                    page.wait_for_timeout(300)
                    before = scrolled(tid)
                    # vers l'autre accueil : de Mon écran on glisse vers la gauche, de Mes transports vers la droite ;
                    # le doigt descend en biais (l'angle), au milieu de la page (sous l'aperçu des écrans)
                    if start_phone:
                        drag(80, 620, 150 if not fast else 90, angle if angle < 90 else 89, fast)
                        page.mouse.move(0, 0)
                    else:
                        drag(320, 640, -150 if not fast else -90, -angle, fast)
                    now_phone = on_phone()
                    changed = (now_phone != start_phone)
                    moved = abs(scrolled(tid) - before) > 3
                    rows.append((("Mes transports → Mon écran" if start_phone else "Mon écran → Mes transports"), angle, "rapide" if fast else "lent", changed, moved))
        # le banc lui-même : un toucher vertical fait-il défiler une page simple (Réglages) ?
        bench = None
        try:
            sp = ctx.new_page()
            sp.goto(f"{APP}/settings", wait_until="networkidle", timeout=60000)
            sp.wait_for_timeout(4000)
            c3 = sp.context.new_cdp_session(sp)
            top0 = sp.evaluate("() => Math.max(...[...document.querySelectorAll('div')].map(d => d.scrollTop))")
            c3.send("Input.dispatchTouchEvent", {"type": "touchStart", "touchPoints": [{"x": 200, "y": 700}]})
            for k in range(1, 21):
                sp.wait_for_timeout(16)
                c3.send("Input.dispatchTouchEvent", {"type": "touchMove", "touchPoints": [{"x": 200, "y": 700 - k * 15}]})
            c3.send("Input.dispatchTouchEvent", {"type": "touchEnd", "touchPoints": []})
            sp.wait_for_timeout(800)
            bench = sp.evaluate("() => Math.max(...[...document.querySelectorAll('div')].map(d => d.scrollTop))") - top0
            sp.close()
        except Exception as e:  # noqa: BLE001
            bench = f"? {e}"[:120]
        done.append(f"q02 banc : un toucher vertical sur Réglages fait défiler de {bench} px")
        # l'aperçu des trois écrans (Mon écran) garde son glissement
        page.mouse.click(158, 811)
        page.wait_for_timeout(900)
        page.get_by_test_id("dashboard-scroll").first.evaluate("el => el.scrollTo(0, 0)")
        drag(330, 300, -200, 0, False)
        pager_ok = on_phone() is False
        exp = lambda a: a <= 40  # noqa: E731  attendu : de côté jusqu'à ~50°, au-delà la page défile
        html = "<html><body style='font-family:Inter,Arial;padding:18px;font-size:13px'><h2 style='margin:0 0 8px'>Q02 · glissements testés</h2>"
        html += "<table style='border-collapse:collapse;width:100%'><tr><th align=left>Départ</th><th>Angle</th><th>Geste</th><th>Accueil changé</th><th>Page défilée</th><th>Attendu</th></tr>"
        for a, ang, sp, ch, mv in rows:
            if ch is None:
                html += f"<tr style='border-top:1px solid #ddd;color:#888'><td>{a}</td><td align=center>{ang}°</td><td align=center>{sp}</td><td colspan=3 align=center>départ impossible (onglet)</td></tr>"
                continue
            ok = (ch == exp(ang)) or ang == 55
            html += f"<tr style='border-top:1px solid #ddd;color:{'#111' if ok else '#C2410C'}'><td>{a}</td><td align=center>{ang}°</td><td align=center>{sp}</td><td align=center>{'oui' if ch else 'non'}</td><td align=center>{'oui' if mv else 'non'}</td><td align=center>{'change' if exp(ang) else ('l’un ou l’autre' if ang == 55 else 'défile')}</td></tr>"
        html += f"</table><p>Aperçu des trois écrans glissé vers la gauche : {'l’accueil reste « Mon écran » ✓' if pager_ok else 'l’accueil a changé ✗'}</p></body></html>"
        res = ctx.new_page()
        res.set_content(html)
        res.wait_for_timeout(500)
        shot(res, "q02-gestes", f"Q02 : {sum(1 for r in rows if r[3] is not None and (r[3] == exp(r[1]) or r[1] == 55))}/{len(rows)} gestes comme attendu ; aperçu {'gardé' if pager_ok else 'PERDU'}")
        res.close()
        page.close()

    if want("q04"):
        # V11 (Q04) : la couleur choisie (ici « Rose », comme une icône rose) partout dans l'appli : le bandeau, la
        # pastille de position sur la carte, les dessins des styles, « Ajouter une ligne ».
        rose = browser.new_context(viewport={"width": 393, "height": 852}, device_scale_factor=2, is_mobile=True, has_touch=True, locale="fr-FR", timezone_id="Europe/Paris",
                                   geolocation={"latitude": 48.8762, "longitude": 2.3354}, permissions=["geolocation"])
        rose.add_init_script(INIT + 'localStorage.setItem("accent_pref", JSON.stringify("rose"));')
        page = open_page(rose, "/dashboard", 6000)
        tap(page, "home-tab-telephone", 1500)
        shot(page, "q04-rose-accueil", "Q04 : couleur « Rose » — le bandeau de Mes transports")
        page.close()
        page = open_page(rose, "/reglages/style", 5000)
        shot(page, "q04-rose-styles", "Q04 : les dessins des styles prennent la couleur choisie")
        page.close()
        page = rose.new_page()
        page.goto(f"{APP}/carte?want=lines", wait_until="networkidle", timeout=90000)
        page.wait_for_timeout(9000)
        tap(page, "map-locate", 6000)
        shot(page, "q04-rose-carte", "Q04 : la pastille de position sur la carte, à la couleur choisie")
        page.close()
        rose.close()

    if want("q03"):
        # V11 (Q03) : chasse au bug. Chaque page de l'appli ouverte dans des cas difficiles ; on relève ce qui plante
        # (erreur JavaScript, écran « Un souci est survenu »), les textes cassés (« undefined », « NaN », « [object
        # Object] »), une page plus large que l'écran, une page vide. Une planche de vignettes par cas, et le relevé.
        import base64
        ROUTES = ["/dashboard", "/settings", "/mon-ecran", "/carte", "/itineraire", "/horaires", "/departs", "/widgets", "/widget-creer",
                  "/gare?name=Paris%20Gare%20de%20Lyon", "/recherche", "/espace", "/lieu", "/prochain", "/tableau", "/screen-editor",
                  "/reglages/notifications", "/reglages/transport", "/reglages/style", "/reglages/separations", "/reglages/reveils", "/reglages/son",
                  "/reglages/horloge", "/reglages/apparence", "/reglages/icone", "/reglages/police", "/reglages/langue", "/reglages/nouveautes",
                  "/reglages/compte", "/reglages/objets", "/reglages/objet", "/reglages/code", "/reglages/partage", "/reglages/planning",
                  "/reglages/planning", "/reglages/planning", "/reglages/batterie", "/reglages/envoyer?tab=message", "/reglages/notifs", "/reglages/envoyer?tab=dessin",
                  "/reglages/envoyer?tab=photo", "/reglages/agenda", "/reglages/anniversaires", "/reglages/notifs", "/reglages/notifs", "/reglages/taches",
                  "/reglages/trajets", "/reglages/marche", "/reglages/temps-reel", "/reglages/carte", "/reglages/barre-info", "/reglages/ecran",
                  "/reglages/accessibilite", "/reglages/confidentialite", "/reglages/donnees", "/reglages/aide", "/reglages/apropos",
                  "/reglages/apropos", "/reglages/mise-a-jour", "/reglages/labo", "/reglages/couverture", "/reglages/donnees", "/reglages/envoyer",
                  "/reglages/notifications", "/reglages/reveil-diagnostic", "/reglages/notifs", "/welcome", "/demarrer"]
        KEY = ["/dashboard", "/settings", "/mon-ecran", "/carte", "/itineraire", "/horaires", "/widgets", "/reglages/notifications",
               "/reglages/transport", "/reglages/reveils", "/reglages/compte", "/reglages/nouveautes"]
        CASES = [
            ("normal", "Normal", "", ROUTES, None),
            ("sombre", "Mode sombre", 'localStorage.setItem("theme_pref", JSON.stringify("dark"));', ROUTES, None),
            ("anglais", "En anglais", 'localStorage.setItem("lang_pref", JSON.stringify("en"));', ROUTES, None),
            ("lent", "Réseau lent (2,5 s par réponse)", "", KEY, 2500),
            ("nouveau", "Premier lancement, sans écran relié", "NEW", ["/", "/dashboard", "/settings", "/carte", "/itineraire", "/widgets", "/reglages/compte"], None),
        ]
        BROKEN = ["undefined", "NaN", "[object Object]", "Invalid Date", "null min"]
        report = []
        for key, label, extra, routes, delay in CASES:
            init = ('localStorage.setItem("lang_pref", JSON.stringify("fr"));' if extra == "NEW" else INIT + extra)
            c2 = browser.new_context(viewport={"width": 393, "height": 852}, device_scale_factor=1, is_mobile=True, has_touch=True, locale="fr-FR", timezone_id="Europe/Paris")
            c2.add_init_script(init)
            if delay:
                def slow(route, *_a, d=delay):
                    if "/api/" in route.request.url:
                        time.sleep(d / 1000)
                    route.continue_()
                c2.route("**/*", slow)
            thumbs = []
            for r in routes:
                pg = c2.new_page()
                errs = []
                pg.on("pageerror", lambda e, errs=errs: errs.append(str(e)[:160]))
                try:
                    pg.goto(f"{APP}{r}", wait_until="domcontentloaded", timeout=60000)
                    pg.wait_for_timeout(5500 if not delay else 9000)
                    body = pg.evaluate("() => document.body.innerText") or ""
                    wide = pg.evaluate("() => Math.max(document.documentElement.scrollWidth, document.body.scrollWidth)")
                    crash = "Un souci est survenu" in body
                    bad = [b for b in BROKEN if b in body]
                    empty = len(body.strip()) < 8
                    png = pg.screenshot()
                    thumbs.append((r, base64.b64encode(png).decode(), bool(errs or crash or bad or empty or wide > 400)))
                    for e in errs:
                        report.append((label, r, "erreur JavaScript", e))
                    if crash:
                        report.append((label, r, "plantage", "« Un souci est survenu »"))
                    for b in bad:
                        i = body.find(b)
                        report.append((label, r, "texte cassé", body[max(0, i - 50):i + 30].replace("\n", " ")))
                    if wide > 400:
                        report.append((label, r, "plus large que l'écran", f"{wide} px"))
                    if empty:
                        report.append((label, r, "page vide", ""))
                except Exception as e:  # noqa: BLE001
                    report.append((label, r, "n'a pas chargé", str(e)[:120]))
                pg.close()
            c2.close()
            # la planche de vignettes de ce cas
            cells = "".join(f"<div style='display:inline-block;width:131px;margin:3px;vertical-align:top;font:10px Arial;text-align:center'><img src='data:image/png;base64,{b}' style='width:131px;border-radius:8px;outline:{'3px solid #E8352B' if flag else '1px solid #ccc'}'><div>{r}</div></div>" for r, b, flag in thumbs)
            board = ctx.new_page()
            board.set_viewport_size({"width": 1200, "height": 900})
            board.set_content(f"<html><body style='margin:10px;font-family:Arial'><h2 style='margin:4px'>Q03 · {label} · {len(thumbs)} pages</h2>{cells}</body></html>")
            board.wait_for_timeout(400)
            path = OUT / f"{len(done) + 1:02d}-q03-{key}.png"
            board.screenshot(path=str(path), full_page=True)
            done.append(f"{path.name} : Q03 : {label} — {len(thumbs)} pages, {sum(1 for t in thumbs if t[2])} à regarder (cadre rouge)")
            board.close()
        (OUT / "q03-releve.txt").write_text("\n".join(f"{a} · {b} · {c} · {d}" for a, b, c, d in report) or "rien de relevé", encoding="utf-8")
        done.append(f"q03-releve.txt : {len(report)} relevés")

    if want("q05"):
        # V11 (Q05) : mesurer avant d'optimiser. Pour chaque page : le temps jusqu'au premier contenu, les blocages du fil
        # JavaScript (tâches longues de plus de 50 ms) pendant les 8 premières secondes, et des images par seconde pendant
        # un geste (glisser d'un accueil à l'autre, défiler). Version web, sur le serveur : utile pour comparer avant/après,
        # pas pour la valeur exacte sur ton téléphone.
        PERF = """
        window.__lt = []; window.__fr = 0;
        try { new PerformanceObserver(l => l.getEntries().forEach(e => window.__lt.push(e.duration))).observe({type: 'longtask', buffered: true}); } catch (e) {}
        (function f(){ window.__fr++; requestAnimationFrame(f); })();
        """
        perf = browser.new_context(viewport={"width": 393, "height": 852}, device_scale_factor=1, is_mobile=True, has_touch=True, locale="fr-FR", timezone_id="Europe/Paris")
        perf.add_init_script(INIT + PERF)
        rows = []
        for r, ready in [("/dashboard", "dashboard-screen"), ("/settings", None), ("/carte", None), ("/itineraire", None), ("/horaires", None),
                         ("/widgets", None), ("/reglages/notifications", None), ("/reglages/transport", None), ("/reglages/style", None), ("/mon-ecran", None)]:
            pg = perf.new_page()
            t0 = time.time()
            pg.goto(f"{APP}{r}", wait_until="domcontentloaded", timeout=60000)
            try:
                if ready:
                    pg.get_by_test_id(ready).first.wait_for(timeout=30000)
                else:
                    pg.wait_for_function("() => document.body.innerText.trim().length > 40", timeout=30000)
                first = time.time() - t0
            except Exception:  # noqa: BLE001
                first = None
            pg.wait_for_timeout(8000)
            lt = pg.evaluate("() => window.__lt")
            fps = None
            try:  # un geste : défiler la page (ou glisser d'un accueil à l'autre sur l'accueil)
                f0 = pg.evaluate("() => window.__fr")
                t1 = time.time()
                pg.mouse.move(330, 600)
                pg.mouse.down()
                for k in range(30):
                    pg.mouse.move(330 - (k * 8 if r == "/dashboard" else 0), 600 - (0 if r == "/dashboard" else k * 12))
                    pg.wait_for_timeout(16)
                pg.mouse.up()
                pg.wait_for_timeout(600)
                fps = (pg.evaluate("() => window.__fr") - f0) / (time.time() - t1)
            except Exception:  # noqa: BLE001
                pass
            rows.append((r, first, len(lt), sum(lt), max(lt) if lt else 0, fps))
            pg.close()
        perf.close()
        html = "<html><body style='font-family:Arial;padding:16px;font-size:13px'><h2 style='margin:0 0 8px'>Q05 · mesures (web, serveur netcup)</h2><table style='border-collapse:collapse;width:100%'>"
        html += "<tr><th align=left>Page</th><th>1er contenu</th><th>Blocages</th><th>Total bloqué</th><th>Plus long</th><th>Images/s (geste)</th></tr>"
        for r, first, n, tot, mx, fps in rows:
            html += f"<tr style='border-top:1px solid #ddd'><td>{r}</td><td align=center>{'—' if first is None else f'{first:.1f} s'}</td><td align=center>{n}</td><td align=center>{tot:.0f} ms</td><td align=center style='color:{'#C2410C' if mx > 200 else '#111'}'>{mx:.0f} ms</td><td align=center>{'—' if fps is None else f'{fps:.0f}'}</td></tr>"
        html += "</table></body></html>"
        (OUT / "q05-mesures.txt").write_text("\n".join(f"{r}\t{first}\t{n}\t{tot:.0f}\t{mx:.0f}\t{fps}" for r, first, n, tot, mx, fps in rows), encoding="utf-8")
        res = ctx.new_page()
        res.set_content(html)
        res.wait_for_timeout(300)
        shot(res, "q05-mesures", "Q05 : temps d'affichage, blocages et images par seconde, page par page")
        res.close()

    if want("q06"):
        # V11 (Q06) : la carte gardée vivante. Depuis l'accueil, on ouvre la carte (comme avec le doigt), on revient, on la
        # rouvre : le second affichage doit être immédiat (pas de page de carte relancée).
        page = open_page(ctx, "/dashboard", 6000)
        page.mouse.click(234, 811)  # Mes transports
        page.wait_for_timeout(1200)

        def canvas_ready():
            for fr in page.frames:
                try:
                    if fr.evaluate("() => !!document.querySelector('.maplibregl-canvas')"):
                        return True
                except Exception:  # noqa: BLE001
                    pass
            return False

        def host_shown():
            try:
                return page.evaluate("() => { const h = document.querySelector('[data-testid=\"carte-host\"]'); return !!h && parseFloat(getComputedStyle(h).opacity) > 0.98; }")
            except Exception:  # noqa: BLE001
                return False

        times = []
        for k in (1, 2):
            t0 = time.time()
            if not tap(page, "phone-map", 300):
                break
            while time.time() - t0 < 40 and not (canvas_ready() and host_shown()):
                page.wait_for_timeout(50)
            times.append(time.time() - t0)
            page.wait_for_timeout(2500)
            shot(page, f"q06-carte-{k}", f"Q06 : carte ouverte ({'première' if k == 1 else 'deuxième'} fois) — prête en {times[-1]:.1f} s")
            page.go_back()
            page.wait_for_timeout(2500)
        done.append("q06 : ouverture de la carte " + " puis ".join(f"{x:.1f} s" for x in times))
        page.close()

    if want("v11h"):
        # V11 (D04 · P01 · P02 · P03 · P04) : un itinéraire entre deux adresses (serveur de test : trajets de démonstration)
        import urllib.parse as up
        a_ = json.dumps({"id": "2.34700;48.86060", "name": "Domicile", "icon": "house", "sub": "12 rue de Rivoli"})
        b_ = json.dumps({"id": "2.33540;48.87620", "name": "Salle de sport", "icon": "dumbbell", "sub": "12 rue des Abbesses"})
        page = open_page(ctx, f"/itineraire?from={up.quote(a_)}&to={up.quote(b_)}", 9000)
        shot(page, "v11h-itineraire", "D04 · P01 : « Départs de chez vous », un bloc par parcours avec « Même trajet à … », l’heure à la porte")
        if tap(page, "journey-card-0", 3500):
            scroll_all(page)
            shot(page, "v11h-itineraire-detail", "P03 · P04 : le détail, le plan B si la correspondance est serrée, « Vérifier mon retour »")
            if tap(page, "journey-return", 9000):
                shot(page, "v11h-itineraire-retour", "P04 : le dernier retour possible ce soir")
        page.close()

    if want("v11r"):
        # V11 (maquettes des réglages, « Maquettes des réglages — V11 ») : chaque page refaite, en haut puis en bas
        PAGES = [
            ("/settings", "reglages", "Réglages : Horaires et carte ; Apparence, Langue, Accessibilité ; Aide et infos", True),
            ("/reglages/apparence", "apparence", "Apparence : aperçu, Thème, Police, Couleur (pastilles sans nom), Icône de l’appli", True),
            ("/reglages/langue", "langue", "Langue : « Comme le téléphone » puis « Autres langues », un nom par ligne", False),
            ("/reglages/accessibilite", "accessibilite", "Accessibilité : cinq interrupteurs, sans exemple ni petites phrases", False),
            ("/reglages/donnees", "horaires-carte", "Horaires et carte : l’état des horaires, Aujourd’hui, puis la carte hors ligne", True),
            ("/reglages/apropos", "aide-infos", "Aide et infos : Mise à jour ; Aide, Signaler, Présentation ; Confidentialité, À propos", False),
            ("/reglages/confidentialite", "confidentialite", "Confidentialité : Envoyé à l’écran, Utilisé pour calculer, une valeur courte à droite", False),
            ("/reglages/ecran", "aspect", "Aspect de l’écran : l’aperçu puis six lignes", False),
            ("/reglages/police", "aspect-texte", "Aspect › Texte : les neuf polices en liste, la taille, les chiffres plus gras", True),
            ("/reglages/barre-info", "aspect-en-bas", "Aspect › En bas de l’écran : Perturbations, Prochain rendez-vous, Temps pour y aller", False),
            ("/reglages/ecran-nuit", "aspect-nuit", "Aspect › Nuit : Fond noir la nuit (heures de ce soir), Capteur de lumière", False),
            ("/reglages/ecran-veille", "aspect-veille", "Aspect › Veille : Écran allumé, Pause", False),
            ("/reglages/ecran-encre", "aspect-encre", "Aspect › Encre : Départs, Netteté", False),
            ("/reglages/objet", "objet", "L’objet : la carte d’état, Batterie, Code PIN, Le bouton, Programme à téléverser", False),
            ("/reglages/batterie", "objet-batterie", "L’objet › Batterie : niveau et autonomie, courbe, forme, affichage", True),
            ("/reglages/code", "objet-pin", "L’objet › Code PIN : les actions seules", False),
            ("/reglages/bouton", "objet-bouton", "L’objet › Le bouton : les gestes, puis pendant un réveil", False),
            ("/reglages/partage", "famille", "Famille et partage : Inviter, Rejoindre, les personnes, votre prénom", False),
            ("/reglages/partage-inviter", "famille-inviter", "Famille › Inviter : par e-mail, Envoyer le code, QR code sur l’objet", False),
            ("/reglages/partage-rejoindre", "famille-rejoindre", "Famille › Rejoindre : Scanner son QR code, ou son code", False),
        ]
        for route, name, note, long in PAGES:
            try:
                page = open_page(ctx, route, 3500)
                shot(page, f"v11r-{name}", note)
                if long:
                    scroll_all(page)
                    shot(page, f"v11r-{name}-bas", f"{note} (bas de la page)")
                page.close()
            except Exception as e:  # noqa: BLE001
                done.append(f"{route} impossible : {e}"[:200])

    if want("v11s"):
        # V11 suite, points 1 à 3 (PDF « OptiGo-V11-suite ») : Transport et ses lignes, Informations, Mes lieux, Style à six,
        # Sur mesure restylé ; puis Transport en style Gare
        def v11s(route, name, note, long=False, wait=3500):
            try:
                page = open_page(ctx, route, wait)
                shot(page, f"v11s-{name}", note)
                if long:
                    scroll_all(page)
                    shot(page, f"v11s-{name}-bas", f"{note} (bas de la page)")
                return page
            except Exception as e:  # noqa: BLE001
                done.append(f"{route} impossible : {e}"[:200])
                return None
        page = v11s("/reglages/transport", "transport", "Point 1 : Transport — Style, Lignes sur l’écran (pilule), Mes lignes dans l’ordre, Ajouter une ligne", True)
        if page:
            page.evaluate("() => document.querySelectorAll('div').forEach(d => { d.scrollTop = 0; })")
            if tap(page, "transport-count-2", 2500):
                shot(page, "v11s-transport-2-lignes", "Point 1 : deux lignes à l’écran — la deuxième sort de la réserve")
                scroll_all(page)
                shot(page, "v11s-transport-2-lignes-bas", "Point 1 : deux lignes, le bas : options et Informations › 4 sur 4")
                page.evaluate("() => document.querySelectorAll('div').forEach(d => { d.scrollTop = 0; })")
                tap(page, "transport-count-1", 1500)
            page.close()
        page = v11s("/reglages/informations", "informations", "Point 1 : la sous-page Informations, quatre interrupteurs")
        if page:
            page.close()
        page = v11s("/departs", "mes-lieux", "Point 1 : Mes lieux sans « Lignes sur l’écran », les départs suivis sans poignée", True)
        if page:
            page.close()
        page = v11s("/reglages/style", "style", "Point 2 : Style — six styles dessinés, un seul cadre, ✓ sur le choisi ; Magazine retiré")
        if page:
            page.close()
        page = v11s("/screen-editor", "sur-mesure", "Point 3 : Sur mesure — l’aperçu dans le cadre en noyer, sans « Décrivez une case », sans phrases d’aide", True, 5000)
        if page:
            page.close()
        # le style Gare : pas de lignes à régler
        try:
            page = open_page(ctx, "/reglages/style", 3000)
            tap(page, "style-gare", 2500)
            if page.locator("[data-testid='gare-sheet']").count():
                shot(page, "v11s-gare-choisir", "Point 4 (avant) : la feuille Choisir une gare, telle qu’aujourd’hui")
                first = page.locator("[data-testid^='gare-']:not([data-testid='gare-sheet']):not([data-testid='gare-search'])").first
                first.click(timeout=6000)
                page.wait_for_timeout(2000)
            page.close()
            page = v11s("/reglages/transport", "transport-gare", "Point 1 : Transport en style Gare — ni nombre ni liste de lignes, pas d’Informations")
            if page:
                page.close()
            page = open_page(ctx, "/reglages/style", 3000)
            shot(page, "v11s-style-gare", "Point 2 : Style avec Gare choisi — l’anneau et le ✓ sur Gare")
            tap(page, "style-epure", 2000)
            page.close()
        except Exception as e:  # noqa: BLE001
            done.append(f"style Gare impossible : {e}"[:200])

    if want("v11t"):
        # V11 suite, points 4 à 9 : la Gare (types de trains, voie, arrivées), Maison, les tuiles de Mon écran et de
        # Mes transports en trois tailles, le menu Changer et la feuille Minuteur
        def stored(key, val):
            return f'localStorage.setItem({json.dumps(key)}, {json.dumps(json.dumps(json.dumps(val)))});\n'
        tiles = browser.new_context(viewport={"width": 393, "height": 852}, device_scale_factor=2, is_mobile=True, has_touch=True,
                                    locale="fr-FR", timezone_id="Europe/Paris")
        tiles.add_init_script(INIT + stored("screen_tiles_v1", ["refresh", "timer", "weather", "birthday"])
                              + stored("screen_tiles_wide_v1", ["refresh"])
                              + stored("phone_shortcuts_v1", ["leave", "alerts", "lastmetro"])
                              + stored("phone_shortcuts_grand_v1", ["leave"]))
        def long_press(page, test_id):
            try:
                box = page.get_by_test_id(test_id).first.bounding_box()
                page.mouse.move(box["x"] + box["width"] / 2, box["y"] + box["height"] / 2)
                page.mouse.down()
                page.wait_for_timeout(900)
                page.mouse.up()
                page.wait_for_timeout(1200)
                return True
            except Exception as e:  # noqa: BLE001
                done.append(f"appui long {test_id} impossible : {e}"[:200])
                return False
        try:
            page = open_page(tiles, "/dashboard", 6000)
            scroll_end(page)
            shot(page, "v11t-mon-ecran-tuiles", "Points 6 à 8 : Mon écran — Rafraîchir en large, Minuteur, Météo, Anniversaire (Wi-Fi invités remplacé par Météo)")
            if long_press(page, "quick-timer"):
                shot(page, "v11t-mon-ecran-changer", "Point 7 : appui long — le menu Changer, la poignée pour agrandir")
                tap(page, "shortcut-menu-backdrop", 800)
            if tap(page, "quick-timer", 1500):
                shot(page, "v11t-minuteur", "Point 8 : la feuille Minuteur — 5 à 60 minutes, la fin s’affiche sur l’écran")
            page.close()
            page = open_page(tiles, "/dashboard", 6000)
            if tap(page, "home-tab-telephone", 2500):
                shot(page, "v11t-mes-transports", "Point 9 : Mes transports — Partir en grand, Alertes, Dernier métro")
                if long_press(page, "phone-alerts"):
                    shot(page, "v11t-mes-transports-changer", "Point 9 : appui long — Changer, et la poignée pour agrandir")
                    tap(page, "shortcut-menu-backdrop", 800)
            page.close()
        except Exception as e:  # noqa: BLE001
            done.append(f"tuiles impossible : {e}"[:200])
        tiles.close()
        page = open_page(ctx, "/screen-editor?screen=home", 5000)
        shot(page, "v11t-maison", "Point 5 : Maison — la séparation change dans l’aperçu à l’instant")
        page.close()
        try:
            page = open_page(ctx, "/reglages/style", 3000)
            tap(page, "style-gare", 2500)
            if page.locator("[data-testid='gare-sheet']").count():
                shot(page, "v11t-gare-choisir", "Point 4 : Choisir une gare — chaque gare avec ses trains (TGV, TER, RER…)")
                try:
                    page.get_by_test_id("gare-search").first.fill("Lyon")
                    page.wait_for_timeout(3000)
                    shot(page, "v11t-gare-recherche", "Point 4 : recherche « Lyon » — toutes les gares, dès deux lettres")
                except Exception as e:  # noqa: BLE001
                    done.append(f"recherche gare impossible : {e}"[:200])
                page.get_by_text("Paris Gare de Lyon", exact=True).first.click(timeout=8000)
                page.wait_for_timeout(2500)
            page.close()
            page = open_page(ctx, "/reglages/transport", 7000)
            shot(page, "v11t-gare-departs", "Point 4 : Gare — départs avec la voie (Gares & Connexions)")
            if tap(page, "transport-gare-board-arrivees", 6000):
                shot(page, "v11t-gare-arrivees", "Point 4 : Gare — arrivées, la provenance et la voie")
            page.close()
            page = open_page(ctx, "/dashboard", 6000)
            shot(page, "v11t-gare-apercu", "Point 4 : Mon écran — l’aperçu prend la gare tout de suite")
            page.close()
            page = open_page(ctx, "/reglages/style", 3000)
            tap(page, "style-epure", 2000)
            page.close()
        except Exception as e:  # noqa: BLE001
            done.append(f"gare impossible : {e}"[:200])

    if want("v11u"):
        # V11 suite, points 10 à 14 : le widget qui suit la phrase, le menu des écrans, les Nouveautés, le tutoriel en 6
        page = open_page(ctx, "/widgets?tab=creer", 5000)
        try:
            page.get_by_test_id("widget-creer-texte").first.fill("mon métro du matin et la météo, en grand sur fond noir")
            page.wait_for_timeout(3500)
            shot(page, "v11u-widget", "Point 10 : « en grand sur fond noir » — les pastilles En grand et Fond noir, l’aperçu suit la phrase")
            page.get_by_test_id("widget-creer-texte").first.fill("le 4 et la météo")
            page.wait_for_timeout(3000)
            shot(page, "v11u-widget-normal", "Point 10 : la même phrase sans « en grand » ni « fond noir » — l’aperçu revient")
        except Exception as e:  # noqa: BLE001
            done.append(f"widget impossible : {e}"[:200])
        page.close()
        page = open_page(ctx, "/dashboard", 6000)
        if tap(page, "home-tab-ecran", 1500) and tap(page, "screen-title", 1500):
            shot(page, "v11u-menu-ecrans", "Point 11 : le menu du titre — les écrans, leur code, « le dernier ouvert »")
        page.close()
        page = open_page(ctx, "/reglages/nouveautes", 4000)
        shot(page, "v11u-nouveautes", "Point 13 : Nouveautés — Les raccourcis à leur place")
        scroll_all(page)
        shot(page, "v11u-nouveautes-bas", "Point 13 : Toutes les gares, avec la voie ; Et aussi")
        page.close()
        tour = browser.new_context(viewport={"width": 393, "height": 852}, device_scale_factor=2, is_mobile=True, has_touch=True, locale="fr-FR", timezone_id="Europe/Paris")
        tour.add_init_script(INIT.replace('localStorage.setItem("tutorial_seen", "\\"1\\"");', ""))
        tour.add_init_script('localStorage.removeItem("tutorial_seen");')
        page = open_page(tour, "/dashboard", 7000)
        for k in range(1, 7):
            page.wait_for_timeout(1600)
            shot(page, f"v11u-tuto-{k}", f"Point 14 : présentation, étape {k} sur 6")
            if k < 6 and not tap(page, "home-tour-next", 600):
                break
        page.close()
        tour.close()

    if want("v11v"):
        # V11 suite, point 15 : la carte — la barre du haut (l'heure, « Temps réel »), le panneau du haut, le bouton 3D,
        # « Sous la ville » (la carte web du banc ne dessine pas les rames : elles se voient sur le téléphone)
        page = open_page(ctx, "/carte", 12000)
        shot(page, "v11v-carte", "Point 15 : la carte — en haut l'heure à la seconde et « Temps réel », à droite Calques, 3D, Ma position")
        if tap(page, "map-clock", 1500):
            shot(page, "v11v-panneau", "Point 15 : le panneau du haut — chercher, info trafic, lignes affichées, Vélib’, Sous la ville")
            if tap(page, "map-deep-open", 2500):
                shot(page, "v11v-sous-la-ville", "Point 15 : Sous la ville — la profondeur de la rue à −26 m, « Cacher les rues »")
                tap(page, "deep-close", 1500)
        if tap(page, "map-3d", 2500):
            shot(page, "v11v-carte-3d", "Point 15 : le bouton 3D devient « 2D »")
        page.close()

    if want("v11s8"):
        # V11 suite, points 8, 9 et 11 : le bandeau à la couleur de la ligne en tête, « Créer » un widget avec une ligne
        # qu'on ne suit pas, et un bloc de « Personnaliser cette page » tenu au-delà du bas de la liste
        page = open_page(ctx, "/dashboard", 6000)
        tap(page, "home-tab-ecran", 1500)
        shot(page, "s8-1-bandeau", "Point 8 : le bandeau, le dégradé et l’onglet choisi à la couleur de la ligne en tête (la 4)")
        if tap(page, "home-tab-telephone", 2000) and tap(page, "phone-customize", 2000):
            try:
                hs = page.locator('[data-testid^="drag-"]')
                b = hs.first.bounding_box()
                x0, y0 = b["x"] + b["width"] / 2, b["y"] + b["height"] / 2
                page.mouse.move(x0, y0)
                page.mouse.down()
                for i in range(1, 21):
                    page.mouse.move(x0, y0 + 30 * i)
                    page.wait_for_timeout(30)
                page.wait_for_timeout(500)
                shot(page, "s11-bloc-tenu-bas", "Point 11 : un bloc tiré bien au-delà du bas : il reste dans la liste (petit rebond au bord)")
                page.mouse.up()
                page.wait_for_timeout(900)
            except Exception as e:  # noqa: BLE001
                done.append(f"bloc impossible : {e}"[:200])
        page.close()
        page = open_page(ctx, "/widgets?tab=creer", 5000)
        try:
            page.get_by_test_id("widget-creer-texte").first.fill("RER A Cergy et la météo")
            page.wait_for_timeout(7000)
        except Exception as e:  # noqa: BLE001
            done.append(f"phrase impossible : {e}"[:200])
        shot(page, "s9-creer-rer-a", "Point 9 : « RER A Cergy » n’est pas dans vos lignes : les gares de tout le réseau, on choisit ; le bouton reste gris")
        page.close()

    if want("v11s4"):
        # V11 suite n°2, point 6 (maquette « 8-carte-cote ») : la carte sans bande en bas — la barre en haut, la colonne
        # Calques / Lignes / 3D / Position, les bulles Calques et Lignes, une ligne suivie dans la barre du haut
        page = open_page(ctx, "/carte", 12000)
        shot(page, "s4-1-carte-repos", "Point 6 : au repos — la barre en haut, la colonne à droite, rien en bas")
        if tap(page, "map-layers", 1500):
            shot(page, "s4-2-calques", "Point 6 : Calques — les modes, Rames en direct, Vélib’, Sous la ville, le type de carte, le détail")
            tap(page, "map-mode-bus", 1200)
            shot(page, "s4-2b-sans-bus", "Point 6 : Bus éteint")
            tap(page, "map-mode-bus", 800)
            tap(page, "map-layers", 900)
        if tap(page, "map-lines-btn", 2000):
            shot(page, "s4-3-lignes", "Point 6 : Lignes — une pastille par ligne d’ici")
            try:
                page.locator('[data-testid^="map-line-"]').first.click(timeout=5000)
                page.wait_for_timeout(1200)
                shot(page, "s4-4-ligne-cachee", "Point 6 : un toucher — la ligne cachée (pastille pâle)")
            except Exception as e:  # noqa: BLE001
                done.append(f"pastille impossible : {e}"[:200])
            tap(page, "map-lines-all", 1000)
            try:
                page.locator('[data-testid^="map-line-"]').first.click(delay=700, timeout=5000)
                page.wait_for_timeout(2500)
                shot(page, "s4-5-ligne-suivie", "Point 6 : appui long — la ligne suivie dans la barre du haut")
                if tap(page, "map-follow-bar", 1200):
                    shot(page, "s4-6-prochaines", "Point 6 : on touche la barre — les prochaines rames")
            except Exception as e:  # noqa: BLE001
                done.append(f"ligne suivie impossible : {e}"[:200])
        page.close()

    if want("v11s6"):
        # V11 suite, point 6 : Fiches horaires — la recherche en haut, « Cergy », puis la gare et ses lignes
        page = open_page(ctx, "/horaires", 5000)
        shot(page, "s6-1-fiches", "Point 6 : Fiches horaires, la recherche en haut ; « Choisir sur la carte » en bas")
        try:
            page.get_by_test_id("timetable-search").first.fill("Cergy")
            page.wait_for_timeout(6000)
        except Exception as e:  # noqa: BLE001
            done.append(f"recherche impossible : {e}"[:200])
        shot(page, "s6-2-cergy", "Point 6 : on écrit « Cergy » : les gares et les stations, leurs lignes")
        try:
            page.locator('[data-testid^="timetable-result-"]').first.click(timeout=8000)
            page.wait_for_timeout(6000)
            shot(page, "s6-3-gare", "Point 6 : la gare choisie — « Quelle ligne ? », chaque ligne avec ses directions")
            page.locator('[data-testid^="station-line-"]').first.click(timeout=8000)
            page.wait_for_timeout(6000)
            shot(page, "s6-4-fiche", "Point 6 : la fiche horaire de la ligne")
        except Exception as e:  # noqa: BLE001
            done.append(f"résultat impossible : {e}"[:200])
        page.close()

    if want("v121"):
        # V12.1 (bêta) : Mes lieux refait (plan de ligne en fondu), Ajouter un lieu, la page d'un lieu, Nom et icône,
        # l'aperçu qui s'allume en orange (Informations, Séparation), le compte refait (simulé : un compte confirmé),
        # l'accueil (16 points au-dessus de la pilule)
        ACC = {"email": "malo@exemple.fr", "name": "Malo", "devices": [{"id": "CAPT01", "name": "Salon"}], "shared": [{"id": "FAM001", "name": "Chez mamie", "by": "Léa"}],
               "prefs": {}, "birthday": {"day": 12, "month": 3, "year": None}, "city": "Paris", "email_verified": True, "mail_ready": True,
               "auto_backup": True, "backup_at": "2026-12-02T03:00:00Z", "color": "#5856D6"}

        # le banc n'a pas de lieux : on lui en prête trois (Domicile avec la ligne principale, une salle de sport avec la
        # 1re ligne en plus, une maison de vacances en emoji), sans rien écrire sur le serveur
        PLACES = [{"id": "home", "name": "Domicile", "icon": "house", "address": {"label": "12 rue Berger", "city": "Paris", "lat": 48.8619, "lon": 2.3455}},
                  {"id": "pgym", "name": "Salle de sport", "icon": "dumbbell", "color": "#30B0C7", "address": {"label": "Rue de Rivoli", "city": "Paris", "lat": 48.8566, "lon": 2.3522}},
                  {"id": "pvac", "name": "Maison de vacances", "icon": "emoji:🏖️", "address": {"label": "Nice", "city": "Nice", "lat": 43.7, "lon": 7.27}}]

        def with_places121(r, *_):
            if r.request.method not in ("GET", "POST"):  # l'appli lit son écran par un POST /devices/<code>
                return r.continue_()
            resp = r.fetch()
            try:
                d = resp.json()
                d["places"] = PLACES
                hp = (d.get("profiles") or {}).get("home") or {}
                hp["place_id"] = "home"
                for i, x in enumerate(hp.get("extras") or []):
                    x["place_id"] = "pgym" if i == 0 else "home"
                return r.fulfill(response=resp, body=json.dumps(d))
            except Exception:  # noqa: BLE001
                return r.fulfill(response=resp)

        def v121(route, name, note, wait=5000, after=None, bas=False, account=False):
            try:
                page = ctx.new_page()
                page.route(re.compile(rf".*/devices/{CODE}(\?.*)?$"), with_places121)
                if account:
                    page.add_init_script('localStorage.setItem("account_token_b", JSON.stringify("tok-captures"));')
                    page.route("**/api/account", lambda r, *_: r.fulfill(status=200, content_type="application/json", body=json.dumps(ACC)))
                page.goto(f"{APP}{route}", wait_until="load", timeout=90000)
                page.wait_for_timeout(wait)
                if after:
                    after(page)
                shot(page, name, note)
                if bas:
                    scroll_all(page)
                    shot(page, name + "-bas", note + " (bas)")
                page.close()
            except Exception as e:  # noqa: BLE001
                done.append(f"{route} impossible : {e}"[:200])
        v121("/departs", "v121-lieux", "Mes lieux : une carte par lieu, le plan de ligne en fondu, un seul +", wait=7000, bas=True)
        v121("/departs", "v121-ajouter", "Ajouter un lieu : son type en un toucher", after=lambda pg: tap(pg, "place-new", 1500))
        v121("/departs", "v121-ajouter-autre", "Ajouter un lieu › Autre : le nom", after=lambda pg: (tap(pg, "place-new", 1500), tap(pg, "new-place-kind-star", 900)))
        v121("/lieu?id=home", "v121-lieu", "La page du lieu : la vraie carte en grand, le cercle de marche, le fondu, le nom dessus", wait=14000, bas=True)
        v121("/lieu?id=home", "v121-icone", "Nom et icône : les 16 icônes par familles", after=lambda pg: tap(pg, "place-edit", 1500))
        v121("/lieu?id=home", "v121-icone-plus", "Nom et icône (bas) : la couleur, devinée, emoji, initiale",
             after=lambda pg: (tap(pg, "place-edit", 1500), pg.mouse.move(196, 600), [pg.mouse.wheel(0, 900) for _ in range(6)], pg.wait_for_timeout(900)))
        v121("/reglages/informations", "v121-informations", "Informations : l'aperçu en haut ; « Temps de marche » touché s'allume en orange",
             after=lambda pg: (tap(pg, "toggle-walking", 700), tap(pg, "toggle-walking", 500)))
        v121("/reglages/separations", "v121-separation", "Séparation : l'aperçu en haut, le choix s'allume en orange", after=lambda pg: tap(pg, "separations-cadre", 600))
        v121("/reglages/compte", "v121-compte", "Le compte refait : toi en haut, Mes écrans, Moi, Sauvegarde, Sécurité", account=True, bas=True)
        v121("/reglages/compte?vue=securite", "v121-securite", "Compte › Mot de passe et appareils", account=True)
        v121("/reglages/apparence", "v121-apparence", "Apparence : la couleur du profil est ici maintenant", account=True, bas=True)
        v121("/dashboard", "v121-accueil", "Accueil : la page s'arrête 16 points au-dessus de la pilule", wait=6000, after=lambda pg: scroll_end(pg))
    if want("v12a"):
        # V12 (ce soir) : À propos (les lignes, sans icônes), Aide (Signaler + questions), Réglages (une seule ligne À
        # propos), Programme bêta, Labo › Mes testeurs. Le vrai serveur n'est jamais touché pour la bêta : l'état est
        # simulé (sinon le navigateur du banc deviendrait l'organisateur à la place du téléphone de Malo)
        TESTERS = [{"name": "Malo", "device": "a1", "version": "12", "seen": "2026-12-02T07:00:00Z"},
                   {"name": "Léa", "device": "b2", "version": "12", "seen": "2026-12-01T21:00:00Z"},
                   {"name": "Hugo", "device": "c3", "version": "11", "seen": "2026-11-29T18:00:00Z"}]
        LATEST = {"label": "12.1 bêta", "name": "x", "created_at": "2026-12-02T06:00:00Z",
                  "notes": ["Carte plus fluide", "Nouvelle feuille « Changer »"]}
        STATES = {
            "libre": {"member": False, "token": None, "admin": False, "claimable": True},
            "testeur": {"member": True, "token": "tok-captures-quai", "admin": True, "claimable": False,
                        "code": "QUAI-7K2P", "testers": TESTERS, "latest": LATEST},
        }

        def v12(route, name, note, state="libre", wait=5000, after=None, bas=False):
            try:
                page = ctx.new_page()
                body = json.dumps(STATES[state])
                # Playwright donne (route, requête) : la réponse simulée est figée ici, pas en paramètre par défaut
                page.route("**/api/beta/**", lambda r, *_: r.fulfill(status=200, content_type="application/json", body=body))
                page.goto(f"{APP}{route}", wait_until="load", timeout=90000)
                page.wait_for_timeout(wait)
                if after:
                    after(page)
                shot(page, name, note)
                if bas:
                    scroll_all(page)
                    shot(page, name + "-bas", note + " (bas)")
                page.close()
            except Exception as e:  # noqa: BLE001
                done.append(f"{route} impossible : {e}"[:200])
        v12("/reglages/apropos", "v12a-apropos", "À propos : OptiGo Quai sur les lignes, sans icônes", bas=True)
        v12("/settings", "v12a-reglages", "Réglages : une seule ligne À propos tout en bas", bas=True)
        v12("/reglages/aide", "v12a-aide", "Aide : Signaler un souci, puis les questions (la 1re ouverte)", after=lambda pg: tap(pg, "help-faq-0", 1200))
        v12("/reglages/beta", "v12a-beta-code", "Programme bêta : le code d’invitation")
        v12("/reglages/beta-testeurs", "v12a-testeurs-libre", "Labo › Mes testeurs : personne n’organise encore")
        v12("/reglages/beta", "v12a-beta-testeur", "Programme bêta, testeur : BÊTA, l’avis, revenir", state="testeur", bas=True)
        v12("/reglages/beta-testeurs", "v12a-testeurs", "Mes testeurs : le code, les testeurs, la bêta en cours", state="testeur", bas=True)
        v12("/reglages/apropos", "v12a-apropos-beta", "À propos d’un testeur : la pastille BÊTA", state="testeur")
    if want("v12base"):
        # V12 (maquettes) : les vrais écrans d'aujourd'hui, à reprendre dans les maquettes — Réglages, Aide et infos, Aide,
        # À propos, Compte, Informations, Mon écran tout en bas (l'écart avant la pilule), la feuille « Changer »
        for route, name, note in (("/settings", "v12-reglages", "Réglages"), ("/reglages/apropos", "v12-aide-et-infos", "Aide et infos"),
                                  ("/reglages/aide", "v12-aide", "Aide"), ("/reglages/apropos", "v12-apropos", "À propos"),
                                  ("/reglages/compte", "v12-compte", "Compte"), ("/reglages/informations", "v12-informations", "Informations"),
                                  ("/reglages/icone", "v12-icone", "Icône"), ("/reglages/labo", "v12-labo", "Labo")):
            try:
                page = open_page(ctx, route, 5000)
                shot(page, name, note)
                page.mouse.move(196, 500)
                for _ in range(6):
                    page.mouse.wheel(0, 700)
                    page.wait_for_timeout(150)
                page.wait_for_timeout(600)
                shot(page, name + "-bas", note + " (bas de la page)")
                page.close()
            except Exception as e:  # noqa: BLE001
                done.append(f"{route} impossible : {e}"[:200])
        try:
            def stored12(key, val):
                return f'localStorage.setItem({json.dumps(key)}, {json.dumps(json.dumps(json.dumps(val)))});\n'
            c12 = browser.new_context(viewport={"width": 393, "height": 852}, device_scale_factor=2, is_mobile=True, has_touch=True,
                                      locale="fr-FR", timezone_id="Europe/Paris")
            c12.add_init_script(INIT + stored12("screen_tiles_v1", ["message", "drawing", "alarm", "dark", "pause", "birthday"])
                                + stored12("phone_shortcuts_v1", ["timetables", "alerts", "map"]) + stored12("phone_shortcuts_grand_v1", ["map"]))
            page = open_page(c12, "/dashboard", 6000)
            scroll_end(page)
            shot(page, "v12-mon-ecran-bas", "Mon écran tout en bas : l'écart avant la pilule")
            box = page.get_by_test_id("quick-pause").first.bounding_box()
            if box:
                page.mouse.move(box["x"] + box["width"] / 2, box["y"] + box["height"] / 2)
                page.mouse.down()
                page.wait_for_timeout(900)
                page.mouse.up()
                page.wait_for_timeout(1200)
                if tap(page, "shortcut-menu-change", 1500):
                    shot(page, "v12-changer", "La feuille « Changer » d'un raccourci de Mon écran")
            page.close()
            page = open_page(c12, "/dashboard", 5000)
            if tap(page, "home-tab-telephone", 6000):
                shot(page, "v12-mes-transports", "Mes transports : le raccourci Carte en grand")
            page.close()
        except Exception as e:  # noqa: BLE001
            done.append(f"v12 Mon écran impossible : {e}"[:200])
    if want("v11tr"):
        # V11 (PDF suite n°2, point 8) : la page Transport comme les réglages d'iOS — Sur l'écran (« − » rouge) et En réserve
        # (« + » vert), la poignée à droite, « Ajouter une ligne » qui ouvre sa feuille sur place
        try:
            page = open_page(ctx, "/reglages/transport", 7000)
            page.evaluate("() => document.querySelectorAll('[data-testid^=\"tline-\"]')[0]?.scrollIntoView({block: 'center'})")
            page.wait_for_timeout(700)
            shot(page, "v11tr-transport", "Point 8 : Sur l’écran · N sur 4, En réserve, Ajouter une ligne")
            up = page.locator('[data-testid^="tline-up-"]')
            if up.count():
                up.first.click()
                page.wait_for_timeout(1800)
                shot(page, "v11tr-transport-plus", "Point 8 : « + » vert : la ligne monte sur l’écran (2 sur 4)")
                down = page.locator('[data-testid^="tline-down-"]')
                if down.count() > 1:
                    down.last.click()
                    page.wait_for_timeout(1800)
                    shot(page, "v11tr-transport-moins", "Point 8 : « − » rouge : elle redescend dans la réserve")
            page.get_by_test_id("transport-add-line").first.click()
            page.wait_for_timeout(3500)
            shot(page, "v11tr-ajouter", "Point 8 : Ajouter une ligne — la recherche, les stations proches, Choisir sur la carte")
            st = page.get_by_test_id("add-line-st-0")
            if st.count():
                st.first.click()
                page.wait_for_timeout(3000)
                shot(page, "v11tr-ajouter-sens", "Point 8 : la ligne et le sens, puis « Ajouter à l’écran »")
            page.close()
        except Exception as e:  # noqa: BLE001
            done.append(f"v11tr impossible : {e}"[:200])
    if want("v11n2"):
        # V11 suite n°2 (planches A à G) : les raccourcis comme HyperOS 3 — l'appui long (soulevé, flou), on bouge pour
        # déplacer ou on lâche pour le menu en verre et l'arc ; la taille (arc, − et +) ; plus de place ; Changer,
        # Retirer et Annuler ; Modifier l'accueil et Ajouter ; puis Mon écran
        def center(page, test_id: str):
            try:
                b = page.get_by_test_id(test_id).first.bounding_box()
                return {"x": b["x"] + b["width"] / 2, "y": b["y"] + b["height"] / 2} if b else None
            except Exception:  # noqa: BLE001
                return None

        def corner(page, test_id: str):
            try:
                b = page.get_by_test_id(test_id).first.bounding_box()
                return {"x": b["x"] + b["width"] / 2, "y": b["y"] + b["height"] / 2} if b else None
            except Exception:  # noqa: BLE001
                return None

        def hold(page, test_id: str, name: str = "", note: str = "", ms: int = 700, release: bool = True):
            c = center(page, test_id)
            if not c:
                done.append(f"{test_id} introuvable")
                return None
            page.mouse.move(c["x"], c["y"])
            page.mouse.down()
            page.wait_for_timeout(ms)
            if name:
                shot(page, name, note)
            if release:
                page.mouse.up()
                page.wait_for_timeout(500)
            return c

        def move(page, a: dict, dx: float, dy: float, steps: int = 14):
            for i in range(1, steps + 1):
                page.mouse.move(a["x"] + dx * i / steps, a["y"] + dy * i / steps)
                page.wait_for_timeout(35)
            page.wait_for_timeout(450)

        def pull(page, a: dict, dx: float, dy: float, name: str, note: str, after: str = "", after_note: str = ""):
            page.mouse.move(a["x"], a["y"])
            page.mouse.down()
            page.wait_for_timeout(120)
            move(page, a, dx, dy)
            shot(page, name, note)
            page.mouse.up()
            page.wait_for_timeout(700)
            if after:
                shot(page, after, after_note)

        page = open_page(ctx, "/dashboard", 6000)
        if tap(page, "home-tab-telephone", 2500):
            try:
                page.get_by_test_id("phone-shortcuts").first.scroll_into_view_if_needed()
            except Exception:  # noqa: BLE001
                pass
            page.wait_for_timeout(500)
            shot(page, "n2-a1-repos", "A1 : au repos — 4 petits, aucun bouton en plus")
            # A2 → A3 : appui, puis lâché sans bouger
            hold(page, "phone-leave", "n2-a2-appui", "A2 : appui 0,4 s — soulevé, l'accueil flou")
            shot(page, "n2-a3-menu", "A3 : lâché sans bouger — le menu en verre (Changer, Modifier l'accueil, Retirer) et l'arc")
            # C : l'arc tiré à droite → large, puis vers le bas → grand ; − et +
            a = corner(page, "tile-arc")
            if a:
                pull(page, a, 80, 0, "n2-c2-tirer-large", "C2 : on tire l'arc à droite — large, les autres se rangent",
                     "n2-c3-large", "C3 : lâché — large ; l'arc et la pastille « Large · 2 places » restent")
                a = corner(page, "tile-arc")
                if a:
                    pull(page, a, 0, 90, "n2-c4-tirer-grand", "C4 : vers le bas — grand (4 places)", "n2-c5-grand", "C5 : grand ; − et + au-dessus")
                if tap(page, "tile-size-minus", 900):
                    shot(page, "n2-c6-moins", "C6 : « − » — une taille de moins")
                tap(page, "tile-size-minus", 900)
            tap(page, "tile-focus-backdrop", 700)
            shot(page, "n2-a5-ferme", "A5 : toucher à côté — tout se ferme")
            # B : appui, puis on bouge sans lâcher
            a = hold(page, "phone-leave", ms=650, release=False)
            b = center(page, "phone-map")
            if a and b:
                move(page, a, (b["x"] - a["x"]) * 0.6, 4)
                shot(page, "n2-b2-glisser", "B2 : on bouge sans lâcher — le flou part, les autres se poussent, la place en pointillé")
                move(page, {"x": a["x"] + (b["x"] - a["x"]) * 0.6, "y": a["y"] + 4}, (b["x"] - a["x"]) * 0.4, 0)
                shot(page, "n2-b3-plus-loin", "B3 : plus loin — la place se décale")
            page.mouse.up()
            page.wait_for_timeout(900)
            shot(page, "n2-b4-pose", "B4 : lâché — posé à sa nouvelle place")
            # E : Changer, puis Retirer et Annuler
            hold(page, "phone-alerts")
            if tap(page, "shortcut-menu-change", 1200):
                shot(page, "n2-e2-changer", "E2 : Changer — tous les raccourcis, ceux déjà là grisés")
                if tap(page, "shortcut-picker-weather", 1200):
                    shot(page, "n2-e3-change", "E3 : Météo à la même place, à la même taille")
            hold(page, "phone-weather")
            if tap(page, "shortcut-menu-remove", 900):
                shot(page, "n2-e5-retire", "E5 : Retirer — les autres ferment le trou ; « Annuler » 5 s")
                if tap(page, "home-toast-undo", 900):
                    shot(page, "n2-e6-annule", "E5 bis : Annuler — il revient")
            # F : Modifier l'accueil, + , ajouter, OK
            hold(page, "phone-timetables")
            if tap(page, "shortcut-menu-edit", 1200):
                shot(page, "n2-f2-modifier", "F2 : Modifier l'accueil — cadres, « − », « + » dans les places libres, OK")
                if tap(page, "phone-shortcuts-add", 1200):
                    shot(page, "n2-f3-ajouter", "F3 : « + » — le raccourci et sa taille")
                    tap(page, "shortcut-picker-velib", 500)
                    if tap(page, "shortcut-picker-add", 1200):
                        shot(page, "n2-f4-ajoute", "F4 : ajouté dans la 1re place libre")
                ks = page.evaluate("() => [...document.querySelectorAll('[data-testid^=\"phone-shortcuts-edit-\"]')].map(e => e.dataset.testid.slice(20))")
                if len(ks) > 2:
                    a, b = center(page, f"phone-shortcuts-edit-{ks[0]}"), center(page, f"phone-shortcuts-edit-{ks[2]}")
                    if a and b:
                        pull(page, a, b["x"] - a["x"], b["y"] - a["y"], "n2-f5-glisser", "F : en modification, on glisse directement", "n2-f5b-pose", "F : posé")
                if tap(page, "tiles-done", 1200):
                    shot(page, "n2-f6-ok", "F6 : OK — de retour au repos")
        page.close()
        # D : 8 sur 8, agrandir ne tient pas
        c2 = browser.new_context(viewport={"width": 393, "height": 852}, device_scale_factor=2, is_mobile=True, has_touch=True, locale="fr-FR", timezone_id="Europe/Paris")
        c2.add_init_script(INIT)
        c2.add_init_script("localStorage.setItem('home_page', JSON.stringify('1'));")
        eight = ["timetables", "map", "leave", "alerts", "weather", "lastmetro", "velib", "home"]
        c2.add_init_script(f"localStorage.setItem('phone_shortcuts_v1', {json.dumps(json.dumps(json.dumps(eight)))});")
        c2.add_init_script("localStorage.setItem('phone_shortcuts_wide_v1', JSON.stringify('[]')); localStorage.setItem('phone_shortcuts_grand_v1', JSON.stringify('[]'));")
        pg = open_page(c2, "/dashboard", 6500)
        try:
            pg.get_by_test_id("phone-shortcuts").first.scroll_into_view_if_needed()
        except Exception:  # noqa: BLE001
            pass
        pg.wait_for_timeout(500)
        shot(pg, "n2-d0-huit", "D : 8 raccourcis sur 2 rangées")
        hold(pg, "phone-leave")
        a = corner(pg, "tile-arc")
        if a:
            pull(pg, a, 80, 0, "n2-d2-plus-de-place", "D2 : on tire quand même — aperçu rouge, « Plus de place : retirez-en un »", "n2-d3-rien", "D3 : lâché — rien n'a bougé, rien n'est retiré")
        pg.close()
        c2.close()
        # G : Mon écran
        page = open_page(ctx, "/dashboard", 6000)
        if tap(page, "home-tab-ecran", 2000):
            scroll_end(page)
            shot(page, "n2-g1-repos", "G1 : Mon écran au repos — Message, Dessin, Réveil, Fond noir ; pas d'« Ajouter »")
            hold(page, "quick-message", "n2-g2-appui", "G2 : appui long — soulevé, flou")
            shot(page, "n2-g2b-menu", "G2 : le menu et l'arc")
            a = corner(page, "tile-arc")
            if a:
                pull(page, a, 150, 0, "n2-g3-tirer", "G3 : on tire l'arc — toute la ligne", "n2-g4-large", "G4 : large ; les autres se rangent dessous")
            tap(page, "tile-focus-backdrop", 600)
            hold(page, "quick-drawing")
            if tap(page, "shortcut-menu-edit", 1200):
                scroll_end(page)
                shot(page, "n2-g5-modifier", "G5 : Modifier l'accueil — « − », « Ajouter », OK")
                if tap(page, "screen-tiles-add", 1200):
                    shot(page, "n2-g6-ajouter", "G6 : Ajouter — la liste, ceux déjà là grisés, Petit ou Large")
                    page.keyboard.press("Escape")
                    page.wait_for_timeout(700)
                tap(page, "tiles-done", 900)
        page.close()

    if want("v12i"):
        # V12 (point 7) : Réglages › Apparence › Icône, comme les maquettes du PDF V12 (pages 8 et 9) — Classique (Quai,
        # Bleu), Signature (Quai, Jaune), en sombre aussi ; et l'ouverture de l'appli avec une icône Signature
        def icone(name, note, style, color, theme=None):
            try:
                c2 = browser.new_context(viewport={"width": 393, "height": 852}, device_scale_factor=2, is_mobile=True, has_touch=True,
                                         locale="fr-FR", timezone_id="Europe/Paris")
                c2.add_init_script(INIT + (f'localStorage.setItem("theme_pref", {json.dumps(json.dumps(theme))});\n' if theme else ""))
                page = c2.new_page()
                page.goto(f"{APP}/reglages/icone", wait_until="load", timeout=90000)
                page.wait_for_timeout(4500)
                tap(page, f"icon-style-{style}", 700)
                tap(page, "icon-quai", 500)
                tap(page, f"icon-color-{color}", 900)
                shot(page, name, note)
                scroll_all(page)
                shot(page, name + "-bas", note + " (bas)")
                c2.close()
            except Exception as e:  # noqa: BLE001
                done.append(f"icône {name} impossible : {e}"[:200])
        icone("v12i-icone-classique", "Apparence › Icône : Classique, Quai bleu", "classique", "bleu")
        icone("v12i-icone-signature", "Apparence › Icône : Signature, Quai jaune", "signature", "jaune")
        icone("v12i-icone-sombre", "Apparence › Icône en sombre : Signature, Quai violet", "signature", "violet", theme="dark")
    if want("v12b"):
        # V12 (la mise à jour, PDF V12) : l'écran Gare (B4), Apparence et ses sous-pages (28), Mes lieux (29), la fiche
        # de ligne (30), Compte et « Moi » (32)
        ACCB = {"email": "matthew@exemple.fr", "name": "Matthew", "devices": [{"id": "CAPT01", "name": "Salon"}], "shared": [],
                "prefs": {}, "birthday": {"day": 16, "month": 8, "year": None}, "city": "Paris", "email_verified": True, "mail_ready": True,
                "auto_backup": True, "backup_at": "2026-12-05T03:00:00Z", "color": "#0A84FF"}
        PLB = [{"id": "home", "name": "Domicile", "icon": "house", "address": {"label": "12 rue des Abbesses", "city": "Paris", "lat": 48.8845, "lon": 2.3387}}]

        def with_placesb(r, *_):
            if r.request.method not in ("GET", "POST"):
                return r.continue_()
            resp = r.fetch()
            try:
                d = resp.json()
                d["places"] = PLB
                hp = (d.get("profiles") or {}).get("home") or {}
                hp["place_id"] = "home"
                for x in hp.get("extras") or []:
                    x["place_id"] = "home"
                return r.fulfill(response=resp, body=json.dumps(d))
            except Exception:  # noqa: BLE001
                return r.fulfill(response=resp)

        def v12b(route, name, note, wait=5000, after=None, bas=False, theme=None):
            try:
                c2 = browser.new_context(viewport={"width": 393, "height": 852}, device_scale_factor=2, is_mobile=True, has_touch=True,
                                         locale="fr-FR", timezone_id="Europe/Paris")
                c2.add_init_script(INIT + 'localStorage.setItem("account_token_b", JSON.stringify("tok-captures"));\n'
                                   + (f'localStorage.setItem("theme_pref", {json.dumps(json.dumps(theme))});\n' if theme else ""))
                page = c2.new_page()
                page.route(re.compile(rf".*/devices/{CODE}(\?.*)?$"), with_placesb)
                page.route("**/api/account", lambda r, *_: r.fulfill(status=200, content_type="application/json", body=json.dumps(ACCB)))
                page.goto(f"{APP}{route}", wait_until="load", timeout=90000)
                page.wait_for_timeout(wait)
                if after:
                    after(page)
                shot(page, name, note)
                if bas:
                    scroll_all(page)
                    shot(page, name + "-bas", note + " (bas)")
                c2.close()
            except Exception as e:  # noqa: BLE001
                done.append(f"{route} impossible : {e}"[:200])

        v12b("/reglages/apparence", "v12b-apparence", "28 · Apparence : les deux vignettes, Automatique, puis Couleur, Police, Icône")
        v12b("/reglages/apparence", "v12b-apparence-sombre", "28 · Apparence en sombre", theme="dark")
        v12b("/reglages/couleur", "v12b-couleur", "28 · Couleur : l'aperçu, les 11 couleurs nommées, les pastilles, mon profil", bas=True)
        v12b("/reglages/police-appli", "v12b-police", "28 · Police : la carte de départ dans la police choisie, puis la liste", wait=6000,
             after=lambda pg: tap(pg, "font-outfit", 1500))
        v12b("/departs", "v12b-lieux", "29 · Mes lieux : jamais « — » (minutes, prévu, heure, demain)", wait=8000)
        v12b("/departs", "v12b-fiche-ligne", "30 · La fiche de ligne : en-tête, bande des directions, 3 passages, Réglages",
             wait=8000, after=lambda pg: (tap(pg, "place-line-main", 2500)))
        v12b("/reglages/compte", "v12b-compte", "32 · Compte : ma ligne en haut, Mes écrans, e-mail / mot de passe / sauvegarde")
        v12b("/reglages/compte?vue=moi", "v12b-moi", "32 · Moi : la photo, Nom, Anniversaire, Ville, Mon pas, la couleur du rond")
        # la nuit, l'écran du banc dort (heures calmes 0 h – 6 h) : on les déplace le temps de la photo
        put({"profile_key": "home", "profile": {"quiet_start": "12:00", "quiet_end": "12:01"}})
        put({"transport_style": "gare", "gare": {"id": "sncf:87686006", "name": "Paris Gare de Lyon", "board": "departs"}})
        v12b("/reglages/transport", "v12b-gare", "B4 · Écran Gare : 6 trains, le nom du train en entier, le numéro dessous, sans bande", wait=8000)
        put({"transport_style": "epure"})
        put({"profile_key": "home", "profile": {"quiet_start": "00:00", "quiet_end": "06:00"}})
    if want("v12c"):
        # V12 : la page Maison (15), « En bas de l'écran » avec l'aperçu (5), « Remplacer » un raccourci de Mon écran (11, idée A)
        page = open_page(ctx, "/screen-editor?screen=home", 7000)
        shot(page, "v12c-maison", "15 · Maison : phrase courte, l'aperçu dans le cadre en bois, l'astuce en une ligne")
        scroll_all(page)
        shot(page, "v12c-maison-bas", "15 · Maison (bas) : Mes cases / Modèles, puis Séparation")
        page.close()
        page = open_page(ctx, "/reglages/barre-info", 6000)
        shot(page, "v12c-en-bas", "5 · En bas de l'écran : l'aperçu de l'écran en direct en haut")
        page.close()
        try:
            page = open_page(ctx, "/dashboard", 7000)
            box = page.get_by_test_id("quick-alarm").first.bounding_box()
            if box:
                page.mouse.move(box["x"] + box["width"] / 2, box["y"] + box["height"] / 2)
                page.mouse.down()
                page.wait_for_timeout(900)
                page.mouse.up()
                page.wait_for_timeout(900)
            tap(page, "shortcut-menu-change", 1500)
            shot(page, "v12c-remplacer", "11 · Remplacer Réveil : filtres, vrais raccourcis en 2 colonnes, déjà là grisés")
            tap(page, "screen-tile-picker-photo", 1200)
            shot(page, "v12c-remplacer-apercu", "11 · Photo touchée : posée à la place du Réveil au-dessus, puis Remplacer")
            page.close()
        except Exception as e:  # noqa: BLE001
            done.append(f"remplacer impossible : {e}"[:200])
    if want("v12d"):
        # V12 (point 30, refait aux mesures de la maquette) : la fiche de ligne, un sens choisi dans la bande
        def fiche(pg):
            tap(pg, "place-line-main", 2500)
            try:
                pg.locator('[data-testid^="line-dir-"]').first.click(timeout=8000)
                pg.wait_for_timeout(2500)
            except Exception:  # noqa: BLE001
                pass
        try:
            page = open_page(ctx, "/departs", 8000)
            fiche(page)
            shot(page, "v12d-fiche-ligne", "30 · La fiche de ligne aux mesures de la maquette : la bande sous le nom, les passages plus grands, moins d'écart")
            page.close()
        except Exception as e:  # noqa: BLE001
            done.append(f"fiche impossible : {e}"[:200])
    if want("v12e"):
        # V12, 2e partie : 16 (la feuille d'une case), 21 (Mes lieux affiné), 22 (Mise à jour), 23 (la fin des pages),
        # 24 (la carte des lignes), 25 (Autour, à pied), 26 (Accessibilité), 27 (À propos, bêta), 33 (Nouveautés)
        PLE = [{"id": "home", "name": "Domicile", "icon": "house", "address": {"label": "12 rue des Abbesses", "city": "Paris", "lat": 48.8845, "lon": 2.3387}}]

        def with_placese(r, *_):
            if r.request.method not in ("GET", "POST"):
                return r.continue_()
            resp = r.fetch()
            try:
                d = resp.json()
                d["places"] = PLE
                hp = (d.get("profiles") or {}).get("home") or {}
                hp["place_id"] = "home"
                for x in hp.get("extras") or []:
                    x["place_id"] = "home"
                return r.fulfill(response=resp, body=json.dumps(d))
            except Exception:  # noqa: BLE001
                return r.fulfill(response=resp)

        BETA_ST = json.dumps({"member": True, "token": "tok-captures-quai", "admin": True, "claimable": False, "code": "QUAI-7K2P",
                              "testers": [{"name": "Malo", "device": "a1", "version": "12.0 bêta", "seen": "2026-12-06T07:00:00Z"},
                                          {"name": "Léa", "device": "b2", "version": "12.0 bêta", "seen": "2026-12-05T21:00:00Z"},
                                          {"name": "Hugo", "device": "c3", "version": "11", "seen": "2026-12-03T18:00:00Z"}],
                              "latest": {"label": "12.0 bêta", "name": "x", "created_at": "2026-12-06T09:20:00Z", "notes": ["La carte plus fluide"]}})

        def v12e(route, name, note, wait=6000, after=None, scrolls=(), beta=False, phone=False):
            try:
                c2 = browser.new_context(viewport={"width": 393, "height": 852}, device_scale_factor=2, is_mobile=True, has_touch=True,
                                         locale="fr-FR", timezone_id="Europe/Paris")
                c2.add_init_script(INIT + ('localStorage.setItem("beta_token", JSON.stringify("tok-captures-quai"));\n' if beta else "")
                                   + ("localStorage.setItem('home_page', JSON.stringify('1'));\n" if phone else ""))
                page = c2.new_page()
                page.route(re.compile(rf".*/devices/{CODE}(\?.*)?$"), with_placese)
                if beta:
                    page.route("**/api/beta/**", lambda r, *_: r.fulfill(status=200, content_type="application/json", body=BETA_ST))
                page.goto(f"{APP}{route}", wait_until="load", timeout=90000)
                page.wait_for_timeout(wait)
                if after:
                    after(page)
                shot(page, name, note)
                for k, dy in enumerate(scrolls):
                    page.mouse.move(196, 500)
                    for _ in range(max(1, dy // 300)):
                        page.mouse.wheel(0, 300)
                        page.wait_for_timeout(60)
                    page.wait_for_timeout(900)
                    shot(page, f"{name}-{k + 2}", f"{note} ({k + 2})")
                c2.close()
            except Exception as e:  # noqa: BLE001
                done.append(f"{route} impossible : {e}"[:200])

        v12e("/screen-editor?screen=home", "v12e-case", "16 · Régler une case : la case en direct, la taille en trois boutons, Afficher : Toujours",
             wait=7000, after=lambda pg: tap(pg, "slot-1", 1800))
        v12e("/departs", "v12e-lieux", "21 · Mes lieux affiné : carré 30, lieu 54, ligne 44, plan 46", wait=8000)
        v12e("/reglages/mise-a-jour", "v12e-maj", "22 · Mise à jour (1 · Les lignes)", beta=True)
        v12e("/reglages/apropos", "v12e-apropos", "27 · À propos avec les icônes iOS", beta=True, scrolls=(900,))
        v12e("/settings", "v12e-reglages-bas", "23 · Réglages : la page s'arrête sous le dernier groupe", after=lambda pg: scroll_all(pg))
        v12e("/reglages/beta", "v12e-beta", "27 · Programme bêta : le même fond, les lignes avec icônes", beta=True)
        v12e("/reglages/beta-testeurs", "v12e-testeurs", "27 · Mes testeurs : le code, les testeurs avec leur initiale", beta=True)
        v12e("/dashboard", "v12e-accueil-lignes", "24 · La carte des lignes de l'accueil, 56 points par rangée", wait=8000, phone=True)
        v12e("/lieu?id=home", "v12e-autour", "25 · Autour, à pied : un arrêt par ligne", wait=12000, after=lambda pg: scroll_all(pg))
        v12e("/reglages/accessibilite", "v12e-a11y", "26 · Accessibilité (B) : l'aperçu en haut, la taille du texte en glissière")
        v12e("/reglages/nouveautes", "v12e-nouveautes", "33 · Nouveautés de la V12 (idée A)", scrolls=(760, 740, 2000))
    if want("v13"):
        # V13 (points 10 à 14, bêta 12.5.7) : la liste sous la pilule (10), les raccourcis posés où l'on veut (11), la nuit
        # avec son bandeau (12), les Nouveautés de la V13 (13), la demi-feuille d'une case de Maison (14)
        def night_dash(r, *_):
            resp = r.fetch()
            try:
                d = resp.json()
                d["quiet_now"], d["screen_on"], d["pause_minutes_left"], d["night_skip_left"] = True, False, None, None
                (d.setdefault("device", {}))["paired"] = True
                (d.setdefault("toggles", {}))["screen"] = True
                return r.fulfill(response=resp, body=json.dumps(d))
            except Exception:  # noqa: BLE001
                return r.fulfill(response=resp)

        def v13(route, name, note, wait=6000, after=None, scrolls=(), phone=False, night=False, extra=""):
            try:
                c2 = browser.new_context(viewport={"width": 393, "height": 852}, device_scale_factor=2, is_mobile=True, has_touch=True,
                                         locale="fr-FR", timezone_id="Europe/Paris")
                c2.add_init_script(INIT + ("localStorage.setItem('home_page', JSON.stringify('1'));\n" if phone else "") + extra)
                page = c2.new_page()
                if night:
                    page.route("**/dashboard/**", night_dash)
                page.goto(f"{APP}{route}", wait_until="load", timeout=90000)
                page.wait_for_timeout(wait)
                if after:
                    after(page)
                shot(page, name, note)
                for k, dy in enumerate(scrolls):
                    page.mouse.move(196, 500)
                    for _ in range(max(1, dy // 300)):
                        page.mouse.wheel(0, 300)
                        page.wait_for_timeout(60)
                    page.wait_for_timeout(900)
                    shot(page, f"{name}-{k + 2}", f"{note} ({k + 2})")
                c2.close()
            except Exception as e:  # noqa: BLE001
                done.append(f"{route} impossible : {e}"[:200])

        def ls(key, val):
            return f"localStorage.setItem({json.dumps(key)}, {json.dumps(json.dumps(json.dumps(val)))});\n"

        v13("/dashboard", "v13-10-pilule", "10 · Mon écran : la liste suit la pilule (14 points au lieu de 28)", wait=7000)
        v13("/dashboard", "v13-12-nuit", "12 · La nuit : l'aperçu montre l'écran du matin, le bandeau et « Voir maintenant »", wait=7000, night=True)
        free = ls("phone_shortcuts_v1", ["map", "timetables", "leave"]) + ls("phone_shortcuts_grand_v1", ["map"]) + ls("phone_shortcuts_wide_v1", []) \
            + ls("phone_shortcuts_pos_v1", ["map@1,0", "timetables@0,1", "leave@3,0"])
        v13("/dashboard", "v13-11-raccourcis", "11 · Mes transports : la carte en grand posée au centre, les autres à leur place, cases vides comprises",
            wait=7000, phone=True, extra=free,
            after=lambda pg: (pg.get_by_test_id("phone-shortcuts").first.scroll_into_view_if_needed(), pg.wait_for_timeout(600)))
        v13("/screen-editor?screen=home", "v13-14-case", "14 · Régler une case de Maison : la demi-feuille, l'écran visible au-dessus",
            wait=7000, after=lambda pg: tap(pg, "slot-1", 1800))
        v13("/screen-editor?screen=home", "v13-14-demi", "14 · « Demi-écran » touché : la case s'élargit tout de suite au-dessus",
            wait=7000, after=lambda pg: (tap(pg, "slot-1", 1800), tap(pg, "case-size-4x2", 1800)))
        v13("/reglages/nouveautes", "v13-13-nouveautes", "13 · Nouveautés de la V13 (comme la V12)", wait=5000, scrolls=(760, 740, 2000))
        v13("/reglages/nouveautes", "v13-13-corrections", "13 · Corrections : une ligne courte, le détail en la touchant", wait=5000,
            after=lambda pg: (scroll_all(pg), pg.wait_for_timeout(600), tap(pg, "news-fixes", 1500), tap(pg, "fix-12.5.6", 900)))
    if want("v13e"):
        # V12.5.9 : en modification des raccourcis, « Ajouter » au centre et « OK » sous les raccourcis
        def edit_shot(phone, key, name, note):
            try:
                c2 = browser.new_context(viewport={"width": 393, "height": 852}, device_scale_factor=2, is_mobile=True, has_touch=True,
                                         locale="fr-FR", timezone_id="Europe/Paris")
                c2.add_init_script(INIT + ("localStorage.setItem('home_page', JSON.stringify('1'));\n" if phone else ""))
                page = c2.new_page()
                page.goto(f"{APP}/dashboard", wait_until="load", timeout=90000)
                page.wait_for_timeout(7000)
                el = page.get_by_test_id(key).first
                el.scroll_into_view_if_needed()
                b = el.bounding_box()
                page.mouse.move(b["x"] + b["width"] / 2, b["y"] + b["height"] / 2)
                page.mouse.down()
                page.wait_for_timeout(800)
                page.mouse.up()
                page.wait_for_timeout(700)
                tap(page, "shortcut-menu-edit", 1400)
                scroll_end(page)
                shot(page, name, note)
                c2.close()
            except Exception as e:  # noqa: BLE001
                done.append(f"{name} impossible : {e}"[:200])

        edit_shot(False, "quick-drawing", "v13e-mon-ecran", "Mon écran, Modifier : « Ajouter » au centre et « OK » sous les raccourcis")
        edit_shot(True, "phone-leave", "v13e-transports", "Mes transports, Modifier : « OK » sous les raccourcis")
    if want("v13sep"):
        # V13 : Réglages › Séparation refaite (idée A) : la liste, l'aperçu à deux cases, « Autres styles » ouvert
        def sep(name, note, taps):
            try:
                c2 = browser.new_context(viewport={"width": 393, "height": 852}, device_scale_factor=2, is_mobile=True, has_touch=True,
                                         locale="fr-FR", timezone_id="Europe/Paris")
                c2.add_init_script(INIT)
                page = c2.new_page()
                page.goto(f"{APP}/reglages/separations", wait_until="load", timeout=90000)
                page.wait_for_timeout(6000)
                for tid in taps:
                    # « Autres styles » est déjà ouvert si l'un d'eux est choisi : ne pas le refermer
                    if tid == "separations-more" and page.get_by_test_id(taps[-1]).count():
                        continue
                    tap(page, tid, 1500)
                page.evaluate("() => document.querySelectorAll('div').forEach(d => { if (d.scrollHeight > d.clientHeight + 40) d.scrollTop = 0; })")
                page.wait_for_timeout(600)
                shot(page, name, note)
                c2.close()
            except Exception as e:  # noqa: BLE001
                done.append(f"{name} impossible : {e}"[:200])

        for k, label in [("filets", "Filets fins"), ("cadre", "Cases arrondies"), ("aere", "Espace seul"), ("noir", "Titres inversés")]:
            sep(f"v13sep-{k}", f"Séparation (idée A) : « {label} » choisi, l'aperçu le montre", [f"separations-{k}"])
        for k, label in [("discret", "Traits"), ("relief", "Relief"), ("pointille", "Pointillés"), ("etiquette", "Étiquettes")]:
            sep(f"v13sep-{k}", f"Autres styles : « {label} »", ["separations-more", f"separations-{k}"])
    if want("v13off"):
        # V13, point 7 : toute l'appli hors ligne. L'appli est ouverte avec le réseau, puis le réseau est coupé (toutes les
        # demandes au serveur échouent) : on change d'écran, on rouvre l'appli, on ouvre Réglages › Hors ligne
        def off(name, note, route, steps, reload=False):
            try:
                c2 = browser.new_context(viewport={"width": 393, "height": 852}, device_scale_factor=2, is_mobile=True, has_touch=True,
                                         locale="fr-FR", timezone_id="Europe/Paris")
                c2.add_init_script(INIT)
                page = c2.new_page()
                page.goto(f"{APP}{route}", wait_until="load", timeout=90000)
                page.wait_for_timeout(7000)
                page.route(re.compile(r".*/api/.*"), lambda r, *_: r.abort())
                if reload:
                    page.reload(wait_until="load", timeout=90000)
                    page.wait_for_timeout(7000)
                for tid in steps:
                    tap(page, tid, 1500)
                page.wait_for_timeout(9000)  # la relecture de l'objet (avant : elle remettait l'ancien écran)
                shot(page, name, note)
                c2.close()
            except Exception as e:  # noqa: BLE001
                done.append(f"{name} impossible : {e}"[:200])

        off("v13off-1-accueil", "Sans réseau : Horloge choisie, elle reste ; « Hors ligne · envoyé dès le retour du réseau »", "/dashboard", ["mode-clock"])
        off("v13off-2-relance", "Sans réseau, appli rouverte : l'accueil s'ouvre avec ce qui est gardé", "/dashboard", [], reload=True)
        off("v13off-3-ecran", "Sans réseau : Réglages de l'écran (Mon écran) avec le bandeau", "/mon-ecran", [])
        off("v13off-4-reglages", "Réglages › Hors ligne, ouvert sans réseau : zone, Wi-Fi seulement, place prise, supprimer", "/reglages/hors-ligne", [], reload=True)
    if want("v14p23"):
        # V14 (13/12), points 2 et 3 du plan : les bas des bandeaux en arc, les blocs de Mes transports qui s'accordent
        # (Autour de moi rangé dans la carte voisine), la page Horloge en un bloc, Réglages de ce cadran, la famille
        page = open_page(ctx, "/dashboard", 9000)
        shot(page, "v14p23-1-mon-ecran", "Mon écran : plat jusqu'à la pilule, les deux coins du bas en arc")
        if tap(page, "home-tab-telephone", 2500):
            shot(page, "v14p23-2-mes-transports", "Mes transports, ordre de départ : le bas du bleu en arc, il longe la carte")
        page.close()
        for i, (order, note) in enumerate((
            (["journey", "shortcuts", "lines", "around"], "Raccourcis en premier : la carte des raccourcis remonte sur le bleu ; Autour de moi en bas de Mes lignes"),
            (["journey", "around", "shortcuts", "lines"], "Autour de moi en premier : il se range en haut de la carte du dessous (les raccourcis)"),
        )):
            page = open_page(ctx, "/dashboard", 3000)
            page.evaluate("v => { localStorage.setItem('phone_home_v1', JSON.stringify(JSON.stringify(v))); localStorage.setItem('home_page', JSON.stringify('1')); }",
                          {"order": order, "hidden": [], "linesOrder": [], "linesHidden": [], "minutes": True})
            page.reload(wait_until="networkidle")
            page.wait_for_timeout(8000)
            tap(page, "home-tab-telephone", 2500)
            shot(page, f"v14p23-{3 + i}-ordre", note)
            page.evaluate("() => localStorage.removeItem('phone_home_v1')")
            page.close()
        page = open_page(ctx, "/reglages/horloge", 8000)
        shot(page, "v14p23-5-horloge", "Horloge : un seul bloc — Réglages de ce cadran, Réglages de la famille, Retirer")
        page.close()
        page = open_page(ctx, "/reglages/cadran?style=digital", 7000)
        shot(page, "v14p23-6-ce-cadran", "Réglages de ce cadran (Numérique) : l'aperçu en haut, Épaisseur et Séparateur")
        page.close()
        page = open_page(ctx, "/reglages/famille?family=digits&style=digital", 7000)
        shot(page, "v14p23-7-famille", "Famille Chiffres : L'heure, Sur l'écran, Couleurs")
        page.close()

    if want("v14p69"):
        # V14 (14/12), points 6, 7 et 9 du plan : Réglages › Carte et ses pages, les messages récents, les Notifications
        for route, name, note, wait in (
            ("/reglages/carte", "v14p69-1-carte", "Réglages › Carte : l'aperçu, les 4 fonds en vignettes, Ouvrir sur, Mode sombre, les 4 pages", 7000),
            ("/reglages/carte-bouger", "v14p69-3-bouger", "Carte › Bouger la carte : tourner à deux doigts, l'élan", 6000),
            ("/reglages/envoyer?tab=message", "v14p69-4-recents", "Envoyer à l'écran › Message : « Tout effacer » à droite de Récents", 7000),
            ("/reglages/notifications", "v14p69-6-notifications", "Notifications : la pilule ronde, « Partir pour mes rendez-vous », sans Anniversaires ni Rappels de l'agenda", 6000),
        ):
            page = open_page(ctx, route, wait)
            if name.endswith("recents"):
                page.mouse.move(196, 500)
                page.mouse.wheel(0, 2400)
                page.wait_for_timeout(900)
            shot(page, name, note)
            if name.endswith("recents") and tap(page, "recent-clear", 1200):
                shot(page, "v14p69-5-tout-effacer", "« Tout effacer » : la confirmation en bas de l'écran")
            page.close()

    if want("v14hor"):
        # V14, lot 4 bis (maquettes F1 à F3, A1 à A5, 14 à 16) : Fiches horaires, la page d'une gare et d'une station, la
        # tuile Horaires de l'accueil dans ses tailles, son réglage, et l'en-tête des sous-pages façon iOS 27
        import urllib.parse as _up4

        def store(key, val):
            return f"localStorage.setItem({json.dumps(key)}, {json.dumps(json.dumps(json.dumps(val)))});\n"

        L = lambda i, c, col, txt, m: {"id": i, "code": c, "color": col, "text_color": txt, "mode": m}
        sl = {"id": "mock:gare:saint-lazare", "name": "Paris Saint-Lazare", "lat": 48.8763, "lon": 2.3253,
              "lines": [L("t:J", "J", "#D5C900", "#000000", "train"), L("t:L", "L", "#CEADD2", "#000000", "train"),
                        L("m:3", "3", "#9A9940", "#FFFFFF", "metro"), L("m:12", "12", "#007852", "#FFFFFF", "metro"),
                        L("m:13", "13", "#98D4E2", "#000000", "metro"), L("m:14", "14", "#62259D", "#FFFFFF", "metro"),
                        L("b:21", "21", "#888888", "#FFFFFF", "bus"), L("b:24", "24", "#888888", "#FFFFFF", "bus")]}
        nation = {"id": "mock:rer:nation", "name": "Nation", "lat": 48.8483, "lon": 2.3958,
                  "lines": [L("mock:line:A", "A", "#E3051C", "#FFFFFF", "rer"), L("m:2", "2", "#003CA6", "#FFFFFF", "metro")]}
        mine = store("my_stations_v1", [sl, {"id": "mock:st:clichy", "name": "Place de Clichy", "lat": 48.8837, "lon": 2.3276,
                                            "lines": [L("m:2", "2", "#003CA6", "#FFFFFF", "metro"), L("m:13", "13", "#98D4E2", "#000000", "metro")]}])

        def ctx4(extra=""):
            c = browser.new_context(viewport={"width": 393, "height": 852}, device_scale_factor=2, is_mobile=True, has_touch=True,
                                    locale="fr-FR", timezone_id="Europe/Paris")
            # la feuille « OptiGo 14 est là » déjà vue (sinon elle cache l'accueil)
            c.add_init_script(INIT + "localStorage.setItem('news_seen', JSON.stringify('14.0'));\n" + extra)
            return c

        def wheel(page, dy):
            page.mouse.move(196, 500)
            for _ in range(max(1, dy // 200)):
                page.mouse.wheel(0, 200)
                page.wait_for_timeout(50)
            page.wait_for_timeout(900)

        def press_long(page, test_id):
            el = page.get_by_test_id(test_id).first
            el.scroll_into_view_if_needed(timeout=4000)
            b = el.bounding_box(timeout=4000)
            page.mouse.move(b["x"] + b["width"] / 2, b["y"] + b["height"] / 2)
            page.mouse.down()
            page.wait_for_timeout(900)
            page.mouse.up()
            page.wait_for_timeout(900)

        try:
            c = ctx4(mine)
            page = open_page(c, "/horaires", 6000)
            shot(page, "v14hor-F1-fiches", "F1 · Fiches horaires : Lignes, puis Gares et stations (sans passages), « Ajouter une gare ou une station »")
            if tap(page, "timetable-mine-add", 1200):
                shot(page, "v14hor-F1-ajouter", "F1 · « Ajouter » : la recherche prête, « Touchez la gare ou la station à ajouter »")
            page.close()
            gare_url = "/gare?name=Paris%20Saint-Lazare&id=sncf%3A87384008&station=" + _up4.quote(json.dumps(sl))
            page = open_page(c, gare_url, 9000)
            shot(page, "v14hor-F2-gare", "F2 · Saint-Lazare : les trains tout de suite, heure · destination · voie en colonnes, une seule pilule, le filtre en bulle")
            if tap(page, "gare-filter", 1200):
                shot(page, "v14hor-F2b-filtre", "F2b · Le filtre : Tous les trains, RER et Transilien, TER et grandes lignes")
                page.keyboard.press("Escape")
                page.wait_for_timeout(500)
            page.close()
            page = open_page(c, gare_url, 9000)
            wheel(page, 1400)
            shot(page, "v14hor-F2-bas", "F2 · en descendant : le petit titre en haut sur le fondu, puis « Métro et bus de la gare »")
            page.close()
            page = open_page(c, "/horaires?station=" + _up4.quote(json.dumps({k: nation[k] for k in ("id", "name", "lat", "lon")})), 9000)
            shot(page, "v14hor-F3-station", "F3 · une station : les prochains passages, une carte par ligne, une ligne par direction")
            page.close()
            c.close()
        except Exception as e:  # noqa: BLE001
            done.append(f"v14hor pages impossible : {e}"[:200])

        # l'accueil : la tuile Horaires dans ses tailles (Moyen, Grand, Très grand), puis sans gare (la station)
        base = store("phone_shortcuts_v1", ["timetables", "map", "weather", "alerts"]) + store("phone_shortcuts_wide_v1", ["alerts"]) \
            + "localStorage.setItem('home_page', JSON.stringify('1'));\n"
        for name, extra, note in (
            ("v14hor-A1-moyen", mine + store("phone_shortcuts_grand_v1", ["timetables"]), "A1 · tuile Moyen : 3 trains de ta gare"),
            ("v14hor-A3-grand", mine + store("phone_shortcuts_full_v1", ["timetables"]), "A3 · tuile Grand : toute la largeur, les autres tuiles dessous"),
            ("v14hor-A4-tres-grand", mine + store("phone_shortcuts_huge_v1", ["timetables"]), "A4 · tuile Très grand : jusqu'à 8 trains"),
            ("v14hor-A5-sans-gare", store("phone_shortcuts_grand_v1", ["timetables"]), "A5 · sans gare : la station de la première ligne suivie"),
        ):
            try:
                c = ctx4(base + extra)
                page = c.new_page()
                page.goto(f"{APP}/dashboard", wait_until="load", timeout=90000)
                page.wait_for_timeout(8000)
                el = page.get_by_test_id("phone-timetables").first
                el.scroll_into_view_if_needed(timeout=5000)
                page.wait_for_timeout(800)
                shot(page, name, note)
                if name == "v14hor-A1-moyen":
                    press_long(page, "phone-timetables")
                    shot(page, "v14hor-A2-menu", "A2 · appui long : « Régler » en tête du menu")
                    if tap(page, "shortcut-menu-settings", 1500):
                        shot(page, "v14hor-A2-reglage", "A2 · la feuille : la taille, l'aperçu, la gare")
                c.close()
            except Exception as e:  # noqa: BLE001
                done.append(f"{name} impossible : {e}"[:200])

        # NAV-03 : l'en-tête des sous-pages, en haut puis en descendant (maquettes 14 à 16)
        for route, name, note in (
            ("/settings", "v14hor-nav-reglages", "Réglages : la bulle ronde et le grand titre"),
            ("/reglages/apparence", "v14hor-nav-apparence", "Apparence : la bulle ronde et le grand titre"),
        ):
            try:
                c = ctx4()
                page = open_page(c, route, 6000)
                shot(page, name, note + " (en haut)")
                wheel(page, 600)
                shot(page, name + "-bas", note + " (en descendant : le petit titre centré, le fondu sans trait)")
                c.close()
            except Exception as e:  # noqa: BLE001
                done.append(f"{route} impossible : {e}"[:200])

    if want("v14auth"):
        # V14, lot 2 (AUTH-01 à AUTH-04) : Bienvenue sans écran créé, « J'ai déja un compte », Compte en chargement, en erreur,
        # une sous-page sans compte, et le lancement sans réseau (borné à 8 s). Chaque capture dit ce qu'elle prouve.
        import time as _t

        def actx(extra="", device=True):
            c = browser.new_context(viewport={"width": 393, "height": 852}, device_scale_factor=2, is_mobile=True, has_touch=True,
                                    locale="fr-FR", timezone_id="Europe/Paris")
            base = INIT if device else INIT.replace(f'localStorage.setItem("device_id", {json.dumps(json.dumps(CODE))});\n', "")
            c.add_init_script(base + "localStorage.setItem('news_seen', JSON.stringify('14.0'));\n" + extra)
            return c

        # AUTH-01 / AUTH-02 : un téléphone neuf arrive sur Bienvenue ; aucune demande ne crée d'écran (sur le web, l'appli
        # démarre à /demarrer : « / » est la page du site)
        try:
            c = actx(device=False)
            page = c.new_page()
            seen = []
            page.on("request", lambda rq: seen.append(f"{rq.method} {rq.url.split('/api', 1)[-1][:60]}") if "/api/devices" in rq.url else None)
            page.goto(f"{APP}/demarrer", wait_until="load", timeout=90000)
            page.wait_for_timeout(7000)
            shot(page, "v14auth-1-bienvenue", f"AUTH-01/02 · téléphone neuf : Bienvenue, « J'ai déjà un compte » sous « Rejoindre » ; demandes d'écran : {len(seen)} {seen[:3]}")
            if tap(page, "welcome-login", 3000):
                shot(page, "v14auth-2-connexion", "AUTH-02 · « J'ai déjà un compte » ouvre la connexion")
            done.append(f"v14auth : demandes /devices pendant Bienvenue et la connexion : {seen[:6]}")
            page.close()
            c.close()
        except Exception as e:  # noqa: BLE001
            done.append(f"v14auth bienvenue impossible : {e}"[:200])

        # AUTH-03 : Compte pendant le chargement (la réponse du compte retenue), puis en erreur (serveur injoignable)
        tok = 'localStorage.setItem("account_token_b", JSON.stringify("tok-captures"));\n'
        try:
            c = actx(tok)
            page = c.new_page()
            held = []
            page.route("**/api/account", lambda r, *_: held.append(r))
            page.goto(f"{APP}/reglages/compte", wait_until="load", timeout=90000)
            page.wait_for_timeout(5000)
            shot(page, "v14auth-3-compte-chargement", "AUTH-03 · Compte pendant le chargement : l'indicateur, pas de page blanche ni de formulaire")
            for r in held:
                try:
                    r.abort()
                except Exception:  # noqa: BLE001
                    pass
            page.close()
            page = c.new_page()
            page.route("**/api/account", lambda r, *_: r.abort("failed"))
            page.goto(f"{APP}/reglages/compte", wait_until="load", timeout=90000)
            page.wait_for_timeout(8000)
            shot(page, "v14auth-4-compte-injoignable", "AUTH-03 · Compte, serveur injoignable : « Compte injoignable » et Réessayer, pas le formulaire")
            page.goto(f"{APP}/reglages/compte?vue=moi", wait_until="load", timeout=90000)
            page.wait_for_timeout(8000)
            shot(page, "v14auth-5-moi-injoignable", "AUTH-03 · la sous-page Moi actualisée, serveur injoignable : jamais blanche")
            page.close()
            c.close()
            c = actx()
            page = c.new_page()
            page.goto(f"{APP}/reglages/compte?vue=moi", wait_until="load", timeout=90000)
            page.wait_for_timeout(6000)
            shot(page, "v14auth-6-moi-sans-compte", "AUTH-03 · la sous-page Moi sans compte : renvoie à Compte, jamais blanche")
            page.close()
            c.close()
        except Exception as e:  # noqa: BLE001
            done.append(f"v14auth compte impossible : {e}"[:200])

        # AUTH-04 : lancement sans réseau et sans rien de gardé : un message en 8 s au plus (chronométré)
        try:
            c = actx()
            page = c.new_page()
            page.route("**/api/**", lambda r, *_: r.abort("failed"))
            t0 = _t.time()
            page.goto(f"{APP}/demarrer", wait_until="load", timeout=90000)
            try:
                page.get_by_test_id("boot-error").first.wait_for(timeout=20000)
                took = f"{_t.time() - t0:.1f} s"
            except Exception:  # noqa: BLE001
                took = "pas de message en 20 s"
            shot(page, "v14auth-7-sans-reseau", f"AUTH-04 · lancement sans réseau ni écran gardé : « Pas de connexion · Réessayer » après {took}")
            done.append(f"v14auth : message sans réseau après {took}")
            page.close()
            c.close()
            # réseau très lent : l'écran ne répond jamais (la demande reste en attente)
            c = actx()
            page = c.new_page()
            stuck = []
            page.route(re.compile(r".*/api/devices/.*"), lambda r, *_: stuck.append(r))
            t0 = _t.time()
            page.goto(f"{APP}/demarrer", wait_until="load", timeout=90000)
            try:
                page.get_by_test_id("boot-error").first.wait_for(timeout=20000)
                took = f"{_t.time() - t0:.1f} s"
            except Exception:  # noqa: BLE001
                took = "pas de message en 20 s"
            shot(page, "v14auth-8-reseau-lent", f"AUTH-04 · réseau qui ne répond pas : un message après {took} (au plus 8 s attendu)")
            done.append(f"v14auth : message réseau lent après {took}")
            page.close()
            c.close()
        except Exception as e:  # noqa: BLE001
            done.append(f"v14auth lancement impossible : {e}"[:200])

    if want("v14tailles"):
        # V14 (QA-04) : les pages principales en petite largeur (360 points) et avec le texte « Très grand » (× 1,3),
        # chacune vérifiée automatiquement : un texte coupé (plus large que sa boîte) ou deux textes qui se chevauchent
        # sont comptés et listés dans le LISEZ-MOI. Seulement sur demande : « [captures:v14tailles] ».
        PAGES = ["/dashboard", "/carte", "/itineraire", "/horaires", "/departs", "/recherche", "/settings", "/mon-ecran", "/lieu",
                 "/reglages/compte", "/reglages/apparence", "/reglages/accessibilite", "/reglages/notifications", "/reglages/carte",
                 "/reglages/carte-bouger", "/reglages/carte-station", "/reglages/hors-ligne", "/reglages/reveils", "/reglages/objet",
                 "/reglages/objets", "/reglages/envoyer?tab=message", "/reglages/notifs", "/reglages/envoyer", "/reglages/maison", "/reglages/horloge",
                 "/reglages/planning", "/reglages/mes-cadrans", "/reglages/ecran", "/reglages/ecran-nuit", "/reglages/ecran-veille",
                 "/reglages/langue", "/reglages/confidentialite", "/reglages/donnees", "/reglages/apropos", "/reglages/nouveautes",
                 "/reglages/aide", "/reglages/partage", "/reglages/famille", "/reglages/agenda", "/reglages/anniversaires",
                 "/reglages/batterie", "/reglages/beta", "/reglages/developpeur"]
        CHECK = """() => {
          const vis = (e) => { const c = getComputedStyle(e); const r = e.getBoundingClientRect();
            return c.visibility === 'visible' && c.display !== 'none' && +c.opacity > 0.05 && r.width > 2 && r.height > 2 && r.bottom > 0 && r.top < innerHeight
              && r.right > 0 && r.left < innerWidth; };  // les pages voisines de l'accueil, hors de l'écran, ne comptent pas
          const leaves = [...document.querySelectorAll('div,span')].filter((e) => [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()) && vis(e) && !e.closest('#eink-preview, [data-testid="eink-preview"]'));
          const cut = [], over = [];
          for (const e of leaves) {
            const c = getComputedStyle(e);
            if ((c.overflow === 'hidden' || c.textOverflow === 'ellipsis' || c.webkitLineClamp !== 'none') && e.scrollWidth > e.clientWidth + 2)
              cut.push(e.textContent.trim().slice(0, 40));
          }
          const R = leaves.map((e) => [e, e.getBoundingClientRect()]);
          for (let i = 0; i < R.length; i++) for (let j = i + 1; j < R.length; j++) {
            const [a, ra] = R[i], [b, rb] = R[j];
            if (a.contains(b) || b.contains(a)) continue;
            const w = Math.min(ra.right, rb.right) - Math.max(ra.left, rb.left), h = Math.min(ra.bottom, rb.bottom) - Math.max(ra.top, rb.top);
            if (w > 4 && h > 4) over.push(a.textContent.trim().slice(0, 25) + ' / ' + b.textContent.trim().slice(0, 25));
          }
          return { cut: cut.slice(0, 8), over: over.slice(0, 8), nCut: cut.length, nOver: over.length };
        }"""
        NEWS_NOW = re.search(r'version: "([^"]+)"', (Path(__file__).parent.parent / "src" / "changelog.ts").read_text(encoding="utf-8")).group(1)
        totals = {}
        for label, vp, a11y in (("360", {"width": 360, "height": 780}, None), ("grand-texte", {"width": 393, "height": 852}, {"textSize": 3})):
            c = browser.new_context(viewport=vp, device_scale_factor=2, is_mobile=True, has_touch=True, locale="fr-FR", timezone_id="Europe/Paris")
            # les nouveautés déjà vues : leur feuille cacherait la page (et ses textes passeraient pour des chevauchements)
            c.add_init_script(INIT + f'localStorage.setItem("news_seen", {json.dumps(json.dumps(NEWS_NOW))});\n'
                              + (f'localStorage.setItem("a11y_prefs", {json.dumps(json.dumps(json.dumps(a11y)))});\n' if a11y else ""))
            bad = 0
            for route in PAGES:
                try:
                    page = open_page(c, route, 3500)
                    r = page.evaluate(CHECK)
                    name = route.strip("/").replace("/", "-") or "accueil"
                    flag = r["nCut"] + r["nOver"]
                    bad += 1 if flag else 0
                    shot(page, f"v14tailles-{label}-{name}", f"QA-04 · {label} · {route} : {r['nCut']} coupé(s) {r['cut']}, {r['nOver']} chevauchement(s) {r['over']}")
                    page.close()
                except Exception as e:  # noqa: BLE001
                    done.append(f"v14tailles {label} {route} impossible : {e}"[:200])
            totals[label] = bad
            c.close()
        done.append(f"v14tailles : pages avec un défaut sur {len(PAGES)} : " + ", ".join(f"{k} {v}" for k, v in totals.items()))

    if want("v14lot7"):
        # V14, lot 7 (retours du 22/12) : une seule place en bas de l'écran, la page d'une gare et ses bus, la fiche d'une station,
        # Prévenir, Anniversaires. Les réponses du serveur sont remplacées par des exemples (le banc n'a pas de clé) : c'est
        # l'appli qui dessine, rien n'est collé.
        import time as _t7
        import urllib.parse as _up7

        J = lambda r, d, st=200: r.fulfill(status=st, json=d, headers={"access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*"})
        L7 = lambda c, col, m, txt="#FFFFFF": {"id": f"line:IDFM:{m}{c}", "code": c, "color": col, "text_color": txt, "mode": m}
        BUS = [("138", "#A0006E"), ("1440", "#DC9600"), ("14", "#5A9632"), ("16", "#0078C8"), ("37", "#C80A2D"), ("38", "#6E1E78"), ("95-29", "#00643C"), ("261", "#FF5A00"), ("N51", "#0A0082"), ("1", "#7D7D7D"), ("2", "#B4B4B4"), ("3", "#8C5AA0"), ("4", "#6EC4E8")]
        ERMONT = {"id": "idfmap:ermont", "name": "Ermont - Eaubonne", "lat": 48.9808, "lon": 2.2712,
                  "lines": [L7("C", "#FFCE00", "rer", "#1C1C1E"), L7("H", "#8D5E2A", "train"), L7("J", "#D5C900", "train", "#1C1C1E"), *[L7(c, col, "bus") for c, col in BUS]]}
        CHAT = {"id": "idfmap:chatelet", "name": "Châtelet - Les Halles", "lat": 48.8619, "lon": 2.3470,
                "lines": [L7("A", "#E3051C", "rer"), L7("B", "#5291CE", "rer"), L7("D", "#00814F", "rer"), L7("1", "#FFCD00", "metro", "#1C1C1E"), L7("4", "#BB4D98", "metro"), L7("7", "#F59FB3", "metro", "#1C1C1E"), L7("11", "#704B1C", "metro"), L7("14", "#62259D", "metro"), L7("38", "#6E1E78", "bus"), L7("47", "#C80A2D", "bus")]}
        ROWS = [("23:43", "J", "Paris Saint-Lazare", "7", 0), ("23:45", "H", "Persan - Beaumont", "4", 0), ("23:57", "H", "Paris Gare du Nord", "4", 5), ("00:12", "J", "Gisors", "", 0), ("00:20", "J", "Paris Saint-Lazare", "8", 0)]
        down = {"on": False}

        def stop_next(route):
            body = json.loads(route.request.post_data or "{}")
            out = []
            for i, ln in enumerate(body.get("lines") or []):
                if ln["code"] in ("14", "261"):
                    ds = [{"destination": "Mairie", "minutes": [12 + i, 40]}, {"destination": "Gare Routière", "minutes": [26 + i]}]
                elif ln["mode"] == "bus":
                    ds = [{"destination": "Général Leclerc - Victor Hugo", "minutes": [355]}] if ln["code"] == "138" else []
                else:
                    ds = [{"destination": a, "minutes": [2 + i + k * 3, 6 + i + k * 3, 11 + i, 15 + i, 20 + i]} for k, a in enumerate(("Mairie de Montreuil", "La Défense"))] if ln["code"] != "D" else []
                out.append({"line": ln, "directions": ds})
            J(route, {"id": body.get("id"), "name": body.get("name"), "lines": out, "traffic": {"normal": False, "level": 3, "line": "4", "n": 1, "short": "Trafic interrompu", "text": "Trafic interrompu entre Barbès et Montparnasse jusqu'à 18h"}})

        def mocks(c):
            c.route("**/api/stop/next**", lambda r: stop_next(r) if r.request.method == "POST" else r.fallback())
            c.route("**/api/gares/board**", lambda r: J(r, {"detail": "x"}, 502) if down["on"] else J(r, {"id": "sncf:87276469", "board": "departs", "demo": False, "source": "SNCF", "updated": "23:35",
                    "rows": [{"time": a, "type": b, "number": "1", "dest": d, "platform": v, "delay": w, "cancelled": False} for a, b, d, v, w in ROWS]}))
            c.route("**/api/lines/next-passage**", lambda r: J(r, {"time": "6:25", "date": "2026-12-23", "days": 1, "minutes": 410} if "rerC" in r.request.url else {"time": "5:35", "date": "2026-12-23", "days": 1, "minutes": 360}))
            c.route("**/api/lines/times**", lambda r: J(r, {"times": [int(_up7.parse_qs(_up7.urlparse(r.request.url).query)["at"][0]) + 60 * k for k in (-5, -1, 3, 8, 12, 17)]}))

        def ctx7(extra=""):
            c = browser.new_context(viewport={"width": 393, "height": 852}, device_scale_factor=2, is_mobile=True, has_touch=True, locale="fr-FR", timezone_id="Europe/Paris")
            c.add_init_script(INIT + "localStorage.setItem('news_seen', JSON.stringify('14.0'));\n" + extra)
            mocks(c)
            return c

        def ok7(name, good, more=""):
            done.append(f"{'OK' if good else 'RATE'} · {name}" + (f" · {more}" if more else ""))

        def text_of(page):
            return page.evaluate("() => document.body.innerText")

        # --- OBJ-02 : une seule place, dans chaque style, avec le plus grand texte
        import requests as _rq7
        CUT = {"kind": "alert", "cause": "perturbation", "title": "12", "text": "Trafic interrompu entre Mairie d'Issy et Porte de Versailles", "short": "Interrompu après Porte de Versailles", "tiny": "Interrompu après Porte de Versailles", "line_codes": ["12"], "level": 3}
        EVENT = {"kind": "event", "time": "13:30", "title": "Révision chimie organique", "start": int(_t7.time()) + 2400, "leave": "13:10", "leave_ts": int(_t7.time()) + 1200}
        state = {"bar": None}

        def with_bar(route):
            try:
                resp = route.fetch()
                data = resp.json()
                if isinstance(data, dict) and "info_bar" in data:
                    data["info_bar"] = state["bar"]
                route.fulfill(response=resp, json=data)
            except Exception:  # noqa: BLE001
                route.continue_()

        def put7(body):
            _rq7.put(f"{API}/devices/{CODE}", json=body, timeout=30).raise_for_status()

        for style, step in (("epure", 3), ("epure", 6), ("quai", 3), ("magazine", 3), ("tableau", 3), ("gare", 3), ("londres", 3)):
            for kind, bar in (("coupee", {"items": [CUT], "period": 300, "band": None}), ("rendez-vous", {"items": [EVENT], "period": 300, "band": None}), ("agenda", {"items": [], "period": 300, "band": "13:30 · Révision chimie organique"})):
                if kind != "coupee" and (style not in ("epure", "quai") or step == 6):
                    continue
                try:
                    put7({"transport_style": style, "text_step": step})
                    state["bar"] = bar
                    c = ctx7()
                    page = c.new_page()
                    page.route("**/dashboard/**", with_bar)
                    page.goto(f"{APP}/dashboard", wait_until="networkidle", timeout=90000)
                    page.wait_for_timeout(5000)
                    path = OUT / f"{len(done) + 1:02d}-lot7-obj02-{style}{step}-{kind}.png"
                    page.get_by_test_id("eink-preview").first.screenshot(path=str(path))
                    done.append(f"{path.name} : OBJ-02 · {style}, texte {step} : {kind}")
                    c.close()
                except Exception as e:  # noqa: BLE001
                    done.append(f"RATE · OBJ-02 {style} {kind} : {e}"[:250])
        put7({"transport_style": "epure", "text_step": 3})

        # --- HOR-07, HOR-08 : la gare, la gare en panne, la page des bus
        try:
            c = ctx7()
            url = "/gare?name=Ermont%20-%20Eaubonne&id=sncf%3A87276469&station=" + _up7.quote(json.dumps(ERMONT))
            page = open_page(c, url, 4000)
            shot(page, "lot7-gare", "HOR-08 · Ermont : le RER C dit quand il repasse, et « Bus de la gare · Les 13 lignes »")
            tx = text_of(page)
            ok7("le RER C absent du tableau dit son premier train", "à 6:25" in tx)
            ok7("« Bus de la gare » et « Les 13 lignes »", "Bus de la gare" in tx and "Les 13 lignes" in tx)
            tap(page, "gare-tab-arrivees", 2500)
            shot(page, "lot7-gare-arrivees", "HOR-07 · les arrivées, sans « de »")
            ok7("plus de « de » devant la provenance", "de Paris" not in text_of(page))
            tap(page, "gare-tab-departs", 1500)
            tap(page, "gare-passages", 5000)
            shot(page, "lot7-bus", "HOR-08 · la page des bus : Bientôt, Demain matin, toutes les lignes")
            n = page.evaluate("() => document.querySelectorAll('[data-testid^=\"station-line-\"]').length")
            tx = text_of(page)
            ok7("13 lignes annoncées, 13 affichées", n == 13, str(n))
            ok7("une heure au lieu de « 355 min »", "355" not in tx)
            page.close()
            down["on"] = True
            c.close()
            c = ctx7()
            page = open_page(c, url, 9000)
            shot(page, "lot7-gare-panne", "HOR-07 · la source coupée : « La gare ne répond pas », aucun faux train")
            tx = text_of(page)
            ok7("source coupée : aucun faux train", "La gare ne répond pas" in tx and "Marseille" not in tx and "Milano" not in tx)
            down["on"] = False
            c.close()
        except Exception as e:  # noqa: BLE001
            done.append(f"RATE · gare : {e}"[:300])

        # --- BUG-21 : Anniversaires, cinq appuis, aucun mouvement
        try:
            c = ctx7()
            page = open_page(c, "/reglages/anniversaires", 5000)
            where = lambda: page.evaluate("() => document.querySelector('[data-testid=\"birthday-display\"]').getBoundingClientRect().top")
            tops = [where()]
            page.evaluate("() => { const el = document.querySelector('[data-testid=\"birthday-display\"]'); window.__tops = new Set(); const f = () => { window.__tops.add(Math.round(el.getBoundingClientRect().top)); requestAnimationFrame(f); }; f(); }")
            for _ in range(5):
                page.get_by_test_id("birthday-import").first.click()
                page.wait_for_timeout(350)
                tops.append(where())
            seen = page.evaluate("() => [...window.__tops]")
            shot(page, "lot7-anniversaires", "BUG-21 · la réponse dans la ligne")
            ok7("cinq appuis, la suite de la page ne bouge pas", len(seen) == 1, str(seen))
            c.close()
        except Exception as e:  # noqa: BLE001
            done.append(f"RATE · anniversaires : {e}"[:300])

        # --- FICHE-01 à 03 et ALERTE-01 : la fiche d'une station et Prévenir
        try:
            c = ctx7()
            page = c.new_page()
            page.goto(f"{APP}/carte?want=lines", wait_until="load", timeout=90000)
            page.wait_for_timeout(15000)
            frame = next((fr for fr in page.frames if fr != page.main_frame), None)
            msg = json.dumps({"type": "stop", "id": CHAT["id"], "st": CHAT})
            if frame:
                frame.evaluate("(m) => window.parent.postMessage({__qh: m}, '*')", msg)
            page.wait_for_timeout(6000)
            shot(page, "lot7-fiche", "FICHE-01 · Châtelet - Les Halles en réduit : une rangée par ligne")
            n = page.evaluate("() => document.querySelectorAll('[data-testid^=\"map-card-line-\"]').length")
            ok7("toutes les lignes de Châtelet dans la fiche", n >= 7, str(n))
            row4 = page.get_by_test_id("map-card-line-4").first.get_by_role("button").first
            row4.evaluate("(e) => e.scrollIntoView({block: 'center'})")
            page.wait_for_timeout(700)
            shot(page, "lot7-fiche-bas", "FICHE-02 · la fiche réduite, défilée : un fondu en haut et en bas")
            row4.click(timeout=5000, force=True)
            page.wait_for_timeout(2000)
            shot(page, "lot7-prevenir", "ALERTE-01 · Prévenir : une ligne et son menu, trois façons, l'heure exacte dans le bouton")
            if tap(page, "map-warn-which", 1200):
                shot(page, "lot7-prevenir-menu", "ALERTE-01 · cinq métros, puis « Plus tard… » ; le menu ne couvre pas le bouton bleu")
                r = page.evaluate("() => { const b = (id) => document.querySelector(`[data-testid='${id}']`)?.getBoundingClientRect(); const m = b('map-warn-menu--1'), g = b('map-warn-go'); return m && g ? [m.bottom, g.top] : null; }")
                ok7("le menu ne couvre pas le bouton", bool(r) and r[0] <= r[1], str(r))
                page.get_by_text("Plus tard…").first.click()
                page.wait_for_timeout(3500)
                shot(page, "lot7-prevenir-plus-tard", "ALERTE-01 · Plus tard : aujourd'hui ou demain, l'heure à la roue, trois métros")
                tap(page, "map-warn-choose", 1500)
                shot(page, "lot7-prevenir-prevu", "ALERTE-01 · l'horaire prévu choisi, dit comme tel")
                ok7("un horaire lointain est dit « prévu »", "Horaire prévu" in text_of(page))
            c.close()
        except Exception as e:  # noqa: BLE001
            done.append(f"RATE · fiche et Prévenir : {e}"[:300])

    if want("v14lot9"):
        # V14, lot 9 (23/12) : les pages refaites d'après les maquettes. Les réponses du serveur sont des exemples (le banc n'a pas
        # de clé) : c'est l'appli qui dessine.
        import urllib.parse as _up9

        J9 = lambda r, d, st=200: r.fulfill(status=st, json=d, headers={"access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*"})
        L9 = lambda i, c, col, m, txt="#FFFFFF": {"id": f"line:IDFM:{i}", "code": c, "color": col, "text_color": txt, "mode": m}
        L12, B40 = L9("C01382", "12", "#00643C", "metro"), L9("C01091", "40", "#82C8E6", "bus", "#1C1C1E")
        ABB = {"id": "idfmap:abbesses", "name": "Abbesses", "lat": 48.8844, "lon": 2.3384, "lines": [L12, B40]}
        CH9 = {"id": "idfmap:chatelet", "name": "Châtelet - Les Halles", "lat": 48.8619, "lon": 2.3470,
               "lines": [L9("C01742", "A", "#E3051C", "rer"), L9("C01743", "B", "#5291CE", "rer"), L9("C01371", "1", "#FFCD00", "metro", "#1C1C1E"), L9("C01374", "4", "#BB4D98", "metro"), L9("C01377", "7", "#F59FB3", "metro", "#1C1C1E")]}
        night = {"on": False}
        INFO = {"line": "line:IDFM:C01382", "title": "Trafic interrompu", "when": "Jusqu’à 18 h", "place": "Pigalle - Jules Joffrin", "level": 3,
                "full": "Le trafic est interrompu entre Pigalle et Jules Joffrin en raison d’un incident technique. Reprise estimée à 18 h."}
        INFA = {"line": "line:IDFM:C01742", "title": "Travaux", "when": "Du jeudi 24 au samedi 26 décembre, de 22 h 30 à la fin du service", "place": "Auber - La Défense", "level": 2,
                "full": "En raison de travaux, le trafic est interrompu entre Auber et La Défense du jeudi 24 au samedi 26 décembre, de 22 h 30 à la fin du service. Des bus de remplacement circulent."}

        def next9(route):
            body = json.loads(route.request.post_data or "{}")
            chat = "chatelet" in str(body.get("id"))
            D = {"12": [("Mairie d’Issy", 6), ("Mairie d’Aubervilliers", 2)], "40": [("Le Peletier", 9), ("Mairie du 18e - Jules Joffrin", 4)]}
            out = []
            for i, ln in enumerate(body.get("lines") or []):
                add = 300 if night["on"] else 0
                out.append({"line": ln, "directions": [{"destination": a, "minutes": [m + add, m + add + 5, m + add + 11, m + add + 17], "rt": not night["on"]} for a, m in D.get(ln["code"], [("Mairie de Montreuil", 2 + i), ("La Défense", 4 + i)])]})
            inf, more = (INFA, [INFO | {"line": "line:IDFM:C01374"}, INFA | {"line": "line:IDFM:C01377", "title": "Station fermée"}]) if chat else (INFO, [])
            J9(route, {"id": body.get("id"), "name": body.get("name"), "lines": out, "traffic": {"normal": False, "level": 3, "line": inf["line"], "n": 1 + len(more), "short": inf["title"], "text": inf["full"], "info": inf, "more": more}})

        IPL9 = [{"id": "home", "name": "Domicile", "icon": "house", "address": {"lat": 48.8845, "lon": 2.3381, "label": "Abbesses"}},
                {"id": "sch", "name": "École", "icon": "school", "address": {"lat": 48.8462, "lon": 2.3324, "label": "12 rue d’Assas"}}]

        def dev9(route):
            try:
                resp = route.fetch()
                data = resp.json()
                if isinstance(data, dict) and "device_id" in data:
                    data["places"] = IPL9
                route.fulfill(response=resp, json=data)
            except Exception:  # noqa: BLE001
                route.continue_()

        def lines_of(route):
            st = CH9 if "chatelet" in route.request.url else ABB
            J9(route, {"demo": False, "station": st | {"distance_m": 0}})

        def status9(route):  # l'envoi d'e-mails est activé sur le vrai serveur
            try:
                resp = route.fetch()
                d = resp.json()
                d.setdefault("keys", {})["mail"] = True
                route.fulfill(response=resp, json=d)
            except Exception:  # noqa: BLE001
                route.continue_()

        def ctx9(extra="", dev=True, ua=None):
            c = browser.new_context(viewport={"width": 393, "height": 852}, device_scale_factor=2, is_mobile=True, has_touch=True, locale="fr-FR", timezone_id="Europe/Paris", **({"user_agent": ua} if ua else {}))
            c.route("**/api/stations/lines**", lines_of)
            c.route("**/api/status**", status9)
            c.add_init_script(INIT + "localStorage.setItem('news_seen', JSON.stringify('14.0'));\n" + extra)
            c.route("**/api/stop/next**", lambda r: next9(r) if r.request.method == "POST" else r.fallback())
            if dev:
                c.route(re.compile(rf"/devices/{CODE}(\?.*)?$"), dev9)
            return c

        def part9(name, fn):
            c = None
            try:
                c = ctx9()
                fn(c)
            except Exception as e:  # noqa: BLE001
                done.append(f"RATE · {name} : {e}"[:300])
            finally:
                if c:
                    c.close()

        put({"transport_style": "epure", "text_step": 3})

        def home9(c):
            page = open_page(c, "/dashboard", 6000)
            shot(page, "lot9-accueil", "UI-02 · l'accueil et la barre du bas en pilule")
            tap(page, "home-tab-telephone", 1500)
            shot(page, "lot9-telephone", "UI-02 · l'onglet choisi")

        def swipe9(c):
            page = open_page(c, "/dashboard", 6000)
            cdp = c.new_cdp_session(page)
            where = lambda: page.evaluate("() => { const e = document.querySelector('[data-testid=\"pager-clock\"]') || document.querySelector('[data-testid^=\"pager-\"]'); return e ? Math.round(e.getBoundingClientRect().left) : null; }")
            bad = []
            for k in range(50):
                dx = [-220, 220, -60, -140, 140, 90, -300, 300, -25, 25][k % 10]
                y, x0 = 250, 330 if dx < 0 else 60
                n = [2, 5, 12][k % 3]
                cdp.send("Input.dispatchTouchEvent", {"type": "touchStart", "touchPoints": [{"x": x0, "y": y}]})
                for i in range(1, n + 1):
                    cdp.send("Input.dispatchTouchEvent", {"type": "touchMove", "touchPoints": [{"x": x0 + dx * i / n, "y": y}]})
                    page.wait_for_timeout(12)
                cdp.send("Input.dispatchTouchEvent", {"type": "touchCancel" if k % 7 == 6 else "touchEnd", "touchPoints": []})
                page.wait_for_timeout(750)
                at = where()
                bad.append(at)
            from collections import Counter
            rest = Counter(bad)  # au repos : trois positions possibles seulement (avant, dessus, après)
            done.append(f"{'OK' if len(rest) <= 3 and None not in rest else 'RATE'} · UI-03 : 50 glissements, positions au repos : {dict(rest)}")
            shot(page, "lot9-glissement", "UI-03 · après 50 glissements")

        def lines9(c):
            page = open_page(c, "/reglages/transport", 5000)
            shot(page, "lot9-transport", "Transport, comme avant")
            if tap(page, "transport-add-line", 3500):
                shot(page, "lot9-ajouter", "EDIT-02 · Ajouter une ligne : la recherche en haut, les lignes autour du lieu, un + pour ajouter")
                tap(page, "add-line-place", 1200)
                shot(page, "lot9-ajouter-lieu", "EDIT-02 · le menu du lieu (UI-04)")

        def custom9(c):
            page = open_page(c, "/reglages/style", 5000)
            shot(page, "lot9-style", "EDIT-03 · Style")
            page.get_by_test_id("style-custom").first.scroll_into_view_if_needed(timeout=5000)
            if tap(page, "style-custom", 3500):
                shot(page, "lot9-sur-mesure", "EDIT-03 · Sur mesure : l'aperçu en grand, Mettre à l'écran")
                if tap(page, "custom-edit", 4500):
                    shot(page, "lot9-cases", "EDIT-03 · les cases de Sur mesure")

        def cases9(c):
            page = open_page(c, "/screen-editor?screen=home", 6000)
            shot(page, "lot9-editeur", "EDIT-01 · l'éditeur de l'accueil")
            if tap(page, "slot-1", 2500):
                shot(page, "lot9-case", "EDIT-01 · la fiche d'une case, sur la moitié de l'écran")
                tap(page, "case-type", 1500)
                shot(page, "lot9-case-type", "EDIT-01 · Changer de case")

        def account9(c):
            c = ctx9(ua="Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1")
            page = open_page(c, "/reglages/compte", 5000)
            shot(page, "lot9-compte", "COMPTE-01 · Compte, déconnecté")
            tap(page, "account-mode-signup", 1500)
            shot(page, "lot9-compte-creer", "COMPTE-01 · Créer un compte")
            page.close()
            c.close()
            c = ctx9()
            acc = {"email": "malo@exemple.fr", "name": "Malo", "devices": [{"id": CODE, "name": "Mon écran"}], "shared": [], "prefs": {}, "birthday": None, "city": "Paris", "email_verified": True,
                   "mail_ready": True, "auto_backup": True, "backup_at": "2026-12-23T03:00:00Z", "color": "#0A84FF"}
            c.add_init_script('localStorage.setItem("account_token_b", JSON.stringify("tok-captures"));')
            c.route("**/api/account", lambda r: J9(r, acc))
            page = open_page(c, "/reglages/compte", 5000)
            shot(page, "lot9-compte-connecte", "COMPTE-01 · une fois connecté")
            page.close()
            c.close()
            c = ctx9()
            page = open_page(c, "/espace", 6000)
            page.get_by_test_id("space-form").first.scroll_into_view_if_needed(timeout=4000)
            shot(page, "lot9-espace", "COMPTE-01 · la page de connexion du site")

        def hours9(c):
            u = "/horaires?station=" + _up9.quote(json.dumps({k: v for k, v in ABB.items() if k != "lines"}))
            page = open_page(c, u, 4500)
            shot(page, "lot9-horaires-jour", "HOR-09 · Abbesses en journée")
            if tap(page, "station-warn", 1500):
                shot(page, "lot9-horaires-prevenir", "HOR-09 · Me prévenir : quelle direction")
            page.get_by_test_id("station-traffic").first.dispatch_event("click")
            page.wait_for_timeout(1500)
            shot(page, "lot9-horaires-alerte", "ALERTE-02 · la même feuille depuis Fiches horaires")
            page.close()
            night["on"] = True
            page = open_page(c, u, 4500)
            shot(page, "lot9-horaires-nuit", "HOR-09 · la nuit : premiers passages, prévus, en noir")
            page.close()
            night["on"] = False
            page = open_page(c, "/horaires?station=" + _up9.quote(json.dumps({k: v for k, v in CH9.items() if k != "lines"})), 4500)
            shot(page, "lot9-horaires-chatelet", "HOR-09 · Châtelet : rien n'a changé")

        def card9(c):
            for st, key in ((ABB, "abbesses"), (CH9, "chatelet")):
                page = c.new_page()
                page.goto(f"{APP}/carte?want=lines", wait_until="load", timeout=90000)
                page.wait_for_timeout(13000)
                frame = next((fr for fr in page.frames if fr != page.main_frame), None)
                if frame:
                    frame.evaluate("(m) => window.parent.postMessage({__qh: m}, '*')", json.dumps({"type": "stop", "id": st["id"], "st": st}))
                page.wait_for_timeout(5000)
                shot(page, f"lot9-fiche-{key}", f"FICHE-07, ALERTE-02 · {st['name']} dans la fiche de la carte")
                if page.get_by_test_id("map-card-traffic").count():
                    page.get_by_test_id("map-card-mid").first.get_by_test_id("map-card-traffic").first.dispatch_event("click")
                    page.wait_for_timeout(2000)
                    shot(page, f"lot9-alerte-{key}", "ALERTE-02 · l'alerte dans sa feuille")
                    if key == "chatelet" and tap(page, "alert-others", 1200):
                        shot(page, "lot9-alerte-autres", "ALERTE-02 · les autres infos")
                page.close()

        def trip9(c):
            page = open_page(c, "/itineraire?to=" + _up9.quote(json.dumps({"id": "2.33240;48.84620", "name": "École", "icon": "school"})) + "&from=" + _up9.quote(json.dumps({"id": "2.33810;48.88450", "name": "Domicile", "icon": "house"})), 10000)
            shot(page, "lot9-trajet", "UI-05 · la réponse d'un trajet")
            page.get_by_test_id("journey-thumb").first.dispatch_event("click")
            page.wait_for_timeout(5000)
            shot(page, "lot9-trajet-detail", "UI-05 · le détail du trajet")

        for nm, fn in (("accueil", home9), ("glissement", swipe9), ("lignes", lines9), ("sur mesure", custom9), ("cases", cases9), ("compte", account9), ("horaires", hours9), ("fiche", card9), ("trajet", trip9)):
            if not os.environ.get("SEUL9") or nm == os.environ["SEUL9"]:
                part9(nm, fn)

    if want("v14voir"):
        # V14 (22/12) : les fiches « À voir » qui se vérifient sur la version web : le mode sombre de toutes les pages
        # touchées par DS-03 à DS-05, « Pas de réseau » (NET-01), L'objet pas encore relié (UX-04)
        def vctx(extra="", code=CODE):
            c = browser.new_context(viewport={"width": 393, "height": 852}, device_scale_factor=2, is_mobile=True, has_touch=True,
                                    locale="fr-FR", timezone_id="Europe/Paris")
            c.add_init_script(INIT.replace(json.dumps(json.dumps(CODE)), json.dumps(json.dumps(code))) + "localStorage.setItem('news_seen', JSON.stringify('14.0'));\n" + extra)
            return c

        c = vctx(f'localStorage.setItem("theme_pref", {json.dumps(json.dumps("dark"))});\n')
        # un texte sombre sur un fond sombre (ou clair sur clair) : le contraste de chaque texte avec ce qui est derrière lui
        CONTRAST = """() => {
          const lum = (r,g,b) => { const f = (v) => { v /= 255; return v <= .03928 ? v/12.92 : Math.pow((v+.055)/1.055, 2.4); }; return .2126*f(r)+.7152*f(g)+.0722*f(b); };
          const rgb = (s) => (s.match(/[\\d.]+/g) || []).map(Number);
          const bad = [];
          for (const e of document.querySelectorAll('div,span')) {
            if (![...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())) continue;
            const r = e.getBoundingClientRect(); if (r.width < 3 || r.bottom < 0 || r.top > innerHeight || r.right < 0 || r.left > innerWidth) continue;
            let p = e, bg = null, op = 1, img = false;
            while (p) { const cs = getComputedStyle(p); op *= +cs.opacity; if (cs.backgroundImage !== 'none') { img = true; break; }
              const b = rgb(cs.backgroundColor); if (b.length && (b.length < 4 || b[3] > .9)) { bg = b; break; } p = p.parentElement; }
            if (img || !bg || op < .3) continue;
            const t = rgb(getComputedStyle(e).color); if (t.length === 4 && t[3] < .3) continue;
            const a = lum(...t), z = lum(...bg), k = (Math.max(a,z)+.05)/(Math.min(a,z)+.05);
            if (k < 2.2) bad.push(e.textContent.trim().slice(0,30) + ' ' + k.toFixed(1));
          }
          return [...new Set(bad)].slice(0, 10);
        }"""
        total = 0
        for route in ("/dashboard", "/carte", "/itineraire", "/horaires", "/departs", "/settings", "/mon-ecran", "/reglages/compte", "/reglages/apparence", "/reglages/accessibilite",
                      "/reglages/notifications", "/reglages/hors-ligne", "/reglages/reveils", "/reglages/objet", "/reglages/envoyer", "/reglages/horloge", "/reglages/planning",
                      "/reglages/mes-cadrans", "/reglages/nouveautes", "/reglages/agenda", "/reglages/batterie", "/reglages/transport", "/reglages/labo", "/widgets"):
            try:
                page = open_page(c, route, 4000)
                bad = page.evaluate(CONTRAST)
                total += len(bad)
                shot(page, "v14voir-sombre" + route.replace("/", "-"), f"DS-05 · sombre · {route} : {len(bad)} texte(s) peu lisible(s) {bad}")
                page.close()
            except Exception as e:  # noqa: BLE001
                done.append(f"v14voir sombre {route} impossible : {e}"[:200])
        done.append(f"v14voir : textes peu lisibles en mode sombre : {total}")
        c.close()

        # NET-01 : la lecture de l'accueil échoue une fois, puis traîne, alors que le réseau est là : pas de bandeau
        try:
            c = vctx()
            page = open_page(c, "/dashboard", 6000)
            n = {"k": 0}

            def flaky(r, *_):
                n["k"] += 1
                r.abort("connectionreset") if n["k"] % 2 else r.continue_()
            page.route("**/api/dashboard/**", flaky)
            page.wait_for_timeout(75000)
            seen = page.get_by_text("Pas de réseau").count() + page.get_by_text("Hors ligne").count()
            shot(page, "v14voir-net01-la", f"NET-01 · une lecture sur deux coupée ({n['k']} demandes), le réseau est là : {seen} bandeau")
            page.route("**/api/**", lambda r, *_: r.abort("internetdisconnected"))
            c.set_offline(True)
            page.wait_for_timeout(45000)
            seen2 = page.locator("[data-testid*=offline]").count()
            shot(page, "v14voir-net01-coupe", f"NET-01 · réseau vraiment coupé : {seen2} repère hors ligne")
            done.append(f"v14voir NET-01 : bandeau avec réseau {seen}, sans réseau {seen2}")
            c.close()
        except Exception as e:  # noqa: BLE001
            done.append(f"v14voir NET-01 impossible : {e}"[:200])

        # UX-04 : un écran tout neuf, pas encore relié : ni Batterie ni Version
        try:
            import urllib.request as _ur
            _ur.urlopen(_ur.Request("http://localhost:8001/api/devices/NEUF01", method="POST"), timeout=20).read()
            c = vctx(code="NEUF01")
            page = open_page(c, "/reglages/objet", 5000)
            b = page.get_by_text("Batterie", exact=True).count()
            shot(page, "v14voir-ux04-objet", f"UX-04 · L'objet pas encore relié : Batterie affichée {b} fois")
            c.close()
        except Exception as e:  # noqa: BLE001
            done.append(f"v14voir UX-04 impossible : {e}"[:200])

    if want("v14memoire"):
        # STAB-02 : l'accueil ouvert deux heures. L'horloge de la page avance de 2 h (toutes les minuteries tournent, toutes
        # les demandes partent), et la mémoire est lue après un ménage complet, au début puis toutes les 15 minutes.
        try:
            c = browser.new_context(viewport={"width": 393, "height": 852}, is_mobile=True, has_touch=True, locale="fr-FR", timezone_id="Europe/Paris")
            c.add_init_script(INIT + "localStorage.setItem('news_seen', JSON.stringify('14.0'));\n")
            page = c.new_page()
            page.clock.install()
            page.goto(f"{APP}/dashboard", wait_until="load", timeout=90000)
            for _ in range(20):
                page.clock.run_for(1000)
                page.wait_for_timeout(250)
            cdp = c.new_cdp_session(page)
            asked = {"n": 0}
            page.on("request", lambda _r: asked.__setitem__("n", asked["n"] + 1))

            def mem():
                for _ in range(3):
                    cdp.send("HeapProfiler.collectGarbage")
                m = {x["name"]: x["value"] for x in cdp.send("Performance.getMetrics")["metrics"]}
                return m["JSHeapUsedSize"] / 1048576, int(m["Nodes"]), int(m["JSEventListeners"])
            cdp.send("Performance.enable")
            rows = [mem()]
            for q in range(8):
                for _ in range(90):  # 15 minutes, par pas de 10 s (les réponses du serveur ont le temps d'arriver)
                    page.clock.run_for(10000)
                    page.wait_for_timeout(60)
                rows.append(mem())
                print("mémoire", (q + 1) * 15, "min", [round(rows[-1][0], 1), *rows[-1][1:]], flush=True)
            shot(page, "v14memoire-2h", "STAB-02 · l'accueil après 2 h")
            done.append(f"v14memoire : {asked['n']} demandes en 2 h ; mémoire (Mo, éléments, écoutes) toutes les 15 min : " + " ; ".join(f"{a:.1f}, {b}, {d}" for a, b, d in rows))
            c.close()
        except Exception as e:  # noqa: BLE001
            done.append(f"v14memoire impossible : {e}"[:300])

    if want("sombre"):
        # Le même accueil en sombre (Réglages › Apparence › Sombre)
        dark = browser.new_context(viewport={"width": 393, "height": 852}, device_scale_factor=2, is_mobile=True, has_touch=True,
                                   locale="fr-FR", timezone_id="Europe/Paris")
        dark.add_init_script(INIT + f'localStorage.setItem("theme_pref", {json.dumps(json.dumps("dark"))});\n')
        page = open_page(dark, "/dashboard", 6000)
        shot(page, "accueil-sombre", "point 9 : l'accueil en sombre (noir d'iPhone, cartes #242426, aperçu un peu atténué)")
        scroll_end(page)
        shot(page, "accueil-sombre-bas", "point 9 : le bas de l'accueil en sombre")
        page.close()
        page = open_page(dark, "/departs", 5000)
        shot(page, "mes-lieux-sombre", "point 10 : Mes lieux en sombre")
        page.close()
        dark.close()
    browser.close()

(OUT / "LISEZ-MOI.txt").write_text("Captures de la vraie appli (version web, taille téléphone), " + time.strftime("%Y-%m-%d %H:%M UTC", time.gmtime()) + "\n" + "\n".join(done) + "\n", encoding="utf-8")
print("\n".join(done))
