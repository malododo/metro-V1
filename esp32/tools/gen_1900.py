"""V10, point 19 — le cadran secret « 1900 », d'après l'entrée de Porte Dauphine (Guimard) : la marquise en éventail,
l'arc en fer à cheval, les tiges en fonte, le panneau « QUAi D'HeURe » et les clôtures. Dessiné ici en image 1 bit
(800 × 480), écrite dans esp32/metro_display/art_1900.h ; l'objet n'y ajoute que l'heure et la date.

    python3 esp32/tools/gen_1900.py [aperçu.png]
"""
import math
import os
import sys

from PIL import Image, ImageDraw, ImageFont

S = 3                      # dessin en 3× puis réduit : des courbes lisses
W, H = 800, 480
HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "..", "metro_display", "art_1900.h")
FONT = "/usr/share/fonts/truetype/google-fonts/Poppins-Medium.ttf"

img = Image.new("L", (W * S, H * S), 255)
d = ImageDraw.Draw(img)
P = lambda x, y: (x * S, y * S)  # noqa: E731
INK = 0


def line(pts, w):
    d.line([P(*p) for p in pts], fill=INK, width=int(w * S), joint="curve")
    for p in (pts[0], pts[-1]):
        r = w * S / 2
        d.ellipse([p[0] * S - r, p[1] * S - r, p[0] * S + r, p[1] * S + r], fill=INK)


def arc_pts(cx, cy, r, a0, a1, n=60):
    return [(cx + r * math.cos(math.radians(a0 + (a1 - a0) * i / n)), cy - r * math.sin(math.radians(a0 + (a1 - a0) * i / n))) for i in range(n + 1)]


# ---- la marquise : 14 panneaux en éventail, un point sur deux (verre), bord festonné
CX, CY, R_OUT, R_IN = 400, 440, 418, 225
A0, A1, N = 147.0, 33.0, 14
stipple = Image.new("L", (W * S, H * S), 255)
sd = ImageDraw.Draw(stipple)
mask = Image.new("L", (W * S, H * S), 0)
md = ImageDraw.Draw(mask)
step = (A1 - A0) / N
outline_paths = []
for i in range(N):
    a, b = A0 + step * i, A0 + step * (i + 1)
    m = (a + b) / 2
    # le panneau : du rayon intérieur au bord, terminé par un arrondi (le feston)
    left = arc_pts(CX, CY, R_IN, a, a, 1)[:1] + [(CX + R_OUT * math.cos(math.radians(a)), CY - R_OUT * math.sin(math.radians(a)))]
    # feston : un demi-cercle posé sur la corde du bout du panneau
    pa = (CX + R_OUT * math.cos(math.radians(a)), CY - R_OUT * math.sin(math.radians(a)))
    pb = (CX + R_OUT * math.cos(math.radians(b)), CY - R_OUT * math.sin(math.radians(b)))
    mx, my = (pa[0] + pb[0]) / 2, (pa[1] + pb[1]) / 2
    half = math.dist(pa, pb) / 2
    ang = math.degrees(math.atan2(-(pb[1] - pa[1]), pb[0] - pa[0]))
    bulge = [(mx + half * math.cos(math.radians(ang + 180 - t)), my - half * 0.9 * math.sin(math.radians(ang + 180 - t)) * 0 - 0)
             for t in range(0, 181, 6)]
    # demi-ellipse vers l'extérieur
    nx, ny = math.cos(math.radians(m)), -math.sin(math.radians(m))
    tx, ty = (pb[0] - pa[0]) / (2 * half), (pb[1] - pa[1]) / (2 * half)
    bulge = [(mx - tx * half * math.cos(math.radians(t)) + nx * half * 0.85 * math.sin(math.radians(t)),
              my - ty * half * math.cos(math.radians(t)) + ny * half * 0.85 * math.sin(math.radians(t))) for t in range(0, 181, 5)]
    inner = arc_pts(CX, CY, R_IN, b, a, 8)
    poly = [inner[-1], pa] + bulge + [pb] + inner
    md.polygon([P(*p) for p in poly], fill=255)
    outline_paths.append(poly + [poly[0]])
# le verre : un point sur deux, finement
for y in range(0, H * S, S * 2):
    for x in range((y // (S * 2)) % 2 * S, W * S, S * 2):
        sd.rectangle([x, y, x + S - 1, y + S - 1], fill=0)
img.paste(stipple, (0, 0), mask)
for poly in outline_paths:
    line(poly, 3.2)
# les volutes entre deux panneaux, au bord
for i in range(N + 1):
    a = A0 + step * i
    r = R_OUT + 10
    x, y = CX + r * math.cos(math.radians(a)), CY - r * math.sin(math.radians(a))
    spiral = [(x + (6 - k * 0.22) * math.cos(math.radians(a + 90 + k * 22)), y - (6 - k * 0.22) * math.sin(math.radians(a + 90 + k * 22))) for k in range(22)]
    line(spiral, 1.8)

# ---- l'arc en fer à cheval, les tiges et le dessous blanc
AX, AT, AR = 400, 148, 175           # centre, haut de l'arc, demi-largeur extérieure
# le dessous de l'arc, en blanc (cache le bas des panneaux)
inside = arc_pts(AX, AT + AR, AR - 8, 180, 0, 80) + [(AX + AR - 8, H), (AX - AR + 8, H)]
d.polygon([P(*p) for p in inside], fill=255)
# bord de l'arc (épais), tiges qui s'évasent en bas
arc_o = arc_pts(AX, AT + AR, AR, 180, 0, 80)
arc_i = arc_pts(AX, AT + AR, AR - 16, 180, 0, 80)
for k in range(len(arc_o) - 1):
    d.polygon([P(*arc_o[k]), P(*arc_o[k + 1]), P(*arc_i[k + 1]), P(*arc_i[k])], fill=INK)
for side in (-1, 1):
    xo, xi = AX + side * AR, AX + side * (AR - 16)
    leg = [(xo, AT + AR), (xi, AT + AR)]
    # la tige descend, puis s'évase vers l'extérieur en bas (fonte)
    pts_i = [(xi + side * (0 if t < 0.55 else 30 * ((t - 0.55) / 0.45) ** 2), AT + AR + t * (H - AT - AR)) for t in [k / 40 for k in range(41)]]
    pts_o = [(xo + side * (0 if t < 0.45 else 46 * ((t - 0.45) / 0.55) ** 2), AT + AR + t * (H - AT - AR)) for t in [k / 40 for k in range(41)]]
    d.polygon([P(*p) for p in pts_i + pts_o[::-1]], fill=INK)
# la traverse sous l'arc
line([(AX - AR + 16, 268), (AX + AR - 16, 268)], 3)

# ---- le panneau « QUAi D'HeURe » : un cartouche arrondi, double filet, crosses de chaque côté
SX0, SX1, SY0, SY1 = 268, 532, 278, 326
d.rounded_rectangle([P(SX0, SY0), P(SX1, SY1)], radius=24 * S, fill=255, outline=INK, width=3 * S)
d.rounded_rectangle([P(SX0 + 6, SY0 + 6), P(SX1 - 6, SY1 - 6)], radius=18 * S, outline=INK, width=int(1.6 * S))
for side in (-1, 1):
    x = SX0 - 4 if side < 0 else SX1 + 4
    curl = [(x + side * (4 + 5 * math.cos(math.radians(t))), 300 - 9 * math.sin(math.radians(t))) for t in range(-90, 200, 15)]
    line(curl, 2)
# les lettres, de tailles inégales (« QUAi D'HeURe »)
big, small = ImageFont.truetype(FONT, 30 * S), ImageFont.truetype(FONT, 22 * S)
parts = [("QU", big), ("A", big), ("i", small), (" ", small), ("D", big), ("'", small), ("H", big), ("e", small), ("UR", big), ("e", small)]
tw = sum(d.textlength(t, font=f) for t, f in parts)
x = (W * S - tw) / 2
base = 314 * S
for t, f in parts:
    asc = f.getmetrics()[0]
    d.text((x, base - asc), t, font=f, fill=INK)
    x += d.textlength(t, font=f)

# ---- les clôtures en losanges, en bas à gauche et à droite
for x0, x1 in ((18, 184), (616, 782)):
    y0, y1 = 424, 478
    line([(x0, y0), (x1, y0)], 3)
    line([(x0, y1), (x1, y1)], 3)
    for px in (x0, (x0 + x1) / 2, x1):
        line([(px, y0 - 8), (px, y1)], 3.4)
    # losanges
    step_x = 15
    xs = x0
    while xs < x1:
        line([(xs, y0), (min(x1, xs + step_x), y1)], 1.4)
        line([(min(x1, xs + step_x), y0), (xs, y1)], 1.4)
        xs += step_x

small_img = img.resize((W, H), Image.LANCZOS).point(lambda v: 0 if v < 140 else 255, "1")
if len(sys.argv) > 1:
    small_img.convert("L").save(sys.argv[1])
# l'aperçu de l'appli : la même image, encre noire sur fond transparent (teintée en clair sur fond noir)
APP = os.path.join(HERE, "..", "..", "frontend", "assets", "images", "clock-1900.png")
rgba = Image.new("RGBA", (W, H), (0, 0, 0, 0))
rgba.putalpha(small_img.convert("L").point(lambda v: 255 - v))
rgba.save(APP, optimize=True)
# en-tête C : 1 = encre, rangées de 100 octets, bit de poids fort à gauche (comme display.drawBitmap)
px = small_img.load()
data = bytearray()
for y in range(H):
    for xb in range(W // 8):
        b = 0
        for k in range(8):
            if px[xb * 8 + k, y] == 0:
                b |= 0x80 >> k
        data.append(b)
with open(OUT, "w") as f:
    f.write("// V10, point 19 : le cadran « 1900 » (Porte Dauphine), en image 1 bit 800 × 480. Fait par esp32/tools/gen_1900.py\n")
    f.write("#pragma once\n#include <stdint.h>\n")
    f.write("#ifndef PROGMEM\n#define PROGMEM\n#endif\n")
    f.write("const uint8_t ART_1900[] PROGMEM = {\n")
    for i in range(0, len(data), 40):
        f.write("  " + ",".join(f"0x{v:02x}" for v in data[i:i + 40]) + ",\n")
    f.write("};\n")
    # les chiffres de l'heure, dans la même police que le panneau (1 bit, hauteur DIG_H, largeur variable)
    fnt = ImageFont.truetype(FONT, 104)
    glyphs, offs, blob = "0123456789:", [], bytearray()
    asc = fnt.getbbox("0")[1]
    top, bot = fnt.getbbox("0")[1], fnt.getbbox("0")[3]
    DIG_H = bot - top
    for ch in glyphs:
        x0, _, x1, _ = fnt.getbbox(ch)
        adv = int(round(fnt.getlength(ch)))
        gw = max(1, x1 - min(0, x0))
        g = Image.new("L", (adv + 2, DIG_H + 2), 255)
        ImageDraw.Draw(g).text((1, 1 - top), ch, font=fnt, fill=0)
        g = g.point(lambda v: 0 if v < 128 else 255, "1")
        gw = g.width
        bpr = (gw + 7) // 8
        offs.append((len(blob), gw))
        gp = g.load()
        for y in range(g.height):
            for xb in range(bpr):
                b = 0
                for k in range(8):
                    xx = xb * 8 + k
                    if xx < gw and gp[xx, y] == 0:
                        b |= 0x80 >> k
                blob.append(b)
    f.write(f"const int DIG1900_H = {DIG_H + 2};\n")
    f.write("const uint16_t DIG1900_OFF[11] = {" + ",".join(str(o) for o, _ in offs) + "};\n")
    f.write("const uint8_t DIG1900_W[11] = {" + ",".join(str(w) for _, w in offs) + "};\n")
    f.write("const uint8_t DIG1900[] PROGMEM = {\n")
    for i in range(0, len(blob), 40):
        f.write("  " + ",".join(f"0x{v:02x}" for v in blob[i:i + 40]) + ",\n")
    f.write("};\n")
print("art_1900.h :", len(data), "octets, chiffres", len(blob), "octets, hauteur", DIG_H)
