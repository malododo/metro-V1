"""Sonde n°2 : le module backend/gtfs.py sur les vraies données (temps de chargement, mémoire, passages)."""
import resource, sys, time
from datetime import datetime
sys.path.insert(0, "backend")
import httpx
from google.transit import gtfs_realtime_pb2
from gtfs import Gtfs, parse_trip_updates, PARIS

NETS = {
    "nice": ("https://chouette.enroute.mobi/api/v1/datas/OpendataRLA/gtfs.zip", "https://ara-api.enroute.mobi/rla/gtfs/trip-updates", ["Masséna", "Garibaldi", "Gare Thiers"]),
    "nancy": ("https://transport.data.gouv.fr/resources/83710/download", "https://proxy.transport.data.gouv.fr/resource/fluo-stan-nancy-gtfs-rt-trip-update", ["Point Central", "Gare", "Place Stanislas"]),
}
c = httpx.Client(timeout=120, follow_redirects=True, headers={"User-Agent": "QuaiDheure-probe/1.0"})
for net, (st, rt, names) in NETS.items():
    print("=====", net)
    data = c.get(st).content
    t = time.time(); g = Gtfs(data); dt = time.time() - t
    print(f"load {dt:.1f}s  maxrss {resource.getrusage(resource.RUSAGE_SELF).ru_maxrss/1024:.0f} MB  stations {len(g.stations)}  routes {len(g.routes)}")
    raw = c.get(rt).content
    mine = parse_trip_updates(raw)
    feed = gtfs_realtime_pb2.FeedMessage(); feed.ParseFromString(raw)
    ref = {}
    for e in feed.entity:
        if e.HasField("trip_update"):
            d = {}
            for s in e.trip_update.stop_time_update:
                ev = s.departure if s.HasField("departure") and s.departure.time else s.arrival
                if ev.time and s.schedule_relationship != 1:
                    d[s.stop_id] = ev.time
            if d:
                ref.setdefault(e.trip_update.trip.trip_id, {}).update(d)
    print("decoder equal to bindings:", mine == ref, len(mine), "trips")
    now = datetime.now(PARIS)
    for q in names:
        hits = g.search(q, 3)
        print(" search", q, "→", [(h["id"], h["name"], [l["code"] for l in h["lines"]][:8]) for h in hits])
        if not hits:
            continue
        h = hits[0]
        for ln in h["lines"][:2]:
            grp = g.direction_groups(h["id"], ln["id"])
            deps = g.departures(h["id"], ln["id"], now, mine)
            print(f"   {ln['code']} ({ln['mode']}) sens:", [(x['name'], x['partial'][:2]) for x in grp])
            print("     ", [(d["time"].strftime("%H:%M"), d["destination"][:18], "RT" if d["realtime"] else "th") for d in deps[:5]])
    hh = g.search(names[0], 1)
    hh2 = g.search(names[1], 1)
    if hh and hh2:
        js = g.journeys(hh[0]["id"], hh2[0]["id"], now)
        print(" journeys", names[0], "→", names[1], [(j["dep"].strftime("%H:%M"), j["arr"].strftime("%H:%M"), j["line"]["code"]) for j in js])
    near = g.nearby(h["lat"], h["lon"], "tram")
    print(" nearby tram:", [(s["name"], s["distance_m"], [l["code"] for l in s["lines"]]) for s in near[:3]])
