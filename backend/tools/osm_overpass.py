"""16/12 (Malo : « fidèle au tracé des lignes ») : les vraies voies des lignes de métro, tram, RER et train, demandées à
OpenStreetMap ville par ville (API Overpass), pour remplacer les tracés grossiers (lines.refine_osm).

Avant : l'extrait France entier (4,5 Go) téléchargé puis réduit par osmium — trop long (plus de 25 min sur GitHub).
Ici : pour chaque réseau de networks.json, une seule question à Overpass, « les relations route de ces modes dans un
carré autour de la ville, avec la géométrie de leurs voies coupée à ce carré ». Quelques Mo par ville.

Même fichier de sortie que tools/osm_routes.py :
    {"ways": {"123": [[lon, lat], …]}, "routes": [{"t": "subway", "ref": "4", "name": …, "net": …, "w": [123, …]}]}

Seulement les réseaux qui ont un métro ou un tram (et l'Île-de-France, avec ses RER et trains) ; un budget de temps
(OSM_BUDGET, 20 min) : à la fin du budget, on écrit ce qu'on a. Le fichier de la semaine d'avant (branche « cartes »)
garde les villes qu'on n'a pas pu redemander : d'une semaine à l'autre, tout finit par être là.

Usage : python tools/osm_overpass.py sortie.json.gz [ancien.json.gz] [réseau …]
"""
import gzip
import json
import os
import sys
import time
import urllib.parse
import urllib.request

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ENDPOINTS = ["https://overpass-api.de/api/interpreter", "https://overpass.kumi.systems/api/interpreter",
             "https://maps.mail.ru/osm/tools/overpass/api/interpreter"]
TYPES = "subway|tram|light_rail|train|monorail|funicular"
SKIP_ROLES = ("platform", "stop", "station", "entry", "exit", "halt")
UA = "OptiGo-cartes/1.0 (https://optigoing.fr)"


def box(net: str, n: dict) -> tuple:
    lat, lon = n["center"]
    d = 0.55 if net == "idf" else 0.28  # ~60 km autour de Paris, ~30 km ailleurs
    return round(lat - d, 4), round(lon - d * 1.4, 4), round(lat + d, 4), round(lon + d * 1.4, 4)


DEADLINE = [float("inf")]  # au-delà, plus de nouvel essai : le fichier doit être écrit avant la fin de l'étape


def ask(q: str) -> dict:
    err = None
    for attempt in range(2):
        for url in ENDPOINTS:
            if time.time() > DEADLINE[0]:
                raise RuntimeError("plus le temps")
            try:
                req = urllib.request.Request(url, data=urllib.parse.urlencode({"data": q}).encode(), headers={"User-Agent": UA})
                with urllib.request.urlopen(req, timeout=330) as r:
                    return json.loads(r.read())
            except Exception as e:  # noqa: BLE001
                err = e
                print(f"  {url.split('/')[2]} : {e}", flush=True)
                time.sleep(5)
        time.sleep(15)
    raise RuntimeError(err)


def targets(nets: dict, only: list) -> list:
    """Les réseaux à demander : l'Île-de-France d'abord, puis ceux qui ont un métro ou un tram (d'après leur index)."""
    out = []
    for net, n in nets.items():
        if not isinstance(n, dict) or not n.get("center") or (only and net not in only):
            continue
        if net == "idf":
            out.insert(0, net)
            continue
        if not n.get("static"):
            continue
        f = os.path.join(HERE, "data", "stops", f"{net}.json.gz")
        try:
            with open(f, "rb") as fh:
                modes = {r[3] for r in json.loads(gzip.decompress(fh.read()))["routes"]}
        except Exception:  # noqa: BLE001
            continue
        if modes & {"metro", "tram"}:
            out.append(net)
    return out


def main(out: str, prev_path: str, only: list) -> None:
    with open(os.path.join(HERE, "networks.json"), encoding="utf-8") as f:
        nets = json.load(f)
    nets["idf"] = {"center": [48.857, 2.352]}  # l'Île-de-France est dans server.py, pas dans networks.json
    budget = float(os.environ.get("OSM_BUDGET") or 1200)
    DEADLINE[0] = time.time() + budget + 120
    prev = {"ways": {}, "routes": [], "nets": {}}
    if prev_path and os.path.exists(prev_path):
        try:
            with gzip.open(prev_path, "rt", encoding="utf-8") as f:
                prev = json.load(f)
            print(f"fichier précédent : {len(prev.get('nets') or {})} réseaux", flush=True)
        except Exception as e:  # noqa: BLE001
            print(f"fichier précédent illisible : {e}", flush=True)
    todo = targets(nets, only)
    # les réseaux jamais faits d'abord, puis les plus anciens
    # un réseau « fait » sans aucune ligne (le premier passage raté du 16/12) compte comme jamais fait
    with_routes = {r.get("n") for r in prev.get("routes") or []}
    seen_at = {k: v for k, v in (prev.get("nets") or {}).items() if k in with_routes}
    todo.sort(key=lambda k: (k != "idf", seen_at.get(k, 0)))
    ways: dict = {}
    routes: list = []
    done_at: dict = {}
    t0 = time.time()
    for net in todo:
        if time.time() - t0 > budget:
            print(f"budget atteint : {net} et la suite restent ceux de la semaine d'avant", flush=True)
            break
        n = nets[net]
        s, w, no, e = box(net, n)
        types = TYPES if net == "idf" else "subway|tram|light_rail|monorail|funicular"
        # « out body geom » : les membres de chaque relation avec la géométrie de leurs voies (16/12 : « out tags » ne
        # donnait que les noms, sans aucun membre — 0 ligne partout au premier passage)
        q = (f'[out:json][timeout:{300 if net == "idf" else 180}];relation["route"~"^({types})$"]({s},{w},{no},{e});'
             f"out body geom({s},{w},{no},{e});")
        t = time.time()
        try:
            data = ask(q)
        except Exception as ex:  # noqa: BLE001
            print(f"{net} : rien ({ex})", flush=True)
            continue
        nr = 0
        for el in data.get("elements") or []:
            if el.get("type") != "relation":
                continue
            tags = el.get("tags") or {}
            ws = []
            for m in el.get("members") or []:
                if m.get("type") != "way" or (m.get("role") or "").startswith(SKIP_ROLES):
                    continue
                g = [[round(p["lon"], 6), round(p["lat"], 6)] for p in (m.get("geometry") or []) if p]
                if len(g) < 2:
                    continue
                k = str(m["ref"])
                if k not in ways or len(g) > len(ways[k]):
                    ways[k] = g
                ws.append(m["ref"])
            if ws:
                routes.append({"t": tags.get("route", ""), "ref": tags.get("ref") or "", "name": tags.get("name") or "",
                               "net": tags.get("network") or "", "op": tags.get("operator") or "", "w": ws, "n": net})
                nr += 1
        done_at[net] = int(time.time())
        print(f"{net} : {nr} lignes ({time.time() - t:.0f} s)", flush=True)
        time.sleep(2)  # poli avec le service
    # les villes pas redemandées cette fois : celles de la semaine d'avant
    for r in prev.get("routes") or []:
        if r.get("n") and r["n"] not in done_at:
            routes.append(r)
            for wid in r.get("w") or []:
                k = str(wid)
                if k not in ways and k in (prev.get("ways") or {}):
                    ways[k] = prev["ways"][k]
    nets_at = {**{k: v for k, v in seen_at.items() if k not in done_at}, **done_at}
    with gzip.open(out, "wt", encoding="utf-8") as f:
        json.dump({"ways": ways, "routes": routes, "nets": nets_at}, f, separators=(",", ":"), ensure_ascii=False)
    print(f"OpenStreetMap : {len(done_at)} réseaux redemandés, {len(nets_at)} en tout, {len(routes)} lignes, {len(ways)} voies "
          f"en {time.time() - t0:.0f} s → {out}", flush=True)


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2] if len(sys.argv) > 2 else "", sys.argv[3:])
