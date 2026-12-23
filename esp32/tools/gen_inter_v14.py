#!/usr/bin/env python3
"""V14 (OBJ-05) : les caractères de l'appli (Inter) pour l'objet, en noir et blanc.
Textes : quatre tailles (capitales de 14, 18, 21 et 24 px), maigre et gras, au format des polices u8g2.
Grands chiffres : 42, 58, 67, 78 et 92 px, en images simples (le format u8g2 limite un caractère à 255 octets).
Usage : gen_inter_v14.py <dossier des Inter-Regular.ttf et Inter-Bold.ttf> > esp32/metro_display/inter_v14.h
Inter : licence SIL Open Font License 1.1 (Rasmus Andersson)."""
import sys
from PIL import Image, ImageDraw, ImageFont

DIR = sys.argv[1]
TEXT = [chr(c) for c in range(32, 127)] + [chr(c) for c in range(160, 256)]
UNI = ["Œ", "œ", "Ÿ", "–", "—", "‘", "’", "“", "”", "•", "…", "→", "−"]
SS = 8


def glyph(font, ch, cap, extra=0.0):
    """(largeur, hauteur, x, bas, avance, bits) : dessiné huit fois trop grand, puis réduit à noir ou blanc."""
    adv = font.getlength(ch) / SS + extra
    x0, y0, x1, y1 = font.getbbox(ch, anchor="ls")
    if x1 <= x0 or y1 <= y0:
        return 0, 0, 0, 0, round(adv), None
    L, T, R, B = x0 // SS - 1, y0 // SS - 1, -(-x1 // SS) + 1, -(-y1 // SS) + 1
    im = Image.new("L", ((R - L) * SS, (B - T) * SS), 0)
    ImageDraw.Draw(im).text((-L * SS, -T * SS), ch, font=font, fill=255, anchor="ls")
    im = im.resize((R - L, B - T), Image.BOX).point(lambda v: 255 if v >= 118 else 0)
    bb = im.getbbox()
    if not bb:
        return 0, 0, 0, 0, round(adv), None
    im = im.crop(bb)
    return im.width, im.height, L + bb[0], -(T + bb[3]), round(adv), [1 if v else 0 for v in im.tobytes()]


class Bits:
    def __init__(self): self.b, self.n = [], 0
    def put(self, v, k):
        for i in range(k):
            if self.n % 8 == 0: self.b.append(0)
            self.b[-1] |= ((v >> i) & 1) << (self.n % 8); self.n += 1


def rle(px, m0, m1, out):
    """Suites de blancs puis de noirs ; un bit dit si la même paire se répète."""
    runs, i, n = [], 0, len(px)
    while i < n:
        a = 0
        while i < n and not px[i]: a += 1; i += 1
        b = 0
        while i < n and px[i]: b += 1; i += 1
        while a > (1 << m0) - 1: runs.append(((1 << m0) - 1, 0)); a -= (1 << m0) - 1
        while b > (1 << m1) - 1: runs.append((a, (1 << m1) - 1)); a = 0; b -= (1 << m1) - 1
        runs.append((a, b))
    k = 0
    while k < len(runs):
        a, b = runs[k]; r = 1
        while k + r < len(runs) and runs[k + r] == (a, b): r += 1
        out.put(a, m0); out.put(b, m1)
        for _ in range(r - 1): out.put(1, 1)
        out.put(0, 1); k += r


def u8(path, cap):
    f = ImageFont.truetype(path, round(cap / 0.727 * SS))
    G = {c: glyph(f, c, cap) for c in TEXT + UNI}
    sb = lambda v: next(k for k in range(1, 9) if -(1 << (k - 1)) <= v < (1 << (k - 1)))
    bw = max(g[0] for g in G.values()).bit_length(); bh = max(g[1] for g in G.values()).bit_length()
    bx = max(sb(g[2]) for g in G.values()); by = max(sb(g[3]) for g in G.values()); bd = max(sb(g[4]) for g in G.values())
    best = None
    for m0 in range(2, 8):
        for m1 in range(2, 7):
            data, ok = {}, True
            for c, g in G.items():
                o = Bits(); o.put(g[0], bw); o.put(g[1], bh)
                for v, k in ((g[2], bx), (g[3], by), (g[4], bd)): o.put(v + (1 << (k - 1)), k)
                if g[5]: rle(g[5], m0, m1, o)
                data[c] = o.b
                if len(o.b) > 252: ok = False
            t = sum(map(len, data.values()))
            if ok and (best is None or t < best[0]): best = (t, m0, m1, data)
    _, m0, m1, data = best
    body, pos = [], {}
    for c in TEXT:
        if c == "A": pos["A"] = len(body)
        if c == "a": pos["a"] = len(body)
        body += [ord(c), len(data[c]) + 2] + data[c]
    body += [0, 0]
    pos["u"] = len(body)
    ub = []
    for c in sorted(UNI): ub += [ord(c) >> 8, ord(c) & 255, len(data[c]) + 3] + data[c]
    body += [0, 4, 0xFF, 0xFF] + ub + [0, 0]
    A, g_, p = G["A"], G["g"], G["("]
    w = lambda v: [v >> 8 & 255, v & 255]
    X0, Y0 = min(g[2] for g in G.values()), min(g[3] for g in G.values())
    s8 = lambda v: v & 255
    head = [len(TEXT), 0, m0, m1, bw, bh, bx, by, bd, max(g[0] for g in G.values()), max(g[1] for g in G.values()), s8(X0), s8(Y0),
            A[1], s8(g_[3]), p[1] + p[3], s8(p[3])] + w(pos["A"]) + w(pos["a"]) + w(pos["u"])
    return head + body


def digits(path, cap):
    f = ImageFont.truetype(path, round(cap / 0.727 * SS)); ch = "0123456789:.-°"
    tab, bits = [], []
    for c in ch:
        w, h, x, y, a, px = glyph(f, c, cap, -0.05 * cap / 0.727)
        tab += [ord(c), w, h, x & 255, y & 255, a & 255, len(bits) >> 8, len(bits) & 255]
        for r in range(h):
            row = px[r * w:(r + 1) * w] + [0] * (-w % 8)
            bits += [sum(b << (7 - i) for i, b in enumerate(row[k:k + 8])) for k in range(0, len(row), 8)]
    return [0xFF, 0x49, cap, len(ch)] + tab + bits


total = 0
print("// Fait par esp32/tools/gen_inter_v14.py : les caractères de l'appli (Inter, SIL Open Font License 1.1) pour l'objet.\n#pragma once\n#include <Arduino.h>")
for n, v in [(f"INTER_{s[0]}{c}", u8(f"{DIR}/Inter-{s}.ttf", c)) for s in ("Regular", "Bold") for c in (14, 18, 21, 24)] + [(f"INTER_N{c}", digits(f"{DIR}/Inter-Bold.ttf", c)) for c in (42, 58, 67, 78, 92)]:
    total += len(v)
    print(f"extern const uint8_t {n}[{len(v)}];\nconst uint8_t {n}[{len(v)}] PROGMEM = {{")
    for i in range(0, len(v), 40): print(",".join(map(str, v[i:i + 40])) + ",")
    print("};")
print(f"{total} octets", file=sys.stderr)
