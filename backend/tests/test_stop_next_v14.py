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


def test_les_bus_du_meme_nom_dans_la_fiche(monkeypatch):
    """Masséna à Lyon : la station du métro A et, à 80 m, l'arrêt de bus « Masséna » (bus 38) : une seule fiche."""
    import gzip
    import json
    from gtfs import StopIndex
    path = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "data", "stops", "lyon.json.gz")
    with open(path, "rb") as f:
        ix = StopIndex(json.loads(gzip.decompress(f.read())))
    monkeypatch.setattr(S, "stop_index", lambda net: ix)
    st = S.Station(id="gtfs:lyon:S5081", name="Masséna", lat=45.76958, lon=4.85337, distance_m=0,
                   lines=[S.Line(id="gtfs:lyon:A", code="A", color="#E8308A", mode="metro")])
    pairs = S.same_name_stops(st, 4)
    assert [(s.id, l.code, l.mode) for s, l in pairs] == [("gtfs:lyon:3333", "38", "bus")]

    seen = []

    async def ready(net, wait=30, need=None):
        seen.append(need)

    async def deps(station_id, line_id):
        return []
    monkeypatch.setattr(S, "gtfs_net", ready)
    monkeypatch.setattr(S, "other_departures", deps)
    out = asyncio.run(S.stop_next(st))
    assert [l["line"]["code"] for l in out["lines"]] == ["A", "38"]
    assert seen and {"S5081", "3333"} <= seen[0]


def test_stations_lourdes_toujours_chargees():
    """Lyon (réseau chargé en partie) : toutes les stations de métro et de tram sont dans le chargement, l'arrêt de bus non."""
    S._GTFS_HEAVY.pop("lyon", None)
    heavy = S._gtfs_heavy("lyon")
    assert {"S5182", "S5081"} <= heavy and "3333" not in heavy
    around = S._gtfs_around("lyon", {"3333"})
    assert {"3333", "S5081"} <= around
