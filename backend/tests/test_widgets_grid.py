"""Iteration 3: widget grid (2x4) validation, dashboard/display widget payloads, alerts, ESP32 sketch (WiFiManager)."""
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


@pytest.fixture(scope="module")
def s():
    ses = requests.Session()
    ses.headers.update({"Content-Type": "application/json"})
    return ses


@pytest.fixture(scope="module")
def dev(s):
    """Fresh device configured with ABC123's home profile (station/line) for isolated tests."""
    src = s.get(f"{API}/devices/ABC123").json()
    home = src["profiles"][src["active_profile"]]
    did = rand_id()
    assert s.post(f"{API}/devices/{did}").status_code == 200
    prof = {k: home[k] for k in ("address", "station", "line", "direction", "both_directions", "walk_auto")}
    prof["widgets"] = None
    r = s.put(f"{API}/devices/{did}", json={"profile_key": "home", "profile": prof})
    assert r.status_code == 200, r.text
    yield did
    # no delete endpoint; reset widgets
    s.put(f"{API}/devices/{did}", json={"profile_key": "home", "profile": {"widgets": None}})


def put_widgets(s, did, widgets):
    return s.put(f"{API}/devices/{did}", json={"profile_key": "home", "profile": {"widgets": widgets}})


W = lambda i, t, x, y, w=1, h=1, **st: {"id": i, "type": t, "x": x, "y": y, "w": w, "h": h, "settings": st}


# --- validation
@pytest.mark.parametrize("name,widgets", [
    ("overlap", [W("a", "station", 0, 0, 2, 1), W("b", "next", 1, 0)]),
    ("out_of_bounds", [W("a", "station", 1, 0, 2, 1)]),
    ("out_of_bounds_y", [W("a", "next", 0, 3, 1, 2)]),
    ("dup_ids", [W("a", "station", 0, 0), W("a", "next", 1, 0)]),
    ("bad_tz", [W("c", "clock", 0, 0, timezone="Mars/Olympus")]),
    ("bad_mode", [W("w", "weather", 0, 0, mode="weekly")]),
    ("count_0", [W("f", "following", 0, 0, count=0)]),
    ("count_5", [W("f", "following", 0, 0, count=5)]),
    ("bad_scope", [W("al", "alerts", 0, 0, scope="city")]),
    ("text_121", [W("t", "text", 0, 0, text="x" * 121)]),
    ("bad_type", [W("t", "foo", 0, 0)]),
    ("h5", [W("t", "next", 0, 0, 1, 5)]),
    ("bad_lat", [W("w", "weather", 0, 0, lat=120, lon=0)]),
])
def test_invalid_layouts_422(s, dev, name, widgets):
    r = put_widgets(s, dev, widgets)
    assert r.status_code == 422, f"{name}: {r.status_code} {r.text[:200]}"


def test_non_numeric_count_not_500(s, dev):
    r = put_widgets(s, dev, [W("f", "following", 0, 0, count="abc")])
    assert r.status_code == 422, r.text[:200]


def test_list_count_not_500(s, dev):
    r = put_widgets(s, dev, [W("f", "following", 0, 0, count=[1])])
    assert r.status_code == 422, f"{r.status_code} {r.text[:200]}"


def test_text_120_ok_and_valid_layout_persist(s, dev):
    ws = [W("st", "station", 0, 0, 2, 1), W("c", "clock", 0, 1, timezone="Asia/Tokyo", city="Tokyo", show_date=True),
          W("w", "weather", 1, 1, 1, 2, mode="hourly", lat=22.3193, lon=114.1694, city="Hong Kong"),
          W("f", "following", 0, 2, count=4), W("t", "text", 0, 3, text="y" * 120), W("al", "alerts", 1, 3, scope="line")]
    r = put_widgets(s, dev, ws)
    assert r.status_code == 200, r.text[:300]
    got = s.get(f"{API}/devices/{dev}").json()["profiles"]["home"]["widgets"]
    assert [w["id"] for w in got] == ["st", "c", "w", "f", "t", "al"]
    assert got[1]["settings"]["timezone"] == "Asia/Tokyo"


def test_dashboard_widgets_payload(s, dev):
    d = s.get(f"{API}/dashboard/{dev}").json()
    assert isinstance(d["widgets"], list) and "alerts" in d and "alert_banner" in d
    by = {w["id"]: w for w in d["widgets"]}
    for w in d["widgets"]:
        for k in ("id", "type", "x", "y", "w", "h", "settings", "hidden", "data"):
            assert k in w
    exp = datetime.now(ZoneInfo("Asia/Tokyo")).strftime("%H:%M")
    t = by["c"]["data"]["time"]
    assert t.zfill(5)[:4] == exp[:4] or abs(int(t.replace(":", "")[-2:]) - int(exp[-2:])) <= 1, (t, exp)
    assert by["c"]["data"]["show_date"] is True
    assert len(by["f"]["data"]["times"]) <= 4
    assert by["t"]["data"]["text"] == "y" * 120
    assert d["alert_banner"] is None  # alerts widget placed
    wx = by["w"]["data"]["weather"]
    assert wx is not None and by["w"]["data"]["city"] == "Hong Kong"
    hk_hour = datetime.now(ZoneInfo("Asia/Hong_Kong")).hour
    assert wx["hourly"][0]["label"] == f"{hk_hour}h", (wx["hourly"][0], hk_hour)


def test_weather_hk_differs_from_paris(s, dev):
    d = s.get(f"{API}/dashboard/{dev}").json()
    hk = next(w for w in d["widgets"] if w["id"] == "w")["data"]["weather"]
    paris = d["weather"]
    assert paris and hk and (hk["temperature"], hk["hourly"][0]["label"]) != (paris["temperature"], paris["hourly"][0]["label"])


def test_toggles_hide_widgets(s, dev):
    """Itération 16 : les interrupteurs ne règlent que l'écran par défaut ; une case placée à la main reste visible."""
    r = s.put(f"{API}/devices/{dev}", json={"profile_key": "home", "profile": {
        "toggles": {"screen": True, "time": False, "weather": False, "departures": False, "walking": False}}})
    assert r.status_code == 200
    d = s.get(f"{API}/dashboard/{dev}").json()
    by = {w["type"]: w for w in d["widgets"]}
    if d.get("widgets_custom"):
        assert not any(w["hidden"] for w in d["widgets"])
    else:
        assert by["clock"]["hidden"] and by["weather"]["hidden"]
    s.put(f"{API}/devices/{dev}", json={"profile_key": "home", "profile": {
        "toggles": {"screen": True, "time": True, "weather": True, "departures": True, "walking": True}}})


def test_display_payload(s, dev):
    d = s.get(f"{API}/display/{dev}").json()
    assert d["grid"] == {"cols": 2, "rows": 4}
    assert all(set(w) == {"type", "x", "y", "w", "h", "data"} for w in d["widgets"])
    assert d["alert_banner"] is None
    for k in ("time", "screen_on", "state", "station", "line", "next_minutes", "next_departures", "show", "temperature"):
        assert k in d


def test_reset_default_layout(s, dev):
    assert put_widgets(s, dev, None).status_code == 200
    d = s.get(f"{API}/dashboard/{dev}").json()
    got = [(w["type"], w["x"], w["y"], w["w"], w["h"]) for w in d["widgets"]]
    assert got == [("transit", 0, 0, 2, 3), ("clock", 0, 3, 1, 1), ("weather", 1, 3, 1, 1)]  # disposition par défaut (itération 9)
    assert d["widgets_custom"] is False
    if d["alerts"]:
        assert d["alert_banner"] is not None
        disp = s.get(f"{API}/display/{dev}").json()
        assert set(disp["alert_banner"]) == {"kind", "title", "text", "line_codes"}


def test_alert_items_shape(s, dev):
    d = s.get(f"{API}/dashboard/{dev}").json()
    for a in d["alerts"]:
        assert a["kind"] in ("travaux", "perturbation") and a["text"]
    assert len(d["alerts"]) <= 5


def test_sketch(s):
    r = s.get(f"{API}/esp32/sketch/ABC123")
    assert r.status_code == 200
    t = r.text
    assert "WiFiManager" in t and "Quai-dheure" in t and "drawWidgets" in t
    assert '#include "widgets.h"' not in t
    assert "ABC123" in t and "{{PAIRING_CODE}}" not in t and "{{API_BASE}}" not in t


def test_cities(s):
    r = s.get(f"{API}/cities")
    assert r.status_code == 200 and len(r.json()) >= 12
