"""V14 (PERF-03) : un gros réseau découpé sur le disque donne exactement les mêmes horaires que le fichier relu en entier."""
import random
import subprocess
import sys
from datetime import date

import gtfs
from gtfs import Gtfs, cut, cut_ok
from test_gtfs import GTFS, make_zip


def view(g: Gtfs) -> dict:
    """Tout ce qu'on lit d'un réseau, sans les numéros internes des courses."""
    trip = lambda k: (g.trip_ids[k], g.route_list[g.trip_route[k]], g.trip_dir[k], g.trip_head[k], g.trip_num[k], g.trip_orig[k], g.trip_service[k])  # noqa: E731
    return {"stations": g.stations, "norm": g._norm, "two": g._two_way, "keep": g.keep, "routes": g.routes, "alias": g.alias,
            "calendar": g.calendar, "exceptions": dict(g.exceptions), "stop_routes": g.stop_routes,
            "times": {q: sorted(zip(a, map(trip, g.st_trip[q]), g.st_dwell[q])) for q, a in g.st_secs.items()}}


def big(seed: int, heads: bool, numeric: bool = False) -> bytes:
    rnd = random.Random(seed)
    stops = "stop_id,stop_name,stop_lat,stop_lon,location_type,parent_station\n"
    for i in range(40):
        stops += f"P{i},Gare {i},{45 + i / 50},4.8,1,\n" if i % 4 == 0 else ""
        for q in "ab":
            stops += f"S{i}{q},Arrêt {i},{45 + i / 50 + (0.0005 if q == 'b' else 0)},4.8,0,{f'P{i}' if i % 4 == 0 else ''}\n"
    trips, times = "route_id,service_id,trip_id,trip_headsign,trip_short_name,direction_id\n", "trip_id,arrival_time,departure_time,stop_id,stop_sequence\n"
    for t in range(300):
        path = rnd.sample(range(40), rnd.randint(2, 9))
        head = (str(6000 + t) if numeric else f"Arrêt {path[-1]}") if heads or numeric else ""
        trips += f"R{t % 5},S,t{t},{head},{t if t % 3 else ''},{t % 2 if t % 5 else 0}\n"
        at = rnd.randint(5 * 3600, 25 * 3600)
        rows = []
        for n, i in enumerate(path):
            dep = at + (60 if n % 3 == 1 else 0)
            hms = lambda v: f"{v // 3600:02d}:{v // 60 % 60:02d}:{v % 60:02d}"  # noqa: E731
            rows.append(f"t{t},{hms(at)},{hms(dep) if n != 2 else ''},S{i}{rnd.choice('ab')},{n + 1}\n")
            at = dep + rnd.randint(60, 400)
        if t % 7 == 0:
            rows.reverse()  # un fichier pas rangé dans l'ordre des arrêts
        times += "".join(rows)
    return make_zip({"routes.txt": "route_id,route_short_name,route_long_name,route_type\n" + "".join(f"R{i},{i},Ligne {i},{(0, 1, 3, 2, 3)[i]}\n" for i in range(5)),
                     "stops.txt": stops, "trips.txt": trips, "stop_times.txt": times,
                     "calendar.txt": "service_id,monday,tuesday,wednesday,thursday,friday,saturday,sunday,start_date,end_date\nS,1,1,1,1,1,1,1,20260101,20271231\n",
                     "calendar_dates.txt": "service_id,date,exception_type\nS,20261225,2\n"})


def test_meme_reseau(tmp_path):
    cases = [(GTFS, None)] + [(big(n, h, num), rm) for n, h, num, rm in ((1, True, False, None), (2, False, False, {"metro": "tram"}), (3, False, True, None))]
    for n, (data, remap) in enumerate(cases):
        z, c = tmp_path / f"{n}.zip", tmp_path / f"{n}.cut"
        z.write_bytes(data)
        cut(str(z), str(c), remap)
        assert cut_ok(str(c), str(z), remap) and not cut_ok(str(c), str(z), {"metro": "rer"})
        every = sorted(Gtfs(data, remap=remap).stations)
        rnd = random.Random(n)
        for _ in range(6):
            keep = set(rnd.sample(every, rnd.randint(1, len(every)))) | {"inconnu"}
            a, b = Gtfs(data, keep, remap), Gtfs.from_cut(str(c), keep)
            va, vb = view(a), view(b)
            # les lignes à deux sens : comptées sur les courses gardées, les mêmes des deux côtés
            assert va == vb
            assert a.active(date(2026, 12, 21)) == b.active(date(2026, 12, 21)) and not b.active(date(2026, 12, 25))
            # ajouter les stations une à une : le même résultat que tout d'un coup
            one = Gtfs.from_cut(str(c), set())
            for k in sorted(keep):
                one.add({k})
            assert view(one) == va


def test_processus_a_part(tmp_path):
    z, c = tmp_path / "r.zip", tmp_path / "r.cut"
    z.write_bytes(GTFS)
    subprocess.run([sys.executable, gtfs.__file__, "--cut", str(z), str(c), "null"], check=True)
    assert cut_ok(str(c), str(z)) and set(Gtfs.from_cut(str(c), {"PA"}).stations) == {"PA"}
    z.write_bytes(big(5, True))
    assert not cut_ok(str(c), str(z))  # un nouveau fichier : à refaire
