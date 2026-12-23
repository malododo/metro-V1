"""Tracés des lignes pour la carte (10.0) : métro, RER, train, tram (et bus des réseaux de province), à leurs couleurs.

D'où viennent les tracés (tout est ouvert et sans clé) :
- Île-de-France : le jeu de données d'Île-de-France Mobilités « Tracés du réseau de transport ferré d'Île-de-France »
  (GeoJSON d'environ 3 Mo, Licence Ouverte 2.0), téléchargé par le serveur et gardé une semaine (server.py) ;
- les autres réseaux : le fichier shapes.txt de leur GTFS (déjà téléchargé pour les horaires), ou, s'il manque, la
  suite des arrêts de la course la plus longue de chaque sens.

Chaque ligne est gardée en trois finesses (simplification de Douglas-Peucker à 2, 8 et 30 m) : la carte reçoit un
GeoJSON léger, découpé autour de la vue, adapté au zoom. Les doublons (l'aller et le retour, les services partiels qui
repassent sur la même voie) sont écartés.

Fonctions pures (sans réseau, sans base) : testées hors ligne avec une petite fixture (tests/test_lines.py).
"""
from __future__ import annotations

import io
import json
import math
import re
import zipfile
from collections import Counter, defaultdict
from typing import Callable, Iterable, Optional

from gtfs import ROUTE_MODES, _rows, hex_color

HEAVY = ("metro", "rer", "train", "tram")
MODES = HEAVY + ("bus",)
# les finesses : tolérance de simplification (m) et nombre de décimales gardées (5 ≈ 1 m, 4 ≈ 11 m)
LEVELS = {"fine": (2.0, 5), "mid": (8.0, 5), "coarse": (30.0, 4)}
# ordre de dessin : les trains et RER dessous, le métro, puis le tram par-dessus
RANK = {"bus": 0, "train": 1, "rer": 2, "metro": 3, "tram": 4}
MODE_COLOR = {"metro": "#0055C8", "rer": "#E2231A", "train": "#6E6E73", "tram": "#00814F", "bus": "#8E8E93"}
# Île-de-France Mobilités écrit le mode en capitales (« METRO », « TRAMWAY »…)
IDFM_MODES = {"METRO": "metro", "RER": "rer", "TRAIN": "train", "TRANSILIEN": "train", "TER": "train", "TRAMWAY": "tram",
              "TRAM": "tram", "VAL": "metro", "NAVETTE": "metro", "FUNICULAIRE": "metro", "CABLE": "tram", "TRAMTRAIN": "tram"}

Point = tuple[float, float]  # (lon, lat), comme en GeoJSON


# ---------------------------------------------------------------------- géométrie
def _xy(lat0: float):
    kx = math.cos(math.radians(lat0)) * 111320.0
    return lambda p: (p[0] * kx, p[1] * 110540.0)


def simplify(pts: list[Point], tol_m: float) -> list[Point]:
    """Douglas-Peucker (en mètres, projection locale) : les points qui ne s'écartent pas de plus de `tol_m` de la
    ligne simplifiée disparaissent. Garde toujours le premier et le dernier."""
    n = len(pts)
    if n <= 2 or tol_m <= 0:
        return list(pts)
    xy = _xy(sum(p[1] for p in pts) / n)
    q = [xy(p) for p in pts]
    keep = bytearray(n)
    keep[0] = keep[n - 1] = 1
    stack = [(0, n - 1)]
    t2 = tol_m * tol_m
    while stack:
        a, b = stack.pop()
        ax, ay = q[a]
        bx, by = q[b]
        dx, dy = bx - ax, by - ay
        L2 = dx * dx + dy * dy
        best, bi = -1.0, -1
        for i in range(a + 1, b):
            px, py = q[i]
            if L2 == 0:
                d2 = (px - ax) ** 2 + (py - ay) ** 2
            else:
                t = max(0.0, min(1.0, ((px - ax) * dx + (py - ay) * dy) / L2))
                d2 = (px - ax - t * dx) ** 2 + (py - ay - t * dy) ** 2
            if d2 > best:
                best, bi = d2, i
        if bi >= 0 and best > t2:
            keep[bi] = 1
            stack.append((a, bi))
            stack.append((bi, b))
    return [p for p, k in zip(pts, keep) if k]


def bbox(pts: Iterable[Point]) -> tuple[float, float, float, float]:
    xs, ys = zip(*pts)
    return min(xs), min(ys), max(xs), max(ys)


def around_box(lat: float, lon: float, r_m: float) -> tuple[float, float, float, float]:
    dlat = r_m / 110540.0
    dlon = r_m / (111320.0 * max(0.05, math.cos(math.radians(lat))))
    return lon - dlon, lat - dlat, lon + dlon, lat + dlat


def _meets(a, b) -> bool:
    return a[0] <= b[2] and b[0] <= a[2] and a[1] <= b[3] and b[1] <= a[3]


def _inside(p: Point, b) -> bool:
    return b[0] <= p[0] <= b[2] and b[1] <= p[1] <= b[3]


def clip(pts: list[Point], b) -> list[list[Point]]:
    """Les morceaux d'une polyligne qui passent dans la boîte `b` (avec un point de plus à chaque bout, pour que le
    trait sorte de la vue sans s'arrêter net). Un segment qui traverse la boîte sans y avoir de point est gardé."""
    out: list[list[Point]] = []
    cur: list[Point] = []
    n = len(pts)
    for i in range(n):
        p = pts[i]
        ins = _inside(p, b)
        nxt = i + 1 < n and _meets(bbox((p, pts[i + 1])), b)  # le segment suivant passe (peut-être) dans la boîte
        if cur:
            cur.append(p)
            if not ins and not nxt:
                out.append(cur)
                cur = []
        elif ins or nxt:
            cur = [p]
    if cur:
        out.append(cur)
    return [c for c in out if len(c) >= 2]


def _cells(pts: list[Point], xy, cell_m: float = 40.0) -> set:
    """Les cases (de `cell_m` de côté) que touche la polyligne, points ajoutés tous les `cell_m / 2` mètres. `xy` : la
    même projection pour tous les morceaux d'une ligne (sinon les cases ne se correspondent pas)."""
    out = set()
    q = [xy(p) for p in pts]
    for (ax, ay), (bx, by) in zip(q, q[1:] or q):
        steps = max(1, int(math.hypot(bx - ax, by - ay) / (cell_m / 2)))
        for k in range(steps + 1):
            x, y = ax + (bx - ax) * k / steps, ay + (by - ay) * k / steps
            out.add((int(x // cell_m), int(y // cell_m)))
    return out


def _covered(pts: list[Point], grid: set, xy, cell_m: float = 40.0) -> bool:
    """Un tracé déjà dessiné (l'autre sens, un service partiel) : 95 % de son PARCOURS tombe sur des cases déjà prises.
    V10 : on suit le trait tous les `cell_m / 2` mètres, pas seulement ses sommets. Avant, un petit morceau tout droit entre
    deux stations (2 points, posés au bout des morceaux voisins) passait pour « déjà dessiné » et disparaissait : la ligne
    12 coupée entre Trinité et Notre-Dame-de-Lorette, et bien d'autres trous du même genre."""
    if not grid:
        return False
    q = [xy(p) for p in pts]
    hit = n = 0
    for (ax, ay), (bx, by) in zip(q, q[1:] or q):
        steps = max(1, int(math.hypot(bx - ax, by - ay) / (cell_m / 2)))
        for k in range(steps + 1):
            x, y = ax + (bx - ax) * k / steps, ay + (by - ay) * k / steps
            cx, cy = int(x // cell_m), int(y // cell_m)
            n += 1
            if any((cx + i, cy + j) in grid for i in (-1, 0, 1) for j in (-1, 0, 1)):
                hit += 1
    return hit >= 0.95 * n


def _seg_hits(a: Point, b: Point, grid: set, xy, cell_m: float = 40.0) -> float:
    """La part du segment [a, b] (suivi tous les `cell_m / 2` mètres) qui tombe sur des cases déjà prises."""
    (ax, ay), (bx, by) = xy(a), xy(b)
    steps = max(1, int(math.hypot(bx - ax, by - ay) / (cell_m / 2)))
    hit = 0
    for k in range(steps + 1):
        x, y = ax + (bx - ax) * k / steps, ay + (by - ay) * k / steps
        cx, cy = int(x // cell_m), int(y // cell_m)
        if any((cx + i, cy + j) in grid for i in (-1, 0, 1) for j in (-1, 0, 1)):
            hit += 1
    return hit / (steps + 1)


def _len_m(pts: list[Point], xy) -> float:
    q = [xy(p) for p in pts]
    return sum(math.hypot(b[0] - a[0], b[1] - a[1]) for a, b in zip(q, q[1:]))


# V11 suite, point 5 : un morceau presque entièrement déjà dessiné n'est plus jeté EN ENTIER : on garde ses bouts qui ne
# le sont pas (la fin d'une branche, l'arrivée en gare : le RER A qui s'arrêtait à 100 m de Nanterre-Préfecture). Au
# milieu, seulement les passages d'au moins 150 m (pas de petits doubles traits là où les deux sens s'écartent un peu) ;
# au bout d'un morceau, dès 30 m.
DEDUPE_RUN_M = 150.0
DEDUPE_TAIL_M = 30.0


def dedupe_legacy(parts: list[list[Point]]) -> list[list[Point]]:
    """Avant la V11 suite (gardé pour la planche « avant / après ») : un morceau couvert à 95 % était jeté en entier."""
    parts = [p for p in parts if len(p) >= 2]
    if not parts:
        return []
    xy = _xy(parts[0][0][1])
    grid: set = set()
    kept = []
    for p in sorted(parts, key=lambda x: -len(x)):
        if _covered(p, grid, xy):
            continue
        kept.append(p)
        grid |= _cells(p, xy)
    return kept


def dedupe(parts: list[list[Point]]) -> list[list[Point]]:
    """Garde les morceaux dans l'ordre (les plus longs d'abord) ; d'un morceau qui repasse sur un morceau déjà gardé,
    seulement les passages qui ne sont pas déjà dessinés."""
    parts = [p for p in parts if len(p) >= 2]
    if not parts:
        return []
    xy = _xy(parts[0][0][1])
    grid: set = set()
    kept = []
    for p in sorted(parts, key=lambda x: -len(x)):
        if not grid or not _covered(p, grid, xy) and not any(_seg_hits(a, b, grid, xy) >= 0.9 for a, b in zip(p, p[1:])):
            kept.append(p)
            grid |= _cells(p, xy)
            continue
        free = [_seg_hits(a, b, grid, xy) < 0.9 for a, b in zip(p, p[1:])]
        if not any(free):
            continue
        if all(free) and not _covered(p, grid, xy):
            kept.append(p)
            grid |= _cells(p, xy)
            continue
        runs, i, n = [], 0, len(free)
        while i < n:
            if not free[i]:
                i += 1
                continue
            j = i
            while j + 1 < n and free[j + 1]:
                j += 1
            runs.append((i, j + 1))  # points i … j+1 : les segments libres et le point d'attache de chaque côté
            i = j + 1
        add = []
        for a, b in runs:
            run = p[a:b + 1]
            tail = a == 0 or b == len(p) - 1
            if _len_m(run, xy) >= (DEDUPE_TAIL_M if tail else DEDUPE_RUN_M):
                add.append(p[max(0, a - 1):min(len(p), b + 2)])  # un point de plus de chaque côté : raccordé, sans trou
        for run in add:
            kept.append(run)
            grid |= _cells(run, xy)
    return kept


# V10 : un réseau sans vrais tracés (la SNCF nationale, une région) n'a que des traits droits d'une gare à l'autre : des
# dizaines, voire des centaines de kilomètres. Sur la carte, ils faisaient une étoile grise autour de Paris. Un morceau
# dont l'écart MÉDIAN entre deux points dépasse 2,5 km n'est pas un tracé : il n'est pas dessiné (un vrai tracé a ses
# points tous les quelques dizaines de mètres ; un métro ou un tram sans tracé, une station tous les 500 m, reste).
STRAIGHT_KM = 2.5


def _hop_km(a: Point, b: Point) -> float:
    k = math.pi / 180
    dx = (b[0] - a[0]) * math.cos((a[1] + b[1]) / 2 * k) * 111.32
    dy = (b[1] - a[1]) * 110.57
    return math.hypot(dx, dy)


CUT_KM = 25.0  # un saut de plus de 25 km entre deux points n'est jamais un vrai tracé : coupé là


def split_long(part: list[Point]) -> list[list[Point]]:
    out, cur = [], [part[0]] if part else []
    for a, b in zip(part, part[1:]):
        if _hop_km(a, b) > CUT_KM:
            if len(cur) >= 2:
                out.append(cur)
            cur = [b]
        else:
            cur.append(b)
    if len(cur) >= 2:
        out.append(cur)
    return out


def is_drawn(part: list[Point]) -> bool:
    hops = sorted(_hop_km(a, b) for a, b in zip(part, part[1:]))
    return bool(hops) and hops[len(hops) // 2] <= STRAIGHT_KM


# V10 : le fichier d'IDFM n'a pas tous les tronçons (la 12 n'a rien entre Trinité et Notre-Dame-de-Lorette : un trou
# de 300 m sur la carte). Les morceaux d'une ligne qui se touchent forment des « blocs » ; deux bouts « libres » (qui ne
# touchent aucun autre morceau) de deux blocs DIFFÉRENTS, à moins de 900 m, sont reliés d'un trait, les plus proches
# d'abord. Les branches d'une fourche (la 13 à La Fourche) sont dans le même bloc : jamais reliées entre elles.
BRIDGE_KM = 0.9
TOUCH_KM = 0.03
BRIDGED_MODES = {"metro", "tram", "rer", "train"}


def bridge(parts: list[list[Point]], strict: bool = True) -> list[list[Point]]:
    if len(parts) < 2:
        return parts
    xy = _xy(parts[0][0][1])
    cell = TOUCH_KM * 1000
    where: dict = {}
    for i, p in enumerate(parts):
        for c in _cells(p, xy, cell):
            where.setdefault(c, set()).add(i)
    boss = list(range(len(parts)))

    def find(i: int) -> int:
        while boss[i] != i:
            boss[i] = boss[boss[i]]
            i = boss[i]
        return i

    def near(c) -> set:
        return {j for a in (-1, 0, 1) for b in (-1, 0, 1) for j in where.get((c[0] + a, c[1] + b), ())}

    for c, ids in where.items():
        for j in near(c) | ids:
            boss[find(j)] = find(min(ids))

    def cell_of(pt: Point):
        x, y = xy(pt)
        return (int(x // cell), int(y // cell))

    ends = [(p[k], i) for i, p in enumerate(parts) for k in (0, -1) if not (near(cell_of(p[k])) - {i})]
    pairs = sorted((_hop_km(a[0], b[0]), n, m) for n, a in enumerate(ends) for m, b in enumerate(ends) if n < m and a[1] != b[1])
    out = list(parts)

    def outward(pt: Point, i: int):
        """La direction dans laquelle le morceau i « sort » par ce bout (du point intérieur vers le bout)."""
        p = parts[i]
        k = 0 if p[0] == pt else -1
        inner = p[1] if k == 0 else p[-2]
        for q in (p[1:6] if k == 0 else p[-6:-1][::-1]):  # un point à au moins 20 m, pour une direction stable
            inner = q
            if _hop_km(pt, q) > 0.02:
                break
        (x0, y0), (x1, y1) = xy(inner), xy(pt)
        return x1 - x0, y1 - y0

    def angle(u, v) -> float:
        lu, lv = math.hypot(*u), math.hypot(*v)
        if not lu or not lv:
            return 0.0
        return math.degrees(math.acos(max(-1.0, min(1.0, (u[0] * v[0] + u[1] * v[1]) / (lu * lv)))))

    def crosses_others(a: Point, b: Point, ia: int, ib: int) -> bool:
        """Le trait passe-t-il sur une autre forme de la ligne (à plus de 60 m de ses deux bouts) ? Alors ce n'est pas un
        trou à boucher : la ligne existe déjà par là."""
        (ax, ay), (bx, by) = xy(a), xy(b)
        L = math.hypot(bx - ax, by - ay)
        if L < 130:
            return False
        steps = int(L / 15)
        for k in range(1, steps):
            t = k / steps
            if t * L < 60 or (1 - t) * L < 60:
                continue
            x, y = ax + (bx - ax) * t, ay + (by - ay) * t
            c = (int(x // cell), int(y // cell))
            if near(c) - {ia, ib}:
                return True
        return False

    for d, n, m in pairs:
        if d > BRIDGE_KM:
            break
        a, b = ends[n], ends[m]
        if find(a[1]) == find(b[1]):
            continue
        # V11 suite, point 5 : seulement un trait qui CONTINUE la ligne des deux côtés (pas un retour en arrière, pas un
        # trait qui coupe à travers : le faux trait droit du T1 à Gennevilliers) et qui ne passe pas sur la ligne
        (ax, ay), (bx, by) = xy(a[0]), xy(b[0])
        if strict and d > 0.05 and (angle(outward(a[0], a[1]), (bx - ax, by - ay)) > 100 or angle(outward(b[0], b[1]), (ax - bx, ay - by)) > 100):
            continue
        if strict and crosses_others(a[0], b[0], a[1], b[1]):
            continue
        boss[find(a[1])] = find(b[1])
        out.append([a[0], b[0]])
    return out


# ---------------------------------------------------------------------- les vraies voies (OpenStreetMap)
# 16/12 (photos de Malo : le T3b boulevard Berthier qui file tout droit puis fait une pointe, le RER A raccordé d'un
# coude à Nanterre-Préfecture) : les fichiers d'IDFM et les shapes.txt sont grossiers par endroits (un point tous les
# 300 m), parfois absents (les arrêts reliés en ligne droite). On prend alors les voies de la ligne dans OpenStreetMap
# (tools/osm_overpass.py, préparé par GitHub) : même numéro, même genre de ligne, au même endroit. Gardé seulement si ces
# voies suivent bien l'ancien tracé (sinon c'est une autre ligne du même nom, ou OpenStreetMap n'a pas tout) : l'ancien
# tracé reste en secours.
OSM_TYPES = {"metro": {"subway", "light_rail", "monorail", "funicular"}, "tram": {"tram", "light_rail"},
             "rer": {"train", "light_rail"}, "train": {"train"}}
OSM_NEAR_M = 250.0   # une voie de la relation à plus de 250 m de l'ancien tracé n'est pas à cette ligne-là (autre ville)
OSM_COVER_M = 120.0  # l'ancien tracé doit passer à moins de 120 m des voies…
OSM_COVER = 0.85     # … sur au moins 85 % de son parcours
OSM_TWIN_M = 60.0    # une voie qui longe à moins de 60 m une voie PARALLÈLE déjà prise est celle de l'autre sens…
OSM_TWIN_COS = 0.94  # (parallèle : moins de 20° d'écart)
OSM_TWIN = 0.5       # … quand la moitié de son parcours la longe
OSM_TWIN_LOOSE = 0.7  # un morceau qui finit dans le vide et longe un autre trait sur 70 % : un reste de l'autre voie
OSM_LOOP_M = 1500.0  # un morceau relié aux deux bouts, de moins de 1,5 km, qui longe un autre trait sur 85 %…
OSM_TWIN_LOOP = 0.85  # … est l'autre voie d'une gare ou d'un évitement : enlevé
OSM_GAP_M = 150.0    # un bout de voie resté seul, avec un trait droit devant lui à moins de 150 m : un aiguillage, on les relie
OSM_SPECK_M = 150.0  # un morceau isolé de moins de 150 m : un reste de l'autre voie
OSM_SPUR_M = 80.0    # un ergot de moins de 80 m accroché d'un seul côté : un reste d'aiguillage


def osm_ref(code: str, mode: str) -> str:
    """« M4 », « 4 », « m 4 » → « 4 » pour un métro ; « T3b » → « T3B » ; « RER A » → « A »."""
    r = re.sub(r"[\s\-_.]", "", (code or "").upper())
    r = re.sub(r"^(RER|LIGNE|LINE)", "", r)
    if mode == "metro" and re.fullmatch(r"M\d+[A-Z]?", r):
        r = r[1:]
    return r


def _grid(parts: list, xy, cell: float) -> set:
    return set().union(*(_cells(p, xy, cell) for p in parts)) if parts else set()


def _near(pt: Point, grid: set, xy, cell: float) -> bool:
    x, y = xy(pt)
    cx, cy = int(x // cell), int(y // cell)
    return any((cx + i, cy + j) in grid for i in (-1, 0, 1) for j in (-1, 0, 1))


def _sample(parts: list, xy, step: float = 50.0) -> list[Point]:
    out = []
    for p in parts:
        for a, b in zip(p, p[1:]):
            (ax, ay), (bx, by) = xy(a), xy(b)
            n = max(1, int(math.hypot(bx - ax, by - ay) / step))
            out += [(a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n) for k in range(n)]
        if p:
            out.append(tuple(p[-1]))
    return out


def chain(ways: list[list[Point]]) -> list[list[Point]]:
    """Les voies bout à bout en traits continus : deux voies sont jointes là où elles se touchent et où personne d'autre
    ne les rejoint (une fourche reste une fourche). Un trait plus long, c'est moins de petits morceaux sur la carte."""
    ways = [[tuple(p) for p in w] for w in ways if len(w) >= 2]
    deg: dict = defaultdict(int)
    for w in ways:
        deg[w[0]] += 1
        deg[w[-1]] += 1
    by_end: dict = defaultdict(list)
    for i, w in enumerate(ways):
        by_end[w[0]].append(i)
        by_end[w[-1]].append(i)
    used = [False] * len(ways)
    out = []

    for i, w in enumerate(ways):
        if used[i]:
            continue
        used[i] = True
        cur = list(w)
        for at_end in (True, False):
            while True:
                tip = cur[-1] if at_end else cur[0]
                if deg[tip] != 2:
                    break
                nxt = [j for j in by_end[tip] if not used[j]]
                if not nxt:
                    break
                j = nxt[0]
                used[j] = True
                v = ways[j]
                if at_end:
                    cur += (v if v[0] == tip else v[::-1])[1:]
                else:
                    cur = (v if v[-1] == tip else v[::-1])[:-1] + cur
        out.append(cur)
    return out


class OsmIndex:
    """Les relations d'OpenStreetMap par numéro de ligne, avec leurs voies (le JSON de tools/osm_overpass.py)."""

    def __init__(self, data: dict):
        self.ways = data.get("ways") or {}
        self.by_ref: dict = defaultdict(list)
        for r in data.get("routes") or []:
            self.by_ref[r.get("ref", "").upper().replace(" ", "").replace("-", "")].append(r)

    def candidates(self, code: str, mode: str) -> list[dict]:
        types = OSM_TYPES.get(mode)
        if not types:
            return []
        ref = osm_ref(code, mode)
        keys = {ref, f"M{ref}" if mode == "metro" else ref, f"RER{ref}" if mode == "rer" else ref}
        return [r for k in keys for r in self.by_ref.get(k, []) if r.get("t") in types]


class _Twins:
    """Les tronçons déjà pris, rangés par cases, avec leur direction : « ce point longe-t-il une voie parallèle à moins
    de OSM_TWIN_M ? » (une voie qui croise, ou une branche qui s'écarte, n'est pas parallèle)."""

    def __init__(self, xy):
        self.xy, self.cells = xy, defaultdict(list)

    def add(self, pts: list[Point], tag=None):
        q = [self.xy(p) for p in pts]
        c = OSM_TWIN_M
        for (ax, ay), (bx, by) in zip(q, q[1:]):
            n = math.hypot(bx - ax, by - ay)
            if n < 1e-6:
                continue
            seg = (ax, ay, bx, by, (bx - ax) / n, (by - ay) / n, tag)
            for k in range(int(n // (c / 2)) + 2):
                t = min(1.0, k * (c / 2) / n)
                self.cells[(int((ax + (bx - ax) * t) // c), int((ay + (by - ay) * t) // c))].append(seg)

    def along(self, x: float, y: float, ux: float, uy: float, skip=None) -> bool:
        c = OSM_TWIN_M
        for i in (-1, 0, 1):
            for j in (-1, 0, 1):
                for ax, ay, bx, by, vx, vy, tag in self.cells.get((int(x // c) + i, int(y // c) + j), ()):
                    if skip is not None and tag == skip or abs(ux * vx + uy * vy) < OSM_TWIN_COS:
                        continue
                    t = max(0.0, min(1.0, ((x - ax) * vx + (y - ay) * vy) / max(1e-6, math.hypot(bx - ax, by - ay))))
                    if math.hypot(ax + (bx - ax) * t - x, ay + (by - ay) * t - y) <= c:
                        return True
        return False

    def share(self, pts: list[Point], skip=None) -> float:
        """La part du parcours de `pts` (un point tous les 10 m) qui longe une voie parallèle déjà prise."""
        q = [self.xy(p) for p in pts]
        hit = tot = 0
        for (ax, ay), (bx, by) in zip(q, q[1:]):
            n = math.hypot(bx - ax, by - ay)
            if n < 1e-6:
                continue
            ux, uy = (bx - ax) / n, (by - ay) / n
            for k in range(max(1, int(n // 10))):
                tot += 1
                hit += self.along(ax + ux * k * 10, ay + uy * k * 10, ux, uy, skip)
        return hit / tot if tot else 0.0


def _tidy(ways: list[list[Point]], xy) -> list[list[Point]]:
    """Après le tri des voies d'un seul sens. (1) Un morceau qui longe un autre trait sur l'essentiel de son parcours et
    finit dans le vide est un reste de l'autre voie : enlevé. (2) Là où la ligne passe d'une voie à l'autre, il manque le
    petit bout pris pour l'autre sens : un bout resté seul est relié au trait le plus proche DEVANT lui (moins de
    OSM_GAP_M), jamais de travers (pas d'échelon entre deux voies). (3) Les petits morceaux isolés sont enlevés."""
    out = chain(ways)

    def ends_of(parts):
        seen: dict = defaultdict(set)
        for i, w in enumerate(parts):
            for p in w:
                seen[p].add(i)
        return seen

    def length(w):
        q = [xy(p) for p in w]
        return sum(math.hypot(bx - ax, by - ay) for (ax, ay), (bx, by) in zip(q, q[1:]))

    # Un seul à la fois (le plus « doublé » d'abord) : de deux voies côte à côte, l'une reste toujours.
    for _ in range(60):
        seen, tw = ends_of(out), _Twins(xy)
        for i, w in enumerate(out):
            tw.add(w, i)
        worst = None
        for i, w in enumerate(out):
            loose = seen[w[0]] == {i} or seen[w[-1]] == {i}
            if not loose and length(w) > OSM_LOOP_M:
                continue
            sh = tw.share(w, skip=i)
            if sh >= (OSM_TWIN_LOOSE if loose else OSM_TWIN_LOOP) and (worst is None or sh > worst[0]):
                worst = (sh, i)
        if worst is None or len(out) == 1:
            break
        out = chain([w for i, w in enumerate(out) if i != worst[1]])
    seen = ends_of(out)
    cell = OSM_GAP_M
    grid: dict = defaultdict(list)
    for i, w in enumerate(out):
        for p in w:
            x, y = xy(p)
            grid[(int(x // cell), int(y // cell))].append((i, p))
    links, used = [], set()
    for i, w in enumerate(out):
        for end, prev in ((w[0], w[1] if len(w) > 1 else w[0]), (w[-1], w[-2] if len(w) > 1 else w[-1])):
            if seen[end] != {i} or end in used:
                continue
            (x, y), (px, py) = xy(end), xy(prev)
            n = math.hypot(x - px, y - py) or 1.0
            ux, uy = (x - px) / n, (y - py) / n
            best = None
            for gx in (-1, 0, 1):
                for gy in (-1, 0, 1):
                    for j, q in grid.get((int(x // cell) + gx, int(y // cell) + gy), ()):
                        if j == i:
                            continue
                        qx, qy = xy(q)
                        d = math.hypot(qx - x, qy - y)
                        cos = 1.0 if d < 1 else ((qx - x) * ux + (qy - y) * uy) / d
                        score = d * (1 + 4 * (1 - cos))  # droit devant plutôt que juste à côté : pas de coude
                        if d <= OSM_GAP_M and cos >= 0.7 and (best is None or score < best[0]):
                            best = (score, q)
            if best:
                links.append([end, best[1]])
                used |= {end, best[1]}
    if links:
        out = chain(out + links)
    # les petits morceaux isolés, et les ergots (moins de OSM_SPUR_M, accrochés d'un seul côté) laissés aux aiguillages
    for _ in range(3):
        seen = ends_of(out)
        keep = [w for i, w in enumerate(out)
                if len(out) == 1 or not (seen[w[0]] == {i} and seen[w[-1]] == {i}) or length(w) >= OSM_SPECK_M]
        keep = [w for w in keep if len(keep) == 1 or length(w) >= OSM_SPUR_M
                or not any(sum(1 for v in keep if e in v) == 1 for e in (w[0], w[-1]))]
        if len(keep) == len(out):
            break
        out = chain(keep)
    return out


def refine_line(ln: dict, osm: OsmIndex) -> Optional[list[list[Point]]]:
    """Les vraies voies d'une ligne (en traits continus), ou None si OpenStreetMap ne la suit pas bien."""
    old = [[tuple(p[:2]) for p in part] for part in ln.get("parts") or [] if len(part) >= 2]
    if not old:
        return None
    cands = osm.candidates(ln.get("code") or "", ln.get("mode") or "")
    if not cands:
        return None
    lat0 = old[0][0][1]
    xy = _xy(lat0)
    cell = OSM_NEAR_M / 2
    near_old = _grid(old, xy, cell)
    ok_way: dict = {}

    def near_way(k: str):
        if k not in ok_way:
            w = osm.ways.get(k)
            pts = [tuple(p) for p in w] if w and len(w) >= 2 else None
            ok_way[k] = pts if pts and sum(1 for p in pts if _near(p, near_old, xy, cell)) >= 0.5 * len(pts) else None
        return ok_way[k]

    rels = []
    for r in cands:
        ws = list(dict.fromkeys(str(w) for w in r.get("w") or [] if near_way(str(w))))
        if ws:
            rels.append(ws)
    if not rels:
        return None
    ccell = OSM_COVER_M / 2
    probe = _sample(old, xy)

    def covers(keys) -> bool:
        g = _grid([ok_way[k] for k in keys], xy, ccell)
        return bool(probe) and sum(1 for p in probe if _near(p, g, xy, ccell)) >= OSM_COVER * len(probe)

    # 16/12 (photo de Malo, jonction de Nanterre-Préfecture) : OpenStreetMap dessine une voie par sens, donc deux traits
    # côte à côte qui laissaient de petits raccords de travers aux fourches. 19/12 : la plus grande relation d'abord, puis,
    # des autres, seulement les voies qui ne longent pas ce qui est déjà pris (à OSM_TWIN_M près) : les branches et les
    # tronçons propres à un sens restent, la voie d'en face disparaît. Ça marche aussi quand les relations sont des
    # tronçons (RER C : Choisy → Dourdan, Pontoise → Champ de Mars…) qui ne partagent aucune voie entre eux.
    rels.sort(key=len, reverse=True)
    # On compare aux voies des relations DÉJÀ prises, pas à celles de la même relation : deux voies qui se suivent se
    # touchent au bout, sans être l'une en face de l'autre. Et seulement aux voies PARALLÈLES : une ligne qui croise
    # (Nanterre) ou une branche qui s'écarte reste.
    one, before = [], _Twins(xy)
    for ws in rels:
        mine = [k for k in dict.fromkeys(ws) if k not in one and not (one and before.share(ok_way[k]) >= OSM_TWIN)]
        for k in mine:
            before.add(ok_way[k])
        one += mine
    if covers(one):
        return _tidy([ok_way[k] for k in one], xy)
    every = list(dict.fromkeys(k for ws in rels for k in ws))
    return chain([ok_way[k] for k in every]) if covers(every) else None


STOP_NEAR_M = 150.0  # une station est « sur » des voies à moins de 150 m (l'entrée d'une station profonde, un pôle)
STOP_COVER = 0.9     # toutes les stations de la ligne, à une près sur dix


def _in_one(parts: Optional[list], stops: list, near_m: float = 150.0) -> bool:
    """La ligne est d'un seul tenant et passe par toutes ses stations (à une ou deux près)."""
    if not parts:
        return False
    xy = _xy(parts[0][0][1])
    seen, todo = {0}, [0]
    while todo:
        i = todo.pop()
        for k in range(len(parts)):
            if k not in seen and min(_dist_to_parts(e, [parts[b]], xy) for a, b in ((i, k), (k, i)) for e in (parts[a][0], parts[a][-1])) < 60:
                seen.add(k)
                todo.append(k)
    return len(seen) == len(parts) and sum(_dist_to_parts(tuple(p[:2]), parts, xy) > near_m for p in stops) <= 0.05 * len(stops)


def one_side(parts: list, stops: Iterable[Point] = (), max_m: float = 3500.0, wide_m: float = 350.0) -> list:
    """Là où les deux sens passent chacun dans leur tunnel (Quintiliani à Rome, le pont de Venise), on n'en garde qu'un :
    celui qui passe par la station. Si chaque côté a la sienne (deux rues), les deux restent."""
    parts = [list(p) for p in parts]
    if len(parts) < 2:
        return parts
    xy = _xy(parts[0][0][1])
    stops = [tuple(p[:2]) for p in stops]

    def at(q, p):
        return min(range(len(p)), key=lambda i: _hop_km(q, p[i]))

    for p in sorted(parts, key=lambda p: _len_m(p, xy)):
        if _len_m(p, xy) > max_m:
            break
        for k, q in enumerate(parts):
            if q is p or any(_dist_to_parts(e, [q], xy) > 30 for e in (p[0], p[-1])):
                continue
            i, j = at(p[0], q), at(p[-1], q)
            side = p if i <= j else p[::-1]
            i, j = min(i, j), max(i, j)
            other = q[i:j + 1]
            if len(other) < 2 or _len_m(other, xy) > max_m or max(_dist_to_parts(e, [other], xy) for e in p) > wide_m:
                continue
            mine = theirs = 0
            for s in stops:
                a, b = _dist_to_parts(s, [p], xy), _dist_to_parts(s, [other], xy)
                mine += a < STOP_NEAR_M and a + 40 < b
                theirs += b < STOP_NEAR_M and b + 40 < a
            if mine and theirs:
                continue
            if mine:
                parts[k] = q[:i] + side + q[j + 1:]
            parts = [x for x in parts if x is not p]
            break
    return parts


def rejoin(parts: list, runs: list, xy, reach_m: float = 2500.0) -> list:
    """Une branche qui longe le tronc avant de le rejoindre (la M2 à Cascina Gobba) s'arrêtait là où elle devient parallèle :
    son bout libre suit sa vraie voie (`runs`) jusqu'à toucher le tronc."""
    out = [list(p) for p in parts]
    for i, p in enumerate(out):
        others = [q for k, q in enumerate(out) if k != i]
        for side in (0, -1):
            tip, back = p[side], p[min(len(p) - 1, 3)] if side == 0 else p[max(-len(p), -4)]
            if not others or not 12 < _dist_to_parts(tip, others, xy) < 400:
                continue
            best = None
            for c in runs:
                k = min(range(len(c)), key=lambda n: math.hypot(*(a - b for a, b in zip(xy(c[n]), xy(tip)))))
                if math.hypot(*(a - b for a, b in zip(xy(c[k]), xy(tip)))) > 20:
                    continue
                for way in (c[k + 1:], c[:k][::-1]):
                    if not way or math.hypot(*(a - b for a, b in zip(xy(way[0]), xy(back)))) < math.hypot(*(a - b for a, b in zip(xy(way[0]), xy(tip)))):
                        continue  # ce côté-là revient sur la branche
                    run, n = [], 0.0
                    for q in way:
                        n += math.hypot(*(a - b for a, b in zip(xy(q), xy(run[-1] if run else tip))))
                        if n > reach_m:
                            break
                        run.append(q)
                        if _dist_to_parts(q, others, xy) < 12:
                            if best is None or n < best[0]:
                                best = (n, run)
                            break
            if best:
                end = best[1][-1]
                near = min((q for o in others for q in o), key=lambda q: math.hypot(*(a - b for a, b in zip(xy(q), xy(end)))))
                add = best[1] + ([near] if math.hypot(*(a - b for a, b in zip(xy(near), xy(end)))) < 60 else [])
                p[:] = add[::-1] + p if side == 0 else p + add
    return out


def refine_by_stops(ln: dict, osm: OsmIndex, stops: list[Point], whole: bool = False) -> Optional[list[list[Point]]]:
    """V14 (MAP-02, 22/12) : quand le réseau ne publie pas de vrai tracé (Lyon : le B, le T3, le T7), l'ancien trait va
    d'une station à l'autre et s'écarte des voies jusqu'à 320 m : refine_line n'y reconnaît rien et garde le trait faux.
    Les stations, elles, sont justes : on prend les relations d'OpenStreetMap qui passent par toutes les stations de la
    ligne. Si le numéro ne dit rien (« Métro » à Rouen, « TRAM » à Lille, « 4 » pour 4A et 4B), les relations du même
    mode qui restent le long de la ligne d'un bout à l'autre."""
    # V14 lot 10 (`whole`) : la ligne entière d'après son numéro seulement, sans couper les voies loin de l'ancien trait (Milan : la
    # M2 vers Assago et Cologno, 3 km entre deux stations, était décrochée), même quand le réseau n'a publié aucun tracé.
    old = [[tuple(p[:2]) for p in part] for part in ln.get("parts") or [] if len(part) >= 2]
    stops = [tuple(p[:2]) for p in stops]
    if (not old and not whole) or len(stops) < 3:
        return None
    xy = _xy(stops[0][1])
    # (les stations aussi : à Lille, la branche de Tourcoing manquait tout entière à l'ancien trait)
    wide = _grid(old, xy, 350.0) | _grid([[p, p] for p in stops], xy, 350.0)
    types = OSM_TYPES["metro"] | OSM_TYPES["tram"]  # « Métro » à Rouen est un tram pour OpenStreetMap
    named = osm.candidates(ln.get("code") or "", ln.get("mode") or "")

    def along(r) -> float:
        pts = [tuple(p) for w in r.get("w") or [] for p in osm.ways.get(str(w)) or []]
        return sum(1 for p in pts if _near(p, wide, xy, 350.0)) / len(pts) if pts else 0.0

    # (la première voie suffit à écarter les autres villes)
    def here(r) -> bool:
        w = next((osm.ways[str(k)] for k in r.get("w") or [] if osm.ways.get(str(k))), None)
        if not w:
            return False
        (x, y), (sx, sy) = xy(tuple(w[0])), xy(stops[0])
        return math.hypot(x - sx, y - sy) < 40000

    def covers(rels) -> bool:
        g = _grid([[tuple(p) for p in osm.ways[str(w)]] for r in rels for w in r["w"] if len(osm.ways.get(str(w)) or []) >= 2], xy, 25.0)
        def hit(p):
            x, y = xy(p)
            cx, cy, k = int(x // 25), int(y // 25), int(STOP_NEAR_M // 25)
            return any((cx + i, cy + j) in g for i in range(-k, k + 1) for j in range(-k, k + 1) if i * i + j * j <= k * k)
        # sans vrai tracé publié (les trams 1, 16 et 19 de Milan, en travaux) : les trois quarts des arrêts suffisent
        return sum(1 for p in stops if hit(p)) >= (0.7 if whole and not any(is_drawn(o) for o in old) else STOP_COVER) * len(stops)

    for pool, share in ((named, 0.4),) if whole else ((named, 0.6), ([r for rs in osm.by_ref.values() for r in rs if r.get("t") in types], 0.9)):
        rels = [r for r in pool if here(r) and along(r) >= share]
        if not rels or not covers(rels):
            continue
        rels.sort(key=lambda r: len(r["w"]), reverse=True)
        one, before = [], _Twins(xy)
        for r in rels:
            mine = []
            for w in dict.fromkeys(str(w) for w in r["w"]):
                pts = [tuple(p) for p in osm.ways.get(w) or []]
                if len(pts) < 2 or w in one or not (whole or any(_near(p, wide, xy, 350.0) for p in pts)) or (one and before.share(pts) >= OSM_TWIN):
                    continue
                mine.append(w)
            for w in mine:
                before.add([tuple(p) for p in osm.ways[w]])
            one += mine
        got = _tidy([[tuple(p) for p in osm.ways[w]] for w in one], xy)
        if whole:  # une longue voie qui longe le tronc puis s'en va (Assago, Cologno) comptait comme sa jumelle : ce qui en manque
            runs = [c for r in rels for c in chain([[tuple(p) for p in osm.ways[str(w)]] for w in dict.fromkeys(r["w"]) if len(osm.ways.get(str(w)) or []) >= 2])]
            got += leftovers(runs, got, stops)
            got = rejoin(got, runs, xy)
        return got
    return None


def leftovers(old: list, new: list, stops: Iterable[Point] = (), far_m: float = 120.0, min_m: float = 250.0) -> list:
    """V14 lot 10 (VILLE-04) : les bouts du tracé publié que les voies d'OpenStreetMap ne couvrent pas (le tram 2 de Rome,
    prolongé en ce moment jusqu'à Porta Maggiore ; la station Tribunale, neuve, à Naples) : gardés, sinon des stations se
    retrouvaient sans ligne. Chaque bout est accroché au point le plus proche des voies."""
    if not old or not new:
        return []
    xy = _xy(old[0][0][1])
    out: list = []
    lone = [tuple(p[:2]) for p in stops if _dist_to_parts(tuple(p[:2]), new, xy) > far_m]  # les stations sans voie
    if not lone:
        return []
    for part in old:
        pts = _sample([part], xy, 40.0)
        far = [_dist_to_parts(p, new + out, xy) > far_m for p in pts]
        i = 0
        while i < len(pts):
            if not far[i]:
                i += 1
                continue
            j = i
            while j < len(pts) and far[j]:
                j += 1
            run = pts[max(0, i - 1):min(len(pts), j + 1)]
            on = [k for k, p in enumerate(run) if any(_dist_to_parts(q, [[p, p]], xy) < far_m for q in lone)]
            if (j - i) * 40 >= min_m and on:
                # seulement ce qui manque : depuis l'endroit le plus proche des voies jusqu'aux stations sans voie
                d = [_dist_to_parts(p, new, xy) for p in run]
                a = min(range(on[0] + 1), key=d.__getitem__) if i > 0 else on[0]
                b = min(range(on[-1], len(run)), key=d.__getitem__) if j < len(pts) else on[-1]
                run = run[a:b + 1]
                for side in (0, -1):  # le bout qui touche aux voies les rejoint vraiment
                    if (i > 0) if side == 0 else (j < len(pts)):
                        x, y = xy(run[side])
                        near = min((q for p in new for q in p), key=lambda q: math.hypot(xy(q)[0] - x, xy(q)[1] - y))
                        run = [near, *run] if side == 0 else [*run, near]
                out.append(run)
            i = j
    return out


def refine_osm(lines: list[dict], osm: Optional[OsmIndex], modes: Iterable[str] = HEAVY, stops: Optional[dict] = None, keep_rest: bool = False) -> int:
    """Remplace, ligne par ligne, le tracé par les voies d'OpenStreetMap quand elles le suivent (voir plus haut). Les
    entrées d'une même ligne (plusieurs morceaux) sont regroupées. Renvoie le nombre de lignes remplacées."""
    if not osm:
        return 0
    want = set(modes)
    groups: dict = defaultdict(list)
    for ln in lines:
        if (ln.get("mode") or "") in want:
            groups[ln["id"]].append(ln)
    n = 0
    for lid, lns in groups.items():
        whole = {**lns[0], "parts": [p for x in lns for p in x.get("parts") or []]}
        if keep_rest and (near := (stops or {}).get(lid)):
            # les trams de Milan sont publiés à de fausses coordonnées (au large de l'Afrique) : un tracé à plus d'un demi-degré de
            # toutes les stations de la ligne ne compte pas
            good = [p for p in whole["parts"] if p and any(abs(p[0][0] - q[0]) < 0.5 and abs(p[0][1] - q[1]) < 0.5 for q in near)]
            if len(good) < len(whole["parts"]):
                whole["parts"] = good
                lns[0]["parts"] = good
                for x in lns[1:]:
                    x["parts"] = []
        try:
            parts = refine_line(whole, osm)
            if keep_rest and (whole.get("mode") or "") in ("metro", "tram") and not _in_one(parts, (stops or {}).get(lid) or []):
                parts = refine_by_stops(whole, osm, (stops or {}).get(lid) or [], whole=True) or parts
            if not parts and stops and (whole.get("mode") or "") in ("metro", "tram"):
                parts = refine_by_stops(whole, osm, stops.get(lid) or [])
        except Exception:  # noqa: BLE001  (une ligne mal lue garde son tracé)
            parts = None
        if not parts:
            continue
        if keep_rest:
            parts = [[tuple(p) for p in part] for part in parts]
            parts += leftovers([[tuple(p[:2]) for p in part] for part in whole["parts"] if len(part) > 1], parts, (stops or {}).get(lid) or [])
            if (whole.get("mode") or "") in ("metro", "tram"):
                parts = one_side(parts, (stops or {}).get(lid) or [])
        lns[0]["parts"] = [[list(p) for p in part] for part in parts]
        lns[0]["osm"] = True
        for x in lns[1:]:
            x["parts"] = []
        n += 1
    return n


_OSM_CACHE: dict = {}


def load_osm(path: Optional[str]) -> Optional[OsmIndex]:
    """Le fichier des voies d'OpenStreetMap (gardé en mémoire), ou None s'il n'y en a pas."""
    if not path:
        return None
    if path not in _OSM_CACHE:
        import gzip
        import os
        if not os.path.exists(path):
            return None
        with gzip.open(path, "rt", encoding="utf-8") as f:
            _OSM_CACHE[path] = OsmIndex(json.load(f))
    return _OSM_CACHE[path]


# ---------------------------------------------------------------------- l'index des tracés
class Traces:
    """Les tracés d'un réseau, une entrée par ligne : {id, code, mode, color, text_color, parts: [[(lon, lat)…]…]}."""

    def __init__(self, lines: Iterable[dict], legacy: bool = False):
        merged: dict[str, dict] = {}
        for ln in lines:
            parts = [[(float(x), float(y)) for x, y, *_ in p] for p in ln.get("parts") or [] if len(p) >= 2]
            if not parts:
                continue
            m = merged.get(ln["id"])
            if m is None:
                merged[ln["id"]] = {**{k: v for k, v in ln.items() if k != "parts"}, "parts": parts}
            else:
                m["parts"] += parts
        self.lines: dict[str, dict] = {}
        self.levels: dict[str, dict[str, list]] = {lv: {} for lv in LEVELS}
        self.undrawn: set[str] = set()  # V10 : lignes sans vrai tracé (seulement des traits droits), pas dessinées
        for lid, ln in merged.items():
            parts = [q for p in ln["parts"] for q in split_long(p) if is_drawn(q)]
            if not parts:
                self.undrawn.add(lid)
                continue
            ln["parts"] = (dedupe_legacy if legacy else dedupe)(parts)
            if (ln.get("mode") or "") in BRIDGED_MODES:
                ln["parts"] = bridge(ln["parts"], strict=not legacy)
            self.lines[lid] = ln
            for lv, (tol, _) in LEVELS.items():
                simp = [simplify(p, tol) for p in ln["parts"]]
                self.levels[lv][lid] = [(bbox(p), p) for p in simp if len(p) >= 2]

    def __len__(self) -> int:
        return len(self.lines)

    def _props(self, ln: dict) -> dict:
        mode = ln.get("mode") or "bus"
        return {"kind": "line", "id": ln["id"], "code": ln.get("code") or "", "mode": mode,
                "color": ln.get("color") or MODE_COLOR.get(mode, "#888888"), "text_color": ln.get("text_color") or "#FFFFFF",
                "rank": RANK.get(mode, 0)}

    @staticmethod
    def _round(parts: list[list[Point]], nd: int) -> list:
        out = []
        for p in parts:
            q = []
            for x, y in p:
                r = [round(x, nd), round(y, nd)]
                if not q or q[-1] != r:
                    q.append(r)
            if len(q) >= 2:
                out.append(q)
        return out

    def around(self, lat: float, lon: float, r_m: float, modes: Iterable[str] = HEAVY, level: str = "fine") -> list[dict]:
        """Les lignes qui passent dans le carré de demi-côté `r_m` autour du point, découpées à ce carré."""
        level = level if level in LEVELS else "fine"
        nd = LEVELS[level][1]
        want = set(modes)
        box = around_box(lat, lon, r_m)
        out = []
        for lid, parts in self.levels[level].items():
            ln = self.lines[lid]
            if (ln.get("mode") or "bus") not in want:
                continue
            cut: list[list[Point]] = []
            for b, p in parts:
                if not _meets(b, box):
                    continue
                cut += [p] if b[0] >= box[0] and b[1] >= box[1] and b[2] <= box[2] and b[3] <= box[3] else clip(p, box)
            geom = self._round(cut, nd)
            if geom:
                out.append({"type": "Feature", "geometry": {"type": "MultiLineString", "coordinates": geom}, "properties": self._props(ln)})
        out.sort(key=lambda f: f["properties"]["rank"])
        return out

    def whole(self, modes: Iterable[str] = HEAVY, level: str = "mid") -> list[dict]:
        """Toutes les lignes du réseau pour ces modes, ENTIÈRES (jamais découpées) : la carte les reçoit une seule fois et les
        garde ; c'est elle qui les simplifie selon le zoom. Fini les lignes coupées au bord d'un carreau ou qui clignotent
        quand on change de zoom (10.0)."""
        level = level if level in LEVELS else "mid"
        nd = LEVELS[level][1]
        want = set(modes)
        out = []
        for lid, parts in self.levels[level].items():
            ln = self.lines[lid]
            if (ln.get("mode") or "bus") not in want:
                continue
            geom = self._round([p for _, p in parts], nd)
            if geom:
                out.append({"type": "Feature", "geometry": {"type": "MultiLineString", "coordinates": geom}, "properties": self._props(ln)})
        out.sort(key=lambda f: f["properties"]["rank"])
        return out

    def feature(self, line_id: str, level: str = "mid") -> Optional[dict]:
        """Toute une ligne (pour la montrer seule, ou y faire avancer une rame)."""
        level = level if level in LEVELS else "mid"
        ln = self.lines.get(line_id)
        if not ln:
            return None
        geom = self._round([p for _, p in self.levels[level][line_id]], LEVELS[level][1])
        return {"type": "Feature", "geometry": {"type": "MultiLineString", "coordinates": geom}, "properties": self._props(ln)}


# ---------------------------------------------------------------------- les stations (correspondances)
def is_hub(lines: Iterable[dict]) -> bool:
    """Une grande correspondance : au moins deux lignes lourdes différentes (métro, RER, train, tram)."""
    return len({(l.get("mode"), (l.get("code") or "").upper()) for l in lines if l.get("mode") in HEAVY}) >= 2


def station_feature(st: dict) -> Optional[dict]:
    """Une station de la carte (server._map_station) → un point GeoJSON, ou None si aucune ligne lourde ne s'y arrête.
    `lines` voyage en texte JSON (les propriétés d'un GeoJSON dans MapLibre restent à plat)."""
    heavy = [l for l in st.get("lines") or [] if l.get("mode") in HEAVY]
    if not heavy:
        return None
    modes = sorted({l["mode"] for l in heavy}, key=lambda m: RANK.get(m, 0))
    return {"type": "Feature", "geometry": {"type": "Point", "coordinates": [round(st["lon"], 6), round(st["lat"], 6)]},
            "properties": {"kind": "st", "id": st["id"], "name": st.get("name") or "", "color": heavy[0].get("color") or "#888888",
                           "hub": 1 if is_hub(heavy) else 0, "modes": ",".join(sorted({l.get("mode") or "bus" for l in st["lines"]})),
                           "heavy": ",".join(modes),
                           "lines": json.dumps([{k: l.get(k) for k in ("id", "code", "color", "text_color", "mode")} for l in st["lines"]],
                                               ensure_ascii=False, separators=(",", ":"))}}


# ---------------------------------------------------------------------- Île-de-France (IDFM)
def snap_stations(feats: list[dict], max_m: float = 350.0) -> int:
    """V11 (D25) : chaque station dessinée SUR ses propres tracés, là où sont ses quais, et non au centre de la zone
    d'arrêt (souvent à côté des lignes). Seulement pour l'affichage : la vraie position reste dans `lat0`/`lon0` (c'est
    elle qu'on donne pour un trajet). Une station plus loin que `max_m` de ses tracés ne bouge pas (on ne déplace pas
    une donnée juste pour faire joli). Plusieurs lignes : le point de ses tracés le plus proche de toutes. Renvoie le
    nombre de stations placées."""
    by_line: dict = defaultdict(list)
    for f in feats:
        pr = f["properties"]
        if pr.get("kind") == "line":
            # en petits morceaux (32 points) avec leur cadre : on ne regarde que ceux d'à côté
            by_line[(pr.get("mode"), (pr.get("code") or "").upper())].extend(
                (bbox(part[i:i + 33]), part[i:i + 33]) for part in f["geometry"]["coordinates"] for i in range(0, max(1, len(part) - 1), 32) if len(part[i:i + 33]) >= 2)
    pad = max_m / 60000.0  # en degrés, assez large (≈ 2 × max_m)

    def nearest(parts, q, xy):
        qx, qy = xy(q)
        best, bd = None, float("inf")
        for (w, so, e, n), part in parts:
            if q[0] < w - pad or q[0] > e + pad or q[1] < so - pad or q[1] > n + pad:
                continue  # trop loin de ce morceau
            pts = [xy(p) for p in part]
            for (ax, ay), (bx, by), a, b in zip(pts, pts[1:], part, part[1:]):
                dx, dy = bx - ax, by - ay
                L2 = dx * dx + dy * dy
                t = 0.0 if not L2 else max(0.0, min(1.0, ((qx - ax) * dx + (qy - ay) * dy) / L2))
                px, py = ax + t * dx, ay + t * dy
                d = (px - qx) ** 2 + (py - qy) ** 2
                if d < bd:
                    bd, best = d, (a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1]))
        return best, math.sqrt(bd)

    moved = 0
    for f in feats:
        pr = f["properties"]
        if pr.get("kind") != "st":
            continue
        try:
            ls = json.loads(pr.get("lines") or "[]")
        except ValueError:
            continue
        keys = {(l.get("mode"), (l.get("code") or "").upper()) for l in ls if l.get("mode") in HEAVY}
        traces = [by_line[k] for k in sorted(keys, key=str) if by_line.get(k)]  # ordre fixe : même résultat à chaque fois
        if not traces:
            continue
        # V12.0.3 : toujours depuis la vraie position (une station déjà posée se repose, elle ne glisse pas d'une fois sur
        # l'autre) ; jusqu'à 350 m (avant 150 : « Gare Thiers » à Nice, 280 m, restait à côté de son tram)
        q = (pr["lon0"], pr["lat0"]) if "lon0" in pr else tuple(f["geometry"]["coordinates"])
        xy = _xy(q[1])
        cands = [c for c in (nearest(t, q, xy) for t in traces) if c[0] is not None and c[1] <= max_m]
        if not cands:
            continue
        pt = min(cands, key=lambda c: c[1])[0]
        if len(traces) > 1:
            # V14 (carte, 20/12) : le point le plus près de TOUTES ses lignes à la fois (le plus grand écart le plus petit
            # possible). Avant : projections successives sur chacune, qui finissaient sur la dernière seulement (à
            # Charles de Gaulle – Étoile, le rond était sur la 2 et le RER A mais à côté de la 1 et de la 6).
            near_t = [t for t in traces if nearest(t, q, xy)[1] <= max_m] or traces
            projs = [nearest(t, q, xy)[0] for t in near_t]
            projs = [c for c in projs if c is not None]
            if projs:
                p = (sum(c[0] for c in projs) / len(projs), sum(c[1] for c in projs) / len(projs))
                step = 0.5
                for _ in range(40):
                    far = max(((nearest(t, p, xy)) for t in near_t), key=lambda c: c[1])
                    if far[0] is None or far[1] < 1.0:
                        break
                    p = (p[0] + step * (far[0][0] - p[0]), p[1] + step * (far[0][1] - p[1]))
                    step = max(0.05, step * 0.9)
                qx, qy = xy(q)
                px, py = xy(p)
                if math.hypot(px - qx, py - qy) <= max_m:
                    pt = p
        pr["lon0"], pr["lat0"] = q[0], q[1]
        f["geometry"]["coordinates"] = [round(pt[0], 6), round(pt[1], 6)]
        moved += 1
    return moved


def round_corners(feats: list[dict], min_turn: float = 12.0, passes: int = 2, max_turn: float = 100.0) -> int:
    """V11 suite (point 15) : des tracés plus beaux — les angles des lignes arrondis (coupe des coins de Chaikin, seulement
    là où le tracé tourne de plus de `min_turn` degrés : les lignes droites gardent leurs points, le réseau ne grossit
    pas pour rien). Les deux bouts de chaque morceau restent en place. Renvoie le nombre de coins arrondis."""
    n = 0
    for f in feats:
        if f["properties"].get("kind") != "line":
            continue
        parts = []
        for part in f["geometry"]["coordinates"]:
            pts = [tuple(p) for p in part]
            for _ in range(passes):
                if len(pts) < 3:
                    break
                k = math.cos(math.radians(pts[0][1]))
                out = [pts[0]]
                for a, b, c in zip(pts, pts[1:], pts[2:]):
                    ux, uy = (b[0] - a[0]) * k, b[1] - a[1]
                    vx, vy = (c[0] - b[0]) * k, c[1] - b[1]
                    la, lb = math.hypot(ux, uy), math.hypot(vx, vy)
                    turn = math.degrees(math.acos(max(-1.0, min(1.0, (ux * vx + uy * vy) / (la * lb))))) if la and lb else 0.0
                    if turn < min_turn:
                        out.append(b)
                        continue
                    # V11 suite, point 5 : un demi-tour (terminus, boucle) garde son point : l'arrondir tirait un détour
                    # qui n'existe pas. Un pic (le tracé fait un aller-retour de quelques mètres) est retiré.
                    if turn > max_turn:
                        if turn > 165 and min(la, lb) * 111320 < 40:
                            continue
                        out.append(b)
                        continue
                    n += 1
                    out.append((0.75 * b[0] + 0.25 * a[0], 0.75 * b[1] + 0.25 * a[1]))
                    out.append((0.75 * b[0] + 0.25 * c[0], 0.75 * b[1] + 0.25 * c[1]))
                out.append(pts[-1])
                pts = out
            parts.append([[round(x, 6), round(y, 6)] for x, y in pts])
        f["geometry"]["coordinates"] = parts
    return n


def merge_twins(feats: list[dict], max_m: float = 160.0) -> int:
    """V11 suite (point 15) : « Gare Saint-Lazare » (trains) et « Saint-Lazare » (métro), à quelques pas l'une de
    l'autre, ne font qu'un seul point sur la carte : la station qui a le plus de lignes garde son nom et prend les lignes
    de l'autre (celle du métro d'abord). Seulement quand un nom contient l'autre. Renvoie le nombre de stations fusionnées."""
    def key(s: str) -> str:
        return re.sub(r"[^a-z0-9]", "", (s or "").lower().replace("gare ", "").replace("gare de ", ""))
    sts = [f for f in feats if f["properties"].get("kind") == "st"]
    drop = set()
    for i, a in enumerate(sts):
        if id(a) in drop:
            continue
        pa = a["properties"]
        for b in sts[i + 1:]:
            if id(b) in drop:
                continue
            pb = b["properties"]
            ka, kb = key(pa.get("name", "")), key(pb.get("name", ""))
            if not ka or not kb or (ka not in kb and kb not in ka):
                continue
            (x1, y1), (x2, y2) = a["geometry"]["coordinates"], b["geometry"]["coordinates"]
            if math.hypot((x1 - x2) * 111320 * math.cos(math.radians(y1)), (y1 - y2) * 110540) > max_m:
                continue
            la, lb = json.loads(pa.get("lines") or "[]"), json.loads(pb.get("lines") or "[]")
            ha = sum(1 for l in la if l.get("mode") in HEAVY and l.get("mode") != "train")
            hb = sum(1 for l in lb if l.get("mode") in HEAVY and l.get("mode") != "train")
            keep, gone = (a, b) if (ha, len(la)) >= (hb, len(lb)) else (b, a)
            kp, gp = keep["properties"], gone["properties"]
            have = {(l.get("mode"), l.get("code")) for l in json.loads(kp.get("lines") or "[]")}
            merged = json.loads(kp.get("lines") or "[]") + [l for l in json.loads(gp.get("lines") or "[]") if (l.get("mode"), l.get("code")) not in have]
            kp["lines"] = json.dumps(merged, ensure_ascii=False, separators=(",", ":"))
            for fld in ("modes", "heavy"):
                if gp.get(fld):
                    kp[fld] = ",".join(dict.fromkeys((kp.get(fld) or "").split(",") + gp[fld].split(","))).strip(",")
            kp["hub"] = 1 if kp.get("hub") or gp.get("hub") else kp.get("hub", 0)
            drop.add(id(gone))
            if gone is a:
                break
    if drop:
        feats[:] = [f for f in feats if id(f) not in drop]
    return len(drop)


# V11 suite (« Sous la ville ») : la profondeur habituelle de chaque ligne sous la rue, en mètres (arrondie aux
# paliers de la carte : 0, 6, 8, 10, 12, 14, 16, 18, 22, 26). Le tram et les trains restent à la rue (0).
DEPTH_M = {("metro", "1"): 6, ("metro", "2"): 8, ("metro", "3"): 10, ("metro", "3B"): 10, ("metro", "4"): 12, ("metro", "5"): 10,
           ("metro", "6"): 6, ("metro", "7"): 12, ("metro", "7B"): 12, ("metro", "8"): 10, ("metro", "9"): 10, ("metro", "10"): 10,
           ("metro", "11"): 16, ("metro", "12"): 14, ("metro", "13"): 12, ("metro", "14"): 22, ("metro", "15"): 26, ("metro", "16"): 26,
           ("metro", "17"): 26, ("metro", "18"): 6, ("rer", "A"): 22, ("rer", "B"): 18, ("rer", "C"): 10, ("rer", "D"): 18, ("rer", "E"): 26}


def add_depths(feats: list[dict]) -> None:
    """« depth » sur chaque ligne (sa profondeur) et chaque station (la plus profonde de ses lignes)."""
    for f in feats:
        pr = f["properties"]
        if pr.get("kind") == "line":
            pr["depth"] = DEPTH_M.get((pr.get("mode"), (pr.get("code") or "").upper()), 0)
        elif pr.get("kind") == "st":
            try:
                ls = json.loads(pr.get("lines") or "[]")
            except ValueError:
                ls = []
            pr["depth"] = max([DEPTH_M.get((l.get("mode"), (l.get("code") or "").upper()), 0) for l in ls] or [0])


def from_idfm(geo: dict, routes: Optional[dict] = None, mode_fix: Optional[Callable] = None) -> list[dict]:
    """Le GeoJSON « Tracés du réseau ferré » d'IDFM → lignes. `routes` : référence de ligne (« C01371 ») → la ligne telle
    que l'appli la connaît (id, code, mode, couleurs : l'index des stations) ; sinon les champs du fichier (mode, indice
    de ligne, couleur), quels que soient leur nom et leur casse."""
    routes = routes or {}
    out = []
    for f in (geo or {}).get("features") or []:
        g = f.get("geometry") or {}
        if g.get("type") == "LineString":
            parts = [g.get("coordinates") or []]
        elif g.get("type") == "MultiLineString":
            parts = g.get("coordinates") or []
        else:
            continue
        p = {str(k).lower(): v for k, v in (f.get("properties") or {}).items()}
        ref = str(p.get("idrefligc") or p.get("id_ref_lig") or p.get("idrefliga") or p.get("id_line") or p.get("route_id") or "").strip()
        ref = ref.split(":")[-1]
        known = routes.get(ref) or {}
        mode = known.get("mode") or IDFM_MODES.get(str(p.get("mode") or "").upper().replace(" ", "").strip())
        code = known.get("code") or str(p.get("indice_lig") or p.get("route_short_name") or p.get("shortname_line") or "").strip()
        if not code:
            code = re.sub(r"^(METRO|RER|TRAIN|TRAMWAY|TRAM)\s*", "", str(p.get("res_com") or ""), flags=re.I).strip()
        if mode_fix:
            mode = mode_fix(code, mode) or mode
        if mode not in MODES:
            continue
        color = known.get("color") or hex_color(str(p.get("colourweb_hexa") or p.get("couleur") or p.get("route_color") or ""), MODE_COLOR[mode])
        lid = known.get("id") or (f"line:IDFM:{ref}" if ref else f"idf:{mode}:{code}")
        out.append({"id": lid, "code": code, "mode": mode, "color": color, "text_color": known.get("text_color") or "#FFFFFF",
                    "parts": [[(c[0], c[1]) for c in part if isinstance(c, (list, tuple)) and len(c) >= 2] for part in parts]})
    return out


# ---------------------------------------------------------------------- réseaux en GTFS
def from_gtfs(src, modes: Iterable[str] = MODES, line_id: Callable[[str], str] = lambda rid: rid, remap: Optional[dict] = None,
              max_shapes: int = 6, max_trips: int = 30) -> list[dict]:
    """Les tracés des lignes d'un GTFS (`src` : chemin, fichier ou octets du zip). shapes.txt s'il existe (les tracés les
    plus empruntés de chaque ligne, sans doublons) ; sinon la suite des arrêts des plus longues courses de chaque sens."""
    z = zipfile.ZipFile(io.BytesIO(src) if isinstance(src, (bytes, bytearray)) else src)
    want = set(modes)
    routes: dict[str, dict] = {}
    it = _rows(z, "routes.txt")
    head = next(it, [])
    ix = {h: i for i, h in enumerate(head)}
    for r in it:
        g = lambda k, d="": r[ix[k]] if k in ix and ix[k] < len(r) else d  # noqa: E731
        mode = ROUTE_MODES.get(g("route_type", "3"), "bus")
        mode = (remap or {}).get(mode, mode)
        if mode not in want:
            continue
        code = (g("route_short_name") or g("route_long_name")[:6] or g("route_id")).strip()
        if mode == "metro" and code.isdigit():  # Milan : « 1 » → « M1 » (comme gtfs.Gtfs)
            code = f"M{code}"
        routes[g("route_id")] = {"id": line_id(g("route_id")), "code": code[:6], "mode": mode,
                                 "color": hex_color(g("route_color"), MODE_COLOR.get(mode, "#888888")),
                                 "text_color": hex_color(g("route_text_color"), "#FFFFFF")}
    if not routes:
        return []
    # les courses : combien empruntent chaque tracé ; quelques courses par sens (secours sans shapes.txt)
    shape_use: dict[str, Counter] = defaultdict(Counter)
    trips_by: dict[tuple, list] = defaultdict(list)
    it = _rows(z, "trips.txt")
    head = next(it, [])
    ix = {h: i for i, h in enumerate(head)}
    for r in it:
        g = lambda k, d="": r[ix[k]] if k in ix and ix[k] < len(r) else d  # noqa: E731
        rid = g("route_id")
        if rid not in routes:
            continue
        if g("shape_id"):
            shape_use[rid][g("shape_id")] += 1
        key = (rid, g("direction_id", "0") or "0")
        if len(trips_by[key]) < max_trips:
            trips_by[key].append(g("trip_id"))
    parts_of: dict[str, list] = defaultdict(list)
    if shape_use and "shapes.txt" in z.namelist():
        cand: dict[str, list[str]] = {}
        for rid, cnt in shape_use.items():
            top = cnt.most_common()
            floor = max(1, top[0][1] * 0.05)
            cand[rid] = [s for s, n in top if n >= floor][: max_shapes * 3]
        wanted = {s for ss in cand.values() for s in ss}
        pts: dict[str, list] = defaultdict(list)
        it = _rows(z, "shapes.txt")
        head = next(it, [])
        ix = {h: i for i, h in enumerate(head)}
        i_id, i_lat, i_lon, i_seq = ix.get("shape_id"), ix.get("shape_pt_lat"), ix.get("shape_pt_lon"), ix.get("shape_pt_sequence")
        for r in it:
            try:
                sid = r[i_id]
                if sid in wanted:
                    pts[sid].append((float(r[i_seq]), float(r[i_lon]), float(r[i_lat])))
            except (IndexError, ValueError, TypeError):
                continue
        for rid, ss in cand.items():
            for s in ss:
                if len(pts.get(s, ())) >= 2:
                    parts_of[rid].append([(x, y) for _, x, y in sorted(pts[s])])
    missing = [rid for rid in routes if not parts_of.get(rid)]
    if missing:  # pas de tracé publié : les arrêts des courses, dans l'ordre
        need = {t: key for key, ts in trips_by.items() if key[0] in missing for t in ts}
        coords: dict[str, Point] = {}
        it = _rows(z, "stops.txt")
        head = next(it, [])
        ix = {h: i for i, h in enumerate(head)}
        for r in it:
            try:
                coords[r[ix["stop_id"]]] = (float(r[ix["stop_lon"]]), float(r[ix["stop_lat"]]))
            except (KeyError, IndexError, ValueError):
                continue
        seqs: dict[str, list] = defaultdict(list)
        if need:
            it = _rows(z, "stop_times.txt")
            head = next(it, [])
            ix = {h: i for i, h in enumerate(head)}
            i_trip, i_stop, i_seq = ix.get("trip_id"), ix.get("stop_id"), ix.get("stop_sequence")
            for r in it:
                try:
                    if r[i_trip] in need and r[i_stop] in coords:
                        seqs[r[i_trip]].append((int(r[i_seq]), coords[r[i_stop]]))
                except (IndexError, ValueError, TypeError):
                    continue
        by_key: dict[tuple, list] = defaultdict(list)
        for t, s in seqs.items():
            by_key[need[t]].append([c for _, c in sorted(s)])
        for (rid, _), runs in by_key.items():
            runs.sort(key=len, reverse=True)
            parts_of[rid] += runs[:max_shapes]
    out = []
    for rid, ln in routes.items():
        parts = dedupe(parts_of.get(rid) or [])[:max_shapes]
        if parts:
            out.append({**ln, "parts": parts})
    return out


# ---------------------------------------------------------------------- V11 suite, point 5 : le contrôle des tracés
def _dist_to_parts(q: Point, parts: list, xy) -> float:
    qx, qy = xy(q)
    best = float("inf")
    for part in parts:
        pts = [xy(p) for p in part]
        for (ax, ay), (bx, by) in zip(pts, pts[1:]):
            dx, dy = bx - ax, by - ay
            L2 = dx * dx + dy * dy
            t = 0.0 if not L2 else max(0.0, min(1.0, ((qx - ax) * dx + (qy - ay) * dy) / L2))
            d = math.hypot(ax + t * dx - qx, ay + t * dy - qy)
            if d < best:
                best = d
    return best


def audit(feats: list[dict], far_m: float = 30.0) -> list[dict]:
    """Toutes les lignes d'un réseau préparé pour la carte, contrôlées : les stations à plus de `far_m` de leur tracé (un
    trou, un bout qui s'arrête avant la gare), les traits qui reviennent sur eux-mêmes (demi-tour de plus de 165° sur
    des bouts d'au moins 10 m), le nombre de bouts libres (qui ne touchent rien). Les pires d'abord."""
    lines_by: dict = defaultdict(list)
    meta: dict = {}
    for f in feats:
        pr = f["properties"]
        if pr.get("kind") == "line":
            k = (pr.get("mode"), (pr.get("code") or "").upper())
            lines_by[k] += [[tuple(p) for p in part] for part in f["geometry"]["coordinates"]]
            meta.setdefault(k, {"id": pr.get("id"), "code": pr.get("code"), "mode": pr.get("mode"), "color": pr.get("color")})
    sts: dict = defaultdict(list)
    for f in feats:
        pr = f["properties"]
        if pr.get("kind") != "st":
            continue
        pos = (pr["lon0"], pr["lat0"]) if "lon0" in pr else tuple(f["geometry"]["coordinates"])
        try:
            ls = json.loads(pr.get("lines") or "[]")
        except ValueError:
            ls = []
        for l in ls:
            k = (l.get("mode"), (l.get("code") or "").upper())
            if k in lines_by:
                sts[k].append((pr.get("name") or "", pos))
    out = []
    for k, parts in lines_by.items():
        if not parts:
            continue
        xy = _xy(parts[0][0][1])
        far = []
        for name, pos in sts.get(k, []):
            d = _dist_to_parts(pos, parts, xy)
            if d > far_m:
                far.append({"name": name, "m": round(d)})
        back = 0
        for part in parts:
            q = [xy(p) for p in part]
            for a, b, c in zip(q, q[1:], q[2:]):
                u, v = (b[0] - a[0], b[1] - a[1]), (c[0] - b[0], c[1] - b[1])
                lu, lv = math.hypot(*u), math.hypot(*v)
                if lu >= 10 and lv >= 10 and (u[0] * v[0] + u[1] * v[1]) / (lu * lv) < math.cos(math.radians(165)):
                    back += 1
        ends = 0
        for i, part in enumerate(parts):
            for e in (part[0], part[-1]):
                if all(_dist_to_parts(e, [o], xy) > 30 for j, o in enumerate(parts) if j != i):
                    ends += 1
        score = 3 * len(far) + 2 * back + max(0, ends - 4)
        out.append({**meta[k], "far": sorted(far, key=lambda x: -x["m"])[:8], "far_n": len(far), "back": back, "ends": ends,
                    "parts": len(parts), "stations": len(sts.get(k, [])), "score": score})
    out.sort(key=lambda x: -x["score"])
    return out


def planche(pairs: list[tuple[dict, list, list, list]], cols: int = 4, size: int = 360) -> bytes:
    """Une planche PNG : pour chaque ligne signalée, l'avant (gris) et l'après (la couleur de la ligne), ses stations
    (cercles ; en rouge celles à plus de 30 m du tracé après). `pairs` : (ligne d'audit, morceaux avant, après, stations)."""
    from PIL import Image, ImageDraw
    rows = max(1, (len(pairs) + cols - 1) // cols)
    W, H = cols * size, rows * (size + 34)
    img = Image.new("RGB", (W, H), "white")
    dr = ImageDraw.Draw(img)
    for n, (info, before, after, stations) in enumerate(pairs):
        ox, oy = (n % cols) * size, (n // cols) * (size + 34)
        pts = [p for part in before + after for p in part] + [s for _, s in stations]
        if not pts:
            continue
        w, so, e, no = bbox(pts)
        k = math.cos(math.radians((so + no) / 2))
        span = max((e - w) * k, no - so, 1e-6)
        sc = (size - 30) / span

        def P(p):
            return (ox + 15 + (p[0] - w) * k * sc, oy + 34 + size - 15 - (p[1] - so) * sc - (size - 30 - (no - so) * sc) / 2)
        for part in before:
            dr.line([P(p) for p in part], fill=(205, 205, 210), width=7)
        col = info.get("color") or "#0055C8"
        for part in after:
            dr.line([P(p) for p in part], fill=col, width=3)
        bad = {f["name"] for f in info.get("far", [])}
        for name, s0 in stations:
            x, y = P(s0)
            dr.ellipse([x - 4, y - 4, x + 4, y + 4], outline=(220, 30, 30) if name in bad else (30, 30, 30), width=2)
        title = f"{info.get('mode')} {info.get('code')} · loin {info.get('far_n')} · retours {info.get('back')} · bouts {info.get('ends')}"
        dr.text((ox + 10, oy + 10), title, fill=(0, 0, 0))
        dr.rectangle([ox, oy, ox + size - 1, oy + size + 33], outline=(225, 225, 230))
    buf = io.BytesIO()
    img.save(buf, "PNG", optimize=True)
    return buf.getvalue()


def close_gaps(feats: list[dict], max_m: float = 150.0, max_angle: float = 55.0, touch_m: float = 3.0) -> int:
    """V12 (bug B5, « des tracés s'arrêtent puis reprennent », partout) : dans les données, un morceau de ligne s'arrête
    souvent quelques dizaines de mètres avant le morceau suivant de la MÊME ligne (au quai d'une station, à un
    embranchement, à la jonction de deux sources), ou bien au milieu d'un autre morceau. Chaque bout libre est prolongé
    jusqu'au point le plus proche d'un autre morceau de la même ligne (même mode, même numéro) s'il est à moins de
    `max_m` ET droit devant (moins de `max_angle` degrés de l'élan du morceau) : un vrai trou se referme, un vrai
    terminus (rien devant) ou deux voies côte à côte (le voisin est sur le côté, pas devant) ne bougent pas.
    Modifie les géométries sur place ; renvoie le nombre de trous refermés."""
    groups: dict = defaultdict(list)  # (mode, CODE) → les morceaux (listes de points, modifiables)
    for f in feats:
        pr = f.get("properties") or {}
        g = f.get("geometry") or {}
        if pr.get("kind") not in (None, "line") or g.get("type") not in ("LineString", "MultiLineString"):
            continue
        if g["type"] == "LineString":
            g["type"], g["coordinates"] = "MultiLineString", [g["coordinates"]]
        g["coordinates"] = [[list(p) for p in part] for part in g["coordinates"]]
        key = (pr.get("mode"), (pr.get("code") or pr.get("id") or "").upper())
        groups[key] += [part for part in g["coordinates"] if len(part) >= 2]
    cell = max_m
    fixed = 0
    for parts in groups.values():
        if len(parts) < 2:
            continue
        xy = _xy(parts[0][0][1])
        P = [[xy(p) for p in part] for part in parts]
        where: dict = defaultdict(list)  # carreau de `cell` m → (morceau, segment)
        for i, q in enumerate(P):
            for s, (a, b) in enumerate(zip(q, q[1:])):
                for cx in range(int(min(a[0], b[0]) // cell), int(max(a[0], b[0]) // cell) + 1):
                    for cy in range(int(min(a[1], b[1]) // cell), int(max(a[1], b[1]) // cell) + 1):
                        where[(cx, cy)].append((i, s))

        def nearest(pt, skip: int, need=None):
            """Le point d'un autre morceau le plus proche de `pt` (en mètres), éventuellement seulement droit devant."""
            cx, cy = int(pt[0] // cell), int(pt[1] // cell)
            best = (float("inf"), None, None)
            for j, s in {x for a in (-1, 0, 1) for b in (-1, 0, 1) for x in where.get((cx + a, cy + b), ())}:
                if j == skip:
                    continue
                (ax, ay), (bx, by) = P[j][s], P[j][s + 1]
                dx, dy = bx - ax, by - ay
                L2 = dx * dx + dy * dy
                t0 = 0.0 if not L2 else max(0.0, min(1.0, ((pt[0] - ax) * dx + (pt[1] - ay) * dy) / L2))
                # le point le plus proche ; et, s'il faut aller droit devant, aussi des points tout le long du segment
                # (une branche qui rejoint le tronc en biais le rejoint un peu plus loin, pas à angle droit)
                ts = [t0] if need is None else [t0] + [x / 16 for x in range(17)]
                for t in ts:
                    qx, qy = ax + t * dx, ay + t * dy
                    d = math.hypot(qx - pt[0], qy - pt[1])
                    if d >= best[0]:
                        continue
                    if need is not None and d > touch_m:
                        ux, uy = need
                        if ((qx - pt[0]) * ux + (qy - pt[1]) * uy) / d < math.cos(math.radians(max_angle)):
                            continue  # sur le côté ou derrière : pas un trou
                    best = (d, (j, s, t), (qx, qy))
            return best

        adds: list = []
        linked: set = set()
        for i, q in enumerate(P):
            for k in (0, -1):
                e = q[k]
                if (i, k) in linked or nearest(e, i)[0] <= touch_m:
                    continue  # ce bout touche déjà la ligne
                # la pointe d'un V (les deux sens d'une ligne qui se rejoignent au terminus, à quelques mètres) : relié au
                # bout le plus proche d'un autre morceau s'il est à moins de 20 m, quel que soit l'angle
                tip = min(((math.hypot(P[j][kk][0] - e[0], P[j][kk][1] - e[1]), j, kk) for j in range(len(P)) if j != i for kk in (0, -1)), default=None)
                if tip and tip[0] <= 20 and (tip[1], tip[2]) not in linked:
                    _, j, kk = tip
                    adds.append((i, k, list(parts[j][kk])))
                    linked.add((j, kk))
                    continue
                # l'élan du morceau par ce bout : depuis un point à 30 m (ou le plus loin possible) vers le bout
                # (un point À 30 m du bout, pris sur le trait — un morceau de 2 points peut faire 400 m)
                seq = q if k == 0 else q[::-1]
                inner, run = seq[1], 0.0
                for a, b in zip(seq, seq[1:]):
                    h = math.hypot(b[0] - a[0], b[1] - a[1])
                    if run + h >= 30 and h > 0:
                        f = (30 - run) / h
                        inner = (a[0] + f * (b[0] - a[0]), a[1] + f * (b[1] - a[1]))
                        break
                    run += h
                    inner = b
                vx, vy = e[0] - inner[0], e[1] - inner[1]
                n = math.hypot(vx, vy)
                if n < 1:
                    continue
                # deux voies côte à côte (le morceau longe déjà la ligne juste avant son bout) : on n'y touche pas
                if nearest(inner, i)[0] < 25:
                    continue
                d, at, pt = nearest(e, i, (vx / n, vy / n))
                if at is None or d > max_m:
                    continue
                j, s, t = at
                src = parts[j]
                adds.append((i, k, [src[s][0] + t * (src[s + 1][0] - src[s][0]), src[s][1] + t * (src[s + 1][1] - src[s][1])]))
                # arrivé tout près d'un bout de l'autre morceau : ce bout-là est relié du même coup (pas deux traits)
                for kk in (0, -1):
                    if math.hypot(P[j][kk][0] - pt[0], P[j][kk][1] - pt[1]) <= 5:
                        linked.add((j, kk))
        # appliqués à la fin (les numéros des segments restent justes pendant la recherche)
        for i, k, p in adds:
            if k == 0:
                parts[i].insert(0, p)
            else:
                parts[i].append(p)
            fixed += 1
    return fixed


def _merge_ahead(others: list, xy, b: tuple, d: tuple, lim: float) -> Optional[tuple]:
    """Le point du tronc où une branche presque parallèle le rejoint en biais : depuis le point du tronc le plus proche
    de `b` (le bout de la branche avant le crochet), on avance le long du tronc dans le sens `d` de deux fois l'écart
    (40 m au moins). None si le tronc est trop loin (plus de `lim`) ou part à l'opposé."""
    bx, by = b
    near = None  # (écart, morceau, segment, t)
    for o in others:
        P = [xy(p) for p in o]
        for k, ((sx, sy), (ex, ey)) in enumerate(zip(P, P[1:])):
            wx, wy = ex - sx, ey - sy
            L2 = wx * wx + wy * wy
            t = 0.0 if not L2 else max(0.0, min(1.0, ((bx - sx) * wx + (by - sy) * wy) / L2))
            dd = math.hypot(sx + t * wx - bx, sy + t * wy - by)
            if near is None or dd < near[0]:
                near = (dd, P, o, k, t)
    if near is None or near[0] > lim or near[0] < 1.0:
        return None
    gap, P, o, k, t = near
    (sx, sy), (ex, ey) = P[k], P[k + 1]
    fwd = (ex - sx) * d[0] + (ey - sy) * d[1] >= 0  # le tronc dans le sens de la branche
    want = max(40.0, 2.0 * gap)
    # on avance le long du tronc de `want` mètres à partir du point le plus proche
    cur = (sx + t * (ex - sx), sy + t * (ey - sy))
    idx = k + 1 if fwd else k
    left = want
    while 0 <= idx < len(P):
        nx, ny = P[idx]
        seg = math.hypot(nx - cur[0], ny - cur[1])
        if seg >= left:
            f = left / seg if seg else 0.0
            px, py = cur[0] + f * (nx - cur[0]), cur[1] + f * (ny - cur[1])
            # retour en degrés : par interpolation entre les deux sommets du tronc qui encadrent le point
            a, c = (o[idx - 1], o[idx]) if fwd else (o[idx + 1], o[idx])
            (ax, ay), (cx, cy) = xy(a), xy(c)
            L = math.hypot(cx - ax, cy - ay) or 1.0
            g = math.hypot(px - ax, py - ay) / L
            return (want, [a[0] + g * (c[0] - a[0]), a[1] + g * (c[1] - a[1])])
        left -= seg
        cur = (nx, ny)
        idx = idx + 1 if fwd else idx - 1
    return None


def fix_hooks(feats: list[dict], max_hook_m: float = 160.0, min_turn: float = 30.0, reach_m: float = 250.0) -> int:
    """V14 (carte, 20/12, « des petits ergots aux jonctions ») : là où une branche rejoint le tronc de sa ligne, les
    données (ou le comblement d'un trou) la raccrochent souvent par un petit bout de travers, presque à angle droit
    (Bécon-les-Bruyères sur la L, les deux bouts de la branche de Cergy du RER A à Nanterre). Ce dernier bout (moins de
    `max_hook_m`, qui tourne de plus de `min_turn` degrés) est remplacé par le prolongement de la branche, droit devant,
    jusqu'au tronc (à moins de `reach_m`, et de trois fois le crochet) : une jonction en Y, comme sur le terrain. Sans tronc droit devant, rien ne
    change. Renvoie le nombre de jonctions redressées."""
    groups: dict = defaultdict(list)
    for f in feats:
        pr = f.get("properties") or {}
        g = f.get("geometry") or {}
        if pr.get("kind") not in (None, "line") or g.get("type") != "MultiLineString":
            continue
        groups[(pr.get("mode"), (pr.get("code") or pr.get("id") or "").upper())].append(g)
    fixed = 0
    for gs in groups.values():
        parts = [part for g in gs for part in g["coordinates"] if len(part) >= 2]
        if len(parts) < 2:
            continue
        xy = _xy(parts[0][0][1])
        for i, part in enumerate(parts):
            for end in (-1, 0):
                if len(part) < 3:
                    break
                q = part if end == -1 else part[::-1]  # q[-1] : le bout qui touche
                others = [o for j, o in enumerate(parts) if j != i]
                if _dist_to_parts(q[-1], others, xy) > 5.0:
                    continue  # un bout libre (terminus) : pas une jonction
                ex0, ey0 = xy(q[-1])
                if any(math.hypot(ex0 - x, ey0 - y) <= 5.0 for o in others for x, y in (xy(o[0]), xy(o[-1]))):
                    continue  # un nœud où se rejoignent plusieurs bouts : le bouger en décrocherait un autre
                (ax, ay), (bx, by), (cx, cy) = xy(q[-3]), xy(q[-2]), xy(q[-1])
                ux, uy, vx, vy = bx - ax, by - ay, cx - bx, cy - by
                nu, nv = math.hypot(ux, uy), math.hypot(vx, vy)
                if nu < 1.0 or nv < 1.0 or nv > max_hook_m:
                    continue
                turn = math.degrees(math.acos(max(-1.0, min(1.0, (ux * vx + uy * vy) / nu / nv))))
                if turn < min_turn:
                    continue
                dx, dy = ux / nu, uy / nu  # l'élan de la branche avant le crochet
                lim = min(reach_m, max(150.0, 3.0 * nv))  # pas un long trait presque parallèle au tronc
                best = None
                for o in others:
                    P = [xy(p) for p in o]
                    for (sx, sy), (ex, ey), a, b in zip(P, P[1:], o, o[1:]):
                        wx, wy = ex - sx, ey - sy
                        den = dx * wy - dy * wx
                        if abs(den) < 1e-9:
                            continue
                        t = ((sx - bx) * wy - (sy - by) * wx) / den   # le long de l'élan, depuis q[-2]
                        u = ((sx - bx) * dy - (sy - by) * dx) / den   # le long du segment du tronc
                        if 0.0 < t <= lim and 0.0 <= u <= 1.0 and (best is None or t < best[0]):
                            best = (t, [a[0] + u * (b[0] - a[0]), a[1] + u * (b[1] - a[1])])
                if best is None:
                    # V14 (21/12) : la branche longe le tronc (presque parallèle), droit devant ne le croise pas : elle
                    # le rejoint en biais, un peu plus loin sur le tronc dans son sens de marche (deux fois l'écart,
                    # 40 m au moins), au lieu du petit bout de travers
                    best = _merge_ahead(others, xy, (bx, by), (dx, dy), lim)
                if best is None:
                    continue
                q[-1] = [round(best[1][0], 6), round(best[1][1], 6)]
                if end == 0:
                    part[:] = q[::-1]
                fixed += 1
        # les géométries pointent vers les mêmes listes : rien à recopier
    return fixed


GL_GREY = "#5C5F66"


def fix_colors(feats: list[dict]) -> int:
    """V14 (CARTE-02, 21/12 : « pourquoi y a-t-il des tracés en blanc ? ») : une ligne publiée presque blanche (les
    grandes lignes TGV et Intercités de plusieurs réseaux de région) devient grise, visible sur le fond de carte clair."""
    n = 0
    for f in feats:
        pr = f.get("properties") or {}
        c = (pr.get("color") or "").lstrip("#")
        if pr.get("kind") not in (None, "line") or len(c) != 6:
            continue
        try:
            r, g, b = (int(c[i:i + 2], 16) for i in (0, 2, 4))
        except ValueError:
            continue
        if 0.299 * r + 0.587 * g + 0.114 * b > 225:
            pr["color"] = GL_GREY
            pr["text_color"] = "#FFFFFF"
            n += 1
    return n


RAIL_JUMP_M = 400.0      # un segment plus long que ça est un « saut » d'une gare à l'autre (pas une vraie voie)
RAIL_SNAP_M = 300.0      # le saut s'accroche à une voie connue à moins de ça de ses deux bouts (une gare peut être à 250 m des voies d'OSM)
RAIL_DETOUR = 1.6        # et le chemin par la voie ne fait pas plus de 1,6 fois le saut


def rail_match(feats: list[dict]) -> int:
    """V14 (CARTE-03, 21/12, photo de Lyon : trois traits bleus presque parallèles vers Gorge de Loup) : le fichier SNCF
    n'a pas de tracés ; une ligne de train sans voie connue est tirée tout droit d'une gare à l'autre, chacune à sa façon,
    et trois TER qui partagent la même voie font trois traits côte à côte. Ici, chaque « saut » tout droit d'une ligne de
    train (un segment de plus de 400 m) est remplacé, quand c'est possible, par le chemin le plus court sur les voies déjà
    connues des autres lignes de train (celles recalées sur OpenStreetMap, aux points serrés) : toutes les lignes d'une
    même voie suivent alors le même trait. Un saut sans voie proche (moins de 300 m de ses deux bouts) ou dont le chemin
    ferait un détour (plus de 1,6 fois sa longueur) reste tel quel. Renvoie le nombre de sauts remplacés."""
    import heapq

    trains = [f for f in feats if (f.get("properties") or {}).get("kind") in (None, "line")
              and (f.get("properties") or {}).get("mode") == "train"
              and (f.get("geometry") or {}).get("type") in ("LineString", "MultiLineString")]
    if not trains:
        return 0
    lat0 = next(c[1] for f in trains for part in _parts_of(f) for c in part)
    xy = _xy(lat0)
    # le réseau des voies connues : les segments courts de toutes les lignes de train
    key = lambda p: (round(p[0], 5), round(p[1], 5))  # noqa: E731
    adj: dict = defaultdict(dict)
    pos: dict = {}
    for f in trains:
        for part in _parts_of(f):
            for a, b in zip(part, part[1:]):
                (ax, ay), (bx, by) = xy(a), xy(b)
                d = math.hypot(bx - ax, by - ay)
                if 0 < d <= RAIL_JUMP_M:
                    ka, kb = key(a), key(b)
                    pos[ka], pos[kb] = (ax, ay, a), (bx, by, b)
                    adj[ka][kb] = min(d, adj[ka].get(kb, 1e18))
                    adj[kb][ka] = adj[ka][kb]
    if not pos:
        return 0
    # les nœuds proches (moins de 20 m, deux lignes sur la même voie) sont reliés : un seul réseau
    cell = 0.0004
    grid: dict = defaultdict(list)
    for k, (x, y, _) in pos.items():
        grid[(int(k[0] / cell), int(k[1] / cell))].append(k)
    for k, (x, y, _) in pos.items():
        cx, cy = int(k[0] / cell), int(k[1] / cell)
        for dx in (-1, 0, 1):
            for dy in (-1, 0, 1):
                for k2 in grid.get((cx + dx, cy + dy), ()):
                    if k2 != k:
                        x2, y2, _ = pos[k2]
                        d = math.hypot(x2 - x, y2 - y)
                        if d <= 20 and k2 not in adj[k]:
                            adj[k][k2] = adj[k2][k] = d

    # V14 (CARTE-03, 2e moyen) : sans voie connue (les tram-trains de l'Ouest lyonnais), les sauts eux-mêmes forment un
    # réseau de gare à gare ; un train qui ne s'arrête pas partout passe alors par les gares de celui qui s'y arrête,
    # quand c'est presque sur son chemin (moins de 12 % plus long) : les trois TER de Gorge de Loup suivent le même trait
    adj2: dict = defaultdict(dict)
    for f in trains:
        for part in _parts_of(f):
            for a, b in zip(part, part[1:]):
                ka, kb = key(a), key(b)
                if ka == kb:
                    continue
                (ax, ay), (bx, by) = xy(a), xy(b)
                d = math.hypot(bx - ax, by - ay)
                pos.setdefault(ka, (ax, ay, a))
                pos.setdefault(kb, (bx, by, b))
                adj2[ka][kb] = adj2[kb][ka] = min(d, adj2[ka].get(kb, 1e18))

    def via_stations(a, b, d):
        ka, kb = key(a), key(b)
        dist = {ka: 0.0}
        prev: dict = {}
        h = [(0.0, ka)]
        while h:
            dd, k = heapq.heappop(h)
            if k == kb:
                out = [k]
                while out[-1] in prev:
                    out.append(prev[out[-1]])
                return out[::-1] if len(out) > 2 else None
            if dd > dist.get(k, 1e18):
                continue
            for n, w in adj2[k].items():
                if (k == ka and n == kb) or (k == kb and n == ka):
                    continue  # pas le saut lui-même
                nd = dd + w
                if nd <= 1.12 * d and nd < dist.get(n, 1e18):
                    dist[n], prev[n] = nd, k
                    heapq.heappush(h, (nd, n))
        return None

    def nearest(p):
        x, y = xy(p)
        cx, cy = int(p[0] / cell), int(p[1] / cell)
        r = int(RAIL_SNAP_M / 30) + 1  # une case ≈ 30 à 45 m
        best = None
        for dx in range(-r, r + 1):
            for dy in range(-r, r + 1):
                for k in grid.get((cx + dx, cy + dy), ()):
                    d = math.hypot(pos[k][0] - x, pos[k][1] - y)
                    if d <= RAIL_SNAP_M and (best is None or d < best[0]):
                        best = (d, k)
        return best

    def path(k1, k2, limit):
        dist = {k1: 0.0}
        prev: dict = {}
        h = [(0.0, k1)]
        while h:
            d, k = heapq.heappop(h)
            if k == k2:
                out = [k]
                while out[-1] in prev:
                    out.append(prev[out[-1]])
                return out[::-1]
            if d > dist.get(k, 1e18) or d > limit:
                continue
            for n, w in adj[k].items():
                nd = d + w
                if nd < dist.get(n, 1e18) and nd <= limit:
                    dist[n], prev[n] = nd, k
                    heapq.heappush(h, (nd, n))
        return None

    done = 0
    for f in trains:
        g = f["geometry"]
        parts = _parts_of(f)
        new_parts = []
        for part in parts:
            # les gares d'un saut recalé ne sont pas gardées comme points du tracé (elles sont à côté de la voie : un
            # petit ergot sinon) ; elles reviennent seulement aux bouts du morceau, ou là où un saut n'a pas pu l'être
            out: list = []
            matched_prev = False
            n = len(part)
            for i in range(n - 1):
                a, b = part[i], part[i + 1]
                (ax, ay), (bx, by) = xy(a), xy(b)
                d = math.hypot(bx - ax, by - ay)
                ks = None
                if d > RAIL_JUMP_M:
                    na, nb = nearest(a), nearest(b)
                    if na and nb and na[1] != nb[1]:
                        ks = path(na[1], nb[1], RAIL_DETOUR * d)
                if not ks and d > RAIL_JUMP_M:
                    vs = via_stations(a, b, d)
                    if vs:
                        if not out:
                            out.append(a)
                        out += [list(pos[k][2]) for k in vs[1:]]
                        done += 1
                        matched_prev = False
                        continue
                if ks:
                    if i == 0:
                        out.append(a)
                    out += [list(pos[k][2]) for k in ks]
                    done += 1
                    matched_prev = True
                else:
                    if not out or (matched_prev and out[-1] != a):
                        out.append(a)
                    out.append(b)
                    matched_prev = False
            if matched_prev:
                out.append(part[-1])
            new_parts.append(out if len(out) >= 2 else part)
        if g["type"] == "LineString":
            g["coordinates"] = new_parts[0]
        else:
            g["coordinates"] = new_parts
    return done


def rail_snap_sparse(feats: list[dict], tol_m: float = 130.0) -> int:
    """V14 (CARTE-03, 3e moyen) : une ligne de train aux points espacés (tirée de gare en gare, sans vraie voie) qui longe à
    moins de 130 m une ligne de train aux points serrés (recalée sur les voies d'OpenStreetMap) est posée dessus, point par
    point (tous les 50 m) : à Gorge de Loup, les TER vers Lozanne, Brignais et Sain-Bel suivent la vraie voie jusqu'à
    Tassin au lieu de trois traits côte à côte. Renvoie le nombre de points déplacés."""
    trains = [f for f in feats if (f.get("properties") or {}).get("kind") in (None, "line")
              and (f.get("properties") or {}).get("mode") == "train"
              and (f.get("geometry") or {}).get("type") in ("LineString", "MultiLineString")]
    if not trains:
        return 0
    lat0 = next(c[1] for f in trains for part in _parts_of(f) for c in part)
    xy = _xy(lat0)
    kx = math.cos(math.radians(lat0)) * 111320.0

    def med_seg(part):
        L = sorted(math.hypot(*(lambda a, b: (b[0] - a[0], b[1] - a[1]))(xy(a), xy(b))) for a, b in zip(part, part[1:]))
        return L[len(L) // 2] if L else 0.0

    # morceau par morceau (une même ligne peut avoir un morceau recalé et un autre tiré de gare en gare)
    dense_parts = [part for f in trains for part in _parts_of(f) if len(part) >= 2 and med_seg(part) <= 120]
    if not dense_parts:
        return 0
    cell = 0.002
    grid: dict = defaultdict(list)
    for part in dense_parts:
        if True:
            P = [xy(p) for p in part]
            for i, ((ax, ay), (bx, by)) in enumerate(zip(P, P[1:])):
                for gx in range(int(min(part[i][0], part[i + 1][0]) / cell), int(max(part[i][0], part[i + 1][0]) / cell) + 1):
                    for gy in range(int(min(part[i][1], part[i + 1][1]) / cell), int(max(part[i][1], part[i + 1][1]) / cell) + 1):
                        grid[(gx, gy)].append((ax, ay, bx, by))

    def snap(p):
        x, y = xy(p)
        cx, cy = int(p[0] / cell), int(p[1] / cell)
        best = None
        for dx in (-1, 0, 1):
            for dy in (-1, 0, 1):
                for ax, ay, bx, by in grid.get((cx + dx, cy + dy), ()):
                    wx, wy = bx - ax, by - ay
                    L2 = wx * wx + wy * wy
                    t = 0.0 if not L2 else max(0.0, min(1.0, ((x - ax) * wx + (y - ay) * wy) / L2))
                    qx, qy = ax + t * wx, ay + t * wy
                    d = math.hypot(qx - x, qy - y)
                    if d <= tol_m and (best is None or d < best[0]):
                        best = (d, qx, qy)
        if best is None:
            return None
        return [round(best[1] / kx, 6), round(best[2] / 110540.0, 6)]

    moved = 0
    for f in trains:
        g = f["geometry"]
        out_parts = []
        for part in _parts_of(f):
            if len(part) < 2 or med_seg(part) <= 150:
                out_parts.append(part)
                continue
            dens = [part[0]]
            for a, b in zip(part, part[1:]):
                (ax, ay), (bx, by) = xy(a), xy(b)
                n = max(1, int(math.hypot(bx - ax, by - ay) // 50))
                dens += [[a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n] for k in range(1, n)] + [b]
            new = []
            for i, p in enumerate(dens):
                q = snap(p) if 0 < i < len(dens) - 1 else None  # les deux bouts (les terminus) restent
                if q:
                    moved += 1
                new.append(q or p)
            out_parts.append(simplify(new, 4.0) if len(new) > 2 else new)
        if g["type"] == "LineString":
            g["coordinates"] = out_parts[0]
        else:
            g["coordinates"] = out_parts
    return moved


def rail_drop_parallel(feats: list[dict], near_m: float = 300.0, share: float = 0.8) -> int:
    """V14 (CARTE-03, 4e moyen, photo de Lyon : deux traits bleus du même TER à 300 m l'un de l'autre, deux variantes de
    la ligne tirées de gare en gare) : parmi les morceaux de train sans vraie voie (points espacés), de la même couleur, un
    morceau dont 80 % du trajet longe à moins de 300 m un morceau plus long n'est plus dessiné : un seul trait par
    couloir. Les morceaux recalés sur les voies ne sont jamais retirés. Renvoie le nombre de morceaux retirés."""
    trains = [f for f in feats if (f.get("properties") or {}).get("kind") in (None, "line")
              and (f.get("properties") or {}).get("mode") == "train"
              and (f.get("geometry") or {}).get("type") in ("LineString", "MultiLineString")]
    if not trains:
        return 0
    lat0 = next(c[1] for f in trains for part in _parts_of(f) for c in part)
    xy = _xy(lat0)

    def med_seg(part):
        L = sorted(math.hypot(*(lambda a, b: (b[0] - a[0], b[1] - a[1]))(xy(a), xy(b))) for a, b in zip(part, part[1:]))
        return L[len(L) // 2] if L else 0.0

    def dense_pts(part, step=100.0):
        out = []
        for a, b in zip(part, part[1:]):
            (ax, ay), (bx, by) = xy(a), xy(b)
            n = max(1, int(math.hypot(bx - ax, by - ay) // step))
            out += [(ax + (bx - ax) * k / n, ay + (by - ay) * k / n) for k in range(n)]
        out.append(xy(part[-1]))
        return out

    items = []  # (couleur, longueur, points, feature, index du morceau)
    for f in trains:
        for i, part in enumerate(_parts_of(f)):
            if len(part) >= 2 and med_seg(part) > 150:
                pts = dense_pts(part)
                items.append(((f["properties"].get("color") or "").upper(), _len_m(part, xy), pts, f, i))
    items.sort(key=lambda t: -t[1])
    kept: dict = defaultdict(list)  # couleur → grilles des morceaux gardés
    drop: dict = defaultdict(set)
    cell = 200.0
    for color, ln, pts, f, i in items:
        grids = kept[color]
        close = 0
        for x, y in pts:
            cx, cy = int(x // cell), int(y // cell)
            if any(any(math.hypot(x - qx, y - qy) <= near_m for dx in (-2, -1, 0, 1, 2) for dy in (-2, -1, 0, 1, 2)
                       for qx, qy in g.get((cx + dx, cy + dy), ())) for g in grids):
                close += 1
        if grids and close >= share * len(pts):
            drop[id(f)].add(i)
            continue
        g: dict = defaultdict(list)
        for x, y in pts:
            g[(int(x // cell), int(y // cell))].append((x, y))
        grids.append(g)
    n = 0
    for f in trains:
        if id(f) in drop:
            parts = [p for k, p in enumerate(_parts_of(f)) if k not in drop[id(f)]]
            n += len(drop[id(f)])
            if not parts:
                parts = [_parts_of(f)[0][:1] * 2]  # un trait vide (le morceau était entièrement en double)
            if f["geometry"]["type"] == "LineString":
                f["geometry"] = {"type": "MultiLineString", "coordinates": parts}
            else:
                f["geometry"]["coordinates"] = parts
    return n


def _parts_of(f: dict) -> list:
    g = f["geometry"]
    return [g["coordinates"]] if g["type"] == "LineString" else g["coordinates"]


def count_gaps(feats: list[dict], max_m: float = 150.0, max_angle: float = 55.0) -> int:
    """Combien de trous `close_gaps` refermerait (pour le relevé avant / après), sans rien changer."""
    return close_gaps(json.loads(json.dumps(feats)), max_m, max_angle)
