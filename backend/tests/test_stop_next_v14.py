"""16/12 (Foch à Lyon) : la fiche d'un arrêt de province pendant que le réseau charge ses horaires dit « loading »
(l'appli redemande) au lieu d'une fiche vide ; « trafic normal » seulement pour les lignes d'Île-de-France."""
import asyncio
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
os.environ.setdefault("MONGO_URL", "mongodb://localhost:27017")
os.environ.setdefault("DB_NAME", "test")
import server as S  # noqa: E402


def _station(sid, lid, code="A"):
    return S.Station(id=sid, name="Foch", lat=45.7687, lon=4.8439, distance_m=0,
                     lines=[S.Line(id=lid, code=code, color="#E8308A", mode="metro")])


def test_loading_quand_le_reseau_charge(monkeypatch):
    async def loading(net, wait=30, need=None):
        raise S.GtfsLoading(net)
    monkeypatch.setattr(S, "gtfs_net", loading)
    monkeypatch.setitem(S.NETWORKS, "lyon", S.NETWORKS.get("lyon") or {"provider": "gtfs"})
    out = asyncio.run(S.stop_next(_station("gtfs:lyon:S5182", "gtfs:lyon:A")))
    assert out["loading"] is True and out["lines"] == [] and out["traffic"] is None


def test_pas_de_trafic_normal_hors_idf(monkeypatch):
    async def ready(net, wait=30, need=None):
        return None

    async def deps(station_id, line_id):
        return []

    async def boom(lines):  # ne doit pas être appelé pour Lyon
        raise AssertionError("PRIM demandé pour une ligne de Lyon")
    monkeypatch.setattr(S, "gtfs_net", ready)
    monkeypatch.setattr(S, "other_departures", deps)
    monkeypatch.setattr(S, "lines_alerts", boom)
    monkeypatch.setattr(S, "prim_key", lambda: "cle")
    out = asyncio.run(S.stop_next(_station("gtfs:lyon:S5182", "gtfs:lyon:A")))
    assert out["traffic"] is None and not out.get("loading")
