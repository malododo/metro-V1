"""10.0 — Toute la France : les réseaux du point d'accès national transport.data.gouv.fr, en trois temps
(lancé chaque semaine par GitHub, .github/workflows/stops.yml) :

    python tools/build_france.py list                   # networks_auto.json : tous les horaires GTFS à lire
    python tools/build_france.py index --shard 0/4      # leurs index d'arrêts (data/stops/fr….json.gz), un quart
    python tools/build_france.py finish                 # centre, rayon et région de chaque réseau, doublons retirés,
                                                        # couverture par région (data/coverage_france.json)

Les fonctions de calcul sont dans backend/france.py (testées sans réseau).
"""
from __future__ import annotations

import argparse
import gzip
import json
import os
import sys
import zlib

import httpx

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
sys.path.insert(0, ROOT)
import france  # noqa: E402

AUTO = os.path.join(ROOT, "networks_auto.json")
MANUAL = os.path.join(ROOT, "networks.json")
STOPS = os.path.join(ROOT, "data", "stops")
COVER = os.path.join(ROOT, "data", "coverage_france.json")
UA = {"User-Agent": "QuaiDheure/10.0 (github.com/malododo/metro-V1)"}
API = "https://transport.data.gouv.fr/api/datasets"
COMMUNES = "https://geo.api.gouv.fr/communes?fields=code,nom,codeRegion,population,centre&format=json"
REGIONS = "https://geo.api.gouv.fr/regions"


def manual() -> dict:
    return {k: v for k, v in json.load(open(MANUAL, encoding="utf-8")).items() if not k.startswith("_")}


def get_json(url: str):
    r = httpx.get(url, headers=UA, timeout=120, follow_redirects=True)
    r.raise_for_status()
    return r.json()


def cmd_list(_a):
    datasets = get_json(API)
    known = [u for m in manual().values() for u in m.get("static") or []]
    feeds = france.pick_feeds(datasets, known)
    old = json.load(open(AUTO, encoding="utf-8")) if os.path.exists(AUTO) else {}
    for k, m in feeds.items():  # garder la géométrie de la semaine passée tant que la nouvelle n'est pas calculée
        for f in ("center", "radius_km", "region", "stops", "city"):
            if f in (old.get(k) or {}) and f not in m:
                m[f] = old[k][f]
    json.dump(dict(sorted(feeds.items())), open(AUTO, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    print(f"✓ {len(feeds)} fichiers d'horaires à lire, sur {sum(1 for d in datasets if d.get('type') == 'public-transit')} jeux de transport public")


def cmd_index(a):
    from build_stop_index import build  # noqa: E402 (même dossier)
    nets = json.load(open(AUTO, encoding="utf-8"))
    i, n = (int(x) for x in a.shard.split("/"))
    mine = [k for k in sorted(nets) if zlib.crc32(k.encode()) % n == i]
    failed = []
    for k in mine:
        print(f"— {k} ({nets[k]['label']})")
        try:
            build(k, nets[k])
        except Exception as e:  # noqa: BLE001
            print(f"✗ {k}: {e}")
            failed.append(k)
    print(f"{len(mine) - len(failed)}/{len(mine)} index faits" + (f" ; en échec : {', '.join(failed)}" if failed else ""))


def _points(net: str) -> list[tuple[float, float]]:
    f = os.path.join(STOPS, f"{net}.json.gz")
    if not os.path.exists(f):
        return []
    data = json.loads(gzip.decompress(open(f, "rb").read()))
    return [(s[2], s[3]) for s in data.get("stations") or []]


def _live(m: dict) -> bool:
    return bool(m.get("rt") or m.get("siri") or m.get("live")) and not m.get("rt_trial")


def cmd_finish(_a):
    communes = get_json(COMMUNES)
    regions = {r["code"]: r["nom"] for r in get_json(REGIONS)}
    cg = france.CommuneGrid(communes)
    man = manual()
    auto = json.load(open(AUTO, encoding="utf-8"))
    # les arrêts déjà lus : Île-de-France (PRIM, en direct) et networks.json
    all_pts, live_pts, nets = [], [], {}
    idf = _points("idf")
    all_pts += idf
    live_pts += idf
    nets["idf"] = {"region": "11", "live": True}
    for k, m in man.items():
        pts = _points(k)
        all_pts += pts
        if _live(m):
            live_pts += pts
        c = m.get("center")
        reg = cg.region(c[0], c[1]) if c else None
        if reg:
            nets[k] = {"region": reg, "live": _live(m)}
    seen = france.Grid(all_pts)
    kept, dups, empty = {}, [], []
    # les plus gros d'abord : un petit réseau doublé par un grand est retiré, pas l'inverse
    for k in sorted(auto, key=lambda k: -len(_points(k))):
        m = auto[k]
        pts = _points(k)
        geo = france.geometry(pts)
        if not geo:
            empty.append(k)
            continue
        if france.same_network(pts, seen):
            dups.append(k)
            try:
                os.remove(os.path.join(STOPS, f"{k}.json.gz"))
            except OSError:
                pass
            continue
        (lat, lon), radius = geo
        if france.haversine_km(lat, lon, 48.857, 2.352) < 60:  # en Île-de-France : PRIM lit déjà tout
            dups.append(k)
            try:
                os.remove(os.path.join(STOPS, f"{k}.json.gz"))
            except OSError:
                pass
            continue
        near = cg.nearest(lat, lon)
        reg = near[1] if near else None
        m.update({"center": [lat, lon], "radius_km": radius, "region": reg, "stops": len(pts)})
        m["city"] = near[0] if near else m.get("aom") or m["label"]  # la commune au centre du réseau
        kept[k] = m
        for p in pts:
            seen.cells[(int(p[0] // seen.cell), int(p[1] // seen.cell))].append(p)
        all_pts += pts
        if _live(m):
            live_pts += pts
        nets[k] = {"region": reg, "live": _live(m)}
    json.dump(dict(sorted(kept.items())), open(AUTO, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    cov = france.coverage(communes, france.Grid(all_pts), france.Grid(live_pts), regions, nets)
    from datetime import date
    cov["built"] = date.today().isoformat()
    cov["source"] = "transport.data.gouv.fr (horaires GTFS et flux GTFS-RT), INSEE via geo.api.gouv.fr (communes, population)"
    os.makedirs(os.path.dirname(COVER), exist_ok=True)
    json.dump(cov, open(COVER, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    fr = cov["france"]
    print(f"✓ {len(kept)} réseaux gardés, {len(dups)} doublons retirés, {len(empty)} sans arrêt")
    print(f"✓ France : horaires {fr['schedules']} % des habitants, minutes en direct {fr['live']} % ; "
          f"{fr['served']}/{fr['communes']} communes à moins de {cov['near_km']} km d'un arrêt")
    for r in cov["regions"]:
        print(f"   {r['name']}: {r['schedules']} % · {r['live']} % ({r['networks']} réseaux)"
              + (f" — sans arrêt : {', '.join(m['name'] for m in r['missing'][:5])}" if r["missing"] else ""))


def main():
    ap = argparse.ArgumentParser()
    sub = ap.add_subparsers(dest="cmd", required=True)
    sub.add_parser("list")
    p = sub.add_parser("index")
    p.add_argument("--shard", default="0/1")
    sub.add_parser("finish")
    a = ap.parse_args()
    {"list": cmd_list, "index": cmd_index, "finish": cmd_finish}[a.cmd](a)


if __name__ == "__main__":
    main()
