"""V14 (CARTE-04) : les trains posés sur les rails officiels."""
import json
import math
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import rail as R  # noqa: E402

DX, DY = 1000 / R.KX, 1000 / R.KY  # 1 km


def P(x, y):
    return [4.8 + x * DX, 45.7 + y * DY]


def arc(cx, cy, r, a0, a1, n=30):
    return [P(cx + r * math.cos(a0 + (a1 - a0) * k / n), cy + r * math.sin(a0 + (a1 - a0) * k / n)) for k in range(n + 1)]


# une ligne ouest-est qui fait une bosse, et un embranchement vers le nord à x = 10 (son bout est à 40 m de la ligne)
MAIN = [P(x / 5, 2 * math.sin(x / 5 / 20 * math.pi)) for x in range(0, 101)]
NORTH = [P(10, 2.04)] + [P(10 + (y / 10) ** 2 / 20, 2 + y / 10) for y in range(1, 81)]
FAR = [P(0, 9), P(20, 9)]  # une ligne fermée plus au nord


def line(code, *parts, mode="train", id=None):
    return {"type": "Feature", "properties": {"kind": "line", "mode": mode, "code": code, "id": id or f"gtfs:x:{code}", "color": "#0749FF"},
            "geometry": {"type": "MultiLineString", "coordinates": [list(p) for p in parts]}}


def off(f, rails):
    """L'écart le plus grand entre le tracé et les rails."""
    r = R.Rails(rails)
    worst = 0
    for p in f["geometry"]["coordinates"]:
        for a, b in zip(p, p[1:]):
            for k in range(11):
                q = [a[0] + (b[0] - a[0]) * k / 10, a[1] + (b[1] - a[1]) * k / 10]
                worst = max(worst, min((d for d, _ in r.around(q, 3000)), default=9999))
    return worst


def test_de_gare_en_gare_sur_les_rails():
    direct = line("A", [P(0, 0.1), P(20, 0.1)])                       # sans arrêt : tout droit, à 2 km des rails au milieu
    omnibus = line("B", [P(0, 0.1), P(5, 1.6), P(10, 2.2), P(15, 1.6), P(20, 0.1)])
    branche = line("C", [P(0, 0.1), P(10, 2.2), P(13.2, 10)])
    st = R.lay([direct, omnibus, branche], [MAIN, NORTH])
    assert st["recalees"] == 3 and st["km_restes"] == 0
    for f in (direct, omnibus, branche):
        assert off(f, [MAIN, NORTH]) < 40
    # les deux trains de la même voie : exactement le même trait
    assert direct["geometry"] == omnibus["geometry"]


def test_une_voie_une_seule_fois_par_ligne():
    f = line("A", [P(0, 0.1), P(20, 0.1)], [P(0, 0.1), P(10, 2.2), P(13.2, 10)], [P(20, 0.1), P(0, 0.1)])
    R.lay([f], [MAIN, NORTH])
    km = sum(R.dist(a, b) for p in f["geometry"]["coordinates"] for a, b in zip(p, p[1:])) / 1000
    assert 20 + 8 < km < 21.5 + 10  # la grande ligne et la branche, chacune une fois


def test_sans_rails_le_trace_reste():
    corse = line("X", [P(300, 0), P(305, 0), P(310, 1)])
    idf = line("H", [P(0, 0.1), P(20, 0.1)], id="line:IDFM:C01737")
    metro = line("M", [P(0, 0.1), P(20, 0.1)], mode="metro")
    avant = json.dumps([corse, idf, metro])
    R.lay([corse, idf, metro], [MAIN])
    assert json.dumps([corse, idf, metro]) == avant


def test_pas_de_detour_absurde():
    # deux gares que les rails ne relient qu'en faisant 4 fois la distance : on garde le trait d'avant
    boucle = [P(0, 0), P(0, 20), P(5, 20), P(5, 0)]
    f = line("A", [P(0, 0), P(5, 0)])
    R.lay([f], [boucle])
    assert f["geometry"]["coordinates"] == [[P(0, 0), P(5, 0)]]


def test_quai_en_cul_de_sac_sans_ergot():
    quai = [P(5, 1.42), P(5.3, 1.8)]
    f = line("A", [P(0, 0), P(5.3, 1.82), P(20, 0)])
    R.lay([f], [MAIN, quai])
    assert len(f["geometry"]["coordinates"]) == 1 and off(f, [MAIN]) < 40


def test_lignes_en_service(tmp_path):
    import gzip
    d = {"type": "FeatureCollection", "features": [
        {"properties": {"mnemo": "EXPLOITE"}, "geometry": {"type": "LineString", "coordinates": MAIN}},
        {"properties": {"MNEMO": "FERME D"}, "geometry": {"type": "LineString", "coordinates": FAR}},
        {"properties": {"mnemo": "EXPLOITE"}, "geometry": None}]}
    p = tmp_path / "r.gz"
    p.write_bytes(gzip.compress(json.dumps(d).encode()))
    assert R.load(str(p)) == [MAIN]


def test_gares_de_cars_enlevees():
    ls = json.dumps([{"id": "a"}])
    st = lambda n, p, l=ls: {"properties": {"kind": "st", "modes": "train", "name": n, "lines": l}, "geometry": {"type": "Point", "coordinates": p}}  # noqa: E731
    out = R.drop_ghosts([st("Gare", P(5, 1.42)), st("Arrêt TCL", P(5.3, 1.8)), st("Autre ligne", P(5.3, 1.8), json.dumps([{"id": "b"}])), st("Loin", P(60, 5))], [MAIN])
    assert [f["properties"]["name"] for f in out] == ["Gare", "Autre ligne", "Loin"]


def test_tout_le_pays(tmp_path):
    from test_gtfs import make_zip
    st = "stop_id,stop_name,stop_lat,stop_lon,location_type,parent_station\n"
    for n, p in (("A", P(0, 0.1)), ("B", P(10, 2.2)), ("C", P(20, 0.1)), ("D", P(13.2, 10))):
        st += f"{n},Gare {n},{p[1]},{p[0]},1,\nq{n},Gare {n},{p[1]},{p[0]},0,{n}\n"
    trips, times = "route_id,service_id,trip_id\n", "trip_id,arrival_time,departure_time,stop_id,stop_sequence\n"
    n = 0
    for rid, path, k in (("R1", "ABC", 20), ("R1", "CBA", 20), ("R1", "AC", 10), ("R1", "AD", 1), ("BUS", "AD", 5)):
        for _ in range(k):
            n += 1
            trips += f"{rid},S,t{n}\n"
            times += "".join(f"t{n},08:0{i}:00,08:0{i}:00,q{s},{i}\n" for i, s in enumerate(path))
    z = tmp_path / "s.zip"
    z.write_bytes(make_zip({"routes.txt": "route_id,route_short_name,route_long_name,route_type,route_color\nR1,K1,x,2,0749FF\nBUS,K2,x,3,\n",
                            "stops.txt": st, "trips.txt": trips, "stop_times.txt": times}))
    feats, gares = R.national(str(z), "sncf")
    assert [f["properties"]["code"] for f in feats] == ["K1"] and {g["properties"]["name"] for g in gares} == {"Gare A", "Gare B", "Gare C"}  # ni les cars, ni la course rare
    R.lay(feats, [MAIN, NORTH])
    assert off(feats[0], [MAIN]) < 40 and len(feats[0]["geometry"]["coordinates"]) == 1
    assert [g["properties"]["name"] for g in R.missing_stations(gares[:1], gares)] == [g["properties"]["name"] for g in gares[1:]]


def test_arret_de_car_au_milieu_et_etranger():
    # la ligne passe par un arrêt de car à 3 km des rails, puis finit à l'étranger, à 60 km : ni crochet, ni trait droit
    f = line("A", [P(0, 0.1), P(5, 1.6), P(8, 6), P(10, 2.2), P(20, 0.1), P(80, 0)])
    R.lay([f], [MAIN])
    assert len(f["geometry"]["coordinates"]) == 1 and off(f, [MAIN]) < 40


def test_trou_du_fichier_et_voie_neutralisee():
    a, b = MAIN[:50], MAIN[51:]                     # 400 m manquent au milieu
    f = line("A", [P(0, 0.1), P(20, 0.1)])
    R.lay([f], [a, b])
    assert off(f, [MAIN]) < 40 and len(f["geometry"]["coordinates"]) == 1
    mid = R.Part(MAIN[40:61])
    mid.w = R.weight({"mnemo": "NEUT"})
    f = line("A", [P(0, 0.1), P(20, 0.1)])
    R.lay([f], [MAIN[:41], mid, MAIN[60:]])
    assert mid.w == 3 and off(f, [MAIN]) < 40
    assert R.weight({"MNEMO": "FERME D"}) == 0 and R.weight({"mnemo": "EXPLOITE"}) == 1 == R.weight({})
