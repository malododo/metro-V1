"""V14 (UX-31, 21/12) : l'arrêt de bus a son propre point sur la carte (split=1) ; les anciennes versions ne changent pas."""
import asyncio

import server as S

PIGALLE = (48.88241, 2.33744)


def _pigalle(split):
    out = asyncio.run(S._map_idf(*PIGALLE, 120, split))
    return [o for o in out if o["name"] == "Pigalle"]


def test_metro_et_bus_separes():
    got = _pigalle(True)
    kinds = sorted("bus" if set(o["modes"]) == {"bus"} else "metro" for o in got)
    assert kinds == ["bus", "metro"]
    metro = next(o for o in got if "metro" in o["modes"])
    bus = next(o for o in got if o["modes"] == ["bus"])
    assert {l["code"] for l in metro["lines"]} == {"2", "12"}
    assert {"30", "40", "54"} <= {l["code"] for l in bus["lines"]}
    assert (metro["lat"], metro["lon"]) != (bus["lat"], bus["lon"])


def test_anciennes_versions_inchangees():
    got = _pigalle(False)
    assert len(got) == 1 and {"metro", "bus"} <= set(got[0]["modes"])


def test_region_deux_reserves(monkeypatch):
    seen = []

    async def build(lat, lon, nets, key, force=False, split=False):
        seen.append((key, split))
        return b"", 1

    monkeypatch.setattr(S, "_region_stops_build", build)
    monkeypatch.setattr(S, "_net_disk_get", lambda *a, **k: None)
    monkeypatch.setattr(S, "_REGION_STOPS", type(S._REGION_STOPS)())
    asyncio.run(S._region_stops_payload(*PIGALLE))
    asyncio.run(S._region_stops_payload(*PIGALLE, True))
    assert seen[0] == (seen[1][0][2:], False) and seen[1][0].startswith("2:") and seen[1][1] is True


def test_saint_lazare_un_seul_pole():
    out = asyncio.run(S._map_idf(48.87626, 2.32533, 60, True))
    heavy = [o for o in out if set(o["modes"]) - {"bus"}]
    assert len(heavy) == 1, [o["name"] for o in heavy]
    assert {"J", "L", "3", "14"} <= {l["code"] for l in heavy[0]["lines"]}
