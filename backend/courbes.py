"""V14 (MAP-13, 22/12, Malo : « à Paris on voit que des angles », maquettes 1 et 3 choisies) : de beaux tracés en Île-de-France.

1. Le métro suit ses vraies voies (OpenStreetMap, un point tous les 10 à 30 m) et non le fichier officiel, qui n'a qu'un
   point tous les 50 m environ. Le RER, les trains et les trams gardent le fichier officiel (jonctions plus propres).
2. Chaque ligne est redessinée d'un seul geste : la courbe la plus proche de ses voies qui ne tourne jamais trop serré.
   Une branche quitte le tronc en le longeant, sans angle.
3. Quand des métros et des RER partagent le même couloir, ils sont dessinés côte à côte : ils prennent le même milieu, et
   chaque morceau porte « off », son décalage en largeurs de trait, que le téléphone applique à tous les zooms.

Seulement pour la fabrication des tuiles (backend/build_tiles.py, sur GitHub) : numpy et scipy ne sont pas sur le serveur.
"""
import json
import math
from collections import defaultdict

import numpy as np
from scipy.ndimage import gaussian_filter1d, uniform_filter1d
from scipy.sparse import csc_matrix, diags
from scipy.sparse.linalg import spsolve
from scipy.spatial import cKDTree

KX, KY = 111320 * math.cos(math.radians(48.85)), 110540.0
STEP = 10.0                                                      # un point tous les 10 m pendant le calcul
RADIUS = {"metro": 150.0, "tram": 50.0, "rer": 280.0, "train": 280.0}  # rayon visé des virages, en mètres
RADIUS_MIN = {"metro": 70.0, "tram": 30.0, "rer": 150.0, "train": 150.0}  # là où le rayon visé s'écarterait trop des voies
FAR_M = 22.0                                                     # écart au-delà duquel on préfère un virage plus serré
SIDE_NEAR_M, SIDE_MIN_M = 38.0, 350.0                            # même couloir : à moins de 38 m, sur au moins 350 m
DETOUR_M, DETOUR_NEAR_M = 3000.0, 170.0                          # un train qui quitte un RER et y revient sans s'en éloigner
SIDE_MODES = ("metro", "rer")


def at(lat: float = 48.85) -> None:
    """V14 lot 10 (VILLE-04) : les mètres d'une autre ville (un degré de longitude fait 73 km à Paris, 103 km à Hong Kong)."""
    global KX
    KX = 111320 * math.cos(math.radians(lat))


def to_xy(part) -> np.ndarray:
    a = np.asarray([(p[0], p[1]) for p in part], float)
    return a * (KX, KY)


def to_ll(p) -> list:
    return [[round(x / KX, 6), round(y / KY, 6)] for x, y in p]


def length(p) -> float:
    return float(np.hypot(*np.diff(p, axis=0).T).sum()) if len(p) > 1 else 0.0


def resample(p, step: float = STEP) -> np.ndarray:
    p = np.asarray(p, float)
    d = np.hypot(*np.diff(p, axis=0).T)
    p = p[np.r_[True, d > 0.01]]
    if len(p) < 2:
        return p
    t = np.r_[0, np.cumsum(np.hypot(*np.diff(p, axis=0).T))]
    u = np.linspace(0, t[-1], max(2, int(round(t[-1] / step)) + 1))
    return np.c_[np.interp(u, t, p[:, 0]), np.interp(u, t, p[:, 1])]


def tangents(p) -> np.ndarray:
    t = np.gradient(p, axis=0)
    return t / np.maximum(1e-9, np.hypot(*t.T))[:, None]


def curvature(p) -> np.ndarray:
    a = np.diff(p, axis=0)
    th = np.unwrap(np.arctan2(a[:, 1], a[:, 0]))
    return np.abs(np.diff(th)) / np.maximum(1e-6, np.hypot(*a[1:].T))


def smooth(p, radius: float, radius_min: float, lam: float = 400.0) -> np.ndarray:
    """La courbe la plus proche de `p` qui ne tourne pas plus serré que `radius` (ou `radius_min` là où elle s'écarterait
    de plus de FAR_M). Les deux bouts restent en place."""
    q = resample(p)
    n = len(q)
    if n < 6:
        return q
    d2 = diags([1.0, -2.0, 1.0], [0, 1, 2], shape=(n - 2, n))
    d3 = diags([-1.0, 3.0, -3.0, 1.0], [0, 1, 2, 3], shape=(n - 3, n))
    pen, w = np.full(n - 2, float(lam)), np.ones(n)
    w[[0, -1]] = 1e7
    best = q
    for _ in range(16):
        a = csc_matrix(diags(w) + d2.T @ diags(pen) @ d2 + d3.T @ d3 * lam * 2)
        best = np.c_[spsolve(a, w * q[:, 0]), spsolve(a, w * q[:, 1])]
        off = uniform_filter1d(np.hypot(*(best - q).T), 25)[1:-1] > FAR_M
        bad = curvature(best) > 1 / np.where(off, radius_min, radius)
        if not bad.any():
            break
        pen[np.convolve(bad, np.ones(13), "same") > 0] *= 2.2
    return best


def thin(p, tol: float = 0.12) -> np.ndarray:
    """Les points inutiles des lignes droites retirés (moins de 12 cm d'écart : on ne voit
    aucune facette, même de tout près)."""
    p = np.asarray(p)
    keep = np.zeros(len(p), bool)
    keep[[0, -1]] = True
    todo = [(0, len(p) - 1)]
    while todo:
        a, b = todo.pop()
        if b - a < 2:
            continue
        v, w = p[b] - p[a], p[a + 1:b] - p[a]
        ln = math.hypot(*v)
        d = np.abs(v[0] * w[:, 1] - v[1] * w[:, 0]) / ln if ln > 0.01 else np.hypot(*w.T)
        i = int(d.argmax())
        if d[i] > tol:
            keep[a + 1 + i] = True
            todo += [(a, a + 1 + i), (a + 1 + i, b)]
    return p[keep]


def join(parts, eps: float = 25.0) -> list:
    """Les morceaux bout à bout recollés ; à une fourche, celui qui continue le plus droit."""
    parts = [np.asarray(p, float) for p in parts if len(p) > 1]

    def ahead(a, b):
        u, v = a[-1] - a[max(-len(a), -4)], b[min(len(b) - 1, 3)] - b[0]
        return float(np.dot(u, v) / (np.hypot(*u) * np.hypot(*v) + 1e-9))

    while True:
        best = None
        for i in range(len(parts)):
            for j in range(i + 1, len(parts)):
                for a in (parts[i], parts[i][::-1]):
                    for b in (parts[j], parts[j][::-1]):
                        if np.hypot(*(a[-1] - b[0])) < eps:
                            c = ahead(a, b)
                            if c > 0.3 and (best is None or c > best[0]):
                                best = (c, i, j, np.r_[a, b[1:]])
        if not best:
            return parts
        parts = [p for k, p in enumerate(parts) if k not in best[1:3]] + [best[3]]


# ---------------------------------------------------------------------- le métro sur ses vraies voies
def osm_metro(code: str, osm: dict, official: list) -> list:
    """Les vraies voies d'une ligne de métro parisienne (un seul sens, et ses branches), ou [] si OpenStreetMap ne la
    couvre pas bien : toute la ligne officielle doit passer à moins de 150 m de ces voies, et l'inverse."""
    ref = {"3B": "3bis", "7B": "7bis"}.get(code.upper(), code.lower())
    off = np.vstack([resample(p, 20) for p in official])
    t_off = cKDTree(off)
    ways, runs = osm.get("ways") or {}, []
    for r in osm.get("routes") or []:
        if r.get("t") != "subway" or str(r.get("ref") or "").lower().replace(" ", "") != ref:
            continue
        w = [to_xy(x) for x in (ways.get(str(i)) for i in r.get("w") or []) if x and len(x) > 1]
        if not w or np.median(t_off.query(np.vstack(w))[0]) > 150:
            continue  # la même lettre dans une autre ville
        runs.append(sorted(join(w, 8), key=length, reverse=True))
    if not runs:
        return []
    runs.sort(key=lambda p: -length(p[0]))
    out = [resample(runs[0][0], 5)]
    for run in runs:
        for q in run:
            q = resample(q, 5)
            far = cKDTree(np.vstack(out)).query(q)[0] > 28
            i = 0
            while i < len(q):
                if not far[i]:
                    i += 1
                    continue
                j = i
                while j < len(q) and far[j]:
                    j += 1
                s = q[max(0, i - 3):min(len(q), j + 3)]
                # une branche ou une boucle s'éloigne vraiment ; l'autre sens de la même ligne reste à côté
                if (j - i) * 5 > 350 and cKDTree(np.vstack(out)).query(s)[0].max() > 200:
                    out.append(s)
                i = j
    # les voies de garage après un terminus (jusqu'à 1 km derrière La Défense et Saint-Denis Pleyel) : pas dessinées
    for n, q in enumerate(out):
        ok = np.flatnonzero(t_off.query(q)[0] < 60)
        out[n] = q[ok[0]:ok[-1] + 1] if len(ok) else q[:0]
    out = [q for q in out if len(q) > 1]
    if not out:
        return []
    # un terminus que les voies n'atteignent pas tout à fait : le bout de la ligne officielle les prolonge
    for e in [x for q in join(official) for x in (q[0], q[-1])]:
        if cKDTree(np.vstack(out)).query(e)[0] < 25:
            continue
        ends = [(float(np.hypot(*(q[k] - e))), n, k) for n, q in enumerate(out) for k in (0, -1)]
        d, n, k = min(ends)
        if d < 250:
            q = out[n]
            u = q[-1] - q[-12] if k else q[0] - q[11]
            if len(q) > 12 and np.dot(u, e - q[k]) > 0.5 * np.hypot(*u) * d:  # droit devant, pas sur le côté
                out[n] = np.r_[q, [e]] if k else np.r_[[e], q]
    got = np.vstack(out)
    if np.percentile(cKDTree(got).query(off)[0], 99) > 150 or np.percentile(t_off.query(got)[0], 99) > 150:
        return []
    return out


def branches(parts: list) -> list:
    """Le tronc d'abord ; chaque branche accrochée est prolongée de 300 m le long du tronc, dans le sens où elle le rejoint :
    lissée ainsi, elle s'en détache en le longeant. Renvoie [(points, pour chaque bout (rang du tronc, points ajoutés) ou
    None)]."""
    parts = sorted((resample(p) for p in parts), key=length, reverse=True)
    out: list = []
    for p in parts:
        ext: list = [None, None]
        if out and len(p) > 6:
            for side in (0, 1):
                q = p[::-1] if side == 0 else p  # le bout regardé est le dernier point
                best = None
                for n, (r, _) in enumerate(out):
                    d = np.hypot(*(r - q[-1]).T)
                    i = int(d.argmin())
                    if d[i] < 60 and (best is None or d[i] < best[0]):
                        best = (d[i], r, i, n)
                if best:
                    _, r, i, n = best
                    u = q[-1] - q[max(-len(q), -8)]
                    fwd, back = r[i + 1:i + 31], r[max(0, i - 30):i][::-1]
                    gain = [float(np.dot(u, x[min(7, len(x) - 1)] - r[i])) if len(x) > 5 else -1.0 for x in (fwd, back)]
                    x = fwd if gain[0] >= gain[1] else back
                    if max(gain) > 0:
                        q = np.r_[q, x]
                        ext[side] = (n, len(x))
                    else:
                        q = np.r_[q, r[i:i + 1]]
                        ext[side] = (n, 1)
                p = q[::-1] if side == 0 else q
        out.append((p, tuple(ext)))
    return out


def curve_line(parts: list, mode: str) -> list:
    """Une ligne entière (tronc et branches) redessinée en courbes, en mètres."""
    out: list = []
    for p, ext in branches(join(parts)):
        c = smooth(p, RADIUS[mode], RADIUS_MIN[mode])
        for side in (0, 1):  # le prolongement se fond dans le tronc : aucun jour entre les deux
            if ext[side]:
                q = c[::-1] if side == 0 else c
                k, n = ext[side]
                ref = resample(out[k], 3)
                m = min(len(q) - 1, n + 6)
                i = cKDTree(ref).query(q[-m:])[1]
                w = np.clip(np.linspace(0, 1.6, m), 0, 1)
                w = (w * w * (3 - 2 * w))[:, None]
                q[-m:] = (1 - w) * q[-m:] + w * ref[i]
        out.append(c)
    return out


def curve_features(feats: list, osm: dict) -> dict:
    """Les lignes d'Île-de-France d'une carte de ville, redessinées sur place. Renvoie un relevé."""
    n = {"lignes": 0, "voies": 0, "gardees": []}
    for f in feats:
        pr = f.get("properties") or {}
        if pr.get("kind") != "line" or "IDFM" not in str(pr.get("id")) or pr.get("mode") not in ("metro", "rer", "tram"):
            continue
        g = f["geometry"]
        parts = [to_xy(p) for p in ([g["coordinates"]] if g["type"] == "LineString" else g["coordinates"]) if len(p) > 1]
        if not parts:
            continue
        src = osm_metro(str(pr.get("code") or ""), osm, parts) if pr["mode"] == "metro" and osm else []
        n["voies"] += bool(src)
        if pr["mode"] == "metro" and not src:
            n["gardees"].append(pr.get("code"))
        out = [to_ll(thin(c)) for c in curve_line(src or parts, pr["mode"])]
        f["geometry"] = {"type": "MultiLineString", "coordinates": [p for p in out if len(p) > 1]}
        n["lignes"] += 1
    return n


def trim_ends(parts: list, stops: np.ndarray, near_m: float = 90.0, keep_m: float = 25.0) -> list:
    """Les voies de garage et d'arrière-gare après un terminus (North Point, Colosseo) : pas dessinées. Un bout libre est
    coupé juste après la dernière station de la ligne ; un bout qui touche un autre morceau de la ligne ne bouge pas."""
    parts = [resample(p) for p in parts if len(p) > 1]
    if not len(stops):
        return parts
    trees = [cKDTree(p) for p in parts]
    ts = cKDTree(stops)
    out = []
    for i, p in enumerate(parts):
        a, b = 0, len(p)
        near = np.flatnonzero(ts.query(p)[0] < near_m)
        for side in (0, -1):
            if any(trees[j].query(p[side])[0] < 30 for j in range(len(parts)) if j != i) or np.hypot(*(p[0] - p[-1])) < 60:
                continue
            if not len(near):
                continue
            # le point le plus près de la station du bout, et quelques mètres de plus
            k = near[0] if side == 0 else near[-1]
            s = stops[ts.query(p[k])[1]]
            k = int(np.hypot(*(p - s).T).argmin())
            if side == 0:
                a = max(0, k - int(keep_m / STEP))
            else:
                b = min(len(p), k + 1 + int(keep_m / STEP))
        if b - a > 2:
            out.append(p[a:b])
    return out


def curve_city(feats: list, net: str) -> tuple[dict, dict]:
    """V14 lot 10 (VILLE-04, Malo : « que les tracés soient aussi bien que ce qu'on a fait en Île-de-France ») : le métro et le
    tram d'une autre ville, déjà posés sur leurs vraies voies (lines.refine_osm), redessinés de la même façon : courbes
    d'un seul geste, lignes de couleurs différentes côte à côte, correspondances sur leurs lignes. Modifie `feats` ; renvoie
    ({identifiant de la ligne: [(points, décalage)]}, un relevé)."""
    mine = [f for f in feats if (f.get("properties") or {}).get("kind") == "line" and str(f["properties"].get("id")).startswith(f"gtfs:{net}:")
            and f["properties"].get("mode") in ("metro", "tram")]
    if not mine:
        return {}, {}
    ys = [p[1] for f in mine for c in f["geometry"]["coordinates"] for p in (c if f["geometry"]["type"] == "MultiLineString" else [c])]
    at(sorted(ys)[len(ys) // 2])
    try:
        lines, group, at_line = [], {}, defaultdict(list)
        for f in feats:
            pr = f.get("properties") or {}
            if pr.get("kind") == "st":
                c = f["geometry"]["coordinates"]
                for x in json.loads(pr.get("lines") or "[]"):
                    at_line[x.get("id")].append((pr.get("lon0", c[0]), pr.get("lat0", c[1])))
        for f in mine:
            g, pr = f["geometry"], f["properties"]
            parts = [to_xy(c) for c in ([g["coordinates"]] if g["type"] == "LineString" else g["coordinates"]) if len(c) > 1]
            parts = trim_ends(join(parts), to_xy(at_line[pr["id"]]) if at_line[pr["id"]] else np.zeros((0, 2)))
            if parts:
                lines.append((pr["id"], pr["mode"], [c for c in curve_line(parts, pr["mode"]) if len(c) > 1]))
                group[pr["id"]] = f"{pr['mode']} {(pr.get('color') or '').upper()}"
        pieces: dict = defaultdict(list)
        for k, c, off in side_by_side(lines, ("metro", "tram"), group):
            if length(c) > 5:
                pieces[k].append((c, off))
        for f in mine:
            got = pieces.get(f["properties"]["id"])
            if got:
                f["geometry"] = {"type": "MultiLineString", "coordinates": [to_ll(c) for c, _ in got]}
        sts = [f for f in feats if (f.get("properties") or {}).get("kind") == "st" and f"gtfs:{net}:" in str(f["properties"].get("lines"))]
        import lines as L
        L.snap_stations(mine + sts)  # chaque station sur sa ligne redessinée ; les correspondances, là où leurs lignes se croisent
        hubs = place_hubs({k: [c for c, _ in v] for k, v in pieces.items()}, sts)
        out = {k: [(to_ll(c), off) for c, off in v] for k, v in pieces.items()}
        return out, {"lignes": len(lines), "morceaux": sum(map(len, out.values())), "côte à côte": sum(1 for v in out.values() for _, o in v if o), "correspondances": hubs}
    finally:
        at()


# ---------------------------------------------------------------------- côte à côte
def side_by_side(lines: list, modes: tuple = SIDE_MODES, group: dict | None = None) -> list:
    """`group` (V14 lot 10) : clé → groupe ; deux lignes du même groupe (même couleur : le B et le B1 de Rome, tous les trams
    de Turin) restent sur le même trait. `lines` : [(clé, mode, morceaux en mètres)]. Renvoie [(clé, points, off)] : les morceaux à dessiner ; `off` est le
    décalage vers la droite du sens du tracé, en largeurs de trait (0 : seule dans son couloir)."""
    names = [k for k, m, parts in lines if m in modes for p in parts if len(p) > 1]
    segs = [((group or {}).get(k, k), resample(p)) for k, m, parts in lines if m in modes for p in parts if len(p) > 1]
    out = [(k, thin(p), 0.0) for k, m, parts in lines if m not in modes for p in parts if len(p) > 1]
    trees = [cKDTree(p) for _, p in segs]
    tang = [tangents(p) for _, p in segs]
    need = int(SIDE_MIN_M / STEP)
    members: dict = {}
    side: dict = defaultdict(float)   # (clé a, clé b) → b est à droite de a (> 0) ou à gauche là où elles se séparent
    vote: dict = defaultdict(float)   # (i, j) → même sens de dessin (> 0) ou sens contraires
    for i, (k, p) in enumerate(segs):
        lo, hi = p.min(0) - 60, p.max(0) + 60
        for j, (k2, q) in enumerate(segs):
            if k2 == k or (q.max(0) < lo).any() or (q.min(0) > hi).any():
                continue
            d, ii = trees[j].query(p)
            cos = (tang[j][ii] * tang[i]).sum(1)
            m = uniform_filter1d(((d < SIDE_NEAR_M) & (np.abs(cos) > 0.93)).astype(float), 25) > 0.5
            edges = np.flatnonzero(np.diff(np.r_[0, m.astype(int), 0]))
            for a, b in zip(edges[::2], edges[1::2]):
                if b - a < need:
                    m[a:b] = False
                    continue
                vote[(i, j)] += float(np.sign(cos[a:b]).sum())
                for t in [x for x in (a - 12, a - 25, b + 12, b + 25) if 0 <= x < len(p)]:
                    v = q[ii[t]] - p[t]
                    if 15 < np.hypot(*v) < 400:
                        side[(i, j)] += float(np.sign(tang[i][t][1] * v[0] - tang[i][t][0] * v[1]))
            if m.any():
                members[(i, j)] = (m, ii)
    # le même sens de dessin pour toutes les lignes d'un couloir, en partant des plus longs parcours communs
    flip, corridor = [1] * len(segs), list(range(len(segs)))
    for (i, j), v in sorted(vote.items(), key=lambda x: -abs(x[1])):
        if corridor[i] == corridor[j]:
            continue
        s = flip[i] * flip[j] * (1 if v > 0 else -1)
        gi, gj = corridor[i], corridor[j]
        for x in range(len(segs)):
            if corridor[x] == gj:
                corridor[x], flip[x] = gi, flip[x] * s
    right: dict = defaultdict(float)
    for (i, j), v in side.items():  # b à droite de a = a à gauche de b : un seul avis par couple de lignes
        right[(segs[i][0], segs[j][0])] += v * flip[i]
        right[(segs[j][0], segs[i][0])] -= v * flip[i]
    for i, (k, p) in enumerate(segs):
        near = {j: members[(i, j)] for j in range(len(segs)) if (i, j) in members}
        if not near:
            out.append((names[i], thin(p), 0.0))
            continue
        n = len(p)
        mid, off = p.copy(), np.zeros(n)
        for t in range(n):
            by = {}
            for j, (m, ii) in near.items():
                if m[t]:
                    c = segs[j][1][ii[t]]
                    if segs[j][0] not in by or np.hypot(*(c - p[t])) < np.hypot(*(by[segs[j][0]] - p[t])):
                        by[segs[j][0]] = c
            if not by:
                continue
            keys = [k, *by]
            # à gauche d'abord : la place de chacune, la même quel que soit celui qui regarde
            order = sorted(keys, key=lambda a: (-sum(np.sign(right[(a, b)]) for b in keys if b != a), str(a)))
            off[t] = order.index(k) - (len(order) - 1) / 2
            mid[t] = np.mean([p[t], *by.values()], axis=0)
        shift = gaussian_filter1d(mid - p, 9, axis=0)
        c = p + shift
        c = smooth(c, 110.0, 70.0, 40.0)
        off = np.round(gaussian_filter1d(off * flip[i], 7) * 8) / 8  # il se décale en douceur, par huitièmes de trait
        cut = [0, *(np.flatnonzero(np.diff(off)) + 1), n]
        for a, b in zip(cut, cut[1:]):
            piece = c[a:min(n, b + 1)]
            if len(piece) > 1:
                out.append((names[i], thin(piece), float(off[a])))
    return out


def place_hubs(lines: dict, stations: list, max_m: float = 350.0) -> int:
    """V14 (MAP-14, photo de Malo du 22/12 : le rond de Saint-Michel au milieu de la Seine) : une correspondance est dessinée
    SUR une de ses lignes, de préférence là où elles se croisent, et non au milieu du vide entre elles. `lines` : identifiant
    de la ligne → ses morceaux en mètres. Renvoie le nombre de stations placées."""
    pts = {k: np.vstack([resample(p, 5) for p in v if len(p) > 1]) for k, v in lines.items() if v}
    trees = {k: cKDTree(v) for k, v in pts.items()}
    n = 0
    for f in stations:
        pr = f["properties"]
        ids = {str(x.get("id")) for x in json.loads(pr.get("lines") or "[]")} & set(trees)
        if len(ids) < 2:
            continue
        c = f["geometry"]["coordinates"]
        q = to_xy([[pr.get("lon0", c[0]), pr.get("lat0", c[1])]])[0]
        near = [k for k in sorted(ids) if trees[k].query(q)[0] <= max_m]
        if len(near) < 2:
            continue
        cand = np.vstack([pts[k][trees[k].query_ball_point(q, max_m)] for k in near])
        # la somme des écarts à ses lignes (nulle à leur croisement), sans trop s'éloigner de la vraie place
        cost = sum(trees[k].query(cand)[0] for k in near) + 0.6 * np.hypot(*(cand - q).T)
        pr.setdefault("lon0", c[0])
        pr.setdefault("lat0", c[1])
        f["geometry"]["coordinates"] = to_ll([cand[int(cost.argmin())]])[0]
        n += 1
    return n


_RER: dict = {}


def under_rer(parts: list, rer: list, near_m: float = 30.0, loose: bool = False) -> list:
    """Un train sur les mêmes voies qu'un RER passe exactement dessous (avant : un filet gris dépassait le long du RER C).
    `parts` : ses morceaux en degrés ; `rer` : les tracés des RER en mètres ; `loose` : une grande ligne ou un TER
    sans couleur à lui, dont un bout qui finit sur le RER part aussi. Ailleurs, rien ne bouge."""
    if _RER.get("of") is not rer:  # le même réseau pour des centaines de trains : préparé une seule fois
        pts = [resample(p, 5) for p in rer if len(p) > 1]
        _RER.update(of=rer, ref=np.vstack(pts), tan=np.vstack([tangents(p) for p in pts]))
        _RER["tree"] = cKDTree(_RER["ref"])
    ref, tan, tree = _RER["ref"], _RER["tan"], _RER["tree"]
    lo, hi, out = ref.min(0) - 100, ref.max(0) + 100, []
    for part in parts:
        p = to_xy(part)
        if len(p) < 2 or (p.max(0) < lo).any() or (p.min(0) > hi).any():
            out.append(part)
            continue
        q = resample(p)
        d, i = tree.query(q)
        on = (d < near_m) & (np.abs((tan[i] * tangents(q)).sum(1)) > 0.93) if len(q) > 2 else np.zeros(len(q), bool)
        if on.sum() < 15 and not (loose and d.max() < DETOUR_NEAR_M):
            out.append(part)
            continue
        w = gaussian_filter1d((uniform_filter1d(on.astype(float), 9) > 0.5).astype(float), 4)[:, None]
        w = np.where(d[:, None] < near_m * 2, w, 0)
        q = (1 - w) * q + w * ref[i]
        # un détour qui quitte le RER et y revient sans s'en éloigner (voies de raccordement que ces trains ne prennent pas :
        # des traits gris emmêlés dans la Seine, à Kennedy) : pas dessiné
        cut = np.zeros(len(q), bool)
        edges = np.flatnonzero(np.diff(np.r_[1, (w[:, 0] > 0.97).astype(int), 1]))
        for a, b in zip(edges[::2], edges[1::2]):
            ends = loose and (a > 0 or d[0] < near_m) and (b < len(q) or d[-1] < near_m)
            if ((a > 0 and b < len(q)) or ends) and (b - a) * STEP < DETOUR_M and d[a:b].max() < DETOUR_NEAR_M:
                cut[a:b] = True
        if not cut.any():
            out.append(to_ll(thin(q)))
            continue
        edges = np.flatnonzero(np.diff(np.r_[0, (~cut).astype(int), 0]))
        out += [to_ll(thin(q[a:b])) for a, b in zip(edges[::2], edges[1::2]) if b - a > 1]
    return out


def alone(parts: list, others: list, near_m: float = 250.0, min_m: float = 1500.0) -> tuple:
    """Ce qui reste d'une ligne là où aucune autre ne passe (à plus de `near_m`), par bouts d'au moins `min_m`.
    Renvoie (morceaux en degrés, km au départ, km gardés)."""
    tree = cKDTree(np.vstack([resample(p, 50) for p in others if len(p) > 1]))
    out, a0, a1 = [], 0.0, 0.0
    for part in parts:
        p = to_xy(part)
        if len(p) < 2:
            continue
        a0 += length(p)
        q = resample(p, 25)
        far = tree.query(q)[0] > near_m
        edges = np.flatnonzero(np.diff(np.r_[0, far.astype(int), 0]))
        for a, b in zip(edges[::2], edges[1::2]):
            if (b - a) * 25 >= min_m:
                c = q[max(0, a - 12):b + 12]
                a1 += length(c)
                out.append(to_ll(thin(c, 1.0)))
    return out, a0 / 1000, a1 / 1000
