"""Tracés des lignes pour la carte (10.0), hors ligne : une petite fixture au format d'IDFM (Montmartre) et un GTFS
fabriqué à la main (avec et sans shapes.txt)."""
import io
import json
import os
import math
import zipfile

import pytest

import lines as LN

from lines import LEVELS, Traces, around_box, bridge, clip, dedupe, from_gtfs, from_idfm, is_hub, simplify, station_feature

HERE = os.path.dirname(os.path.abspath(__file__))
FIX = json.load(open(os.path.join(HERE, "data", "idfm_traces_fixture.geojson"), encoding="utf-8"))
PIGALLE = (48.88241, 2.33744)
# ce que l'index des stations sait des lignes (l'id et les couleurs de l'appli)
ROUTES = {
    "C01382": {"id": "line:IDFM:C01382", "code": "12", "mode": "metro", "color": "#00643C", "text_color": "#FFFFFF"},
    "C01372": {"id": "line:IDFM:C01372", "code": "2", "mode": "metro", "color": "#0055C8", "text_color": "#FFFFFF"},
    "C01679": {"id": "line:IDFM:C01679", "code": "T3b", "mode": "tram", "color": "#00643C", "text_color": "#FFFFFF"},
}


def fix_mode(code, mode):  # comme server.repair_mode : « L » est un train
    return "train" if code in ("L", "J", "N") else mode


def npts(feats):
    return sum(len(p) for f in feats for p in f["geometry"]["coordinates"])


# ---------------------------------------------------------------- géométrie
def test_simplify_drops_aligned_points_and_keeps_corners():
    line = [(2.30 + i * 0.001, 48.80) for i in range(11)]
    assert simplify(line, 2) == [line[0], line[-1]]
    corner = [(2.30, 48.80), (2.31, 48.80), (2.31, 48.81)]
    assert simplify(corner, 5) == corner
    wiggle = [(2.30 + i * 0.0001, 48.80 + (0.00001 if i % 2 else 0)) for i in range(20)]  # ±1 m
    assert len(simplify(wiggle, 2)) == 2 and len(simplify(wiggle, 0.1)) > 10


def test_clip_keeps_one_point_outside_each_end():
    box = (2.0, 48.0, 3.0, 49.0)
    pts = [(1.0, 48.5), (1.5, 48.5), (2.5, 48.5), (2.6, 48.5), (3.5, 48.5), (4.0, 48.5)]
    assert clip(pts, box) == [[(1.5, 48.5), (2.5, 48.5), (2.6, 48.5), (3.5, 48.5)]]
    across = [(1.0, 48.5), (4.0, 48.5)]  # traverse la boîte sans y avoir de point
    assert clip(across, box) == [across]
    assert clip([(5.0, 5.0), (6.0, 6.0)], box) == []


def test_dedupe_removes_return_direction_keeps_branch():
    a = [(2.30 + i * 0.001, 48.80) for i in range(30)]
    back = list(reversed(a))
    branch = [(2.315, 48.80 + i * 0.001) for i in range(15)]
    kept = dedupe([a, back, branch, a[5:12]])
    assert len(kept) == 2 and a in kept and branch in kept


# ---------------------------------------------------------------- Île-de-France
def test_from_idfm_uses_index_then_file_fields():
    lines = from_idfm(FIX, ROUTES, fix_mode)
    by = {l["id"]: l for l in lines}
    m12 = by["line:IDFM:C01382"]
    assert (m12["code"], m12["mode"], m12["color"]) == ("12", "metro", "#00643C")
    m4 = by["line:IDFM:C01374"]  # pas dans l'index : les champs du fichier
    assert (m4["code"], m4["mode"]) == ("4", "metro")
    rer = by["line:IDFM:C01743"]
    assert rer["mode"] == "rer" and rer["code"] == "B"
    l_train = [l for l in lines if l["code"] == "L"][0]  # sans référence : mode corrigé, couleur du fichier
    assert l_train["mode"] == "train" and l_train["color"] == "#D282BE" and l_train["id"] == "idf:train:L"
    assert by["line:IDFM:C01679"]["mode"] == "tram"
    assert len([l for l in lines if l["id"] == "line:IDFM:C01383"]) == 1  # MultiLineString : une ligne, deux morceaux
    assert len(by["line:IDFM:C01383"]["parts"]) == 2
    assert all(len(p) >= 2 for l in lines for p in l["parts"])


def test_traces_around_filters_by_area_mode_and_level():
    tr = Traces(from_idfm(FIX, ROUTES, fix_mode))
    near = tr.around(*PIGALLE, 600, ("metro", "rer", "train", "tram"), "fine")
    codes = {f["properties"]["code"] for f in near}
    assert {"2", "12"} <= codes and "T3b" not in codes and "B" not in codes
    assert [f["properties"]["rank"] for f in near] == sorted(f["properties"]["rank"] for f in near)
    box = around_box(*PIGALLE, 600)
    m12 = next(f for f in near if f["properties"]["code"] == "12")
    full = tr.feature("line:IDFM:C01382", "fine")
    assert npts([m12]) < npts([full])  # découpé autour de la vue
    for part in m12["geometry"]["coordinates"]:  # chaque morceau entre dans la vue (un point de marge à chaque bout)
        assert any(box[0] <= x <= box[2] and box[1] <= y <= box[3] for x, y in part)
    trams = tr.around(48.8977, 2.352, 1500, ("tram",), "mid")
    assert [f["properties"]["code"] for f in trams] == ["T3b"]
    assert tr.around(*PIGALLE, 600, ("bus",), "fine") == []
    wide_fine = tr.around(*PIGALLE, 5000, ("metro",), "fine")
    wide_coarse = tr.around(*PIGALLE, 5000, ("metro",), "coarse")
    assert npts(wide_coarse) < npts(wide_fine)
    assert all(len(str(x).split(".")[-1]) <= LEVELS["coarse"][1] for f in wide_coarse for p in f["geometry"]["coordinates"] for x, _ in p)
    props = m12["properties"]
    assert props == {"kind": "line", "id": "line:IDFM:C01382", "code": "12", "mode": "metro", "color": "#00643C", "text_color": "#FFFFFF", "rank": 3}


def test_feature_and_unknown_line():
    tr = Traces(from_idfm(FIX, ROUTES, fix_mode))
    f = tr.feature("line:IDFM:C01383")
    assert f and len(f["geometry"]["coordinates"]) == 2
    assert tr.feature("line:IDFM:nope") is None
    assert len(Traces([])) == 0 and Traces([]).around(*PIGALLE, 1000) == []


# ---------------------------------------------------------------- stations
def L(code, mode, color="#000000"):
    return {"id": f"l{code}", "code": code, "color": color, "text_color": "#FFFFFF", "mode": mode}


def test_hubs():
    assert is_hub([L("2", "metro"), L("12", "metro")])
    assert is_hub([L("4", "metro"), L("B", "rer")])
    assert not is_hub([L("12", "metro"), L("40", "bus"), L("85", "bus")])
    assert not is_hub([L("12", "metro"), L("12", "metro")])
    st = {"id": "idfmap:IDFM:71409", "name": "Pigalle", "lat": 48.88241, "lon": 2.33744,
          "lines": [L("2", "metro", "#0055C8"), L("12", "metro", "#00643C"), L("30", "bus")]}
    f = station_feature(st)
    p = f["properties"]
    assert f["geometry"]["coordinates"] == [2.33744, 48.88241]
    assert (p["kind"], p["hub"], p["color"], p["modes"], p["heavy"]) == ("st", 1, "#0055C8", "bus,metro", "metro")
    assert [l["code"] for l in json.loads(p["lines"])] == ["2", "12", "30"]
    assert station_feature({**st, "lines": [L("30", "bus")]}) is None


# ---------------------------------------------------------------- réseaux en GTFS
def make_zip(files: dict) -> bytes:
    b = io.BytesIO()
    with zipfile.ZipFile(b, "w") as z:
        for k, v in files.items():
            z.writestr(k, v)
    return b.getvalue()


def shape_rows(sid, pts):
    return "".join(f"{sid},{lat},{lon},{i}\n" for i, (lon, lat) in enumerate(pts))


T1 = [(6.18 + i * 0.001, 48.69 + i * 0.0004) for i in range(40)]
BASE = {
    "routes.txt": "route_id,route_short_name,route_long_name,route_type,route_color,route_text_color\n"
                  "T1,T1,Tram un,0,E2231A,FFFFFF\n12,12,Bus douze,3,,\nM,1,Metro,1,,\n",
    "stops.txt": "stop_id,stop_name,stop_lat,stop_lon,location_type,parent_station\n"
                 "A,Gare A,48.690,6.180,0,\nB,Place B,48.695,6.185,0,\nC,Centre C,48.700,6.190,0,\nD,Dépôt,48.705,6.195,0,\n",
    "stop_times.txt": "trip_id,arrival_time,departure_time,stop_id,stop_sequence\n"
                      "b1,08:00:00,08:00:00,A,1\nb1,08:05:00,08:05:00,B,2\nb1,08:09:00,08:09:00,C,3\n"
                      "b2,08:20:00,08:20:00,A,1\nb2,08:25:00,08:25:00,B,2\n"
                      "m1,08:00:00,08:00:00,A,1\nm1,08:03:00,08:03:00,C,5\nm1,08:06:00,08:06:00,D,9\n",
}


def test_from_gtfs_shapes_dedupes_directions_and_keeps_branches():
    branch = [(6.20, 48.70 + i * 0.001) for i in range(20)]
    z = make_zip({**BASE,
                  "trips.txt": "route_id,service_id,trip_id,direction_id,shape_id\n"
                               "T1,S,t1,0,s0\nT1,S,t2,0,s0\nT1,S,t3,1,s1\nT1,S,t4,1,s1\nT1,S,t5,0,sp\nT1,S,t6,0,sb\n"
                               "12,S,b1,0,\n12,S,b2,0,\nM,S,m1,0,\n",
                  "shapes.txt": "shape_id,shape_pt_lat,shape_pt_lon,shape_pt_sequence\n" + shape_rows("s0", T1)
                                + shape_rows("s1", list(reversed(T1))) + shape_rows("sp", T1[3:15]) + shape_rows("sb", branch)})
    lines = from_gtfs(z, ("tram", "metro"), lambda rid: f"gtfs:nancy:{rid}")
    by = {l["id"]: l for l in lines}
    t1 = by["gtfs:nancy:T1"]
    assert (t1["code"], t1["mode"], t1["color"]) == ("T1", "tram", "#E2231A")
    assert len(t1["parts"]) == 2  # le tracé principal (un seul sens) et l'embranchement
    assert t1["parts"][0][0] == T1[0] or t1["parts"][0][0] == T1[-1]
    m = by["gtfs:nancy:M"]  # sans tracé publié : la suite de ses arrêts ; « 1 » → « M1 »
    assert m["code"] == "M1" and m["parts"] == [[(6.180, 48.690), (6.190, 48.700), (6.195, 48.705)]]
    assert "gtfs:nancy:12" not in by  # les bus seulement si demandés


def test_from_gtfs_without_shapes_uses_longest_trip():
    z = make_zip({**BASE, "trips.txt": "route_id,service_id,trip_id,direction_id\n12,S,b1,0\n12,S,b2,0\nT1,S,x,0\n"})
    lines = from_gtfs(z, ("bus",))
    assert [l["id"] for l in lines] == ["12"]
    assert lines[0]["parts"] == [[(6.180, 48.690), (6.185, 48.695), (6.190, 48.700)]]  # b1 (3 arrêts) plutôt que b2
    assert lines[0]["color"] == "#8E8E93"  # pas de couleur publiée : le gris des bus
    tr = Traces(lines)
    assert tr.around(48.695, 6.185, 2000, ("bus",))[0]["properties"]["mode"] == "bus"
    assert from_gtfs(make_zip({"routes.txt": "route_id,route_type\nX,3\n"}), ("metro",)) == []


def test_whole_returns_full_lines_never_clipped():
    """10.0 : le réseau entier arrive d'un coup, chaque ligne en entier (même ce qui est loin du point), selon les modes."""
    tr = Traces(from_idfm(FIX, ROUTES, fix_mode))
    feats = tr.whole(("metro", "rer", "train", "tram"))
    assert feats and all(f["properties"]["kind"] == "line" for f in feats)
    # chaque ligne a autant de points que sa version « mid » complète : rien n'est coupé
    for f in feats:
        full = tr.feature(f["properties"]["id"], "mid")
        assert f["geometry"]["coordinates"] == full["geometry"]["coordinates"]
    # le dessin suit l'ordre trains, RER, métro, tram ; les modes non demandés sont absents
    ranks = [f["properties"]["rank"] for f in feats]
    assert ranks == sorted(ranks)
    only_metro = tr.whole(("metro",))
    assert {f["properties"]["mode"] for f in only_metro} <= {"metro"}
    assert Traces([]).whole() == []


def test_short_straight_piece_between_stations_is_kept():
    """V10 : la ligne 12 coupée entre Trinité et Notre-Dame-de-Lorette. Le fichier d'IDFM a ce morceau tout droit
    (2 points, au bout des morceaux voisins) : il ne doit pas passer pour « déjà dessiné »."""
    west = [(2.32784, 48.87567), (2.3300, 48.8760), (2.33311, 48.87633)]  # jusqu'à Trinité
    gap = [(2.33311, 48.87633), (2.3375, 48.87605)]                       # Trinité → Notre-Dame-de-Lorette
    east = [(2.3375, 48.87605), (2.3377, 48.8770), (2.33786, 48.87817)]
    kept = dedupe([west, gap, east])
    assert gap in kept and len(kept) == 3


def test_straight_station_to_station_trains_are_not_drawn():
    """V10 : l'étoile grise autour de Paris (SNCF nationale, des traits droits de 20 à 600 km) n'est plus dessinée ;
    un tram sans tracé (une station tous les 500 m) l'est toujours."""
    tgv = {"id": "gtfs:fr81:tgv", "code": "TGV", "mode": "train", "parts": [[(2.3735, 48.8443), (4.8593, 45.7605), (5.3802, 43.3029)]]}
    tram = {"id": "gtfs:x:T1", "code": "T1", "mode": "tram", "parts": [[(2.30, 48.80), (2.305, 48.802), (2.31, 48.804), (2.315, 48.806)]]}
    tr = Traces([tgv, tram])
    assert tr.undrawn == {"gtfs:fr81:tgv"}
    assert [f["properties"]["id"] for f in tr.whole()] == ["gtfs:x:T1"]


def test_long_jump_is_cut():
    """Un tracé presque bon, mais avec un saut de 60 km : le saut n'est pas dessiné, le reste oui."""
    near = [(2.30 + i * 0.002, 48.80) for i in range(10)]
    far = [(3.20 + i * 0.002, 48.80) for i in range(10)]
    tr = Traces([{"id": "x", "code": "TER", "mode": "train", "parts": [near + far]}])
    geom = tr.whole()[0]["geometry"]["coordinates"]
    assert len(geom) == 2



def test_missing_piece_is_bridged():
    """V10 : le fichier d'IDFM n'a rien entre Trinité et Notre-Dame-de-Lorette (300 m) : les deux bouts sont reliés."""
    west = [(2.32784, 48.87567), (2.3300, 48.8760), (2.33311, 48.87633)]
    east = [(2.3375, 48.87605), (2.3377, 48.8770), (2.33786, 48.87817)]
    out = bridge([west, east])
    assert [(2.33311, 48.87633), (2.3375, 48.87605)] in out or [(2.3375, 48.87605), (2.33311, 48.87633)] in out
    tr = Traces([{"id": "m12", "code": "12", "mode": "metro", "parts": [west, east]}])
    assert len(tr.whole()[0]["geometry"]["coordinates"]) == 3


def test_terminus_and_branch_are_not_bridged():
    """Un terminus à 2 km de tout reste libre ; une branche qui part du tronc n'est pas reliée à autre chose."""
    trunk = [(2.30 + i * 0.002, 48.80) for i in range(10)]                 # 2.300 → 2.318
    branch = [(2.310, 48.80), (2.312, 48.803), (2.314, 48.806)]           # part du milieu du tronc
    far = [(2.36 + i * 0.002, 48.80) for i in range(5)]                    # à plus de 3 km
    out = bridge([trunk, branch, far])
    assert len(out) == 3


# ---------------------------------------------------------------- V11 (D25) : les stations sur leurs tracés
def test_snap_stations_puts_station_on_its_line_and_keeps_real_position():
    from lines import snap_stations
    line = {"type": "Feature", "geometry": {"type": "MultiLineString", "coordinates": [[[2.30, 48.85], [2.32, 48.85]]]},
            "properties": {"kind": "line", "code": "12", "mode": "metro"}}
    lines_json = json.dumps([{"code": "12", "mode": "metro"}])
    near = {"type": "Feature", "geometry": {"type": "Point", "coordinates": [2.31, 48.8504]},  # ≈ 45 m au nord
            "properties": {"kind": "st", "id": "a", "lines": lines_json}}
    far = {"type": "Feature", "geometry": {"type": "Point", "coordinates": [2.31, 48.86]},  # ≈ 1,1 km : on ne bouge pas
           "properties": {"kind": "st", "id": "b", "lines": lines_json}}
    other = {"type": "Feature", "geometry": {"type": "Point", "coordinates": [2.31, 48.8503]},  # pas sur cette ligne
             "properties": {"kind": "st", "id": "c", "lines": json.dumps([{"code": "4", "mode": "metro"}])}}
    assert snap_stations([line, near, far, other]) == 1
    assert near["geometry"]["coordinates"] == [2.31, 48.85]
    assert (near["properties"]["lon0"], near["properties"]["lat0"]) == (2.31, 48.8504)
    assert far["geometry"]["coordinates"] == [2.31, 48.86] and "lat0" not in far["properties"]
    assert other["geometry"]["coordinates"] == [2.31, 48.8503]


def test_snap_stations_hub_goes_where_its_lines_meet():
    from lines import snap_stations
    a = {"type": "Feature", "geometry": {"type": "MultiLineString", "coordinates": [[[2.30, 48.85], [2.32, 48.85]]]},
         "properties": {"kind": "line", "code": "1", "mode": "metro"}}
    b = {"type": "Feature", "geometry": {"type": "MultiLineString", "coordinates": [[[2.31, 48.84], [2.31, 48.86]]]},
         "properties": {"kind": "line", "code": "2", "mode": "metro"}}
    hub = {"type": "Feature", "geometry": {"type": "Point", "coordinates": [2.3105, 48.8505]},
           "properties": {"kind": "st", "id": "h", "lines": json.dumps([{"code": "1", "mode": "metro"}, {"code": "2", "mode": "metro"}])}}
    snap_stations([a, b, hub])
    x, y = hub["geometry"]["coordinates"]
    assert abs(x - 2.31) < 1e-4 and abs(y - 48.85) < 1e-4


# ---------------------------------------------------------------- V11 suite, point 5 : les tracés repris
def test_dedupe_keeps_the_tail_that_is_not_drawn_yet():
    """Le RER A qui s'arrêtait à 100 m de Nanterre-Préfecture : un morceau presque entièrement sur un autre, mais avec un
    bout à lui (l'arrivée en gare) ; ce bout reste, le reste (déjà dessiné) part."""
    main = [(2.30 + i * 0.001, 48.80) for i in range(30)]
    other = main[5:29] + [(main[28][0], 48.80 - k * 0.0005) for k in range(1, 5)]  # 220 m vers le sud, au bout
    kept = dedupe([main, other])
    assert main in kept and len(kept) == 2
    tail = [k for k in kept if k is not main][0]
    assert tail[-1] == other[-1] and len(tail) <= 7


def test_dedupe_ignores_small_doubles_in_the_middle():
    """Les deux sens qui s'écartent un peu sur 60 m au milieu : pas de petit double trait."""
    main = [(2.30 + i * 0.001, 48.80) for i in range(30)]
    other = main[:10] + [(2.3105, 48.8004), (2.3115, 48.8004)] + main[12:]
    assert dedupe([main, other]) == [main]


def test_bridge_never_goes_backwards():
    """Un trait qui repartirait en arrière (le faux trait droit du T1) n'est pas tracé ; un trou dans la suite de la ligne l'est."""
    west = [(2.300, 48.80), (2.305, 48.80), (2.310, 48.80)]
    ahead = [(2.312, 48.80), (2.317, 48.80), (2.322, 48.80)]
    assert len(bridge([west, ahead])) == 3
    behind = [(2.312, 48.8000), (2.306, 48.8020), (2.300, 48.8040)]  # son bout est à côté, mais elle revient vers l'ouest
    assert len(bridge([west, behind])) == 2


def test_round_corners_keeps_u_turns():
    from lines import round_corners
    u = [[2.30, 48.80], [2.31, 48.80], [2.31, 48.8002], [2.30, 48.8002]]  # boucle de terminus : deux virages de 90°
    loop = {"type": "Feature", "geometry": {"type": "MultiLineString", "coordinates": [u]}, "properties": {"kind": "line"}}
    hair = [[2.30, 48.80], [2.31, 48.80], [2.30, 48.80001]]  # demi-tour sec
    pin = {"type": "Feature", "geometry": {"type": "MultiLineString", "coordinates": [hair]}, "properties": {"kind": "line"}}
    round_corners([loop, pin])
    assert [2.31, 48.8] in pin["geometry"]["coordinates"][0]


def test_audit_finds_station_far_from_its_line_and_planche_draws():
    from lines import audit, planche
    line = {"type": "Feature", "geometry": {"type": "MultiLineString", "coordinates": [[[2.30, 48.80], [2.32, 48.80]]]},
            "properties": {"kind": "line", "id": "a", "code": "A", "mode": "rer", "color": "#E2231A"}}
    lines_json = json.dumps([{"mode": "rer", "code": "A"}])
    near = {"type": "Feature", "geometry": {"type": "Point", "coordinates": [2.31, 48.8001]}, "properties": {"kind": "st", "name": "Près", "lines": lines_json}}
    far = {"type": "Feature", "geometry": {"type": "Point", "coordinates": [2.3215, 48.8015]}, "properties": {"kind": "st", "name": "Loin", "lines": lines_json}}
    rep = audit([line, near, far], 120)
    assert rep[0]["far_n"] == 1 and rep[0]["far"][0]["name"] == "Loin" and rep[0]["ends"] == 2
    png = planche([(rep[0], [[(2.30, 48.80), (2.32, 48.80)]], [[(2.30, 48.80), (2.32, 48.80)]], [("Près", (2.31, 48.8001))])])
    assert png[:4] == b"\x89PNG"


def _feat(code, parts):
    return {"type": "Feature", "properties": {"kind": "line", "mode": "metro", "code": code},
            "geometry": {"type": "MultiLineString", "coordinates": parts}}


def test_close_gaps_refermes_partout():
    """V12 (B5) : un bout qui s'arrête 37 m avant la suite de la même ligne est recollé ; un vrai terminus, une autre
    ligne et une voie parallèle à côté ne bougent pas."""
    import lines as L
    # ligne 3 à Havre-Caumartin (vraies coordonnées) : 37 m de trou, droit devant
    a = _feat("3", [[[2.33126, 48.87144], [2.32792, 48.87329]], [[2.32754, 48.87351], [2.32438, 48.87515]]])
    # une autre ligne au même endroit : jamais reliée à la 3
    b = _feat("9", [[[2.3270, 48.8738], [2.3250, 48.8745]]])
    # terminus : la voie d'en face passe à 15 m sur le côté, pas devant
    c = _feat("7", [[[2.30, 48.80], [2.301, 48.80]], [[2.299, 48.80014], [2.3015, 48.80014]]])
    feats = [a, b, c]
    assert L.close_gaps(feats) == 1
    p = a["geometry"]["coordinates"][0]
    assert abs(p[-1][0] - 2.32754) < 1e-6 and abs(p[-1][1] - 48.87351) < 1e-6
    assert b["geometry"]["coordinates"] == [[[2.3270, 48.8738], [2.3250, 48.8745]]]
    assert L.close_gaps(feats) == 0  # plus rien à refermer


import lines as lines_mod  # noqa: E402


# ---------------------------------------------------------------- 16/12 : les vraies voies d'OpenStreetMap
def _arc(lat0=48.8885, lon0=2.30, n=60, off=0.0):
    """Une voie courbe de ~1,2 km (un quart de cercle), décalée de `off` degrés (l'autre voie)."""
    import math as m
    return [[lon0 + (0.012 + off) * m.cos(m.pi / 2 * k / (n - 1)), lat0 + (0.008 + off) * m.sin(m.pi / 2 * k / (n - 1))] for k in range(n)]


def _osm(routes, ways):
    return lines_mod.OsmIndex({"routes": routes, "ways": {str(k): v for k, v in ways.items()}})


def test_osm_remplace_un_trace_grossier():
    arc = _arc()
    old = [arc[0], arc[30], arc[-1]]  # trois arrêts reliés tout droit : jusqu'à ~150 m de la vraie voie
    a, b = arc[:31], arc[30:]          # deux voies bout à bout
    other = _arc(off=0.00003)           # l'autre sens, à 3 m
    osm = _osm([{"t": "tram", "ref": "T3b", "w": [1, 2]}, {"t": "tram", "ref": "T3b", "w": [3]},
                {"t": "tram", "ref": "T3b", "w": [9]}],   # le T3b d'une autre ville : écarté
               {1: a, 2: b, 3: other, 9: [[4.8, 45.7], [4.81, 45.71]]})
    lines = [{"id": "line:IDFM:C01679", "code": "T3b", "mode": "tram", "parts": [old]}]
    assert lines_mod.refine_osm(lines, osm) == 1
    parts = lines[0]["parts"]
    assert lines[0]["osm"] and len(parts) == 1           # un seul sens (l'autre voie n'est pas prise), en un trait
    assert len(parts[0]) == 60                            # 31 + 30 points, le point commun une seule fois
    assert all(abs(x - 4.8) > 1 for p in parts for x, _ in p)
    tr = lines_mod.Traces(lines)
    assert len(tr.lines["line:IDFM:C01679"]["parts"]) == 1  # l'autre sens, déjà dessiné, n'est pas doublé


def test_osm_garde_l_ancien_trace_quand_il_ne_suit_pas():
    arc = _arc()
    lines = [{"id": "m4", "code": "4", "mode": "metro", "parts": [arc]}]
    half = _osm([{"t": "subway", "ref": "4", "w": [1]}], {1: arc[:20]})  # OpenStreetMap n'a qu'un tiers de la ligne
    assert lines_mod.refine_osm(lines, half) == 0 and lines[0]["parts"] == [arc]
    wrong = _osm([{"t": "tram", "ref": "4", "w": [1]}], {1: arc})        # un tram « 4 » n'est pas le métro 4
    assert lines_mod.refine_osm(lines, wrong) == 0
    assert lines_mod.refine_osm(lines, None) == 0


def test_osm_numero_de_metro():
    arc = _arc()
    osm = _osm([{"t": "subway", "ref": "M1", "w": [1]}], {1: arc})
    lines = [{"id": "lille1", "code": "1", "mode": "metro", "parts": [[arc[0], arc[-1]]]}]
    # le trait droit de bout en bout s'écarte trop de la vraie courbe (> 120 m) : rien n'est remplacé, prudence
    assert lines_mod.refine_osm(lines, osm) == 0
    lines = [{"id": "lille1", "code": "M1", "mode": "metro", "parts": [arc[::6]]}]
    assert lines_mod.refine_osm(lines, osm) == 1



def test_osm_un_seul_sens_garde_les_branches():
    """Une fourche : le tronc et deux branches dans un sens (deux relations qui partagent le tronc), l'autre sens sur
    des voies à 4 m. On garde le tronc et les deux branches d'un seul sens, jamais les voies de l'autre sens."""
    trunk = [[2.30 + 0.0005 * k, 48.89] for k in range(21)]              # ~730 m vers l'est
    b1 = [[2.31 + 0.0005 * k, 48.89 + 0.0003 * k] for k in range(21)]   # branche nord-est
    b2 = [[2.31 + 0.0005 * k, 48.89 - 0.0003 * k] for k in range(21)]   # branche sud-est
    off = 0.00004
    rt, rb1, rb2 = ([[x, y + off] for x, y in w] for w in (trunk, b1, b2))
    osm = _osm([{"t": "train", "ref": "A", "w": [1, 2]}, {"t": "train", "ref": "A", "w": [1, 3]},
                {"t": "train", "ref": "A", "w": [12, 11]}, {"t": "train", "ref": "A", "w": [13, 11]}],
               {1: trunk, 2: b1, 3: b2, 11: rt[::-1], 12: rb1[::-1], 13: rb2[::-1]})
    old = [[trunk[0], trunk[-1], b1[-1]], [trunk[-1], b2[-1]]]
    lines = [{"id": "rer-a", "code": "A", "mode": "rer", "parts": old}]
    assert lines_mod.refine_osm(lines, osm) == 1
    pts = {tuple(p) for part in lines[0]["parts"] for p in part}
    assert all(tuple(p) in pts for p in trunk + b1 + b2)
    assert not any(tuple(p) in pts for p in rt + rb1 + rb2)


def test_osm_troncons_sans_voie_commune():
    """RER C (19/12) : OpenStreetMap découpe la ligne en tronçons (Choisy → Dourdan, Dourdan → Choisy, Pontoise → Champ
    de Mars…) qui ne partagent aucune voie. On garde chaque tronçon une fois, sans la voie d'en face à 4 m."""
    a = [[2.30 + 0.0005 * k, 48.89] for k in range(21)]                 # tronçon ouest
    b = [a[-1]] + [[2.31 + 0.0005 * k, 48.89 + 0.0003 * k] for k in range(1, 21)]  # tronçon est, il part du bout de l'autre
    off = 0.00004
    ra, rb = ([[x, y + off] for x, y in w][::-1] for w in (a, b))
    osm = _osm([{"t": "train", "ref": "C", "w": [1]}, {"t": "train", "ref": "C", "w": [11]},
                {"t": "train", "ref": "C", "w": [2]}, {"t": "train", "ref": "C", "w": [12]}],
               {1: a, 2: b, 11: ra, 12: rb})
    lines = [{"id": "rer-c", "code": "C", "mode": "rer", "parts": [[a[0], a[-1], b[-1]]]}]
    assert lines_mod.refine_osm(lines, osm) == 1
    pts = {tuple(p) for part in lines[0]["parts"] for p in part}
    assert all(tuple(p) in pts for p in a + b)
    assert not any(tuple(p) in pts for p in ra + rb)
    assert len(lines[0]["parts"]) == 1                    # les deux tronçons bout à bout en un seul trait


# ── V14 (carte, 20/12) : jonctions en Y et stations entre toutes leurs lignes ──────────────────────────────────────

def _ln(code, parts, mode="train"):
    return {"type": "Feature", "properties": {"kind": "line", "mode": mode, "code": code},
            "geometry": {"type": "MultiLineString", "coordinates": parts}}


def test_fix_hooks_branche_en_y():
    # tronc ouest-est ; branche qui arrive du nord-ouest en descendant, puis un petit crochet à angle droit vers le tronc
    lat = 48.9
    m = 1 / 111320 / math.cos(math.radians(lat))
    tronc = [[2.20, lat], [2.20 + 2000 * m, lat]]
    branche = [[2.20 + 500 * m, lat + 600 / 110540], [2.20 + 900 * m, lat + 100 / 110540],
               [2.20 + 900 * m, lat]]  # dernier bout : 100 m plein sud (un crochet de 39°)
    feats = [_ln("L", [tronc, branche])]
    assert LN.fix_hooks(feats) == 1
    end = feats[0]["geometry"]["coordinates"][1][-1]
    assert abs(end[1] - lat) < 1e-6                   # toujours sur le tronc
    assert (end[0] - 2.20) / m == pytest.approx(980, abs=5)  # mais droit devant (en Y), pas à angle droit


def test_fix_hooks_terminus_et_noeud_intouches():
    lat = 48.9
    m = 1 / 111320 / math.cos(math.radians(lat))
    tronc = [[2.20, lat], [2.20 + 2000 * m, lat]]
    libre = [[2.20 + 500 * m, lat + 600 / 110540], [2.20 + 900 * m, lat + 200 / 110540], [2.20 + 900 * m, lat + 100 / 110540]]
    feats = [_ln("L", [tronc, libre])]
    assert LN.fix_hooks(feats) == 0                    # bout libre : un terminus, on n'y touche pas
    # deux branches qui se rejoignent au même nœud : on ne décroche pas l'une de l'autre
    n = [2.20 + 900 * m, lat]
    a = [[2.20 + 500 * m, lat + 600 / 110540], [2.20 + 900 * m, lat + 200 / 110540], n]
    b = [n, [2.20 + 900 * m, lat - 500 / 110540]]
    feats = [_ln("L", [tronc, a, b])]
    before = json.dumps(feats)
    LN.fix_hooks(feats)
    assert feats[0]["geometry"]["coordinates"][1][-1] == n or json.dumps(feats) == before


def test_snap_station_entre_toutes_ses_lignes():
    # deux lignes parallèles à 60 m l'une de l'autre ; la station est au milieu : elle reste au milieu (à ≤ 31 m de
    # chacune), au lieu de finir sur la dernière projetée
    lat = 48.87
    d = 60 / 110540
    l1 = _ln("1", [[[2.29, lat], [2.30, lat]]], "metro")
    l6 = _ln("6", [[[2.29, lat + d], [2.30, lat + d]]], "metro")
    st = {"type": "Feature", "properties": {"kind": "st", "name": "Étoile", "lines": json.dumps(
        [{"mode": "metro", "code": "1"}, {"mode": "metro", "code": "6"}])},
        "geometry": {"type": "Point", "coordinates": [2.295, lat + d / 2 + 10 / 110540]}}
    feats = [l1, l6, st]
    LN.snap_stations(feats)
    y = st["geometry"]["coordinates"][1]
    assert abs(y - lat) * 110540 <= 31 and abs(y - lat - d) * 110540 <= 31


def test_fix_hooks_branche_parallele_en_biais():
    # la branche longe le tronc à 30 m au nord, puis un crochet plein sud : droit devant ne croise jamais le tronc ;
    # elle le rejoint en biais, plus loin dans son sens de marche (au moins 40 m)
    lat = 48.9
    m = 1 / 111320 / math.cos(math.radians(lat))
    tronc = [[2.20, lat], [2.20 + 2000 * m, lat]]
    branche = [[2.20 + 200 * m, lat + 30 / 110540], [2.20 + 900 * m, lat + 30 / 110540], [2.20 + 900 * m, lat]]
    feats = [_ln("L", [tronc, branche])]
    assert LN.fix_hooks(feats) == 1
    end = feats[0]["geometry"]["coordinates"][1][-1]
    assert abs(end[1] - lat) < 1e-6
    assert (end[0] - 2.20) / m == pytest.approx(960, abs=5)  # 900 m + deux fois l'écart (30 m)


def test_fix_colors_plus_de_blanc():
    feats = [_ln("081G", [[[2.2, 48.9], [2.3, 48.9]]]), _ln("C1", [[[2.2, 48.9], [2.3, 48.9]]])]
    feats[0]["properties"]["color"] = "#FFFFFF"
    feats[1]["properties"]["color"] = "#0749FF"
    assert LN.fix_colors(feats) == 1
    assert feats[0]["properties"]["color"] == "#5C5F66"
    assert feats[1]["properties"]["color"] == "#0749FF"


def _train(code, parts, color="#0749FF"):
    f = _ln(code, parts)
    f["properties"]["color"] = color
    return f


def test_rail_match_saut_sur_la_voie():
    # une voie connue (points tous les 100 m) qui fait un arc ; un TER saute tout droit d'un bout à l'autre (1,4 km) :
    # il suit maintenant l'arc
    lat = 45.76
    m = 1 / 111320 / math.cos(math.radians(lat))
    arc = [[4.80 + i * 100 * m, lat + (200 - abs(i - 7) * 28) / 110540] for i in range(15)]
    voie = _train("121A", [arc], "#5C5F66")
    ter = _train("C9", [[arc[0], arc[-1]]])
    assert LN.rail_match([voie, ter]) == 1
    pts = ter["geometry"]["coordinates"][0]
    assert len(pts) > 5 and max(p[1] for p in pts) > lat + 150 / 110540  # il passe par le haut de l'arc


def test_rail_drop_parallel_un_seul_trait():
    lat = 45.76
    m = 1 / 111320 / math.cos(math.radians(lat))
    a = [[4.70 + i * 600 * m, lat] for i in range(8)]
    b = [[4.70 + i * 600 * m, lat + 150 / 110540] for i in range(6)]  # la même ligne, une variante à 150 m
    c = [[4.70 + i * 600 * m, lat + 2000 / 110540] for i in range(6)]  # une autre, à 2 km : gardée
    fa, fb, fc = _train("C19", [a]), _train("C19b", [b]), _train("C29", [c])
    assert LN.rail_drop_parallel([fa, fb, fc]) == 1
    assert len(fa["geometry"]["coordinates"][0]) == 8 and len(fc["geometry"]["coordinates"][0]) == 6
