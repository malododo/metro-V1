"""Réseaux GTFS (Nancy, Nice) : un petit réseau fabriqué à la main, et un flux temps réel encodé à la main."""
import io
import zipfile
from datetime import datetime, timedelta

from gtfs import PARIS, Gtfs, StopIndex, build_index, parse_trip_updates, tidy_name


def make_zip(files: dict) -> bytes:
    b = io.BytesIO()
    with zipfile.ZipFile(b, "w") as z:
        for k, v in files.items():
            z.writestr(k, v)
    return b.getvalue()


# ligne T1 : A → B → C (sens 0) ; une course partielle A → B (sens 0, « B ») ; retour C → A (sens 1)
GTFS = make_zip({
    "routes.txt": "route_id,route_short_name,route_long_name,route_type,route_color,route_text_color\nT1,T1,A - C,0,E2231A,FFFFFF\n12,12,Bus douze,3,,\n",
    "stops.txt": "stop_id,stop_name,stop_lat,stop_lon,location_type,parent_station\n"
                 "PA,Gare A,48.690,6.180,1,\nA1,Gare A,48.6901,6.1801,0,PA\nA2,Gare A,48.6902,6.1802,0,PA\n"
                 "B1,Place B,48.695,6.185,0,\nC1,Centre C,48.700,6.190,0,\nX1,Seul,48.8,6.3,0,\n",
    "trips.txt": "route_id,service_id,trip_id,trip_headsign,direction_id\n"
                 "T1,S,t1,Centre C,0\nT1,S,t2,Centre C,0\nT1,S,t3,Place B,0\nT1,S,t4,Gare A,1\nT1,W,t5,Centre C,0\n12,S,b1,Place B,0\n",
    "calendar.txt": "service_id,monday,tuesday,wednesday,thursday,friday,saturday,sunday,start_date,end_date\n"
                    "S,1,1,1,1,1,1,1,20260101,20271231\nW,0,0,0,0,0,1,1,20260101,20271231\n",
    "calendar_dates.txt": "service_id,date,exception_type\nS,20261225,2\n",
    "stop_times.txt": "trip_id,arrival_time,departure_time,stop_id,stop_sequence\n"
                      "t1,08:00:00,08:00:00,A1,1\nt1,08:05:00,08:05:00,B1,2\nt1,08:10:00,08:10:00,C1,3\n"
                      "t2,08:20:00,08:20:00,A1,1\nt2,08:25:00,08:25:00,B1,2\nt2,08:30:00,08:30:00,C1,3\n"
                      "t3,08:12:00,08:12:00,A2,1\nt3,08:17:00,08:17:00,B1,2\n"
                      "t4,08:02:00,08:02:00,C1,1\nt4,08:12:00,08:12:00,A2,2\n"
                      "t5,08:40:00,08:40:00,A1,1\nt5,08:50:00,08:50:00,C1,3\n"
                      "b1,08:03:00,08:03:00,A1,1\nb1,08:09:00,08:09:00,B1,2\n",
})


def varint(n: int) -> bytes:
    out = b""
    while True:
        c = n & 0x7F
        n >>= 7
        if n:
            out += bytes([c | 0x80])
        else:
            return out + bytes([c])


def fld(num: int, v) -> bytes:
    if isinstance(v, int):
        return varint(num << 3) + varint(v)
    if isinstance(v, str):
        v = v.encode()
    return varint(num << 3 | 2) + varint(len(v)) + v


def feed(updates: dict) -> bytes:
    """{trip_id: [(stop_id, epoch, skipped)]} → FeedMessage."""
    out = fld(1, fld(1, "2.0") + fld(3, 1794093311))  # header
    for i, (trip, stops) in enumerate(updates.items()):
        tu = fld(1, fld(1, trip) + fld(5, "T1"))
        for sid, t, skipped in stops:
            stu = fld(1, 3) + fld(4, sid) + fld(3, fld(1, 30) + fld(2, t))
            if skipped:
                stu += fld(5, 1)
            tu += fld(2, stu)
        out += fld(2, fld(1, f"e{i}") + fld(3, tu))
    return out


def at(h, m, d=11):  # mercredi 11 novembre 2026
    return datetime(2026, 11, d, h, m, tzinfo=PARIS)


def test_load_and_lines():
    g = Gtfs(GTFS)
    assert set(g.stations) == {"PA", "B1", "C1"}  # X1 n'a aucun passage
    assert g.stations["PA"]["children"] == ["A1", "A2"]
    lines = g.station_lines("PA")
    assert [l["code"] for l in lines] == ["12", "T1"]
    assert lines[1]["mode"] == "tram" and lines[1]["color"] == "#E2231A"
    assert lines[0]["mode"] == "bus" and lines[0]["color"] == "#000000"
    assert [l["code"] for l in g.station_lines("PA", "tram")] == ["T1"]


def test_nearby_search_route_stations():
    g = Gtfs(GTFS)
    near = g.nearby(48.6905, 6.1805, "tram")
    assert near[0]["id"] == "PA" and near[0]["distance_m"] < 100
    assert [s["id"] for s in g.search("centre")] == ["C1"]
    assert [s["id"] for s in g.search("gare")] == ["PA"]
    assert g.search("z") == []
    assert [s["name"] for s in g.route_stations("T1")] == ["Centre C", "Gare A", "Place B"]


def test_departures_schedule_and_realtime():
    g = Gtfs(GTFS)
    now = at(7, 58)
    deps = g.departures("PA", "T1", now)
    assert [d["time"].strftime("%H:%M") for d in deps] == ["08:00", "08:12", "08:12", "08:20"]  # t1, t3 (A2), t4 retour, t2
    assert deps[0]["destination"] == "Centre C" and not deps[0]["realtime"]
    # temps réel : t1 a 3 min de retard à A1
    rt = parse_trip_updates(feed({"t1": [("A1", int(at(8, 3).timestamp()), False)]}))
    deps = g.departures("PA", "T1", now, rt)
    assert deps[0]["time"].strftime("%H:%M") == "08:03" and deps[0]["realtime"]
    # le samedi, la course t5 (service W) roule aussi
    sat = g.departures("PA", "T1", at(8, 35, 14))
    assert [d["time"].strftime("%H:%M") for d in sat] == ["08:40"]
    # Noël : service S retiré
    assert g.departures("PA", "T1", datetime(2026, 12, 25, 7, 58, tzinfo=PARIS)) == []


def test_after_midnight_trips():
    z = make_zip({
        "routes.txt": "route_id,route_short_name,route_type\nN,N1,3\n",
        "stops.txt": "stop_id,stop_name,stop_lat,stop_lon\nS1,Nuit,48,6\n",
        "trips.txt": "route_id,service_id,trip_id,trip_headsign,direction_id\nN,S,n1,Fin,0\n",
        "calendar.txt": "service_id,monday,tuesday,wednesday,thursday,friday,saturday,sunday,start_date,end_date\nS,1,1,1,1,1,1,1,20260101,20271231\n",
        "stop_times.txt": "trip_id,arrival_time,departure_time,stop_id,stop_sequence\nn1,24:30:00,24:30:00,S1,1\n",
    })
    g = Gtfs(z)
    deps = g.departures("S1", "N", at(0, 20))
    assert deps and deps[0]["time"] == at(0, 30)


def test_direction_groups_and_journeys():
    g = Gtfs(GTFS)
    groups = g.direction_groups("PA", "T1")
    assert groups[0]["name"] == "Centre C" and groups[0]["partial"] == ["Place B"]
    assert groups[1]["name"] == "Gare A"
    js = g.journeys("PA", "C1", at(7, 58))
    assert [(j["dep"].strftime("%H:%M"), j["arr"].strftime("%H:%M")) for j in js] == [("08:00", "08:10"), ("08:20", "08:30")]
    assert js[0]["line"]["code"] == "T1"
    assert g.journeys("C1", "PA", at(7, 58))[0]["dep"].strftime("%H:%M") == "08:02"  # le retour, dans l'autre sens


def test_rt_skipped_and_garbage():
    rt = parse_trip_updates(feed({"t1": [("A1", 100, True), ("B1", 200, False)], "t9": []}))
    assert rt == {"t1": {"~s:A1": 1, "B1": 200}}  # V10 : l'arrêt sauté est noté
    assert parse_trip_updates(b"") == {}


def test_cancelled_trip_and_station_board():
    # V10 : une course supprimée (CANCELED) ne s'affiche plus dans les passages ; dans le tableau d'une gare, elle
    # reste, marquée « supprimé » ; un retard donne le nombre de minutes
    g = Gtfs(GTFS)
    cancel = fld(1, fld(1, "t1") + fld(4, 3))
    rt = parse_trip_updates(fld(2, fld(1, "e0") + fld(3, cancel)))
    assert rt == {"t1": {"~x": 1}}
    now = at(7, 58)
    assert [d["time"].strftime("%H:%M") for d in g.departures("PA", "T1", now, rt)][:1] == ["08:12"]
    rt["t2"] = {"A1": int(at(8, 27).timestamp())}
    b = g.board("PA", now, rt)
    first = b[0]
    assert first["time"].strftime("%H:%M") == "08:00" and first["cancelled"] and first["dest"] == "Centre C"
    t2 = next(x for x in b if x["time"].strftime("%H:%M") == "08:20")
    assert t2["delay"] == 7 and t2["realtime"] and not t2["cancelled"]
    assert all(x["dest"] != "Gare A" for x in b)  # t4 finit ici : pas un départ


def test_subset_keeps_only_requested_stations():
    full, part = Gtfs(GTFS), Gtfs(GTFS, keep={"C1"})
    assert set(part.stations) == {"C1"} and part.keep == {"C1"}
    assert len(part.trip_ids) < len(full.trip_ids)  # seules les courses qui passent à C1
    now = at(7, 58)
    assert [d["time"] for d in part.departures("C1", "T1", now)] == [d["time"] for d in full.departures("C1", "T1", now)]
    # une station enfant demandée par son quai : toute la station est gardée
    assert set(Gtfs(GTFS, keep={"A2"}).stations) == {"PA"}


def test_index_matches_full_network():
    g = Gtfs(GTFS)
    data = build_index(g)
    import json
    ix = StopIndex(json.loads(json.dumps(data)))
    assert set(ix.stations) == set(g.stations)
    assert [l["code"] for l in ix.station_lines("PA")] == ["12", "T1"]
    assert [l["code"] for l in ix.station_lines("PA", "tram")] == ["T1"]
    assert ix.direction_groups("PA", "T1") == g.direction_groups("PA", "T1")
    assert [s["id"] for s in ix.search("centre")] == ["C1"]
    assert ix.nearby(48.6905, 6.1805, "tram")[0]["id"] == "PA"
    assert [s["name"] for s in ix.route_stations("T1")] == ["Centre C", "Gare A", "Place B"]


def test_missing_headsigns_use_last_stop():
    z = make_zip({
        "routes.txt": "route_id,route_short_name,route_type\nL,7,3\n",
        "stops.txt": "stop_id,stop_name,stop_lat,stop_lon\nS1,Début,48,6\nS2,Milieu,48.01,6\nS3,Terminus Nord,48.02,6\n",
        "trips.txt": "route_id,service_id,trip_id,direction_id\nL,S,x1,0\n",
        "calendar.txt": "service_id,monday,tuesday,wednesday,thursday,friday,saturday,sunday,start_date,end_date\nS,1,1,1,1,1,1,1,20260101,20271231\n",
        "stop_times.txt": "trip_id,arrival_time,departure_time,stop_id,stop_sequence\nx1,08:00:00,08:00:00,S1,1\nx1,08:05:00,08:05:00,S2,2\nx1,08:09:00,08:09:00,S3,3\n",
    })
    for g in (Gtfs(z), Gtfs(z, keep={"S1"})):
        assert g.departures("S1", "L", at(7, 58))[0]["destination"] == "Terminus Nord"
        assert g.direction_groups("S1", "L")[0]["name"] == "Terminus Nord"


def test_rt_delay_only():
    def stu_delay(sid, delay):
        enc = varint(delay if delay >= 0 else delay + (1 << 64))
        return fld(2, fld(1, 3) + fld(4, sid) + fld(3, varint(1 << 3) + enc))
    tu = fld(1, fld(1, "t1")) + stu_delay("A1", 120)
    rt = parse_trip_updates(fld(1, fld(1, "2.0")) + fld(2, fld(1, "e") + fld(3, tu)))
    assert rt == {"t1": {"~d:A1": 120, "~d": 120}}
    g = Gtfs(GTFS)
    deps = g.departures("PA", "T1", at(7, 58), rt)
    assert deps[0]["time"].strftime("%H:%M") == "08:02" and deps[0]["realtime"]
    # en avance (retard négatif)
    tu = fld(1, fld(1, "t1")) + stu_delay("A1", -60)
    rt = parse_trip_updates(fld(1, fld(1, "2.0")) + fld(2, fld(1, "e") + fld(3, tu)))
    assert rt["t1"]["~d:A1"] == -60


def test_tidy_names():
    assert tidy_name("duomo m1 m3") == "Duomo M1 M3"
    assert tidy_name("DUOMO M1") == "Duomo M1"
    assert tidy_name("sesto 1 maggio fs") == "Sesto 1 Maggio FS"
    assert tidy_name("piazza della repubblica") == "Piazza della Repubblica"
    assert tidy_name("GARE DE L'EST") == "Gare de l'Est"
    assert tidy_name("BraboisHopitaux") == "Brabois Hopitaux"
    assert tidy_name("Vaulx-en-Velin La Soie") == "Vaulx-en-Velin La Soie"  # déjà soigné : intact
    assert tidy_name("Masséna") == "Masséna"


def test_same_name_stops_merged():
    z = make_zip({
        "routes.txt": "route_id,route_short_name,route_type\nC9,C9,3\nC10,C10,3\n1,1,1\n",
        "stops.txt": "stop_id,stop_name,stop_lat,stop_lon\nP2,Bellecour A. Poncet,45.7570,4.8330\nP1,Bellecour A. Poncet,45.7572,4.8333\n"
                     "P9,Bellecour A. Poncet,45.7800,4.9000\nQ,Autre,45.70,4.80\n",
        "trips.txt": "route_id,service_id,trip_id,trip_headsign,direction_id\nC9,S,a,Fin,0\nC10,S,b,Fin,0\n1,S,c,Fin,0\n",
        "calendar.txt": "service_id,monday,tuesday,wednesday,thursday,friday,saturday,sunday,start_date,end_date\nS,1,1,1,1,1,1,1,20260101,20271231\n",
        "stop_times.txt": "trip_id,arrival_time,departure_time,stop_id,stop_sequence\na,08:00:00,08:00:00,P1,1\na,08:09:00,08:09:00,Q,2\n"
                          "b,08:05:00,08:05:00,P2,1\nb,08:15:00,08:15:00,Q,2\nc,08:07:00,08:07:00,P9,1\nc,08:20:00,08:20:00,Q,2\n",
    })
    g = Gtfs(z)
    assert sorted(g.stations) == ["P1", "P9", "Q"]  # P1 et P2 (30 m) réunis ; P9 (3 km) à part
    assert sorted(g.stations["P1"]["children"]) == ["P1", "P2"]
    assert [l["code"] for l in g.station_lines("P1")] == ["C9", "C10"]
    assert g.station_lines("P2") == g.station_lines("P1")  # l'ancien identifiant mène à la station réunie
    assert [d["time"].strftime("%H:%M") for d in g.departures("P2", "C10", at(7, 58))] == ["08:05"]
    ix = StopIndex(build_index(g))
    assert [l["code"] for l in ix.station_lines("P2")] == ["C9", "C10"]
    sub = Gtfs(z, keep={"P2"})
    assert sorted(sub.stations) == ["P1"] and sub.departures("P2", "C9", at(7, 58))


def test_routes_without_direction_ids():
    z = make_zip({
        "routes.txt": "route_id,route_short_name,route_type\nM,1,1\n",
        "stops.txt": "stop_id,stop_name,stop_lat,stop_lon\nS1,Duomo,45.46,9.19\nS2,Sesto,45.54,9.23\nS3,Rho,45.52,9.08\n",
        "trips.txt": "route_id,service_id,trip_id,trip_headsign\nM,S,a,Sesto\nM,S,b,Rho\nM,S,c,Sesto\n",
        "calendar.txt": "service_id,monday,tuesday,wednesday,thursday,friday,saturday,sunday,start_date,end_date\nS,1,1,1,1,1,1,1,20260101,20271231\n",
        "stop_times.txt": "trip_id,arrival_time,departure_time,stop_id,stop_sequence\na,08:00:00,08:00:00,S1,1\na,08:10:00,08:10:00,S2,2\n"
                          "b,08:02:00,08:02:00,S1,1\nb,08:12:00,08:12:00,S3,2\nc,08:05:00,08:05:00,S1,1\nc,08:15:00,08:15:00,S2,2\n",
    })
    g = Gtfs(z)
    assert g.routes["M"]["code"] == "M1"
    assert [x["name"] for x in g.direction_groups("S1", "M")] == ["Sesto", "Rho"]  # deux choix, pas un sens et son « partiel »


def test_search_by_words_and_rail_mode():
    """7.0 : la recherche marche par mots (« gare a », « a gare »), et un train (route_type 2) n'est pas un RER."""
    g = Gtfs(make_zip({
        "routes.txt": "route_id,route_short_name,route_long_name,route_type\nJ,J,Paris - Ermont,2\nT1,T1,Tram,0\n",
        "stops.txt": "stop_id,stop_name,stop_lat,stop_lon,location_type,parent_station\n"
                     "G1,Gare Part-Dieu Villette,45.76,4.86,0,\nG2,Part-Dieu Centre Commercial,45.761,4.857,0,\nG3,Bellecour,45.757,4.832,0,\nG4,Saxe - Gambetta,45.754,4.848,0,\n",
        "trips.txt": "route_id,service_id,trip_id,trip_headsign,direction_id\nJ,S,j1,Ermont,0\nT1,S,t1,Debourg,0\n",
        "calendar.txt": "service_id,monday,tuesday,wednesday,thursday,friday,saturday,sunday,start_date,end_date\nS,1,1,1,1,1,1,1,20260101,20271231\n",
        "stop_times.txt": "trip_id,arrival_time,departure_time,stop_id,stop_sequence\nj1,08:00:00,08:00:00,G1,1\nj1,08:10:00,08:10:00,G2,2\n"
                          "t1,08:00:00,08:00:00,G1,1\nt1,08:03:00,08:03:00,G3,2\nt1,08:06:00,08:06:00,G4,3\n",
    }))
    assert g.routes["J"]["mode"] == "train"
    assert [s["id"] for s in g.search("gare part dieu")] == ["G1"]
    assert [s["id"] for s in g.search("part dieu")][:2] == ["G1", "G2"]  # deux lignes avant une
    assert [s["id"] for s in g.search("dieu part")] == ["G1", "G2"]
    assert [s["id"] for s in g.search("saxe gamb")] == ["G4"]
    assert [s["id"] for s in g.search("bellecour")] == ["G3"]
    assert g.search("gare zzz") == []
    # l'index léger répond pareil
    from gtfs import StopIndex, build_index
    ix = StopIndex(build_index(g))
    assert [s["id"] for s in ix.search("gare part dieu")] == ["G1"]


def test_search_abbreviations():
    from gtfs import query_words
    assert query_words("St Charles") == ["saint", "charles"]
    assert query_words("pte  maillot") == ["porte", "maillot"]


def test_station_board_arrivals():
    # V11 (D17) : l'onglet Arrivées d'une gare (réseaux chargés en partie, comme les trains SNCF) : les courses qui
    # arrivent ici, la gare d'origine à la place de la destination, l'heure d'arrivée (avant l'arrêt à quai)
    z = make_zip({
        "routes.txt": "route_id,route_short_name,route_long_name,route_type\nTER,TER,TER,2\n",
        "stops.txt": "stop_id,stop_name,stop_lat,stop_lon,location_type,parent_station\n"
                     "PG,Grande Gare,48.84,2.37,1,\nG1,Grande Gare,48.84,2.37,0,PG\nO1,Origine,48.0,2.0,0,\nF1,Fin,49.0,3.0,0,\n",
        "trips.txt": "route_id,service_id,trip_id,trip_headsign,trip_short_name,direction_id\n"
                     "TER,S,r1,Fin,861001,0\nTER,S,r2,Grande Gare,861002,0\nTER,S,r3,Fin,861003,0\n",
        "calendar.txt": "service_id,monday,tuesday,wednesday,thursday,friday,saturday,sunday,start_date,end_date\n"
                        "S,1,1,1,1,1,1,1,20260101,20271231\n",
        "stop_times.txt": "trip_id,arrival_time,departure_time,stop_id,stop_sequence\n"
                          "r1,08:00:00,08:00:00,O1,1\nr1,08:20:00,08:24:00,G1,2\nr1,09:00:00,09:00:00,F1,3\n"
                          "r2,08:05:00,08:05:00,O1,1\nr2,08:30:00,08:30:00,G1,2\n"
                          "r3,08:40:00,08:40:00,G1,1\nr3,09:10:00,09:10:00,F1,2\n",
    })
    g = Gtfs(z, keep={"G1"})
    now = at(8, 10)
    arr = g.board("PG", now, arrivals=True)
    assert [(d["time"].strftime("%H:%M"), d["dest"], d["number"]) for d in arr] == [("08:20", "Origine", "861001"), ("08:30", "Origine", "861002")]
    dep = g.board("PG", now)
    assert [(d["time"].strftime("%H:%M"), d["dest"]) for d in dep] == [("08:24", "Fin"), ("08:40", "Fin")]  # r2 finit ici, r3 part d'ici
