"""Iteration 4: weekend layout (widgets_weekend, weekend_enabled) + dashboard ?layout= param + display rule."""
import os
import random
import string
from datetime import datetime
from zoneinfo import ZoneInfo

import pytest
import requests

BASE_URL = os.environ.get("EXPO_BACKEND_URL").rstrip("/")
API = f"{BASE_URL}/api"


def rand_id():
    return "T" + "".join(random.choices(string.ascii_uppercase + string.digits, k=5))


W = lambda i, t, x, y, w=1, h=1, **st: {"id": i, "type": t, "x": x, "y": y, "w": w, "h": h, "settings": st}

WEEK = [W("station", "station", 0, 0, 2), W("next", "next", 0, 1, 1, 2), W("clock", "clock", 1, 1)]
WEEKEND = [W("clock", "clock", 0, 0, 2, 2, city="Paris", timezone="Europe/Paris"), W("weather", "weather", 0, 2, 2, 1, mode="day")]


@pytest.fixture(scope="module")
def s():
    ses = requests.Session()
    ses.headers.update({"Content-Type": "application/json"})
    return ses


@pytest.fixture(scope="module")
def dev(s):
    src = s.get(f"{API}/devices/ABC123").json()
    home = src["profiles"][src["active_profile"]]
    did = rand_id()
    assert s.post(f"{API}/devices/{did}").status_code == 200
    prof = {k: home[k] for k in ("address", "station", "line", "direction", "both_directions", "walk_auto")}
    prof["widgets"] = WEEK
    r = s.put(f"{API}/devices/{did}", json={"profile_key": "home", "profile": prof})
    assert r.status_code == 200, r.text
    yield did


def put(s, did, prof):
    return s.put(f"{API}/devices/{did}", json={"profile_key": "home", "profile": prof})


def ids(view):
    return sorted(w["id"] for w in view["widgets"])


# --- validation for widgets_weekend
def test_weekend_valid_persist(s, dev):
    r = put(s, dev, {"widgets_weekend": WEEKEND, "weekend_enabled": True})
    assert r.status_code == 200, r.text
    p = s.get(f"{API}/devices/{dev}").json()["profiles"]["home"]
    assert [w["id"] for w in p["widgets_weekend"]] == ["clock", "weather"]
    assert p["weekend_enabled"] is True
    assert [w["id"] for w in p["widgets"]] == ["station", "next", "clock"]  # weekday untouched


@pytest.mark.parametrize("name,ws", [
    ("overlap", [W("a", "clock", 0, 0, 2), W("b", "clock", 1, 0)]),
    ("out", [W("a", "clock", 1, 0, 2)]),
    ("dup", [W("a", "clock", 0, 0), W("a", "clock", 1, 0)]),
    ("badtz", [W("a", "clock", 0, 0, timezone="Mars/Base")]),
    ("h3", [W("a", "clock", 0, 0, 1, 3)]),
])
def test_weekend_invalid_422(s, dev, name, ws):
    r = put(s, dev, {"widgets_weekend": ws})
    assert r.status_code == 422, f"{name}: {r.status_code} {r.text[:200]}"
    p = s.get(f"{API}/devices/{dev}").json()["profiles"]["home"]
    assert [w["id"] for w in p["widgets_weekend"]] == ["clock", "weather"]


def test_weekend_enabled_type_validation(s, dev):
    r = put(s, dev, {"weekend_enabled": "notabool"})
    assert r.status_code == 422


# --- dashboard layout param
def test_dashboard_layout_weekend(s, dev):
    v = s.get(f"{API}/dashboard/{dev}", params={"layout": "weekend"}).json()
    assert v["layout"] == "weekend"
    assert ids(v) == ["clock", "weather"]
    assert v["weekend_enabled"] is True


def test_dashboard_layout_week(s, dev):
    v = s.get(f"{API}/dashboard/{dev}", params={"layout": "week"}).json()
    assert v["layout"] == "week"
    assert ids(v) == ["clock", "next", "station"]


def test_dashboard_layout_invalid_422(s, dev):
    r = s.get(f"{API}/dashboard/{dev}", params={"layout": "holiday"})
    assert r.status_code == 422


def test_dashboard_default_follows_day(s, dev):
    v = s.get(f"{API}/dashboard/{dev}").json()
    weekend = datetime.now(ZoneInfo("Europe/Paris")).weekday() >= 5
    assert v["layout"] == ("weekend" if weekend else "week")


def test_display_follows_rule(s, dev):
    d = s.get(f"{API}/display/{dev}").json()
    weekend = datetime.now(ZoneInfo("Europe/Paris")).weekday() >= 5
    types = sorted(w["type"] for w in d["widgets"])
    assert types == (["clock", "weather"] if weekend else ["clock", "next", "station"])


def test_weekend_disabled_default_is_week(s, dev):
    assert put(s, dev, {"weekend_enabled": False}).status_code == 200
    v = s.get(f"{API}/dashboard/{dev}").json()
    assert v["layout"] == "week"
    assert ids(v) == ["clock", "next", "station"]
    # forced weekend still works even if disabled
    v2 = s.get(f"{API}/dashboard/{dev}", params={"layout": "weekend"}).json()
    assert v2["layout"] == "weekend" and ids(v2) == ["clock", "weather"]


def test_weekend_null_falls_back(s, dev):
    assert put(s, dev, {"widgets_weekend": None, "weekend_enabled": True}).status_code == 200
    v = s.get(f"{API}/dashboard/{dev}", params={"layout": "weekend"}).json()
    assert v["layout"] == "weekend"
    assert ids(v) == ["clock", "next", "station"]


def test_unconfigured_device_layout_key(s):
    did = rand_id()
    s.post(f"{API}/devices/{did}")
    v = s.get(f"{API}/dashboard/{did}", params={"layout": "weekend"}).json()
    assert v["state"] == "not_configured"
    assert "layout" in v, "layout missing for unconfigured device"
