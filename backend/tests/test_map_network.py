"""10.0 : /map/network est préparé une fois (et d'avance au démarrage) puis servi depuis le cache."""
import asyncio
import gzip
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
os.environ.setdefault("MONGO_URL", "mongodb://localhost:27017")
os.environ.setdefault("DB_NAME", "test")

import server as S  # noqa: E402


class FakeTraces:
    def __init__(self):
        self.calls = 0

    def whole(self, modes, level):
        self.calls += 1
        return [{"type": "Feature", "geometry": {"type": "MultiLineString", "coordinates": [[[2.30, 48.80], [2.40, 48.90]]]},
                 "properties": {"kind": "line", "rank": 1}}]


def _setup(monkeypatch, tr, ready=True):
    S._NETWORK_CACHE.clear()
    monkeypatch.setattr(S, "networks_at", lambda lat, lon: ["idf"])

    async def traces(net, wait=0):
        return tr if ready else None

    async def stations(*a, **k):
        return []

    monkeypatch.setattr(S, "line_traces", traces)
    monkeypatch.setattr(S, "_net_stations", stations)


def test_network_is_built_once_then_served_from_cache(monkeypatch):
    tr = FakeTraces()
    _setup(monkeypatch, tr)
    gz, age = asyncio.run(S._network_payload(48.8566, 2.3522))
    body = json.loads(gzip.decompress(gz))
    assert age == 3600 and body["loading"] is False and body["networks"] == ["idf"]
    assert body["bbox"] == [2.3, 48.8, 2.4, 48.9]
    # la carte d'un téléphone arrive après le préchauffage : rien n'est recalculé
    gz2, _ = asyncio.run(S._network_payload(48.86, 2.35))
    assert gz2 == gz and tr.calls == 1


def test_network_still_loading_is_not_kept_long(monkeypatch):
    _setup(monkeypatch, FakeTraces(), ready=False)
    gz, age = asyncio.run(S._network_payload(48.8566, 2.3522))
    body = json.loads(gzip.decompress(gz))
    assert body["loading"] is True and age == 0 and body["bbox"] is None
    exp = next(iter(S._NETWORK_CACHE.values()))[0]
    import time
    assert exp - time.time() <= 31
