"""Les horaires (V14, ARCH-01) : les gares, les arrêts, les passages, la recherche d'une station et les trajets. Mêmes
adresses (/api/stations/…, /api/lines/…, /api/stop/…, /api/journey…).

Les modèles, les caches et ce qui sert à plusieurs domaines restent dans server.py : on les lit par `S`, au moment de
l'appel. Chargé à la fin de server.py, comme comptes_routes.py.
"""
import asyncio
import geo
import hashlib
import httpx
import json
import math
import re
import reliability
import time
import tripplan
import unicodedata
from datetime import datetime, timedelta
from fastapi import APIRouter, HTTPException, Query
from garename import gare_rank
from transit import MODE_META, alert_title, alert_when, alert_where, clean_alert_text, direction_names, line_neighbors, matches_direction, mock_headway, parse_hhmm, route_tables, short_alert, timetable_day, timetable_view
from typing import Any, List, Literal, Optional
from zoneinfo import ZoneInfo

import server as S

router = APIRouter()


def mock_nearby(lat, lon, mode: str = "metro") -> List[S.Station]:
    source = {"metro": S.MOCK_STATIONS, "rer": S.MOCK_RER_STATIONS, "train": S.MOCK_TRAIN_STATIONS, "bus": S.MOCK_BUS_STOPS, "tram": S.MOCK_TRAM_STOPS}[mode]
    prefix = "mock:" if mode == "metro" else f"mock:{mode}:"
    out = []
    for name, slat, slon, lines in source:
        out.append(S.Station(id=f"{prefix}{S.norm(name)}", name=name, lat=slat, lon=slon,
                           distance_m=round(S.haversine_m(lat, lon, slat, slon)),
                           lines=[S.mock_line(c) for c in dict.fromkeys(lines)]))
    out.sort(key=lambda s: s.distance_m)
    return out[:3]


def mock_all_stations() -> List[S.Station]:
    """Toutes les stations de démonstration (métro, RER, bus, tram), pour la recherche sans clé PRIM."""
    out: dict[str, S.Station] = {}
    for mode, source in (("metro", S.MOCK_STATIONS), ("rer", S.MOCK_RER_STATIONS), ("train", S.MOCK_TRAIN_STATIONS), ("bus", S.MOCK_BUS_STOPS), ("tram", S.MOCK_TRAM_STOPS)):
        prefix = "mock:" if mode == "metro" else f"mock:{mode}:"
        for name, slat, slon, lines in source:
            sid = f"{prefix}{S.norm(name)}"
            out.setdefault(sid, S.Station(id=sid, name=name, lat=slat, lon=slon, lines=[S.mock_line(c) for c in dict.fromkeys(lines)]))
    return list(out.values())


async def gtfs_lookup(net: str):
    """Pour chercher, trouver des arrêts proches, les lignes et les sens d'une station : l'index s'il existe, sinon le
    réseau entier (chargé à la demande)."""
    return S.stop_index(net) or await S.gtfs_net(net)


async def other_directions(station_id: str, line_id: str) -> dict:
    if station_id.startswith("gtfs:"):
        try:
            net, sid, rid = S.gtfs_ids(station_id, line_id)
            groups = (await S.gtfs_lookup(net)).direction_groups(sid, rid)
            return {"demo": False, "directions": [g["name"] for g in groups], "groups": groups}
        except Exception as e:  # noqa: BLE001
            S.logger.warning("directions %s failed: %s", station_id, e)
            return {"demo": True, "directions": [], "groups": []}
    if station_id.startswith("nav:") and not S.navitia_key():
        return {"demo": True, "directions": []}
    try:
        deps = await S.other_departures(station_id, line_id)
    except Exception as e:  # noqa: BLE001
        S.logger.warning("directions %s failed: %s", station_id, e)
        return {"demo": True, "directions": []}
    names = list(dict.fromkeys(d["destination"] for d in deps if d["destination"]))[:6]
    return {"demo": False, "directions": names, "groups": [{"name": n, "names": [n], "partial": []} for n in names]}


def merge_boards(boards: List[List[dict]], now: datetime, trains: str) -> List[dict]:
    """Les tableaux de deux parties d'une même gare (Paris Gare de Lyon : la gare des grandes lignes 87686006 et celle
    du RER 87686030), mêlés par heure, sans doublon ; minuit passé, 00:10 vient après 23:50."""
    base = now.hour * 60 + now.minute

    def at(r: dict) -> int:
        h, m = (int(x) for x in r["time"].split(":"))
        return (h * 60 + m - base + 120) % 1440

    seen, out = set(), []
    for r in sorted((r for b in boards for r in b), key=at):
        k = (r["time"], r.get("number"), r["dest"])
        if k not in seen:
            seen.add(k)
            out.append(r)
    return S.group_trains(out, trains)


async def gare_twins(gid: str) -> List[str]:
    """V14 (21/12) : les autres codes de la même gare — même nom, à moins de 800 m (la gare souterraine du RER)."""
    if not gid.startswith("sncf:"):
        return []
    try:
        import garelist
        allg = await S.garelist_rows()
        me = next((g for g in allg if g["uic"] == gid[5:]), None)
        if not me:
            return []
        name = garelist._plain(me["name"])
        return [f"sncf:{g['uic']}" for g in allg if g["uic"] != me["uic"] and garelist._plain(g["name"]) == name
                and garelist._dist(me["lat"], me["lon"], g["lat"], g["lon"]) < 800][:2]
    except Exception as e:  # noqa: BLE001
        S.logger.warning("gare_twins %s : %s", gid, e)
        return []


def gare_kinds(gid: str) -> str:
    """V11 suite, point 4 : les trains d'une gare, sous son nom (« TGV INOUI · TER · Intercités »), d'après l'index public."""
    if not gid.startswith("sncf:") or not (net := S.sncf_net()) or not (idx := S.stop_index(net)) or not (sid := S.sncf_station(gid[5:])):
        return ""
    kinds: list[str] = []
    for r in idx.station_lines(sid):
        if r.get("mode") != "train":  # les cars des gares routières (« K7 », « E04 ») ne sont pas des trains
            continue
        k = S.train_kind(r)
        if k and k not in kinds and k != "Train" and not re.match(r"(?i)^(inconn|unknown|autre)", k):
            kinds.append(k)
    return " · ".join(kinds[:4])


async def garelist_rows() -> List[dict]:
    import garelist
    g = S._GARELIST
    now = time.time()
    if not g["rows"] and S.GARELIST_FILE.exists():
        try:
            saved = json.loads(S.GARELIST_FILE.read_text())
            g["rows"], g["at"] = saved.get("rows") or [], float(saved.get("at") or 0)
        except Exception as e:  # noqa: BLE001
            S.logger.warning("liste des gares illisible : %s", e)
    if (g["rows"] and now - g["at"] < 7 * 86400) or now - g["tried"] < 1800:
        return g["rows"]
    g["lock"] = g["lock"] or asyncio.Lock()
    async with g["lock"]:
        if (g["rows"] and time.time() - g["at"] < 7 * 86400) or time.time() - g["tried"] < 1800:
            return g["rows"]
        g["tried"] = time.time()
        try:
            async with httpx.AsyncClient(timeout=25, follow_redirects=True) as c:
                r = await c.get(garelist.URL)
            r.raise_for_status()
            rows = garelist.parse_csv(r.text)
            if len(rows) < 500:  # un fichier tronqué ou d'une autre forme : on garde l'ancien
                raise ValueError(f"{len(rows)} gares seulement")
            g["rows"], g["at"] = rows, time.time()
            S.GARELIST_FILE.parent.mkdir(parents=True, exist_ok=True)
            S.GARELIST_FILE.write_text(json.dumps({"at": g["at"], "rows": rows}))
            S.logger.info("liste des gares : %d gares", len(rows))
        except Exception as e:  # noqa: BLE001
            S.logger.warning("liste des gares (Gares & Connexions) : %s", e)
    return g["rows"]


@router.get("/gares")
async def list_gares(q: str = Query("", max_length=80), lat: Optional[float] = Query(None, ge=-90, le=90), lon: Optional[float] = Query(None, ge=-180, le=180)):
    """Grandes gares proposées (style « Gare ») ; avec une clé SNCF, toutes les gares de France par leur nom.
    V11 suite, point 4 : jusqu'à 30 gares (dès 2 lettres), chacune avec ses trains."""
    qn = S.norm(q)
    out = [{"id": i, "name": n} for i, n in S.GARES if not qn or qn in S.norm(n)]
    if len(qn) >= 2 and not S.sncf_key() and (net := S.sncf_net()) and (idx := S.stop_index(net)):
        # V10 : toutes les gares de France, depuis l'index du fichier SNCF public (sans clé)
        for st in idx.search(q, limit=30):
            m = re.search(r"(\d{8})$", st["id"])
            if m and not any(o["id"] == f"sncf:{m.group(1)}" for o in out):
                out.append({"id": f"sncf:{m.group(1)}", "name": st["name"]})
    if len(qn) >= 2 and S.sncf_key():
        try:
            async with httpx.AsyncClient(timeout=10) as c:
                r = await c.get("https://api.sncf.com/v1/coverage/sncf/places", params={"q": q, "type[]": "stop_area", "count": 20},
                                auth=(S.sncf_key(), ""))
            for pl in r.json().get("places", []):
                sid = pl.get("id", "").split(":")[-1]
                if sid.isdigit() and not any(o["id"] == f"sncf:{sid}" for o in out):
                    out.append({"id": f"sncf:{sid}", "name": pl.get("name", "")})
        except Exception as e:  # noqa: BLE001
            S.logger.info("recherche de gare : %s", e)
    # V14 (HOR-03, 20/12) : les gares du RER et du Transilien (absentes du fichier des trains) : toutes les gares de
    # voyageurs. Avec la position de la station (lat, lon), sa gare à moins de 600 m passe en premier.
    near_id = None
    try:
        import garelist
        allg = await S.garelist_rows() if (len(qn) >= 2 or (lat is not None and lon is not None)) else []
        if lat is not None and lon is not None and (ng := garelist.nearest(allg, lat, lon)):
            near_id = f"sncf:{ng['uic']}"
            out = [o for o in out if o["id"] != near_id]
            out.insert(0, {"id": near_id, "name": ng["name"]})
        if len(qn) >= 2:
            for ng in garelist.search(allg, q, limit=20):
                if not any(o["id"] == f"sncf:{ng['uic']}" for o in out):
                    out.append({"id": f"sncf:{ng['uic']}", "name": ng["name"]})
    except Exception as e:  # noqa: BLE001
        S.logger.warning("recherche dans la liste des gares : %s", e)
    # puis la gare au nom exact d'abord : la page d'une gare prend le premier résultat ; « Ermont - Eaubonne » (espaces
    # autour du tiret, nom de la station) doit retrouver « Ermont-Eaubonne » avant une gare qui le contient
    if qn:
        out.sort(key=lambda o: (0 if o["id"] == near_id else 1, gare_rank(qn, str(o.get("name") or ""))))
    out = out[:30]
    for o in out:
        try:
            o["kinds"] = S.gare_kinds(o["id"]) if o["id"].startswith("sncf:") else ("Grandes lignes · Régional" if o["id"].startswith("ch:") else "")
        except Exception:  # noqa: BLE001
            o["kinds"] = ""
    return {"gares": out, "realtime": bool(S.sncf_key() or S.sncf_net())}


@router.get("/gares/board")
async def gare_board(id: str = Query(..., max_length=40), board: Literal["departs", "arrivees"] = "departs",
                     trains: Literal["tous", "grandes", "rer"] = "tous"):
    """V11 (D17) : le tableau d'une grande gare pour l'appli (Horaires › une gare) : départs ou arrivées, avec
    l'heure prévue, le train, la destination (ou la provenance), la voie si la gare l'annonce, le retard, supprimé."""
    if not re.fullmatch(r"(sncf:\d{8}|ch:\d{5,9})", id):
        raise HTTPException(status_code=400, detail="gare inconnue")
    now = datetime.now(S.PARIS)
    twins = await S.gare_twins(id)
    # V14 (HOR-07) : une gare qui ne répond pas le dit (502 : « La gare ne répond pas », Réessayer), jamais de faux trains
    try:
        if twins:
            got = [g for g in await asyncio.gather(*(S.gare_rows(g, now, board, trains) for g in [id, *twins]), return_exceptions=True)
                   if not isinstance(g, BaseException)]
            if not got:
                raise S.GareDown("aucune partie de la gare")
            live = [r for r, d in got if not d]
            rows, demo = (S.merge_boards(live, now, trains), False) if live else got[0]
        else:
            rows, demo = await S.gare_rows(id, now, board, trains)
    except S.GareDown as e:
        raise HTTPException(502, "Gare indisponible") from e
    return {"id": id, "board": board, "trains": trains, "rows": rows, "demo": demo, "source": "CFF" if id.startswith("ch:") else "SNCF",
            "updated": now.strftime("%H:%M")}


def idf_none_near(lat: float, lon: float, mode: str) -> bool:
    """Aucune station de ce mode (métro, RER, train, tram) dans le rayon de recherche, d'après l'index local d'IDFM
    (avec 25 % de marge) ? Faux si l'index n'est pas là : on demande alors à PRIM comme avant."""
    ix = S.stop_index("idf")
    if not ix:
        return False
    reach = MODE_META[mode]["radius"] * 1.25
    dlat = reach / 111000
    for k, st in ix.stations.items():
        if abs(st["lat"] - lat) > dlat or S.haversine_m(lat, lon, st["lat"], st["lon"]) > reach:
            continue
        for x in ix.station_lines(k):
            code = x["code"][1:] if x["mode"] == "metro" and re.fullmatch(r"M\d+b?", x["code"]) else x["code"]
            if S.repair_mode(code, x["mode"]) == mode:
                return False
    return True


@router.get("/stations/nearby")
async def stations_nearby(lat: float, lon: float, mode: S.Mode = "metro"):
    nets = S.networks_at(lat, lon)
    if nets[0] != "idf":  # Nancy, Nice, Lausanne… : leur propre source d'horaires ; aux frontières (Monaco, Menton,
        # Nice), les réseaux voisins qui desservent aussi l'endroit sont ajoutés
        first = await S.other_nearby(nets[0], lat, lon, mode)
        for other in [n for n in nets[1:3] if n != "idf"]:
            try:
                more = await S.other_nearby(other, lat, lon, mode)
            except Exception:  # noqa: BLE001
                S._quiet()  # V14 (STAB-01) : comptée, plus avalée sans trace
                continue
            if more.get("demo") or more.get("loading"):
                continue
            seen = {st["id"] for st in first["stations"]}
            first["stations"] = sorted(first["stations"] + [st for st in more["stations"] if st["id"] not in seen], key=lambda st: st["distance_m"])
        return first
    demo = S.prim_key() is None
    stations: List[S.Station] = []
    key = f"nearby:{round(lat, 3)}:{round(lon, 3)}:{mode}"  # les arrêts ne bougent pas : un appel PRIM par jour suffit
    if not demo and (hit := S.cache_get(key)) is not None:
        stations = hit
    elif not demo and mode != "bus" and S.idf_none_near(lat, lon, mode):
        # V10 (vitesse) : l'index des stations d'IDFM dit qu'il n'y a aucune gare de ce mode à portée — inutile
        # d'attendre PRIM (jusqu'à 6 s pour le RER : deux questions de suite quand la première revient vide)
        S.cache_set(key, [], 86400)
    elif not demo:
        try:
            stations = await S.prim_nearby(lat, lon, mode)
            S.cache_set(key, stations, 86400)
        except Exception as e:
            S.logger.warning("PRIM nearby (%s) failed: %s", mode, e)
            demo = True
    if demo:
        stations = S.mock_nearby(lat, lon, mode)
    return {"demo": demo, "mode": mode, "stations": [
        {**s.model_dump(), "walk_minutes": S.walk_minutes(s.distance_m)} for s in stations]}


CUT_NAME = 16  # certains réseaux de bus coupent leurs destinations à 16 lettres


def ends_here(dest: str, here: str) -> bool:
    """V13 (09/12, Malo à Saint-Lazare) : ce train finit ici (« Paris Saint-Lazare » vu depuis « Saint-Lazare » ou
    « Haussmann Saint-Lazare ») : il arrive, il ne part pas. Les mots distinctifs de la destination sont tous dans le nom
    de l'arrêt (sans « gare », « Paris », « de »…)."""
    a, b = S.norm(dest), S.norm(here)
    if not a or not b:
        return False
    if a == b:
        return True
    def words(x: str) -> set:
        x = unicodedata.normalize("NFKD", re.sub(r"\(.*?\)", "", x or "")).encode("ascii", "ignore").decode().lower()
        return {w for w in re.split(r"[^a-z0-9]+", x) if w and w not in S._HERE_GENERIC}
    wa, wb = words(dest), words(here)
    if len(dest.strip()) == CUT_NAME and len(wa) >= 2 and not wa <= wb:
        # V14 (HOR-06, les bus d'Ermont) : « Gare d'Ermont Ea », le nom coupé à 16 lettres de « Gare d'Ermont - Eaubonne »
        last = re.split(r"[^a-z0-9]+", unicodedata.normalize("NFKD", dest).encode("ascii", "ignore").decode().lower().strip())[-1]
        return wa - {last} <= wb and any(w.startswith(last) for w in wb)
    return bool(wa) and wa <= wb


def group_by_destination(deps: List[dict], here: str, now: datetime, keep: int = 2, dirs: int = 2) -> List[dict]:
    """Les deux prochains départs de chaque direction (Autour de moi). V11 suite n°2, bug 5 : les directions sont
    regroupées par leur nom simplifié (« Cergy le Haut » et « Cergy-le-Haut » sont la même), sinon le 2e départ d'une
    direction tombait une heure plus loin (16:20 au lieu du train suivant, rangé sous l'autre orthographe)."""
    by_dest: dict[str, list] = {}
    names: dict[str, str] = {}
    for d in sorted(deps, key=lambda d: d["time"]):
        dest = S.clean_place(d["destination"]) or "?"
        key = S.norm(dest)
        if S.ends_here(dest, here):  # le terminus, c'est ici : ces trains-là arrivent, ils ne repartent pas
            continue
        names.setdefault(key, dest)
        by_dest.setdefault(key, []).append(max(0, round((d["time"] - now).total_seconds() / 60)))
    return [{"destination": names[k], "minutes": v[:keep]} for k, v in sorted(by_dest.items(), key=lambda kv: kv[1][0])][:dirs]


@router.get("/around")
async def around(lat: float, lon: float):
    """Les prochains passages autour du téléphone, là où il est : les arrêts les plus proches (un par mode, à distance de
    marche), leurs lignes et, pour chaque sens, les deux prochains départs. Pour la page Téléphone, sans rien régler."""
    now = datetime.now(S.net_tz(S.network_at(lat, lon)))
    found: list = []
    res = await asyncio.gather(*[S.stations_nearby(lat, lon, m) for m in ("metro", "rer", "train", "tram", "bus")], return_exceptions=True)
    demo = False
    for m, r in zip(("metro", "rer", "train", "tram", "bus"), res):
        if isinstance(r, Exception) or r.get("loading"):
            continue
        demo = demo or bool(r.get("demo"))
        sts = [x for x in r.get("stations", []) if x["distance_m"] <= S.AROUND_REACH[m]]
        if sts:
            found.append(sts[0])
    found.sort(key=lambda x: x["distance_m"])
    # une même gare peut sortir pour deux modes (RER et Transilien) : une seule fois
    seen: set = set()
    picked = []
    for st in found:
        if st["id"] in seen:
            continue
        seen.add(st["id"])
        picked.append(st)
    picked = picked[:3]

    async def lines_of(st: dict) -> dict:
        station = S.Station(**{k: st[k] for k in ("id", "name", "lat", "lon", "distance_m", "lines") if k in st})

        # V11 suite n°2 (fluidité) : les lignes d'un arrêt demandées en même temps (avant : l'une après l'autre, 15 s à froid)
        async def one(ln) -> dict:
            try:
                deps, _ = await S.fetch_stop_departures(station, ln, None, True, now)
            except Exception:  # noqa: BLE001
                deps = []
            return {"line": ln.model_dump(), "directions": S.group_by_destination(deps, station.name, now)}

        out = list(await asyncio.gather(*[one(ln) for ln in station.lines[:3]]))
        return {"id": station.id, "name": station.name, "distance_m": station.distance_m, "walk_minutes": S.walk_minutes(station.distance_m), "lines": out}

    stations = await asyncio.gather(*[lines_of(st) for st in picked])
    merged: list = []  # « Nation » métro et « Nation » RER : un seul bloc
    for st in stations:
        same = next((o for o in merged if S.norm(o["name"]) == S.norm(st["name"])), None)
        if same:
            same["lines"] += st["lines"]
        else:
            merged.append(st)
    return {"demo": demo, "stations": merged}


def same_name_stops(station: "Station", room: int) -> list:
    """Les arrêts du même nom à moins de 250 m d'une station d'un réseau GTFS (l'arrêt de bus devant la station de
    métro) et leurs lignes que la station n'a pas : [(Station, Line)], au plus `room`."""
    if room <= 0:
        return []
    try:
        net, sid, _ = S.gtfs_ids(station.id)
        ix = S.stop_index(net)
    except Exception:  # noqa: BLE001
        S._quiet()  # V14 (STAB-01) : comptée, plus avalée sans trace
        return []
    if not ix:
        return []
    from gtfs import norm as gnorm
    me = ix.resolve(sid)
    n = gnorm(station.name)
    have = {l.id for l in station.lines}
    out = []
    for k, st in ix.stations.items():
        if k == me or not n or ix._norm.get(k) != n:
            continue
        if S.haversine_m(station.lat, station.lon, st["lat"], st["lon"]) > 250:
            continue
        sib = S.Station(id=f"gtfs:{net}:{k}", name=st["name"], lat=st["lat"], lon=st["lon"], distance_m=0, lines=[])
        for r in ix.station_lines(k):
            lid = f"gtfs:{net}:{r['id']}"
            if lid in have:
                continue
            have.add(lid)
            mode = r.get("mode") if r.get("mode") in ("metro", "rer", "train", "bus", "tram") else "bus"
            out.append((sib, S.Line(id=lid, code=r["code"], color=r.get("color") or "#000000", text_color=r.get("text_color") or "#FFFFFF", mode=mode)))
            if len(out) >= room:
                return out
    return out


def _linked_stop(net: str, station: "Station", ln: "Line") -> "Station":
    """La station reliée (poles.py) où passe cette ligne, si la station elle-même ne l'a pas ; sinon la station."""
    key = (station.id, ln.id)
    if key in S._LINE_STOP:
        return S._LINE_STOP[key] or station
    found = None
    try:
        import poles
        ix = S.stop_index(net)
        sid = station.id.split(":", 2)[2] if net != "idf" else station.id.split(":", 1)[1]
        rid = ln.id.split(":", 2)[2] if net != "idf" else ln.id.split("line:", 1)[-1]
        me = ix.station(sid) if ix else None
        if me and not any(r.get("id") == rid for r in ix.station_lines(sid)):
            here = {"id": station.id, "name": me["name"], "lat": me["lat"], "lon": me["lon"]}
            by = S._link_stations(net)
            names = S.official_links().get(poles.key(me["name"]), ()) if net == "idf" else (poles.key(me["name"]),)
            reach = poles.MAX_POLE_M if net == "idf" else poles.MAX_TWIN_M
            near = sorted((poles.dist(here, o), o["id"], o) for n in names for o in by.get(n, ()) if o["id"] != station.id and any(x["id"] == ln.id for x in o["lines"]))
            if near and near[0][0] <= reach:
                o = near[0][2]
                found = S.Station(id=o["id"], name=o["name"], lat=o["lat"], lon=o["lon"], distance_m=0, lines=[])
    except Exception as e:  # noqa: BLE001
        S.logger.info("station reliée %s %s : %s", station.id, ln.id, e)
    if len(S._LINE_STOP) > 5000:
        S._LINE_STOP.clear()
    S._LINE_STOP[key] = found
    return found or station


def stop_id_for(station_id: str, line_id: str) -> str:
    """Le même choix quand on n'a que des identifiants (fiche horaire, directions, arrêts voisins)."""
    if not station_id.startswith(("idfmap:", "gtfs:")) or not line_id:
        return station_id
    return line_stop(S.Station(id=station_id, name="", lat=0, lon=0, distance_m=0, lines=[]), S.Line(id=line_id, code="")).id \
        if station_id.startswith("idfmap:") or line_id.startswith(":".join(station_id.split(":", 2)[:2]) + ":") else station_id


def station_name(station_id: str) -> str:
    """Le nom d'une station d'après l'index du serveur ("" si on ne le connaît pas)."""
    try:
        if station_id.startswith("gtfs:"):
            _, net, sid = station_id.split(":", 2)
        else:
            net, sid = "idf", "IDFM:" + station_id.split("IDFM:", 1)[1] if "IDFM:" in station_id else station_id.split(":", 1)[-1]
        ix = S.stop_index(net)
        return ((ix.station(sid) if ix else None) or {}).get("name") or ""
    except Exception:  # noqa: BLE001
        S._quiet()
        return ""


def drop_here(data: dict, here: str) -> dict:
    """V14 (HOR-06, 22/12 : à Gare de Lyon, « → Gare de Lyon ») : le sens dont le terminus est la station même n'est pas un
    départ. S'il n'y avait que lui, on ne touche à rien."""
    groups = data.get("groups") or []
    if not here or not groups:
        return data
    keep = []
    for g in groups:
        names = [n for n in g.get("names") or [g["name"]] if not ends_here(n, here)]
        if not names:
            continue
        keep.append(g if not ends_here(g["name"], here) else {**g, "name": names[0], "names": names, "partial": [x for x in g.get("partial") or [] if x in names[1:]]})
    if not keep or len(keep) == len(groups) and all(a is b for a, b in zip(keep, groups)):
        return data
    return {**data, "groups": keep, "directions": [g["name"] for g in keep]}


def line_stop(station: "Station", ln: "Line") -> "Station":
    """L'arrêt où lire une ligne : la station elle-même si la ligne est de son réseau ; sinon l'arrêt le plus proche (moins
    de 500 m) du réseau de la ligne qui la dessert (la gare SNCF à côté de l'arrêt du tram). Gardé en mémoire."""
    if station.id.startswith("idfmap:") and ln.id.startswith("line:"):
        # V14 (MAP-10) : les métros de « Châtelet - Les Halles » se lisent à « Châtelet » et aux « Halles »
        return _linked_stop("idf", station, ln)
    if not ln.id.startswith("gtfs:"):
        return station
    parts = ln.id.split(":", 2)
    if len(parts) < 3:
        return station
    lnet, rid = parts[1], parts[2]
    if station.id.startswith(f"gtfs:{lnet}:"):
        return _linked_stop(lnet, station, ln)  # V14 (MAP-11) : le métro B de « Jean Macé », dont l'arrêt est celui du tram
    key = (station.id, ln.id)
    if key in S._LINE_STOP:
        return S._LINE_STOP[key] or station
    found = None
    try:
        ix = S.stop_index(lnet)
        if ix:
            best = None
            for k, st in ix.stations.items():
                if abs(st["lat"] - station.lat) > 0.006 or abs(st["lon"] - station.lon) > 0.009:
                    continue
                d = S.haversine_m(station.lat, station.lon, st["lat"], st["lon"])
                if d <= 500 and (best is None or d < best[0]) and any(r.get("id") == rid for r in ix.station_lines(k)):
                    best = (d, k, st)
            if best:
                found = S.Station(id=f"gtfs:{lnet}:{best[1]}", name=best[2]["name"], lat=best[2]["lat"], lon=best[2]["lon"], distance_m=0, lines=[])
    except Exception as e:  # noqa: BLE001
        S.logger.info("line_stop %s %s : %s", station.id, ln.id, e)
    if len(S._LINE_STOP) > 5000:
        S._LINE_STOP.clear()
    S._LINE_STOP[key] = found
    return found or station


def dedupe_lines(pairs: list) -> list:
    """La même ligne demandée deux fois au même arrêt : gardée une fois."""
    seen, out = set(), []
    for st, ln in pairs:
        if (st.id, ln.id) not in seen:
            seen.add((st.id, ln.id))
            out.append((st, ln))
    return out


def merge_same_code(lines: list) -> list:
    """« P4 » deux fois dans la fiche (deux itinéraires SNCF du même nom et de la même couleur) : une seule ligne, avec
    les sens des deux, les plus proches d'abord."""
    out: list = []
    at: dict = {}
    for x in lines:
        ln = x["line"]
        k = (ln.get("code"), (ln.get("color") or "").upper(), ln.get("mode"))
        if k in at:
            y = out[at[k]]
            dirs = {d["destination"]: d for d in y["directions"]}
            for d in x["directions"]:
                if d["destination"] in dirs:
                    dirs[d["destination"]]["minutes"] = sorted(set(dirs[d["destination"]]["minutes"]) | set(d["minutes"]))[:5]
                else:
                    y["directions"].append(d)
            y["directions"].sort(key=lambda d: d["minutes"][0] if d.get("minutes") else 9999)
        else:
            at[k] = len(out)
            out.append(x)
    return out


@router.get("/stop/warm")
async def stop_warm(lat: float = Query(ge=-90, le=90), lon: float = Query(ge=-180, le=180), r: float = 800):
    """V14 (21/12, Malo : « extrêmement long pour obtenir les horaires sur les stations en général ») : la carte, une
    fois immobile, dit au serveur où elle regarde ; il lit d'avance les horaires des arrêts à l'écran (en arrière-plan,
    réponse immédiate). Le toucher d'une station trouve alors ses horaires déjà prêts."""
    try:
        res = await S.map_stops(lat, lon, max(150.0, min(1500.0, r)), 1)
    except Exception as e:  # noqa: BLE001
        S.logger.info("stop/warm : %s", e)
        return {"nets": []}
    if not isinstance(res, dict):
        return {"nets": []}
    need: dict = {}
    for st in (res.get("stations") or [])[:80]:
        if str(st.get("id", "")).startswith("gtfs:"):
            try:
                n, sid, _ = S.gtfs_ids(st["id"])
            except ValueError:
                continue
            need.setdefault(n, set()).add(sid)
    if "lyon" in need:
        asyncio.create_task(S.grandlyon_feed())  # le direct de Lyon déjà lu quand on touche une station
    if "hongkong" in need:  # celui des stations de métro à l'écran, dans l'ordre reçu
        S.hk_warm([S.gtfs_ids(st["id"])[1] for st in res.get("stations") or [] if str(st.get("id", "")).startswith("gtfs:hongkong:")])
    for n, ids in need.items():
        if n not in S.NETWORKS:
            continue
        try:
            await S.gtfs_net(n, wait=0, need=ids)
        except S.GtfsLoading:
            pass
        except Exception as e:  # noqa: BLE001
            S.logger.info("stop/warm %s : %s", n, e)
    return {"nets": sorted(need)}


def traffic_line(alerts: list, also: Optional[list] = None) -> dict:
    """L'alerte la plus grave d'une station, en une phrase. V14 (FICHE-02, 22/12 : « RER A : RER A: Adaptation… ») : le nom
    de la ligne une seule fois ; `code`, `color` : la pastille de la ligne, et `n` : combien d'alertes en tout."""
    a = sorted(alerts, key=lambda x: -int(x.get("level") or 0))[0]
    label = (a.get("line_labels") or [""])[0]

    def bare(x: str) -> str:
        if label:
            x = re.sub(rf"^(?:{re.escape(label)}|{re.escape(label.split()[-1])})\s*[:\-–]\s*", "", x, flags=re.I)
        return x[:1].upper() + x[1:]
    now = datetime.now(S.PARIS)

    def one(x: dict) -> dict:
        """V14 (ALERTE-02) : une info rangée, pour la feuille : le titre, quand, où, tout le texte."""
        place = alert_where(x)
        return {"line": (x.get("lines") or [None])[0], "title": alert_title(x, now), "when": alert_when(x.get("periods") or [], now),
                "place": place, "full": bare(x.get("full") or x.get("text") or x.get("short") or "") if x is a else (x.get("full") or x.get("text") or ""),
                "level": int(x.get("level") or 0)}
    rest = [x for x in [*alerts, *(also or [])] if x is not a]
    # `text` : la phrase entière (la fiche la montre sur une ligne, et en entier quand on la touche) ; `short` : la courte
    tiny, full = bare(a.get("tiny") or ""), bare(a.get("short") or a.get("tiny") or "")
    return {"normal": False, "text": f"{label} : {full}" if label else full, "short": tiny, "level": int(a.get("level") or 1),
            "line": (a.get("lines") or [None])[0], "n": len(alerts), "info": one(a), "more": [one(x) for x in rest[:12]]}


@router.post("/stop/next")
async def stop_next(station: S.Station, split: int = 0):
    """V11 (C08 · D30) : la fiche courte d'une station touchée sur la carte — pour chaque ligne (quatre au plus) et chaque
    sens, les deux prochains départs en minutes. Même lecture que « Autour de moi », partagée par le cache des départs."""
    now = datetime.now(S.station_tz(station.id))
    # 16/12 (Malo, Foch à Lyon : fiche vide, « A » en double) : un grand réseau de province ne garde en mémoire que les
    # horaires des arrêts déjà demandés. Au premier toucher d'un nouvel arrêt, on attend son chargement quelques secondes
    # (comme les horaires de Paris, qui arrivent tout de suite), puis on dit « en chargement » : l'appli redemande seule.
    loading = False
    partial = False
    # V14 (21/12, Malo à la gare d'Orléans : « extrêmement long », 8 s mesurées) : le rond de la carte réunit le tram de
    # l'agglomération et les trains SNCF (A, K1, P4, P8) ; les lignes SNCF étaient cherchées à l'arrêt du tram, sans
    # rien trouver, en attendant le réseau d'Orléans. Chaque ligne est maintenant lue à l'arrêt de son propre réseau
    # (le plus proche, à moins de 500 m), et une gare montre jusqu'à six lignes.
    pairs = S.dedupe_lines([(S.line_stop(station, ln), ln) for ln in station.lines[:48 if split >= 2 else 8]])
    if station.id.startswith("gtfs:") and not split:  # V14 (UX-31) : la nouvelle fiche a les bus dans leur propre arrêt
        # 16/12 (Masséna à Lyon : la station du métro et, à 80 m, l'arrêt de bus « Masséna » : deux ronds) : comme à
        # Paris, la fiche d'une station montre aussi les bus des arrêts du même nom tout à côté (moins de 250 m)
        pairs += S.same_name_stops(station, 8 - len(pairs))
    # la ligne est lue dans le réseau de la ville quand il la connaît, et montrée telle que la carte l'a demandée
    shown: dict = {}
    twins = []
    for st, ln in pairs:
        t = S.city_twin(st, ln)
        shown[(t[0].id, t[1].id)] = ln
        twins.append(t)
    pairs = S.dedupe_lines(twins)
    by_net: dict = {}
    for st, _ in pairs:
        if st.id.startswith("gtfs:"):
            try:
                n, sid, _ = S.gtfs_ids(st.id)
            except ValueError:
                continue
            by_net.setdefault(n, set()).add(sid)
    for net, need in by_net.items():
        try:
            if net not in S.NETWORKS:
                continue
            hit = S._GTFS.get(net)
            have = None if hit is None else hit[1].keep
            if hit is not None and have is not None and not need <= have:
                # V14 (PERF-02, 21/12, Malo : « 10 s c'est trop long, 0,5 s max » ; mesuré : 8 s à Valmy, Lyon) : le
                # réseau est déjà là mais pas tous les arrêts demandés : on répond tout de suite avec ce qu'il a, la
                # suite se lit en arrière-plan et l'appli redemande (« partial »)
                try:
                    # V14 (PERF-03) : le fichier est découpé, les arrêts manquants viennent d'être lus : ils comptent déjà
                    have = (await S.gtfs_net(net, wait=0, need=need)).keep or have
                except S.GtfsLoading:
                    pass
                keep = [(st, ln) for st, ln in pairs if not st.id.startswith(f"gtfs:{net}:") or S.gtfs_ids(st.id)[1] in have]
                partial = partial or len(keep) < len(pairs)
                pairs = keep
            else:
                # un réseau pas encore lu : on attend un peu s'il est seul ; à côté d'autres lignes prêtes, on répond
                # sans lui (« partial ») et l'appli redemande
                await S.gtfs_net(net, wait=S.STOP_NEXT_WAIT if len(by_net) == 1 else 1.0, need=need)
        except S.GtfsLoading:
            others = [(st, ln) for st, ln in pairs if not st.id.startswith(f"gtfs:{net}:")]
            partial = partial or bool(others)
            pairs = others
        except Exception as e:  # noqa: BLE001
            S.logger.info("stop/next %s : %s", station.id, e)
    loading = not pairs and bool(by_net)
    if loading:
        return {"id": station.id, "name": station.name, "lines": [], "traffic": None, "loading": True}

    # V14 (HOR-08) : une gare et ses bus (jusqu'à 48 lignes) : les passages de tout l'arrêt lus en une seule demande, puis
    # rangés par ligne (une demande par ligne sinon : le quota d'Île-de-France Mobilités n'y tiendrait pas)
    if split >= 2 and sum(1 for _, ln in pairs if ln.id.startswith("line:")) > 4:
        await S.prim_stop_all(pairs)

    # V11 suite n°2 (fluidité) : les lignes et l'info trafic demandées en même temps (avant : l'une après l'autre)
    async def one(st, ln) -> dict:
        try:
            deps, _ = await S.fetch_stop_departures(st, ln, None, True, now)
        except Exception:  # noqa: BLE001
            deps = []
        # 16/12 (Malesherbes à 12 min à pied, trains à 2, 3, 5 et 7 min : pas de « Partez dans… ») : cinq passages par
        # sens, pour trouver le premier qu'on peut attraper en marchant
        out = {"line": shown.get((st.id, ln.id), ln).model_dump(), "directions": S.group_by_destination(deps, st.name, now, keep=5, dirs=4 if st.id.startswith("gtfs:hongkong:") else 2)}  # Sha Tin : Admiralty, Lo Wu et Lok Ma Chau
        # V14 (HOR-09) : « En direct » seulement quand le premier passage de ce sens l'est vraiment (la nuit : horaires prévus)
        first: dict = {}
        for d in sorted((d for d in deps if d["time"] >= now - timedelta(minutes=1)), key=lambda d: d["time"]):
            first.setdefault(S.norm(S.clean_place(d["destination"]) or "?"), d)
        for x in out["directions"]:
            x["rt"] = bool((first.get(S.norm(x["destination"])) or {}).get("realtime"))
        hk = S.hk_state(st.id, ln.id)  # V14 (VILLE-02) : « pas de direct » quand la source ne répond pas
        return {**out, "live": hk["state"]} if hk else out

    async def no_alerts() -> list:
        return []

    # 16/12 : l'info trafic ne vient que de PRIM (Île-de-France) ; ailleurs on ne sait pas, et on ne dit plus « trafic
    # normal » (Lyon l'affichait : la demande à PRIM échouait, et « aucune alerte » passait pour « tout va bien »)
    idf_lines = [l for l in station.lines[:4 if split < 2 else 10] if l.mode != "bus" and l.id.startswith("line:IDFM:")]
    want_alerts = S.prim_key() is not None and bool(idf_lines)
    out_t, raw_alerts = await asyncio.gather(asyncio.gather(*[one(st, ln) for st, ln in pairs]), S.lines_alerts(idf_lines) if want_alerts else no_alerts())
    out = S.merge_same_code(list(out_t))
    if "lyon" in by_net and S.grandlyon_pending():
        partial = True  # les horaires prévus tout de suite ; l'appli redemande et trouve le direct
    if "hongkong" in by_net and any(x.get("live") == "wait" for x in out):
        partial = True  # le direct de Hong Kong arrive : l'appli redemande
    # l'état du trafic des lignes de la station (info trafic gardée 5 min par ligne) : « normal », le texte court de
    # la perturbation en cours, ou rien quand on ne sait pas (sans clé PRIM, ou hors Île-de-France)
    traffic = None
    if want_alerts:
        alerts = [a for a in raw_alerts if not a.get("upcoming") and a.get("level", 0) >= 1]
        traffic = {"normal": True} if not alerts else traffic_line(alerts, [a for a in raw_alerts if a.get("upcoming")])
    elif "hongkong" in by_net:
        traffic = S.hk_traffic(pairs)
    return {"id": station.id, "name": station.name, "lines": out, "traffic": traffic, **({"partial": True} if partial else {})}


@router.get("/stations/directions")
async def station_directions(station_id: str, line_id: str, lat: Optional[float] = None, lon: Optional[float] = None, name: str = ""):
    here = name or station_name(station_id)
    station_id = stop_id_for(station_id, line_id)  # V14 (MAP-10, MAP-11) : la ligne d'une station reliée
    return drop_here(await _station_directions(station_id, line_id, lat, lon), here)


async def _station_directions(station_id: str, line_id: str, lat: Optional[float] = None, lon: Optional[float] = None) -> dict:
    if station_id.startswith(("ch:", "nav:", "gtfs:")):
        return await S.other_directions(station_id, line_id)
    if station_id.startswith("mock:") or line_id.startswith("mock:") or S.prim_key() is None:
        code = line_id.split(":", 2)[2] if line_id.startswith("mock:line:") else line_id.split(":")[-1]
        dirs = S.MOCK_LINES.get(code, ("", "", []))[2]
        return {"demo": True, "directions": dirs, "groups": [{"name": n, "names": [n], "partial": []} for n in dirs]}
    try:
        # V12 (correction) : depuis V12, « Autour, à pied » (Mes lieux) donne les arrêts du fichier d'IDFM (« idfmap:IDFM:71408 »),
        # que PRIM ne connaît pas (404 → « Les deux directions s'afficheront » pour toutes les lignes) : on passe d'abord par
        # son vrai identifiant, comme pour suivre une ligne
        if station_id.startswith("idfmap:"):
            # V12.0.3 : la zone d'arrêt de cette ligne-là (le numéro de la carte n'est pas toujours celui de PRIM)
            station_id = (await S.idf_stop_for_line(S.Station(id=station_id, name="", lat=lat, lon=lon), S.Line(id=line_id, code=""))
                          if lat is not None and lon is not None else await S.resolve_idfmap(station_id, "", lat, lon))
        groups = await S.prim_direction_groups(station_id, line_id, lat, lon)
        return {"demo": False, "directions": [g["name"] for g in groups], "groups": groups}
    except Exception as e:
        S.logger.warning("PRIM directions failed: %s", e)
        raise HTTPException(502, "Directions unavailable")


async def prim_all_lines(stop_area_id: str) -> List[S.Line]:
    key = f"alllines:{stop_area_id}"
    if (c := S.cache_get(key)) is not None:
        return c
    data = await S.prim_get(f"/v2/navitia/stop_areas/{stop_area_id}/lines", {"count": 60, "depth": 1})
    lines = [x for x in (S.navitia_line(l) for l in data.get("lines", [])) if x]
    order = {"metro": 0, "rer": 1, "train": 2, "tram": 3, "bus": 4}
    lines.sort(key=lambda l: (order.get(l.mode, 9), len(l.code), l.code))
    S.cache_set(key, lines, 86400)
    return lines


async def _search_idf_local(q: str) -> tuple[list, list]:
    """V12.0.6 : les stations d'Île-de-France trouvées dans l'index fait par GitHub (sur le serveur, sans attendre PRIM,
    qui met 1 à 3 s) ; les identifiants « idfmap: » sont retrouvés chez PRIM au moment des horaires et des directions."""
    ix = S.stop_index("idf")
    if not ix or S.prim_key() is None:
        return [], []
    out = []
    for st in ix.search(q, 8):
        ls = []
        for x in st["lines"]:
            code = x["code"][1:] if x["mode"] == "metro" and re.fullmatch(r"M\d+b?", x["code"]) else x["code"]
            ls.append({"id": f"line:{x['id']}", "code": code, "color": x["color"], "text_color": x["text_color"], "mode": S.repair_mode(code, x["mode"])})
        if ls:
            out.append({"id": f"idfmap:{st['id']}", "name": st["name"], "city": "", "lat": st["lat"], "lon": st["lon"], "network": "idf",
                        "network_label": "Île-de-France", "modes": sorted({x["mode"] for x in ls}), "lines": ls})
    return out, []


async def _search_idf(q: str, places: bool = True) -> tuple[list, list]:
    """`places` faux (V13) : l'index du serveur a déjà trouvé des stations — on ne demande pas les arrêts à Navitia
    (le quota le plus serré), seulement les lignes quand on cherche une ligne (« 12 », « RER B »)."""
    if S.prim_key() is None:
        n = S.norm(q)
        hits = [s for s in S.mock_all_stations() if n in S.norm(s.name)]
        return [{"id": s.id, "name": s.name, "city": "Paris", "lat": s.lat, "lon": s.lon, "network": "idf",
                 "network_label": "Île-de-France", "modes": sorted({l.mode for l in s.lines}), "lines": [l.model_dump() for l in s.lines]}
                for s in hits[:8]], []
    stations, lines = [], []
    data = await S.prim_get("/v2/navitia/places", {"q": q, "type[]": "stop_area", "count": 8, "depth": 2}) if places else {}
    for pl in data.get("places", []):
        sa = pl.get("stop_area") or {}
        if not sa.get("id"):
            continue
        city = next((a.get("name") for a in sa.get("administrative_regions") or [] if a.get("name")), "")
        ls = [x for x in (S.navitia_line(l) for l in sa.get("lines") or []) if x]
        modes = sorted({m for m in (S.navitia_mode(x) for x in sa.get("physical_modes") or []) if m} | {l.mode for l in ls})
        stations.append({"id": sa["id"], "name": S.clean_place(sa.get("name", "")), "city": city,
                         "lat": float(sa["coord"]["lat"]), "lon": float(sa["coord"]["lon"]), "network": "idf",
                         "network_label": "Île-de-France", "modes": modes, "lines": [l.model_dump() for l in ls]})
    if S.LINE_QUERY.match(q):
        data = await S.prim_get("/v2/navitia/pt_objects", {"q": q, "type[]": "line", "count": 6, "depth": 1})
        for o in data.get("pt_objects", []):
            ln = S.navitia_line(o.get("line") or {})
            if ln:
                lines.append({**ln.model_dump(), "name": (o.get("line") or {}).get("name", ""), "network": "idf", "network_label": "Île-de-France"})
    return stations, lines


def _near_city(lat: float, lon: float, max_m: float = 20000) -> str:
    """V14 (QA-03) : la grande ville la plus proche d'un arrêt (un réseau de ville, pas régional), à moins de `max_m`."""
    best, city = max_m, ""
    for n, m in S.NETWORKS.items():
        if m.get("auto") or not m.get("center"):
            continue
        name = "Paris" if n == "idf" else (m.get("city") or "")
        if not name or name == "Suisse":
            continue
        d = S.haversine_m(lat, lon, *m["center"])
        if d < best:
            best, city = d, name
    return city


_DRAWN: dict = {"mtime": None, "cells": {}}  # stations.json des cartes : les grandes stations, par case de 0,01°


def drawn_at(name: str, lat: float, lon: float) -> Optional[list]:
    """Où la carte dessine cette station : le même nom à moins de 400 m, ou un nom contenu dans l'autre à moins de 200 m."""
    import json
    f = S.NET_PREBUILT / "stations.json"
    try:
        mt = f.stat().st_mtime
        if mt != _DRAWN["mtime"]:
            cells: dict = {}
            for nm, x, y in json.loads(f.read_text()):
                cells.setdefault((int(x * 100), int(y * 100)), []).append((S.norm(nm or ""), x, y))
            _DRAWN.update(mtime=mt, cells=cells)
    except (OSError, ValueError):
        return None
    n, best, bd = S.norm(name), None, 400.0
    for i in (-1, 0, 1):
        for j in (-1, 0, 1):
            for m, x, y in _DRAWN["cells"].get((int(lon * 100) + i, int(lat * 100) + j), ()):
                d = S.haversine_m(lat, lon, y, x)
                if d < bd and m and (m == n or (d < 200 and len(m) > 4 and (m in n or n in m))):
                    best, bd = [x, y], d
    return best


# V14 lot 10 (23/12 : 13 s sans position, le serveur occupé pour tout le monde) : les noms de stations de chaque réseau, collés bout à
# bout ; une recherche sans position n'ouvre que les réseaux où tous ses mots se trouvent
_NAMES: dict = {}
WIDE_MOST = 10  # « gare » est partout : les réseaux qui ont le plus de stations de ce nom


def wide_nets(q: str) -> Optional[set]:
    """Les réseaux à ouvrir pour cette recherche quand on ne sait pas où est la personne (None : liste pas encore prête)."""
    from gtfs import query_words
    if not _NAMES:
        return None
    words = query_words(q)
    hits = {net: min(blob.count(w) for w in words) for net, blob in _NAMES.items() if words and all(w in blob for w in words)}
    exact = set(_FAR.get(S.norm(q), ()))
    return exact | set(sorted(hits, key=lambda n: -hits[n])[:WIDE_MOST])


_FAR: dict = {}  # nom (norm) d'une station de métro, tram ou train → les grands réseaux qui en ont une


def far_names() -> int:
    """Remplit _FAR une fois au démarrage, dans un fil à part, sans garder les index en mémoire."""
    import gzip
    import json
    import time
    from gtfs import query_words
    found: dict = {}
    names: dict = {}
    for net, meta in list(S.NETWORKS.items()):
        f = S.ROOT_DIR / "data" / "stops" / f"{net}.json.gz"
        if meta.get("provider") != "gtfs" or meta.get("auto") or not f.exists():
            continue
        try:
            d = json.loads(gzip.decompress(f.read_bytes()))
            names[net] = "\n".join("".join(query_words(x[1])) for x in d["stations"])
            rail = {i for i, r in enumerate(d["routes"]) if r[3] != "bus"}
            for _sid, name, _la, _lo, lines in d["stations"] if rail else ():
                if any(x[0] in rail for x in lines):
                    found.setdefault(S.norm(name), set()).add(net)
        except Exception as e:  # noqa: BLE001
            S.logger.warning("noms de loin, %s : %s", net, e)
        time.sleep(0.05)  # les autres demandes passent entre deux villes
    _NAMES.clear()
    _NAMES.update(names)
    _FAR.clear()
    _FAR.update({k: tuple(v) for k, v in found.items()})
    S.logger.info("Recherche de loin : %s noms de stations", len(_FAR))
    return len(_FAR)


async def _search_gtfs(net: str, q: str) -> tuple[list, list]:
    g = await S.gtfs_lookup(net)
    label = S.NETWORKS[net]["label"]
    city = S.NETWORKS[net].get("city") or label.split(" ·")[0]
    from gtfs import query_words
    if S.norm(q) in (S.norm(city), S.norm(label), net):  # « Nancy », « Lyon » : les grandes stations de la ville
        hits = sorted(g.stations.values(), key=lambda st: -len(g.station_lines(st["id"])))[:6]
        found = [{**st, "lines": g.station_lines(st["id"])} for st in hits]
    else:
        # 8.0 : « capitole toulouse », « gare nantes » : le nom de la ville n'est pas dans celui de la station
        words, cw = query_words(q), query_words(city)
        rest = [w for w in words if w not in cw]
        found = g.search(" ".join(rest), 6) if cw and rest and len(rest) < len(words) else g.search(q, 6)
    # deux « Perrache » à 200 m (la station du métro, un arrêt de bus) : le petit disparaît si ses lignes sont déjà au grand
    kept: list = []
    for st in found:
        big = next((o for o in kept if S.norm(o["name"]) == S.norm(st["name"]) and S.haversine_m(o["lat"], o["lon"], st["lat"], st["lon"]) < 400), None)
        if big and {r["id"] for r in st["lines"]} <= {r["id"] for r in big["lines"]}:
            continue
        kept.append(st)
    # V14 (QA-03, 21/12 : « Castellane » à Marseille disait « Cabriès », la gare de Nantes « Chailland ») : un réseau
    # régional (trouvé automatiquement) porte le nom d'une seule de ses villes ; ses arrêts prennent celui de la grande
    # ville la plus proche (moins de 20 km), sinon aucun plutôt qu'un faux
    auto = bool(S.NETWORKS[net].get("auto"))
    stations = [{"id": f"gtfs:{net}:{s['id']}", "name": s["name"], "city": S._near_city(s["lat"], s["lon"]) if auto else city,
                 "lat": s["lat"], "lon": s["lon"],
                 "network": net, "network_label": label, "modes": sorted({r["mode"] for r in s["lines"]}),
                 "lines": [S.gtfs_line(net, r).model_dump() for r in s["lines"]]} for s in kept]
    lines = []
    m = S.LINE_QUERY.match(q)
    if m:
        codes = {m.group(1).upper().lstrip("0"), S.norm(q).upper().lstrip("0")}
        for r in g.routes.values():
            if r["code"].upper().lstrip("0") in codes:
                lines.append({**S.gtfs_line(net, r).model_dump(), "name": r["name"], "network": net, "network_label": label})
    return stations, lines


async def _search_ch(q: str) -> tuple[list, list]:
    data = await S.ch_get("/locations", {"query": q, "type": "station"})
    out = []
    for st in (data.get("stations") or [])[:5]:
        co = st.get("coordinate") or {}
        if not st.get("id") or not co.get("x"):
            continue
        out.append({"id": f"ch:{st['id']}", "name": st.get("name", ""), "city": "Suisse", "lat": float(co["x"]), "lon": float(co["y"]),
                    "network": "lausanne", "network_label": "Suisse", "modes": [], "lines": []})
    return out, []


def expand_abbrev(q: str) -> str:
    """« St Lazare » → « Saint Lazare », « Pte Maillot » → « Porte Maillot » (les mots abrégés seuls, le reste intact)."""
    from gtfs import ABBREV

    def one(m: "re.Match") -> str:
        w = m.group(0)
        full = ABBREV.get(S.norm(w).rstrip("."))
        return full.capitalize() if full and w[:1].isupper() else (full or w)
    return re.sub(r"\b[A-Za-z]{2,3}\b\.?", one, q)


@router.get("/stations/search")
async def stations_search(q: str, lat: Optional[float] = None, lon: Optional[float] = None):
    """N'importe quelle station ou ligne, par son nom, son numéro ou sa ville : Île-de-France (PRIM), Nancy et Nice
    (données ouvertes), Suisse. Les stations les plus proches de vous d'abord, à nom égal."""
    q = S.expand_abbrev(q.strip()[:60])  # V14 (QA-03) : « St Lazare » cherché comme « Saint Lazare » partout
    if len(S.norm(q)) < 2:
        return {"stations": [], "lines": [], "demo": S.prim_key() is None}
    near_ch = lat is None or S.haversine_m(lat, lon, 46.52, 6.63) < 250_000
    key = f"search2:{S.norm(q)}:{int(near_ch)}:{round(lat or 0)}:{round(lon or 0)}"
    hit = S.cache_get(key)
    if hit is None:
        jobs = []
        local_hits = False
        if lat is None or S.haversine_m(lat, lon, 48.86, 2.35) < 150_000:
            # V12.0.6 : l'index du serveur, tout de suite. V13 : s'il trouve des stations, Navitia n'est pas redemandé
            # pour les arrêts (il ne l'est plus que pour les lignes, ou quand l'index ne trouve rien)
            try:
                local = await S._search_idf_local(q)
                rest = re.sub(r"^paris\s+(?=\S)", "", q, flags=re.I)
                if rest != q and not any("train" in (x.get("modes") or []) for x in local[0]):  # V14 (GARE-01) : « Paris Gare de Lyon », « Paris Est » : le pôle s'y appelle sans « Paris »
                    more: list = []
                    for w in dict.fromkeys((rest if re.search(r"gare", rest, re.I) else f"gare {rest}", rest)):
                        more = [x for x in (await S._search_idf_local(w))[0] if "train" in (x.get("modes") or [])]
                        if more:
                            break
                    local = (list(local[0]) + more[:3], local[1])
                local_hits = bool(local[0])
            except Exception as e:  # noqa: BLE001
                S.logger.info("search local: %s", e)
                local = None
            if local is not None:
                async def _ready(v=local):
                    return v
                jobs.append(_ready())
        if not local_hits or S.LINE_QUERY.match(q):
            jobs.insert(0, S._search_idf(q, places=not local_hits))
        from gtfs import query_words
        qw = set(query_words(q))
        wide = wide_nets(q) if lat is None else None
        for net, meta in S.NETWORKS.items():
            if meta.get("provider") != "gtfs":
                continue
            # 8.0 : 36 réseaux. Près de vous (moins de 150 km), ou nommé dans la recherche (« capitole toulouse ») ;
            # sans position, partout
            named = bool(set(query_words(meta.get("city") or "")) & qw)
            # V14 (TRAIN-01, 21/12) : les gares SNCF (TER, Intercités, TGV) de toute la France, toujours cherchées
            if net == S.sncf_net() and S.stop_index(net):
                jobs.append(S._search_gtfs(net, q))
                continue
            # V14 (22/12, parcours 3) : « Bellecour » ou « Wazemmes » cherchés depuis Paris ne trouvaient aucune station ; les
            # grands réseaux qui ont une station de ce nom exact (far_names) sont cherchés aussi de loin, après ce qui est
            # près (search_rank). Les chercher tous à chaque mot bloquait le serveur 7 s.
            if lat is not None and not named and S.haversine_m(lat, lon, *meta["center"]) > 150_000 and net not in _FAR.get(S.norm(q), ()):
                continue
            # 10.0 : sans position, les centaines de réseaux de toute la France seulement si leur ville est nommée
            # (sinon chaque recherche relirait tous leurs index)
            if lat is None and not named and (meta.get("auto") or (wide is not None and net not in wide)):
                continue
            if S.stop_index(net) or net in S._GTFS or (lat is not None and S.network_at(lat, lon) == net):
                jobs.append(S._search_gtfs(net, q))
        if len(S.norm(q)) >= 3 and (lat is None or S.haversine_m(lat, lon, 46.52, 6.63) < 250_000):
            jobs.append(S._search_ch(q))
        # V11 suite n°2 (fluidité) : on répond avec les sources prêtes en 2,5 s ; les plus lentes finissent en arrière-plan
        # et la recherche complète est gardée pour la fois suivante (avant : la plus lente, jusqu'à 20 s, faisait attendre)
        tasks = [asyncio.ensure_future(asyncio.wait_for(j, 20)) for j in jobs]
        # V12.0.6 : des stations déjà trouvées (l'index du serveur) au bout de 0,6 s : on répond, la suite arrive au
        # second appel de l'appli ; sinon on attend jusqu'à 2,5 s comme avant
        done, pending = await asyncio.wait(tasks, timeout=0.6)
        if pending and not any(t.done() and not t.cancelled() and t.exception() is None and t.result()[0] for t in tasks):
            done, pending = await asyncio.wait(tasks, timeout=1.9)

        def collect(ts):
            st, ln, bad = [], [], False
            for t in ts:
                e = t.exception() if t.done() and not t.cancelled() else None
                if not t.done() or t.cancelled() or e is not None:
                    if e is not None:
                        S.logger.info("search: %s", e)
                    bad = True
                    continue
                st += t.result()[0]
                ln += t.result()[1]
            return {"stations": st, "lines": ln}, bad

        hit, failed = collect(tasks)
        # 7.0 : une source qui n'a pas répondu (PRIM lent) ne fige plus une recherche vide pendant dix minutes
        if not failed:
            S.cache_set(key, hit, 86400 if hit["stations"] or hit["lines"] else 600)
        else:
            if pending:
                hit["partial"] = True  # V11 : l'appli redemande dans 2,5 s et reçoit alors la recherche complète
            if hit["stations"] or hit["lines"]:
                S.cache_set(key, hit, 60)
            if pending:
                async def finish():
                    await asyncio.wait(tasks)
                    full, bad = collect(tasks)
                    if full["stations"] or full["lines"]:
                        S.cache_set(key, full, 86400 if not bad else 120)
                asyncio.create_task(finish())
    stations = [dict(s) for s in hit["stations"]]
    for s in stations:
        s["distance_m"] = round(S.haversine_m(lat, lon, s["lat"], s["lon"])) if lat is not None else None
    heavy = lambda x: any(m != "bus" for m in (x.get("modes") or []))  # noqa: E731
    if (sn := S.sncf_net()) and (ix := S.stop_index("idf")):
        # V14 (GARE-01) : une gare SNCF de Paris trouvée seule (« Paris Gare de L… ») : son pôle, qui a aussi le RER et le métro
        for g in [x for x in stations if x["id"].startswith(f"gtfs:{sn}:") and S.haversine_m(x["lat"], x["lon"], 48.8566, 2.3522) < 8000]:
            for st in list(ix.stations.values()):
                if abs(st["lat"] - g["lat"]) < 0.0032 and abs(st["lon"] - g["lon"]) < 0.0048 and S.haversine_m(st["lat"], st["lon"], g["lat"], g["lon"]) <= 350:
                    modes = {r["mode"] for r in ix.station_lines(st["id"])}
                    if "train" in modes and modes & {"rer", "metro", "tram"} and not any(x["id"] == f"idfmap:{st['id']}" for x in stations):
                        pole = next((x for x in (await S._search_idf_local(st["name"]))[0] if x["id"] == f"idfmap:{st['id']}"), None)
                        if pole:
                            stations.append({**pole, "distance_m": round(S.haversine_m(lat, lon, pole["lat"], pole["lon"])) if lat is not None else None})
    if (sn := S.sncf_net()):  # V14 (TRAIN-01) : la gare SNCF plutôt que la « gare » d'un réseau de région (sans horaires lisibles)
        stations = S.prefer_sncf_gares(stations, sn)
    stations.sort(key=lambda s: S.search_rank(q, s["name"], s["distance_m"], heavy(s)))
    # la même station trouvée deux fois (la gare SNCF et la station du réseau, à 150 m) : on garde la première
    # V14 (lot 1, 20/12 : « Masséna » à Lyon ne trouvait que l'arrêt de bus, 100 m plus près que la station du métro A,
    # qui disparaissait) : entre deux homonymes, la station de métro, tram ou train l'emporte sur l'arrêt de bus
    seen: list = []
    for s in stations:
        i = next((j for j, o in enumerate(seen) if S.norm(o["name"]) == S.norm(s["name"]) and S.haversine_m(o["lat"], o["lon"], s["lat"], s["lon"]) < 250), None)
        if i is not None:
            if heavy(s) and not heavy(seen[i]):
                seen[i] = s
            continue
        seen.append(s)
    for s in seen[:12]:
        # V14 (MAP-10, vu sur l'émulateur le 22/12) : « Châtelet - Les Halles » cherché n'avait que ses trois RER ; la même
        # station touchée sur la carte a aussi ses métros
        if heavy(s) and s["id"].startswith(("idfmap:", "gtfs:")):
            more = S.linked_lines("idf" if s["id"].startswith("idfmap:") else s["id"].split(":")[1], s)
            if more:
                s["lines"] = sorted([*s["lines"], *more], key=lambda l: S.MAP_RANK.get(l.get("mode") or "bus", 5))
                s["modes"] = sorted({l.get("mode") or "bus" for l in s["lines"]}, key=lambda m: S.MAP_RANK.get(m, 5))
        if heavy(s) and (at := drawn_at(s["name"], s["lat"], s["lon"])):
            s["drawn"] = at
    return {"stations": seen[:12], "lines": hit["lines"][:8], "demo": S.prim_key() is None, "partial": bool(hit.get("partial"))}


def search_rank(q: str, name: str, dist: Optional[int], heavy: bool = False) -> tuple:
    """Le classement d'une station trouvée : d'abord ce qui est dans la région (moins de 60 km) ; puis ce dont le nom
    répond à la recherche ; V14 (QA-03, 21/12 : « Hôtel de Ville » depuis Lyon donnait Saint-Étienne, à 50 km, avant
    la station du métro A et C) : parmi eux, ce qui est dans l'agglomération (moins de 40 km) ; puis le nom le plus proche de la
    recherche (le même, qui commence pareil, dont chaque mot commence par un mot cherché) ; à nom égal, une station de
    métro, tram ou train avant un arrêt de bus (« St Lazare » : la gare avant l'arrêt du 29) ; puis la plus proche."""
    from gtfs import query_words
    words = query_words(q)
    n = "".join(words) if words else S.norm(q)  # « st lazare » → « saintlazare » (comme norm)
    toks = [S.norm(w) for w in re.split(r"[^0-9A-Za-zÀ-ÿ]+", name) if S.norm(w)]
    nm = S.norm(name)
    far = 1 if dist is not None and dist > 60000 else 0
    if nm == n:
        text = 0
    elif nm.startswith(n):
        text = 1
    elif words and all(any(t.startswith(w) for t in toks) for w in words):
        text = 2
    else:
        text = 3
    city = 0 if dist is None or dist <= 40000 else 1  # l'agglomération (Marne-la-Vallée – Chessy est à 32 km de Paris)
    # le même nom ou qui commence pareil : la station avant l'arrêt de bus (« Montparnasse » : le métro, pas le bus)
    # V14 (22/12) : loin mais du même nom (« Rihour » depuis Paris) avant un arrêt d'ici qui ne ressemble qu'un peu
    near = (0 if text <= 2 else 2) if not far else (1 if text == 0 else 3)
    return (near, 0 if text <= 2 else 1, city, 0 if text <= 1 else 1, 0 if heavy else 1, text, dist if dist is not None else 0)


@router.get("/stations/lines")
async def station_lines(station_id: str, lat: Optional[float] = None, lon: Optional[float] = None, name: str = "",
                        slat: Optional[float] = None, slon: Optional[float] = None):
    """Toutes les lignes d'une station trouvée par la recherche (métro, RER, tram, bus), avec la distance depuis le lieu."""
    lines: List[S.Line] = []
    demo = False
    try:
        if station_id.startswith("gtfs:"):
            net, sid, _ = S.gtfs_ids(station_id)
            g = await S.gtfs_lookup(net)
            st = g.station(sid) or {}
            lines = [S.gtfs_line(net, r) for r in g.station_lines(sid)]
            name, slat, slon = st.get("name", name), st.get("lat", slat), st.get("lon", slon)
        elif station_id.startswith("ch:"):
            board = await S.ch_get("/stationboard", {"id": station_id[3:], "limit": 60})
            seen: dict[str, S.Line] = {}
            for e in board.get("stationboard") or []:
                ln = S.ch_line(e.get("category", ""), str(e.get("number") or ""))
                seen.setdefault(ln.id, ln)
            lines = sorted(seen.values(), key=lambda l: (l.mode, len(l.code), l.code))
            sta = board.get("station") or {}
            co = sta.get("coordinate") or {}
            name = sta.get("name") or name
            if co.get("x"):
                slat, slon = float(co["x"]), float(co["y"])
        elif station_id.startswith("mock:") or S.prim_key() is None:
            demo = True
            st = next((s for s in S.mock_all_stations() if s.id == station_id), None)
            if st:
                lines, name, slat, slon = st.lines, st.name, st.lat, st.lon
        else:
            if station_id.startswith("idfmap:"):  # 8.0 : touchée sur la carte
                station_id = await S.resolve_idfmap(station_id, name, slat, slon)
            lines = await S.prim_all_lines(station_id)
            if slat is None:
                sa = (await S.prim_get(f"/v2/navitia/stop_areas/{station_id}", {"depth": 0})).get("stop_areas", [{}])[0]
                name = S.clean_place(sa.get("name") or name)
                slat, slon = float(sa["coord"]["lat"]), float(sa["coord"]["lon"])
    except Exception as e:  # noqa: BLE001
        S.logger.warning("station lines %s failed: %s", station_id, e)
        raise HTTPException(502, "Lines unavailable")
    dist = round(S.haversine_m(lat, lon, slat, slon)) if lat is not None and slat is not None else 0
    st = S.Station(id=station_id, name=name or "Station", lat=slat or 0, lon=slon or 0, distance_m=dist, lines=lines)
    return {"demo": demo, "station": {**st.model_dump(), "walk_minutes": S.walk_minutes(dist) if dist else 0}}


@router.get("/lines/stations")
async def line_stations(line_id: str):
    """Les stations d'une ligne (choisie par son numéro dans la recherche)."""
    try:
        if line_id.startswith("gtfs:"):
            net, rid = line_id.split(":", 2)[1:]
            g = await S.gtfs_lookup(net)
            return {"stations": [{**s, "id": f"gtfs:{net}:{s['id']}"} for s in g.route_stations(rid)]}
        if line_id.startswith(("mock:", "ch:")) or S.prim_key() is None:
            return {"stations": []}
        key = f"linestops:{line_id}"
        if (c := S.cache_get(key)) is not None:
            return {"stations": c}
        data = await S.prim_get(f"/v2/navitia/lines/{line_id}/stop_areas", {"count": 200, "depth": 1})
        out = [{"id": sa["id"], "name": S.clean_place(sa.get("name", "")), "lat": float(sa["coord"]["lat"]), "lon": float(sa["coord"]["lon"])}
               for sa in data.get("stop_areas", []) if sa.get("coord")]
        out.sort(key=lambda s: S.norm(s["name"]))
        S.cache_set(key, out, 7 * 86400)
        return {"stations": out}
    except Exception as e:  # noqa: BLE001
        S.logger.warning("line stations %s failed: %s", line_id, e)
        raise HTTPException(502, "Stations unavailable")


async def prim_stop_of(station_id: str, line_id: str) -> str:
    """V14 (bug du 14/12 : « Fiche horaire indisponible » à Rome, ligne 2) : depuis V12.0.6, la recherche donne les stations
    d'Île-de-France sous l'identifiant de l'index du serveur (« idfmap:IDFM:71408 »), que PRIM ne connaît pas. Les
    directions et les lignes le traduisaient, mais pas la fiche horaire, les trains ni les arrêts voisins : PRIM répondait
    « inconnu », d'où la fiche vide. → la zone d'arrêt PRIM de cette ligne (idf_stop_for_line, gardée 7 jours)."""
    if not station_id.startswith("idfmap:"):
        return station_id
    ix = S.stop_index("idf")
    st = ix.stations.get(station_id.split(":", 1)[1]) if ix is not None else None
    if st:
        return await S.idf_stop_for_line(S.Station(id=station_id, name=st.get("name", ""), lat=st["lat"], lon=st["lon"]), S.Line(id=line_id, code=""))
    return await S.resolve_idfmap(station_id, "", None, None)


async def _timetable_secs(station_id: str, line_id: str, day) -> tuple[list[tuple[int, str]], str]:
    """Les passages prévus d'une journée : (secondes depuis minuit, terminus), et la source. GtfsLoading pendant la
    première lecture d'un réseau ; une exception si la source ne répond pas."""
    if station_id.startswith("gtfs:"):
        net, sid, rid = S.gtfs_ids(station_id, line_id)
        g = await S.gtfs_net(net, wait=8, need={sid})
        return g.timetable(sid, rid or "", day), "gtfs"
    base = datetime(day.year, day.month, day.day, tzinfo=S.PARIS)
    params = {"from_datetime": day.strftime("%Y%m%dT030000"), "duration": 86400, "items_per_schedule": 400,
              "data_freshness": "base_schedule", "depth": 0, "count": 10}
    if station_id.startswith("nav:"):
        _, cov, sid = S._parse_station(station_id)
        data = await S.navitia_get(cov, f"/stop_areas/{sid}/lines/{line_id.split(':', 2)[2]}/stop_schedules", params)
        src = "navitia"
    else:
        station_id = await S.prim_stop_of(station_id, line_id)
        data = await S.prim_get(f"/v2/navitia/stop_areas/{station_id}/lines/{line_id}/stop_schedules", params)
        src = "prim"
    out: list[tuple[int, str]] = []
    for sc in data.get("stop_schedules") or []:
        dest = S.clean_place((sc.get("display_informations") or {}).get("direction") or "")
        for dt in sc.get("date_times") or []:
            try:
                t = datetime.strptime(dt.get("date_time") or dt.get("base_date_time"), "%Y%m%dT%H%M%S").replace(tzinfo=S.PARIS)
            except (TypeError, ValueError):
                continue
            out.append((int((t - base).total_seconds()), dest))
    out.sort()
    return out, src


@router.get("/lines/trains")
async def line_trains(station_id: str, line_id: str, direction: str = "", group: str = "", at: str = "",
                      day: Literal["today", "week", "sat", "sun"] = "today", count: int = 6):
    """V10, point 17 : RER, Transilien, TER — les prochains trains depuis une station, un par colonne avec son code
    mission, et leurs heures aux arrêts suivants (« — » s'il ne s'arrête pas). Île-de-France (PRIM) seulement pour
    l'instant ; ailleurs « unsupported » et l'appli garde la fiche heure par heure. `at` : « 8:00 » (sinon maintenant)."""
    station_id = stop_id_for(station_id, line_id)
    now = datetime.now(S.station_tz(station_id))
    d = now.date() if day == "today" else timetable_day(day, now.date())
    try:
        hh, mm = (int(x) for x in at.split(":")) if at else (now.hour, now.minute)
    except ValueError:
        hh, mm = now.hour, now.minute
    when = datetime(d.year, d.month, d.day, hh % 24, mm % 60, tzinfo=S.PARIS)
    names = direction_names(direction, [x for x in group.split("|") if x]) if direction else []
    count = max(2, min(count, 10))
    if station_id.startswith(("gtfs:", "ch:", "nav:")):
        return {"unsupported": True, "tables": []}
    if station_id.startswith("mock:") or S.prim_key() is None:
        # démonstration : quelques gares de la ligne A, des codes mission, un train sur deux sans arrêt au bout
        stops = ["Nation", "Gare de Lyon", "Châtelet-Les Halles", "Auber", "Charles de Gaulle-Étoile", "La Défense", "Saint-Germain-en-Laye"]
        codes = ["ZEUS", "QIKY", "ZEUS", "NEMO", "QIKY", "ZEUS", "NEMO", "QIKY", "ZEUS", "NEMO"]
        base = hh * 60 + mm + 2
        trains = [{"code": codes[k], "times": [f"{((base + 4 * k + o) // 60) % 24}:{(base + 4 * k + o) % 60:02d}" if (codes[k] != "NEMO" or i < 5) and (codes[k] != "QIKY" or i != 6) else None
                                                for i, o in enumerate((0, 3, 5, 8, 14, 18, 32))]} for k in range(count)]
        return {"demo": True, "date": d.isoformat(), "at": f"{hh}:{mm:02d}", "tables": [{"direction": "Saint-Germain-en-Laye", "stops": stops, "trains": trains}]}
    key = f"rs:{station_id}:{line_id}:{when.strftime('%Y%m%dT%H%M')}:{count}"
    data = S.cache_get(key)
    try:
        station_id = await S.prim_stop_of(station_id, line_id)  # V14 : « idfmap: » → la zone d'arrêt PRIM
    except Exception as e:  # noqa: BLE001
        S.logger.warning("trains idfmap %s: %s", station_id, e)
        raise HTTPException(502, "Trains unavailable")
    if data is None:
        try:
            data = await S.prim_get(f"/v2/navitia/stop_areas/{station_id}/lines/{line_id}/route_schedules",
                                  {"from_datetime": when.strftime("%Y%m%dT%H%M00"), "items_per_schedule": count, "data_freshness": "base_schedule", "depth": 1})
            S.cache_set(key, data, 3600)
        except Exception as e:  # noqa: BLE001
            S.logger.warning("route schedules %s %s failed: %s", station_id, line_id, e)
            raise HTTPException(502, "Trains unavailable")
    name = ""
    for rs in data.get("route_schedules") or []:
        for r in (rs.get("table") or {}).get("rows") or []:
            sa = (r.get("stop_point") or {}).get("stop_area") or {}
            if sa.get("id") == station_id:
                name = sa.get("name") or ""
    return {"demo": False, "date": d.isoformat(), "at": f"{hh}:{mm:02d}", "tables": route_tables(data, station_id, name, names)}


@router.get("/lines/neighbors")
async def line_neighbors_api(station_id: str, line_id: str, direction: str = "", group: str = ""):
    """V12.1 (Mes lieux) : la station d'avant, celle d'après et le terminus d'une ligne suivie, dans son sens. Gardé une
    semaine. Hors Île-de-France (ou sans réponse) : {} ; l'appli dessine alors le plan sans les voisines."""
    station_id = stop_id_for(station_id, line_id)
    if station_id.startswith("mock:") or S.prim_key() is None:
        return {"prev": "Lamarck-Caulaincourt", "next": "Pigalle", "terminus": direction or "Mairie d'Issy", "station": ""}
    if station_id.startswith(("gtfs:", "ch:", "nav:")):
        return {}
    names = direction_names(direction, [x for x in group.split("|") if x]) if direction else []
    key = f"nb:{station_id}:{line_id}:{direction}"
    if (c := S.cache_get(key)) is not None:
        return c
    now = datetime.now(S.PARIS)
    try:
        station_id = await S.prim_stop_of(station_id, line_id)  # V14 : « idfmap: » → la zone d'arrêt PRIM
        data = await S.prim_get(f"/v2/navitia/stop_areas/{station_id}/lines/{line_id}/route_schedules",
                              {"from_datetime": now.strftime("%Y%m%dT%H%M00"), "items_per_schedule": 1, "data_freshness": "base_schedule", "depth": 1})
    except Exception as e:  # noqa: BLE001
        S.logger.warning("neighbors %s %s failed: %s", station_id, line_id, e)
        return {}
    name = ""
    for rs in data.get("route_schedules") or []:
        for r in (rs.get("table") or {}).get("rows") or []:
            sa = (r.get("stop_point") or {}).get("stop_area") or {}
            if sa.get("id") == station_id:
                name = sa.get("name") or ""
    out = line_neighbors(data, station_id, name, names) or {}
    if out:
        out = {k: (S.clean_place(v) if isinstance(v, str) else v) for k, v in out.items()}
        S.cache_set(key, out, 7 * 86400)
    return out


@router.get("/lines/next-passage")
async def line_next_passage(station_id: str, line_id: str, direction: str = "", group: str = ""):
    """V12 (point 29, Mes lieux) : le prochain passage prévu quand il n'y a rien dans les départs à venir — plus tard
    aujourd'hui, demain, ou un autre jour des 7 prochains. {"time": "6:12", "date": "AAAA-MM-JJ", "days": 1} (« days » :
    0 aujourd'hui, 1 demain…), {"none": true} s'il n'y a aucun passage dans les 7 jours, {"unknown": true} sans fiche."""
    station_id = stop_id_for(station_id, line_id)
    if station_id.startswith("ch:") or station_id.startswith(("mock:", "gtfs:hongkong:")) or (not station_id.startswith(("gtfs:", "nav:")) and S.prim_key() is None):
        return {"unknown": True}
    now = datetime.now(S.station_tz(station_id))
    names = direction_names(direction, [x for x in group.split("|") if x]) if direction else []
    for k in range(8):
        d = (now + timedelta(days=k)).date()
        key = f"tt:{station_id}:{line_id}:{d.isoformat()}"
        rows = S.cache_get(key)
        if rows is None:
            try:
                rows, _ = await S._timetable_secs(station_id, line_id, d)
                S.cache_set(key, rows, 86400 if rows else 600)
            except S.GtfsLoading:
                return {"loading": True}
            except Exception as e:  # noqa: BLE001
                S.logger.warning("next passage %s %s failed: %s", station_id, line_id, e)
                return {"unknown": True}
        base = datetime(d.year, d.month, d.day, tzinfo=now.tzinfo)
        times = sorted(base + timedelta(seconds=x) for x, dest in rows if not names or matches_direction(dest, names))
        nxt = next((x for x in times if x >= now), None)
        if nxt is not None:
            return {"time": S.hhmm(nxt), "date": nxt.date().isoformat(), "days": (nxt.date() - now.date()).days,
                    "minutes": int((nxt - now).total_seconds() // 60)}
    return {"none": True}


@router.get("/lines/timetable")
async def line_timetable(station_id: str, line_id: str, direction: str = "", group: str = "",
                         day: Literal["week", "sat", "sun"] = "week"):
    """Fiche horaire (10.0) : tous les passages prévus d'une ligne à une station, un jour de semaine, un samedi ou un
    dimanche (le prochain de ce type, aujourd'hui compris), rangés par heure ; le prochain passage si c'est aujourd'hui.
    `direction` (et `group`, les autres terminus du même sens, séparés par « | ») : un seul sens. Gardée un jour."""
    station_id = stop_id_for(station_id, line_id)
    now = datetime.now(S.station_tz(station_id))
    d = timetable_day(day, now.date())
    if station_id.startswith("gtfs:hongkong:"):
        # V14 (VILLE-05) : pas de grille heure par heure (elle n'existe pas) : premier, dernier et fréquence. « unsupported » : les
        # versions d'avant de l'appli le disent simplement.
        _, sid, rid = S.gtfs_ids(station_id, line_id)
        try:
            g = await S.gtfs_net("hongkong", wait=8)
        except S.GtfsLoading:
            return {"day": day, "date": d.isoformat(), "loading": True, "hours": [], "first": None, "last": None, "next": None, "count": 0, "demo": False}
        names = direction_names(direction, [x for x in group.split("|") if x]) if direction else []
        card = await S.hk_card(g.resolve(sid), rid or "", names, day)
        return {"day": day, "date": d.isoformat(), "unsupported": True, "card": card, "hours": [], "first": None, "last": None, "next": None, "count": 0, "demo": False}
    key = f"tt:{station_id}:{line_id}:{d.isoformat()}"
    rows = S.cache_get(key)
    src, demo = "cache", False
    if rows is None:
        try:
            if station_id.startswith("ch:"):
                return {"day": day, "date": d.isoformat(), "unsupported": True, "hours": [], "first": None, "last": None, "next": None, "count": 0, "demo": False}
            if station_id.startswith("mock:") or (not station_id.startswith(("gtfs:", "nav:")) and S.prim_key() is None):
                raise LookupError("demo")
            rows, src = await S._timetable_secs(station_id, line_id, d)
            S.cache_set(key, rows, 86400 if rows else 600)
        except S.GtfsLoading:
            return {"day": day, "date": d.isoformat(), "loading": True, "hours": [], "first": None, "last": None, "next": None, "count": 0, "demo": False}
        except LookupError:
            # démonstration (pas de clé PRIM) : un passage régulier de 5:30 à 0:40, marqué « démo »
            code = line_id.split(":")[-1]
            hw = mock_headway(S.MOCK_MODE.get(code, "metro"), int(hashlib.md5(f"{station_id}{line_id}".encode()).hexdigest(), 16))
            rows, src, demo = [(s, direction or "") for s in range(5 * 3600 + 1800, 24 * 3600 + 2400, hw * 60 + (300 if day != "week" else 0))], "demo", True
        except Exception as e:  # noqa: BLE001
            S.logger.warning("timetable %s %s failed: %s", station_id, line_id, e)
            raise HTTPException(502, "Timetable unavailable")
    names = direction_names(direction, [x for x in group.split("|") if x]) if direction else []
    secs = [s for s, dest in rows if not names or demo or matches_direction(dest, names)]
    now_sec = int((now - now.replace(hour=0, minute=0, second=0, microsecond=0)).total_seconds()) if d == now.date() else None
    return {"day": day, "date": d.isoformat(), "demo": demo, "source": src, **timetable_view(secs, now_sec)}


def times_around(rows: List[tuple], base: datetime, at: datetime, after: datetime, before: int = 2, count: int = 6) -> List[datetime]:
    """Les passages d'une journée de service (secondes depuis `base`, minuit) autour de `at`, jamais avant `after`."""
    ts = sorted({base + timedelta(seconds=int(x) // 60 * 60) for x, _ in rows})
    ts = [x for x in ts if x >= after]
    k = next((i for i, x in enumerate(ts) if x >= at), len(ts))
    i = max(0, min(k - before, len(ts) - count))
    return ts[i:i + count]


@router.get("/lines/times")
async def line_times(station_id: str, line_id: str, at: int, direction: str = "", group: str = ""):
    """V14 (ALERTE-01, « Plus tard… », 22/12) : les passages prévus d'une ligne autour d'une heure (`at`, en secondes), d'après
    la fiche horaire de ce jour-là. {"times": [secondes, …]} ; {"unsupported": true} : ce réseau n'a pas de fiche horaire ;
    {"loading": true} : elle se lit encore. Jamais d'heure inventée."""
    station_id = stop_id_for(station_id, line_id)
    now = datetime.now(S.station_tz(station_id))
    when = datetime.fromtimestamp(at, now.tzinfo)
    if when < now - timedelta(hours=1) or when > now + timedelta(days=8):
        raise HTTPException(400, "Heure hors de la semaine à venir")
    if station_id.startswith(("ch:", "mock:", "gtfs:hongkong:")) or (not station_id.startswith(("gtfs:", "nav:")) and S.prim_key() is None):
        return {"times": [], "unsupported": True}
    # la journée de service : les passages de 0 h à 3 h du matin finissent celle de la veille
    day = (when - timedelta(hours=3)).date()
    names = direction_names(direction, [x for x in group.split("|") if x]) if direction else []
    out: list = []
    try:
        for d in (day, day + timedelta(days=1)) if when.hour in (1, 2, 3, 4) else (day,):
            key = f"tt:{station_id}:{line_id}:{d.isoformat()}"
            rows = S.cache_get(key)
            if rows is None:
                rows, _ = await S._timetable_secs(station_id, line_id, d)
                S.cache_set(key, rows, 86400 if rows else 600)
            mine = [r for r in rows if not names or matches_direction(r[1], names)]
            out += [(datetime(d.year, d.month, d.day, tzinfo=now.tzinfo) + timedelta(seconds=int(x)), "") for x, _ in mine]
    except S.GtfsLoading:
        return {"times": [], "loading": True}
    except Exception as e:  # noqa: BLE001
        S.logger.warning("passages autour de %s, %s %s : %s", at, station_id, line_id, e)
        raise HTTPException(502, "Fiche horaire indisponible") from e
    ref = datetime(day.year, day.month, day.day, tzinfo=now.tzinfo)
    ts = times_around([((x - ref).total_seconds(), "") for x, _ in out], ref, when, now)
    return {"times": [int(x.timestamp()) for x in ts]}


def _nav_dt(s: str) -> datetime:
    return datetime.strptime(s, "%Y%m%dT%H%M%S").replace(tzinfo=S.PARIS)


def navitia_disruptions(data: dict) -> dict:
    """Perturbations citées par les trajets : id → texte court (pour signaler l'étape touchée)."""
    out = {}
    for d in data.get("disruptions") or []:
        msg = next((m.get("text") for m in d.get("messages") or [] if m.get("text")), "") or (d.get("severity") or {}).get("name", "")
        out[d.get("id") or d.get("disruption_id") or ""] = short_alert(clean_alert_text(msg)) if msg else "Perturbation"
    return out


def _sp_num(sp_id: str) -> str:
    m = re.search(r"(\d+)$", sp_id or "")
    return m.group(1) if m else ""


def _rame_words(s: str) -> set:
    w = re.findall(r"[a-z0-9]+", geo.norm(s or ""))
    return {x for x in w if x not in S._RAME_STOP and len(x) > 1}


def _rame_pick(rows: list) -> Optional[list]:
    """Plusieurs quais ou sorties possibles : un conseil seulement s'ils disent à peu près la même chose."""
    if not rows:
        return None
    if len(rows) == 1:
        return rows[0]
    cars = sorted(r[4] for r in rows)
    mid = cars[len(cars) // 2]
    near = [r for r in rows if abs(r[4] - mid) <= 1]
    if len(near) / len(rows) < 0.7:
        return None
    return min(near, key=lambda r: abs(r[4] - mid))


def rame_hint(arr_sp: str, next_sp: str = "", next_name: str = "", exit_to: str = "") -> Optional[dict]:
    """Le conseil pour le quai d'arrivée `arr_sp` : vers le quai `next_sp` (correspondance), ou vers la sortie la plus
    proche de `exit_to` (sinon la place que conseillent la plupart des sorties)."""
    rows = S.rame_index().get(S._sp_num(arr_sp))
    if not rows:
        return None
    pick, kind, name = None, "", ""
    if next_sp or next_name:
        kind = "transfer"
        n = S._sp_num(next_sp)
        pick = next((r for r in rows if r[1] == "s" and r[0] == n), None)
        if pick is None and next_name:
            key = geo.norm(next_name)
            pick = S._rame_pick([r for r in rows if r[1] == "s" and geo.norm(r[2]) == key])
        name = S.clean_place(next_name) or (pick[2] if pick else "")
    else:
        kind = "exit"
        exits = [r for r in rows if r[1] == "a"]
        want = S._rame_words(exit_to)
        if want:
            scored = sorted(((len(want & S._rame_words(r[2])), r) for r in exits), key=lambda x: -x[0])
            if scored and scored[0][0] >= 2 or (scored and scored[0][0] == 1 and len(want) == 1):
                pick, name = scored[0][1], scored[0][1][2]
        if pick is None:
            pick = S._rame_pick(exits)
            name = ""
    if pick is None:
        return None
    car, of, where = int(pick[4]), int(pick[5]), pick[6] or ("f" if pick[4] * 3 <= pick[5] else "b" if pick[4] * 3 > pick[5] * 2 else "m")
    out = {"kind": kind, "car": car, "of": of, "where": where}
    if name:
        out["to"] = name[:60]
    if pick[7]:
        out["via"] = {"Escalator": "escalator", "Ascenseur": "lift", "Escalier": "stairs"}.get(pick[7], "")
    return out


def add_rame_hints(legs: List[dict], final_to: str = "") -> None:
    """Pose `position` sur chaque trajet en métro/RER dont le quai d'arrivée est connu : vers le quai du trajet suivant,
    ou vers la sortie pour le dernier. Retire ensuite les identifiants de quais, inutiles à l'appli."""
    rides = [l for l in legs if l["kind"] == "ride"]
    for i, l in enumerate(rides):
        arr = l.get("_to_sp", "")
        if not arr or l["line"].get("mode") not in ("metro", "rer"):
            continue
        nxt = rides[i + 1] if i + 1 < len(rides) else None
        if nxt and nxt["line"].get("mode") in ("metro", "rer"):
            h = S.rame_hint(arr, nxt.get("_from_sp", ""), nxt["from"])
        else:  # dernier trajet, ou correspondance avec un bus, un tram, un train : la bonne sortie
            h = S.rame_hint(arr, exit_to=nxt["from"] if nxt else final_to)
        if h:
            l["position"] = h
    for l in rides:
        l.pop("_from_sp", None)
        l.pop("_to_sp", None)


def demo_path(a: str, b: str) -> Optional[list]:
    """Démonstration (sans clé PRIM) : un tracé en coude entre deux points « lon;lat », pour voir le trajet sur la carte."""
    try:
        (x0, y0), (x1, y1) = [tuple(float(v) for v in z.split(";")) for z in (a, b)]
    except (ValueError, TypeError):
        return None
    return [[round(x0, 5), round(y0, 5)], [round(x0 + (x1 - x0) * .2, 5), round(y0 + (y1 - y0) * .7, 5)], [round(x1, 5), round(y1, 5)]]


def _nav_coord(obj: Any) -> Optional[list]:
    """[lon, lat] d'un objet Navitia (un lieu, un arrêt) : son « coord », ou celui de l'objet qu'il porte."""
    if not isinstance(obj, dict):
        return None
    for o in (obj, obj.get(obj.get("embedded_type") or ""), obj.get("stop_point"), obj.get("stop_area"), obj.get("address")):
        c = (o or {}).get("coord") if isinstance(o, dict) else None
        if c:
            try:
                lon, lat = float(c.get("lon")), float(c.get("lat"))
            except (TypeError, ValueError):
                continue
            if lon or lat:
                return [lon, lat]
    return None


def leg_path(sec: dict, keep: int = 60) -> Optional[list]:
    """V13 (point 32) : le tracé d'un morceau de trajet pour la carte ([[lon, lat], …], 60 points au plus, 5 décimales).
    Sans tracé dans la réponse : les arrêts desservis, sinon le départ et l'arrivée (des traits droits, mais un trait)."""
    pts = ((sec.get("geojson") or {}).get("coordinates")) or []
    pts = [p for p in pts if isinstance(p, (list, tuple)) and len(p) >= 2]
    if len(pts) < 2:
        pts = [c for c in (S._nav_coord(x.get("stop_point")) for x in sec.get("stop_date_times") or []) if c]
    if len(pts) < 2:
        pts = [c for c in (S._nav_coord(sec.get("from")), S._nav_coord(sec.get("to"))) if c]
    if len(pts) < 2:
        return None
    step = max(1, math.ceil(len(pts) / keep))
    out = pts[::step]
    if out[-1] != pts[-1]:
        out.append(pts[-1])
    return [[round(float(p[0]), 5), round(float(p[1]), 5)] for p in out]


def parse_navitia_journeys(data: dict) -> List[dict]:
    dis = S.navitia_disruptions(data)
    out = []
    for j in data.get("journeys", [])[:6]:
        legs = []
        for sec in j.get("sections", []):
            t, dur = sec.get("type"), int(sec.get("duration") or 0)
            if t == "public_transport":
                di = sec.get("display_informations") or {}
                mode = S.repair_mode(di.get("code") or "", S.navitia_mode(di.get("physical_mode") or "") or S.navitia_mode(di.get("commercial_mode") or "")) or "bus"
                code = di.get("code") or di.get("label") or "?"
                sdt = sec.get("stop_date_times") or []
                stops = []
                for x in sdt[:60]:
                    when = x.get("departure_date_time") or x.get("arrival_date_time")
                    if when:
                        d = S._nav_dt(when)
                        stops.append({"name": S.clean_place((x.get("stop_point") or {}).get("name", "")), "time": S._hm(d), "ts": int(d.timestamp())})
                note = next((dis[l.get("id")] for l in di.get("links") or [] if l.get("type") == "disruption" and l.get("id") in dis), None)
                d0, d1 = S._nav_dt(sec["departure_date_time"]), S._nav_dt(sec["arrival_date_time"])
                legs.append({"kind": "ride", "minutes": max(1, round(dur / 60)),
                             "line": {"code": code[:6], "color": S.hex_color(di.get("color"), "#000000"),
                                      "text_color": S.hex_color(di.get("text_color"), "#FFFFFF"), "mode": mode},
                             "from": S.clean_place((sec.get("from") or {}).get("name", "")), "to": S.clean_place((sec.get("to") or {}).get("name", "")),
                             "dep": S._hm(d0), "arr": S._hm(d1), "dep_ts": int(d0.timestamp()), "arr_ts": int(d1.timestamp()),
                             "direction": S.clean_place(di.get("direction", "")), "stops": max(0, len(sdt) - 1), "stop_list": stops,
                             "disruption": note,
                             # V13 (point 32) : l'arrêt et la ligne, pour la ponctualité relevée (reliability.py)
                             "rel": {"station": reliability.short_id((((sec.get("from") or {}).get("stop_point") or {}).get("stop_area") or {}).get("id", "")),
                                     "line": reliability.short_id(next((l.get("id", "") for l in di.get("links") or [] if l.get("type") == "line"), ""))},
                             "_from_sp": ((sec.get("from") or {}).get("stop_point") or {}).get("id", ""),
                             "_to_sp": ((sec.get("to") or {}).get("stop_point") or {}).get("id", ""),
                             "path": S.leg_path(sec)})
            elif t in ("street_network", "transfer", "crow_fly") and dur >= 60:
                legs.append({"kind": "walk", "minutes": round(dur / 60), "to": S.clean_place((sec.get("to") or {}).get("name", "")),
                             "path": S.leg_path(sec, 30)})
            elif t == "waiting" and dur >= 60:
                legs.append({"kind": "wait", "minutes": round(dur / 60)})
        if not any(l["kind"] == "ride" for l in legs):
            continue
        last_to = next((S.clean_place((sec.get("to") or {}).get("name", "")) for sec in reversed(j.get("sections") or []) if sec.get("type") != "waiting"), "")
        S.add_rame_hints(legs, last_to)
        dep, arr = S._nav_dt(j["departure_date_time"]), S._nav_dt(j["arrival_date_time"])
        co2 = (j.get("co2_emission") or {}).get("value")
        out.append({"dep": S._hm(dep), "arr": S._hm(arr), "dep_ts": int(dep.timestamp()), "arr_ts": int(arr.timestamp()),
                    "minutes": round(int(j.get("duration") or 0) / 60), "transfers": int(j.get("nb_transfers") or 0),
                    "walk_minutes": round(int((j.get("durations") or {}).get("walking") or 0) / 60),
                    "co2_g": round(co2) if isinstance(co2, (int, float)) else None,
                    "label": S.NAV_KIND.get(j.get("type") or ""), "disrupted": any(l.get("disruption") for l in legs), "legs": legs})
    return out


def parse_ch_connections(data: dict) -> List[dict]:
    out = []
    for c in (data.get("connections") or [])[:5]:
        legs = []
        for sec in c.get("sections") or []:
            jr = sec.get("journey")
            if jr:
                ln = S.ch_line(jr.get("category", ""), str(jr.get("number") or ""))
                d0, d1 = S.ch_time(sec["departure"]["departure"]), S.ch_time(sec["arrival"]["arrival"])
                legs.append({"kind": "ride", "minutes": max(1, round((d1 - d0).total_seconds() / 60)),
                             "line": {"code": ln.code, "color": "#000000", "text_color": "#FFFFFF", "mode": ln.mode},
                             "from": (sec["departure"].get("station") or {}).get("name", ""), "to": (sec["arrival"].get("station") or {}).get("name", ""),
                             "dep": S._hm(d0), "arr": S._hm(d1), "direction": jr.get("to", ""), "stops": max(0, len(jr.get("passList") or []) - 2)})
            elif sec.get("walk"):
                m = round(int((sec["walk"] or {}).get("duration") or 0) / 60)
                if m:
                    legs.append({"kind": "walk", "minutes": m, "to": (sec["arrival"].get("station") or {}).get("name", "")})
        if not legs:
            continue
        d0, d1 = S.ch_time(c["from"]["departure"]), S.ch_time(c["to"]["arrival"])
        out.append({"dep": S._hm(d0), "arr": S._hm(d1), "dep_ts": int(d0.timestamp()), "arr_ts": int(d1.timestamp()),
                    "minutes": round((d1 - d0).total_seconds() / 60), "transfers": int(c.get("transfers") or 0),
                    "walk_minutes": sum(l["minutes"] for l in legs if l["kind"] == "walk"), "co2_g": None, "label": None,
                    "disrupted": False, "legs": legs})
    return out


async def _journey_place(x: str, name: str = "") -> str:
    """V14 : une station de l'index d'Île-de-France (« idfmap:IDFM:71673 ») → sa zone d'arrêt PRIM (gardée 7 jours),
    sinon sa position (« lon;lat », que le calculateur comprend toujours). Les autres identifiants ne changent pas."""
    if not x.startswith("idfmap:"):
        return x
    ix = S.stop_index("idf")
    st = ix.stations.get(x.split(":", 1)[1]) if ix is not None else None
    lat, lon = (st["lat"], st["lon"]) if st else (None, None)
    try:
        return await S.resolve_idfmap(x, name or (st or {}).get("name", ""), lat, lon)
    except Exception as e:  # noqa: BLE001
        S.logger.info("journey idfmap %s : %s", x, e)
        return f"{lon:.5f};{lat:.5f}" if st else x


def _coord_id(x: str) -> Optional[tuple[float, float]]:
    """« 2.33800;48.88450 » (lon;lat, comme navitia) → (lat, lon)."""
    m = re.fullmatch(r"(-?\d+(?:\.\d+)?);(-?\d+(?:\.\d+)?)", x.strip())
    return (float(m.group(2)), float(m.group(1))) if m else None


async def _gtfs_ends(x: str) -> Optional[tuple[str, list[tuple[str, int, str]]]]:
    """Un bout de trajet sur un réseau GTFS : la station elle-même, ou (lieu, adresse) les stations à moins de 900 m,
    avec la marche jusqu'à elles. None si ce n'est pas un réseau GTFS."""
    if x.startswith("gtfs:"):
        net, sid, _ = S.gtfs_ids(x)
        return net, [(sid, 0, "")]
    c = S._coord_id(x)
    if not c:
        return None
    net = S.network_at(*c)
    if S.NETWORKS.get(net, {}).get("provider") != "gtfs":
        return None
    ix = await S.gtfs_lookup(net)
    near = ix.nearby(c[0], c[1], None, radius=900, limit=4)
    return net, [(st["id"], S.walk_minutes(st["distance_m"]), st["name"]) for st in near]


async def _gtfs_journeys(from_id: str, to_id: str, when: datetime, arrive: bool, count: int) -> Optional[dict]:
    """Trajets directs d'un réseau GTFS (Nancy, Nice, Menton, Lyon, Marseille, Milan), d'une station ou d'un lieu à
    l'autre : les stations proches de chaque bout, la marche avant et après, sans correspondance."""
    if not (from_id.startswith("gtfs:") or to_id.startswith("gtfs:") or (S._coord_id(from_id) and S._coord_id(to_id))):
        return None
    a, b = await S._gtfs_ends(from_id), await S._gtfs_ends(to_id)
    if a is None or b is None:
        if from_id.startswith("gtfs:") or to_id.startswith("gtfs:"):
            raise HTTPException(422, "Different networks")
        return None
    if a[0] != b[0]:
        raise HTTPException(422, "Different networks")
    net = a[0]
    if not a[1] or not b[1]:
        return {"journeys": [], "source": "gtfs", "direct_only": True}
    try:
        g = await S.gtfs_net(net, S.GTFS_WAIT, need={x[0] for x in a[1] + b[1]})
    except S.GtfsLoading:
        return {"journeys": [], "source": "gtfs", "direct_only": True, "loading": True}
    found = []
    for s1, w1, _ in a[1]:
        for s2, w2, _ in b[1]:
            if s1 == s2:
                continue
            start = when - timedelta(hours=2) if arrive else when + timedelta(minutes=w1)
            for j in g.journeys(s1, s2, start, limit=12 if arrive else count + 2):
                dep, arr = j["dep"] - timedelta(minutes=w1), j["arr"] + timedelta(minutes=w2)
                if arrive and arr > when:
                    continue
                found.append((dep, arr, j, s1, s2, w1, w2))
    best: dict[tuple, tuple] = {}
    for f in found:  # une même course depuis deux stations proches : la plus rapide
        k = (f[2]["dep"], f[2]["line"]["id"])
        if k not in best or f[1] - f[0] < best[k][1] - best[k][0]:
            best[k] = f
    rows = sorted(best.values(), key=lambda f: f[0] if not arrive else -f[1].timestamp())
    rows = sorted(rows[:count], key=lambda f: f[0])
    out = []
    for dep, arr, j, s1, s2, w1, w2 in rows:
        ride = max(1, round((j["arr"] - j["dep"]).total_seconds() / 60))
        legs: list[dict] = []
        if w1:
            legs.append({"kind": "walk", "minutes": w1, "to": g.station(s1)["name"]})
        legs.append({"kind": "ride", "minutes": ride, "line": {k: j["line"][k] for k in ("code", "color", "text_color", "mode")},
                     "from": g.station(s1)["name"], "to": g.station(s2)["name"], "dep": S._hm(j["dep"]), "arr": S._hm(j["arr"]),
                     "dep_ts": int(j["dep"].timestamp()), "arr_ts": int(j["arr"].timestamp()),
                     "direction": j["direction"], "stops": 0, "stop_list": [], "disruption": None})
        if w2:
            legs.append({"kind": "walk", "minutes": w2})
        out.append({"dep": S._hm(dep), "arr": S._hm(arr), "dep_ts": int(dep.timestamp()), "arr_ts": int(arr.timestamp()),
                    "minutes": max(1, round((arr - dep).total_seconds() / 60)), "transfers": 0, "walk_minutes": w1 + w2,
                    "co2_g": None, "label": None, "disrupted": False, "legs": legs})
    return {"journeys": out, "source": "gtfs", "direct_only": True}


@router.get("/journey")
async def journey(from_id: str, to_id: str, from_name: str = "", to_name: str = "", at: str = "", arrive: bool = False,
                  profile: Literal["best", "fast", "less_walk", "less_transfers", "accessible"] = "best", avoid: str = "", count: int = 5):
    """Itinéraire d'un point à l'autre : Île-de-France (calculateur PRIM, correspondances comprises), Suisse, et trajets
    directs des réseaux GTFS. `at` (« 2026-11-08T08:30 », heure de Paris) avec `arrive` : partir à / arriver avant.
    `profile` : plus rapide, moins de marche, moins de correspondances, accessible ; `avoid` : bus,rer,tram,metro."""
    now = datetime.now(S.station_tz(from_id))
    when = now
    if at:
        try:
            when = datetime.fromisoformat(at)
            when = when.replace(tzinfo=now.tzinfo) if when.tzinfo is None else when.astimezone(now.tzinfo)
        except ValueError:
            raise HTTPException(422, "Bad time")
    count = max(1, min(count, 6))
    # V14 (ALERTE-02) : « Trajet sans la ligne A » : une ligne précise (son identifiant d'Île-de-France)
    avoid_l = sorted({a for a in avoid.split(",") if a in S.JOURNEY_AVOID or re.fullmatch(r"line:IDFM:C\d{5}", a)})[:12]
    key = f"journey:{from_id}:{to_id}:{when.strftime('%Y%m%d%H%M') if at else 'now'}:{int(arrive)}:{profile}:{','.join(avoid_l)}"
    if (c := S.cache_get(key)) is not None:
        return c
    res: dict[str, Any] = {"journeys": [], "demo": False, "source": "", "at": when.isoformat(), "arrive": arrive}
    try:
        if (gj := await S._gtfs_journeys(from_id, to_id, when, arrive, count)) is not None:
            res.update(gj)
        elif from_id.startswith("ch:") and to_id.startswith("ch:"):
            local = when.astimezone(ZoneInfo("Europe/Zurich"))
            data = await S.ch_get("/connections", {"from": from_id[3:], "to": to_id[3:], "limit": count, "date": local.strftime("%Y-%m-%d"),
                                                 "time": local.strftime("%H:%M"), "isArrivalTime": 1 if arrive else 0})
            res.update(journeys=S.parse_ch_connections(data), source="ch")
        elif from_id.startswith(("ch:", "gtfs:", "nav:")) or to_id.startswith(("ch:", "gtfs:", "nav:")):
            raise HTTPException(422, "Different networks")
        elif S.prim_key() is None or from_id.startswith("mock:") or to_id.startswith("mock:"):
            m = 18
            base = when - timedelta(minutes=m + 12) if arrive else when
            res.update(demo=True, source="demo", journeys=[{"dep": S._hm(base + timedelta(minutes=k)), "arr": S._hm(base + timedelta(minutes=k + m)),
                       "dep_ts": int((base + timedelta(minutes=k)).timestamp()), "arr_ts": int((base + timedelta(minutes=k + m)).timestamp()),
                       "minutes": m, "transfers": 0, "walk_minutes": 4, "co2_g": 52, "label": "Conseillé" if k == 3 else None, "disrupted": False,
                       "legs": [{"kind": "walk", "minutes": 3, "to": from_name or "Départ"},
                                {"kind": "ride", "minutes": m - 4, "line": {"code": "1", "color": "#FFCD00", "text_color": "#111111", "mode": "metro"},
                                 "from": from_name or "Départ", "to": to_name or "Arrivée", "dep": S._hm(base + timedelta(minutes=k + 3)),
                                 "arr": S._hm(base + timedelta(minutes=k + m - 1)), "dep_ts": int((base + timedelta(minutes=k + 3)).timestamp()),
                                 "arr_ts": int((base + timedelta(minutes=k + m - 1)).timestamp()), "direction": "Château de Vincennes", "stops": 7,
                                 "stop_list": [{"name": f"Station {i + 1}", "time": S._hm(base + timedelta(minutes=k + 3 + 2 * i)),
                                                "ts": int((base + timedelta(minutes=k + 3 + 2 * i)).timestamp())} for i in range(8)],
                                 "disruption": None, "path": S.demo_path(from_id, to_id)},
                                {"kind": "walk", "minutes": 1, "to": to_name or "Arrivée"}]}
                      for k in (3, 7, 11)])
        else:
            if await S.prim_ttl("navitia", key, 60) is None:
                raise HTTPException(429, "Quota")
            # V14 (Malo, 13/12 : « Rue du Bac » trouvée par la recherche → « Itinéraire indisponible ») : depuis V13, la
            # recherche donne les stations de l'index du serveur (« idfmap:IDFM:71673 »), que le calculateur ne connaît pas
            from_id, to_id = await S._journey_place(from_id, from_name), await S._journey_place(to_id, to_name)
            params: dict[str, Any] = {"from": from_id, "to": to_id, "count": count, "data_freshness": "realtime",
                                      "datetime": when.strftime("%Y%m%dT%H%M%S"), "datetime_represents": "arrival" if arrive else "departure",
                                      "depth": 1}
            if profile == "fast":
                params["walking_speed"] = 1.4
            elif profile == "less_walk":
                params["max_walking_duration_to_pt"] = 420
            elif profile == "less_transfers":
                params["max_nb_transfers"] = 1
            elif profile == "accessible":
                params["wheelchair"] = "true"
            forb = [u for a in avoid_l for u in S.JOURNEY_AVOID.get(a, [a])]
            if forb:
                params["forbidden_uris[]"] = forb
            data = await S.prim_get("/v2/navitia/journeys", params)
            res.update(journeys=S.parse_navitia_journeys(data), source="idfm")
    except HTTPException:
        raise
    except Exception as e:  # noqa: BLE001
        S.logger.warning("journey %s → %s failed: %s", from_id, to_id, e)
        raise HTTPException(502, "Journey unavailable")
    try:  # V13 (point 32) : « sûr » ou « juste », d'après la ponctualité relevée
        await S.add_safety(res.get("journeys") or [], int(when.timestamp()) if arrive else None)
    except Exception as e:  # noqa: BLE001
        S.logger.debug("safety skipped: %s", e)
    S.cache_set(key, res, 5 if res.get("loading") else 60)
    return res


async def punctuality_docs(keys: List[tuple]) -> List[dict]:
    """Les relevés des 60 derniers jours pour ces (arrêt, ligne)."""
    keys = [k for k in keys if k]
    if not keys:
        return []
    q = {"station": {"$in": sorted({k[0] for k in keys})}, "line": {"$in": sorted({k[1] for k in keys})},
         "day": {"$gte": reliability.since(datetime.now(S.PARIS))}}
    return await S.db.punctuality.find(q, {"_id": 0, "station": 1, "line": 1, "day": 1, "hour": 1, "wk": 1, "max_delay": 1,
                                          "max_gap": 1, "gap_sum": 1, "gap_n": 1}).to_list(5000)


def safety_of(j: dict, docs: List[dict], deadline_ts: Optional[int]) -> dict:
    """Le verdict d'un trajet (reliability.trip_verdict) à partir des relevés déjà lus."""
    stats = []
    for l in j.get("legs", []):
        if l.get("kind") != "ride":
            continue
        r = l.get("rel") or {}
        when = datetime.fromtimestamp(l.get("dep_ts") or j["dep_ts"], S.PARIS)
        mine = [d for d in docs if d.get("station") == r.get("station") and d.get("line") == r.get("line")] if r.get("station") else []
        stats.append(reliability.summarize(mine, when.hour, when))
    v = reliability.trip_verdict(j, stats, deadline_ts)
    v["series"] = [x for _, x in v["series"]]
    return v


async def add_safety(journeys: List[dict], deadline_ts: Optional[int]):
    docs = await S.punctuality_docs([k for j in journeys for k in reliability.keys_of(j)])
    for j in journeys:
        j["safe"] = S.safety_of(j, docs, deadline_ts)


@router.get("/trip_plan")
async def trip_plan_preview(from_id: str, to_id: str, arrive_by: str = Query(..., pattern=S.HHMM_PATTERN), day: str = Query(..., pattern=r"^\d{4}-\d{2}-\d{2}$"),
                            from_name: str = "", to_name: str = "", prep: int = Query(45, ge=5, le=180), max_advance: int = Query(20, ge=0, le=60)):
    """V13 (point 32) : « Demain matin » — pour arriver à `arrive_by` le jour `day`, prêt en `prep` minutes : le trajet
    choisi, l'heure du réveil d'un jour normal, le départ, l'arrivée et l'arrivée sûre (A1, A2 des maquettes)."""
    h, m = parse_hhmm(arrive_by)
    try:
        d = datetime.strptime(day, "%Y-%m-%d")
    except ValueError:
        raise HTTPException(422, "Bad day")
    arrive = datetime(d.year, d.month, d.day, h, m, tzinfo=S.PARIS)
    res = await S.journey(from_id=from_id, to_id=to_id, from_name=from_name, to_name=to_name, at=arrive.strftime("%Y-%m-%dT%H:%M"),
                        arrive=True, profile="best", avoid="", count=5)
    js = res.get("journeys") or []
    j = tripplan.choose(js, int(arrive.timestamp()))
    if not j:
        return {"plan": None, "journey": None, "journeys": js, "demo": res.get("demo", False)}
    trip = {"prep": prep, "max_advance": max_advance, "arrive_by": arrive_by, "to_name": to_name}
    base = tripplan.usual_ring(j, prep, S.PARIS)
    p = tripplan.plan(trip, j, base, datetime.now(S.PARIS))
    return {"plan": tripplan.summary(p, S.PARIS), "journey": j, "journeys": js, "demo": res.get("demo", False)}
