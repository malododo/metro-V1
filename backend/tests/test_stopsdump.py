"""V10, point 5 — le fichier des arrêts d'une région (stopsdump.py), sans serveur ni base.

Lancer :  python -m pytest -q backend/tests/test_stopsdump.py
"""
import gzip
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import stopsdump  # noqa: E402

M1 = {"id": "line:IDFM:C01371", "code": "1", "color": "#FFBE00", "text_color": "#000000", "mode": "metro"}
B20 = {"id": "line:IDFM:C01000", "code": "20", "color": "#0055C8", "text_color": "#FFFFFF", "mode": "bus"}


def st(sid, name, lat, lon, lines):
    return {"id": sid, "name": name, "lat": lat, "lon": lon, "distance_m": 12, "modes": [], "lines": lines}


def test_each_line_is_written_once():
    p = stopsdump.pack([("idf", [st("idfmap:1", "Nation", 48.8483, 2.3959, [M1, B20]), st("idfmap:2", "Bastille", 48.8531, 2.3691, [M1])])], "2026-11-22")
    assert p["complete"] and p["built"] == "2026-11-22" and p["rank"] == ["metro", "rer", "train", "tram", "bus"]
    assert len(p["lines"]) == 2 and p["st"][1][4] == [0]
    assert p["st"][0][:4] == ["idfmap:1", "Nation", 48.8483, 2.3959]
    assert p["nets"] == [{"id": "idf", "n": 2, "bbox": [2.3691, 48.8483, 2.3959, 48.8531]}]


def test_a_network_without_stops_makes_it_incomplete():
    p = stopsdump.pack([("idf", [st("idfmap:1", "Nation", 48.8, 2.3, [M1])]), ("ch", None)], "")
    assert not p["complete"] and p["nets"][1] == {"id": "ch", "n": 0, "bbox": None}
    assert not stopsdump.pack([], "")["complete"]


def test_real_ile_de_france_file_stays_small():
    """L'index du dépôt (backend/data/stops/idf.json.gz), comme le serveur le prépare : moins de 700 Ko compressé."""
    f = Path(__file__).resolve().parents[1] / "data" / "stops" / "idf.json.gz"
    d = json.loads(gzip.decompress(f.read_bytes()))
    routes = d["routes"]
    stations = []
    for sid, name, lat, lon, served in d["stations"]:
        ls = [{"id": f"line:{routes[x[0]][0]}", "code": routes[x[0]][1], "color": routes[x[0]][4], "text_color": routes[x[0]][5],
               "mode": routes[x[0]][3]} for x in served][:10]
        if ls:
            stations.append(st(f"idfmap:{sid}", name, lat, lon, ls))
    body = json.dumps(stopsdump.pack([("idf", stations)], d["built"]), ensure_ascii=False, separators=(",", ":")).encode()
    assert len(gzip.compress(body, 6)) < 700_000
