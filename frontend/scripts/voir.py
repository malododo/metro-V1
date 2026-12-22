"""V14 : les photos des fiches « À voir » du plan, prises sur un vrai Android (émulateur) avec la carte native et les vrais
horaires (scripts/relai.py). Chaque essai dit en clair ce qu'il vérifie ; rien n'arrête la suite.
   python voir.py <dossier des photos> <journal du serveur>"""
import os
import re
import subprocess
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
src = open(os.path.join(HERE, "android_gestures.py"), encoding="utf-8").read()
exec(compile(src.split("\ndens = ")[0], "android_gestures.py", "exec"))  # adb, shot, nodes, find, open_link, drag…
exec(compile("def set_storage" + src.split("\ndef set_storage")[1].split("\n\n\n")[0], "android_gestures.py", "exec"))
dens = re.findall(r"\d+", sh("wm density"))
DP = (int(dens[-1]) / 160) if dens else 2.625
W, H = [int(x) for x in re.findall(r"\d+", sh("wm size"))[-2:]]
import json  # noqa: E402


def tap(b, wait=1.5):
    if b:
        sh(f"input tap {int(b['x'])} {int(b['y'])}")
        time.sleep(wait)
    return bool(b)


def tap_id(i, wait=1.5, look=8):
    return tap(find(i, look), wait)


def text(pattern, wait=6):
    """Le premier texte à l'écran qui ressemble à `pattern` : (texte, position)."""
    end = time.time() + wait
    while True:
        for k, b in nodes().items():
            if k.startswith(("text:", "desc:")) and b and re.search(pattern, k[5:], re.I):
                return k[5:], b
        if time.time() > end:
            return None, None
        time.sleep(0.8)


def back(n=1):
    for _ in range(n):
        sh("input keyevent KEYCODE_BACK")
        time.sleep(1.2)


def zoom_out(times=1):
    """Deux touchers, le second gardé et glissé vers le haut : la carte s'éloigne (geste de MapLibre)."""
    x, y = W // 2, int(H * 0.45)
    for _ in range(times):
        sh(f"input tap {x} {y}; input motionevent DOWN {x} {y}; " + "; ".join(f"input motionevent MOVE {x} {y - 60 * i}" for i in range(1, 9)) + f"; input motionevent UP {x} {y - 480}")
        time.sleep(1)


def part(name):
    def deco(f):
        only = os.environ.get("VOIR", "tout")
        if only not in ("tout", "true", "") and name not in only.split(","):
            return f
        print(f"== {name}", flush=True)
        try:
            f()
        except Exception as e:  # noqa: BLE001
            check(f"{name} : la partie est allée au bout", False, repr(e)[:200])
        return f
    return deco


find("home-tab-telephone", 90)


@part("offline")
def _():
    set_storage({"map_offline_offer": ""})  # comme au premier usage de la carte
    open_link("/carte", "map-rest", 3, 10)
    k, _b = text(r"Garder .* hors ligne", 25)
    shot("voir-map07-question", "MAP-07 · première ouverture de la carte : la question")
    check("MAP-07 : la carte propose de garder la ville", bool(k), k or "pas de question")
    if k:
        tap(text(r"^Non merci$", 3)[1], 2)
        check("MAP-07 : « Non merci » ferme la question", not text(r"Garder .* hors ligne", 2)[0])
        home()
        open_link("/carte", "map-rest", 2, 9)
        check("MAP-07 : elle ne revient pas", not text(r"Garder .* hors ligne", 6)[0])


@part("cartes")
def _():
    set_storage({"map_offline_offer": "1", "news_seen": "14.0"})
    for name, lat, lon, z, note in (
        ("lyon", 45.762, 4.835, 11.6, "CARTE-03/04, MAP-02 · Lyon : les trains à l'ouest, le B, le T3"),
        ("lyon-gorge", 45.7665, 4.805, 13.5, "CARTE-03 · Gorge de Loup et Vaise"),
        ("lyon-est", 45.768, 4.965, 12.6, "MAP-02 · le T3 et le T7 à Décines"),
        ("lille", 50.66, 3.10, 11.3, "CARTE-04, MAP-02 · Lille : les TER, le tram de Roubaix et de Tourcoing"),
        ("rennes", 48.11, -1.675, 11.3, "CARTE-04 · Rennes"),
        ("rouen", 49.43, 1.085, 12.0, "MAP-02 · Rouen"),
        ("montpellier", 43.612, 3.879, 13.3, "MAP-02 · Montpellier, le 4"),
        ("caen", 49.18, -0.36, 11.5, "CARTE-04 · Caen"),
        ("nanterre", 48.8955, 2.2235, 14.3, "MAP-01/09 · Nanterre-Préfecture : les fourches du RER"),
        ("etoile", 48.8738, 2.2950, 15.2, "MAP-09 · Étoile : le rond au milieu de ses lignes"),
        ("becon", 48.9005, 2.2690, 14.6, "MAP-09 · Bécon"),
        ("lazare", 48.8765, 2.3253, 15.6, "UX-31 · Saint-Lazare : le pôle P3"),
        ("bordeaux", 44.8378, -0.5792, 16.0, "MAP-04 · Bordeaux, Hôtel de Ville : un seul rond"),
        ("massena", 45.7695, 4.8530, 16.0, "MAP-04 · Lyon, Masséna : un seul rond"),
        ("capitole", 43.6045, 1.4452, 16.0, "MAP-04 · Toulouse, Capitole : un seul rond"),
        ("rihour", 50.6358, 3.0625, 16.0, "MAP-04 · Lille, Rihour : un seul rond"),
        ("stcharles", 43.3025, 5.3801, 16.0, "MAP-04 · Marseille, Saint-Charles : un seul rond"),
    ):
        open_link(f"/carte?lat={lat}&lon={lon}&z={z}", "", 1, 12)
        shot(f"voir-carte-{name}", note)


@part("stations")
def _():
    for name, q, note, want in (
        ("foch", "Foch Lyon", "MAP-03 · Foch à Lyon : des passages, pas de « trafic normal », la A une fois", None),
        ("massena", "Massena Lyon", "MAP-03 · Masséna à Lyon", None),
        ("valmy", "Valmy Lyon", "PERF-03 · Valmy à Lyon", None),
        ("capitole", "Capitole", "MAP-03 · Capitole à Toulouse", None),
        ("bordeaux", "Hotel de Ville Bordeaux", "MAP-03 · Hôtel de Ville à Bordeaux", None),
        ("blanche", "Place de Clichy", "UX-31 · la fiche d'une station", None),
        ("gdl", "Paris Gare de Lyon", "GARE-01, TRAIN-02 · TGV et RER ensemble, séparés par sorte", r"RER|Grandes lignes|TGV"),
        ("laval", "Laval", "TRAIN-01 · la gare de Laval et ses trains", None),
        ("brigue", "La Brigue", "TRAIN-01 · La Brigue", None),
        ("malesherbes", "Malesherbes", "QA-02 · « Partez dans… » selon la marche", None),
        ("lazare", "Saint-Lazare", "UX-31 · le pôle Saint-Lazare", None),
    ):
        if os.environ.get("STATIONS") and name not in os.environ["STATIONS"].split(","):
            continue
        c0 = "48.2957&lon=2.4120" if name == "malesherbes" else "48.8566&lon=2.3522"
        open_link(f"/carte?lat={c0}&z=14.{len(shots) % 9}", "map-rest-search", 2, 6)
        if not tap_id("map-rest-search", 1.5, 15):
            tap_id("map-search", 1)
        sh("input text '" + q.replace(" ", "%s") + "'")
        time.sleep(4)  # la saisie de l'émulateur est lente : la liste de tout le texte, pas celle de ses premières lettres
        r = find("map-search-station-0", 35) or find("map-search-place-0", 2)
        if not r:
            shot(f"voir-fiche-{name}-rien", note)
            check(f"{note.split(' · ')[0]} : « {q} » trouvée", False)
            continue
        t0 = time.time()
        tap(r, 0)
        ok = find("map-card-next", 25)
        k, _b = text(r"^\d+(, \d+)*( ?min| ?h)?$|^\d+:\d\d|à l’approche|Aucun", 15)
        took = time.time() - t0
        time.sleep(3)
        shot(f"voir-fiche-{name}", f"{note} (lue en {took:.0f} s sur l'émulateur)")
        check(f"{note.split(' · ')[0]} : la fiche de « {q} » montre des passages", bool(ok and k) and "Aucun" not in k, k or "")
        all_text = " ".join(k[5:] for k in nodes() if k.startswith("text:"))
        if name in ("foch", "massena", "valmy", "capitole", "bordeaux"):
            check(f"MAP-03 : pas de « trafic normal » inventé ({q})", "Trafic normal" not in all_text)
        g = find("map-card-grab", 3)
        if g:
            drag(g["x"], g["y"], g["x"], H * 0.14, 0.15)
            time.sleep(2.5)
            shot(f"voir-fiche-{name}-grand", note + " (agrandie)")
            if want:
                all_text = " ".join(k[5:] for k in nodes() if k.startswith("text:"))
                check(f"{note.split(' · ')[0]} : les sortes de trains", bool(re.search(want, all_text)), all_text[:160])
        if not tap_id("map-card-close", 1.5, 2) and find("map-pin-go", 1):
            back()


@part("lot7")
def _():
    """Lot 7 (retours du 22/12), avec les vrais horaires : la fiche à trois hauteurs, Prévenir, la gare et ses bus, les anneaux."""
    from urllib.parse import quote
    sh(f"pm grant {PKG} android.permission.POST_NOTIFICATIONS; pm grant {PKG} android.permission.SCHEDULE_EXACT_ALARM")
    set_storage({"map_offline_offer": "1", "news_seen": "14.0"})
    texts = lambda: [k[5:] for k in nodes() if k.startswith("text:")]
    for name, lat, lon, z in (("chatelet", 48.8605, 2.3468, 14.6), ("montparnasse", 48.8422, 2.3209, 15.0), ("jean-mace", 45.7461, 4.8425, 15.2), ("ermont", 48.9808, 2.2712, 14.6)):
        open_link(f"/carte?lat={lat}&lon={lon}&z={z}", "", 1, 14)
        shot(f"voir-lot7-carte-{name}", f"MAP-10 · {name} : l'anneau du pôle a une couleur par ligne")

    def station(q, name):
        open_link(f"/carte?lat=48.8566&z=14.{len(shots) % 9}&lon=2.3522", "map-rest-search", 2, 6)
        if not tap_id("map-rest-search", 1.5, 15):
            tap_id("map-search", 1)
        sh("input text '" + q.replace(" ", "%s") + "'")
        time.sleep(4)
        r = find("map-search-station-0", 35)
        tap(r, 0)
        ok = find("map-card-next", 25)
        time.sleep(4)
        shot(f"voir-lot7-fiche-{name}", f"FICHE-01 · {q} en réduit")
        check(f"FICHE-01 : la fiche de {q}", bool(ok))
        return ok

    # --- trois hauteurs
    if station("Chatelet Les Halles", "chatelet"):
        b = find("map-card", 3)
        rows = [k for k in nodes() if k.startswith("id:map-card-line-") or k.startswith("map-card-line-")]
        check("MAP-10 : toutes les lignes de Châtelet - Les Halles", len(set(rows)) >= 7, ", ".join(sorted(set(rows)))[:200])
        if b and "top" in b:
            check("FICHE-02 : en réduit, la moitié de l'écran au plus", H - b["top"] <= H * .56, f"{(H - b['top']) / H:.0%}")
        g = find("map-card-grab", 3)
        if g:
            drag(g["x"], g["y"], g["x"], H * 0.12, 0.15)
            time.sleep(2.5)
            shot("voir-lot7-fiche-grande", "FICHE-02 · tirée vers le haut : la grande hauteur")
            check("FICHE-02 : la grande hauteur", bool(find("map-card-big", 3)))
            drag(W / 2, H * .75, W / 2, H * .35, 0.2)
            shot("voir-lot7-fiche-defile", "FICHE-02 · le contenu défile, avec ses fondus")
        tap_id("map-card-close", 2, 3)
    # --- Prévenir
    if station("Louvre Rivoli", "louvre"):
        r = find("map-card-line-1", 5)
        if r:
            tap({"x": W * .3, "y": r["y"]}, 2.5)
        shot("voir-lot7-prevenir", "ALERTE-01 · Prévenir")
        ok = bool(find("map-warn-which", 4))
        check("ALERTE-01 : la feuille s'ouvre", ok)
        if ok:
            tap_id("map-warn-which", 1.5)
            shot("voir-lot7-prevenir-menu", "ALERTE-01 · le menu : cinq métros et « Plus tard… »")
            m, go = find("map-warn-menu--1", 3), find("map-warn-go", 1)
            if m and go and "bottom" in m:
                check("ALERTE-01 : le menu ne couvre pas le bouton bleu", m["bottom"] <= go["top"] + 2, f"{m['bottom']:.0f} / {go['top']:.0f}")
            tap(m, 6)
            shot("voir-lot7-plus-tard", "ALERTE-01 · Plus tard : la roue et les vrais horaires")
            k, _b = text(r"^\d+:\d\d$", 4)
            check("ALERTE-01 : la fiche horaire donne des métros", bool(find("map-warn-around-0", 6)), k or "")
            tap_id("map-warn-choose", 2)
            shot("voir-lot7-prevu", "ALERTE-01 · l'horaire prévu choisi")
            tap_id("map-warn-go", 4)
            shot("voir-lot7-note", "ALERTE-01 · « C'est noté »")
            k, _b = text(r"C.est noté, (\d+:\d\d)", 5)
            check("ALERTE-01 : la confirmation dit l'heure", bool(k), k or "")
            al = sh("dumpsys alarm | grep -c " + PKG)
            print("  alarmes posées :", al.strip())
            tap_id("map-warn-cancel", 2)
            check("ALERTE-01 : « Ne plus me prévenir » ferme la feuille", not find("map-warn-sheet", 1))
    # --- Suivre, puis retour : les autres stations ne restent pas pâles (MAP-12)
    if station("Abbesses", "abbesses"):
        shot("voir-lot7-map12-avant", "MAP-12 · Abbesses, avant « Suivre »")
        tap_id("map-follow-line", 5)
        shot("voir-lot7-map12-suivre", "MAP-12 · « Suivre » la 12")
        back()
        time.sleep(3)
        if find("map-card-close", 2):
            tap_id("map-card-close", 3)
        shot("voir-lot7-map12", "MAP-12 · de retour : les autres stations comme avant")
    # --- la gare et ses bus
    try:
        open_link("/horaires", "timetable-search", 3, 8)
        tap_id("timetable-search", 1.5)
        sh("input text 'ermont%seaubonne'")
        time.sleep(7)
        sh("input keyevent KEYCODE_BACK")  # le clavier
        k, b = text(r"^Ermont - Eaubonne$", 10)
        tap(b, 10)
        shot("voir-lot7-gare", "HOR-07, HOR-08 · Ermont - Eaubonne, départs")
        tap_id("gare-tab-arrivees", 6)
        shot("voir-lot7-gare-arrivees", "HOR-07 · Ermont - Eaubonne, arrivées")
        tx = " ".join(texts())
        check("HOR-07 : aucun faux train", not re.search(r"Marseille|Genève|Milano|Dijon", tx), tx[:160])
        tap_id("gare-tab-departs", 3)
        sh(f"input swipe {W // 2} {int(H * .8)} {W // 2} {int(H * .1)} 250; input swipe {W // 2} {int(H * .8)} {W // 2} {int(H * .1)} 250")
        time.sleep(2)
        shot("voir-lot7-gare-bas", "HOR-08 · en bas : les bus de la gare")
        k, _b = text(r"^Les \d+ lignes$", 3)
        tap_id("gare-passages", 9)
        shot("voir-lot7-bus", "HOR-08 · la page des bus")
        k2, _b = text(r"· \d+ lignes$", 4)
        check("HOR-08 : le nombre annoncé est celui de la page", bool(k and k2) and re.findall(r"\d+", k)[0] == re.findall(r"(\d+) lignes", k2)[0], f"{k} / {k2}")
    except Exception as e:  # noqa: BLE001
        check("HOR-08 : la page de la gare", False, repr(e)[:200])
    # --- Anniversaires et la barre du haut
    sh(f"pm grant {PKG} android.permission.READ_CONTACTS")
    home()
    open_link("/reglages/anniversaires", "birthday-import", 2, 8)
    y0 = (find("birthday-display", 3) or {}).get("y")
    seen = set()
    for _i in range(4):
        tap_id("birthday-import", 0.3)
        seen.add((find("birthday-display", 3) or {}).get("y"))
    shot("voir-lot7-anniversaires", "BUG-21 · la réponse dans la ligne ; UI-01 · l'heure lisible")
    check("BUG-21 : la page ne bouge pas", seen == {y0}, f"{y0} → {seen}")


@part("feuille")
def _():
    """FICHE-04 (vidéo du 22/12) : le doigt posé, à mi-chemin : jamais de vide sous la liste, rien ne saute au lâcher."""
    set_storage({"map_offline_offer": "1", "news_seen": "14.0"})
    open_link("/carte?lat=48.8762&lon=2.3255&z=14.6", "map-rest-search", 2, 8)
    shot("voir-feuille-carte", "La largeur des tracés, 15 % plus fine")
    tap_id("map-rest-search", 1.5, 15)
    sh("input text 'saint%slazare'")
    time.sleep(5)
    tap(find("map-search-station-0", 30), 0)
    find("map-card-next", 25)
    time.sleep(5)
    shot("voir-feuille-1-reduite", "Réduite")
    tr = [k for k in nodes() if re.search(r"^text:\d\d:\d\d$", k)]
    after = [k[5:] for k in nodes() if k.startswith("text:")]
    if tr:  # la ligne d'un train dit où il va
        i = after.index(tr[0][5:])
        check("FICHE-04 : le train réduit a sa destination", any(len(w) > 3 and not w.isupper() and "heure" not in w for w in after[i + 1:i + 3]), " / ".join(after[i:i + 4]))
    x = W // 2

    def hold(y0, ys, name):
        sh(f"input motionevent DOWN {x} {int(y0)}")
        y = y0
        for k, y1 in enumerate(ys):
            for i in range(1, 7):
                sh(f"input motionevent MOVE {x} {int(y + (y1 - y) * i / 6)}")
            y = y1
            time.sleep(1)
            shot(f"voir-feuille-{name}-{k + 1}", f"Doigt posé, {name}, étape {k + 1}")
        sh(f"input motionevent UP {x} {int(y)}")
        time.sleep(2.5)

    hold(H * .85, [H * .77, H * .68, H * .5], "2-monte")
    shot("voir-feuille-3-grande", "Lâchée : en grand")
    check("FICHE-04 : tirer la liste agrandit la feuille", bool(find("map-card-big", 3)))
    b0 = (find("map-card-grab", 3) or {}).get("y")
    drag(x, H * .85, x, H * .3, 0.25)
    drag(x, H * .85, x, H * .3, 0.25)
    time.sleep(2)
    b1 = (find("map-card-grab", 3) or {}).get("y")
    check("FICHE-04 : en grand la liste défile, la feuille ne bouge pas", b0 is not None and b0 == b1, f"{b0} / {b1}")
    shot("voir-feuille-4-defilee", "En grand, liste défilée")
    # le bug de la vidéo : liste tout en bas, on tire vers le bas pour relire plus haut
    for _i in range(3):
        drag(x, H * .85, x, H * .25, 0.2)
    time.sleep(2)
    shot("voir-feuille-4b-tout-en-bas", "En grand, tout en bas")
    drag(x, H * .5, x, H * .68, 0.6)
    time.sleep(2)
    b2 = (find("map-card-grab", 3) or {}).get("y")
    shot("voir-feuille-4c-remonte", "La liste remonte, la feuille reste en grand")
    check("FICHE-04 : remonter la liste ne réduit pas la feuille", b0 is not None and b0 == b2 and bool(find("map-card-big", 2)), f"{b0} / {b2}")
    for _i in range(5):
        drag(x, H * .4, x, H * .55, 0.4)
        if not find("map-card-big", 1):
            break
    time.sleep(2)
    for _i in range(4):
        if find("map-card-mid", 1):
            break
        drag(x, H * .4, x, H * .75, 0.4)
        time.sleep(1.5)
    check("FICHE-04 : liste en haut, tirer encore réduit la feuille", bool(find("map-card-mid", 2)))
    hold(H * .85, [H * .5], "4d-remonte")
    g = find("map-card-grab", 3)
    hold(g["y"] + 60, [H * .3, H * .45], "5-descend")
    shot("voir-feuille-6-reduite", "Lâchée : réduite, liste revenue en haut")
    check("FICHE-04 : redescendue, réduite", bool(find("map-card-mid", 3)))


@part("ouvrir")
def _():
    """FICHE-05 et FICHE-06 (photo et vidéo du 22/12, 16 h 45) : une station s'ouvre à chaque fois qu'on la touche, et la
    feuille posée en bas ne montre que le nom et les lignes."""
    from PIL import Image
    set_storage({"map_offline_offer": "1", "news_seen": "14.0"})
    open_link("/carte?lat=48.8762&lon=2.3255&z=14.6", "map-rest-search", 2, 8)
    tap_id("map-rest-search", 1.5, 15)
    sh("input text 'saint%slazare'")
    time.sleep(5)
    tap(find("map-search-station-0", 30), 0)
    find("map-card-next", 25)
    time.sleep(4)
    shot("voir-ouvrir-0", "Saint-Lazare, ouverte par la recherche")
    if not find("map-card-grab", 5):
        raise RuntimeError("la recherche n'a pas ouvert la station")
    x_ok = []

    def close(i):
        """La croix ; si elle ne ferme pas, le bouton retour, pour que la suite parte d'une carte sans feuille."""
        b = find("map-card-close", 4)
        time.sleep(1)
        b = find("map-card-close", 2) or b  # sa place une fois la feuille posée
        tap(b, 2)
        x_ok.append(not find("map-card-close", 0.5))
        print(f"  croix {i} : {b} → {'fermée' if x_ok[-1] else 'encore ouverte'}")
        if not x_ok[-1]:
            shot(f"voir-ouvrir-croix-{i}", "la croix n'a pas fermé")
            back()
            time.sleep(1.5)

    def where():
        """Le rond bleu nuit d'une station, le plus près du milieu de la carte (la carte se recentre quand la feuille part)."""
        adb("shell", "screencap -p /sdcard/o.png")
        adb("pull", "/sdcard/o.png", "/tmp/o.png")
        im = Image.open("/tmp/o.png").convert("RGB")
        cells: dict = {}
        for y in range(int(H * .15), int(H * .68), 3):
            for x in range(int(W * .1), int(W * .82), 3):
                r, g, b = im.getpixel((x, y))
                if abs(r - 26) < 10 and abs(g - 42) < 10 and abs(b - 94) < 12:
                    cells.setdefault((x // 40, y // 40), []).append((x, y))
        big = [c for c, v in cells.items() if len(v) > 45]
        if not big:
            return None
        cx, cy = min(big, key=lambda c: (c[0] * 40 + 20 - W * .43) ** 2 + (c[1] * 40 + 20 - H * .47) ** 2)
        pts = [p for i in (-1, 0, 1) for j in (-1, 0, 1) for p in cells.get((cx + i, cy + j), [])]
        return {"x": sum(p[0] for p in pts) / len(pts), "y": sum(p[1] for p in pts) / len(pts)}

    close("0")
    at = where()
    ok = []
    for i in range(12):
        print("  toucher", i, at)
        tap(at, 0.2)
        g = None
        for _k in range(6):
            time.sleep(0.6)
            g = find("map-card-grab", 1)
            if g and g["y"] < H * .75:
                break
        ok.append(bool(g and g["y"] < H * .75))
        if not ok[-1]:
            shot(f"voir-ouvrir-rate-{i}", "FICHE-06 · la station touchée ne s'ouvre pas")
            if i > 2 and not any(ok):
                break
        elif i < 11:
            close(i + 1)
        at = where() or at
    check("la croix ferme la feuille à chaque fois", all(x_ok), f"{sum(x_ok)}/{len(x_ok)}")
    check("FICHE-06 : la station s'ouvre à chaque fois", all(ok), f"{sum(ok)}/{len(ok)}")
    g = find("map-card-grab", 3)
    if not g:
        tap(where(), 3)
        g = find("map-card-grab", 3)
    drag(W // 2, g["y"] + 40, W // 2, g["y"] + 40 + H * .22, 0.6)
    time.sleep(2)
    shot("voir-ouvrir-basse", "FICHE-05 · posée en bas : le nom et les lignes, rien de coupé")
    low = find("map-card-grab", 3)
    check("FICHE-05 : posée en bas", bool(low and low["y"] > H * .75), str(low))
    tap(where(), 2.5)
    g = find("map-card-grab", 3)
    shot("voir-ouvrir-retouchee", "FICHE-06 · retoucher la station la rouvre à sa taille normale")
    check("FICHE-06 : retoucher la station la remonte", bool(g and g["y"] < H * .75), str(g))


@part("traces")
def _():
    set_storage({"map_offline_offer": "1", "news_seen": "14.0"})
    for name, lat, lon, z in (("paris", 48.862, 2.345, 12.3), ("opera", 48.875, 2.338, 13.7), ("chatelet", 48.861, 2.347, 14.3), ("michel", 48.8535, 2.3455, 15.8), ("gdl", 48.846, 2.370, 13.9), ("etoile", 48.874, 2.295, 14.3), ("colombes", 48.913, 2.255, 13.9), ("epinay", 48.958, 2.33, 13.9), ("kennedy", 48.853, 2.2835, 15.3), ("invalides", 48.8622, 2.3146, 16.2)):
        open_link(f"/carte?lat={lat}&lon={lon}&z={z}", "", 1, 12)
        shot(f"voir-traces-{name}", f"MAP-13 · {name} : les courbes, côte à côte")


@part("position")
def _():
    for p in ("ACCESS_FINE_LOCATION", "ACCESS_COARSE_LOCATION"):
        sh(f"pm revoke {PKG} android.permission.{p}")
    sh(f"am start -W -n {PKG}/.MainActivity")
    find("home-tab-telephone", 90)
    open_link("/carte", "map-rest", 3, 8)
    refused = False
    for i in range(3):
        if not tap_id("map-locate", 2, 6):
            tap_id("map-rest-locate", 2, 4)
        k, b = text(r"Don.t allow|Ne pas autoriser|Refuser", 5)
        if b:
            tap(b, 2)
        shot("voir-map06-refus", "MAP-06 · sans l'autorisation : un message et « Ouvrir les réglages »")
        if text(r"Localisation refusée|Ouvrir les réglages", 3)[0]:
            refused = True
            break
    check("MAP-06 : le refus est dit", refused)
    for p in ("ACCESS_FINE_LOCATION", "ACCESS_COARSE_LOCATION"):
        sh(f"pm grant {PKG} android.permission.{p}")
    sh("cmd location set-location-enabled true; settings put secure location_mode 3; appops set com.android.shell android:mock_location allow; appops set 2000 android:mock_location allow")
    for pv in ("gps", "network", "fused"):
        print(" ", pv, adb("shell", f"cmd location providers add-test-provider {pv} 2>&1; cmd location providers set-test-provider-enabled {pv} true 2>&1")[:160])
    import threading
    stop = threading.Event()

    def gps():  # Abbesses ; l'émulateur ne garde pas une position donnée une seule fois
        while not stop.is_set():
            adb("emu", "geo", "fix", "2.3380", "48.8845")
            for pv in ("gps", "network", "fused"):
                adb("shell", f"cmd location providers set-test-provider-location {pv} --location 48.8845,2.3380 --accuracy 10")
            stop.wait(1.5)
    threading.Thread(target=gps, daemon=True).start()
    sh(f"am start -W -n {PKG}/.MainActivity")
    find("home-tab-telephone", 60)
    open_link("/carte", "map-rest", 3, 8)
    tap_id("map-locate", 14, 6) or tap_id("map-rest-locate", 14, 4)
    shot("voir-map06-ici", "MAP-06 · avec l'autorisation : la carte va à ma position (Abbesses)")
    check("MAP-06 : les stations proches, autour d'Abbesses", bool(text(r"Abbesses|Pigalle|Blanche|Lamarck", 8)[0]))
    stop.set()


@part("accueil")
def _():
    set_storage({"phone_shortcuts_v1": json.dumps(["timetables", "map", "weather", "alerts", "journey"]),
                 "phone_shortcuts_grand_v1": json.dumps(["timetables"]), "phone_shortcuts_wide_v1": json.dumps(["alerts"]),
                 "screen_tiles_v1": json.dumps(["message", "birthday", "alarm", "pause"]), "map_offline_offer": "1", "news_seen": "14.0"})
    sh(f"am start -W -n {PKG}/.MainActivity")
    t = find("home-tab-telephone", 90)
    time.sleep(3)
    b = find("quick-birthday", 3)
    if not b:
        sh(f"input swipe {W // 2} {int(H * .75)} {W // 2} {int(H * .35)} 500")
        time.sleep(1.5)
    shot("voir-ux09-tuile", "UX-09 · la tuile Anniversaire : le prénom, puis quand")
    check("UX-09 : le prénom en titre", bool(text(r"^Maman$", 3)[0]) and bool(text(r"^Dans \d+ jours$", 3)[0]))
    sh(f"input swipe {W // 2} {int(H * .35)} {W // 2} {int(H * .75)} 400")
    tap(find("home-tab-telephone", 5) or t, 4)
    shot("voir-telephone", "Mes transports : les tuiles")
    c = find("phone-timetables", 15)
    if c:
        sh(f"input swipe {int(c['x'])} {int(c['y'])} {int(c['x'])} {int(c['y'])} 900")
        time.sleep(2)
        shot("voir-bug20d-appui-long", "BUG-20D · l'appui long ouvre le menu, pas Fiches horaires")
        check("BUG-20D : l'appui long n'ouvre pas la page", bool(find("shortcut-menu-change", 4) or find("shortcut-menu-settings", 1)))
        if tap_id("shortcut-menu-settings", 3, 4):
            shot("voir-ux30-taille", "UX-30 · la feuille de la tuile : l'aperçu, les quatre tailles, la gare")
            back()
        close_focus() if find("tile-focus-backdrop", 1) else None
    # Personnaliser cette page
    k, b = text(r"^Personnaliser", 2)
    for _i in range(4):
        if b:
            break
        sh(f"input swipe {W // 2} {int(H * .8)} {W // 2} {int(H * .3)} 400")
        time.sleep(1.2)
        k, b = text(r"^Personnaliser", 2)
    if tap(b, 3):
        shot("voir-ux20-personnaliser", "UX-20, NAV-04 · Personnaliser cette page, le fondu de la feuille")
        sh(f"input swipe {W // 2} {int(H * .8)} {W // 2} {int(H * .5)} 400")
        time.sleep(1.5)
        shot("voir-nav04-fondu", "NAV-04 · le fondu quand la feuille défile")
        back()
    else:
        check("UX-20 : « Personnaliser » trouvé", False)


@part("taille")
def _():
    """BUG-20C : on tire le coin d'une tuile : elle grandit, reste là, ne recouvre personne, puis revient."""
    set_storage({"phone_shortcuts_v1": json.dumps(["timetables", "alerts", "weather"]), "phone_shortcuts_grand_v1": json.dumps([]),
                 "phone_shortcuts_wide_v1": json.dumps([]), "map_offline_offer": "1", "news_seen": "14.0"})
    sh(f"am start -W -n {PKG}/.MainActivity")
    tap(find("home-tab-telephone", 90), 5)
    keys = ("phone-timetables", "phone-alerts", "phone-weather")

    def tiles():
        n = nodes()
        return {k: pick(n, k) for k in keys if pick(n, k)}

    def overlap(t):
        v = list(t.values())
        return any(a["left"] < b["left"] + b["w"] - 6 and b["left"] < a["left"] + a["w"] - 6 and a["top"] < b["top"] + b["h"] - 6 and b["top"] < a["top"] + a["h"] - 6
                   for i, a in enumerate(v) for b in v[i + 1:])

    def pull(key, dx, dy, name, note):
        c = find(key, 8)
        if not c:
            back()
            c = find(key, 8)
        if not c:
            return None
        sh(f"input swipe {int(c['x'])} {int(c['y'])} {int(c['x'])} {int(c['y'])} 900")
        time.sleep(2.5)  # le menu et l'arc finissent leur ressort (l'émulateur dessine 9 images par seconde)
        n = nodes()
        arc = pick(n, "tile-arc")
        print("  arc", arc, "menu", {k: v for k, v in n.items() if k.startswith("shortcut-menu")}, "tuile", pick(n, key), flush=True)
        if not arc:
            return None
        tl = pick(n, key)  # uiautomator se trompe sur l'arc (vue déplacée par une transformation) : il est au coin de la tuile
        arc = {"x": tl["left"] + tl["w"] - 6, "y": tl["top"] + tl["h"] - 6}
        shot(f"voir-taille-{name}-avant", note + " (avant)")
        p1 = subprocess.Popen(["adb", "shell", f"input swipe {int(arc['x'])} {int(arc['y'])} {int(arc['x'] + dx)} {int(arc['y'] + dy)} 3500"])
        time.sleep(2.2)
        shot(f"voir-taille-{name}-pendant", note + " (doigt posé)")
        p1.wait(30)
        time.sleep(1.5)
        shot(f"voir-taille-{name}-tenue", note + " (menu ouvert)")
        sh(f"input tap {W // 2} {int(H * .9)}")
        time.sleep(2)
        shot(f"voir-taille-{name}", note)
        return tiles()

    a = tiles()
    w0 = a.get("phone-timetables", {}).get("w", 0)
    b = pull("phone-timetables", w0 * 1.3, 0, "large", "BUG-20C · la tuile Horaires tirée vers la droite")
    check("BUG-20C : tirée à droite, elle s'élargit", bool(b) and b.get("phone-timetables", {}).get("w", 0) > w0 * 1.5, f"{w0} → {b and b.get('phone-timetables', {}).get('w')}")
    check("BUG-20C : les trois tuiles sont là, aucune ne se chevauche", bool(b) and len(b) == len(a) and not overlap(b))
    b = pull("phone-timetables", 0, w0 * 1.3, "grand", "BUG-20C · puis vers le bas")
    check("BUG-20C : tirée en bas, elle grandit", bool(b) and (b.get("phone-timetables") or {}).get("h", 0) > (a.get("phone-timetables") or {}).get("h", 1) * 1.5)
    check("BUG-20C : toujours aucune tuile perdue ni recouverte", bool(b) and len(b) == len(a) and not overlap(b))
    b = pull("phone-timetables", -w0 * 1.4, -w0 * 1.4, "retour", "BUG-20C · puis revenue petite")
    check("BUG-20C : elle revient à sa taille", bool(b) and abs(b.get("phone-timetables", {}).get("w", 0) - w0) < 12 and not overlap(b), f"{b and b.get('phone-timetables', {}).get('w')}")


@part("trajet")
def _():
    sh("rm -f /sdcard/t.mp4")
    rec = subprocess.Popen(["adb", "shell", "screenrecord --time-limit 40 --bit-rate 6000000 /sdcard/t.mp4"])
    import urllib.parse as up
    end = lambda n, lon, lat: up.quote(json.dumps({"id": f"{lon:.5f};{lat:.5f}", "name": n}))  # noqa: E731
    open_link(f"/itineraire?from={end('Abbesses', 2.3380, 48.8845)}&to={end('Gare de Lyon', 2.3735, 48.8443)}", "", 1, 25)
    shot("voir-map08bis-vignette", "MAP-08 bis · la vignette du trajet")
    rec.wait(timeout=60)
    adb("pull", "/sdcard/t.mp4", os.path.join(OUT, "voir-map08bis.mp4"), timeout=90)


@part("pages")
def _():
    for path, name, note in (
        ("/reglages/notifications", "notifications", "NAV-03, DS-06 · l'en-tête et les titres de groupe"),
        ("/reglages/reveil-telephone", "reveil-telephone", "NAV-01 · Réveil du téléphone s'ouvre"),
        ("/reglages/objet", "objet", "UX-04 · L'objet"),
        ("/reglages/hors-ligne", "hors-ligne", "UX-04 · Hors ligne, sans « Supprimer » quand il n'y a rien"),
        ("/reglages/mes-cadrans", "mes-cadrans", "B9 · Mes cadrans, sans +"),
        ("/reglages/carte", "carte-reglages", "MAP-08 · l'aperçu de Réglages › Carte"),
        ("/reglages/mesures", "mesures", "PERF-01 · les trois mesures"),
        ("/horaires", "horaires", "HOR-02 · Fiches horaires"),
        ("/settings", "reglages", "DS-01 · un seul nom, un seul numéro"),
    ):
        open_link(path, "", 1, 8)
        shot(f"voir-page-{name}", note)
        if name == "notifications":
            sh(f"input swipe {W // 2} {int(H * .8)} {W // 2} {int(H * .25)} 400")
            time.sleep(1.5)
            k, b = text(r"^Réveil du téléphone", 4)
            tap(b, 5)
            shot("voir-nav01-ligne", "NAV-01 · en touchant la ligne depuis Notifications")
            check("NAV-01 : la ligne ouvre sa page", not text(r"^Heures de silence", 1)[0], "")
    # MAP-08 : l'aperçu ne se redessine pas tout seul : deux photos à 6 s d'écart, identiques
    open_link("/reglages/carte", "", 1, 12)
    shot("voir-map08-a", "MAP-08 · l'aperçu")
    time.sleep(6)
    shot("voir-map08-b", "MAP-08 · l'aperçu, 6 s plus tard")
    try:
        from PIL import Image, ImageChops
        a, b2 = (Image.open(os.path.join(OUT, f"voir-map08-{x}.png")).convert("L").crop((0, 120, W, int(H * .5))) for x in "ab")
        diff = sum(1 for p in ImageChops.difference(a, b2).getdata() if p > 24)
        check("MAP-08 : l'aperçu ne bouge plus", diff < 400, f"{diff} points changés")
    except Exception as e:  # noqa: BLE001
        print("comparaison impossible", e)
    # BUG-20A/B : une page courte ne défile pas sous le doigt
    for path in ("/reglages/carte-station", "/reglages/ecran-veille", "/reglages/langue"):
        open_link(path, "", 1, 6)
        n0 = {k: v for k, v in nodes().items() if k.startswith("text:") and v}
        x, y = W // 2, int(H * .7)
        sh(f"input motionevent DOWN {x} {y}; " + "; ".join(f"input motionevent MOVE {x} {y - 40 * i}" for i in range(1, 9)))
        n1 = {k: v for k, v in nodes().items() if k.startswith("text:") and v}
        sh(f"input motionevent UP {x} {y - 320}")
        both = [k for k in n0 if k in n1]
        mv = max((abs(n0[k]["y"] - n1[k]["y"]) for k in both), default=0)
        if path != "/reglages/langue":
            check(f"BUG-20A/B : {path} ne bouge pas (rien à faire défiler)", mv <= 3, f"{mv:.0f} points")
        else:
            check("BUG-20A/B : une page longue défile bien", mv > 60, f"{mv:.0f} points")


@part("qa02")
def _():
    open_link("/reglages/reveils", "", 1, 7)
    if not tap_id("alarm-add", 3, 6):
        tap(text(r"Ajouter", 3)[1], 3)
    shot("voir-qa02-nouveau", "QA-02 · Nouveau réveil")
    tap_id("alarm-label-input", 3, 6)
    shot("voir-qa02-clavier", "QA-02 (1) · le clavier ouvert : les roues de l'heure restent")
    check("QA-02 (1) : les roues restent avec le clavier", bool(find("alarm-hour", 4)))
    back()
    b = find("alarm-sheet", 4)
    if b:
        drag(W / 2, b["top"] + 20 * DP, W / 2, H * .97, 0.1)
        time.sleep(2)
        check("QA-02 (2) : la feuille descend par la poignée", not find("alarm-sheet", 1))
        shot("voir-qa02-fermee", "QA-02 (2) · la feuille fermée en la glissant")


@part("lecteur")
def _():
    """A11Y-01 : ce que TalkBack lirait. Un bouton sans texte ni nom (ni dans ce qu'il contient) est muet."""
    import xml.etree.ElementTree as ET2
    mute_all = {}
    for path, name in (("/dashboard", "accueil"), ("/carte", "carte"), ("/itineraire", "trajet"), ("/horaires", "horaires"), ("/settings", "réglages"),
                       ("/mon-ecran", "réglages de l'écran"), ("/reglages/reveils", "réveils"), ("/reglages/envoyer", "envoyer"), ("/departs", "mes lieux")):
        open_link(path, "", 1, 7)
        nodes()
        try:
            root = ET2.fromstring(LAST["xml"])
        except Exception:  # noqa: BLE001
            continue
        tot, mute = 0, []
        for n in root.iter("node"):
            if n.get("clickable") != "true" or n.get("package") != PKG:
                continue
            tot += 1
            said = " ".join((m.get("text") or "") + (m.get("content-desc") or "") for m in n.iter("node")).strip()
            if not said:
                mute.append((n.get("resource-id") or n.get("class", "")).split("/")[-1] + " " + n.get("bounds", ""))
        mute_all[name] = (tot, mute)
        print(f"  lecteur d'écran · {name} : {tot} boutons, {len(mute)} muets {mute[:8]}", flush=True)
    bad = {k: v[1] for k, v in mute_all.items() if v[1]}
    check("A11Y-01 : aucun bouton muet pour le lecteur d'écran", not bad, json.dumps(bad, ensure_ascii=False)[:600])


print("adb reverse :", adb("reverse", "--list").strip(), flush=True)
with open(os.path.join(OUT, "voir.txt"), "w", encoding="utf-8") as f:
    f.write("\n".join([("OK   " if o else "RATÉ ") + n + (f" — {d}" if d else "") for n, o, d in results] + [""] + [f"{a} : {b}" for a, b in shots]))
print(f"{sum(1 for r in results if r[1])} vérifications bonnes sur {len(results)}, {len(shots)} photos", flush=True)
