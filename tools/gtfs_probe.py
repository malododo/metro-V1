"""Sonde (GitHub Actions) : à quoi ressemblent les données ouvertes de Nancy, Nice et Lausanne."""
import csv, io, json, time, zipfile, collections, datetime, sys
import httpx
from google.transit import gtfs_realtime_pb2

NETS = {
    "nice": ("https://chouette.enroute.mobi/api/v1/datas/OpendataRLA/gtfs.zip", "https://ara-api.enroute.mobi/rla/gtfs/trip-updates"),
    "nancy": ("https://transport.data.gouv.fr/resources/83710/download", "https://proxy.transport.data.gouv.fr/resource/fluo-stan-nancy-gtfs-rt-trip-update"),
}
H = {"User-Agent": "QuaiDheure-probe/1.0 github.com/malododo/metro-V1"}
c = httpx.Client(timeout=120, follow_redirects=True, headers=H)

def rows(z, name, n=None):
    with z.open(name) as f:
        r = csv.DictReader(io.TextIOWrapper(f, "utf-8-sig"))
        for i, row in enumerate(r):
            if n is not None and i >= n:
                break
            yield row

for net, (static, rt) in NETS.items():
    print(f"\n==================== {net}")
    t = time.time(); r = c.get(static); print("static", r.status_code, len(r.content), "bytes", round(time.time() - t, 1), "s", r.url)
    z = zipfile.ZipFile(io.BytesIO(r.content))
    for i in z.infolist():
        print(f"  {i.filename:28} {i.file_size:>11}")
    for name in ("agency.txt", "routes.txt", "stops.txt", "trips.txt", "calendar.txt", "calendar_dates.txt", "stop_times.txt"):
        if name in z.namelist():
            print(" --", name)
            for row in rows(z, name, 3):
                print("   ", json.dumps(row, ensure_ascii=False)[:400])
    trips = {row["trip_id"]: row for row in rows(z, "trips.txt")}
    routes = {row["route_id"]: row for row in rows(z, "routes.txt")}
    stops = {row["stop_id"]: row for row in rows(z, "stops.txt")}
    print("counts trips", len(trips), "routes", len(routes), "stops", len(stops),
          "parents", sum(1 for s in stops.values() if s.get("location_type") == "1"))
    print("route_types", collections.Counter(r.get("route_type") for r in routes.values()))
    t = time.time(); sr = collections.defaultdict(set); n = 0
    for row in rows(z, "stop_times.txt"):
        n += 1
        tr = trips.get(row["trip_id"])
        if tr:
            sr[row["stop_id"]].add(tr["route_id"])
    print("stop_times rows", n, "stop->routes built in", round(time.time() - t, 1), "s; stops with routes", len(sr))
    t = time.time(); rr = c.get(rt); print("rt", rr.status_code, len(rr.content), "bytes", round(time.time() - t, 1), "s", rr.headers.get("content-type"))
    feed = gtfs_realtime_pb2.FeedMessage(); feed.ParseFromString(rr.content)
    now = int(time.time())
    print("rt entities", len(feed.entity), "header ts", feed.header.timestamp, "age", now - feed.header.timestamp)
    known = horizon = with_time = with_delay = 0; ex = 0; stu_stops = set()
    for e in feed.entity:
        if not e.HasField("trip_update"):
            continue
        tu = e.trip_update
        if tu.trip.trip_id in trips:
            known += 1
        for s in tu.stop_time_update:
            stu_stops.add(s.stop_id)
            ev = s.departure if s.HasField("departure") else s.arrival
            if ev.time:
                with_time += 1; horizon = max(horizon, ev.time - now)
            elif ev.delay:
                with_delay += 1
        if ex < 3:
            ex += 1
            print("  TU trip", tu.trip.trip_id, "route", tu.trip.route_id, "dir", tu.trip.direction_id, "start", tu.trip.start_date, tu.trip.start_time,
                  "rel", tu.trip.schedule_relationship, "nstu", len(tu.stop_time_update))
            for s in list(tu.stop_time_update)[:3]:
                print("     stu", s.stop_sequence, s.stop_id, "arr", s.arrival.time, s.arrival.delay, "dep", s.departure.time, s.departure.delay, "rel", s.schedule_relationship)
    print("trip ids known in static:", known, "/", len(feed.entity), "| stu with abs time", with_time, "with delay only", with_delay,
          "| horizon min", horizon // 60, "| stu stops", len(stu_stops), "known stops", len(stu_stops & set(stops)))

print("\n==================== lausanne")
r = c.get("https://transport.opendata.ch/v1/stationboard", params={"station": "Lausanne, Riponne-M. Béjart", "limit": 6})
for e in r.json().get("stationboard", []):
    st = e.get("stop") or {}
    print(" ", e.get("category"), e.get("number"), "→", e.get("to"), "| dep", st.get("departure"), "| delay", st.get("delay"), "| prognosis", json.dumps(st.get("prognosis")))
r = c.get("https://transport.opendata.ch/v1/connections", params={"from": "Lausanne, Riponne-M. Béjart", "to": "Lausanne, gare", "limit": 2})
for cn in r.json().get("connections", []):
    print("  conn", cn["from"]["departure"], "->", cn["to"]["arrival"], cn.get("duration"), [ (s.get("journey") or {}).get("category") for s in cn.get("sections", [])])
