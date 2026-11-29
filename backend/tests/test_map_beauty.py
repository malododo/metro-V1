# V11 suite (point 15) : des tracés plus beaux (angles arrondis) et une seule station pour deux noms jumeaux
import json

import lines as L


def line(coords, code="12"):
    return {"type": "Feature", "properties": {"kind": "line", "mode": "metro", "code": code}, "geometry": {"type": "MultiLineString", "coordinates": [coords]}}


def st(name, lon, lat, lines):
    return {"type": "Feature", "properties": {"kind": "st", "name": name, "hub": 0, "lines": json.dumps(lines)}, "geometry": {"type": "Point", "coordinates": [lon, lat]}}


def test_round_corners_cuts_sharp_turns_only():
    f = [line([[2.30, 48.80], [2.31, 48.80], [2.32, 48.80], [2.32, 48.81]])]
    n = L.round_corners(f)
    pts = f[0]["geometry"]["coordinates"][0]
    assert n >= 1
    assert pts[0] == [2.30, 48.80] and pts[-1] == [2.32, 48.81]  # les bouts ne bougent pas
    assert [2.32, 48.80] not in pts  # le coin à angle droit est coupé
    assert [2.31, 48.80] in pts  # la ligne droite garde son point


def test_merge_twins_keeps_metro_name_and_all_lines():
    m = [{"mode": "metro", "code": c} for c in ("3", "12", "13", "14")]
    t = [{"mode": "train", "code": c} for c in ("J", "L")]
    f = [st("Saint-Lazare", 2.3253, 48.8754, m), st("Gare Saint-Lazare", 2.3254, 48.8764, t), st("Europe", 2.3229, 48.8788, m[:1])]
    assert L.merge_twins(f) == 1
    names = [x["properties"]["name"] for x in f]
    assert names == ["Saint-Lazare", "Europe"]
    codes = {l["code"] for l in json.loads(f[0]["properties"]["lines"])}
    assert {"J", "L", "12"} <= codes


def test_merge_twins_leaves_far_stations():
    f = [st("Saint-Lazare", 2.3253, 48.8754, []), st("Haussmann Saint-Lazare", 2.3290, 48.8760, [])]
    assert L.merge_twins(f) == 0


def test_depths_on_lines_and_stations():
    f = [{"type": "Feature", "properties": {"kind": "line", "mode": "metro", "code": "14"}, "geometry": {"type": "MultiLineString", "coordinates": []}},
         {"type": "Feature", "properties": {"kind": "line", "mode": "tram", "code": "T3a"}, "geometry": {"type": "MultiLineString", "coordinates": []}},
         st("Saint-Lazare", 2.3253, 48.8754, [{"mode": "metro", "code": "3"}, {"mode": "metro", "code": "14"}])]
    L.add_depths(f)
    assert [x["properties"]["depth"] for x in f] == [22, 0, 22]
