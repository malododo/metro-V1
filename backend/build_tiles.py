"""V12 (1/12) : les lignes et les stations de la carte en tuiles vectorielles (comme le fond de carte).

Lit les réseaux préparés par build_maps.py (un fichier .json.gz par ville), les rassemble sans doublon et écrit un seul
GeoJSON (une ligne par objet) que tippecanoe transforme en net.mbtiles (couche « net », zooms 6 à 14). Le serveur sert
ces tuiles (/api/map/tiles/{z}/{x}/{y}.pbf) ; le moteur de carte du téléphone les dessine lui-même, pendant le geste.

Usage : python build_tiles.py <dossier des cartes> <fichier GeoJSON de sortie>
"""
import glob
import gzip
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import lines as L  # noqa: E402

EPS = 0.00025  # ≈ 25 m : deux morceaux d'une même ligne qui se touchent presque sont recollés


def near(a, b):
    return abs(a[0] - b[0]) < EPS and abs(a[1] - b[1]) < EPS


def join(parts):
    """V12 (bug B5, « des tracés s'arrêtent puis reprennent ») : les morceaux d'une même ligne, mis bout à bout quand
    leurs extrémités se touchent (à 25 m près, dans un sens ou dans l'autre) : un seul trait continu, sans trou ni
    arrondi de fin de trait au milieu de la ligne."""
    parts = [list(p) for p in parts if len(p) >= 2]
    merged = True
    while merged and len(parts) > 1:
        merged = False
        for i in range(len(parts)):
            for j in range(len(parts)):
                if i == j:
                    continue
                a, b = parts[i], parts[j]
                if near(a[-1], b[0]):
                    c = a + b[1:]
                elif near(a[-1], b[-1]):
                    c = a + b[::-1][1:]
                elif near(a[0], b[-1]):
                    c = b + a[1:]
                elif near(a[0], b[0]):
                    c = b[::-1] + a[1:]
                else:
                    continue
                parts = [p for k, p in enumerate(parts) if k not in (i, j)] + [c]
                merged = True
                break
            if merged:
                break
    return parts


src, out = sys.argv[1], sys.argv[2]
seen = set()
n_files = n_feats = n_gaps = n_moved = 0
lines: dict = {}  # même ligne (mêmes propriétés) → ses morceaux
others = []
for p in sorted(glob.glob(os.path.join(src, "*.json.gz"))):
    try:
        d = json.loads(gzip.decompress(open(p, "rb").read()))
    except Exception:  # noqa: BLE001 — les arrêts des régions ont un autre format : on les saute
        continue
    if not isinstance(d, dict) or d.get("type") != "FeatureCollection" or d.get("loading"):
        continue
    n_files += 1
    # V12 (B5, 2e passe) : les trous d'une même ligne refermés (un bout qui s'arrête à quelques dizaines de mètres de la
    # suite, ou au milieu d'un autre morceau) ; le fichier du réseau est réécrit aussi, pour la carte sans tuiles
    gaps = L.close_gaps(d.get("features", []))
    n_gaps += gaps
    # V12.0.3 : chaque station posée sur son tracé (jusqu'à 350 m de sa vraie position), partout
    before = [list(x["geometry"]["coordinates"]) for x in d.get("features", []) if (x.get("properties") or {}).get("kind") == "st"]
    L.snap_stations(d.get("features", []))
    after = [x["geometry"]["coordinates"] for x in d.get("features", []) if (x.get("properties") or {}).get("kind") == "st"]
    moved = sum(1 for a, b in zip(before, after) if abs(a[0] - b[0]) + abs(a[1] - b[1]) > 0.00006)  # plus de ≈ 5 m
    n_moved += moved
    if gaps or moved:
        open(p, "wb").write(gzip.compress(json.dumps(d, ensure_ascii=False, separators=(",", ":")).encode(), 6))
    for x in d.get("features", []):
        g = x.get("geometry") or {}
        pr = x.get("properties") or {}
        # V12 : doublon = même objet et MÊME tracé entier (avant : les 200 premiers caractères, une branche pouvait sauter)
        k = (pr.get("kind"), pr.get("id"), pr.get("code"), pr.get("mode"), json.dumps(g.get("coordinates")))
        if k in seen:
            continue
        seen.add(k)
        if g.get("type") in ("LineString", "MultiLineString"):
            pk = json.dumps(pr, sort_keys=True, ensure_ascii=False)
            parts = [g["coordinates"]] if g["type"] == "LineString" else g["coordinates"]
            lines.setdefault(pk, (pr, []))[1].extend(parts)
        else:
            others.append(x)
# V12.0.3 : une même station venue de deux réseaux (la ville et la région : « Bernières » / « Bernieres ») ou sous deux
# noms (« Hôp. La Source » / « Hôpital de La Source », au même endroit) : un seul rond. Même ligne (mode et numéro), et
# à moins de 15 m, ou à moins de 150 m avec le même nom (sans accents ni majuscules)
import math  # noqa: E402
import re  # noqa: E402
import unicodedata  # noqa: E402


def _nm(x):
    x = unicodedata.normalize("NFD", x or "").encode("ascii", "ignore").decode().lower()
    return re.sub(r"[^a-z0-9]", "", re.sub(r"\b(metro|gare|station|tram)\b", "", x))


def _heavy(pr):
    try:
        ls = json.loads(pr.get("lines") or "[]")
    except ValueError:
        return set(), []
    return {(l.get("mode"), (l.get("code") or "").upper()) for l in ls if l.get("mode") in L.HEAVY}, ls


kept, grid, n_twins = [], {}, 0
for x in others:
    pr = x.get("properties") or {}
    c = (x.get("geometry") or {}).get("coordinates")
    if pr.get("kind") != "st" or not c:
        kept.append(x)
        continue
    hv, ls = _heavy(pr)
    cell = (int(c[0] / 0.003), int(c[1] / 0.003))
    twin = None
    if hv:
        for dx in (-1, 0, 1):
            for dy in (-1, 0, 1):
                for y in grid.get((cell[0] + dx, cell[1] + dy), []):
                    yp = y["properties"]
                    yc = y["geometry"]["coordinates"]
                    d = math.hypot((c[0] - yc[0]) * math.cos(math.radians(c[1])) * 111320, (c[1] - yc[1]) * 110540)
                    if not (hv & _heavy(yp)[0]):
                        continue
                    a, b = _nm(pr.get("name")), _nm(yp.get("name"))
                    if d < 15 or (d < 150 and a and b and (a == b or a in b or b in a)):
                        twin = y
                        break
                if twin:
                    break
            if twin:
                break
    if twin:
        n_twins += 1
        # ses lignes rejoignent celles de la station gardée
        yl = _heavy(twin["properties"])[1]
        have = {(l.get("mode"), (l.get("code") or "").upper()) for l in yl}
        add = [l for l in ls if (l.get("mode"), (l.get("code") or "").upper()) not in have]
        if add:
            twin["properties"]["lines"] = json.dumps(yl + add, ensure_ascii=False, separators=(",", ":"))
        continue
    grid.setdefault(cell, []).append(x)
    kept.append(x)
others = kept

with open(out, "w") as f:
    n_parts = 0
    for pr, parts in lines.values():
        n_parts += len(parts)
        for c in join(parts):
            # tippecanoe : rangs et profondeurs gardés tels quels
            x = {"type": "Feature", "properties": pr, "geometry": {"type": "LineString", "coordinates": c}, "tippecanoe": {"layer": "net", "minzoom": 6}}
            f.write(json.dumps(x, ensure_ascii=False, separators=(",", ":")) + "\n")
            n_feats += 1
    for x in others:  # les stations au-dessus des lignes
        x["tippecanoe"] = {"layer": "net", "minzoom": 6}
        f.write(json.dumps(x, ensure_ascii=False, separators=(",", ":")) + "\n")
        n_feats += 1
print(f"{n_files} réseaux, {n_gaps} trous refermés, {n_moved} stations posées sur leur tracé, {n_twins} stations en double retirées, {n_parts} morceaux de lignes recollés en {n_feats - len(others)} traits, {n_feats} objets → {out}")
