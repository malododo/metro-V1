"""V11 suite : les gestes de l'accueil essayés sur un vrai Android (un émulateur sur GitHub), avec les vrais doigts d'Android
(adb input) et non une souris de navigateur. Chaque essai dit en clair ce qu'il vérifie ; une photo par étape.

  python android_gestures.py <dossier des photos> <journal du serveur>

Sort avec le code 1 si un geste ne marche pas (la publication de la mise à jour s'arrête alors).
"""
import json
import os
import re
import subprocess
import sys
import time
import xml.etree.ElementTree as ET

PKG = "com.emergent.metroeink.cero7c"
OUT = sys.argv[1] if len(sys.argv) > 1 else "/tmp/android-shots"
LOG = sys.argv[2] if len(sys.argv) > 2 else ""
os.makedirs(OUT, exist_ok=True)
LAST = {"xml": ""}  # le dernier écran lu (gardé avec chaque photo, pour comprendre un raté)
results: list[tuple[str, bool, str]] = []  # (essai, réussi, détail)
shots: list[tuple[str, str]] = []


def adb(*args: str, timeout: int = 60) -> str:
    try:
        return subprocess.run(["adb", *args], capture_output=True, text=True, timeout=timeout).stdout
    except subprocess.TimeoutExpired:
        return ""


def sh(cmd: str, timeout: int = 60) -> str:
    return adb("shell", cmd, timeout=timeout)


def shot(name: str, note: str) -> None:
    with open(os.path.join(OUT, f"{name}.png"), "wb") as f:
        f.write(subprocess.run(["adb", "exec-out", "screencap", "-p"], capture_output=True, timeout=60).stdout)
    shots.append((name, note))
    nodes()
    with open(os.path.join(OUT, f"{name}.xml"), "w", encoding="utf-8") as f:
        f.write(LAST["xml"])
    print(f"  photo {name} : {note}", flush=True)


def _bounds(s: str):
    m = re.findall(r"\d+", s or "")
    if len(m) != 4:
        return None
    x1, y1, x2, y2 = map(int, m)
    return {"x": (x1 + x2) / 2, "y": (y1 + y2) / 2, "w": x2 - x1, "h": y2 - y1, "top": y1, "left": x1}


def _walk_maestro(node, acc):
    a = node.get("attributes") or {}
    rid = a.get("resource-id") or ""
    if rid:
        acc.setdefault(rid.split("/")[-1], _bounds(a.get("bounds", "")))
    for c in node.get("children") or []:
        _walk_maestro(c, acc)


def nodes() -> dict:
    """Les éléments à l'écran : testID → position. D'abord uiautomator ; s'il n'y arrive pas (une animation qui ne
    s'arrête jamais), Maestro, qui n'attend pas que l'écran soit immobile."""
    for _ in range(2):
        # (le fichier effacé d'abord : sinon, quand la lecture échoue, on relisait l'écran d'avant)
        out = sh("rm -f /sdcard/ui.xml; uiautomator dump /sdcard/ui.xml >/dev/null 2>&1; cat /sdcard/ui.xml 2>/dev/null", timeout=40)
        if "<hierarchy" in out:
            acc = {}
            try:
                xml = out[out.index("<?xml") if "<?xml" in out else out.index("<hierarchy"):]
                LAST["xml"] = xml
                for n in ET.fromstring(xml).iter("node"):
                    b = _bounds(n.get("bounds", ""))
                    rid = (n.get("resource-id") or "").split("/")[-1]
                    for k in (rid, "text:" + (n.get("text") or "") if n.get("text") else "", "desc:" + (n.get("content-desc") or "") if n.get("content-desc") else ""):
                        if k and k not in acc:
                            acc[k] = b
                # une fenêtre « … ne répond pas » d'Android (émulateur lent) : « Attendre »
                if any(k.startswith("text:") and ("isn't responding" in k or "ne répond pas" in k) for k in acc):
                    w = acc.get("text:Wait") or acc.get("text:Attendre")
                    if w:
                        sh(f"input tap {int(w['x'])} {int(w['y'])}")
                        time.sleep(1.5)
                        continue
                return acc
            except Exception as e:  # noqa: BLE001
                print("  uiautomator illisible :", e)
        time.sleep(1)
    if "device" not in adb("get-state", timeout=15):
        print("::error::Le téléphone simulé s'est éteint : essai à relancer (ce n'est pas l'appli)", flush=True)
        for r in results:
            print(("OK   " if r[1] else "RATÉ ") + r[0], flush=True)
        sys.exit(3)
    print("  uiautomator n'a pas pu lire l'écran (il bouge sans arrêt) : Maestro", flush=True)
    try:
        out = subprocess.run(["maestro", "hierarchy"], capture_output=True, text=True, timeout=120).stdout
        acc = {}
        _walk_maestro(json.loads(out[out.index("{"):]), acc)
        LAST["xml"] = "(lu par Maestro)\n" + "\n".join(sorted(acc))
        return acc
    except Exception as e:  # noqa: BLE001
        print("  Maestro non plus :", e)
        return {}


# si un testID n'est pas visible pour Android, le texte ou le nom lu à voix haute de l'élément
ALT = {
    "home-tab-telephone": ["desc:Mes transports", "text:Mes transports"],
    "transport-add-line": ["text:Ajouter une ligne"],
    "shortcut-menu-change": ["text:Changer", "desc:Changer"],
    "tile-arc": ["desc:Changer la taille"],
    "tile-focus-backdrop": ["desc:Fermer"],
}


def pick(n: dict, test_id: str):
    for k in [test_id, *ALT.get(test_id, [])]:
        if n.get(k):
            return n[k]
    return None


def find(test_id: str, wait: float = 8.0):
    end = time.time() + wait
    while True:
        n = nodes()
        if pick(n, test_id):
            return pick(n, test_id)
        if time.time() > end:
            return None
        time.sleep(1)


def check(name: str, ok: bool, detail: str = "") -> bool:
    results.append((name, bool(ok), detail))
    print(("OK   " if ok else "RATÉ ") + name + (f" — {detail}" if detail else ""), flush=True)
    return bool(ok)


def tiles_asked() -> int:
    try:
        with open(LOG, encoding="utf-8", errors="replace") as f:
            return sum(1 for line in f if "/api/map/tiles/" in line and ".pbf" in line)
    except OSError:
        return -1


def home() -> None:
    sh(f"am start -W -a android.intent.action.VIEW -d 'frontend:///dashboard' {PKG}")
    time.sleep(3)


def open_link(path: str, expect: str = "", tries: int = 3, wait: float = 6) -> bool:
    """Ouvre une page de l'appli par son lien ; recommence si l'appli est restée ailleurs."""
    for _ in range(tries):
        sh(f"am start -W -a android.intent.action.VIEW -d 'frontend://{path}' {PKG}")
        time.sleep(wait)
        if not expect or find(expect, 10):
            return True
    return False


def drag(x1: float, y1: float, x2: float, y2: float, hold: float = 0.7, steps: int = 8) -> None:
    """Comme un doigt : on pose, on attend un peu (hold), puis on glisse jusqu'au bout et on lâche (un seul appel adb)."""
    cmds = [f"input motionevent DOWN {int(x1)} {int(y1)}", f"sleep {hold}"]
    for i in range(1, steps + 1):
        cmds.append(f"input motionevent MOVE {int(x1 + (x2 - x1) * i / steps)} {int(y1 + (y2 - y1) * i / steps)}")
    cmds += ["sleep 0.4", f"input motionevent UP {int(x2)} {int(y2)}"]
    sh("; ".join(cmds), timeout=90)


def close_focus() -> None:
    b = find("tile-focus-backdrop", 2)
    if b:
        sh(f"input tap {int(b['left'] + 40 * DP)} {int(b['top'] + b['h'] * 0.85)}")
        end = time.time() + 8
        while time.time() < end and pick(nodes(), "tile-focus-backdrop"):
            time.sleep(0.5)


dens = re.findall(r"\d+", sh("wm density"))
DP = (int(dens[-1]) / 160) if dens else 2.625
print(f"Écran : {sh('wm size').strip()} — densité {DP}", flush=True)

# 0. L'accueil s'ouvre, l'onglet « Mes transports ». Si l'appli n'a pas pu charger son JavaScript au tout premier
# démarrage (l'émulateur et Metro encore lents), on la relance : ce n'est pas un geste raté
tab = None
for essai in range(3):
    tab = find("home-tab-telephone", 50)
    if tab:
        break
    print(f"  l'accueil n'est pas là (essai {essai + 1}) — appli lancée : {bool(sh(f'pidof {PKG}').strip())} ; on relance", flush=True)
    sh(f"am force-stop {PKG}")
    time.sleep(2)
    sh(f"am start -W -n {PKG}/.MainActivity")
shot("a0-accueil", "L'accueil au démarrage")
print("Éléments lus sur l'accueil :", sorted(nodes())[:60], flush=True)
if check("L'accueil s'ouvre", tab is not None, "" if tab else "l'onglet « Mes transports » n'est pas apparu en 90 s"):
    sh(f"input tap {int(tab['x'])} {int(tab['y'])}")
    time.sleep(2.5)
leave = find("phone-leave", 40)  # la page se dessine lentement sur l'émulateur
if not leave:  # plus bas sur la page
    sh("input swipe 540 1600 540 900 400")
    time.sleep(1.5)
    leave = find("phone-leave", 20)
shot("a1-raccourcis", "« Mes transports » : les raccourcis au repos")
check("Les raccourcis sont là", leave is not None, "" if leave else "le raccourci « Partir » est introuvable")

if leave:
    # 1. Un appui court ne fait pas bouger le raccourci (« dès que j'en touche un il bouge sans raison »)
    before = find("phone-leave", 3) or leave
    sh(f"input tap {int(before['x'])} {int(before['y'])}")
    time.sleep(3)
    shot("b1-appui-court", "Un appui court : il s'ouvre, il ne bouge pas")
    after = find("phone-leave", 6)
    if not after:  # il a ouvert une autre page : on revient
        sh("input keyevent KEYCODE_BACK")
        after = find("phone-leave", 12)
    moved = after is None or abs(after["x"] - before["x"]) > 6 or abs(after["y"] - before["y"]) > 6
    check("Un appui court ne déplace pas le raccourci", not moved,
          "" if not moved else f"il est passé de {before['x']:.0f},{before['y']:.0f} à {after and (round(after['x']), round(after['y']))}")
    close_focus()

    # 2. Appui long puis lâché sans bouger : le menu et l'arc (« si je touche longtemps rien n'apparaît »)
    c = find("phone-leave", 4) or before
    sh(f"input swipe {int(c['x'])} {int(c['y'])} {int(c['x'])} {int(c['y'])} 900")
    find("shortcut-menu-change", 10)  # l'émulateur est lent : on attend le menu jusqu'à 10 s
    time.sleep(0.8)
    n = nodes()
    shot("c1-menu", "Appui long (0,9 s) puis lâché : le menu en verre et l'arc")
    check("Appui long → le menu apparaît", bool(pick(n, "shortcut-menu-change")), "" if pick(n, "shortcut-menu-change") else "pas de menu après l'appui long")
    check("Appui long → l'arc de taille apparaît", bool(pick(n, "tile-arc")))

    # 3. L'arc tiré à droite : la taille change, puis « − » pour revenir
    arc = pick(n, "tile-arc")
    if arc:
        sh(f"input swipe {int(arc['x'])} {int(arc['y'])} {int(arc['x'] + 90 * DP)} {int(arc['y'])} 700")
        time.sleep(2)
        shot("c2-arc", "L'arc tiré à droite : le raccourci devient large")
        # V13 : plus de « − » ; la taille elle-même est vérifiée par voir.py (partie « taille »)
    close_focus()
    gone = not pick(nodes(), "shortcut-menu-change")
    shot("c4-ferme", "Toucher à côté : tout se ferme")
    check("Toucher à côté ferme le menu", gone)

    # 4. Appui très long (2,5 s) puis lâché : le menu doit quand même venir
    c = find("phone-leave", 4) or c
    sh(f"input swipe {int(c['x'])} {int(c['y'])} {int(c['x'])} {int(c['y'])} 2500")
    find("shortcut-menu-change", 10)
    time.sleep(0.8)
    n = nodes()
    shot("d1-tres-long", "Appui très long (2,5 s) puis lâché : le menu quand même")
    check("Appui très long → le menu apparaît", bool(pick(n, "shortcut-menu-change")))
    close_focus()

    # 5. Appui long puis on glisse sur « Carte » : il change de place
    a, b = find("phone-leave", 4), find("phone-map", 4)
    if a and b:
        drag(a["x"], a["y"], b["x"], b["y"], hold=0.9)
        moved, a2, end = False, None, time.time() + 10
        while time.time() < end and not moved:
            a2 = pick(nodes(), "phone-leave")
            moved = a2 is not None and not pick(nodes(), "tile-focus-backdrop") and (abs(a2["x"] - a["x"]) > 20 or abs(a2["y"] - a["y"]) > 20)
            time.sleep(0.5)
        shot("e1-deplace", "Appui long puis glissé sur « Carte » : posé à sa nouvelle place")
        check("Glisser déplace le raccourci", moved, "" if moved else "il est resté à sa place")
        close_focus()
        # et on le remet où il était
        a3, b3 = find("phone-leave", 3), find("phone-map", 3)
        if moved and a3 and b3:
            drag(a3["x"], a3["y"], b3["x"], b3["y"], hold=0.9)
            time.sleep(1.5)
            close_focus()
    else:
        check("Glisser déplace le raccourci", False, "« Carte » introuvable")

# 10. V13 (bug de l'accueil, capture du 7/12) : l'aperçu Transport · Horloge · Maison doit toujours se poser pile sur une
# page, quel que soit le geste (glissé lent lâché à mi-chemin, lancé, onglets touchés vite, geste repris au bout) ; et une
# fois la page défilée vers le haut, la barre d'état prend la couleur du bandeau (le titre ne passe plus sous l'heure).
def pager_state():
    n = nodes()
    pg = n.get("screen-pager")
    if not pg:
        return None, None
    full = [k for k in ("pager-transport", "pager-clock", "pager-home") if n.get(k) and n[k]["w"] >= pg["w"] - 6 and abs(n[k]["left"] - pg["left"]) <= 6]
    seen = {k: (n[k]["left"], n[k]["w"]) for k in ("pager-transport", "pager-clock", "pager-home") if n.get(k)}
    return (full[0] if len(full) == 1 else None), seen


home()
et = find("home-tab-ecran", 20)
if et:
    sh(f"input tap {int(et['x'])} {int(et['y'])}")
    time.sleep(2)
pg = find("screen-pager", 20)
if pg:
    W, Y, L = pg["w"], pg["y"], pg["left"]
    tries = [
        ("glissé lent lâché à 40 %", lambda: drag(L + W * 0.8, Y, L + W * 0.4, Y, hold=0.1, steps=14)),
        ("glissé lent lâché à 60 %, retour", lambda: drag(L + W * 0.2, Y, L + W * 0.8, Y, hold=0.1, steps=14)),
        ("lancé rapide", lambda: sh(f"input swipe {int(L + W * 0.8)} {int(Y)} {int(L + W * 0.25)} {int(Y)} 90")),
        ("lancé rapide, deux fois de suite", lambda: (sh(f"input swipe {int(L + W * 0.8)} {int(Y)} {int(L + W * 0.3)} {int(Y)} 80"),
                                                     sh(f"input swipe {int(L + W * 0.8)} {int(Y)} {int(L + W * 0.3)} {int(Y)} 80"))),
        ("au bout, geste vers Mes transports puis retour", lambda: drag(L + W * 0.9, Y, L + W * 0.55, Y, hold=0.1, steps=10)),
    ]
    for name, act in tries:
        act()
        time.sleep(1.6)
        page, seen = pager_state()
        if page is None and seen is None and find("phone-leave", 6):
            # au bout (Maison), un glissement de plus passe à « Mes transports » : voulu ; on revient, l'aperçu doit être posé
            et = find("home-tab-ecran", 6)
            if et:
                sh(f"input tap {int(et['x'])} {int(et['y'])}")
                time.sleep(2.5)
            page, seen = pager_state()
            name += " : Mes transports, puis retour"
        check(f"Aperçu de l'accueil posé pile ({name})", page is not None, f"{page or 'coincé'} · {seen}")
    for tab_id in ("mode-transport", "mode-home", "mode-clock"):
        b = find(tab_id, 4)
        if b:
            sh(f"input tap {int(b['x'])} {int(b['y'])}")
            time.sleep(0.25)
    time.sleep(1.8)
    page, seen = pager_state()
    check("Aperçu de l'accueil posé pile (trois onglets touchés vite)", page == "pager-clock", f"{page or 'coincé'} · {seen}")
    shot("k1-accueil-apercu", "L'aperçu posé sur Horloge, la pilule sous Horloge, après les gestes")
    sh(f"input swipe {int(L + W * 0.5)} {int(Y + 600)} {int(L + W * 0.5)} {int(Y + 420)} 400")
    time.sleep(1.2)
    shot("k2-accueil-defile", "Accueil défilé vers le haut : la barre d'état a la couleur du bandeau, le titre ne passe plus sous l'heure")
    check("Accueil défilé : la barre d'état a son fond", bool(nodes().get("status-backdrop-0")), "")
else:
    check("Aperçu de l'accueil", False, "introuvable")

# 6. La carte : les lignes en tuiles, dessinées par le téléphone lui-même
t0 = tiles_asked()
# (pas de « logcat -c » : la carte est préparée en coulisse dès l'ouverture de l'appli, ses réglages sont écrits avant)
open_link("/carte?lat=48.8606&lon=2.347", "", 1, 12)
shot("f1-carte", "La carte à Châtelet (zoom 16) : les lignes en tuiles")
# V12 (point 2) : on mesure à chaque fois. La carte se dessine dans sa propre surface (SurfaceView de MapLibre) : c'est
# Android lui-même (SurfaceFlinger) qui donne l'heure de chaque image affichée ; une image qui arrive en retard d'un ou
# plusieurs battements de l'écran compte comme ratée. Le robot glisse, lance et zoome la carte, et relève après chaque geste.
def map_layers() -> list:
    """Les surfaces de la carte (le nom exact change selon la version d'Android : SurfaceView, sa copie « BLAST »…)."""
    return [x.strip() for x in sh("dumpsys SurfaceFlinger --list", timeout=30).splitlines() if "SurfaceView" in x and PKG in x and "Background" not in x]


def frame_times(layer: str):
    out = sh(f"dumpsys SurfaceFlinger --latency '{layer}'", timeout=30).split()
    if not out:
        return 0, []
    period = int(out[0]) if out[0].isdigit() else 16_666_667
    vals = [int(x) for x in out[1:] if x.lstrip("-").isdigit()]
    rows = [vals[i:i + 3] for i in range(0, len(vals) - 2, 3)]
    return period, [r[1] for r in rows if 0 < r[1] < 2**62]


layers = map_layers()
layer = layers[0] if layers else ""
period, seen = 16_666_667, set()


def sample():
    global period, layer
    for name in ([layer] if layer else []) + [x for x in layers if x != layer]:
        pr, ts = frame_times(name)
        if ts:
            layer, period = name, pr
            seen.update(ts)
            return


for dx, dy in ((-350, 0), (0, -450), (420, 300)):
    sh(f"input swipe 540 1300 {540 + dx} {1300 + dy} 350")
    time.sleep(1.5)
    sample()
for dx, dy in ((-500, 0), (0, 600)):  # des lancés : un glisser court et rapide, l'élan fait le reste
    sh(f"input swipe 540 1300 {540 + dx} {1300 + dy} 90")
    time.sleep(1.5)
    sample()
sh("input tap 540 1200; sleep 0.12; input tap 540 1200")  # zoom : double toucher
time.sleep(1.5)
sample()
ts = sorted(seen)
missed = 0
shown = 0
for a, b in zip(ts, ts[1:]):
    gap = b - a
    if gap > 250_000_000:  # la carte était immobile entre deux gestes : rien à compter
        continue
    shown += 1
    if gap > period * 1.5:
        missed += round(gap / period) - 1
frames = {"layer": layer[:80], "shown": shown, "missed": missed, "pct": round(100 * missed / max(1, shown + missed), 1)}
with open(os.path.join(OUT, "carte-images.json"), "w", encoding="utf-8") as f:
    json.dump(frames, f)
prev = None
try:
    with open(os.environ.get("PREV_FRAMES", ""), encoding="utf-8") as f:
        prev = json.load(f)
    if "shown" not in prev:  # l'ancien relevé (sans la surface de la carte) ne se compare pas
        prev = None
except (OSError, ValueError, TypeError):
    prev = None
print(f"Images de la carte : {frames} (avant : {prev})", flush=True)
# l'émulateur dessine sans carte graphique (lent, et variable d'une fois à l'autre) : on tolère 10 points de plus
worse = bool(prev and frames["pct"] > prev.get("pct", 100) + 10)
check("Carte : les images ratées ne montent pas", not worse,
      f"{missed} ratées pour {shown} affichées ({frames['pct']} %)" + (f", avant {prev['pct']} %" if prev else "") if shown else f"mesure indisponible sur cet émulateur ({len(layers)} surface(s) vue(s)), non bloquant")
shot("f2-carte-deplacee", "On fait glisser, on lance et on zoome la carte : les lignes suivent")
t1 = tiles_asked()
check("La carte demande ses tuiles au serveur", t1 > t0 >= 0, f"{max(t1 - t0, 0)} tuiles demandées" if t1 >= 0 else "journal du serveur illisible")
# l'élan comme Google Maps : le moteur de la carte a bien reçu ses réglages (journal « QhMapTune » du module natif)
tune = adb("logcat", "-d", "-s", "QhMapTune", timeout=30)
# V12.5 : notre élan (module natif) remplace celui du moteur, qui est alors coupé (setFlingVelocityAnimationEnabled = false)
check("Carte : l'élan est réglé (lancé et zoom qui continuent)", ("setFlingAnimationBaseTime = 300" in tune or "setFlingVelocityAnimationEnabled = false" in tune) and "setScaleVelocityAnimationEnabled = true" in tune,
      " ; ".join(x.split(": ", 1)[-1] for x in tune.strip().splitlines()[-5:]) or "aucun réglage lu")

# 7. Réglages › Transport : la page, puis une ligne glissée de « En réserve » à « Sur l'écran ». Après le lâché, toutes
# les lignes doivent être alignées (même bord, même largeur) et ne pas se chevaucher (avant : une ligne restait plus large,
# ou décalée, et un trou restait dans « En réserve »)
open_link("/reglages/transport", "transport-add-line")
n = nodes()
shot("g1-transport", "Réglages › Transport")
check("La page Transport s'ouvre", bool(pick(n, "transport-add-line")) or any(k.startswith("tline-") for k in n),
      "" if n else "écran illisible")
SUB = ("tline-down-", "tline-up-", "tline-open-", "tline-min-")


def rows(n: dict) -> list:
    return sorted(((k, b) for k, b in n.items() if k.startswith("tline-") and not k.startswith(SUB) and b), key=lambda kb: kb[1]["top"])


r0 = rows(n)
print("Lignes de la page Transport :", [k for k, _ in r0], flush=True)
if len(r0) >= 2:
    last, first = r0[-1], r0[0]
    hd = pick(n, "drag-" + last[0][6:])
    if hd:
        drag(hd["x"], hd["y"], hd["x"], first[1]["top"] + 10, hold=0.5, steps=10)
        time.sleep(3)
        n = nodes()
        r1 = rows(n)
        shot("g2-transport-glisse", "Une ligne glissée de « En réserve » vers le haut, puis lâchée")
        bad = []
        for (ka, a), (kb, b) in zip(r1, r1[1:]):
            if abs(a["left"] - b["left"]) > 3 or abs(a["w"] - b["w"]) > 3:
                bad.append(f"{kb} n'est pas alignée")
            if b["top"] < a["top"] + a["h"] - 3:
                bad.append(f"{kb} chevauche {ka}")
        moved = [k for k, _ in r1] != [k for k, _ in r0]
        check("Transport : la ligne glissée change de place", moved, "" if moved else "l'ordre n'a pas changé")
        check("Transport : après le lâché, les lignes sont bien rangées", not bad and len(r1) == len(r0), "; ".join(bad[:3]) or ("" if len(r1) == len(r0) else "une ligne a disparu"))
    else:
        check("Transport : la poignée ≡ est là", False, "poignée introuvable")
else:
    check("Transport : au moins deux lignes à essayer", False, f"{len(r0)} ligne(s)")

# 7 bis. V14 (vidéo du 23/12) : une page glisse par-dessus une autre : celle du dessous s'assombrit, puis redevient claire au retour.
# La luminosité du gris du haut de la page (à droite du titre) est lue avant, pendant (dans un film) et après.
def gray() -> int:
    from io import BytesIO

    from PIL import Image

    raw = subprocess.run(["adb", "exec-out", "screencap", "-p"], capture_output=True, timeout=60).stdout
    im = Image.open(BytesIO(raw)).convert("L")
    return int(im.getpixel((int(im.width * 0.72), int(im.height * 0.045 + 24 * DP))))


if open_link("/settings", "row-map"):
    g0 = gray()
    row = find("row-map", 6)
    rec = subprocess.Popen(["adb", "shell", "screenrecord --time-limit 9 /sdcard/pages.mp4"])
    time.sleep(1.5)
    sh(f"input tap {int(row['x'])} {int(row['y'])}")
    time.sleep(3)
    sh("input keyevent KEYCODE_BACK")
    rec.wait(timeout=40)
    time.sleep(1)
    adb("pull", "/sdcard/pages.mp4", os.path.join(OUT, "pages.mp4"))
    back = find("row-map", 10)
    g1 = gray()
    shot("p1-retour-reglages", "Réglages au retour de la page Carte : la page est redevenue claire")
    check("Pages : le retour montre la page d'avant", back is not None)
    check("Pages : plus d'ombre une fois la page revenue", abs(g0 - g1) <= 3, f"gris {g0} avant, {g1} après")
    if open_link("/reglages/carte", "map-preview"):
        time.sleep(4)
        shot("p2-carte", "Réglages › Carte : l'aperçu, sans ombre")
        check("Pages : pas d'ombre sur la page ouverte", abs(gray() - g0) <= 3, f"gris {gray()} (attendu {g0})")
    check("L'appli tourne toujours", bool(sh(f"pidof {PKG}").strip()))
else:
    check("Pages : Réglages s'ouvre", False, "introuvable")

# 8. Le raccourci « Carte » en grand : la petite carte doit montrer les lignes et les stations comme la grande carte.
#    La taille est posée directement dans ce que l'appli garde (les gestes de taille sont essayés plus haut), puis on
#    vérifie la photo : assez de points de couleur vive dans la tuile, alors que le fond de carte est gris.
def set_storage(pairs: dict) -> bool:
    """Écrit dans ce que l'appli garde (AsyncStorage) : la valeur est ce que l'appli y met (déjà en JSON), encore mise en JSON
    par src/utils/storage, comme le fait l'appli."""
    import sqlite3
    sh(f"am force-stop {PKG}")
    time.sleep(1.5)
    tmp = os.path.join(OUT, "_rk")
    os.makedirs(tmp, exist_ok=True)
    for suf in ("", "-wal", "-shm"):
        data = subprocess.run(["adb", "exec-out", f"run-as {PKG} cat databases/RKStorage{suf}"], capture_output=True, timeout=60).stdout
        f = os.path.join(tmp, "RKStorage" + suf)
        if data and not data.startswith(b"cat:"):
            open(f, "wb").write(data)
        elif os.path.exists(f):
            os.remove(f)
    try:
        db = sqlite3.connect(os.path.join(tmp, "RKStorage"))
        for key, value in pairs.items():
            db.execute("INSERT OR REPLACE INTO catalystLocalStorage (key, value) VALUES (?, ?)", (key, json.dumps(value)))
        db.commit()
        db.execute("PRAGMA wal_checkpoint(TRUNCATE)")
        db.execute("PRAGMA journal_mode=DELETE")
        db.close()
    except Exception as e:  # noqa: BLE001
        print("  stockage illisible :", e)
        return False
    adb("push", os.path.join(tmp, "RKStorage"), "/data/local/tmp/RKStorage")
    sh("chmod 644 /data/local/tmp/RKStorage")
    sh(f"run-as {PKG} sh -c 'cp /data/local/tmp/RKStorage databases/RKStorage && rm -f databases/RKStorage-wal databases/RKStorage-shm databases/RKStorage-journal'")
    import shutil
    shutil.rmtree(tmp, ignore_errors=True)
    return True


# trois raccourcis (Horaires, Trafic, Carte en grand) : quatre places en tout
ok_set = set_storage({"phone_shortcuts_v1": json.dumps(["timetables", "alerts", "map"]),
                      "phone_shortcuts_grand_v1": json.dumps(["map"]), "phone_shortcuts_wide_v1": json.dumps([])})
sh(f"am start -W -n {PKG}/.MainActivity")
tab = find("home-tab-telephone", 90)
if tab:
    sh(f"input tap {int(tab['x'])} {int(tab['y'])}")
c = find("phone-map", 40)
small = find("phone-alerts", 5) or find("phone-timetables", 3)
print("Raccourcis après la relance :", sorted(k for k in nodes() if k.startswith("phone-") and not k.startswith("phone-line")), flush=True)
time.sleep(8)  # les tuiles du réseau arrivent
c = find("phone-map", 5) or c
shot("h1-carte-raccourci", "Le raccourci « Carte » en grand : les lignes et les stations comme sur la grande carte")
grand = bool(c and small) and c["h"] > small["h"] * 1.6
vivid = -1
if grand:
    try:
        from PIL import Image
        im = Image.open(os.path.join(OUT, "h1-carte-raccourci.png")).convert("RGB")
        crop = im.crop((int(c["left"]), int(c["top"]), int(c["left"] + c["w"]), int(c["top"] + c["h"])))
        vivid = sum(1 for (r, g, bb) in crop.getdata() if max(r, g, bb) - min(r, g, bb) > 90)
    except Exception as e:  # noqa: BLE001
        print("  photo illisible :", e)
print(f"Petite carte : stockage {'posé' if ok_set else 'raté'}, tuile {c and (c['w'], c['h'])}, {vivid} points de couleur", flush=True)
check("Raccourci « Carte » en grand : les lignes sont dessinées", grand and vivid > 6000,
      "" if grand and vivid > 6000 else ("il n'est pas en grand" if not grand else f"presque rien de coloré ({vivid} points)"))

# 9. V12 (point 7) : Réglages › Apparence › Icône, les deux styles ; l'icône Signature passe sur le téléphone quand on
# quitte l'appli (l'alias « icon_quai_jaune_sig » devient le seul actif), et on la photographie dans la liste des applis
open_link("/reglages/icone", "icon-style", 2, 8)
shot("i1-icone-classique", "Apparence › Icône : le style Classique")
sig = find("icon-style-signature", 6)
if sig:
    sh(f"input tap {int(sig['x'])} {int(sig['y'])}")
    time.sleep(1.5)
    q = find("icon-quai", 4)
    if q:
        sh(f"input tap {int(q['x'])} {int(q['y'])}")
        time.sleep(1)
    j = find("icon-color-jaune", 4)
    if j:
        sh(f"input tap {int(j['x'])} {int(j['y'])}")
        time.sleep(1.5)
    shot("i2-icone-signature", "Apparence › Icône : le style Signature, Quai jaune")
    sh("input keyevent KEYCODE_HOME")
    time.sleep(6)
    pkg = sh(f"dumpsys package {PKG}", timeout=90)
    en = re.search(r"enabledComponents:([\s\S]*?)(?:disabledComponents:|\n\s*\n)", pkg)
    enabled = [x.strip() for x in (en.group(1) if en else "").splitlines() if "icon_" in x]
    check("Icône : la Signature est posée sur le téléphone", any(x.endswith(".icon_quai_jaune_sig") for x in enabled) and len(enabled) == 1, ", ".join(enabled) or "aucun alias activé")
    sh("input keyevent 284")  # la liste des applis (KEYCODE_ALL_APPS) ; sinon le geste vers le haut
    time.sleep(2.5)
    if "OptiGo" not in (LAST["xml"] if nodes() is not None else ""):
        sh("input swipe 540 1700 540 300 250")
        time.sleep(2.5)
    shot("i3-icone-liste-applis", "La liste des applis du téléphone : OptiGo avec l'icône Signature")
    sh("input keyevent KEYCODE_HOME")
    open_link("/reglages/icone", "icon-style", 2, 8)
    c = find("icon-style-classique", 4)
    if c:
        sh(f"input tap {int(c['x'])} {int(c['y'])}")
        time.sleep(1)
    n2 = find("icon-color-nuit", 4)
    if n2:
        sh(f"input tap {int(n2['x'])} {int(n2['y'])}")
        time.sleep(1)
else:
    check("Icône : la bande Classique · Signature", False, "introuvable")

# Bilan
ok = all(r[1] for r in results)
lines = ["## Gestes sur Android (émulateur)", "", "| Essai | Résultat |", "|---|---|"]
lines += [f"| {r[0]} | {'✅' if r[1] else '❌ ' + (r[2] or 'raté')} |" for r in results]
lines += ["", "Photos : " + ", ".join(f"`{s[0]}`" for s in shots)]
with open(os.path.join(OUT, "LISEZ-MOI.md"), "w", encoding="utf-8") as f:
    f.write("\n".join(lines) + "\n\n" + "\n".join(f"- {s[0]}.png : {s[1]}" for s in shots) + "\n")
if os.environ.get("GITHUB_STEP_SUMMARY"):
    with open(os.environ["GITHUB_STEP_SUMMARY"], "a", encoding="utf-8") as f:
        f.write("\n".join(lines) + "\n")
print("\n".join(lines))
sys.exit(0 if ok else 1)
