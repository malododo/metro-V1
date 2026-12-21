"""V14 (PERF-03) : le direct de Lyon ne fait plus attendre la fiche d'une station."""
import asyncio
import json
import os
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
os.environ.setdefault("MONGO_URL", "mongodb://localhost:27017")
os.environ.setdefault("DB_NAME", "test")
import server as S  # noqa: E402


def reset(monkeypatch, wait_s):
    monkeypatch.setenv("GRANDLYON_LOGIN", "x")
    monkeypatch.setenv("GRANDLYON_PASSWORD", "y")
    S._GRANDLYON.clear()
    S._GRANDLYON.update(at=0.0, feed={}, task=None)
    calls = []

    async def read():
        calls.append(1)
        await asyncio.sleep(wait_s)
        S._GRANDLYON.update(at=time.time(), feed={"1": [{"id": 1}]})
        return S._GRANDLYON["feed"]
    monkeypatch.setattr(S, "_grandlyon_read", read)
    return calls


def test_huit_lignes_un_seul_telechargement(monkeypatch):
    calls = reset(monkeypatch, 0.05)

    async def go():
        got = await asyncio.gather(*[S.grandlyon_feed() for _ in range(8)])
        assert len(calls) == 1 and all(g == {"1": [{"id": 1}]} for g in got)
        await S.grandlyon_feed()
        assert len(calls) == 1
    asyncio.run(go())


def test_flux_lent_on_repond_quand_meme(monkeypatch):
    calls = reset(monkeypatch, 1.2)

    async def go():
        t = time.time()
        assert await S.grandlyon_feed() is None and time.time() - t < 0.6
        assert S.grandlyon_pending()
        await S._GRANDLYON["task"]
        assert not S.grandlyon_pending() and await S.grandlyon_feed()
        # deux minutes plus tard : l'ancienne lecture sert tout de suite, la nouvelle se fait derrière
        S._GRANDLYON["at"] -= 120
        t = time.time()
        assert await S.grandlyon_feed() and time.time() - t < 0.05
        await asyncio.sleep(0)
        assert len(calls) == 2
        S._GRANDLYON["task"].cancel()
    asyncio.run(go())


def test_lecture():
    raw = json.dumps({"values": [{"id": 7, "ligne": "C3"}, {"id": 7, "ligne": "T1"}, {"id": 8}]}).encode()
    assert {k: len(v) for k, v in S._grandlyon_index(raw).items()} == {"7": 2, "8": 1}
