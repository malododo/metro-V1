# Icônes de l'appli (Réglages › Apparence › Icône) : 4 dessins liés aux transports, en plusieurs couleurs.
# Produit assets/app-icons/fg_<dessin>.png (premier plan blanc, 432 px, pour les icônes adaptatives Android)
# et assets/app-icons/<dessin>_<couleur>.png (icône complète 192 px, pour l'appli et les anciens Android).
from PIL import Image, ImageDraw
import math, os

OUT = os.path.join(os.path.dirname(__file__), "..", "assets", "app-icons")
DESIGNS = ["quai", "rame", "ticket", "ligne"]
COLORS = {"nuit": "#000000", "bleu": "#0A84FF", "vert": "#1E9E57", "corail": "#FF5A4E", "or": "#B8860B"}
S = 4  # dessin agrandi puis réduit : bords lisses

def glyph(name, size):
    """Glyphe blanc sur fond transparent, centré dans un carré size×size (zone utile ≈ 60 %)."""
    W = size * S
    im = Image.new("RGBA", (W, W), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    c = W / 2
    white = (255, 255, 255, 255)
    k = W / 432  # unités : canevas de 432
    if name == "quai":  # cadran, quart d'heure plein, quai
        r, t = 82 * k, 17 * k
        cy = c - 14 * k
        d.ellipse([c - r, cy - r, c + r, cy + r], outline=white, width=int(t))
        d.pieslice([c - r + t * 1.6, cy - r + t * 1.6, c + r - t * 1.6, cy + r - t * 1.6], -90, 0, fill=white)
        d.ellipse([c - 9 * k, cy - 9 * k, c + 9 * k, cy + 9 * k], fill=white)
        d.rounded_rectangle([c - 104 * k, cy + r + 30 * k, c + 104 * k, cy + r + 30 * k + t], radius=t / 2, fill=white)
    elif name == "rame":  # l'avant d'une rame de métro
        w, h = 168 * k, 196 * k
        x0, y0 = c - w / 2, c - h / 2 - 10 * k
        d.rounded_rectangle([x0, y0, x0 + w, y0 + h], radius=46 * k, fill=white)
        d.rounded_rectangle([x0 + 24 * k, y0 + 28 * k, x0 + w - 24 * k, y0 + 96 * k], radius=16 * k, fill=(0, 0, 0, 0))
        for dx in (-46, 46):
            d.ellipse([c + dx * k - 15 * k, y0 + 136 * k, c + dx * k + 15 * k, y0 + 166 * k], fill=(0, 0, 0, 0))
        d.rounded_rectangle([c - 112 * k, y0 + h + 22 * k, c + 112 * k, y0 + h + 38 * k], radius=8 * k, fill=white)
    elif name == "ticket":  # un ticket, ses encoches et sa piste magnétique
        w, h = 232 * k, 142 * k
        x0, y0 = c - w / 2, c - h / 2
        d.rounded_rectangle([x0, y0, x0 + w, y0 + h], radius=20 * k, fill=white)
        for x in (x0, x0 + w):
            d.ellipse([x - 22 * k, c - 22 * k, x + 22 * k, c + 22 * k], fill=(0, 0, 0, 0))
        d.rectangle([x0, y0 + h - 44 * k, x0 + w, y0 + h - 24 * k], fill=(0, 0, 0, 0))
        d.ellipse([x0 + w - 70 * k, y0 + 26 * k, x0 + w - 40 * k, y0 + 56 * k], fill=(0, 0, 0, 0))
        d.rounded_rectangle([x0 + 34 * k, y0 + 30 * k, x0 + 120 * k, y0 + 44 * k], radius=7 * k, fill=(0, 0, 0, 0))
        d.rounded_rectangle([x0 + 34 * k, y0 + 58 * k, x0 + 92 * k, y0 + 72 * k], radius=7 * k, fill=(0, 0, 0, 0))
    elif name == "ligne":  # un plan de ligne : un tracé et trois stations
        pts = [(c - 110 * k, c + 70 * k), (c - 30 * k, c + 70 * k), (c + 40 * k, c - 10 * k), (c + 40 * k, c - 90 * k)]
        d.line(pts, fill=white, width=int(30 * k), joint="curve")
        for (x, y) in (pts[0], pts[2], pts[3]):
            d.ellipse([x - 32 * k, y - 32 * k, x + 32 * k, y + 32 * k], fill=white)
            d.ellipse([x - 15 * k, y - 15 * k, x + 15 * k, y + 15 * k], fill=(0, 0, 0, 0))
        x, y = pts[0]
        d.ellipse([x - 32 * k, y - 32 * k, x + 32 * k, y + 32 * k], fill=white)
    return im.resize((size, size), Image.LANCZOS)

os.makedirs(OUT, exist_ok=True)
for name in DESIGNS:
    glyph(name, 432).save(os.path.join(OUT, f"fg_{name}.png"))
    for col, hexa in COLORS.items():
        if col == "or" and name != "ticket":
            continue  # couleur secrète : seulement le ticket doré
        n = 192
        bg = Image.new("RGBA", (n * S, n * S), (0, 0, 0, 0))
        ImageDraw.Draw(bg).rounded_rectangle([0, 0, n * S - 1, n * S - 1], radius=int(n * S * 0.225), fill=hexa)
        bg = bg.resize((n, n), Image.LANCZOS)
        g = glyph(name, int(n * 1.0))  # le glyphe occupe le centre, comme sur l'icône adaptative
        bg.alpha_composite(g)
        bg.save(os.path.join(OUT, f"{name}_{col}.png"))
print("icônes :", sorted(os.listdir(OUT)))
