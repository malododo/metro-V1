"""Où se placer dans la rame (9.0) : l'index IDFM et le conseil posé sur les trajets."""
import os
import sys

os.environ.setdefault("MONGO_URL", "mongodb://localhost:27017")
os.environ.setdefault("DB_NAME", "test")
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import server  # noqa: E402


def ride(code, mode, frm, to, fsp, tsp):
    return {"kind": "ride", "minutes": 5, "line": {"code": code, "color": "#000", "text_color": "#fff", "mode": mode},
            "from": frm, "to": to, "_from_sp": fsp, "_to_sp": tsp}


def test_index_loads():
    ix = server.rame_index()
    assert len(ix) > 800
    assert any(r[1] == "a" for r in ix["22194"])


def test_transfer_by_stop_point():
    h = server.rame_hint("stop_point:IDFM:22194", "stop_point:IDFM:463081", "Madeleine")
    assert h == {"kind": "transfer", "car": 5, "of": 5, "where": "b", "to": "Madeleine"}


def test_exit_by_address_and_majority():
    h = server.rame_hint("stop_point:IDFM:22194", exit_to="23 boulevard de la Madeleine")
    assert h and h["kind"] == "exit" and h["car"] == 4 and h["to"] == "23 boulevard de la Madeleine"
    h = server.rame_hint("stop_point:IDFM:21966", exit_to="Chez moi")  # Châtelet, ligne 11 : presque toutes les sorties en tête
    assert h and h["car"] == 1 and h["where"] == "f" and "to" not in h


def test_unknown_stop_gives_nothing():
    assert server.rame_hint("stop_point:IDFM:999999999", "stop_point:IDFM:1", "X") is None
    assert server.rame_hint("", exit_to="X") is None


def test_add_hints_on_legs():
    legs = [ride("8", "metro", "Opéra", "Madeleine", "stop_point:IDFM:1", "stop_point:IDFM:22194"),
            {"kind": "walk", "minutes": 2, "to": "Madeleine"},
            ride("14", "metro", "Madeleine", "Châtelet", "stop_point:IDFM:463081", "stop_point:IDFM:21966"),
            ride("72", "bus", "Châtelet", "Hôtel de Ville", "stop_point:IDFM:5", "stop_point:IDFM:6")]
    server.add_rame_hints(legs, "Hôtel de Ville")
    assert legs[0]["position"]["kind"] == "transfer" and legs[0]["position"]["car"] == 5
    assert "position" not in legs[3]
    assert all("_from_sp" not in l and "_to_sp" not in l for l in legs)


def test_parse_navitia_keeps_stop_points_out():
    sec = lambda t, f, to, fsp, tsp, dep, arr, code: {
        "type": t, "duration": 300, "departure_date_time": dep, "arrival_date_time": arr,
        "display_informations": {"code": code, "physical_mode": "Métro", "commercial_mode": "Métro", "color": "000000", "text_color": "FFFFFF", "direction": "X"},
        "from": {"name": f, "stop_point": {"id": fsp}}, "to": {"name": to, "stop_point": {"id": tsp}}, "stop_date_times": []}
    data = {"journeys": [{"departure_date_time": "20261112T080000", "arrival_date_time": "20261112T082000", "duration": 1200, "nb_transfers": 1,
                          "sections": [sec("public_transport", "Opéra", "Madeleine", "stop_point:IDFM:1", "stop_point:IDFM:22194", "20261112T080000", "20261112T080500", "8"),
                                       {"type": "transfer", "duration": 120, "to": {"name": "Madeleine"}},
                                       sec("public_transport", "Madeleine", "Châtelet", "stop_point:IDFM:463081", "stop_point:IDFM:21966", "20261112T080800", "20261112T081500", "14")]}]}
    js = server.parse_navitia_journeys(data)
    rides = [l for l in js[0]["legs"] if l["kind"] == "ride"]
    assert rides[0].get("position", {}).get("car") == 5
    assert all("_to_sp" not in l for l in rides)
