"""16/12 (Malo : « fidèle au tracé des lignes ») : les vraies voies des lignes de métro, tram, RER et train, demandées à
OpenStreetMap ville par ville (API Overpass), pour remplacer les tracés grossiers (lines.refine_osm).

Avant : l'extrait France entier (4,5 Go) téléchargé puis réduit par osmium — trop long (plus de 25 min sur GitHub).
Ici : pour chaque réseau de networks.json, une seule question à Overpass, « les relations route de ces modes dans un
carré autour de la ville, avec la géométrie de leurs voies coupée à ce carré ». Quelques Mo par ville.

Même fichier de sortie que tools/osm_routes.py :
    {"ways": {"123": [[lon, lat], …]}, "routes": [{"t": "subway", "ref": "4", "name": …, "net": …, "w": [123, …]}]}

Usage : python tools/osm_overpass.py osm_routes.json.gz [réseau …]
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


def ask(q: str) -> dict:
    err = None
    for attempt in range(3):
        for url in ENDPOINTS:
            try:
                req = urllib.request.Request(url, data=urllib.parse.urlencode({"data": q}).encode(), headers={"User-Agent": UA})
                with urllib.request.urlopen(req, timeout=300) as r:
                    return json.loads(r.read())
            except Exception as e:  # noqa: BLE001
                err = e
                print(f"  {url.split('/')[2]} : {e}", flush=True)
                time.sleep(5)
        time.sleep(20 * (attempt + 1))
    raise RuntimeError(err)


def main(out: str, only: list) -> None:
    with open(os.path.join(HERE, "networks.json"), encoding="utf-8") as f:
        nets = json.load(f)
    ways: dict = {}
    routes: list = []
    seen_rel: set = set()
    done = 0
    t0 = time.time()
    for net, n in nets.items():
        if not isinstance(n, dict) or not n.get("center") or (only and net not in only):
            continue
        if n.get("country") and n["country"] not in ("FR", "fr"):
            pass  # Overpass couvre le monde : Milan, Lausanne aussi
        s, w, no, e = box(net, n)
        q = (f'[out:json][timeout:240];relation["route"~"^({TYPES})$"]({s},{w},{no},{e});'
             f"out tags geom({s},{w},{no},{e});")
        t = time.time()
        try:
            data = ask(q)
        except Exception as ex:  # noqa: BLE001
            print(f"{net} : rien ({ex})", flush=True)
            continue
        nr = 0
        for el in data.get("elements") or []:
            if el.get("type") != "relation" or el["id"] in seen_rel:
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
                seen_rel.add(el["id"])
                routes.append({"t": tags.get("route", ""), "ref": tags.get("ref") or "", "name": tags.get("name") or "",
                               "net": tags.get("network") or "", "op": tags.get("operator") or "", "w": ws})
                nr += 1
        done += 1
        print(f"{net} : {nr} lignes ({time.time() - t:.0f} s)", flush=True)
        time.sleep(2)  # poli avec le service
    with gzip.open(out, "wt", encoding="utf-8") as f:
        json.dump({"ways": ways, "routes": routes}, f, separators=(",", ":"), ensure_ascii=False)
    print(f"OpenStreetMap : {done} réseaux, {len(routes)} lignes, {len(ways)} voies en {time.time() - t0:.0f} s → {out}")


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2:])
