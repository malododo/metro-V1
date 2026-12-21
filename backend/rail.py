"""V14 (CARTE-04, 21/12, Malo : « il faut régler les tracés pour toute la France ») : chaque train sur les vrais rails.

Le fichier d'horaires de la SNCF n'a aucun tracé : une ligne de train était tirée tout droit d'une gare à l'autre, puis
recollée tant bien que mal sur les voies d'une autre ligne. Ici, on part du dessin officiel des lignes du réseau ferré
national (SNCF Réseau, « formes des lignes du RFN », licence ODbL, 9 Mo, précision d'une dizaine de mètres), réduit aux
lignes en service (MNEMO = EXPLOITE), et on cherche le chemin de chaque train sur ces rails, de gare en gare. Toutes les
lignes d'une même voie suivent alors exactement le même trait.

Fonctions pures (sans réseau) : tests/test_v14_rails.py. Utilisé par build_tiles.py quand le fichier est là ; sans lui,
ou là où il n'y a pas de rails SNCF à côté (Corse, Chemins de fer de Provence, étranger), le tracé d'avant reste.
"""
from __future__ import annotations

import gzip
import heapq
import json
import math
from collections import defaultdict
from typing import Iterable, Optional

KX, KY = 111320.0 * math.cos(math.radians(46.6)), 110540.0  # la France entière dans un seul repère (écart ≤ 9 % aux bords)
STEP = 60.0          # un nœud tous les 60 m au plus
JOIN_M = 150.0       # le bout d'une ligne se raccorde à la ligne voisine à moins de ça
SWAP_M = 25.0        # deux lignes qui se touchent : on peut passer de l'une à l'autre…
SWAP_COST = 400.0    # … mais seulement si ça évite un vrai détour (deux lignes qui se croisent ne sont pas un aiguillage)
SNAP_M = 450.0       # une gare est à moins de ça de ses rails
SNAP_DENSE_M = 120.0  # un point d'un tracé déjà fidèle : beaucoup plus près
DETOUR, DETOUR_M = 2.0, 1500.0  # le chemin par les rails fait au plus 2 fois la ligne droite, plus 1,5 km (Metz – Jarny : 1,9)
SHORT_M = 8000.0     # deux gares voisines que le fichier ne relie pas (Douai – Somain, Nantes – Rezé) : un petit trait droit
SPUR_M = 1200.0      # un aller-retour plus court que ça (un quai en cul-de-sac) n'est pas dessiné


GONE = ("FERME D", "FERME DT", "FERME MV", "DEC V", "DEC NV", "RETRANCHE", "PROJET")  # plus de rails (ou pas encore)
SPARE = 3.0          # une voie neutralisée ou de service compte triple : prise seulement s'il n'y a rien d'autre
FAR_SNAP_M = 1300.0  # une gare sans rails à moins de 450 m (Marne-la-Vallée – Chessy, à 1 km du dessin de la ligne)
GAP_M = 500.0        # un bout de ligne qui s'arrête à moins de ça de la suite (le fichier a des trous)


def weight(pr: dict) -> float:
    """1 : ligne en service (ou le fichier ne le dit pas) ; 3 : voie qui existe sans être en service ; 0 : disparue."""
    for k, v in (pr or {}).items():
        if k.lower() in ("mnemo", "statut", "libelle_statut"):
            v = str(v).strip().upper()
            return 1.0 if v.startswith("EXPLOIT") else 0.0 if v in GONE else SPARE
    return 1.0


class Part(list):
    """Un morceau de ligne, avec son poids."""
    w = 1.0


def load(path: str) -> list[list[list[float]]]:
    """Les morceaux de lignes du fichier qui existent encore (GeoJSON, compressé ou non)."""
    raw = open(path, "rb").read()
    d = json.loads(gzip.decompress(raw) if raw[:2] == b"\x1f\x8b" else raw)
    out = []
    for f in d.get("features", []):
        g = f.get("geometry") or {}
        w = weight(f.get("properties") or {})
        if not w:
            continue
        parts = [g["coordinates"]] if g.get("type") == "LineString" else g.get("coordinates") or [] if g.get("type") == "MultiLineString" else []
        for p in parts:
            if len(p) >= 2:
                q = Part([c[0], c[1]] for c in p)
                q.w = w
                out.append(q)
    return out


def xy(p) -> tuple[float, float]:
    return p[0] * KX, p[1] * KY


def dist(a, b) -> float:
    return math.hypot((a[0] - b[0]) * KX, (a[1] - b[1]) * KY)


class Rails:
    """Le réseau : des nœuds serrés, et des arêtes longues entre les aiguillages (pour chercher vite)."""

    def __init__(self, parts: Iterable[list]):
        self.pts: list = []
        self.of: list[int] = []   # nœud → morceau
        adj: list[dict] = []
        ends = []
        self.w: list[float] = []
        for n, part in enumerate(parts):
            w = getattr(part, "w", 1.0)
            self.w.append(w)
            prev = None
            for i, p in enumerate(part):
                if prev is not None and p == part[i - 1]:
                    continue
                row = [p]
                if prev is not None:
                    a = part[i - 1]
                    k = max(1, math.ceil(dist(a, p) / STEP))
                    row = [[a[0] + (p[0] - a[0]) * j / k, a[1] + (p[1] - a[1]) * j / k] for j in range(1, k)] + [p]
                for q in row:
                    m = len(self.pts)
                    self.pts.append(q)
                    self.of.append(n)
                    adj.append({})
                    if prev is None:
                        ends.append(m)
                    else:
                        adj[prev][m] = adj[m][prev] = w * dist(self.pts[prev], q)
                    prev = m
            if prev is not None:
                ends.append(prev)
        self.adj = adj
        self.cell = 150.0
        self.grid: dict = defaultdict(list)
        for m, p in enumerate(self.pts):
            x, y = xy(p)
            self.grid[(int(x // self.cell), int(y // self.cell))].append(m)
        for m in ends:
            best: dict = {}
            for d, k in self.around(self.pts[m], JOIN_M):
                if self.of[k] != self.of[m] and (self.of[k] not in best or d < best[self.of[k]][0]):
                    best[self.of[k]] = (d, k)
            # un trou du fichier (la suite commence à quelques centaines de mètres) : refermé, mais ce raccord coûte cher,
            # il ne sert que s'il évite un vrai détour
            for d, k in self.around(self.pts[m], GAP_M):
                o = self.of[k]
                if o != self.of[m] and (o not in best or 3 * d + 600 < best[o][0]):
                    best[o] = (3 * d + 600, k) if d > JOIN_M else best.get(o, (d, k))
            for d, k in best.values():
                adj[m][k] = adj[k][m] = min(d, adj[m].get(k, 1e18))
        for m, p in enumerate(self.pts):
            if m % 3 == 0:  # un nœud sur trois suffit (tous les 180 m)
                for d, k in self.around(p, SWAP_M):
                    if self.of[k] != self.of[m] and k not in adj[m]:
                        adj[m][k] = adj[k][m] = d + SWAP_COST
        self._contract()

    def around(self, p, r: float) -> list[tuple[float, int]]:
        x, y = xy(p)
        n = int(r // self.cell) + 1
        cx, cy = int(x // self.cell), int(y // self.cell)
        out = []
        for i in range(cx - n, cx + n + 1):
            for j in range(cy - n, cy + n + 1):
                for m in self.grid.get((i, j), ()):
                    qx, qy = xy(self.pts[m])
                    d = math.hypot(qx - x, qy - y)
                    if d <= r:
                        out.append((d, m))
        return out

    def _contract(self) -> None:
        """Les nœuds à deux voisins sont repliés dans des arêtes d'aiguillage à aiguillage."""
        adj = self.adj
        hub = [len(a) != 2 for a in adj]
        self.where: list = [None] * len(adj)  # nœud → (arête, distance depuis le début)
        self.edges: list = []                 # (début, fin, longueur, nœuds)
        self.out: dict = defaultdict(list)    # aiguillage → [(arête, autre bout, longueur)]

        def walk(s, n):
            seq, d = [s, n], adj[s][n]
            at = [0.0, d]
            while not hub[seq[-1]] and seq[-1] != s:
                a, b = adj[seq[-1]]
                nx = b if a == seq[-2] else a
                d += adj[seq[-1]][nx]
                seq.append(nx)
                at.append(d)
            e = len(self.edges)
            self.edges.append((seq[0], seq[-1], d, seq))
            for m, v in zip(seq[1:-1], at[1:-1]):
                self.where[m] = (e, v)
            self.out[seq[0]].append((e, seq[-1], d))
            self.out[seq[-1]].append((e, seq[0], d))
        done = set()
        for m in range(len(adj)):
            if hub[m]:
                for n in adj[m]:
                    if (hub[n] and (n, m) in done) or (not hub[n] and self.where[n]):
                        continue
                    done.add((m, n))
                    walk(m, n)
        for m in range(len(adj)):  # une boucle sans aiguillage
            if not hub[m] and self.where[m] is None and adj[m]:
                hub[m] = True
                walk(m, next(iter(adj[m])))

    def _exits(self, m: int) -> list[tuple[int, float]]:
        if self.where[m] is None:
            return [(m, 0.0)]
        e, v = self.where[m]
        a, b, L, _ = self.edges[e]
        return [(a, v), (b, L - v)]

    def reach(self, m: int, limit: float) -> tuple[dict, dict]:
        """Les aiguillages à moins de `limit` du nœud : distance, et par où on y est venu."""
        d0: dict = {}
        prev: dict = {}
        h = []
        for k, d in self._exits(m):
            if d < d0.get(k, 1e18):
                d0[k] = d
                prev[k] = None
                h.append((d, k))
        heapq.heapify(h)
        while h:
            d, k = heapq.heappop(h)
            if d > d0[k]:
                continue
            for e, n, L in self.out[k]:
                v = d + L
                if v <= limit and v < d0.get(n, 1e18):
                    d0[n], prev[n] = v, (k, e)
                    heapq.heappush(h, (v, n))
        return d0, prev

    def length(self, m: int, n: int, r: tuple[dict, dict]) -> tuple[float, Optional[int]]:
        """La distance de m à n par les rails (r = reach(m)), et le dernier aiguillage (None : même arête)."""
        best = (1e18, None)
        if self.where[m] and self.where[n] and self.where[m][0] == self.where[n][0]:
            best = (abs(self.where[m][1] - self.where[n][1]), None)
        for k, d in self._exits(n):
            if k in r[0] and r[0][k] + d < best[0]:
                best = (r[0][k] + d, k)
        return best

    def path(self, m: int, n: int, r: tuple[dict, dict], last: Optional[int]) -> list[int]:
        """Les nœuds de m à n."""
        def part(e, a, b):  # le bout d'arête entre deux nœuds de sa suite
            seq = self.edges[e][3]
            i, j = seq.index(a), len(seq) - 1 - seq[::-1].index(b)
            return seq[i:j + 1] if i <= j else seq[j:i + 1][::-1]
        if last is None:
            return part(self.where[m][0], m, n) if m != n else [m]
        hops = []
        k = last
        while r[1][k] is not None:
            p, e = r[1][k]
            hops.append((e, p, k))
            k = p
        out = [m] if k == m else self._to_hub(m, k)
        for e, a, b in reversed(hops):
            seq = self.edges[e][3]
            out += (seq if seq[0] == a and seq[-1] == b else seq[::-1])[1:]
        return out + ([] if last == n else self._to_hub(n, last)[::-1][1:])

    def _to_hub(self, m: int, k: int) -> list[int]:
        e, v = self.where[m]
        a, b, L, seq = self.edges[e]
        i = seq.index(m, 1)
        if k == a and (k != b or v <= L - v):
            return seq[:i + 1][::-1]
        return seq[i:]


def _median_step(part) -> float:
    s = sorted(dist(a, b) for a, b in zip(part, part[1:]))
    return s[len(s) // 2] if s else 0.0


def _waypoints(part) -> tuple[list, float]:
    """Les points par où le train passe : ses gares (tracé tiré de gare en gare), ou un point tous les 1,5 km environ d'un
    tracé déjà fidèle."""
    if _median_step(part) > 200:
        return part, SNAP_M
    out, run = [part[0]], 0.0
    for a, b in zip(part, part[1:]):
        run += dist(a, b)
        if run >= 1500:
            out.append(b)
            run = 0.0
    if out[-1] != part[-1]:
        out.append(part[-1])
    return out, SNAP_DENSE_M


def follow(rails: Rails, part: list, memo: dict) -> list[tuple[bool, list]]:
    """Le tracé d'un morceau de ligne sur les rails : [(sur les rails ?, nœuds ou points)…]. Là où les rails ne mènent pas
    d'un point au suivant, le tracé d'avant reste."""
    pts, r = _waypoints(part)
    dense = r == SNAP_DENSE_M

    def around(p, r):
        best: dict = {}
        for d, m in rails.around(p, r):
            o = rails.of[m]
            v = d + (150 if rails.w[o] > 1 else 0)
            if o not in best or v < best[o][0]:
                best[o] = (v, m)
        return sorted(best.values())[:5]
    cands = [around(p, r) for p in pts]
    if not dense:
        cands = [c or around(p, FAR_SNAP_M) for c, p in zip(cands, pts)]
        # un arrêt de car ou une gare étrangère au milieu de la ligne : le train passe d'une vraie gare à la suivante
        ok = [i for i, c in enumerate(cands) if c]
        if len(ok) >= 2:
            pts, cands = [pts[i] for i in ok], [cands[i] for i in ok]
    # le meilleur choix de rails pour l'ensemble des gares (Viterbi) : près des quais, et un chemin court entre elles
    cost: list[dict] = []
    back: list[dict] = []
    for i, cs in enumerate(cands):
        cost.append({})
        back.append({})
        for d, m in cs:
            here = 3.0 * d
            best = None
            if i and cost[i - 1]:
                line = dist(pts[i - 1], pts[i])
                lim = DETOUR * line + DETOUR_M
                for m0, c0 in cost[i - 1].items():
                    k = (m0, int(lim // 5000))
                    if k not in memo:
                        memo[k] = rails.reach(m0, (k[1] + 1) * 5000.0)
                    L, _ = rails.length(m0, m, memo[k])
                    if L <= lim and (best is None or c0 + L < best[0]):
                        best = (c0 + L, m0)
            if best:
                cost[i][m], back[i][m] = best[0] + here, best[1]
            elif not (i and cost[i - 1]):
                cost[i][m], back[i][m] = here, None
        if i and cost[i - 1] and not cost[i]:  # les rails ne mènent pas ici : on repart de zéro à cette gare
            for d, m in cs:
                cost[i][m], back[i][m] = 3.0 * d, None
    pick: list = [None] * len(pts)
    i = len(pts) - 1
    while i >= 0:
        if not cost[i]:
            i -= 1
            continue
        m = min(cost[i], key=cost[i].get)
        while True:
            pick[i] = m
            m0 = back[i][m]
            i -= 1
            if m0 is None:
                break
            m = m0
    out: list = []
    j = 0  # avancement dans le tracé d'origine (tracé déjà fidèle)
    for i in range(1, len(pts)):
        a, b = pick[i - 1], pick[i]
        raw = [pts[i - 1], pts[i]]
        if dense:
            k = part.index(pts[i], j + 1) if pts[i] in part[j + 1:] else len(part) - 1
            raw = part[j:k + 1]
            j = k
        if a is not None and b is not None and back[i].get(b) == a:
            k = (a, int((DETOUR * dist(pts[i - 1], pts[i]) + DETOUR_M) // 5000))
            L, last = rails.length(a, b, memo[k])
            out.append((True, rails.path(a, b, memo[k], last)))
        else:
            out.append((False, raw))
    return out


def _no_spurs(nodes: list[int], pts: list) -> list[int]:
    """Sans les petits allers-retours sur la même voie (un quai à côté du passage)."""
    out: list[int] = []
    for m in nodes:
        if out and out[-1] == m:
            continue
        if len(out) >= 2 and out[-2] == m:
            out.pop()  # on revient d'où on vient : l'aller s'efface pas à pas
            continue
        out.append(m)
    return out


def lay(feats: list[dict], parts: list[list], simplify=None) -> dict:
    """Pose toutes les lignes de train sur les rails (modifie les tracés). Chaque voie n'est dessinée qu'une fois par
    ligne. Renvoie le relevé."""
    rails = Rails(parts)
    memo: dict = {}  # les recherches déjà faites (vidé ligne par ligne quand il grossit)
    stat = {"lignes": 0, "recalees": 0, "km_rails": 0.0, "km_restes": 0.0, "km_enleves": 0.0}
    for f in feats:
        pr, g = f["properties"], f["geometry"]
        if pr.get("mode") != "train" or "IDFM" in str(pr.get("id")):
            continue  # Île-de-France : ses tracés officiels sont déjà justes (validés le 20/12)
        stat["lignes"] += 1
        if len(memo) > 1500:
            memo.clear()
        old = [g["coordinates"]] if g["type"] == "LineString" else g["coordinates"]
        seen: set = set()
        new: list = []
        raws: list = []
        hit = False
        for part in sorted((p for p in old if len(p) >= 2), key=len, reverse=True):
            # des suites continues sur les rails, coupées là où le tracé d'avant reste
            runs: list = []
            for on, seq in follow(rails, part, memo):
                if on and runs and runs[-1][0]:
                    runs[-1][1].extend(seq[1:] if runs[-1][1][-1] == seq[0] else seq)
                elif not on and runs and not runs[-1][0]:
                    runs[-1][1].extend(seq[1:])
                else:
                    runs.append([on, list(seq)])
            for on, seq in runs:
                if not on:
                    raws.append(seq)
                    continue
                hit = True
                seq = _trim(seq, rails)
                cur: list = []
                for a, b in zip(seq, seq[1:]):
                    k = (a, b) if a < b else (b, a)
                    if k in seen:
                        if len(cur) >= 2:
                            new.append(cur)
                        cur = []
                        continue
                    seen.add(k)
                    if not cur:
                        cur = [a]
                    cur.append(b)
                if len(cur) >= 2:
                    new.append(cur)
        if not hit:
            continue
        stat["recalees"] += 1
        lines = [[rails.pts[m] for m in s] for s in new]
        stat["km_rails"] += sum(dist(a, b) for s in lines for a, b in zip(s, s[1:])) / 1000
        keep = []
        for s in raws:  # un reste tout droit d'une gare à l'autre (l'étranger, un car) n'est plus dessiné ; un vrai tracé, si
            if _median_step(s) > 200:
                for a, b in zip(s, s[1:]):
                    d = dist(a, b)
                    if d <= SHORT_M and rails.around(a, SNAP_M) and rails.around(b, SNAP_M):
                        k = (tuple(a), tuple(b)) if tuple(a) < tuple(b) else (tuple(b), tuple(a))
                        if k not in seen:
                            seen.add(k)
                            keep.append([a, b])
                            stat["km_restes"] += d / 1000
                    else:
                        stat["km_enleves"] += d / 1000
                continue
            keep.append(s)
            stat["km_restes"] += sum(dist(a, b) for a, b in zip(s, s[1:])) / 1000
        lines += keep
        if simplify:
            lines = [simplify([tuple(p) for p in s], 3.0) for s in lines]
        f["geometry"] = {"type": "MultiLineString", "coordinates": [[[round(p[0], 6), round(p[1], 6)] for p in s] for s in lines]}
        pr["rails"] = 1
    return {k: round(v) for k, v in stat.items()}


def _trim(seq: list[int], rails: Rails) -> list[int]:
    """Enlève les allers-retours courts ; un vrai demi-tour (une gare en cul-de-sac au bout de plusieurs km) reste."""
    out = _no_spurs(seq, rails.pts)
    if len(out) == len(seq):
        return out
    # les demi-tours enlevés sont-ils tous courts ?
    base = set(zip(out, out[1:])) | set(zip(out[1:], out))
    lost = {tuple(sorted(e)) for e in zip(seq, seq[1:]) if e not in base and e[0] != e[1]}
    L = sum(dist(rails.pts[a], rails.pts[b]) for a, b in lost)
    return out if L <= SPUR_M else seq


def drop_ghosts(stations: list[dict], parts: list[list], near_m: float = 700.0, new: Iterable[str] = ()) -> list[dict]:
    """Les « gares » de cars de remplacement (« Écully Arrêt TCL Demi-Lune », « Lyon-Saint-Paul Quai de Bondy ») : une gare
    à plus de 100 m des rails, à côté d'une autre gare de la même ligne qui, elle, y est : pas dessinée. `new` : les gares ajoutées par le fichier national ; à plus
    de 500 m des rails, ce sont des arrêts de cars ou l'étranger : pas ajoutées."""
    new = set(new)
    grid: dict = defaultdict(list)
    for p in parts:
        for a, b in zip(p, p[1:]):
            k = max(1, math.ceil(dist(a, b) / 40))
            for j in range(k):
                q = (a[0] + (b[0] - a[0]) * j / k, a[1] + (b[1] - a[1]) * j / k)
                x, y = xy(q)
                grid[(int(x // 200), int(y // 200))].append((x, y))

    def off(p):
        x, y = xy(p)
        cx, cy = int(x // 200), int(y // 200)
        return min((math.hypot(x - a, y - b) for i in range(-3, 4) for j in range(-3, 4) for a, b in grid.get((cx + i, cy + j), ())), default=1e9)

    items = []
    for f in stations:
        pr = f.get("properties") or {}
        if pr.get("kind") != "st" or pr.get("modes") != "train" or "IDFM" in str(pr.get("lines")):
            continue
        try:
            ids = {x.get("id") for x in json.loads(pr.get("lines") or "[]")}
        except ValueError:
            continue
        p = (pr["lon0"], pr["lat0"]) if "lon0" in pr else f["geometry"]["coordinates"]
        items.append((f, p, ids, off(p)))
    cells: dict = defaultdict(list)
    for it in items:
        x, y = xy(it[1])
        cells[(int(x // near_m), int(y // near_m))].append(it)
    ghosts = set()
    for f, p, ids, d in items:
        if d <= 100:
            continue
        if d > 500 and f["properties"].get("id") in new or "Gare Routière" in str(f["properties"].get("name")) and f["properties"].get("id") in new:
            ghosts.add(id(f))
            continue
        x, y = xy(p)
        cx, cy = int(x // near_m), int(y // near_m)
        if any(o is not f and d2 <= 100 and ids & ids2 and dist(p, q) <= near_m
               for i in (-1, 0, 1) for j in (-1, 0, 1) for o, q, ids2, d2 in cells.get((cx + i, cy + j), ())):
            ghosts.add(id(f))
    return [f for f in stations if id(f) not in ghosts]


# ---------------------------------------------------------------- toutes les lignes SNCF du pays
def national(zip_path: str, net: str, share: float = 0.97) -> tuple[list[dict], list[dict]]:
    """Toutes les lignes de train du fichier SNCF (TER, Intercités, TGV), et leurs gares. Avant, la carte ne connaissait que
    les 32 villes à métro ou tram et leurs environs : en Normandie ou en Champagne, des gares sans aucune ligne. Le tracé
    donné ici est la suite des gares de chaque sorte de course ; `lay` le pose ensuite sur les rails. Les courses rares
    (détours de travaux) sont laissées de côté : on garde celles qui font 97 % des trains de la ligne."""
    import zipfile
    from collections import Counter

    from gtfs import ROUTE_MODES, _rows, hex_color, tidy_name
    z = zipfile.ZipFile(zip_path)

    def rows(name):
        it = _rows(z, name)
        ix = {h: i for i, h in enumerate(next(it, []))}
        for r in it:
            yield lambda k, d="", r=r: r[ix[k]] if k in ix and ix[k] < len(r) else d
    routes = {}
    for g in rows("routes.txt"):
        if ROUTE_MODES.get(g("route_type", "3")) == "train":
            code = (g("route_short_name") or g("route_long_name")[:6]).strip()[:6]
            routes[g("route_id")] = {"id": f"gtfs:{net}:{g('route_id')}", "code": code, "mode": "train",
                                     "color": hex_color(g("route_color"), "#6E6E73"), "text_color": hex_color(g("route_text_color"), "#FFFFFF")}
    of_trip = {g("trip_id"): g("route_id") for g in rows("trips.txt") if g("route_id") in routes}
    stop, area = {}, {}
    for g in rows("stops.txt"):
        try:
            p = (tidy_name(g("stop_name")), [round(float(g("stop_lon")), 6), round(float(g("stop_lat")), 6)])
        except ValueError:
            continue
        if g("location_type") == "1":
            area[g("stop_id")] = p
        else:
            stop[g("stop_id")] = (g("parent_station"), p)
    seqs: dict = defaultdict(list)
    for g in rows("stop_times.txt"):
        if g("trip_id") in of_trip and g("stop_id") in stop:
            seqs[g("trip_id")].append((int(g("stop_sequence") or 0), stop[g("stop_id")][0] or g("stop_id")))
    where = lambda s: area.get(s) or stop[s][1]  # noqa: E731
    kinds: dict = defaultdict(Counter)
    for t, s in seqs.items():
        s = tuple(k for _, k in sorted(s))
        s = tuple(k for i, k in enumerate(s) if i == 0 or k != s[i - 1])
        if len(s) >= 2:
            kinds[of_trip[t]][min(s, s[::-1])] += 1
    feats, served = [], defaultdict(dict)
    for rid, cnt in kinds.items():
        total, got = sum(cnt.values()), 0
        keep, pairs = [], set()
        for s, n in cnt.most_common():
            if got >= share * total:
                break
            got += n
            for k in s:
                served[k][rid] = 1
            new = {tuple(sorted(e)) for e in zip(s, s[1:])}
            if new - pairs:
                pairs |= new
                keep.append([where(k)[1] for k in s])
        pr = routes[rid]
        feats.append({"type": "Feature", "properties": {"kind": "line", **pr, "rank": 1}, "geometry": {"type": "MultiLineString", "coordinates": keep}})
    stations = []
    for k, rids in served.items():
        ls = sorted((routes[r] for r in rids), key=lambda r: (len(r["code"]), r["code"], r["id"]))
        name, p = where(k)
        stations.append({"type": "Feature", "geometry": {"type": "Point", "coordinates": list(p)},
                         "properties": {"kind": "st", "id": f"gtfs:{net}:{k}", "name": name, "color": ls[0]["color"],
                                        "hub": 1 if len({r["code"].upper() for r in ls}) >= 2 else 0, "modes": "train", "heavy": "train",
                                        "lon0": p[0], "lat0": p[1], "depth": 0,
                                        "lines": json.dumps([{x: r[x] for x in ("id", "code", "color", "text_color", "mode")} for r in ls], ensure_ascii=False, separators=(",", ":"))}})
    return feats, stations


def missing_stations(have: list[dict], new: list[dict], near_m: float = 350.0) -> list[dict]:
    """Les gares du pays qui ne sont pas déjà sur la carte (une gare déjà dessinée, seule ou avec son métro, à moins de
    350 m : elle suffit)."""
    n = near_m
    grid: dict = defaultdict(list)
    for f in have:
        pr = f.get("properties") or {}
        if pr.get("kind") == "st" and any(m in str(pr.get("heavy")) for m in ("train", "rer")):
            p = (pr["lon0"], pr["lat0"]) if "lon0" in pr else f["geometry"]["coordinates"]
            x, y = xy(p)
            grid[(int(x // n), int(y // n))].append(p)
    out = []
    for f in new:
        p = f["geometry"]["coordinates"]
        x, y = xy(p)
        cx, cy = int(x // n), int(y // n)
        if not any(dist(p, q) <= n for i in (-1, 0, 1) for j in (-1, 0, 1) for q in grid.get((cx + i, cy + j), ())):
            out.append(f)
    return out
