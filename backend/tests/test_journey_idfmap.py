"""V14 (Malo, 13/12) : « Rue du Bac » choisie dans la recherche → « Itinéraire indisponible ». La recherche donne les
stations de l'index du serveur (« idfmap:IDFM:… ») ; le trajet doit les traduire avant d'appeler le calculateur."""
import asyncio
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
os.environ.setdefault("MONGO_URL", "mongodb://localhost:27017")
os.environ.setdefault("DB_NAME", "test")
import server as S  # noqa: E402


class Ix:
    stations = {"IDFM:71673": {"id": "IDFM:71673", "name": "Rue du Bac", "lat": 48.85575, "lon": 2.32571}}


def _common(monkeypatch, found):
    async def fake_get(path, params=None, timeout=10):
        if path == "/v2/navitia/stop_areas/stop_area:IDFM:71673":
            return {"stop_areas": [{"id": "stop_area:IDFM:71673"}]} if found else {"stop_areas": []}
        if "places_nearby" in path:
            return {"places_nearby": []}
        raise AssertionError(path)

    monkeypatch.setattr(S, "prim_get", fake_get)
    monkeypatch.setattr(S, "stop_index", lambda net: Ix())
    monkeypatch.setattr(S, "cache_get", lambda k: None)
    monkeypatch.setattr(S, "cache_set", lambda *a, **k: None)


def test_station_de_la_recherche_devient_sa_zone_d_arret(monkeypatch):
    _common(monkeypatch, True)
    assert asyncio.run(S._journey_place("idfmap:IDFM:71673", "Rue du Bac")) == "stop_area:IDFM:71673"


def test_sinon_sa_position(monkeypatch):
    _common(monkeypatch, False)
    assert asyncio.run(S._journey_place("idfmap:IDFM:71673", "Rue du Bac")) == "2.32571;48.85575"


def test_les_autres_identifiants_ne_changent_pas():
    assert asyncio.run(S._journey_place("stop_area:IDFM:1")) == "stop_area:IDFM:1"
    assert asyncio.run(S._journey_place("2.3;48.8")) == "2.3;48.8"
