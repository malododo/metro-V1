"""V14 (lot 12, MAP-22) : l'élan du zoom à deux doigts, essayé sur un vrai Android avec deux doigts (scripts/pinch.c) et
mesuré dans le journal du téléphone (« QhPinch » écrit chaque mouvement de la carte pendant les essais).

  30 pincements : 10 doigts levés ensemble, 10 avec un petit décalage, 10 avec un grand. Pour chacun : l'élan part-il, et
  la carte saute-t-elle de côté ? Puis les mêmes avec l'ancien élan, pour comparer. Puis les gestes voisins.

  python android_pinch.py <dossier des photos>
"""
import json
import math
import os
import random
import re
import subprocess
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = sys.argv[1]
os.makedirs(OUT, exist_ok=True)
PKG = "com.emergent.metroeink.cero7c"
random.seed(12)
results = []


def adb(*a, timeout=60, inp=None):
    try:
        return subprocess.run(["adb", *a], capture_output=True, text=True, timeout=timeout, input=inp).stdout
    except subprocess.TimeoutExpired:
        return ""


def sh(c, timeout=60, inp=None):
    return adb("shell", c, timeout=timeout, inp=inp)


def shot(name):
    with open(os.path.join(OUT, f"{name}.png"), "wb") as f:
        f.write(subprocess.run(["adb", "exec-out", "screencap", "-p"], capture_output=True, timeout=60).stdout)


def check(name, ok, detail=""):
    results.append((name, bool(ok), detail))
    print(("OK   " if ok else "RATÉ ") + name + (f" — {detail}" if detail else ""), flush=True)


W, H = map(int, re.findall(r"(\d+)x(\d+)", sh("wm size"))[-1])
DP = int(re.findall(r"\d+", sh("wm density"))[-1]) / 160
print("écran", W, H, "densité", DP, flush=True)

# les deux doigts : l'accès au pilote tactile de l'émulateur
subprocess.run(["gcc", "-static", "-O2", "-o", "/tmp/pinch", os.path.join(HERE, "pinch.c")], check=True)
adb("root")
time.sleep(4)
adb("wait-for-device")
for port in ("8081 tcp:8081", f"8001 tcp:{os.environ.get('RELAI', '8001')}"):
    subprocess.run(["adb", "reverse", *("tcp:" + port).split()], capture_output=True)
adb("push", "/tmp/pinch", "/data/local/tmp/pinch")
sh("chmod 755 /data/local/tmp/pinch; setprop log.tag.QhPinch DEBUG")
DEVS = []  # l'émulateur déclare un écran tactile par écran possible (onze) : le bon est celui qui bouge la carte
for block in re.split(r"add device \d+: ", sh("getevent -pl"))[1:]:
    x, y = re.search(r"ABS_MT_POSITION_X.*?max (\d+)", block), re.search(r"ABS_MT_POSITION_Y.*?max (\d+)", block)
    if x and y and "ABS_MT_SLOT" in block:
        name = re.search(r'name:\s+"([^"]*)"', block)
        DEVS.append((name.group(1) if name else "?", block.split()[0], int(x.group(1)), int(y.group(1))))
DEVS.sort(key=lambda d: (len(d[0]), d[0]))  # multi_touch_1 d'abord
print("écrans tactiles", DEVS, flush=True)
_, DEV, MX, MY = DEVS[0]

NUM = r"(-?[\d.E-]+)"


def log():
    """Le journal de la carte : [(quoi, heure, zoom, lat, lon, carte)], les lâchers, et le texte."""
    raw = adb("logcat", "-d", "-v", "brief", "-s", "QhPinch", timeout=60)
    cut = raw.rfind("lâcher t=")  # avant ou après le dernier lâcher : l'ordre du journal (l'émulateur lit parfois les doigts en retard)
    cams = [(m[1], int(m[2]), float(m[3]), float(m[4]), float(m[5]), m[6], m.start() > cut >= 0) for m in re.finditer(rf"(cam|immobile) t=(\d+) z={NUM} lat={NUM} lon={NUM} carte=(\d+)", raw)]
    ups = [dict(t=int(m[0]), v=float(m[1]), z=float(m[2]), x=float(m[3]), y=float(m[4]), go=m[5] == "true") for m in re.findall(rf"lâcher t=(\d+) v={NUM} z={NUM} x={NUM} y={NUM} élan=(\w+)", raw)]
    return cams, ups, raw


def play(events, wait=2.6):
    """Joue une suite de touchers [(ms, doigt, d|m|u, x px, y px)] ; rend l'heure du téléphone au départ, et le journal."""
    adb("logcat", "-c")
    txt = "".join(f"{t:.2f} {f} {c} {x / W:.5f} {y / H:.5f}\n" for t, f, c, x, y in sorted(events, key=lambda e: e[0]))
    t0 = int(float(sh("cat /proc/uptime").split()[0]) * 1000)
    out = sh(f"/data/local/tmp/pinch {DEV} {MX} {MY} 2>&1; echo $?", inp=txt).strip()
    if out != "0":
        print("  doigts :", out, flush=True)
    time.sleep(wait)
    return t0, *log()


CX, CY = W / 2, H * 0.36


def pinch(r0, r1, ms, lag, drift=0.0, ang=60.0, hold=0.0, cx=CX, cy=CY):
    """Deux doigts écartés de r0 à r1 (demi-écart, en px) en `ms`, vitesse presque constante ; le premier levé à la fin, le
    second `lag` ms après, en glissant de `drift` px entre-temps. hold : arrêt avant de lever."""
    a = math.radians(ang)
    ux, uy = math.cos(a), math.sin(a)
    ev, step = [], 8.33
    k = max(3, round(ms / step))
    for i in range(k + 1):
        r = r0 * (r1 / r0) ** (i / k)
        for f, s in ((0, 1), (1, -1)):
            ev.append((i * step + (0 if i or not f else 0.5), f, "d" if i == 0 else "m", cx + s * ux * r, cy + s * uy * r))
    end = k * step + hold
    ev.append((end + 2, 0, "u", 0, 0))
    x, y = cx - ux * r1, cy - uy * r1
    if lag > 4:
        q = max(1, int(lag / step))
        for i in range(1, q + 1):
            ev.append((end + 2 + i * lag / (q + 1), 1, "m", x + drift * i / q, y + drift * 0.5 * i / q))
    ev.append((end + 2 + max(lag, 1), 1, "u", 0, 0))
    return ev


def slow(lag):
    """Un pincement qui part franchement (le moteur ignore ceux qui partent trop doucement), puis finit lentement et s'arrête."""
    a = [e for e in pinch(130, 200, 120, 1) if e[2] != "u"]
    t = max(e[0] for e in a)
    b = [(e[0] + t + 8.33, e[1], "m" if e[2] == "d" else e[2], *e[3:]) for e in pinch(201, 280, 1300, lag, drift=20 if lag > 4 else 0, hold=80)]
    return a + b


def world(lat, lon, z, dx, dy):
    """Le point de la terre sous (dx, dy) px du centre de l'écran, en carte du monde de 0 à 1."""
    s = 512 * DP * 2 ** z
    return (lon + 180) / 360 + dx / s, (1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2 + dy / s


def measure(t0, cams, lift, at=None, z0=None):
    """Après le premier doigt levé : l'élan (niveaux de zoom, durée) et le plus grand écart de côté du point tenu (px)."""
    main = max({c[5] for c in cams}, key=lambda k: sum(1 for c in cams if c[5] == k), default=None)
    seq = [c for c in cams if c[5] == main and c[0] == "cam"]
    seen = any(c[6] for c in seq)
    before = [c for c in seq if (not c[6] if seen else c[1] <= lift + 4)]
    after = [c for c in seq if (c[6] if seen else c[1] > lift + 4)]
    if not before:
        return None
    b = before[-1]
    moved = [c for c in after if abs(c[2] - b[2]) > 0.002]
    dz = (after[-1][2] - (z0 if z0 is not None else b[2])) if after else 0.0  # z0 : le zoom écrit au lâcher même
    ms = (moved[-1][1] - lift) if moved else 0
    dx, dy = (at or (CX, CY))
    ox, oy = dx - VIEW[0], dy - VIEW[1]
    p0 = world(b[3], b[4], b[2], ox, oy)
    side = 0.0
    for c in after:
        p = world(c[3], c[4], c[2], ox, oy)
        side = max(side, math.hypot(p[0] - p0[0], p[1] - p0[1]) * 512 * DP * 2 ** c[2])
    idle = [c for c in cams if c[0] == "immobile" and c[5] == main]
    return dict(dz=round(dz, 3), ms=ms, side=round(side, 1), frames=len(after), idle=len([c for c in idle if c[6] or (not seen and c[1] > lift)]), last_idle_z=round(idle[-1][2], 3) if idle else None, end_z=round(seq[-1][2], 3))


DUMP = "rm -f /sdcard/u.xml; uiautomator dump /sdcard/u.xml >/dev/null 2>&1; cat /sdcard/u.xml"


def clear():
    """Une fenêtre « … ne répond pas » d'Android (émulateur lent) avale tous les gestes : « Attendre »."""
    for _ in range(4):
        x = sh(DUMP)
        m = re.search(r'text="(?:Wait|Attendre)"[^>]*bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"', x)
        if not m:
            return
        a = list(map(int, m.groups()))
        print("  fenêtre d'Android fermée", flush=True)
        sh(f"input tap {(a[0] + a[2]) // 2} {(a[1] + a[3]) // 2}")
        time.sleep(2)


def carte(z=13.5, lat=48.8606, lon=2.347):
    for _ in range(3):
        # jamais deux fois la même adresse (l'appli ne bouge pas la carte pour le même lien)
        sh(f"am start -W -a android.intent.action.VIEW -d 'frontend:///carte?lat={lat + random.uniform(-2e-5, 2e-5):.6f}&lon={lon}&z={z}' {PKG}")
        time.sleep(5)
        clear()
        for _ in range(3):
            if "map-rest-search" in sh(DUMP):
                return
            time.sleep(1)
        sh("input keyevent KEYCODE_BACK")  # une fiche ou une feuille restée ouverte
        time.sleep(1.5)
    print("  la carte n'est pas revenue", flush=True)


def storage(value, key="pinch_params"):
    import sqlite3
    sh(f"am force-stop {PKG}")
    time.sleep(1)
    d = f"/data/data/{PKG}/databases/RKStorage"
    for suf in ("", "-wal"):
        adb("pull", d + suf, "/tmp/rk" + suf)
    db = sqlite3.connect("/tmp/rk")
    if value is None:
        db.execute("DELETE FROM catalystLocalStorage WHERE key=?", (key,))
    else:
        db.execute("INSERT OR REPLACE INTO catalystLocalStorage (key, value) VALUES (?, ?)", (key, json.dumps(json.dumps(value))))
    db.commit()
    db.execute("PRAGMA wal_checkpoint(TRUNCATE)")
    db.execute("PRAGMA journal_mode=DELETE")
    db.close()
    own = sh(f"stat -c %u:%g {d}").strip()
    adb("push", "/tmp/rk", d)
    sh(f"rm -f {d}-wal {d}-shm {d}-journal; chown {own} {d}; restorecon {d}")
    for suf in ("", "-wal"):
        if os.path.exists("/tmp/rk" + suf):
            os.remove("/tmp/rk" + suf)


def start():
    sh(f"am force-stop {PKG}")  # le suivi des mouvements (QhPinch) se branche à l'ouverture de l'appli
    time.sleep(1)
    sh(f"am start -W -n {PKG}/.MainActivity")
    time.sleep(25)
    carte()
    time.sleep(8)


def thirty():
    rows = []
    for kind, lags in (("ensemble", [1] * 10), ("petit décalage", [40, 50, 60, 70, 80, 90, 100, 110, 120, 140]), ("grand décalage", [170, 190, 210, 230, 250, 280, 310, 340, 380, 420])):
        for i, lag in enumerate(lags):
            out = i % 2 == 0  # un sur deux écarte, l'autre resserre : on reste autour du même zoom
            r = (130, 330) if out else (330, 130)
            ms = random.choice((110, 130, 150, 180))
            ev = pinch(*r, ms, lag, drift=random.uniform(12, 40) if lag > 4 else 0, ang=random.uniform(40, 80))
            t0, cams, ups, raw = play(ev)
            # l'heure du premier doigt levé, sur l'horloge du téléphone : par le journal, sinon par le jeu des doigts
            lift = ups[-1]["t"] if ups else None
            if lift is None:
                seq = [c for c in cams if c[0] == "cam"]
                lift = seq[0][1] + (max(e[0] for e in ev if e[1] == 0) - 30) if seq else t0
            m = measure(t0, cams, lift, z0=ups[-1]["z"] if ups else None) or {}
            rows.append(dict(type=kind, lag=lag, sens="écarte" if out else "resserre", v=round(ups[-1]["v"], 1) if ups else None, go=ups[-1]["go"] if ups else None, **m))
            print("  ", json.dumps(rows[-1], ensure_ascii=False), flush=True)
    return rows


print([x for x in adb("logcat", "-d", "-s", "QhNet", timeout=60).splitlines() if "contrôle" in x][-1:], flush=True)
start()
shot("p0-carte")
# avant tout : un simple glissement bouge-t-il la carte ? Sinon, rien ne sert de continuer
for name, DEV, MX, MY in DEVS:
    t0, cams, ups, raw = play([(j * 8.33, 0, "d" if j == 0 else "m", W / 2 + j * 6, H * 0.36) for j in range(20)] + [(180, 0, "u", 0, 0)])
    print("glissement d'essai :", name, DEV, len(cams), "mouvements", flush=True)
    if len(cams) >= 3:
        break
else:
    print(adb("logcat", "-d", "-t", "400", timeout=60)[-6000:], flush=True)
    shot("p0-rate")
if len(cams) < 3:
    print("fenêtre :", [x for x in sh("dumpsys window").splitlines() if "mCurrentFocus" in x], flush=True)
    sys.exit("la carte n'a pas bougé : l'essai s'arrête là")
carte()
b = re.findall(r'class="android.view.SurfaceView"[^>]*bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"', sh("uiautomator dump /sdcard/u.xml >/dev/null; cat /sdcard/u.xml"))
VIEW = ((int(b[0][0]) + int(b[0][2])) / 2, (int(b[0][1]) + int(b[0][3])) / 2) if b else (W / 2, H / 2)
print("centre de la carte", VIEW, flush=True)
print("branché :", [x for x in log()[2].splitlines() if "branché" in x][-3:], flush=True)

def follow(r0, r1, ms, tau, hold, up_first=0):
    """Un pincement vif : un doigt se lève, l'autre continue sur sa lancée (sa vitesse divisée par e toutes les tau ms), puis
    reste posé `hold` ms. C'est la main de Malo (23/12, 14 h 45) : l'élan se coupait et un point était choisi. """
    ev = [e for e in pinch(r0, r1, ms, 1, ang=62) if not (e[2] == "u" and e[1] == 1 - up_first)]
    f = 1 - up_first
    end = max(e[0] for e in ev)
    ps = [(e[0], e[3], e[4]) for e in ev if e[1] == f]
    (t0_, x0_, y0_), (t1_, x1_, y1_) = ps[-2], ps[-1]
    vx, vy = (x1_ - x0_) / (t1_ - t0_), (y1_ - y0_) / (t1_ - t0_)
    for i in range(1, 46):
        k = tau * (1 - math.exp(-i * 8.33 / tau))
        ev.append((end + i * 8.33, f, "m", min(W - 20, max(20, x1_ + vx * k)), min(H * 0.62, max(80, y1_ + vy * k))))
    ev.append((end + 46 * 8.33 + hold, f, "u", 0, 0))
    return ev, math.hypot(vx, vy) * tau / DP


def lancees(title):
    """12 pincements avec un doigt qui continue : l'élan va-t-il au bout ? un point est-il choisi ?"""
    print(f"\n— {title}", flush=True)
    cut = pins = 0
    for i in range(12):
        carte(13.5)
        out = i % 3 != 2
        ev, far = follow(*((110, 300) if out else (330, 150)), random.choice((120, 150, 180)), random.choice((35, 50, 65)), 1100, up_first=i % 2)
        t0, cams, ups, raw = play(ev, 1.6)
        m = measure(t0, cams, ups[-1]["t"], z0=ups[-1]["z"]) if ups else None
        took = "le doigt reprend" in raw
        x = sh(DUMP)
        pin = "map-rest-search" not in x
        full = bool(m) and abs(m["dz"]) > 0.9 * abs(ups[-1]["v"]) * 0.23
        cut += not full
        pins += pin
        print("  ", dict(glisse=round(far), v=round(ups[-1]["v"], 1) if ups else None, repris=took, elan_entier=full, dz=m and m["dz"], point_choisi=pin), flush=True)
        if pin and pins == 1:
            shot("s-point-choisi")
    return cut, pins


def zooms(cams):
    return [c for c in cams if c[0] == "cam"]


def garde():
    """Un doigt gardé reprend la carte après 90 points."""
    ev = pinch(130, 300, 150, 0)
    ev = [e for e in ev if not (e[1] == 1 and e[2] == "u")]
    end = max(e[0] for e in ev)
    x, y = [(e[3], e[4]) for e in ev if e[1] == 1][-1]
    for i in range(1, 61):
        ev.append((end + 250 + i * 8.33, 1, "m", x + i * 8, y + i * 4.8))
    ev.append((end + 250 + 61 * 8.33 + 120, 1, "u", 0, 0))
    t0, cams, ups, raw = play(ev)
    seq = zooms(cams)
    tk = re.search(r"le doigt reprend la carte t=(\d+)", raw)
    z = [c for c in seq if tk and c[1] >= int(tk.group(1)) - 2]
    if len(z) > 5:
        d = [(world(z[0][3], z[0][4], z[0][2], 0, 0)[j] - world(z[-1][3], z[-1][4], z[-1][2], 0, 0)[j]) * 512 * DP * 2 ** z[-1][2] for j in (0, 1)]
        after = int(tk.group(1)) - ups[-1]["t"]
        check("Un doigt gardé déplace la carte après 90 points", 215 < d[0] < 310 and 125 < d[1] < 190 and abs(z[-1][2] - z[1][2]) < 0.01, f"repris {after} ms après le lâcher ; la carte a suivi de {d[0]:.0f} et {d[1]:.0f} px (attendu : environ 277 et 166)")
    else:
        check("Un doigt gardé déplace la carte après 90 points", False, raw[-300:])


if os.environ.get("PINCE") == "suite":
    cut, pins = lancees("un doigt continue sur sa lancée puis reste posé")
    check("Un doigt qui continue sur sa lancée ne coupe pas l'élan", cut == 0, f"{cut} coupés sur 12")
    check("Aucun point choisi tout seul", pins == 0, f"{pins} sur 12")
    carte()
    garde()
    # un vrai appui long juste après un pincement : le point est bien choisi
    ok, info = 0, []
    for i in range(8):
        carte(13)
        ev = pinch(110, 250, 150, 60 if i % 2 else 1, drift=20)
        end = max(e[0] for e in ev) + 1700
        xx, yy = CX + random.uniform(-250, 250), CY + random.uniform(-250, 250)
        ev += [(end, 0, "d", xx, yy), (end + 900, 0, "u", 0, 0)]
        play(ev, 2)
        hit = "map-rest-search" not in sh(DUMP)
        ok += hit
        info.append(hit)
    check("Un vrai appui long après un pincement choisit un point", ok == 8, f"{ok} sur 8")
    # le même défaut provoqué exprès (reprise très sensible, 25 points) : l'élan se coupe, mais plus aucun point
    storage({"on": True, "boost": 1, "tau": 0.23, "maxV": 15, "minV": 1, "regrab": 25})
    start()
    cut, pins = lancees("la même chose, reprise réglée à 25 points")
    cut2, pins2 = lancees("encore, pour en voir assez")
    check("Même quand le doigt reprend la carte, aucun point choisi", cut + cut2 >= 8 and pins + pins2 == 0, f"{cut + cut2} reprises, {pins + pins2} points, sur 24")
    storage(None)
    print(f"{sum(1 for q in results if q[1])} essais réussis sur {len(results)}", flush=True)
    sys.exit(0 if all(q[1] for q in results) else 1)

print("\n— 30 pincements, le nouvel élan", flush=True)
new = thirty()
good = [r for r in new if r.get("go") and abs(r.get("dz", 0)) > 0.25 and r.get("ms", 0) > 200]
check("Les 30 pincements ont leur élan", len(good) == 30, f"{len(good)} sur 30")
side = max((r.get("side", 999) for r in new), default=999)
check("Aucun saut de côté", side < 6, f"{side} px au plus")
exp_ = [abs(r["dz"]) / (abs(r["v"]) * 0.23) for r in new if r.get("v") and r.get("dz") and abs(r["v"]) > 1]
check("La distance suit la vitesse (vitesse × 0,23 s)", exp_ and min(exp_) > 0.85 and max(exp_) < 1.1, f"de {min(exp_, default=0):.2f} à {max(exp_, default=0):.2f} fois la valeur prévue")
check("L'appli sait où la carte s'est arrêtée", all(r.get("last_idle_z") == r.get("end_z") and r.get("idle") == 1 for r in new), f"{sum(1 for r in new if r.get('last_idle_z') == r.get('end_z') and r.get('idle') == 1)} sur 30")
shot("p1-apres-30")

print("\n— les gestes voisins", flush=True)
carte()


# lent et précis : la carte reste où elle est
for lag, name in ((1, "ensemble"), (250, "un doigt en retard")):
    t0, cams, ups, raw = play(slow(lag))
    m = measure(t0, cams, ups[-1]["t"], z0=ups[-1]["z"]) if ups else None
    check(f"Pincement lent, {name} : la carte reste", bool(m) and abs(m["dz"]) < 0.02 and m["side"] < 3 and m["idle"] == 1 and not ups[-1]["go"], json.dumps(m or {}) + (f" v={ups[-1]['v']:.2f}" if ups else " pas de lâcher vu"))

garde()

# un doigt reposé pendant l'élan : il s'arrête
ev = pinch(130, 330, 110, 1)
end = max(e[0] for e in ev)
ev += [(end + 120, 0, "d", CX, CY), (end + 260, 0, "u", 0, 0)]
t0, cams, ups, raw = play(ev)
m = measure(t0, cams, ups[-1]["t"]) if ups else None
check("Un doigt reposé arrête l'élan", bool(m) and 60 < m["ms"] < 220, json.dumps(m or {}))
carte()

# le premier doigt reposé, l'autre jamais levé : un second pincement
ev = pinch(130, 280, 150, 0)
ev = [e for e in ev if not (e[1] == 1 and e[2] == "u")]
end = max(e[0] for e in ev)
sec = [(e[0] + end + 180, *e[1:]) for e in pinch(280, 120, 150, 1)]
sec = [(t, f, "m" if (f == 1 and c == "d") else c, x, y) for t, f, c, x, y in sec]
t0, cams, ups, raw = play(ev + sec)
check("Deux pincements sans lever le second doigt", len(ups) == 2 and ups[0]["go"] and ups[1]["go"] and ups[0]["v"] > 0 > ups[1]["v"], str([(round(u["v"], 1), u["go"]) for u in ups]))

# glisser à un doigt : l'élan de la V13
carte()
ok = 0
info = []
for i in range(10):
    s = 1 if i % 2 else -1
    ev = [(j * 8.33, 0, "d" if j == 0 else "m", CX - s * 200 + s * j * 28, CY + j * 4) for j in range(14)] + [(13 * 8.33 + 3, 0, "u", 0, 0)]
    t0, cams, ups, raw = play(ev, 2.2)
    seq = zooms(cams)
    if len(seq) < 8:
        info.append("rien")
        continue
    p = [world(c[3], c[4], c[2], 0, 0)[0] * 512 * DP * 2 ** c[2] for c in seq]
    dur = seq[-1][1] - seq[0][1]
    dz = abs(seq[-1][2] - seq[0][2])
    idl = [c for c in cams if c[0] == "immobile"]
    info.append((round(abs(p[-1] - p[0])), dur, "fin dite" if idl and abs(world(idl[-1][3], idl[-1][4], idl[-1][2], 0, 0)[0] - world(seq[-1][3], seq[-1][4], seq[-1][2], 0, 0)[0]) * 512 * DP * 2 ** seq[-1][2] < 3 else "fin pas dite"))
    ok += abs(p[-1] - p[0]) > 450 and dur > 350 and dz < 0.001 and not ups
check("10 glissements à un doigt : l'élan d'avant", ok == 10, f"{ok} sur 10 — {info}")

# double toucher
ok = 0
info = []
for i in range(10):
    if i % 4 == 0:
        carte(12.5)
    xx, yy = CX + random.uniform(-60, 60), CY + random.uniform(-60, 60)
    ev = [(0, 0, "d", xx, yy), (40, 0, "u", 0, 0), (150, 0, "d", xx, yy), (190, 0, "u", 0, 0)]
    t0, cams, ups, raw = play(ev, 1.6)
    seq = zooms(cams)
    dz = seq[-1][2] - seq[0][2] if seq else 0
    info.append(round(dz, 2))
    ok += 0.6 < dz < 1.3
check("10 doubles touchers", ok == 10, f"{ok} sur 10 — {info}")

carte(13)
# zoom à un doigt (double toucher gardé, puis glisser)
ev = [(0, 0, "d", CX, CY), (40, 0, "u", 0, 0), (150, 0, "d", CX, CY)] + [(160 + j * 8.33, 0, "m", CX, CY + j * 9) for j in range(1, 40)] + [(500, 0, "u", 0, 0)]
t0, cams, ups, raw = play(ev, 2)
seq = zooms(cams)
check("Zoom à un doigt (double toucher puis glisser)", seq and abs(seq[-1][2] - seq[0][2]) > 0.3 and not ups, f"{seq[-1][2] - seq[0][2]:.2f} niveaux" if seq else "rien")

# la feuille tirée 10 fois
carte()


def handle():
    for _ in range(4):  # (rien à lire tant que la feuille bouge)
        x = sh(DUMP)
        if "map-rest-search" in x:
            break
        time.sleep(1)
    m = re.search(r'resource-id="(map-rest-search)"[^>]*bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"', x)
    return int(m.group(3)) if m else None


y0 = handle()
ok, info = 0, []
for i in range(10):
    y = handle()
    if y is None:
        info.append("?")
        continue
    s = 1 if i % 2 == 0 else -1  # d'abord vers le bas : elle s'ouvre déjà à sa hauteur du milieu
    ev = [(0, 0, "d", CX, y + 20)] + [(j * 8.33, 0, "m", CX, y + 20 + s * j * 18) for j in range(1, 30)] + [(29 * 8.33 + 4, 0, "u", 0, 0)]
    play(ev, 1.4)
    y2 = handle()
    info.append((y, y2))
    ok += y2 is not None and (y2 - y) * s > 60
check("La feuille de la carte tirée 10 fois", ok == 10, f"{ok} sur 10 — {info}")
shot("p2-feuille")

# des stations touchées : leur fiche s'ouvre (son nom à l'écran). Où est la station ? La carte bougée d'un rien dit son centre
ok, info = 0, []
for i, (la, lo, nom) in enumerate([(48.85857, 2.34707, "Châtelet"), (48.86747, 2.36381, "République"), (48.85320, 2.36940, "Bastille"), (48.86990, 2.32490, "Madeleine"), (48.84430, 2.37390, "Gare de Lyon"), (48.87380, 2.29500, "Charles de Gaulle"), (48.84360, 2.32390, "Montparnasse"), (48.84840, 2.39590, "Nation"), (48.87130, 2.33170, "Opéra"), (48.88440, 2.33840, "Abbesses")]):
    carte(16, la, lo)
    hit = False
    t0, cams, ups, raw = play([(j * 8.33, 0, "d" if j == 0 else "m", CX + j * 2, CY) for j in range(16)] + [(320, 0, "u", 0, 0)], 1.5)
    seq = zooms(cams)
    if seq:
        c = seq[-1]
        p, q = world(la, lo, c[2], 0, 0), world(c[3], c[4], c[2], 0, 0)
        px = [VIEW[j] + (p[j] - q[j]) * 512 * DP * 2 ** c[2] for j in (0, 1)]
        for dx, dy in ((0, 0), (0, 70), (0, -70), (70, 0), (-70, 0), (70, 70), (-70, -70), (70, -70), (-70, 70)):
            play([(0, 0, "d", px[0] + dx, px[1] + dy), (50, 0, "u", 0, 0)], 2.2)
            x = sh(DUMP)
            hit = bool(re.search(rf'(?:text|content-desc)="[^"]*{nom}', x))
            if hit or "map-rest-search" not in x:
                break
        info.append((nom, hit, [round(v) for v in px], (dx, dy)))
    else:
        info.append((nom, "carte immobile"))
    ok += hit
    if i == 0:
        shot("p3-station")
check("10 stations touchées : la fiche s'ouvre", ok == 10, f"{ok} sur 10 — {info}")

# la page de réglage
def find(rid):
    for _ in range(4):
        m = re.search(rf'resource-id="{rid}"[^>]*bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"', sh(DUMP))
        if m:
            return tuple(map(int, m.groups()))
        time.sleep(1)
    return None


def tap(b):
    sh(f"input tap {(b[0] + b[2]) // 2} {(b[1] + b[3]) // 2}")
    time.sleep(1.5)


carte()  # (ferme ce qui serait resté ouvert)
sh(f"am start -W -a android.intent.action.VIEW -d 'frontend:///reglages/elan' {PKG}")
time.sleep(6)
shot("r1-un-doigt")
b = find("elan-onglet-pince")
check("L'onglet « Pincement » est là", b)
if b:
    tap(b)
    shot("r2-pincement")
    f = find("pince-boost")
    if f:
        y = (f[1] + f[3]) // 2
        w = f[2] - f[0]
        sh(f"input swipe {int(f[0] + w * 0.36)} {y} {int(f[0] + w * 0.53)} {y} 500")
        time.sleep(1)
    f = find("pince-tau")
    if f:
        sh(f"input tap {int(f[0] + (f[2] - f[0]) * 0.45)} {(f[1] + f[3]) // 2}")
        time.sleep(1)
    shot("r3-regle")
    x = sh("cat /sdcard/u.xml")
    x = sh(DUMP)
    print("textes :", [t for t in re.findall(r'text="([^"]+)"', x)][:30], flush=True)
    check("Le curseur glisse et la page ne défile pas", "× 1,00" not in x and "0,23 s" not in x and find("elan-onglet-pince") == b)
    c = find("pince-copier")
    if c:
        sh(f"input tap {(c[0] + c[2]) // 2} {(c[1] + c[3]) // 2}")
        time.sleep(0.4)
        shot("r4-copie")
        from PIL import Image  # « Copié » ne reste que 2 s, trop court pour lire l'écran : sa pastille verte, sur la photo
        px = Image.open(os.path.join(OUT, "r4-copie.png")).convert("RGB").crop((c[0] + int(18 * DP), c[1] + int(8 * DP), c[0] + int(44 * DP), c[3] - int(8 * DP)))
        green = sum(1 for r_, g_, b_ in px.getdata() if g_ > r_ + 80 and g_ > b_ + 60)
        check("« Copier mes valeurs »", green > 200, f"{green} points verts")
    # le réglage agit tout de suite sur la carte
    carte()
    t0, cams, ups, raw = play(pinch(150, 260, 180, 1))
    v1 = ups[-1]["v"] if ups else 0
    m1 = measure(t0, cams, ups[-1]["t"]) if ups else {}
    check("Le réglage agit sur la carte sans relancer l'appli", ups and m1 and abs(m1["dz"]) / max(0.01, abs(v1)) > 0.26, f"{abs(m1.get('dz', 0)) / max(0.01, abs(v1)):.3f} s (0,23 au départ)")
    sh(f"am start -W -a android.intent.action.VIEW -d 'frontend:///reglages/elan' {PKG}")
    time.sleep(4)
    d = find("pince-depart")
    if d:
        tap(d)
        x = sh(DUMP)
        check("« Revenir aux valeurs de départ »", "× 1,00" in x and "0,23 s" in x)
    n = find("pince-nouveau")
    if n:
        tap(n)
        shot("r5-eteint")

# la glisse à un doigt qui dit où elle s'arrête (éteinte au départ)
storage({"tau": 0.5, "boost": 1, "mode": "android", "friction": 0.015, "v": 2, "tells": True}, "glide_params")
start()
shot("p4-relance")
ok, info = 0, []
for i in range(6):
    s = 1 if i % 2 else -1
    t0, cams, ups, raw = play([(j * 8.33, 0, "d" if j == 0 else "m", CX - s * 200 + s * j * 28, CY + j * 4) for j in range(14)] + [(13 * 8.33 + 3, 0, "u", 0, 0)], 2.2)
    seq, idl = zooms(cams), [c for c in cams if c[0] == "immobile"]
    good = len(seq) > 8 and len(idl) == 1 and abs(idl[0][4] - seq[-1][4]) < 1e-7 and abs(seq[-1][4] - seq[0][4]) * 512 * DP * 2 ** seq[-1][2] / 360 > 450
    info.append((len(idl), good))
    ok += good
check("Glisse à un doigt, avec la fin dite : une seule fois, au bon endroit", ok == 6, f"{ok} sur 6 — {info}")
storage(None, "glide_params")

# l'ancien élan (l'interrupteur éteint), pour comparer
print("\n— les mêmes 30, interrupteur éteint (l'élan d'aujourd'hui)", flush=True)
storage({"on": False})
start()
shot("p5-relance")
old = thirty()
lost = [r for r in old if abs(r.get("dz", 0)) < 0.05]
print(f"ancien élan : {30 - len(lost)} élans sur 30 ; saut de côté jusqu'à {max(r.get('side', 0) for r in old)} px", flush=True)
check("Interrupteur éteint : l'élan d'avant, et la carte répond", all(r["v"] is None for r in old) and len(lost) < 25)
storage(None)

json.dump({"nouveau": new, "ancien": old, "essais": results}, open(os.path.join(OUT, "pincements.json"), "w"), ensure_ascii=False, indent=1)
bad = [r for r in results if not r[1]]
print(f"\n{len(results) - len(bad)} essais réussis sur {len(results)}", flush=True)
sys.exit(1 if bad else 0)
