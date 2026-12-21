"""V14 (21/12) : le tableau d'une gare montre les grandes lignes et les RER chacun sous son titre, et réunit les deux
codes d'une même gare (Paris Gare de Lyon : 87686006 et 87686030)."""
from datetime import datetime

import server


def test_grandes_lignes_puis_rer():
    rows = [{"time": f"11:{i:02d}", "type": "RER A", "number": str(i), "dest": "x"} for i in range(10)]
    rows.append({"time": "11:40", "type": "TGV INOUI", "number": "6601", "dest": "Marseille"})
    out = server.group_trains(rows, "tous")
    assert out[0]["group"] == "gl" and out[0]["type"] == "TGV INOUI"
    assert [r["group"] for r in out[1:]] == ["local"] * 6


def test_une_seule_sorte_garde_huit_trains():
    rows = [{"time": f"11:{i:02d}", "type": "RER A", "number": str(i), "dest": "x"} for i in range(10)]
    out = server.group_trains(rows, "tous")
    assert len(out) == 8 and "group" not in out[0]


def test_deux_codes_meles_sans_doublon_apres_minuit():
    now = datetime(2026, 12, 21, 23, 40)
    a = [{"time": "23:50", "type": "TGV INOUI", "number": "1", "dest": "Marseille"}, {"time": "00:10", "type": "TER", "number": "2", "dest": "Dijon"}]
    b = [{"time": "23:45", "type": "RER D", "number": "3", "dest": "Melun"}, {"time": "23:50", "type": "TGV INOUI", "number": "1", "dest": "Marseille"}]
    out = server.merge_boards([a, b], now, "tous")
    assert [(r["time"], r["group"]) for r in out] == [("23:50", "gl"), ("00:10", "gl"), ("23:45", "local")]


def test_meme_ligne_deux_fois_reunie():
    p4 = {"code": "P4", "color": "#006600", "mode": "train"}
    lines = [
        {"line": {**p4, "id": "a"}, "directions": [{"destination": "Tours", "minutes": [30]}]},
        {"line": {**p4, "id": "b"}, "directions": [{"destination": "Blois", "minutes": [12]}, {"destination": "Tours", "minutes": [70]}]},
        {"line": {"code": "A", "color": "#E2121A", "mode": "tram", "id": "t"}, "directions": [{"destination": "La Source", "minutes": [3]}]},
    ]
    out = server.merge_same_code(lines)
    assert [x["line"]["code"] for x in out] == ["P4", "A"]
    assert [(d["destination"], d["minutes"]) for d in out[0]["directions"]] == [("Blois", [12]), ("Tours", [30, 70])]


def test_ligne_d_un_autre_reseau_sans_index_garde_la_station():
    st = server.Station(id="gtfs:orleans:ORLEANS:StopArea:TGARDO1", name="Gare d'Orléans", lat=47.9068, lon=1.9053, distance_m=0, lines=[])
    ln = server.Line(id="gtfs:reseau-absent:FR:Line::X:", code="K1", color="#BF005F", text_color="#FFFFFF", mode="train")
    assert server.line_stop(st, ln).id == st.id
