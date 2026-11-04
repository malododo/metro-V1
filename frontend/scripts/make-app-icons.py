# Icônes de l'appli (Réglages › Apparence › Icône) : 6 dessins liés aux transports, en 8 couleurs.
# Produit assets/app-icons/fg_<dessin>.png (premier plan blanc, 432 px, pour les icônes adaptatives Android)
# et assets/app-icons/<dessin>_<couleur>.png (icône complète 192 px, pour l'appli et les anciens Android).
# Chaque dessin est recentré d'après sa vraie silhouette et mis à la même taille : rien ne paraît décalé,
# et tout reste dans la zone sûre des icônes adaptatives (le lanceur peut les découper en cercle).
from PIL import Image, ImageDraw, ImageFont
import os

HERE = os.path.dirname(__file__)
OUT = os.path.join(HERE, "..", "assets", "app-icons")
BOLD = os.path.join(HERE, "..", "assets", "fonts", "Inter-Bold.ttf")
DESIGNS = ["quai", "rame", "ticket", "ligne", "pastille", "depart"]
COLORS = {"nuit": "#000000", "bleu": "#0A84FF", "vert": "#1E9E57", "corail": "#FF5A4E",
          "violet": "#62259D", "orange": "#F07D00", "rose": "#E8438B", "menthe": "#00A88E", "or": "#B8860B"}
S = 4          # dessin agrandi puis réduit : bords lisses
FILL = 0.50    # le dessin occupe la moitié du carré (zone sûre Android : 61 %)
CLEAR = (0, 0, 0, 0)
WHITE = (255, 255, 255, 255)


def raw(name, W):
    """Dessin blanc sur transparent, à peu près centré ; recentré ensuite d'après sa silhouette."""
    im = Image.new("RGBA", (W, W), CLEAR)
    d = ImageDraw.Draw(im)
    c = W / 2
    k = W / 432
    if name == "quai":  # cadran, quart d'heure plein, quai
        r, t = 82 * k, 17 * k
        d.ellipse([c - r, c - r, c + r, c + r], outline=WHITE, width=int(t))
        d.pieslice([c - r + t * 1.6, c - r + t * 1.6, c + r - t * 1.6, c + r - t * 1.6], -90, 0, fill=WHITE)
        d.ellipse([c - 9 * k, c - 9 * k, c + 9 * k, c + 9 * k], fill=WHITE)
        d.rounded_rectangle([c - 104 * k, c + r + 30 * k, c + 104 * k, c + r + 30 * k + t], radius=t / 2, fill=WHITE)
    elif name == "rame":  # l'avant d'une rame de métro, sur ses rails
        w, h = 168 * k, 196 * k
        x0, y0 = c - w / 2, c - h / 2
        d.rounded_rectangle([x0, y0, x0 + w, y0 + h], radius=46 * k, fill=WHITE)
        d.rounded_rectangle([x0 + 24 * k, y0 + 28 * k, x0 + w - 24 * k, y0 + 96 * k], radius=16 * k, fill=CLEAR)
        for dx in (-46, 46):
            d.ellipse([c + dx * k - 15 * k, y0 + 136 * k, c + dx * k + 15 * k, y0 + 166 * k], fill=CLEAR)
        d.rounded_rectangle([c - 112 * k, y0 + h + 22 * k, c + 112 * k, y0 + h + 38 * k], radius=8 * k, fill=WHITE)
    elif name == "ticket":  # un ticket, ses encoches et sa piste magnétique
        w, h = 232 * k, 142 * k
        x0, y0 = c - w / 2, c - h / 2
        d.rounded_rectangle([x0, y0, x0 + w, y0 + h], radius=20 * k, fill=WHITE)
        for x in (x0, x0 + w):
            d.ellipse([x - 22 * k, c - 22 * k, x + 22 * k, c + 22 * k], fill=CLEAR)
        d.rectangle([x0, y0 + h - 44 * k, x0 + w, y0 + h - 24 * k], fill=CLEAR)
        d.ellipse([x0 + w - 70 * k, y0 + 26 * k, x0 + w - 40 * k, y0 + 56 * k], fill=CLEAR)
        d.rounded_rectangle([x0 + 34 * k, y0 + 30 * k, x0 + 120 * k, y0 + 44 * k], radius=7 * k, fill=CLEAR)
        d.rounded_rectangle([x0 + 34 * k, y0 + 58 * k, x0 + 92 * k, y0 + 72 * k], radius=7 * k, fill=CLEAR)
    elif name == "ligne":  # un plan de ligne en escalier : trois stations, la dernière pleine
        pts = [(c - 100 * k, c + 80 * k), (c - 20 * k, c + 80 * k), (c + 60 * k, c), (c + 60 * k, c - 80 * k)]
        d.line(pts, fill=WHITE, width=int(28 * k), joint="curve")
        for i, (x, y) in enumerate((pts[0], pts[2], pts[3])):
            d.ellipse([x - 32 * k, y - 32 * k, x + 32 * k, y + 32 * k], fill=WHITE)
            if i < 2:
                d.ellipse([x - 14 * k, y - 14 * k, x + 14 * k, y + 14 * k], fill=CLEAR)
    elif name == "pastille":  # la pastille « M » des entrées de métro
        r, t = 100 * k, 16 * k
        d.ellipse([c - r, c - r, c + r, c + r], outline=WHITE, width=int(t))
        f = ImageFont.truetype(BOLD, int(118 * k))
        d.text((c, c + 2 * k), "M", font=f, fill=WHITE, anchor="mm")
    elif name == "depart":  # l'afficheur : « 3 min »
        f = ImageFont.truetype(BOLD, int(190 * k))
        fs = ImageFont.truetype(BOLD, int(64 * k))
        base = c + 64 * k
        d.text((c + 2 * k, base), "3", font=f, fill=WHITE, anchor="rs")
        d.text((c + 18 * k, base), "min", font=fs, fill=WHITE, anchor="ls")
        d.rounded_rectangle([c - 108 * k, base + 34 * k, c + 128 * k, base + 50 * k], radius=8 * k, fill=WHITE)
    return im


def glyph(name, size):
    """Glyphe recentré (centre de sa silhouette au centre du carré) et à la même taille que les autres."""
    W = size * S
    im = raw(name, W)
    box = im.getbbox()
    crop = im.crop(box)
    target = W * FILL
    scale = target / max(crop.width, crop.height)
    crop = crop.resize((max(1, int(crop.width * scale)), max(1, int(crop.height * scale))), Image.LANCZOS)
    out = Image.new("RGBA", (W, W), CLEAR)
    out.alpha_composite(crop, ((W - crop.width) // 2, (W - crop.height) // 2))
    return out.resize((size, size), Image.LANCZOS)


if __name__ == "__main__":
    os.makedirs(OUT, exist_ok=True)
    for f in os.listdir(OUT):
        os.remove(os.path.join(OUT, f))
    for name in DESIGNS:
        glyph(name, 432).save(os.path.join(OUT, f"fg_{name}.png"))
        g = glyph(name, 192)
        for col, hexa in COLORS.items():
            if col == "or" and name != "ticket":
                continue  # couleur secrète : seulement le ticket doré
            n = 192
            bg = Image.new("RGBA", (n * S, n * S), CLEAR)
            ImageDraw.Draw(bg).rounded_rectangle([0, 0, n * S - 1, n * S - 1], radius=int(n * S * 0.225), fill=hexa)
            bg = bg.resize((n, n), Image.LANCZOS)
            bg.alpha_composite(g)
            bg.save(os.path.join(OUT, f"{name}_{col}.png"))
    print("icônes :", len(os.listdir(OUT)))
