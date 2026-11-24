"""10.0 — Toute la France : les horaires de tous les réseaux publics, d'après le point d'accès national
transport.data.gouv.fr (backend/tools/build_france.py, chaque semaine par GitHub).

Fonctions pures (sans réseau), testées dans tests/test_france.py :
  - pick_feeds : parmi les jeux de données du point d'accès, les horaires GTFS à lire (pas l'Île-de-France, déjà lue
    par PRIM ; pas les cars longue distance ni les circuits scolaires ; pas ce que networks.json lit déjà) ;
  - geometry : le centre et le rayon d'un réseau, d'après ses arrêts ;
  - same_network : un réseau du point d'accès qui double un réseau déjà lu (mêmes arrêts) ;
  - coverage : par région, la part des habitants qui ont un arrêt près de chez eux (horaires), et un arrêt d'un réseau
    aux minutes en direct (temps réel).
"""
from __future__ import annotations

import math
import re
import unicodedata
from collections import defaultdict
from typing import Iterable, Mapping, Optional

# Ce qui n'est pas un réseau de tous les jours : cars longue distance, transport scolaire, navettes d'événements
SKIP_PUBLISHERS = re.compile(r"flixbus|blablacar|ouibus|île-de-france mobilités|ile-de-france mobilites|\bidfm\b", re.I)
SKIP_TITLES = re.compile(r"scolaire|longue distance|long distance|événement|evenement|festival|navette aéroport", re.I)
# … mais « Réseau urbain et scolaire TBM » est un vrai réseau : un titre qui parle aussi d'urbain ou d'interurbain reste
KEEP_TITLES = re.compile(r"urbain|interurbain|régional|regional|\bet scolaire", re.I)


def _skip_title(title: str) -> bool:
    return bool(SKIP_TITLES.search(title or "")) and not KEEP_TITLES.search(title or "")
SKIP_SUBTYPES = {"long_distance_coach", "long-distance-coach", "school"}
NEAR_KM = 2.5  # un arrêt à moins de 2,5 km du centre de la commune : la commune est desservie

# 18 régions (codes INSEE), pour les noms quand geo.api.gouv.fr ne répond pas
REGIONS = {
    "11": "Île-de-France", "24": "Centre-Val de Loire", "27": "Bourgogne-Franche-Comté", "28": "Normandie",
    "32": "Hauts-de-France", "44": "Grand Est", "52": "Pays de la Loire", "53": "Bretagne", "75": "Nouvelle-Aquitaine",
    "76": "Occitanie", "84": "Auvergne-Rhône-Alpes", "93": "Provence-Alpes-Côte d'Azur", "94": "Corse",
    "01": "Guadeloupe", "02": "Martinique", "03": "Guyane", "04": "La Réunion", "06": "Mayotte",
}


def norm(s: str) -> str:
    s = unicodedata.normalize("NFKD", s or "").encode("ascii", "ignore").decode().lower()
    return re.sub(r"[^a-z0-9]+", " ", s).strip()


def slug(s: str) -> str:
    return norm(s).replace(" ", "-")[:40].strip("-") or "reseau"


def _gtfs(ds: Mapping) -> list[Mapping]:
    return [r for r in ds.get("resources") or [] if (r.get("format") or "").upper() == "GTFS"
            and not _skip_title(r.get("title") or "") and r.get("type") != "documentation"]


def _main_gtfs(ds: Mapping) -> list[Mapping]:
    """Les fichiers GTFS d'un jeu : les principaux d'abord ; à défaut ceux de la communauté. Un fichier marqué
    indisponible est quand même essayé (souvent une panne d'un jour chez l'hébergeur)."""
    rs = _gtfs(ds)
    main = [r for r in rs if r.get("type") in (None, "main")]
    return main or rs


def why_skipped(ds: Mapping, known_urls: Iterable[str] = ()) -> Optional[str]:
    """Pourquoi un jeu de transport public ne donne aucun horaire à lire (None s'il en donne) : pour le rapport
    data/france_report.json, qui dit ce qui manque encore et pourquoi."""
    pub = (ds.get("publisher") or {}).get("name") or ""
    owners = " ".join(o.get("name") or "" for o in ds.get("legal_owners") or [])
    if SKIP_PUBLISHERS.search(pub) or SKIP_PUBLISHERS.search(owners):
        return "idf-ou-longue-distance"
    if _skip_title(ds.get("title") or ""):
        return "scolaire-ou-evenement"
    if SKIP_SUBTYPES & set(ds.get("sub_types") or []):
        return "scolaire-ou-longue-distance"
    rs = _main_gtfs(ds)
    if not rs:
        fmts = sorted({(r.get("format") or "?") for r in ds.get("resources") or []})
        return "sans-gtfs:" + ",".join(fmts)
    known = _known_ids(known_urls)
    if all(str(r.get("id") or "") in known or (r.get("datagouv_id") or "") in known
           or any(u in known for u in (r.get("url"), r.get("original_url")) if u) for r in rs):
        return "deja-lu"
    return None


def _trip_updates(ds: Mapping):
    """V10 : tous les flux « horaires en direct » (GTFS-RT TripUpdates) du jeu : un lien, une liste, ou None. Un flux dont
    le point d'accès ne connaît pas encore le contenu compte s'il s'annonce comme tel (« trip-update » dans son nom)."""
    out = []
    for r in ds.get("resources") or []:
        # V10 : un flux marqué indisponible est lu quand même (souvent une panne d'un jour) ; un flux dont le point
        # d'accès ne connaît pas le contenu aussi (pysae, zenbus… mêlent horaires et positions) : seules les courses
        # retrouvées dans le GTFS comptent, et un flux qui ne répond pas est espacé (realtime.py)
        if (r.get("format") or "").lower() != "gtfs-rt":
            continue
        feats = r.get("features") or []
        text = " ".join(str(r.get(f) or "") for f in ("title", "url", "original_url"))
        named = re.search(r"trip[ _-]?update|tripupdate|horaires?[ _-]temps[ _-]r", text, re.I)
        only_other = re.search(r"alert|vehicle|position|disruption", text, re.I) and not named
        if "trip_updates" in feats or (not feats and (named or not only_other)):
            u = r.get("original_url") or r.get("url")
            if u and u not in out:
                out.append(u)
    return out[0] if len(out) == 1 else out or None


# V10, point 21 : les régions qui publient un flux SIRI commun à tous leurs réseaux (sondé par tools/probe_siri.py) ;
# un réseau de toute la France sans flux à lui le lit (serveur) et compte en direct (couverture)
SIRI_BY_REGION = {
    "52": {"url": "https://api.okina.fr/gateway/pdl/realtime/anshar/ws/services", "kind": "soap", "requestor": "open-data", "rate": 3},
}


def live_gap(ds: Mapping) -> Optional[str]:
    """V10 : pourquoi un réseau n'a pas d'horaires en direct (None s'il en a) — pour viser 100 % : « siri » (un flux SIRI
    à brancher), « positions » (seulement la position des bus), « cle » (flux annoncé, mais derrière une clé) ou
    « rien » (le réseau ne publie aucun temps réel : il faut le lui demander)."""
    if _trip_updates(ds):
        return None
    fmts = {(r.get("format") or "").lower() for r in ds.get("resources") or []}
    if any("siri" in f for f in fmts):
        return "siri"
    rts = [r for r in ds.get("resources") or [] if (r.get("format") or "").lower() == "gtfs-rt"]
    if any("vehicle_positions" in (r.get("features") or []) for r in rts):
        return "positions"
    if rts:
        return "cle"
    return "rien"


def _known_ids(urls: Iterable[str]) -> set[str]:
    """Les numéros de ressource (transport.data.gouv.fr/resources/83710) et les liens déjà lus par networks.json."""
    out = set()
    for u in urls:
        out.add(u)  # le lien entier : deux réseaux d'un même serveur ne diffèrent souvent que par « ?operatorCode=… »
        if m := re.search(r"/resources/(\d+)", u):
            out.add(m.group(1))
        if m := re.search(r"/datasets/r/([0-9a-f-]{36})", u):
            out.add(m.group(1))
    return out


def pick_feeds(datasets: Iterable[Mapping], known_urls: Iterable[str] = ()) -> dict[str, dict]:
    """Les horaires à lire : un réseau par fichier GTFS, avec son flux temps réel s'il en a un. Ce que networks.json lit
    déjà (même ressource ou même lien) est laissé de côté."""
    known = _known_ids(known_urls)
    out: dict[str, dict] = {}
    for ds in datasets:
        if ds.get("type") != "public-transit":
            continue
        pub = (ds.get("publisher") or {}).get("name") or ""
        owners = " ".join(o.get("name") or "" for o in ds.get("legal_owners") or [])
        if SKIP_PUBLISHERS.search(pub) or SKIP_PUBLISHERS.search(owners) or _skip_title(ds.get("title") or ""):
            continue
        if SKIP_SUBTYPES & set(ds.get("sub_types") or []):
            continue
        feeds = _main_gtfs(ds)
        # V10 : le flux suit chaque fichier du jeu (tram.zip, bus.zip…) : une course ne se retrouve que par son identifiant,
        # donc un fichier que le flux ne concerne pas n'est pas touché
        rt = _trip_updates(ds)
        # l'identifiant suit le jeu de données (stable d'une semaine à l'autre, même quand le fichier change) :
        # « fr » + la fin de son numéro, puis « -2 », « -3 »… pour ses autres fichiers
        feeds = sorted(feeds, key=lambda r: (r.get("title") or "", str(r.get("id"))))
        base = "fr" + str(ds.get("id") or ds.get("datagouv_id") or "")[-10:]
        for k, r in enumerate(feeds):
            rid = str(r.get("id") or "")
            urls = [u for u in (r.get("url"), r.get("original_url")) if u]
            if not rid or not urls or rid in known or (r.get("datagouv_id") or "") in known or any(u in known for u in urls):
                continue
            offer = next(iter(ds.get("offers") or []), {}) or {}
            label = offer.get("nom_commercial") or ds.get("title") or pub
            if any("Export_OpenData_SNCF_GTFS" in u for u in urls):
                label = "SNCF"  # V10 : le fichier national (tous les trains de France), pas « TER-SNCF Auvergne Rhône-Alpes »
            meta: dict = {"label": label.strip(), "dataset": ds.get("id"), "static": [f"https://transport.data.gouv.fr/resources/{rid}/download", *urls],
                          "auto": True}
            if offer.get("nom_aom"):
                meta["aom"] = offer["nom_aom"]
            if rt:
                meta["rt"] = rt
            size = r.get("filesize") or 0
            if size > 15_000_000:  # gros fichier (une région entière) : seuls les arrêts demandés restent en mémoire
                meta["subset"] = True
            out[base if k == 0 else f"{base}-{k + 1}"] = meta
    return out


# V10, point 2 : un grand réseau (une région, la SNCF nationale) ne garde en mémoire que les gares demandées. Le poids du
# fichier n'est pas toujours connu (lien direct chez la SNCF) : on regarde aussi le nombre d'arrêts et l'étendue.
SUBSET_STOPS = 2000
SUBSET_RADIUS_KM = 150


def needs_subset(meta: Mapping) -> bool:
    return bool(meta.get("subset")) or (meta.get("stops") or 0) >= SUBSET_STOPS or (meta.get("radius_km") or 0) >= SUBSET_RADIUS_KM


def haversine_km(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    p = math.pi / 180
    a = math.sin((lat2 - lat1) * p / 2) ** 2 + math.cos(lat1 * p) * math.cos(lat2 * p) * math.sin((lon2 - lon1) * p / 2) ** 2
    return 12742 * math.asin(math.sqrt(min(1.0, a)))


def geometry(points: list[tuple[float, float]]) -> Optional[tuple[tuple[float, float], float]]:
    """Le centre (médiane des arrêts, pour qu'un arrêt isolé ne le déplace pas) et le rayon (95 % des arrêts, plus 5 km
    de marge ; au moins 10 km) d'un réseau."""
    pts = [(la, lo) for la, lo in points if la or lo]
    if not pts:
        return None
    lats = sorted(p[0] for p in pts)
    lons = sorted(p[1] for p in pts)
    c = (round(lats[len(lats) // 2], 4), round(lons[len(lons) // 2], 4))
    d = sorted(haversine_km(c[0], c[1], la, lo) for la, lo in pts)
    r = d[min(len(d) - 1, int(len(d) * 0.95))]
    return c, round(max(10.0, r + 5), 1)


CELL = 0.25  # les cases (en degrés) où un réseau a des arrêts : ~28 km × 20 km


def cells(points: Iterable[tuple[float, float]], cell: float = CELL) -> list[list[int]]:
    """Les cases de CELL degrés qui contiennent au moins un arrêt du réseau : un réseau de ferries (Marseille, Ajaccio,
    Tunis) a un grand rayon, mais aucune case à Mende ; le serveur ne le propose donc pas là-bas."""
    return sorted([list(c) for c in {(int(la // cell), int(lo // cell)) for la, lo in points if la or lo}])


def in_cells(lat: float, lon: float, keys: set, cell: float = CELL) -> bool:
    """Le point est-il dans une case du réseau, ou juste à côté (une case de marge, pour les arrêts en bordure) ?"""
    i, j = int(lat // cell), int(lon // cell)
    return any((i + di, j + dj) in keys for di in (-1, 0, 1) for dj in (-1, 0, 1))


class Grid:
    """Des points rangés par cases de 0,05° : retrouver vite s'il y en a un à moins de quelques kilomètres."""

    def __init__(self, points: Iterable[tuple[float, float]], cell: float = 0.05):
        self.cell = cell
        self.cells: dict[tuple[int, int], list[tuple[float, float]]] = defaultdict(list)
        for la, lo in points:
            self.cells[(int(la // cell), int(lo // cell))].append((la, lo))

    def near(self, lat: float, lon: float, km: float) -> bool:
        span = int(km / (111 * self.cell * max(0.2, math.cos(lat * math.pi / 180)))) + 1
        ci, cj = int(lat // self.cell), int(lon // self.cell)
        for i in range(ci - span, ci + span + 1):
            for j in range(cj - span, cj + span + 1):
                for la, lo in self.cells.get((i, j), ()):
                    if haversine_km(lat, lon, la, lo) <= km:
                        return True
        return False


def line_code(code: str) -> str:
    """« Ligne 12 », « L12 », « 12 » → « 12 » : le numéro d'une ligne, pour comparer deux réseaux."""
    c = norm(code).upper()
    c = re.sub(r"^(LIGNE|LINE|LIG|L)\s*", "", c).strip()
    return c


def same_network(points: list[tuple[float, float]], other: Grid, share: float = 0.6,
                 codes: Iterable[str] = (), other_codes: Iterable[str] = ()) -> bool:
    """Un doublon : la plupart de ses arrêts (60 %) sont déjà à moins de 100 m d'arrêts d'un réseau lu, ET (quand on
    connaît ses lignes) la plupart de ses numéros de ligne existent déjà chez les réseaux voisins. Un réseau de cars qui
    s'arrête aux mêmes arrêts qu'un réseau urbain, mais avec ses propres lignes, n'est donc pas un doublon."""
    if not points:
        return False
    sample = points[:: max(1, len(points) // 200)]
    if sum(other.near(la, lo, 0.1) for la, lo in sample) < share * len(sample):
        return False
    mine = {_sig(c) for c in codes if _sig(c)[0]}
    if not mine:
        return True
    # 10.0 : « 12|#164292 » = la ligne 12, en bleu. Deux réseaux qui ont chacun leur ligne 1 (le bus de Tours et le car
    # Rémi) ne sont pas le même réseau : quand les deux lignes ont une couleur, elle doit être la même
    known: dict[str, set] = defaultdict(set)
    for c in other_codes:
        code, color = _sig(c)
        if code:
            known[code].add(color)
    def same(code: str, color: str) -> bool:
        if code not in known:
            return False
        colors = known[code] - {""}
        return not color or not colors or color in colors
    return sum(same(c, col) for c, col in mine) >= share * len(mine)


def _sig(c: str) -> tuple[str, str]:
    code, _, color = str(c or "").partition("|")
    return line_code(code), color.strip().upper().lstrip("#")


def commune_point(c: Mapping) -> Optional[tuple[float, float]]:
    """(lat, lon) d'une commune : sa mairie quand on la connaît, sinon le centre géométrique. Le centre d'une grande
    commune (Arles, 759 km²) tombe souvent loin de la ville : en Camargue, à 20 km de l'arrêt le plus proche."""
    for f in ("mairie", "centre"):
        xy = ((c.get(f) or {}).get("coordinates") or [None, None])
        if xy and xy[0] is not None:
            return xy[1], xy[0]
    return None


def coverage(communes: Iterable[Mapping], stops: Grid, live_stops: Grid, regions: Optional[Mapping[str, str]] = None,
             networks: Optional[Mapping[str, Mapping]] = None) -> dict:
    """Par région : habitants, part de ceux dont la commune a un arrêt à moins de NEAR_KM (horaires), et un arrêt d'un
    réseau aux minutes en direct. `communes` : {code, nom, codeRegion, population, centre: {coordinates: [lon, lat]}}.
    `networks` : {id: {region, live}} pour compter les réseaux de chaque région."""
    names = {**REGIONS, **(regions or {})}
    acc: dict[str, dict] = {}
    for c in communes:
        reg = c.get("codeRegion")
        pop = c.get("population") or 0
        pt = commune_point(c)
        # les 18 régions seulement (les collectivités d'outre-mer n'ont pas de réseau au point d'accès national)
        if reg not in REGIONS or pt is None:
            continue
        lat, lon = pt
        a = acc.setdefault(reg, {"code": reg, "name": names.get(reg, reg), "communes": 0, "population": 0, "served": 0,
                                 "served_pop": 0, "live_pop": 0, "missing": []})
        a["communes"] += 1
        a["population"] += pop
        if stops.near(lat, lon, NEAR_KM):
            a["served"] += 1
            a["served_pop"] += pop
            if live_stops.near(lat, lon, NEAR_KM):
                a["live_pop"] += pop
        elif pop >= 2000:  # les communes d'au moins 2 000 habitants sans arrêt : la liste à vérifier
            a["missing"].append({"code": c.get("code"), "name": c.get("nom"), "population": pop})
    out = []
    for reg, a in acc.items():
        nets = [n for n in (networks or {}).values() if n.get("region") == reg]
        pop = a["population"] or 1
        a["missing"] = sorted(a["missing"], key=lambda m: -m["population"])[:20]
        out.append({**a, "schedules": round(100 * a["served_pop"] / pop), "live": round(100 * a["live_pop"] / pop),
                    "networks": len(nets), "live_networks": sum(1 for n in nets if n.get("live"))})
    out.sort(key=lambda r: (len(r["code"]) < 2 or r["code"] < "10", -r["population"]))  # métropole d'abord, par habitants
    total = sum(r["population"] for r in out) or 1
    return {
        "regions": out,
        "france": {"population": total, "schedules": round(100 * sum(r["served_pop"] for r in out) / total),
                   "live": round(100 * sum(r["live_pop"] for r in out) / total),
                   "communes": sum(r["communes"] for r in out), "served": sum(r["served"] for r in out),
                   "networks": len(networks or {}), "live_networks": sum(1 for n in (networks or {}).values() if n.get("live"))},
        "near_km": NEAR_KM,
    }


class CommuneGrid:
    """La région d'un point : celle de la commune la plus proche (centres des communes, rangés par cases)."""

    def __init__(self, communes: Iterable[Mapping], cell: float = 0.2):
        self.cell = cell
        self.cells: dict[tuple[int, int], list[tuple[float, float, str]]] = defaultdict(list)
        for c in communes:
            pt = commune_point(c)
            if pt is None or not c.get("codeRegion"):
                continue
            self.cells[(int(pt[0] // cell), int(pt[1] // cell))].append((pt[0], pt[1], c["codeRegion"], c.get("nom") or ""))

    def nearest(self, lat: float, lon: float) -> Optional[tuple[str, str]]:
        """(nom, région) de la commune dont le centre est le plus proche (à moins d'une centaine de kilomètres)."""
        ci, cj = int(lat // self.cell), int(lon // self.cell)
        for ring in range(0, 6):
            best = None
            for i in range(ci - ring, ci + ring + 1):
                for j in range(cj - ring, cj + ring + 1):
                    for la, lo, reg, nom in self.cells.get((i, j), ()):
                        d = haversine_km(lat, lon, la, lo)
                        if best is None or d < best[0]:
                            best = (d, nom, reg)
            if best:
                return best[1], best[2]
        return None

    def region(self, lat: float, lon: float) -> Optional[str]:
        n = self.nearest(lat, lon)
        return n[1] if n else None
