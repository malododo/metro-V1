"""V14, lot 6 : l'alerte à 80 % du quota PRIM, les horaires théoriques en secours, les comptes dans leur fichier ;
et le découpage des horaires branché dans le serveur (PERF-03)."""
import asyncio
import os
import sys
import time
from datetime import datetime, timedelta
from pathlib import Path

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
os.environ.setdefault("MONGO_URL", "mongodb://localhost:27017")
os.environ.setdefault("DB_NAME", "test")
import server as S  # noqa: E402

run = asyncio.run


class Coll:
    def __init__(self):
        self.d = {}

    async def find_one(self, q, *_):
        return self.d.get(q["_id"])

    async def update_one(self, q, u, upsert=False):
        d = self.d.setdefault(q["_id"], {"_id": q["_id"]})
        d.update(u.get("$set", {}))
        for k, v in u.get("$inc", {}).items():
            d[k] = d.get(k, 0) + v


class DB:
    def __init__(self):
        self.c = {}

    def __getattr__(self, k):
        return self.__dict__["c"].setdefault(k, Coll())


def fresh(monkeypatch):
    db, mails = DB(), []

    async def mail(to, subject, text):
        mails.append((to, subject, text))
        return True
    monkeypatch.setattr(S, "db", db)
    monkeypatch.setattr(S, "send_mail", mail)
    S._prim_alerted.clear()
    for f in S.PRIM_FAMILIES:
        S._prim_limits[f].clear()
        S._prim_usage[f] = 0
    return db, mails


def test_alerte_a_80_pour_cent(monkeypatch):
    _, mails = fresh(monkeypatch)
    S._prim_limits["navitia"]["day"] = 20000
    S._prim_usage["navitia"] = 15999
    assert not S.prim_near("navitia")
    S._prim_usage["navitia"] = 16000
    assert S.prim_near("navitia") and not S.prim_near("passages")

    async def go():
        assert await S.prim_alert("2026-12-21", "navitia")
        assert not await S.prim_alert("2026-12-21", "navitia")  # un seul par jour
        S._prim_alerted.clear()  # le serveur redémarre
        assert not await S.prim_alert("2026-12-21", "navitia")
        assert await S.prim_alert("2026-12-22", "navitia")
    run(go())
    assert len(mails) == 2 and "16000 appels sur 20000" in mails[0][2]


def test_horaires_theoriques_quand_le_quota_est_epuise(monkeypatch):
    fresh(monkeypatch)
    asked = []

    async def ttl(family, key, floor):
        return None if family == "passages" else floor

    async def get(path, params=None, timeout=10):
        asked.append((path, params["data_freshness"]))
        at = datetime.now(S.PARIS) + timedelta(minutes=7)
        return {"departures": [{"stop_date_time": {"departure_date_time": at.strftime("%Y%m%dT%H%M%S")}, "display_informations": {"direction": "Nation"}}]}
    monkeypatch.setattr(S, "prim_ttl", ttl)
    monkeypatch.setattr(S, "prim_get", get)
    deps = run(S.prim_departures("stop_area:IDFM:1", f"line:IDFM:C{time.time_ns()}"))
    assert [(d["destination"], d["realtime"]) for d in deps] == [("Nation", False)]
    assert asked[0][1] == "base_schedule"


def test_comptes_memes_adresses():
    import comptes_routes
    assert S.delete_account is comptes_routes.delete_account
    paths = {getattr(r, "path", None) or r[1] for r in S.app.routes}
    assert {"/api/account", "/api/account/signup", "/api/account/login", "/api/devices/{device_id}/share"} <= paths


def test_un_nouvel_arret_ne_relit_pas_tout(monkeypatch, tmp_path):
    from test_gtfs import GTFS
    fresh(monkeypatch)
    monkeypatch.setattr(S, "GTFS_DIR", Path(tmp_path))
    monkeypatch.setitem(S.NETWORKS, "essai", {"provider": "gtfs", "subset": True, "static": "x", "center": [48.69, 6.18]})
    monkeypatch.setattr(S, "stop_index", lambda net: None)
    (tmp_path / "essai.zip").write_bytes(GTFS + b"\0" * 0)

    async def go():
        S._GTFS_CUT_GATE = asyncio.Semaphore(1)
        g = await S.gtfs_net("essai", need={"PA"})
        assert set(g.stations) == {"PA"} and g._cut
        t = S._GTFS_TASKS["essai"]
        g2 = await S.gtfs_net("essai", wait=0, need={"C1"})  # sans attendre : aucun « en chargement »
        assert g2 is g and set(g.stations) == {"PA", "C1"} and S._GTFS_TASKS["essai"] is t
    run(go())
    S._GTFS.pop("essai", None)
