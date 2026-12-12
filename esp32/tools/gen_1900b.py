"""V13 — la famille « 1900 » : trois cadrans d'après les entrées de métro d'Hector Guimard, dessinés pour l'écran e-ink
(800 × 480, noir et blanc) — aucun trait sous 3 px, peu d'aplats, pour rester nets de près comme de loin.

  · « nouveau » — L'entrée : deux candélabres en crosse, chaque lampe dans sa feuille, l'heure sur l'enseigne,
    la date dans son cartouche, une balustrade basse à écussons « M » ;
  · « cartouche » — Le cartouche : l'heure dans un cadre en coup de fouet, bourgeons et volutes ;
  · « muguet » — À aiguilles : une tige fait le tour du cadran et tient sa lampe au-dessus de midi.
  · « plaque » — La plaque (9/12, choisie par Malo) : l'heure en blanc sur la plaque émaillée d'une station, posée sur le
    carrelage biseauté du quai (rivets, double filet) ;
  · « indicateur » — L'indicateur (9/12) : d'après le plan lumineux de 1937 ; un bandeau « Indicateur lumineux
    d'itinéraires », l'heure, et une ligne de 12 ampoules (une toutes les 5 minutes) que l'objet allume au fil de l'heure.

Le décor de chaque cadran est une image 1 bit, compressée par plages (RLE) pour tenir dans la mémoire du programme ;
l'objet y pose l'heure (chiffres « 1900 » dessinés pour OptiGo, images aussi), la date, et les aiguilles du 3e.
Les mêmes images servent à l'aperçu de l'appli (frontend/assets/images/clock1900-*.png).

    python3 esp32/tools/gen_1900b.py [dossier d'aperçus]
"""
import math
import os
import re
import sys

from PIL import Image, ImageDraw, ImageFont

SERIF_BOLD = "/usr/share/fonts/truetype/dejavu/DejaVuSerif-Bold.ttf"

S = 3
W, H = 800, 480
HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.join(HERE, "..", "..")
OUT_H = os.path.join(HERE, "..", "metro_display", "art_1900b.h")
OUT_TS = os.path.join(ROOT, "frontend", "src", "clock1900.ts")
ASSETS = os.path.join(ROOT, "frontend", "assets", "images")

# Mise en page partagée avec l'objet (clock_alarm.h) et l'appli (EinkClockCanvas.tsx)
LAYOUT = {
    "nouveau": {"time_cy": 224, "date_y": 330, "date_w": 290},
    "cartouche": {"time_cy": 226, "date_y": 334, "date_w": 300},
    "muguet": {"cx": 400, "cy": 262, "r": 170, "date_y": 206},
    "plaque": {"time_cy": 210, "date_y": 324, "date_w": 440},
    "indicateur": {"time_cy": 188, "date_y": 290, "date_w": 440, "line_y": 362, "x0": 96, "x1": 704},
}
DIGIT_H = 104  # L'entrée (l'enseigne)
DIGIT_H_L = 124  # le cartouche, plus grand  # hauteur des chiffres de l'heure (px)


# ------------------------------------------------------------------ des traits à épaisseur variable
def _parse(d):
    toks = re.findall(r"[MLCZ]|-?\d+(?:\.\d+)?", d)
    subs, cur, i, pos, start, cmd = [], [], 0, (0.0, 0.0), (0.0, 0.0), None
    while i < len(toks):
        t = toks[i]
        if t in "MLCZ":
            cmd = t
            i += 1
            if cmd == "Z" and cur:
                cur.append(("L", pos, start))
                subs.append((cur, True))
                cur = []
                pos = start
            continue
        if cmd == "M":
            if cur:
                subs.append((cur, False))
                cur = []
            pos = start = (float(toks[i]), float(toks[i + 1]))
            i += 2
            cmd = "L"
        elif cmd == "L":
            p = (float(toks[i]), float(toks[i + 1]))
            cur.append(("L", pos, p))
            pos = p
            i += 2
        elif cmd == "C":
            p1, p2, p = (float(toks[i]), float(toks[i + 1])), (float(toks[i + 2]), float(toks[i + 3])), (float(toks[i + 4]), float(toks[i + 5]))
            cur.append(("C", pos, p1, p2, p))
            pos = p
            i += 6
    if cur:
        subs.append((cur, False))
    return subs


def _sample(segs, n=40):
    pts = []
    for s in segs:
        if s[0] == "L":
            (x0, y0), (x1, y1) = s[1], s[2]
            k = max(2, int(math.hypot(x1 - x0, y1 - y0) / 4))
            pts += [(x0 + (x1 - x0) * j / k, y0 + (y1 - y0) * j / k) for j in range(k)]
        else:
            (x0, y0), (x1, y1), (x2, y2), (x3, y3) = s[1:]
            for j in range(n):
                t = j / n
                u = 1 - t
                pts.append((u ** 3 * x0 + 3 * u * u * t * x1 + 3 * u * t * t * x2 + t ** 3 * x3, u ** 3 * y0 + 3 * u * u * t * y1 + 3 * u * t * t * y2 + t ** 3 * y3))
    pts.append(segs[-1][-1])
    out = [pts[0]]
    for p in pts[1:]:
        if math.hypot(p[0] - out[-1][0], p[1] - out[-1][1]) > 0.3:
            out.append(p)
    return out


class Canvas:
    def __init__(self, w=W, h=H):
        self.w, self.h = w, h
        self.img = Image.new("L", (w * S, h * S), 255)
        self.d = ImageDraw.Draw(self.img)

    def ribbon(self, d, width, ink=0, caps=True, ox=0, oy=0, k=1.0):
        for segs, closed in _parse(d):
            pts = [(ox + x * k, oy + y * k) for x, y in _sample(segs)]
            if len(pts) < 2:
                continue
            L = [0.0]
            for a, b in zip(pts, pts[1:]):
                L.append(L[-1] + math.hypot(b[0] - a[0], b[1] - a[1]))
            tot = L[-1] or 1
            left, right = [], []
            ends = []
            for i, p in enumerate(pts):
                a, b = pts[max(0, i - 1)], pts[min(len(pts) - 1, i + 1)]
                dx, dy = b[0] - a[0], b[1] - a[1]
                n = math.hypot(dx, dy) or 1
                dx, dy = dx / n, dy / n
                w = width(L[i] / tot, dx, dy) * k / 2
                left.append((p[0] - dy * w, p[1] + dx * w))
                right.append((p[0] + dy * w, p[1] - dx * w))
                if i in (0, len(pts) - 1):
                    ends.append((p, w))
            # quadrilatère par quadrilatère : un tracé qui se croise (le 8) ne fait pas de trou
            for i in range(len(pts) - 1):
                q = [left[i], left[i + 1], right[i + 1], right[i]]
                self.d.polygon([(x * S, y * S) for x, y in q], fill=ink)
                w = math.hypot(left[i][0] - right[i][0], left[i][1] - right[i][1]) / 2
                if i:
                    p = pts[i]
                    self.d.ellipse([(p[0] - w) * S, (p[1] - w) * S, (p[0] + w) * S, (p[1] + w) * S], fill=ink)
            if caps and not closed:
                for p, w in ends:
                    self.d.ellipse([(p[0] - w) * S, (p[1] - w) * S, (p[0] + w) * S, (p[1] + w) * S], fill=ink)

    def fill(self, d, ink=0, ox=0, oy=0, k=1.0):
        for segs, _ in _parse(d):
            pts = [(ox + x * k, oy + y * k) for x, y in _sample(segs)]
            self.d.polygon([(x * S, y * S) for x, y in pts], fill=ink)

    def ellipse(self, cx, cy, rx, ry, fill=None, outline=None, w=0):
        box = [(cx - rx) * S, (cy - ry) * S, (cx + rx) * S, (cy + ry) * S]
        if fill is not None:
            self.d.ellipse(box, fill=fill)
        if outline is not None:
            self.d.ellipse(box, outline=outline, width=int(w * S))

    def bits(self):
        """réduit (lissage), puis seuil : une image 1 bit (0 = encre)"""
        g = self.img.resize((self.w, self.h), Image.LANCZOS)
        return g.point(lambda v: 0 if v < 150 else 255, "1")


def taper(w0, w1, swell=0.0):
    return lambda s, dx, dy: (w0 + (w1 - w0) * s) * (1 + swell * math.sin(math.pi * s))


def nib(wmin, wmax):
    return lambda s, dx, dy: wmin + (wmax - wmin) * abs(dy) ** 1.4


def const(w):
    return lambda s, dx, dy: w


def mirror_d(d):
    """le même tracé, retourné gauche-droite (x → 800 - x)"""
    toks = re.findall(r"[MLCZ]|-?\d+(?:\.\d+)?", d)
    out, expect_x = [], True
    for t in toks:
        if t in "MLCZ":
            out.append(t)
            expect_x = True
        else:
            out.append(f"{W - float(t):g}" if expect_x else t)
            expect_x = not expect_x
    return " ".join(out)


# ------------------------------------------------------------------ éléments de Guimard
ECU = "M0 -44 C 26 -44, 36 -22, 33 2 C 30 26, 13 40, 0 50 C -13 40, -30 26, -33 2 C -36 -22, -26 -44, 0 -44 Z"
ECU_M = "M-15 20 C -14 5, -15 -8, -12 -19 C -6 -11, -3 -3, 0 8 C 3 -3, 6 -11, 12 -19 C 15 -8, 14 5, 15 20"


def ecusson(c, x, y, s=1.0):
    pts = []
    c.fill(ECU, 255, x, y, s)
    c.ribbon(ECU, lambda t, dx, dy: (4 + 2.5 * abs(dy)) / s, 0, ox=x, oy=y, k=s)
    c.ribbon(ECU_M, lambda t, dx, dy: (3.5 + 2.5 * abs(dy)) / s, 0, ox=x, oy=y, k=s)


def rounded_rect_d(x0, y0, x1, y1, r):
    k = 0.5523 * r
    return (f"M{x0 + r} {y0} L {x1 - r} {y0} C {x1 - r + k} {y0}, {x1} {y0 + r - k}, {x1} {y0 + r} L {x1} {y1 - r} "
            f"C {x1} {y1 - r + k}, {x1 - r + k} {y1}, {x1 - r} {y1} L {x0 + r} {y1} C {x0 + r - k} {y1}, {x0} {y1 - r + k}, {x0} {y1 - r} "
            f"L {x0} {y0 + r} C {x0} {y0 + r - k}, {x0 + r - k} {y0}, {x0 + r} {y0} Z")


# ------------------------------------------------------------------ 1 · L'entrée
def hood_lamp(c, x, y, flip=1, k=1.0):
    """la tête du candélabre : la crosse finit en feuille noire qui coiffe un globe blanc ; (x, y) = haut du globe.
    flip = 1 : la feuille descend du côté droit"""
    X = lambda dx: x + flip * dx * k  # noqa: E731
    Y = lambda dy: y + dy * k  # noqa: E731
    c.ellipse(x, Y(22), 14 * k, 20 * k, fill=255)
    c.ellipse(x, Y(22), 14 * k, 20 * k, outline=0, w=max(3.5, 4 * k))
    c.fill(f"M{X(-16)} {Y(12)} C {X(-16)} {Y(-6)}, {X(-4)} {Y(-14)}, {X(8)} {Y(-12)} C {X(22)} {Y(-10)}, {X(28)} {Y(8)}, {X(22)} {Y(44)} "
           f"C {X(18)} {Y(24)}, {X(10)} {Y(6)}, {X(-16)} {Y(12)} Z")


def art_entree():
    L = LAYOUT["nouveau"]
    c = Canvas()
    for fl in (1, -1):
        X = (lambda x: x) if fl == 1 else (lambda x: W - x)
        # la tige : du pied évasé, elle monte, s'incline vers l'intérieur et se recourbe en crosse au-dessus de l'enseigne
        c.ribbon(f"M{X(124)} 470 C {X(128)} 400, {X(134)} 330, {X(140)} 250 C {X(146)} 170, {X(146)} 90, {X(170)} 46 "
                 f"C {X(190)} 14, {X(236)} 10, {X(256)} 30 C {X(266)} 40, {X(266)} 52, {X(258)} 60", lambda s, dx, dy: 17 - 10 * s, caps=False)
        c.fill(f"M{X(102)} 480 C {X(110)} 470, {X(114)} 456, {X(116)} 440 L {X(133)} 440 C {X(134)} 456, {X(138)} 470, {X(146)} 480 Z")
        c.ribbon(f"M{X(132)} 452 L {X(116)} 452", const(5))
        hood_lamp(c, X(252), 70, fl)
        # le bras qui porte l'enseigne, et son coup de fouet
        c.ribbon(f"M{X(143)} 196 C {X(160)} 154, {X(190)} 132, {X(236)} 130", taper(8, 5))
        c.ribbon(f"M{X(236)} 130 C {X(252)} 130, {X(258)} 118, {X(250)} 110 C {X(244)} 104, {X(234)} 108, {X(236)} 116", taper(5, 3))
        c.ribbon(f"M{X(138)} 300 C {X(150)} 286, {X(160)} 262, {X(172)} 248", taper(7, 4))
        c.ribbon(f"M{X(140)} 236 C {X(124)} 226, {X(118)} 208, {X(124)} 192", taper(5, 3))
    # l'enseigne : un fort filet aux bouts arrondis, un filet plus fin dedans ; un petit bourgeon au sommet
    c.ribbon(rounded_rect_d(172, 140, 628, 306, 56), lambda s, dx, dy: 4.5 + 4 * abs(dy))
    c.ribbon(rounded_rect_d(184, 152, 616, 294, 46), const(3), caps=False)
    c.fill("M400 126 C 408 132, 410 138, 400 146 C 390 138, 392 132, 400 126 Z")
    # le cartouche de la date, accroché sous l'enseigne
    c.fill(rounded_rect_d(246, 300, 554, 346, 22), 255)
    c.ribbon(rounded_rect_d(246, 300, 554, 346, 22), lambda s, dx, dy: 3.5 + 1.5 * abs(dy), caps=False)
    # la balustrade : des montants à bouton, un arc par panneau, un écusson « M » au milieu
    y0, y1 = 384, 470
    posts = [166, 260, 354, 446, 540, 634]
    c.ribbon(f"M{posts[0]} {y1} L {posts[-1]} {y1}", const(5))
    c.ribbon(f"M{posts[0]} {y0 + 24} L {posts[-1]} {y0 + 24}", const(3))
    for x in posts:
        c.ribbon(f"M{x} {y0 - 4} L {x} 480", const(6))
        c.ellipse(x, y0 - 8, 6, 6, fill=0)
        c.fill(f"M{x} {y0 - 26} C {x + 4} {y0 - 20}, {x + 4} {y0 - 16}, {x} {y0 - 12} C {x - 4} {y0 - 16}, {x - 4} {y0 - 20}, {x} {y0 - 26} Z")
    for a, b in zip(posts, posts[1:]):
        m = (a + b) / 2
        c.ribbon(f"M{a + 6} {y0 + 24} C {a + 8} {y0 + 2}, {a + 18} {y0}, {a + 30} {y0} L {b - 30} {y0} C {b - 18} {y0}, {b - 8} {y0 + 2}, {b - 6} {y0 + 24}", const(3.5), caps=False)
        for dx in (-30, 30):
            c.ribbon(f"M{m + dx} {y0 + 24} L {m + dx} {y1}", const(3))
        ecusson(c, m, 434, 0.52)
    return c.bits()


# ------------------------------------------------------------------ 2 · Le cartouche
def art_cartouche():
    c = Canvas()
    top = "M120 150 C 150 110, 220 96, 300 98 C 350 98, 380 80, 400 52 C 420 80, 450 98, 500 98 C 580 96, 650 110, 680 150"
    bot = "M120 330 C 150 370, 220 384, 300 382 C 350 382, 380 396, 400 418 C 420 396, 450 382, 500 382 C 580 384, 650 370, 680 330"
    side = "M120 150 C 96 190, 96 290, 120 330"
    swell = lambda s, dx, dy: 3.5 + 7 * math.sin(math.pi * s) ** 2  # noqa: E731
    c.ribbon(top, swell)
    c.ribbon(bot, swell)
    c.ribbon(side, taper(5, 5, 0.6))
    c.ribbon(mirror_d(side), taper(5, 5, 0.6))
    c.ellipse(400, 44, 7, 7, fill=0)
    c.ellipse(400, 428, 6, 6, fill=0)
    vol_t = "M120 150 C 96 140, 84 120, 92 100 C 98 86, 114 88, 114 100"
    vol_b = "M120 330 C 96 340, 84 360, 92 380 C 98 394, 114 392, 114 380"
    for d in (vol_t, vol_b, mirror_d(vol_t), mirror_d(vol_b)):
        c.ribbon(d, taper(5, 3))
    return c.bits()


# ------------------------------------------------------------------ 3 · À aiguilles (le muguet)
def art_muguet():
    L = LAYOUT["muguet"]
    cx, cy, r = L["cx"], L["cy"], L["r"]
    c = Canvas()
    k = 0.5523 * r
    ring = (f"M{cx - 36} 490 C {cx - 36} 462, {cx - 20} {cy + r + 4}, {cx} {cy + r} "
            f"C {cx - k} {cy + r}, {cx - r} {cy + k}, {cx - r} {cy} C {cx - r} {cy - k}, {cx - k} {cy - r}, {cx} {cy - r} "
            f"C {cx + k} {cy - r}, {cx + r} {cy - k}, {cx + r} {cy} C {cx + r} {cy + k * 0.8}, {cx + r * 0.86} {cy + r * 0.62}, {cx + r * 0.66} {cy + r * 0.78}")
    c.ribbon(ring, lambda s, dx, dy: 14 - 8 * s)
    c.ribbon(f"M{cx} {cy - r} C {cx + 2} {cy - r - 40}, {cx + 30} {cy - r - 72}, {cx + 60} {cy - r - 68} C {cx + 72} {cy - r - 66}, {cx + 76} {cy - r - 56}, {cx + 70} {cy - r - 50}", taper(9, 5))
    hood_lamp(c, cx + 66, cy - r - 50, 1, 0.8)
    for i in range(12):
        if i % 3:
            a = math.radians(i * 30)
            c.ellipse(cx + (r - 30) * math.sin(a), cy - (r - 30) * math.cos(a), 5, 5, fill=0)
    for lab, ang in (("12", 0), ("3", 90), ("6", 180), ("9", 270)):
        a = math.radians(ang)
        draw_digits(c, lab, cx + (r - 58) * math.sin(a), cy - (r - 58) * math.cos(a), 42)
    return c.bits()


# ------------------------------------------------------------------ 4 · La plaque (plaque émaillée sur le carrelage du quai)
def art_plaque(tiles=True):
    c = Canvas()
    d, k = c.d, S
    # 10/12 (Malo : « la plaque devait avoir des personnalisations ») : « Fond uni », sans le carrelage
    if not tiles:
        d.rounded_rectangle([92 * k, 110 * k, 708 * k, 370 * k], 22 * k, fill=0)
        d.rounded_rectangle([106 * k, 124 * k, 694 * k, 356 * k], 14 * k, outline=255, width=3 * k)
        d.rounded_rectangle([114 * k, 132 * k, 686 * k, 348 * k], 10 * k, outline=255, width=2 * k)
        for x, yy in ((126, 144), (674, 144), (126, 336), (674, 336)):
            c.ellipse(x, yy, 6, 6, fill=255)
            c.ellipse(x, yy, 2.4, 2.4, fill=0)
        d.rectangle([270 * k, 291 * k, 530 * k, 293 * k], fill=255)
        return c.bits()
    # le carrelage biseauté : joints de 2 px, carreaux de 56 × 28 en quinconce, sous une frise pleine
    tw, th, y = 56, 28, 14
    r = 0
    while y < H:
        d.rectangle([0, y * k, W * k, (y + 2) * k], fill=0)
        x = -(tw // 2 if r % 2 else 0)
        while x < W:
            if x > 0:
                d.rectangle([x * k, y * k, (x + 2) * k, min(y + th, H) * k], fill=0)
            x += tw
        y += th
        r += 1
    d.rectangle([0, 0, W * k, 14 * k], fill=0)
    # la plaque, avec un joint large autour ; double filet et quatre rivets
    d.rounded_rectangle([78 * k, 96 * k, 722 * k, 384 * k], 30 * k, fill=255)
    d.rounded_rectangle([92 * k, 110 * k, 708 * k, 370 * k], 22 * k, fill=0)
    d.rounded_rectangle([106 * k, 124 * k, 694 * k, 356 * k], 14 * k, outline=255, width=3 * k)
    d.rounded_rectangle([114 * k, 132 * k, 686 * k, 348 * k], 10 * k, outline=255, width=2 * k)
    for x, yy in ((126, 144), (674, 144), (126, 336), (674, 336)):
        c.ellipse(x, yy, 6, 6, fill=255)
        c.ellipse(x, yy, 2.4, 2.4, fill=0)
    d.rectangle([270 * k, 291 * k, 530 * k, 293 * k], fill=255)  # le filet entre l'heure et la date
    return c.bits()


# ------------------------------------------------------------------ 5 · L'indicateur (le plan lumineux de 1937)
def art_indicateur():
    L = LAYOUT["indicateur"]
    c = Canvas()
    d, k = c.d, S
    d.rounded_rectangle([24 * k, 22 * k, 776 * k, 458 * k], 16 * k, outline=0, width=6 * k)
    d.rounded_rectangle([24 * k, 22 * k, 776 * k, 80 * k], 16 * k, fill=0)
    d.rectangle([24 * k, 60 * k, 776 * k, 80 * k], fill=0)
    f = ImageFont.truetype(SERIF_BOLD, 21 * k)
    title, track = "INDICATEUR LUMINEUX D’ITINÉRAIRES", 5
    ws = [d.textlength(ch, font=f) for ch in title]
    x = W * k / 2 - (sum(ws) + track * k * (len(title) - 1)) / 2
    for ch, w in zip(title, ws):
        d.text((x, 60 * k), ch, font=f, fill=255, anchor="ls")
        x += w + track * k
    # la ligne et ses 12 ampoules éteintes (anneaux) ; l'objet remplit celles des minutes passées
    y, x0, x1 = L["line_y"], L["x0"], L["x1"]
    d.rounded_rectangle([x0 * k, (y - 4) * k, x1 * k, (y + 4) * k], 4 * k, fill=0)
    fl = ImageFont.truetype(SERIF_BOLD, 17 * k)
    for i in range(12):
        bx = x0 + i * (x1 - x0) / 11
        c.ellipse(bx, y, 13, 13, fill=0)
        c.ellipse(bx, y, 9, 9, fill=255)
        d.text((bx * k, (y + 52) * k), f"{i * 5:02d}", font=fl, fill=0, anchor="ms")
    return c.bits()


# ------------------------------------------------------------------ les chiffres « 1900 » (plume large)
D = {
    "0": ["M50 12 C 82 12, 90 58, 90 88 C 90 132, 74 160, 48 160 C 20 160, 10 128, 10 90 C 10 46, 22 12, 50 12 Z"],
    "1": ["M26 40 C 42 34, 52 24, 56 10", "M56 10 L 56 158"],
    "2": ["M14 46 C 14 22, 32 10, 52 10 C 76 10, 88 28, 86 50 C 84 82, 40 112, 14 158", "M14 158 L 88 158"],
    "3": ["M16 32 C 24 16, 38 10, 54 10 C 76 10, 86 26, 84 42 C 82 58, 66 66, 46 66 C 74 66, 90 86, 90 110 C 90 140, 70 160, 46 160 C 28 160, 14 150, 10 136"],
    "4": ["M66 158 L 66 12", "M66 12 L 10 114", "M10 114 L 92 114"],
    "5": ["M86 12 L 30 12", "M30 12 L 22 72", "M22 72 C 36 62, 46 58, 56 58 C 78 58, 90 80, 90 106 C 90 138, 72 160, 48 160 C 30 160, 16 152, 10 138"],
    "6": ["M82 24 C 72 14, 62 10, 50 10 C 24 10, 10 50, 10 100 C 10 136, 26 160, 50 160 C 74 160, 90 140, 90 112 C 90 84, 74 66, 52 66 C 32 66, 16 80, 12 98"],
    "7": ["M10 12 L 90 12", "M90 12 C 64 50, 48 100, 44 158"],
    "8": ["M50 64 C 28 64, 16 52, 16 36 C 16 20, 30 10, 50 10 C 70 10, 84 20, 84 36 C 84 52, 72 64, 50 64 C 24 64, 10 84, 10 110 C 10 140, 28 160, 50 160 C 72 160, 90 140, 90 110 C 90 84, 76 64, 50 64 Z"],
    "9": ["M18 146 C 28 156, 40 160, 50 160 C 76 160, 90 120, 90 70 C 90 34, 74 10, 50 10 C 26 10, 10 30, 10 58 C 10 86, 26 104, 48 104 C 68 104, 84 90, 88 72"],
}
ADV = {"1": 78}
EXTRA = {"7": ["M32 86 C 46 80, 60 80, 72 86"]}
LENS = "M0 -14 C 9 -4, 9 4, 0 14 C -9 4, -9 -4, 0 -14 Z"


def glyph_width(ch, h):
    k = h / 150.0
    return (46 if ch == ":" else ADV.get(ch, 100) + 12) * k


def draw_glyph(c, ch, x, top, h):
    """un chiffre (ou « : »), haut de h px, le coin haut-gauche de sa case en (x, top)"""
    k = h / 150.0
    if ch == ":":
        c.fill(LENS, 0, x + 18 * k, top + 52 * k, k)
        c.fill(LENS, 0, x + 18 * k, top + 112 * k, k)
        return
    for p in D[ch]:
        c.ribbon(p, nib(6.5, 23), ox=x, oy=top - 10 * k, k=k)
    for p in EXTRA.get(ch, []):
        c.ribbon(p, const(6), ox=x, oy=top - 10 * k, k=k)


def draw_digits(c, s, cx, cy, h):
    w = sum(glyph_width(ch, h) for ch in s)
    x = cx - w / 2
    for ch in s:
        draw_glyph(c, ch, x, cy - h * 0.53, h)
        x += glyph_width(ch, h)


def glyph_bitmaps(h):
    """chaque chiffre, puis « : », en image 1 bit de même hauteur"""
    out = []
    for ch in "0123456789:":
        gw = int(math.ceil(glyph_width(ch, h))) + 4
        c = Canvas(gw, h + 6)
        draw_glyph(c, ch, 2, 4, h)
        out.append(c.bits())
    return out


# ------------------------------------------------------------------ écriture : en-tête C (RLE) et images de l'appli
def rle(img):
    """plages alternées blanc / noir, en partant du blanc, sur toute l'image ligne après ligne ; chaque longueur en
    1 octet (< 128) ou 2 octets (bit haut = suite)"""
    px = img.load()
    runs, cur, n = [], 255, 0
    for y in range(img.height):
        for x in range(img.width):
            v = 0 if px[x, y] == 0 else 255
            if v == cur:
                n += 1
            else:
                runs.append(n)
                cur, n = v, 1
    runs.append(n)
    out = bytearray()
    for r in runs:
        while r > 32767:  # une plage trop longue : coupée par une plage vide de l'autre couleur
            out += bytes([0xFF, 0xFF, 0x00])
            r -= 32767
        out += bytes([r]) if r < 128 else bytes([0x80 | (r >> 8), r & 0xFF])
    return out


def packed(img):
    px = img.load()
    bpr = (img.width + 7) // 8
    data = bytearray()
    for y in range(img.height):
        for xb in range(bpr):
            b = 0
            for k in range(8):
                x = xb * 8 + k
                if x < img.width and px[x, y] == 0:
                    b |= 0x80 >> k
            data.append(b)
    return data


def carray(name, data):
    s = f"const uint8_t {name}[] PROGMEM = {{\n"
    for i in range(0, len(data), 40):
        s += "  " + ",".join(f"0x{v:02x}" for v in data[i:i + 40]) + ",\n"
    return s + "};\n"


def to_png(img, path):
    """encre noire sur fond transparent (l'appli la teinte : noir, ou blanc sur noir)"""
    a = img.convert("L").point(lambda v: 255 - v)
    rgba = Image.new("RGBA", img.size, (0, 0, 0, 0))
    rgba.putalpha(a)
    rgba.save(path, optimize=True)


def main():
    arts = {"nouveau": art_entree(), "cartouche": art_cartouche(), "muguet": art_muguet(), "plaque": art_plaque(), "plaque_uni": art_plaque(False), "indicateur": art_indicateur()}
    hdr = ["// V13 — la famille « 1900 » (Guimard) : décors 1 bit compressés par plages, et les chiffres. Fait par esp32/tools/gen_1900b.py\n",
           "#pragma once\n#include <stdint.h>\n#ifndef PROGMEM\n#define PROGMEM\n#endif\n"]
    sizes = {}
    for k, img in arts.items():
        data = rle(img)
        sizes[k] = len(data)
        hdr.append(carray(f"ART1900_{k.upper()}", data))
        to_png(img, os.path.join(ASSETS, f"clock1900-{k}.png"))
    digits = {}
    for name, h in (("DIGNV", DIGIT_H), ("DIGNVL", DIGIT_H_L)):
        glyphs = glyph_bitmaps(h)
        blob, offs = bytearray(), []
        for g in glyphs:
            # 12/12 (place dans l'objet) : chaque chiffre compressé par plages, comme les décors (30 Ko → ~6 Ko)
            offs.append((len(blob), g.width))
            blob += rle(g)
        digits[name] = (glyphs[0].height, [w for _, w in offs])
        hdr.append(f"const int {name}_H = {glyphs[0].height};\n")
        hdr.append(f"const uint16_t {name}_OFF[11] = {{" + ",".join(str(o) for o, _ in offs) + "};\n")
        hdr.append(f"const uint8_t {name}_W[11] = {{" + ",".join(str(w) for _, w in offs) + "};\n")
        hdr.append(carray(name, blob))
        sizes[name] = len(blob)
        if name == "DIGNV":
            for ch, g in zip("0123456789:", glyphs):
                to_png(g, os.path.join(ASSETS, f"digit1900-{'colon' if ch == ':' else ch}.png"))
    L = LAYOUT
    hdr.append(f"const int NV_TIME_CY = {L['nouveau']['time_cy']}, NV_DATE_Y = {L['nouveau']['date_y']}, NV_DATE_W = {L['nouveau']['date_w']};\n")
    hdr.append(f"const int CA_TIME_CY = {L['cartouche']['time_cy']}, CA_DATE_Y = {L['cartouche']['date_y']}, CA_DATE_W = {L['cartouche']['date_w']};\n")
    hdr.append(f"const int MU_CX = {L['muguet']['cx']}, MU_CY = {L['muguet']['cy']}, MU_R = {L['muguet']['r']}, MU_DATE_Y = {L['muguet']['date_y']};\n")
    hdr.append(f"const int PQ_TIME_CY = {L['plaque']['time_cy']}, PQ_DATE_Y = {L['plaque']['date_y']}, PQ_DATE_W = {L['plaque']['date_w']};\n")
    I = L["indicateur"]
    hdr.append(f"const int IN_TIME_CY = {I['time_cy']}, IN_DATE_Y = {I['date_y']}, IN_DATE_W = {I['date_w']}, IN_LINE_Y = {I['line_y']}, IN_X0 = {I['x0']}, IN_X1 = {I['x1']};\n")
    open(OUT_H, "w").write("".join(hdr))
    ts = ("// V13 — la famille « 1900 » : mise en page partagée avec l'objet (clock_alarm.h). Fait par esp32/tools/gen_1900b.py\n"
          f"export const DIG1900 = {{ h: {digits['DIGNV'][0]}, w: [{', '.join(map(str, digits['DIGNV'][1]))}], size: {DIGIT_H} }};\n"
          f"export const DIG1900_L = {{ h: {digits['DIGNVL'][0]}, w: [{', '.join(map(str, digits['DIGNVL'][1]))}], size: {DIGIT_H_L} }};\n"
          f"export const LAYOUT1900 = {{ nouveau: {{ timeCy: {L['nouveau']['time_cy']}, dateY: {L['nouveau']['date_y']}, dateW: {L['nouveau']['date_w']} }}, "
          f"cartouche: {{ timeCy: {L['cartouche']['time_cy']}, dateY: {L['cartouche']['date_y']}, dateW: {L['cartouche']['date_w']} }}, "
          f"muguet: {{ cx: {L['muguet']['cx']}, cy: {L['muguet']['cy']}, r: {L['muguet']['r']}, dateY: {L['muguet']['date_y']} }}, "
          f"plaque: {{ timeCy: {L['plaque']['time_cy']}, dateY: {L['plaque']['date_y']}, dateW: {L['plaque']['date_w']} }}, "
          f"indicateur: {{ timeCy: {L['indicateur']['time_cy']}, dateY: {L['indicateur']['date_y']}, dateW: {L['indicateur']['date_w']}, "
          f"lineY: {L['indicateur']['line_y']}, x0: {L['indicateur']['x0']}, x1: {L['indicateur']['x1']} }} }} as const;\n")
    open(OUT_TS, "w").write(ts)
    print("octets :", sizes)
    if len(sys.argv) > 1:
        return arts, glyphs
    return None


if __name__ == "__main__":
    main()
