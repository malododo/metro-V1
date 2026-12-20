"""V14 (HOR-03, 20/12) : toutes les gares de voyageurs de France, avec leur code UIC et leur position.

Constat (essai de l'API du 20/12, 12 h 59) : /gares ne trouvait que les gares du fichier national des trains (TGV,
TER, Intercités). Les gares desservies seulement par le RER ou le Transilien (Ermont - Eaubonne, Cergy - Préfecture,
Nanterre - Université, Sartrouville, Argenteuil, Pontoise, La Défense, Melun…) n'y sont pas : leur page disait
« Tableau indisponible ». Le tableau de Gares & Connexions, lui, marche pour toutes les gares, avec leur code UIC.

Source : « Gares de voyageurs » (SNCF Gares & Connexions, données ouvertes), relue chaque semaine. Le fichier est lu
sans supposer le nom exact des colonnes (nom, code(s) UIC, position « lat, lon » ou latitude et longitude à part).
"""
import csv
import io
import math
import re
import unicodedata
from typing import Dict, List, Optional

URL = "https://ressources.data.sncf.com/api/explore/v2.1/catalog/datasets/gares-de-voyageurs/exports/csv?delimiter=%3B"


def _plain(s: str) -> str:
    s = unicodedata.normalize("NFKD", s or "").encode("ascii", "ignore").decode().lower()
    return re.sub(r"[^a-z0-9]+", " ", s).strip()


def _col(header: List[str], *keys: str, avoid: tuple = ()) -> Optional[int]:
    """La première colonne dont le nom contient une des clés (dans l'ordre des clés)."""
    low = [_plain(h) for h in header]
    for k in keys:
        for i, h in enumerate(low):
            if (h == k or k in h.split() or k in h) and not any(a in h for a in avoid):
                return i
    return None


def parse_csv(text: str) -> List[Dict]:
    """Les gares du fichier : {name, uic, lat, lon} (une ligne par code UIC ; sans position ou sans code : ignorée)."""
    text = text.lstrip("\ufeff")
    first = text.split("\n", 1)[0]
    delim = ";" if first.count(";") >= first.count(",") else ","
    rows = list(csv.reader(io.StringIO(text), delimiter=delim))
    if len(rows) < 2:
        return []
    head = rows[0]
    i_name = _col(head, "nom", "libelle", "name", avoid=("court", "commune", "departement", "region"))
    i_uic = _col(head, "uic")
    i_pos = _col(head, "position", "geo point", "geopoint", "wgs")
    i_lat = _col(head, "latitude", "lat")
    i_lon = _col(head, "longitude", "lon", "lng")
    if i_name is None or i_uic is None or (i_pos is None and (i_lat is None or i_lon is None)):
        return []
    out: List[Dict] = []
    seen = set()
    for r in rows[1:]:
        try:
            name = r[i_name].strip()
            codes = re.findall(r"\d{7,10}", r[i_uic])
            if i_pos is not None and r[i_pos].strip():
                nums = re.findall(r"-?\d+(?:\.\d+)?", r[i_pos])
                lat, lon = float(nums[0]), float(nums[1])
            elif i_lat is not None and i_lon is not None:
                lat, lon = float(r[i_lat]), float(r[i_lon])
            else:
                continue
        except (IndexError, ValueError):
            continue
        if not name or not codes or not (-90 <= lat <= 90 and -180 <= lon <= 180):
            continue
        if abs(lat) < 20 and abs(lon) > 40:  # colonnes « lon, lat » à l'envers
            lat, lon = lon, lat
        for c in codes:
            # « 87271429 » ou « 0087271429 » ; un code à 7 chiffres (sans sa clé) ne sert pas au tableau
            uic = c[-8:] if len(c) >= 8 and (len(c) == 8 or c[: len(c) - 8].strip("0") == "") else ""
            if not uic or uic in seen:
                continue
            seen.add(uic)
            out.append({"name": name, "uic": uic, "lat": lat, "lon": lon})
    return out


def _dist(a_lat: float, a_lon: float, b_lat: float, b_lon: float) -> float:
    k = math.pi / 180
    x = (b_lon - a_lon) * k * math.cos((a_lat + b_lat) / 2 * k)
    y = (b_lat - a_lat) * k
    return math.hypot(x, y) * 6371000


def nearest(gares: List[Dict], lat: float, lon: float, max_m: float = 600) -> Optional[Dict]:
    """La gare la plus proche d'une station (la gare de « Ermont - Eaubonne » d'après la position de la station)."""
    best, bd = None, max_m
    for g in gares:
        if abs(g["lat"] - lat) > 0.02 or abs(g["lon"] - lon) > 0.03:
            continue
        d = _dist(lat, lon, g["lat"], g["lon"])
        if d <= bd:
            best, bd = g, d
    return best


def search(gares: List[Dict], q: str, limit: int = 20) -> List[Dict]:
    """Par mots, comme la recherche des stations : « ermont eaub » trouve « Ermont-Eaubonne »."""
    words = _plain(q).split()
    if not words or len("".join(words)) < 2:
        return []
    hits = []
    for g in gares:
        toks = _plain(g["name"]).split()
        joined = "".join(toks)
        if not all(any(t.startswith(w) for t in toks) or (len(w) >= 4 and w in joined) for w in words):
            continue
        exact = joined == "".join(words)
        hits.append((0 if exact else 1, len(joined), g))
    hits.sort(key=lambda h: (h[0], h[1]))
    return [h[2] for h in hits[:limit]]
