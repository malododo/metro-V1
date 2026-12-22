"""Les cartes (V14, ARCH-01) : les arrêts, les lignes, les tuiles, les rames et les vélos. Mêmes adresses (/api/map/…).

Les modèles, les caches et ce qui sert à plusieurs domaines restent dans server.py : on les lit par `S`, au moment de
l'appel. Chargé à la fin de server.py, comme comptes_routes.py.
"""
import asyncio
import json
import math
import rames as rames_mod
import time
from fastapi import APIRouter, HTTPException, Query, Request
from fastapi.responses import Response
from transit import velib_view
from typing import Optional

import server as S

router = APIRouter()


def _gtfs_prewarm(lat: float, lon: float) -> None:
    """16/12 : la carte s'ouvre dans une ville de province : ses horaires se chargent déjà en arrière-plan, pour que la
    première station touchée réponde tout de suite."""
    try:
        for k in S.networks_at(lat, lon)[:1]:  # le réseau de la ville seulement (pas ceux de la région, très gros)
            if S.NETWORKS.get(k, {}).get("provider") == "gtfs" and k not in S._GTFS:
                S._gtfs_start(k)
    except Exception as e:  # noqa: BLE001
        S.logger.info("prewarm : %s", e)


@router.get("/velib/nearby")
async def velib_nearby(lat: float, lon: float):
    """Les 3 stations Vélib' les plus proches, avec les vélos disponibles."""
    demo = False
    try:
        info = await S.velib_feed("station_information", 3600)
        status = {str(x["station_id"]): x for x in await S.velib_feed("station_status", 60)}
        near = sorted(info, key=lambda x: S.haversine_m(lat, lon, x["lat"], x["lon"]))[:3]
        out = [velib_view(x, status.get(str(x["station_id"]))) for x in near]
    except Exception as e:
        S.logger.warning("Vélib' indisponible, données de démonstration : %s", e)
        demo = True
        near = sorted(S.MOCK_VELIB, key=lambda m: S.haversine_m(lat, lon, m[2], m[3]))[:3]
        out = [S.mock_velib(m[0]) for m in near]
    for v in out:
        v["distance_m"] = round(S.haversine_m(lat, lon, v["lat"], v["lon"]))
        v["walk_minutes"] = S.walk_minutes(v["distance_m"])
    return {"demo": demo, "stations": out}


async def _map_sncf(net: str, lat: float, lon: float, r: float) -> list:
    """V14 (TRAIN-01) : les gares du fichier SNCF national autour d'un point (seulement celles où passent des trains)."""
    return [st for st in await S._map_gtfs(net, lat, lon, r) if "train" in st["modes"]]


async def _map_ch(lat: float, lon: float, r: float) -> list:
    data = await S.ch_get("/locations", {"x": lat, "y": lon, "type": "station"})
    out = []
    for st in data.get("stations") or []:
        co = st.get("coordinate") or {}
        if not st.get("id") or co.get("x") is None:
            continue
        d = S.haversine_m(lat, lon, float(co["x"]), float(co["y"]))
        if d <= r:
            out.append(S._map_station(f"ch:{st['id']}", st.get("name", ""), float(co["x"]), float(co["y"]), [], d))
    return out


@router.get("/map/stops")
async def map_stops(lat: float = Query(ge=-90, le=90), lon: float = Query(ge=-180, le=180), r: float = 800, split: int = 0):
    """Les stations autour d'un point, pour la carte : leur nom, leur position, leurs lignes (pastilles), tous modes.
    Les réseaux voisins sont réunis (Monaco, Menton, Nice). 150 au plus, les plus proches. `split` (V14, UX-31) : les
    arrêts de bus à part des stations ; les anciennes versions de l'appli ne l'envoient pas, rien ne change pour elles."""
    r = max(150.0, min(3000.0, r))
    key = f"map{'4' if split else '3'}:{round(lat, 3)}:{round(lon, 3)}:{int(r // 100)}"
    if (hit := S.cache_get(key)) is not None:
        return hit
    nets = S.networks_at(lat, lon)
    jobs = []
    for net in nets[:3]:
        if net == "idf":
            jobs.append(S._map_idf(lat, lon, r, bool(split)))
        elif S.NETWORKS[net].get("provider") == "gtfs":
            jobs.append(S._map_gtfs(net, lat, lon, r))
        elif S.NETWORKS[net].get("provider") == "ch":
            jobs.append(S._map_ch(lat, lon, r))
    # V14 (TRAIN-01, 21/12, Malo : « Gare de Laval : aucun passage », « pas de passage pour les gares en dehors de
    # Paris ») : la gare SNCF (TER, Intercités, TGV, avec les retards en direct) est toujours sur la carte hors
    # d'Île-de-France, même quand le réseau national n'est pas parmi les trois plus proches ; elle remplace les arrêts
    # « gare » des réseaux de car ou de région à moins de 300 m, qui n'avaient pas les trains
    sn = S.sncf_net()
    if sn and nets[0] != "idf" and sn not in nets[:3] and S.stop_index(sn):
        jobs.append(S._map_sncf(sn, lat, lon, r))
    res = await asyncio.gather(*[asyncio.wait_for(j, 15) for j in jobs], return_exceptions=True)
    out: list = []
    for x in res:
        if not isinstance(x, Exception):
            out += x
    if sn:
        out = S.prefer_sncf_gares(out, sn)
    out = S.drop_cross_network_dupes(out)
    # les grandes stations (métro, tram, train) d'abord, puis les arrêts de bus les plus proches
    out.sort(key=lambda st: (0 if any(m != "bus" for m in st["modes"]) else 1, st["distance_m"]))
    out = out[:150]
    hit = {"stations": out, "networks": [n for n in nets[:3]]}
    S.cache_set(key, hit, 3600 if out else 120)
    return hit


async def _region_stops_payload(lat: float, lon: float, split: bool = False) -> tuple:
    """Les arrêts des réseaux présents au point (les mêmes que /map/stops, sur tout le réseau), compressés et gardés
    12 h : (gzip, max_age). Fait depuis les index du dépôt (backend/data/stops) : prêt dès le démarrage du serveur."""
    import gzip
    nets = S.networks_at(lat, lon)[:3]
    key = ("2:" if split else "") + ",".join(nets)
    hit = S._REGION_STOPS.get(key)
    if hit and hit[0] > time.time():
        S._REGION_STOPS.move_to_end(key)
        return hit[1], hit[2]
    # V11 (fluidité) : après un redémarrage, la copie du disque sert tout de suite (4,5 s pour Paris sinon) ; si elle a plus
    # de 12 h, une neuve se prépare en arrière-plan.
    disk = S._net_disk_get("region3:" + key, stale_ok=True)
    if disk:
        old = S._net_disk_age("region3:" + key) > 10 * 86400
        S._REGION_STOPS[key] = (time.time() + (60 if old else 12 * 3600), disk, 6 * 3600)
        if old and (key not in S._REGION_REBUILD or S._REGION_REBUILD[key].done()):
            S._REGION_REBUILD[key] = asyncio.create_task(S._region_stops_build(lat, lon, nets, key, force=True, split=split))
        return disk, 6 * 3600
    return await S._region_stops_build(lat, lon, nets, key, split=split)


async def _region_stops_build(lat: float, lon: float, nets: list, key: str, force: bool = False, split: bool = False) -> tuple:
    async with S._HEAVY:
        return await S._region_stops_build1(lat, lon, nets, key, force, split)


@router.get("/map/stops/region")
async def map_stops_region(request: Request, lat: float = Query(ge=-90, le=90), lon: float = Query(ge=-180, le=180), split: int = 0):
    """V10 : tous les arrêts de la région (réseaux présents au point), pour que la carte les garde dans le téléphone et
    trouve elle-même ceux autour de la vue, sans attendre le serveur ni le réseau (voir stopsdump.py)."""
    S._gtfs_prewarm(lat, lon)
    gz, max_age = await S._region_stops_payload(lat, lon, bool(split))
    return S._gz_json(request, gz, max_age)


def _gz_json(request: Request, gz: bytes, max_age: int) -> Response:
    headers = {"Cache-Control": f"public, max-age={max_age}" if max_age else "no-store", "Vary": "Accept-Encoding"}
    if "gzip" in (request.headers.get("accept-encoding") or ""):
        return Response(content=gz, media_type="application/json", headers={**headers, "Content-Encoding": "gzip"})
    import gzip
    return Response(content=gzip.decompress(gz), media_type="application/json", headers=headers)


@router.get("/map/lines")
async def map_lines(request: Request, lat: float = Query(ge=-90, le=90), lon: float = Query(ge=-180, le=180), r: float = 4000,
                    z: float = 15, modes: str = "metro,rer,train,tram", stations: int = 1):
    """Les tracés des lignes autour d'un point (carré de demi-côté r, en m), simplifiés selon le zoom `z`, à leurs vraies
    couleurs, avec les stations des lignes lourdes (`hub` = grande correspondance). GeoJSON compressé, gardé 6 h.
    `loading` : un réseau se prépare encore (premier téléchargement) ; la carte redemande un peu plus tard."""
    import gzip
    r = max(300.0, min(50000.0, r))
    level = next(name for zmin, name in S.LINE_LEVELS if z >= zmin)
    want = tuple(sorted({m for m in modes.split(",") if m in ("metro", "rer", "train", "tram", "bus")}))
    key = f"{round(lat, 3)}:{round(lon, 3)}:{int(r)}:{level}:{','.join(want)}:{int(bool(stations))}"
    hit = S._LINES_CACHE.get(key)
    if hit and hit[0] > time.time():
        S._LINES_CACHE.move_to_end(key)
        return S._gz_json(request, hit[1], hit[2])
    nets = S.networks_at(lat, lon)[:3]
    feats: list = []
    loading = False
    undrawn: set = set()
    for i, net in enumerate(nets):
        tr = await S.line_traces(net, wait=8 if i == 0 else 0)
        if tr is None:
            loading = True
            continue
        feats += tr.around(lat, lon, r, want, level)
        if i > 0:
            undrawn |= tr.undrawn
    heavy = set(want) - {"bus"}
    if stations and heavy:
        feats += S._drop_undrawn_stations(await S._net_stations(nets, lat, lon, r, level, heavy), undrawn)
    body = json.dumps({"type": "FeatureCollection", "features": feats, "loading": loading, "networks": nets}, ensure_ascii=False,
                      separators=(",", ":")).encode()
    gz = gzip.compress(body, 6)
    max_age = 0 if loading else 3600
    S._LINES_CACHE[key] = (time.time() + (30 if loading else 6 * 3600), gz, max_age)
    while len(S._LINES_CACHE) > 300:
        S._LINES_CACHE.popitem(last=False)
    return S._gz_json(request, gz, max_age)


@router.get("/map/audit", include_in_schema=False)
async def map_audit(lat: float = Query(ge=-90, le=90), lon: float = Query(ge=-180, le=180), img: int = 0, far: float = 120.0, top: int = 24):
    """V11 suite, point 5 (diagnostic, rien de secret) : toutes les lignes lourdes des réseaux au point, contrôlées avant
    (l'ancienne façon de reconstruire les tracés) et après (la nouvelle) : stations loin de leur tracé, traits qui
    reviennent sur eux-mêmes, bouts libres. `img=1` : la planche des lignes signalées, avant (gris) et après (couleur)."""
    import lines as L
    want = ("metro", "rer", "train", "tram")
    nets = S.networks_at(lat, lon)[:3]
    ck = f"{','.join(nets)}:{far}"
    hit = S._AUDIT.get(ck)
    if not hit or hit[0] < time.time() - 1800:
        stations = await S._net_stations(nets, lat, lon, 60000, "mid", set(want))
        built = {}
        for legacy in (True, False):
            feats: list = []
            for net in nets:
                if net == "idf":
                    path = await S._idf_traces_file()
                    data = await asyncio.to_thread(lambda: L.from_idfm(json.loads(path.read_bytes()), S._idf_routes(), S.repair_mode))
                elif S.NETWORKS.get(net, {}).get("provider") == "gtfs":
                    path = await S._gtfs_zip(net)
                    data = await asyncio.to_thread(L.from_gtfs, str(path), L.MODES, lambda rid, n=net: f"gtfs:{n}:{rid}", S.NETWORKS[net].get("remap"))
                else:
                    data = []
                tr = await asyncio.to_thread(L.Traces, data, legacy)
                feats += tr.whole(want, "mid")
            feats += json.loads(json.dumps(stations))
            await asyncio.to_thread(lambda f=feats, lg=legacy: L.round_corners(f, max_turn=181.0 if lg else 100.0))
            built[legacy] = (feats, await asyncio.to_thread(L.audit, feats, far))
        hit = (time.time(), built)
        S._AUDIT[ck] = hit
    built = hit[1]
    before, after = built[True][1], built[False][1]
    tot = lambda rep, k: sum(x[k] for x in rep)  # noqa: E731
    if not img:
        b_by = {(x["mode"], x["code"]): x for x in before}
        return {"networks": nets, "far_m": far, "lines": len(after),
                "before": {"far": tot(before, "far_n"), "back": tot(before, "back"), "ends": tot(before, "ends"), "flagged": sum(1 for x in before if x["score"])},
                "after": {"far": tot(after, "far_n"), "back": tot(after, "back"), "ends": tot(after, "ends"), "flagged": sum(1 for x in after if x["score"])},
                "worst": [{**x, "before": {k: b_by.get((x["mode"], x["code"]), {}).get(k) for k in ("far_n", "back", "ends", "score")}} for x in after[:top]]}
    score = {}
    for rep in (before, after):
        for x in rep:
            score[(x["mode"], x["code"])] = score.get((x["mode"], x["code"]), 0) + x["score"]
    pick = [k for k, v in sorted(score.items(), key=lambda kv: -kv[1]) if v][:top]
    a_by = {(x["mode"], x["code"]): x for x in after}

    def geom(feats, k):
        return [[tuple(p) for p in part] for f in feats if f["properties"].get("kind") == "line" and (f["properties"].get("mode"), f["properties"].get("code")) == k
                for part in f["geometry"]["coordinates"]]

    def st_of(feats, k):
        out = []
        for f in feats:
            pr = f["properties"]
            if pr.get("kind") == "st" and any((l.get("mode"), (l.get("code") or "").upper()) == (k[0], (k[1] or "").upper()) for l in json.loads(pr.get("lines") or "[]")):
                out.append((pr.get("name") or "", tuple(f["geometry"]["coordinates"])))
        return out
    pairs = [(a_by.get(k, {"mode": k[0], "code": k[1]}), geom(built[True][0], k), geom(built[False][0], k), st_of(built[False][0], k)) for k in pick]
    png = await asyncio.to_thread(L.planche, pairs)
    return Response(content=png, media_type="image/png")


@router.get("/map/network")
async def map_network(request: Request, lat: float = Query(ge=-90, le=90), lon: float = Query(ge=-180, le=180),
                      modes: str = "metro,rer,train,tram"):
    """10.0 : tout le réseau lourd (métro, RER, train, tram) des réseaux présents au point, lignes ENTIÈRES et toutes leurs
    stations, en une seule réponse préparée une fois et gardée 6 h (et 1 h dans le téléphone). La carte le charge une fois
    puis ne redemande plus rien en zoomant : plus de lignes coupées ni de lignes qui apparaissent et disparaissent.
    Les bus, trop nombreux, restent demandés par zone (/map/lines)."""
    for k in S.networks_at(lat, lon)[:3]:
        S._NET_USED[k] = time.time()
    S._gtfs_prewarm(lat, lon)
    gz, max_age = await S._network_payload(lat, lon, modes)
    return S._gz_json(request, gz, max_age)


@router.get("/map/rames")
async def map_rames(w: float = Query(default=2.0, ge=-180, le=180), s: float = Query(default=48.6, ge=-90, le=90),
                    e: float = Query(default=2.7, ge=-180, le=180), n: float = Query(default=49.1, ge=-90, le=90)):
    """V11 suite (point 15) : les rames en circulation dans la zone (ouest, sud, est, nord). « at » : l'heure des données
    de PRIM ; chaque rame donne l'arrêt d'avant, le prochain et celui d'après avec leurs heures : le téléphone la place
    sur le tracé et la fait avancer. « ok » faux avec « why » : pas de rames en direct (le téléphone le dit)."""
    S._RAMES["seen"] = time.time()
    box = (min(w, e), min(s, n), max(w, e), max(s, n))
    lst = [r for r in S._RAMES["list"] if rames_mod.in_box(r, box)]
    return {"at": S._RAMES["at"], "now": int(time.time()), "ok": S._RAMES["ok"], "why": S._RAMES["why"], "n": S._RAMES["n"],
            "empty_since": S._RAMES.get("empty_since"), "rames": lst[:900]}


@router.get("/map/networks")
async def map_networks():
    """V11 suite n°2 : les villes à métro ou tram, leur centre et leur zone : le téléphone garde leurs tracés d'avance et les
    affiche dès que la vue les touche."""
    out = []
    for net in S.HEAVY_NETWORKS:
        n = S.NETWORKS.get(net)
        if not n:
            continue
        lat, lon = n["center"]
        nets = S.networks_at(lat, lon)[:3]
        key = f"v3:{','.join(nets)}:metro,rer,train,tram"
        r = float(n.get("radius_km") or 25)
        dla, dlo = r / 111, r / (111 * max(0.2, math.cos(math.radians(lat))))
        out.append({"id": net, "city": n.get("city") or n.get("label"), "lat": round(lat, 2), "lon": round(lon, 2),
                    "bbox": S._NET_BBOX.get(key) or [round(lon - dlo, 3), round(lat - dla, 3), round(lon + dlo, 3), round(lat + dla, 3)]})
    return {"networks": out}


@router.get("/home/plan")
async def home_plan(lat: float = Query(ge=-90, le=90), lon: float = Query(ge=-180, le=180), net: Optional[str] = None):
    """V14 (accueil, « le plan de métro en fond du bleu ») : le plan du métro (ou du tram) autour de chez soi, en petit,
    pour le fond du bandeau. `net` : la ville choisie dans Réglages › Apparence › Fond de l'accueil (sinon celle du point).
    Une ville choisie loin du point : le plan est centré sur la ville. Vide tant que la carte de la ville se prépare."""
    import gzip
    import homeplan
    pick = homeplan.plan_net(S.networks_at(lat, lon), S.HEAVY_NETWORKS, net)
    if not pick or pick not in S.NETWORKS:
        return {"net": None, "city": None, "mode": None, "lines": [], "stations": [], "loading": False}
    n = S.NETWORKS[pick]
    clat, clon = (lat, lon) if pick in S.networks_at(lat, lon) else tuple(n["center"])
    key = f"{pick}:{clat:.2f}:{clon:.2f}"
    hit = S._HOME_PLAN.get(key)
    if hit and hit[0] > time.time():
        return hit[1]
    gz, _ = await S._network_payload(*n["center"])
    data = await asyncio.to_thread(lambda: json.loads(gzip.decompress(gz)))
    plan = await asyncio.to_thread(homeplan.build_plan, data.get("features") or [], round(clat, 2), round(clon, 2))
    out = {"net": pick, "city": n.get("city") or n.get("label"), "center": [round(clon, 2), round(clat, 2)], **plan, "loading": bool(data.get("loading"))}
    S._HOME_PLAN[key] = (time.time() + (60 if out["loading"] else 6 * 3600), out)
    while len(S._HOME_PLAN) > 60:
        S._HOME_PLAN.popitem(last=False)
    return out


@router.get("/map/line/{line_id:path}")
async def map_line(line_id: str, z: float = 13):
    """Le tracé entier d'une ligne (« line:IDFM:C01382 », « gtfs:nice:T1 ») : pour la montrer seule ou y faire avancer une
    rame (Labo)."""
    net = "idf" if line_id.startswith(("line:", "IDFM:", "idf:")) else line_id.split(":")[1] if line_id.startswith("gtfs:") and line_id.count(":") >= 2 else ""
    if net not in S.NETWORKS:
        raise HTTPException(404, "Ligne inconnue")
    tr = await S.line_traces(net, wait=25)
    if tr is None:
        return {"type": "FeatureCollection", "features": [], "loading": True}
    level = next(name for zmin, name in S.LINE_LEVELS if z >= zmin)
    f = tr.feature(f"line:{line_id}" if line_id.startswith("IDFM:") else line_id, level)
    if not f:
        raise HTTPException(404, "Ligne inconnue")
    return {"type": "FeatureCollection", "features": [f], "loading": False}


@router.get("/map/velib")
async def map_velib(lat: float = Query(ge=-90, le=90), lon: float = Query(ge=-180, le=180), r: float = 1500):
    """Les stations Vélib' autour d'un point, pour la carte (données ouvertes GBFS, sans clé) : vélos et places libres.
    Hors de la métropole parisienne, ou si le flux ne répond pas : aucune (jamais de stations inventées sur la carte)."""
    r = max(200.0, min(4000.0, r))
    if S.haversine_m(lat, lon, 48.8566, 2.3522) > 45000:
        return {"type": "FeatureCollection", "features": [], "ok": True}
    try:
        info = await S.velib_feed("station_information", 3600)
        status = {str(x["station_id"]): x for x in await S.velib_feed("station_status", 60)}
    except Exception as e:  # noqa: BLE001
        S.logger.warning("Vélib' indisponible pour la carte : %s", e)
        return {"type": "FeatureCollection", "features": [], "ok": False}
    near = sorted(((S.haversine_m(lat, lon, x["lat"], x["lon"]), x) for x in info if x.get("lat") is not None), key=lambda d: d[0])
    feats = []
    for d, x in near:
        if d > r or len(feats) >= 400:
            break
        v = velib_view(x, status.get(str(x["station_id"])))
        feats.append({"type": "Feature", "geometry": {"type": "Point", "coordinates": [round(v["lon"], 6), round(v["lat"], 6)]},
                      "properties": {"kind": "velib", "id": v["id"], "name": v["name"], "bikes": v["mechanical"] + v["ebike"],
                                     "ebikes": v["ebike"], "docks": v["docks"], "ok": 1 if v["ok"] else 0}})
    return {"type": "FeatureCollection", "features": feats, "ok": True}


def _tiles_db():
    import sqlite3
    f = S.NET_PREBUILT / "net.mbtiles"
    try:
        mt = f.stat().st_mtime
    except OSError:
        return None
    if S._TILES["db"] is None or S._TILES["mtime"] != mt:
        try:
            if S._TILES["db"] is not None:
                S._TILES["db"].close()
        except Exception:  # noqa: BLE001
            S._quiet()  # V14 (STAB-01) : comptée, plus avalée sans trace
            pass
        S._TILES["db"] = sqlite3.connect(f"file:{f}?mode=ro&immutable=1", uri=True, check_same_thread=False)
        S._TILES["mtime"] = mt
    return S._TILES["db"]


@router.get("/map/tiles.json")
async def map_tiles_info():
    db = S._tiles_db()
    return {"available": db is not None, "version": int(S._TILES["mtime"]) if db is not None else None, "minzoom": 6, "maxzoom": 14, "layer": "net"}


@router.get("/map/tiles/{z}/{x}/{y}.pbf")
async def map_tile(z: int, x: int, y: int):
    db = S._tiles_db()
    if db is None or not (0 <= z <= 22):
        return Response(status_code=204)
    row = db.execute("SELECT tile_data FROM tiles WHERE zoom_level=? AND tile_column=? AND tile_row=?", (z, x, (1 << z) - 1 - y)).fetchone()
    if not row or not row[0]:
        return Response(status_code=204, headers={"Cache-Control": "public, max-age=21600"})
    data = bytes(row[0])
    headers = {"Cache-Control": "public, max-age=21600"}
    if data[:2] == b"\x1f\x8b":
        headers["Content-Encoding"] = "gzip"
    return Response(content=data, media_type="application/x-protobuf", headers=headers)


def _base_db():
    import sqlite3
    try:
        mt = S.BASEMAP_FILE.stat().st_mtime
    except OSError:
        return None
    if S._BASE["db"] is None or S._BASE["mtime"] != mt:
        try:
            if S._BASE["db"] is not None:
                S._BASE["db"].close()
        except Exception:  # noqa: BLE001
            S._quiet()  # V14 (STAB-01) : comptée, plus avalée sans trace
            pass
        S._BASE["db"] = sqlite3.connect(f"file:{S.BASEMAP_FILE}?mode=ro&immutable=1", uri=True, check_same_thread=False)
        S._BASE["mtime"] = mt
    return S._BASE["db"]


@router.get("/map/base.json")
async def map_base_info():
    db = S._base_db()
    return {"available": db is not None, "version": int(S._BASE["mtime"]) if db is not None else None, "minzoom": 0, "maxzoom": 14,
            "bounds": S.BASEMAP_BOUNDS}


@router.get("/map/base/{z}/{x}/{y}.pbf")
async def map_base_tile(z: int, x: int, y: int):
    db = S._base_db()
    if db is None or not (0 <= z <= 14):
        return Response(status_code=204)
    row = db.execute("SELECT tile_data FROM tiles WHERE zoom_level=? AND tile_column=? AND tile_row=?", (z, x, (1 << z) - 1 - y)).fetchone()
    headers = {"Cache-Control": "public, max-age=86400"}
    if not row or not row[0]:
        return Response(status_code=204, headers=headers)
    data = bytes(row[0])
    if data[:2] == b"\x1f\x8b":
        headers["Content-Encoding"] = "gzip"
    return Response(content=data, media_type="application/x-protobuf", headers=headers)
