"""Recherche de lieux (9.0) : une adresse, une rue, une ville, un sommet, un lac, un monument, une gare, un magasin…

Trois sources libres, interrogées ensemble par le serveur :
  • IGN Géoplateforme, adresses (la base officielle des adresses françaises, au numéro près) ;
  • IGN Géoplateforme, lieux (« poi » : sommets, lacs, monuments, gares, établissements, avec leur importance) ;
  • Photon (OpenStreetMap, le monde entier), autour de vous et sans préférence de lieu (les lieux connus d'abord).
Puis un classement maison, parce que chaque source seule se trompe souvent : autour de Paris, « mont blanc » donnait
une boutique et un arrêt de bus ; « tour eiffel » une rue à Lys-lez-Lannoy. On note chaque résultat :
  ce que l'on a tapé (les mots, dans le nom d'abord ; une faute de frappe pardonnée), la sorte de lieu (un sommet, une
  ville, une gare valent plus qu'un arrêt de bus ou un immeuble), sa notoriété, le numéro demandé, la distance (douce :
  un lieu connu loin passe devant un nom approchant tout près), le pays (la France et ses voisins d'abord).
Les fonctions de classement sont pures (testées hors ligne sur des réponses réelles enregistrées).
"""
from __future__ import annotations

import math
import re
import unicodedata
from typing import Any, Dict, List, Optional

NEAR_CC = {"FR", "MC", "CH", "IT", "ES", "BE", "LU", "DE", "AD"}
STOP = {"de", "du", "des", "la", "le", "les", "l", "d", "a", "au", "aux", "en", "et", "sur", "the", "di", "del", "della", "el", "y"}


ABBR = {"st": "saint", "ste": "sainte", "av": "avenue", "bd": "boulevard", "bld": "boulevard", "pl": "place", "fbg": "faubourg", "rte": "route", "ch": "chemin"}


def norm(s: str) -> str:
    s = (s or "").replace("œ", "oe").replace("Œ", "Oe").replace("æ", "ae").replace("Æ", "Ae").replace("ß", "ss")
    s = unicodedata.normalize("NFKD", s).encode("ascii", "ignore").decode().lower()
    return " ".join(ABBR.get(w, w) for w in re.sub(r"[^a-z0-9]+", " ", s).split())


def tokens(s: str) -> List[str]:
    return [t for t in norm(s).split() if t and t not in STOP]


def _close(a: str, b: str) -> bool:
    """Une faute de frappe pardonnée (une lettre en trop, en moins ou changée) pour les mots de 5 lettres et plus."""
    if a == b:
        return True
    if len(a) < 5 or abs(len(a) - len(b)) > 1:
        return False
    if len(a) == len(b):
        return sum(x != y for x, y in zip(a, b)) <= 1
    long, short = (a, b) if len(a) > len(b) else (b, a)
    for i in range(len(long)):
        if long[:i] + long[i + 1:] == short:
            return True
    return False


def _hit(q: str, words: List[str], last: bool) -> float:
    """1 : le mot y est ; 0.9 : un début de mot (le dernier mot tapé, encore en cours) ; 0.75 : à une faute près."""
    for w in words:
        if w == q:
            return 1.0
    for w in words:
        if (last or len(q) >= 4) and w.startswith(q):
            return 0.9 if len(q) < 5 else 0.8  # un mot encore en cours de frappe (court) ; un mot entier qui en commence un autre
    for w in words:
        if _close(q, w[: len(q) + 1]) or _close(q, w):
            return 0.75
    return 0.0


GENERIC = {"rue", "avenue", "boulevard", "place", "chemin", "allee", "impasse", "route", "quai", "cours", "square", "passage",
           "gare", "station", "lac", "mont", "saint", "sainte", "parc", "pont", "port", "centre", "ville", "via", "calle", "piazza", "plaza"}


def _weight(t: str) -> float:
    """Un mot rare et long (« banaudi ») compte plus qu'un mot courant (« rue ») ou qu'un numéro."""
    if t.isdigit():
        return 0.5
    if t in GENERIC:
        return 0.6
    return 1.0 + 0.1 * min(len(t), 8)


def text_score(q: str, name: str, sub: str) -> float:
    qt = tokens(q)
    if not qt:
        return 0.0
    nt, at = tokens(name), tokens(f"{name} {sub}")
    tot = sum(_weight(t) for t in qt)
    s_name = sum(_weight(t) * _hit(t, nt, i == len(qt) - 1) for i, t in enumerate(qt)) / tot
    s_all = sum(_weight(t) * _hit(t, at, i == len(qt) - 1) for i, t in enumerate(qt)) / tot
    score = 0.6 * s_name + 0.4 * s_all
    if norm(name) == norm(q):
        score += 0.15  # le nom exact
    # des mots en trop dans le nom (« Mont Blanc Hélicoptères » pour « mont blanc ») : un peu moins bien
    extra = max(0, len(nt) - len(qt))
    return score - 0.03 * min(extra, 4)


def names_place(q: str, c: Dict[str, Any]) -> bool:
    """La recherche nomme la ville du résultat (« place de la comédie montpellier ») : la distance ne compte plus."""
    qt = set(tokens(q))
    nt = set(tokens(c["name"]))
    return any(t in qt and t not in nt and len(t) >= 3 for t in tokens(f"{c.get('city', '')} {c['sub']}") if not t.isdigit())


# ---------------------------------------------------------------- les sortes de lieux
# (catégorie pour l'icône de l'appli, poids de la sorte)
OSM_KIND: Dict[str, tuple] = {
    "place=city": ("city", 0.95), "place=town": ("city", 0.85), "place=village": ("city", 0.7), "place=municipality": ("city", 0.8),
    "place=suburb": ("city", 0.6), "place=quarter": ("city", 0.55), "place=neighbourhood": ("city", 0.5), "place=hamlet": ("city", 0.4),
    "place=locality": ("city", 0.35), "place=island": ("nature", 0.7), "place=islet": ("nature", 0.75), "place=house": ("address", 0.45),
    "place=square": ("street", 0.7), "place=region": ("nature", 0.55), "place=state": ("city", 0.6), "place=county": ("city", 0.5),
    "boundary=administrative": ("city", 0.6), "boundary=local_authority": ("city", 0.3),
    "natural=peak": ("peak", 0.85), "natural=volcano": ("peak", 0.9), "natural=glacier": ("peak", 0.75), "natural=ridge": ("peak", 0.6),
    "natural=saddle": ("peak", 0.6), "natural=water": ("water", 0.75), "water=lake": ("water", 0.85), "natural=bay": ("water", 0.7),
    "natural=beach": ("nature", 0.75), "natural=wood": ("nature", 0.5), "natural=cave_entrance": ("nature", 0.6), "natural=valley": ("nature", 0.6),
    "waterway=river": ("water", 0.65), "waterway=waterfall": ("water", 0.7), "leisure=nature_reserve": ("nature", 0.6),
    "tourism=attraction": ("monument", 0.8), "tourism=museum": ("monument", 0.8), "tourism=viewpoint": ("nature", 0.6),
    "tourism=theme_park": ("monument", 0.8), "tourism=zoo": ("monument", 0.75), "tourism=hotel": ("shop", 0.45), "tourism=camp_site": ("nature", 0.5),
    "historic=castle": ("monument", 0.8), "historic=monument": ("monument", 0.75), "historic=memorial": ("monument", 0.5),
    "historic=ruins": ("monument", 0.6), "historic=archaeological_site": ("monument", 0.6), "man_made=tower": ("monument", 0.65),
    "amenity=place_of_worship": ("monument", 0.6), "building=cathedral": ("monument", 0.75), "building=church": ("monument", 0.55),
    "railway=station": ("station", 0.85), "railway=halt": ("station", 0.65), "public_transport=station": ("station", 0.75),
    "railway=stop": ("station", 0.5), "railway=tram_stop": ("station", 0.5), "railway=subway_entrance": ("station", 0.4),
    "highway=bus_stop": ("station", 0.2), "public_transport=platform": ("station", 0.2), "public_transport=stop_position": ("station", 0.2),
    "aeroway=aerodrome": ("airport", 0.9), "aeroway=terminal": ("airport", 0.7), "aeroway=helipad": ("airport", 0.2), "aeroway=hangar": ("airport", 0.1),
    "amenity=ferry_terminal": ("station", 0.4), "amenity=university": ("school", 0.7), "amenity=college": ("school", 0.6), "amenity=school": ("school", 0.6),
    "amenity=hospital": ("health", 0.75), "amenity=clinic": ("health", 0.55), "healthcare=hospital": ("health", 0.7), "amenity=doctors": ("health", 0.35),
    "leisure=stadium": ("sport", 0.8), "leisure=sports_centre": ("sport", 0.6), "leisure=fitness_centre": ("sport", 0.6),
    "leisure=park": ("nature", 0.65), "leisure=garden": ("nature", 0.55), "leisure=golf_course": ("sport", 0.55), "leisure=swimming_pool": ("sport", 0.5),
    "amenity=townhall": ("monument", 0.6), "amenity=library": ("school", 0.55), "amenity=theatre": ("monument", 0.6), "amenity=cinema": ("shop", 0.5),
    "amenity=restaurant": ("food", 0.45), "amenity=cafe": ("food", 0.4), "amenity=bar": ("food", 0.35), "amenity=fast_food": ("food", 0.35),
    "shop=supermarket": ("shop", 0.5), "shop=mall": ("shop", 0.6), "shop=department_store": ("shop", 0.55),
    "highway=residential": ("street", 0.45), "highway=primary": ("street", 0.45), "highway=secondary": ("street", 0.45),
    "highway=tertiary": ("street", 0.45), "highway=unclassified": ("street", 0.4), "highway=pedestrian": ("street", 0.45),
    "highway=footway": ("street", 0.35), "highway=living_street": ("street", 0.4), "highway=service": ("street", 0.2),
    "building=yes": ("address", 0.2), "building=house": ("address", 0.3), "building=commercial": ("shop", 0.2), "building=apartments": ("address", 0.3),
}


def osm_kind(key: str, value: str):
    k = OSM_KIND.get(f"{key}={value}")
    if k:
        return k
    if key == "shop":
        return ("shop", 0.4)
    if key == "amenity":
        return ("place", 0.35)
    if key in ("highway",):
        return ("street", 0.3)
    if key in ("natural", "water", "waterway"):
        return ("nature", 0.5)
    if key in ("tourism", "historic"):
        return ("monument", 0.55)
    if key in ("leisure", "sport"):
        return ("sport", 0.45)
    if key == "place":
        return ("city", 0.4)
    return ("place", 0.3)


IGN_POI_KIND = [
    ("sommet", "peak", 0.85), ("pic", "peak", 0.85), ("volcan", "peak", 0.9), ("col", "peak", 0.7), ("glacier", "peak", 0.75),
    ("lac", "water", 0.85), ("plan d'eau", "water", 0.6), ("cours d'eau", "water", 0.6), ("cascade", "water", 0.7),
    ("monument", "monument", 0.8), ("musée", "monument", 0.8), ("château", "monument", 0.75), ("église", "monument", 0.55),
    ("cathédrale", "monument", 0.8), ("gare", "station", 0.8), ("station de métro", "station", 0.7), ("aéroport", "airport", 0.9),
    ("aérodrome", "airport", 0.6), ("hôpital", "health", 0.75), ("université", "school", 0.7), ("enseignement", "school", 0.55),
    ("stade", "sport", 0.75), ("sport", "sport", 0.5), ("parc", "nature", 0.6), ("forêt", "nature", 0.55), ("plage", "nature", 0.7),
    ("commune", "city", 0.8), ("département", "city", 0.55), ("quartier", "city", 0.5), ("lieu-dit", "city", 0.3),
    ("parking", "place", 0.15), ("office de tourisme", "place", 0.3),
]


def ign_poi_kind(cats: List[str], classification: Optional[int]):
    flat = " | ".join(cats).lower()
    for word, cat, w in IGN_POI_KIND:
        if word in flat:
            break
    else:
        cat, w = "place", 0.4
    # la « classification » d'IGN : 1 = très important … 9 = très local
    if classification:
        w += max(-0.25, (4 - int(classification)) * 0.06)
    return cat, max(0.05, min(w, 1.0))


def haversine_km(a_lat, a_lon, b_lat, b_lon) -> float:
    p = math.pi / 180
    x = 0.5 - math.cos((b_lat - a_lat) * p) / 2 + math.cos(a_lat * p) * math.cos(b_lat * p) * (1 - math.cos((b_lon - a_lon) * p)) / 2
    return 12742 * math.asin(math.sqrt(max(0.0, x)))


# ---------------------------------------------------------------- lecture des réponses
def from_ign_addr(f: Dict[str, Any]) -> Dict[str, Any]:
    p = f.get("properties") or {}
    t = p.get("type")
    # un lieu-dit (« Salle de sport Anatole France », « Le Moulin ») n'est pas une ville
    kind = {"housenumber": "address", "street": "street", "municipality": "city"}.get(t, "place")
    cat = {"address": "address", "street": "street", "city": "city"}.get(kind, "place")
    w = {"housenumber": 0.6, "street": 0.45, "municipality": 0.85, "locality": 0.45}.get(t, 0.4)
    lon, lat = f["geometry"]["coordinates"][:2]
    return {"name": p.get("name") or p.get("label") or "", "sub": " ".join(x for x in [p.get("postcode"), p.get("city")] if x and x != p.get("name")),
            "lat": lat, "lon": lon, "kind": kind, "cat": cat, "cc": "FR", "w": w, "num": p.get("housenumber"), "src": "ign",
            "id": f"ign:{p.get('id') or f'{lat:.5f},{lon:.5f}'}", "city": p.get("city") or ""}


def from_ign_poi(f: Dict[str, Any]) -> Dict[str, Any]:
    p = f.get("properties") or {}
    names = p.get("name") or []
    name = p.get("toponym") or (names[0] if isinstance(names, list) and names else str(names))
    cities = p.get("city") or []
    city = cities[0] if isinstance(cities, list) and cities else (cities if isinstance(cities, str) else "")
    cats = p.get("category") or []
    cat, w = ign_poi_kind(cats if isinstance(cats, list) else [str(cats)], p.get("classification"))
    pc = p.get("postcode") or []
    lon, lat = f["geometry"]["coordinates"][:2]
    return {"name": name, "sub": " ".join(x for x in [(pc[0] if isinstance(pc, list) and pc else ""), city] if x and x != name),
            "lat": lat, "lon": lon, "kind": "place" if cat != "city" else "city", "cat": cat, "cc": "FR", "w": w, "num": None, "src": "ign-poi",
            "id": f"poi:{(p.get('extrafields') or {}).get('cleabs') or f'{lat:.5f},{lon:.5f}'}", "city": city}


def from_photon(f: Dict[str, Any], rank: int = 0, free: bool = False) -> Dict[str, Any]:
    p = f.get("properties") or {}
    cat, w = osm_kind(p.get("osm_key", ""), p.get("osm_value", ""))
    house = f"{p['housenumber']} {p['street']}" if p.get("housenumber") and p.get("street") else None
    name = p.get("name") or house or p.get("street") or p.get("city") or ""
    if p.get("type") == "house" and house and not p.get("name"):
        cat, kind = "address", "address"
    elif cat == "street":
        kind = "street"
    elif cat == "city":
        kind = "city"
    else:
        kind = "place"
    cc = (p.get("countrycode") or "").upper()
    city = p.get("city") or p.get("town") or p.get("village") or p.get("county") or ""
    parts = [house if p.get("name") and house else None, p.get("postcode"), city if city and city != name else None,
             p.get("country") if cc and cc != "FR" else None]
    lon, lat = f["geometry"]["coordinates"][:2]
    # les premiers résultats de Photon quand le lieu compte peu sont les plus connus (notoriété)
    rb = 0.28 * max(0.0, 1 - rank / 4) if free else 0.0
    return {"name": name, "sub": " ".join(x for x in parts if x), "lat": lat, "lon": lon, "kind": kind, "cat": cat, "cc": cc,
            "w": min(w, 1.0), "rb": rb, "num": p.get("housenumber"), "src": "osm", "id": f"osm:{p.get('osm_type')}{p.get('osm_id')}", "city": city}


# Wikipédia (9.0) : les lieux connus du monde entier, avec leurs coordonnées — la Sagrada Família, le Colisée, le Cervin…
# Une source sûre quand Photon (OpenStreetMap) est lent ou en panne, ce qui arrive. Le type de coordonnées dit ce
# qu'est le lieu (landmark, city, mountain…).
WIKI_KIND = {"landmark": ("monument", 0.95), "city": ("city", 0.95), "adm1st": ("city", 0.8), "adm2nd": ("city", 0.85), "adm3rd": ("city", 0.9),
             "mountain": ("peak", 0.95), "waterbody": ("water", 0.9), "river": ("water", 0.85), "glacier": ("nature", 0.9), "forest": ("nature", 0.85),
             "isle": ("nature", 0.9), "railwaystation": ("station", 0.9), "airport": ("place", 0.9), "edu": ("school", 0.75), "camera": ("monument", 0.8)}


def from_wiki(page: Dict[str, Any], rank: int = 0) -> Optional[Dict[str, Any]]:
    co = (page.get("coordinates") or [None])[0]
    if not co or co.get("globe", "earth") != "earth" or "lat" not in co:
        return None
    cat, w = WIKI_KIND.get((co.get("type") or "").split("(")[0], ("monument", 0.8))
    desc = (page.get("description") or "").strip()
    title = re.sub(r"\s*\([^)]*\)$", "", page.get("title") or "")  # « Mercure (planète) » → le nom seul
    return {"name": title, "sub": desc[:48], "lat": co["lat"], "lon": co["lon"], "kind": "city" if cat == "city" else "place", "cat": cat,
            "cc": (co.get("country") or "").upper(), "w": w, "rb": 0.3 * max(0.0, 1 - rank / 4), "num": None, "src": "wiki",
            "id": f"wiki:{page.get('pageid')}", "city": ""}


# ---------------------------------------------------------------- le classement
def score(c: Dict[str, Any], q: str, near: Optional[Dict[str, float]], generic: bool = False) -> float:
    ts = text_score(q, c["name"], c["sub"])
    # une recherche générique (« salle de sport », « boulangerie ») : le plus proche d'abord, la notoriété ne compte pas
    s = ts + 0.55 * c["w"] + (0.0 if generic else c.get("rb", 0.0))
    num = re.match(r"\s*(\d+)", q)
    if num:
        if c.get("num") == num.group(1):
            s += 0.35
        elif c["kind"] == "street":
            s += 0.05
        elif c["kind"] == "address":
            s -= 0.1
    if near:
        d = haversine_km(near["lat"], near["lon"], c["lat"], c["lon"])
        c["d"] = d
        local = c["cat"] in ("address", "street", "shop", "food", "sport", "health", "school", "place")
        pen = (0.15 if local else 0.08) * math.log10(1 + d / 3) * (1.5 - c["w"])
        if names_place(q, c):
            pen *= 0.15
        elif generic:
            pen *= 3.0
        s -= min(pen, 0.7 if generic else 0.32)
    if c["cc"] and c["cc"] not in NEAR_CC:
        s -= 0.3
    c["ts"] = ts
    return s


LOCAL_CATS = {"shop", "food", "sport", "health", "school", "place", "address"}


def is_generic(q: str, cands: List[Dict[str, Any]]) -> bool:
    """Le même nom à plusieurs endroits éloignés, et ce sont des commerces, des salles, des écoles… (« Salle de sport »,
    « Carrefour Market », « Basic-Fit ») : une sorte de lieu plutôt qu'un lieu — le plus proche d'abord."""
    nq = norm(q)
    groups: Dict[str, List[Dict[str, Any]]] = {}
    for c in cands:
        n = norm(c["name"])
        if c.get("src") == "wiki" or c["cat"] in ("city", "street"):
            continue
        # « Salle de sport », « Salle de sport Anatole France », « Salle de sport L'Orange Bleue » : une même sorte
        if n == nq or n.startswith(nq + " "):
            groups.setdefault(nq, []).append(c)
        elif nq.startswith(n + " "):
            groups.setdefault(n, []).append(c)
    for g in groups.values():
        spots: List[Dict[str, Any]] = []
        for c in g:
            if all(haversine_km(c["lat"], c["lon"], o["lat"], o["lon"]) > 5 for o in spots):
                spots.append(c)
        if len(spots) >= 3 and sum(c["cat"] in LOCAL_CATS for c in g) >= 0.7 * len(g):
            return True
    return False


def rank(q: str, cands: List[Dict[str, Any]], near: Optional[Dict[str, float]], limit: int = 8) -> List[Dict[str, Any]]:
    generic = is_generic(q, cands)
    if generic:  # une sorte de lieu, pas un lieu célèbre
        cands = [c for c in cands if c.get("src") != "wiki"]
    for c in cands:
        c["score"] = score(c, q, near, generic)
    best = max((c["ts"] for c in cands if c["name"]), default=0.0)
    good = [c for c in cands if c["ts"] >= max(0.55, best - 0.3) and c["name"]]
    pool = sorted(good or [c for c in cands if c["name"]], key=lambda c: -c["score"])
    out: List[Dict[str, Any]] = []
    for c in pool:
        # le même endroit vu deux fois (IGN et OpenStreetMap, ou deux requêtes) : une seule ligne
        twin = next((o for o in out if norm(o["name"]) == norm(c["name"]) and haversine_km(o["lat"], o["lon"], c["lat"], c["lon"]) < (8.0 if c["cat"] in ("city", "peak", "water", "nature") else 0.4)), None)
        if twin is not None:
            # V14 (Malo, 13/12 : « Rue du Renard · rue de Paris, en France ») : Wikipédia gagne le classement, mais sous le
            # nom on montre l'adresse d'IGN ou d'OpenStreetMap (« 75004 Paris »), pas la description de Wikipédia
            if twin.get("src") == "wiki" and c.get("src") != "wiki" and c.get("sub"):
                twin["sub"] = c["sub"]
            continue
        out.append(c)
        if len(out) >= limit:
            break
    return out


def public(c: Dict[str, Any]) -> Dict[str, Any]:
    return {"id": c["id"], "label": c["name"], "street": c["name"], "city": c["sub"], "lat": round(c["lat"], 6), "lon": round(c["lon"], 6),
            "kind": c["kind"], "cat": c["cat"], "cc": c["cc"]}


# ---------------------------------------------------------------- les requêtes (serveur)
PHOTON_LANGS = {"fr", "en", "de", "it"}
# Photon en panne : après deux échecs de suite, on ne l'attend plus pendant 5 minutes (la recherche répond alors en
# moins d'une seconde, avec IGN et Wikipédia ; le téléphone, lui, essaie toujours Photon de son côté)
_OSM = {"fails": 0, "pause_until": 0.0}
WIKI_LANGS = {"fr", "en", "it", "de", "zh", "es", "pt", "hi", "ru", "nl", "tr", "ja", "ko"}


async def search(client, q: str, near: Optional[Dict[str, float]], lang: str = "fr", limit: int = 8) -> List[Dict[str, Any]]:
    return (await search_full(client, q, near, lang, limit))["results"]


async def search_full(client, q: str, near: Optional[Dict[str, float]], lang: str = "fr", limit: int = 8,
                      photon: Optional[Dict[str, list]] = None, budget: Optional[float] = None) -> Dict[str, Any]:
    """Les trois sources en même temps (chacune peut manquer : on fait avec les autres), puis le classement.
    `photon` : les réponses d'OpenStreetMap (Photon) déjà faites par le téléphone — Photon refuse parfois les serveurs
    partagés comme celui de Render ; le téléphone, lui, passe. Rend {"results", "sources": {"ign", "poi", "osm"}}.
    `budget` (V14, point 1) : au bout de ce nombre de secondes, on classe ce qui est arrivé, sans attendre la source la
    plus lente (elle est notée « budget » dans `sources.why`, et la réponse n'est pas gardée en mémoire)."""
    import asyncio

    b = f"&lat={near['lat']:.4f}&lon={near['lon']:.4f}" if near else ""
    lg = f"&lang={lang}" if lang in PHOTON_LANGS else ""

    why: Dict[str, str] = {}
    photon_given, photon_in = bool(photon), photon

    async def get(url: str):
        tag = "osm" if "photon" in url else "wiki" if "wikipedia" in url else "ign"
        try:
            # Photon répond parfois lentement au serveur : on n'attend pas, le téléphone prend le relais (voir api.ts)
            r = await client.get(url, timeout=3.5 if tag == "osm" else 6.0)
            if r.status_code != 200:
                why[tag] = str(r.status_code)
            return r.json() if r.status_code == 200 else {}
        except Exception as ex:  # noqa: BLE001
            why[tag] = type(ex).__name__
            return {}

    async def given(v):
        return v

    from urllib.parse import quote
    e = quote(q)
    import time as _t
    paused = not photon and _t.time() < _OSM["pause_until"]
    if paused:
        photon = {"near": [], "known": []}
        why["osm"] = "pause"
    reqs = [
        get(f"https://data.geopf.fr/geocodage/search?q={e}&limit=7&autocomplete=1{b}"),
        get(f"https://data.geopf.fr/geocodage/search?q={e}&limit=7&index=poi{b}"),
        given({"features": photon.get("near") or []}) if photon else get(f"https://photon.komoot.io/api/?q={e}&limit=10{lg}{b}&location_bias_scale=0.3"),
        given({"features": photon.get("known") or []}) if photon else get(f"https://photon.komoot.io/api/?q={e}&limit=10{lg}{b}&location_bias_scale=0.6&zoom=9"),
    ]
    wl = lang if lang in WIKI_LANGS else "fr"
    reqs.append(get(f"https://{wl}.wikipedia.org/w/api.php?action=query&format=json&formatversion=2&redirects=1&generator=search"
                    f"&gsrsearch={e}&gsrlimit=6&gsrnamespace=0&prop=coordinates|description&coprop=type|country&colimit=max"))
    if budget:
        tasks = [asyncio.ensure_future(r) for r in reqs]
        await asyncio.wait(tasks, timeout=budget)
        got = []
        for tk, tag in zip(tasks, ("ign", "ign", "osm", "osm", "wiki")):
            if tk.done() and not tk.cancelled() and tk.exception() is None:
                got.append(tk.result())
            else:
                tk.cancel()
                why.setdefault(tag, "budget")
                got.append({})
        ign_a, ign_p, ph_near, ph_known, wiki = got
    else:
        ign_a, ign_p, ph_near, ph_known, wiki = await asyncio.gather(*reqs)
    if paused:
        ph_near = ph_known = {}
    elif not photon_given and why.get("osm") != "budget":  # coupé par le temps limite : ce n'est pas une panne
        if ph_near or ph_known:
            _OSM["fails"] = 0
        else:
            _OSM["fails"] += 1
            if _OSM["fails"] >= 2:
                _OSM["fails"], _OSM["pause_until"] = 0, _t.time() + 300
    cands: List[Dict[str, Any]] = []
    for f in (ign_a or {}).get("features", []) or []:
        if (f.get("properties", {}).get("score") or 0) > 0.3:
            cands.append(from_ign_addr(f))
    for f in (ign_p or {}).get("features", []) or []:
        cands.append(from_ign_poi(f))
    for i, f in enumerate((ph_near or {}).get("features", []) or []):
        cands.append(from_photon(f, i, False))
    for i, f in enumerate((ph_known or {}).get("features", []) or []):
        cands.append(from_photon(f, i, True))
    pages = sorted(((wiki or {}).get("query") or {}).get("pages") or [], key=lambda p: p.get("index", 99))
    for i, pg in enumerate(pages):
        w = from_wiki(pg, i)
        if w:
            cands.append(w)
    sources: Dict[str, Any] = {"ign": bool(ign_a), "poi": bool(ign_p), "osm": bool(ph_near or ph_known), "wiki": bool(wiki)}
    if why:
        sources["why"] = why  # pourquoi une source a manqué (code HTTP, délai dépassé…)
    if not cands:
        # « 8 rue charles banaudi » sans réponse : un dernier essai sans le numéro
        bare = re.sub(r"^\s*\d+\s*(bis|ter)?\s*,?\s*", "", q, flags=re.I)
        if bare != q and len(bare) >= 3:
            return await search_full(client, bare, near, lang, limit, photon_in, budget)
        return {"results": [], "sources": sources}
    return {"results": [public(c) for c in rank(q, cands, near, limit)], "sources": sources}
