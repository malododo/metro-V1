"""Iteration 7 : choix et ordre des transports affichés, styles d'horloge, batterie, pause rapide, /sync.

Comme les autres tests : appellent un serveur déjà lancé (EXPO_BACKEND_URL). Sans clé PRIM, données de démonstration.
"""
import os
import random
import string

import pytest
import requests

BASE_URL = os.environ.get("EXPO_BACKEND_URL").rstrip("/")
API = f"{BASE_URL}/api"
PARIS = {"lat": 48.8566, "lon": 2.3522}


def rand_id():
    return "T" + "".join(random.choices(string.ascii_uppercase + string.digits, k=5))


@pytest.fixture(scope="module")
def s():
    ses = requests.Session()
    ses.headers.update({"Content-Type": "application/json"})
    return ses


def stop(s, mode, sid, both=True, visible=True):
    st = s.get(f"{API}/stations/nearby", params={**PARIS, "mode": mode}).json()["stations"][0]
    st = {k: st[k] for k in ("id", "name", "lat", "lon", "distance_m", "lines")}
    return {"id": sid, "station": st, "line": st["lines"][0], "direction": None, "both_directions": both, "visible": visible}


@pytest.fixture(scope="module")
def dev(s):
    did = rand_id()
    assert s.post(f"{API}/devices/{did}").status_code == 200
    main = stop(s, "metro", "main")
    prof = {"station": main["station"], "line": main["line"], "direction": None, "both_directions": True, "walk_auto": 4,
            "address": {"label": "Test", "city": "Paris", **PARIS},
            "extras": [stop(s, "rer", "x1"), stop(s, "bus", "x2")], "widgets": None}
    assert s.put(f"{API}/devices/{did}", json={"profile_key": "home", "profile": prof}).status_code == 200
    return did


def transit_ids(s, did):
    v = s.get(f"{API}/dashboard/{did}", params={"profile": "home"}).json()
    w = next(w for w in v["widgets"] if w["type"] == "transit")
    return [e["id"] for e in v["transit"]], [e["id"] for e in w["data"]["entries"]]


def test_defaults(s):
    did = rand_id()
    d = s.post(f"{API}/devices/{did}").json()
    assert (d["clock_style"], d["battery_display"], d["paused_until"]) == ("digital", "always", None)
    assert d["profiles"]["home"]["main_visible"] is True and d["profiles"]["home"]["stop_order"] == []
    assert d["profiles"]["home"]["transport_count"] == 1  # itération 9 : un seul transport par défaut


def test_order_and_visibility(s, dev):
    extras = [stop(s, "rer", "x1"), stop(s, "bus", "x2", visible=False)]
    r = s.put(f"{API}/devices/{dev}", json={"profile_key": "home", "profile": {"transport_count": None, "extras": extras, "stop_order": ["x2", "main", "x1", "x2", "zzz"]}})
    assert r.status_code == 200, r.text
    assert r.json()["profiles"]["home"]["stop_order"] == ["x2", "main", "x1"]
    all_ids, shown = transit_ids(s, dev)
    assert all_ids == ["x2", "main", "x1"] and shown == ["main", "x1"]


def test_only_one_extra_shown(s, dev):
    extras = [stop(s, "rer", "x1"), stop(s, "bus", "x2", visible=False)]
    assert s.put(f"{API}/devices/{dev}", json={"profile_key": "home", "profile": {"transport_count": None, "extras": extras, "main_visible": False}}).status_code == 200
    assert transit_ids(s, dev)[1] == ["x1"]


def test_never_empty(s, dev):
    extras = [stop(s, "rer", "x1", visible=False), stop(s, "bus", "x2", visible=False)]
    s.put(f"{API}/devices/{dev}", json={"profile_key": "home", "profile": {"transport_count": None, "extras": extras, "main_visible": False}})
    assert len(transit_ids(s, dev)[1]) == 1
    s.put(f"{API}/devices/{dev}", json={"profile_key": "home", "profile": {"main_visible": True}})


def test_main_id_reserved(s, dev):
    assert s.put(f"{API}/devices/{dev}", json={"profile_key": "home", "profile": {"extras": [stop(s, "rer", "main")]}}).status_code == 422


def test_sync_records_status_and_returns_display(s, dev):
    r = s.post(f"{API}/device/{dev}/sync", json={"battery_level": 17, "wifi_ok": True})
    assert r.status_code == 200, r.text
    d = r.json()
    assert d["battery"] == {"level": 20, "bars": 1, "low": True, "show": True, "display": "always"}
    assert d["display_mode"] == "transport" and d["widgets"]
    assert s.get(f"{API}/devices/{dev}").json()["last_seen"]


@pytest.mark.parametrize("setting,level,shown", [("always", 80, True), ("low", 80, False), ("low", 20, True), ("never", 0, False)])
def test_battery_display_setting(s, dev, setting, level, shown):
    assert s.put(f"{API}/devices/{dev}", json={"battery_display": setting}).status_code == 200
    assert s.post(f"{API}/device/{dev}/sync", json={"battery_level": level}).json()["battery"]["show"] is shown
    s.put(f"{API}/devices/{dev}", json={"battery_display": "always"})


@pytest.mark.parametrize("style", ["digital", "analog", "alarm"])
def test_clock_styles_from_button(s, dev, style):
    d = s.post(f"{API}/device/{dev}/sync", json={"display_mode": "clock", "clock_style": style}).json()
    assert d["display_mode"] == "clock" and d["clock_style"] == style and "widgets" not in d
    assert s.get(f"{API}/devices/{dev}").json()["clock_style"] == style
    if style == "alarm":
        assert "weather" in d
    s.post(f"{API}/device/{dev}/sync", json={"display_mode": "transport"})


def test_clock_style_validation(s, dev):
    assert s.put(f"{API}/devices/{dev}", json={"clock_style": "cube"}).status_code == 422
    assert s.post(f"{API}/device/{dev}/sync", json={"display_mode": "clock", "clock_style": "cube"}).status_code == 422


def test_quick_pause(s, dev):
    assert s.put(f"{API}/devices/{dev}", json={"pause_minutes": 60}).status_code == 200
    v = s.get(f"{API}/dashboard/{dev}", params={"profile": "home"}).json()
    assert v["screen_on"] is False and v["pause_minutes_left"] in (59, 60)
    d = s.get(f"{API}/display/{dev}").json()
    assert d["paused"] is True and d["screen_on"] is False
    assert s.put(f"{API}/devices/{dev}", json={"pause_minutes": 0}).status_code == 200
    assert s.get(f"{API}/display/{dev}").json()["paused"] is False
    assert s.put(f"{API}/devices/{dev}", json={"pause_minutes": 5000}).status_code == 422


def test_gentle_alarm(s, dev):
    a = {"enabled": True, "time": "06:40", "days": [0, 1, 2, 3, 4], "snooze_minutes": 9, "gentle": False}
    assert s.put(f"{API}/devices/{dev}", json={"alarm": a}).json()["alarm"]["gentle"] is False
    assert s.get(f"{API}/display/{dev}").json()["alarm"]["gentle"] is False
