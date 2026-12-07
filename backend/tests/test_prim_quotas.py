"""V13 (7/12) : les quotas PRIM lus dans les en-têtes, l'info trafic à part, la cadence par seconde, et la recherche de
stations qui ne redemande pas Navitia quand l'index du serveur a trouvé."""
import asyncio
import os
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
os.environ.setdefault("MONGO_URL", "mongodb://localhost:27017")
os.environ.setdefault("DB_NAME", "test")
import server as S  # noqa: E402


def setup_function(_):
    for f in S.PRIM_FAMILIES:
        S._prim_limits[f].clear()
        S._prim_usage[f] = 0
    S._PRIM_NEXT.clear()


def test_familles():
    assert S.prim_family("/stop-monitoring") == "passages"
    assert S.prim_family("/estimated-timetable") == "global"
    assert S.prim_family("/v2/navitia/line_reports/lines/line:IDFM:C01382/line_reports") == "trafic"
    assert S.prim_family("/v2/navitia/lines/line:IDFM:C01382/line_reports") == "navitia"  # même pot que les itinéraires
    assert S.prim_family("/v2/navitia/journeys") == "navitia"
    assert S.prim_family("/v2/navitia/places") == "navitia"


def test_quota_lu_chez_prim():
    assert S.prim_quota("passages") == S.PRIM_QUOTAS["passages"]  # avant la première réponse : la variable
    S._prim_learn("passages", {"x-ratelimit-limit-day": "1000000", "x-ratelimit-remaining-day": "999180", "x-ratelimit-limit-second": "100"})
    assert S.prim_quota("passages") == 900000
    assert S._prim_usage["passages"] == 820  # le compteur suit celui de PRIM
    S._prim_learn("passages", {"ratelimit-limit": "100"})  # en-têtes incomplets : rien ne change
    assert S.prim_quota("passages") == 900000 and S._prim_limits["passages"]["sec"] == 100


def test_cadence_par_seconde():
    S._prim_learn("trafic", {"x-ratelimit-limit-second": "5"})
    waits = [S._prim_slot("trafic") for _ in range(9)]
    assert waits[0] == 0
    # 80 % de 5/s : un appel toutes les 0,25 s ; 9 appels d'un coup s'étalent sur 2 s
    assert abs(waits[-1] - 2.0) < 0.05
    assert S._prim_slot("passages") == 0  # chaque famille a sa cadence


def test_recherche_sans_navitia_si_index(monkeypatch):
    calls = []

    async def fake_get(path, params=None, timeout=10):
        calls.append(path)
        return {"places": [], "pt_objects": []}

    async def fake_local(q):
        return ([{"id": "idfmap:IDFM:1", "name": "Abbesses", "city": "", "lat": 48.884, "lon": 2.338, "network": "idf",
                  "network_label": "Île-de-France", "modes": ["metro"], "lines": []}], [])

    monkeypatch.setattr(S, "prim_get", fake_get)
    monkeypatch.setattr(S, "_search_idf_local", fake_local)
    monkeypatch.setattr(S, "prim_key", lambda: "k")
    monkeypatch.setattr(S, "NETWORKS", {})
    S._CACHE.clear() if hasattr(S, "_CACHE") else None
    r = asyncio.run(S.stations_search("abbesses", 48.88, 2.34))
    assert [s["name"] for s in r["stations"]][:1] == ["Abbesses"]
    assert "/v2/navitia/places" not in calls
    calls.clear()
    asyncio.run(S.stations_search("12", 48.881, 2.341))  # une ligne : Navitia pour les lignes seulement
    assert "/v2/navitia/pt_objects" in calls and "/v2/navitia/places" not in calls
