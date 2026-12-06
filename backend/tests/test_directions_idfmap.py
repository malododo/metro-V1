"""V12 (correction) : les arrêts d'« Autour, à pied » (Mes lieux) ont un identifiant « idfmap:… » que PRIM ne connaît pas ;
les directions passaient par lui et tombaient en 404 (« Les deux directions s'afficheront » pour toutes les lignes)."""
import asyncio
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
os.environ.setdefault("MONGO_URL", "mongodb://localhost:27017")
os.environ.setdefault("DB_NAME", "test")
import server as S  # noqa: E402


def test_directions_depuis_autour_a_pied(monkeypatch):
    seen = []

    async def fake_get(path, params=None, timeout=10):
        seen.append(path)
        if "idfmap" in path:
            raise RuntimeError("404 Not Found")
        if path == "/v2/navitia/stop_areas/stop_area:IDFM:71408":
            return {"stop_areas": [{"id": "stop_area:IDFM:71408"}]}
        raise AssertionError(path)

    async def fake_groups(station_id, line_id, lat=None, lon=None):
        assert station_id == "stop_area:IDFM:71408"
        return [{"name": "Nation", "names": ["Nation"], "partial": []}, {"name": "Porte Dauphine", "names": ["Porte Dauphine"], "partial": []}]

    monkeypatch.setattr(S, "prim_get", fake_get)
    monkeypatch.setattr(S, "prim_key", lambda: "k")
    monkeypatch.setattr(S, "prim_direction_groups", fake_groups)
    monkeypatch.setattr(S, "cache_get", lambda k: None)
    monkeypatch.setattr(S, "cache_set", lambda *a, **k: None)
    r = asyncio.run(S.station_directions("idfmap:IDFM:71408", "line:IDFM:C01372", 48.88229, 2.32123))
    assert r["directions"] == ["Nation", "Porte Dauphine"]
