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

try:
    import courbes as K  # V14 (MAP-13) : les courbes d'Île-de-France (numpy et scipy, installés par le workflow)
except ImportError as e:
    K = None
    print(f"::warning::courbes : {e} ; les tracés restent comme avant")

EPS = 0.00025  # ≈ 25 m : deux morceaux d'une même ligne qui se touchent presque sont recollés


def near(a, b):
    return abs(a[0] - b[0]) < EPS and abs(a[1] - b[1]) < EPS


def unzig(pts):
    """V14 (22/12, vu sur la photo de Gare de Lyon) : un train ne tourne jamais d'un coup de 35° puis revient. Ces « Z »
    viennent d'un passage d'une voie à la voie d'à côté, à l'entrée des grandes gares : on enlève le coin en trop. 174 endroits en France."""
    import math
    kx = math.cos(math.radians(pts[0][1])) if pts else 1
    head = lambda a, b: math.degrees(math.atan2(b[1] - a[1], (b[0] - a[0]) * kx))  # noqa: E731
    size = lambda a, b: math.hypot((a[0] - b[0]) * kx * 111320, (a[1] - b[1]) * 110540)  # noqa: E731
    turn = lambda a, b, c: (head(b, c) - head(a, b) + 180) % 360 - 180  # noqa: E731
    pts, i = list(pts), 1
    while i < len(pts) - 2:
        a, b, c, d = pts[i - 1:i + 3]
        t1, t2 = turn(a, b, c), turn(b, c, d)
        if t1 * t2 < 0 and min(abs(t1), abs(t2)) > 35 and size(b, c) < 400:
            # on garde le côté long : les lignes qui le partagent restent l'une sur l'autre (à Marseille, elles s'ouvraient
            # en éventail) ; si le coin qui reste est encore trop fort, les deux points partent
            k = i if size(a, b) <= size(c, d) else i + 1
            rest = pts[:k] + pts[k + 1:]
            if abs(turn(*rest[i - 1:i + 2])) < 60:
                pts = rest
            else:
                del pts[i:i + 2]
            i = max(1, i - 2)
        else:
            i += 1
    return pts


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


# V14 (CARTE-02, 21/12, Malo : « pourquoi y a-t-il des tracés en blanc ? », photo de Lyon : « c'est n'importe quoi ») :
# les grandes lignes (TGV, Intercités) sont publiées en blanc (#FFFFFF) par plusieurs réseaux de région, et une même
# ligne de train passe dans dix cartes de villes, chacune avec son propre tracé : à Lyon, trois bleus côte à côte et des
# blancs. Maintenant une ligne n'est dessinée qu'une fois, d'après la carte où son tracé est le plus complet (la même
# ligne SNCF publiée par deux réseaux est reconnue à son identifiant « FR:Line::… »), et une couleur presque blanche
# devient le gris des grandes lignes.
import re as _re  # noqa: E402

GL_GREY = "#5C5F66"


def line_key(pr: dict) -> str:
    lid = pr.get("id") or ""
    m = _re.search(r"FR:Line::([0-9A-Za-z-]+)", lid)
    return f"sncf:{m.group(1).lower()}" if m else lid or json.dumps([pr.get("mode"), pr.get("code"), pr.get("color")])


def visible_color(c: str) -> str:
    try:
        h = (c or "").lstrip("#")
        r, g, b = (int(h[i:i + 2], 16) for i in (0, 2, 4))
    except ValueError:
        return c
    return GL_GREY if 0.299 * r + 0.587 * g + 0.114 * b > 225 else c


def parts_len(parts) -> float:
    t = 0.0
    for p in parts:
        for a, b in zip(p, p[1:]):
            t += math.hypot((a[0] - b[0]) * math.cos(math.radians(a[1])), a[1] - b[1])
    return t


import math  # noqa: E402

src, out = sys.argv[1], sys.argv[2]
seen = set()
best_line: dict = {}  # clé de la ligne → (longueur, fichier) : la carte où son tracé est le plus complet
n_files = n_feats = n_gaps = n_moved = 0
lines: dict = {}  # même ligne (mêmes propriétés) → ses morceaux
others = []
FILES = sorted(glob.glob(os.path.join(src, "*.json.gz")))
for p in FILES:  # 1er passage : pour chaque ligne, la carte où elle est la plus longue
    try:
        d = json.loads(gzip.decompress(open(p, "rb").read()))
    except Exception:  # noqa: BLE001
        continue
    if not isinstance(d, dict) or d.get("type") != "FeatureCollection" or d.get("loading"):
        continue
    for x in d.get("features", []):
        g, pr = x.get("geometry") or {}, x.get("properties") or {}
        if pr.get("kind") == "line" and g.get("type") in ("LineString", "MultiLineString"):
            k = line_key(pr)
            ln = parts_len([g["coordinates"]] if g["type"] == "LineString" else g["coordinates"])
            if k not in best_line or ln > best_line[k][0]:
                best_line[k] = (ln, p)
n_dropped = 0
_osm: dict = {}
if K:
    try:
        _osm = json.loads(gzip.decompress(open(os.environ.get("OSM_ROUTES") or os.path.join(src, "osm", "osm_routes.json.gz"), "rb").read()))
    except (OSError, ValueError) as e:
        print(f"::warning::voies d'OpenStreetMap : {e} ; le métro garde le fichier officiel")


_transilien: dict = {}


def is_grey(pr: dict) -> bool:
    """Un train sans couleur à lui (TER et grandes lignes, publiés en gris par IDFM et par la SNCF)."""
    return (pr.get("color") or "").upper() in ("#AAAAAA", "#6E6E73", GL_GREY)


def curve_idf(d: dict, name: str) -> bool:
    """V14 (MAP-13) : les lignes d'Île-de-France d'une carte redessinées en courbes. Le fichier est réécrit : les tracés
    d'origine sont gardés à côté (osm/brut-…), pour toujours repartir d'eux quand seules les tuiles sont refaites."""
    fs = [x for x in d.get("features", []) if (x.get("properties") or {}).get("kind") == "line" and "IDFM" in str(x["properties"].get("id"))]
    if not K or not fs:
        return False
    raw = os.path.join(src, "osm", "brut-" + name)
    if d.get("courbes"):
        with open(raw, "rb") as f:
            base = json.loads(gzip.decompress(f.read()))
        for x in fs:
            x["geometry"] = base.get(x["properties"]["id"], x["geometry"])
    else:
        os.makedirs(os.path.dirname(raw), exist_ok=True)
        with open(raw, "wb") as f:
            f.write(gzip.compress(json.dumps({x["properties"]["id"]: x["geometry"] for x in fs}, separators=(",", ":")).encode(), 6))
    # V14 (MAP-16) : les Transilien aussi ; gardés de côté, les corrections des trains (plus bas) partent des tracés d'origine
    for x in fs:
        if x["properties"].get("mode") == "train" and not is_grey(x["properties"]):
            g = x["geometry"]
            ps = [K.to_xy(c) for c in ([g["coordinates"]] if g["type"] == "LineString" else g["coordinates"]) if len(c) > 1]
            if ps:
                _transilien[x["properties"]["id"]] = [K.to_ll(K.thin(c)) for c in K.curve_line(ps, "train")]
    print(f"courbes : {name} {K.curve_features(fs, _osm)}")
    d["courbes"] = 1
    return True


# V14 lot 10 (VILLE-04) : l'Italie et Hong Kong dessinés comme l'Île-de-France (courbes.curve_city). Les tracés d'origine de
# la carte sont gardés à côté (osm/brut-…) : seules les tuiles refaites, on repart toujours d'eux.
CITIES = ("roma", "milan", "torino", "napoli", "venezia", "padova", "trieste", "hongkong")
_city: dict = {}  # identifiant de la ligne → ses morceaux [(points, décalage)]


def curve_cities(d: dict, name: str) -> bool:
    fs = d.get("features", [])
    ids = {str((x.get("properties") or {}).get("id")).split(":")[1] for x in fs if str((x.get("properties") or {}).get("id")).startswith("gtfs:")}
    todo = [n for n in CITIES if n in ids]
    if not K or not todo:
        return False
    raw = os.path.join(src, "osm", "brut-ville-" + name)
    keep = [x for x in fs if any(f"gtfs:{n}:" in str((x.get("properties") or {}).get("id")) for n in todo)]
    if d.get("villes") and os.path.exists(raw):
        with open(raw, "rb") as f:
            base = json.loads(gzip.decompress(f.read()))
        for x in keep:
            x["geometry"] = base.get(x["properties"]["id"], x["geometry"])
    else:
        os.makedirs(os.path.dirname(raw), exist_ok=True)
        with open(raw, "wb") as f:
            f.write(gzip.compress(json.dumps({x["properties"]["id"]: x["geometry"] for x in keep}, separators=(",", ":")).encode(), 6))
    for n in todo:
        got, rep = K.curve_city(fs, n)
        for k, v in got.items():
            if k not in _city:
                _city[k] = v
        print(f"courbes : {n} {rep}")
    d["villes"] = 1
    return True


for p in FILES:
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
    curved = curve_idf(d, os.path.basename(p))
    # V12.0.3 : chaque station posée sur son tracé (jusqu'à 350 m de sa vraie position), partout
    before = [list(x["geometry"]["coordinates"]) for x in d.get("features", []) if (x.get("properties") or {}).get("kind") == "st"]
    L.snap_stations(d.get("features", []))
    curved = curve_cities(d, os.path.basename(p)) or curved
    after = [x["geometry"]["coordinates"] for x in d.get("features", []) if (x.get("properties") or {}).get("kind") == "st"]
    moved = sum(1 for a, b in zip(before, after) if abs(a[0] - b[0]) + abs(a[1] - b[1]) > 0.00006)  # plus de ≈ 5 m
    n_moved += moved
    if gaps or moved or curved:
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
            if pr.get("kind") == "line" and best_line.get(line_key(pr), (0, p))[1] != p:
                n_dropped += 1  # V14 (CARTE-02) : cette ligne est dessinée d'après une autre carte
                continue
            if pr.get("kind") == "line" and pr.get("color"):
                pr = {**pr, "color": visible_color(pr["color"])}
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

# V14 (CARTE-03) : les sauts tout droit des trains recalés sur les voies connues, toutes cartes réunies (un TER d'une
# carte suit la voie qu'une autre carte connaît)
_rail = [{"type": "Feature", "properties": pr, "geometry": {"type": "MultiLineString", "coordinates": parts}}
         for pr, parts in lines.values() if pr.get("mode") == "train"]
# V14 (CARTE-04) : d'abord les vrais rails (dessin officiel de SNCF Réseau, rangé par le workflow dans osm/rfn.geojson.gz) ;
# les moyens d'avant ne servent plus que là où il n'y a pas de rails SNCF
_rfn = os.environ.get("RFN") or os.path.join(src, "osm", "rfn.geojson.gz")
_sncf = os.environ.get("SNCF_GTFS") or os.path.join(src, "osm", "sncf.zip")
_laid: list = []
_added: set = set()
if os.path.exists(_rfn):
    import rail as R
    _parts = R.load(_rfn)
    if os.path.exists(_sncf):
        # toutes les lignes SNCF du pays, pas seulement celles des 32 villes ; une ligne déjà venue d'une carte de ville
        # (même identifiant SNCF) est remplacée par celle-ci, entière
        _all_fr, _st_fr = R.national(_sncf, "fr81f6adfdf7")
        _keys = {line_key(x["properties"]) for x in _all_fr}
        n0 = len(_rail)
        _rail = [x for x in _rail if line_key(x["properties"]) not in _keys]
        print(f"{len(_all_fr)} lignes SNCF dans tout le pays ({n0 - len(_rail)} venues des villes remplacées)")
        _rail += _all_fr
        _new_st = R.missing_stations(others, _st_fr)
        others += _new_st
        _added = {x["properties"]["id"] for x in _new_st}
        print(f"{len(_new_st)} gares ajoutées sur {len(_st_fr)}")
    print(f"rails SNCF : {len(_parts)} morceaux de lignes en service ; relevé : {R.lay(_rail, _parts, L.simplify)}")
    n0 = len(others)
    others = R.drop_ghosts(others, _parts, new=_added)
    print(f"{n0 - len(others)} arrêts de cars de remplacement dessinés comme des gares retirés")
    _laid = [x for x in _rail if x["properties"].pop("rails", None)]
    _rail = [x for x in _rail if not any(x is y for y in _laid)]
n_rail = L.rail_match(_rail)
n_snap = L.rail_snap_sparse(_rail)
print(f"{n_snap} points de trains sans voie posés sur la voie voisine")
n_par = L.rail_drop_parallel(_rail)
print(f"{n_par} morceaux de trains en double sur le même couloir retirés")
# une même voie porte plusieurs trains : toujours la même couleur dessus (les TER et leurs couleurs au-dessus des grandes
# lignes grises ou noires, puis un ordre fixe), sinon le trait change de couleur au milieu d'une ligne
_COLORS = sorted({(x["properties"].get("color") or "").upper() for x in _rail + _laid})


def _rank(pr: dict) -> float:
    c = (pr.get("color") or "").upper()
    h = c.lstrip("#")
    v = [int(h[i:i + 2], 16) for i in (0, 2, 4)] if len(h) == 6 else [0, 0, 0]
    return round((0.1 if max(v) - min(v) < 24 else 0.5) + 0.4 * _COLORS.index(c) / max(1, len(_COLORS)), 3)


for k in [k for k, (pr, _) in lines.items() if pr.get("mode") == "train"]:
    del lines[k]
for x in _rail + _laid:
    if "IDFM" not in str(x["properties"].get("id")):
        x["properties"]["rank"] = _rank(x["properties"])
        if (x["properties"].get("color") or "").upper() == "#000000":  # les grandes lignes, publiées en noir : gris, discret
            x["properties"]["color"] = GL_GREY
    lines[json.dumps(x["properties"], sort_keys=True, ensure_ascii=False)] = (x["properties"], [p for p in x["geometry"]["coordinates"] if len(p) >= 2 and p[0] != p[-1] or len(p) > 2])
print(f"{n_rail} sauts de trains recalés sur les voies")

if _laid:  # les gares, reposées sur leur nouveau tracé
    _all = [{"type": "Feature", "properties": pr, "geometry": {"type": "MultiLineString", "coordinates": parts}} for pr, parts in lines.values()]
    L.snap_stations(_all + [x for x in others if (x.get("properties") or {}).get("kind") == "st" and (x["properties"].get("modes") or "") == "train"])
    # une gare de train sans aucune ligne à moins de 400 m environ (un arrêt de car, l'étranger) n'est pas dessinée
    _g = set()
    for x in _all:
        if x["properties"].get("mode") in ("train", "rer"):
            for p in x["geometry"]["coordinates"]:
                for a, b in zip(p, p[1:]):
                    n = int(math.hypot((a[0] - b[0]) * 76000, (a[1] - b[1]) * 110540) // 150) + 1
                    _g.update((int((a[0] + (b[0] - a[0]) * k / n) * 250), int((a[1] + (b[1] - a[1]) * k / n) * 250)) for k in range(n + 1))
    n0 = len(others)
    others = [x for x in others if (x.get("properties") or {}).get("kind") != "st" or x["properties"].get("modes") != "train"
              or any((int(x["geometry"]["coordinates"][0] * 250) + i, int(x["geometry"]["coordinates"][1] * 250) + j) in _g for i in (-1, 0, 1) for j in (-1, 0, 1))]
    print(f"{n0 - len(others)} gares sans aucune ligne retirées")

# V14 (MAP-13, maquette 3) : les métros et les RER qui partagent un couloir, côte à côte (« off » : le décalage, en largeurs
# de trait, que le style de l'appli applique ; une ancienne appli l'ignore et les superpose, comme avant). Puis les stations
# d'Île-de-France, reposées sur ces tracés-là.
_side = {k for k, (pr, _) in lines.items() if K and "IDFM" in str(pr.get("id")) and pr.get("mode") in K.SIDE_MODES}
_pieces: list = []
if _side:
    _pieces = K.side_by_side([(k, lines[k][0]["mode"], [K.to_xy(c) for c in lines[k][1] if len(c) > 1]) for k in sorted(_side)])
    _by: dict = {}
    for k, c, _ in _pieces:
        _by.setdefault(k, []).append(K.to_ll(c))
    L.snap_stations([{"type": "Feature", "properties": pr, "geometry": {"type": "MultiLineString", "coordinates": _by.get(k, parts)}}
                     for k, (pr, parts) in lines.items() if "IDFM" in str(pr.get("id"))]
                    + [x for x in others if (x.get("properties") or {}).get("kind") == "st" and "IDFM" in str(x["properties"].get("lines"))])
    # V14 (MAP-16, photos de Malo du 22/12 : « pourquoi plein de lignes sont en gris ? ») : IDFM publie les TER en gris, au même
    # rang que les Transilien, et ils passaient par-dessus la J, la L et la H. Ces TER sont déjà dessinés par la SNCF, à leurs
    # couleurs : en double, ils partent ; un reste sans autre train reste, tout en dessous. Les autres trains passent sous les
    # RER et les Transilien qui roulent sur les mêmes voies.
    for k, (pr, parts) in list(lines.items()):
        if pr.get("mode") == "train" and pr.get("id") in _transilien:
            lines[k] = (pr, _transilien[pr["id"]])
    _ref = [c for k, c, _ in _pieces if lines[k][0]["mode"] == "rer"] + [K.to_xy(c) for ps in _transilien.values() for c in ps if len(c) > 1]
    _grey = [k for k, (pr, _) in lines.items() if pr.get("mode") == "train" and "IDFM" in str(pr.get("id")) and is_grey(pr)]
    if _ref:
        for k, (pr, parts) in list(lines.items()):
            if pr.get("mode") == "train" and pr.get("id") not in _transilien and k not in _grey:
                lines[k] = (pr, K.under_rer(parts, _ref, loose=is_grey(pr)))
        _all_t = _ref + [K.to_xy(c) for k, (pr, parts) in lines.items() if pr.get("mode") == "train" and k not in _grey for c in parts if len(c) > 1]
        for k in _grey:
            pr, parts = lines.pop(k)
            rest, km0, km1 = K.alone(parts, _all_t)
            print(f"  {pr.get('code')} {pr.get('id')} en gris : {km0:.0f} km, {km1:.1f} km sans autre train")
            if rest:
                pr = {**pr, "rank": 0.1}
                lines[json.dumps(pr, sort_keys=True, ensure_ascii=False)] = (pr, rest)
    _xy = {lines[k][0]["id"]: [K.to_xy(c) for c in v] for k, v in _by.items()}
    for k, (pr, parts) in lines.items():
        if k not in _side and "IDFM" in str(pr.get("id")):
            _xy.setdefault(pr["id"], []).extend(K.to_xy(c) for c in parts if len(c) > 1)
    print(f"{K.place_hubs(_xy, [x for x in others if (x.get('properties') or {}).get('kind') == 'st' and 'IDFM' in str(x['properties'].get('lines'))])} correspondances posées sur leurs lignes")

# V14 (MAP-10, 22/12) : un pôle a les lignes des stations que relie une correspondance officielle (Châtelet - Les Halles :
# RER A, B, D et métros 1, 4, 7, 11, 14), et son anneau de couleurs voyage avec lui dans la tuile (n, c0 à c5) : l'icône et
# l'anneau viennent du même point, ils ne peuvent plus se contredire (avant : un rond blanc tant qu'on n'appuyait pas).
import gzip as _gz  # noqa: E402

import poles as P  # noqa: E402

try:
    with _gz.open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "data", "rame.json.gz"), "rt", encoding="utf-8") as f:
        _pairs = P.official_pairs(json.load(f))
except OSError:
    _pairs = P.official_pairs({})
_sts = []
for x in others:
    pr = x.get("properties") or {}
    if pr.get("kind") == "st" and pr.get("heavy"):
        c = x["geometry"]["coordinates"]
        _sts.append((x, {"name": pr.get("name") or "", "lon": pr.get("lon0") or c[0], "lat": pr.get("lat0") or c[1], "lines": _heavy(pr)[1]}))
_byname: dict = {}
for _, st in _sts:
    if any("IDFM" in str(l.get("id")) for l in st["lines"]):
        _byname.setdefault(P.key(st["name"]), []).append(st)
n_pole = n_link = 0
for x, st in _sts:
    pr = x["properties"]
    add = P.pole_lines(st, [o for n in _pairs.get(P.key(st["name"]), ()) for o in _byname.get(n, ())], _pairs) if P.key(st["name"]) in _byname else []
    ls = st["lines"] + add
    if add:
        n_link += 1
        pr["lines"] = json.dumps(ls, ensure_ascii=False, separators=(",", ":"))
        pr["heavy"] = ",".join(dict.fromkeys([m for m in (pr.get("heavy") or "").split(",") if m] + [l["mode"] for l in add]))
        pr["modes"] = ",".join(sorted({m for m in (pr.get("modes") or "").split(",") if m} | {l["mode"] for l in add}))
        pr["hub"] = 1
    cols = P.ring(ls)
    if cols:
        n_pole += 1
        pr["n"] = len(cols)
        for i, col in enumerate(cols):
            pr[f"c{i}"] = col
print(f"{n_pole} pôles avec leur anneau, dont {n_link} avec les lignes d'une station reliée")

# V14 (MAP-04, 22/12) : où chaque grande station est dessinée (sur ses voies, à quelques dizaines de mètres de sa vraie
# place) : la recherche la donne à l'appli, qui pose le rond de la station choisie exactement dessus
with open(os.path.join(src, "stations.json"), "w") as f:
    json.dump([[x["properties"].get("name"), round(x["geometry"]["coordinates"][0], 5), round(x["geometry"]["coordinates"][1], 5)] for x in others
               if (x.get("properties") or {}).get("kind") == "st" and x["properties"].get("heavy")], f, ensure_ascii=False)

with open(out, "w") as f:
    n_parts = 0
    if _side:
        for k, c, off in _pieces:
            pr = {**lines[k][0], "off": off} if off else lines[k][0]
            x = {"type": "Feature", "properties": pr, "geometry": {"type": "LineString", "coordinates": K.to_ll(c)}, "tippecanoe": {"layer": "net", "minzoom": 6}}
            f.write(json.dumps(x, ensure_ascii=False, separators=(",", ":")) + "\n")
            n_feats += 1
        print(f"{len(_side)} métros et RER en {len(_pieces)} morceaux, dont {sum(1 for x in _pieces if x[2])} côte à côte")
    for k, (pr, parts) in lines.items():
        n_parts += len(parts)
        if k in _side:
            continue
        if pr.get("id") in _city:  # V14 lot 10 : ses courbes, chaque morceau avec son décalage
            for c, off in _city.pop(pr["id"]):
                x = {"type": "Feature", "properties": {**pr, "off": off} if off else pr, "geometry": {"type": "LineString", "coordinates": c}, "tippecanoe": {"layer": "net", "minzoom": 6}}
                f.write(json.dumps(x, ensure_ascii=False, separators=(",", ":")) + "\n")
                n_feats += 1
            continue
        for c in join(parts):
            if pr.get("mode") in ("train", "rer"):
                c = unzig(c)
            # tippecanoe : rangs et profondeurs gardés tels quels
            x = {"type": "Feature", "properties": pr, "geometry": {"type": "LineString", "coordinates": c}, "tippecanoe": {"layer": "net", "minzoom": 6}}
            f.write(json.dumps(x, ensure_ascii=False, separators=(",", ":")) + "\n")
            n_feats += 1
    for x in others:  # les stations au-dessus des lignes
        x["tippecanoe"] = {"layer": "net", "minzoom": 6}
        f.write(json.dumps(x, ensure_ascii=False, separators=(",", ":")) + "\n")
        n_feats += 1
print(f"{n_dropped} doubles de lignes venus d'autres cartes retirés")
print(f"{n_files} réseaux, {n_gaps} trous refermés, {n_moved} stations posées sur leur tracé, {n_twins} stations en double retirées, {n_parts} morceaux de lignes recollés en {n_feats - len(others)} traits, {n_feats} objets → {out}")
