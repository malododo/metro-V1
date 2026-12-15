"""V14 (accueil) : le plan de métro du fond du bandeau, autour de chez soi."""
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import homeplan  # noqa: E402


def line(code, mode, pts, color="#00643C"):
    return {"type": "Feature", "geometry": {"type": "MultiLineString", "coordinates": [pts]},
            "properties": {"kind": "line", "code": code, "mode": mode, "color": color}}


def st(x, y, codes, mode="metro"):
    return {"type": "Feature", "geometry": {"type": "Point", "coordinates": [x, y]},
            "properties": {"kind": "st", "lines": json.dumps([{"code": c, "mode": mode} for c in codes])}}


def test_metro_autour_du_point_simplifie():
    straight = [[2.30 + i * 0.001, 48.88] for i in range(80)]  # 80 points alignés : 2 suffisent
    far = [[2.9, 48.5], [2.91, 48.51]]
    feats = [line("12", "metro", straight), line("T3", "tram", straight), line("1", "metro", far), st(2.33, 48.88, ["12"]), st(2.9, 48.5, ["1"])]
    p = homeplan.build_plan(feats, 48.88, 2.34)
    assert p["mode"] == "metro"
    assert [l["code"] for l in p["lines"]] == ["12"]  # le tram et la ligne loin ne viennent pas
    assert len(p["lines"][0]["parts"][0]) < 10
    assert p["stations"] == [{"x": 2.33, "y": 48.88, "codes": ["12"]}]


def test_sans_metro_le_tram():
    p = homeplan.build_plan([line("A", "tram", [[7.75, 48.58], [7.76, 48.59]])], 48.58, 7.75)
    assert p["mode"] == "tram" and p["lines"][0]["code"] == "A"
    assert homeplan.build_plan([line("12", "bus", [[2.3, 48.8], [2.31, 48.81]])], 48.8, 2.3)["mode"] is None


def test_reseau_du_plan():
    heavy = ["idf", "lyon"]
    assert homeplan.plan_net(["idf"], heavy, None) == "idf"
    assert homeplan.plan_net(["dieppe"], heavy, None) is None
    assert homeplan.plan_net(["idf"], heavy, "lyon") == "lyon"
    assert homeplan.plan_net(["idf"], heavy, "nulle-part") is None
