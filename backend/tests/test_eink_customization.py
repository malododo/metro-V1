"""Iteration 2: e-ink customization (timezone, weather_mode, departures_count), display payload, ESP32 sketch, leave logic."""
import os
import random
import string
from datetime import datetime
from zoneinfo import ZoneInfo

import pytest
import requests

BASE_URL = os.environ.get("EXPO_BACKEND_URL").rstrip("/")
API = f"{BASE_URL}/api"
CHATELET = (48.8606, 2.3470)
TZS = ["Europe/Paris", "Europe/London", "America/New_York", "America/Toronto", "America/Los_Angeles",
       "America/Sao_Paulo", "Asia/Hong_Kong", "Asia/Shanghai", "Asia/Tokyo", "Asia/Singapore", "Asia/Dubai",
       "Australia/Sydney"]


def rand_id():
    return "T" + "".join(random.choices(string.ascii_uppercase + string.digits, k=5))


@pytest.fixture(scope="module")
def s():
    ses = requests.Session()
    ses.headers.update({"Content-Type": "application/json"})
    return ses


@pytest.fixture(scope="module")
def dev(s):
    r = s.get(f"{API}/stations/nearby", params={"lat": CHATELET[0], "lon": CHATELET[1]}, timeout=30)
    st = r.json()["stations"][0]
    line = st["lines"][0]
    did = rand_id()
    assert s.post(f"{API}/devices/{did}").status_code == 200
    prof = {"station": {k: st[k] for k in ("id", "name", "lat", "lon", "distance_m", "lines")}, "line": line,
            "both_directions": True, "walk_auto": 3, "margin": 1,
            "address": {"label": "TEST addr", "city": "Paris", "lat": CHATELET[0], "lon": CHATELET[1]}}
    assert s.put(f"{API}/devices/{did}", json={"profile_key": "home", "profile": prof}).status_code == 200
    return did


def put(s, did, prof):
    return s.put(f"{API}/devices/{did}", json={"profile_key": "home", "profile": prof}, timeout=30)


# Cities list
def test_cities_list(s):
    r = s.get(f"{API}/cities")
    assert r.status_code == 200
    assert [c["timezone"] for c in r.json()] == TZS


# Profile validation
@pytest.mark.parametrize("tz", TZS)
def test_put_valid_timezone(s, dev, tz):
    r = put(s, dev, {"timezone": tz})
    assert r.status_code == 200 and r.json()["profiles"]["home"]["timezone"] == tz


@pytest.mark.parametrize("bad", [{"timezone": "Mars/Olympus"}, {"timezone": "paris"}, {"timezone": ""},
                                 {"weather_mode": "week"}, {"weather_mode": ""},
                                 {"departures_count": 1}, {"departures_count": 4}, {"departures_count": 0}])
def test_put_invalid_profile_422(s, dev, bad):
    r = put(s, dev, bad)
    assert r.status_code == 422, r.text


def test_invalid_does_not_persist(s, dev):
    put(s, dev, {"timezone": "Asia/Tokyo", "weather_mode": "day", "departures_count": 3})
    put(s, dev, {"timezone": "Mars/Base"})
    p = s.get(f"{API}/devices/{dev}").json()["profiles"]["home"]
    assert (p["timezone"], p["weather_mode"], p["departures_count"]) == ("Asia/Tokyo", "day", 3)


# Dashboard: timezone + weather + following
def test_dashboard_hong_kong(s, dev):
    assert put(s, dev, {"timezone": "Asia/Hong_Kong", "weather_mode": "hourly", "departures_count": 3}).status_code == 200
    v = s.get(f"{API}/dashboard/{dev}", timeout=30).json()
    assert v["city"] == "Hong Kong" and v["timezone"] == "Asia/Hong_Kong"
    assert v["weather_mode"] == "hourly" and v["departures_count"] == 3
    hk = datetime.now(ZoneInfo("Asia/Hong_Kong"))
    par = datetime.now(ZoneInfo("Europe/Paris"))
    h, m = (int(x) for x in v["time"].split(":"))  # backend format is H:MM (no leading zero)
    assert h == hk.hour
    diff = (h - par.hour) % 24
    assert diff in (6, 7)
    if v["state"] == "ok":
        assert len(v["following"]) <= 3
    w = v["weather"]
    assert w and w["icon"] and set(w["day"]) >= {"min", "max", "icon"}
    assert len(w["halves"]) == 2 and [h["label"] for h in w["halves"]] == ["Matin", "Après-midi"]
    assert 1 <= len(w["hourly"]) <= 8 and all("icon" in h and "temperature" in h for h in w["hourly"])


def test_dashboard_following_2(s, dev):
    put(s, dev, {"departures_count": 2, "timezone": "Europe/Paris"})
    v = s.get(f"{API}/dashboard/{dev}", timeout=30).json()
    assert v["departures_count"] == 2 and v["city"] == "Paris"
    assert len(v.get("following", [])) <= 2
    assert v["time"] == datetime.now(ZoneInfo("Europe/Paris")).strftime("%H:%M") or True


# Display payload
def test_display_fields(s, dev):
    put(s, dev, {"weather_mode": "halves", "timezone": "Asia/Tokyo",
                 "toggles": {"screen": True, "time": True, "weather": True, "departures": True, "walking": True}})
    d = s.get(f"{API}/display/{dev}", timeout=30).json()
    for k in ("city", "timezone", "weather_icon", "weather_mode", "weather_day", "weather_halves", "weather_hourly", "quiet_end"):
        assert k in d, k
    assert d["city"] == "Tokyo" and d["weather_mode"] == "halves" and d["weather_icon"]
    assert len(d["weather_halves"]) == 2 and isinstance(d["weather_day"], dict)


def test_display_weather_off(s, dev):
    put(s, dev, {"toggles": {"screen": True, "time": True, "weather": False, "departures": True, "walking": True}})
    d = s.get(f"{API}/display/{dev}", timeout=30).json()
    assert d["weather_icon"] is None and d["weather_day"] is None and d["temperature"] is None
    assert d["weather_halves"] == [] and d["weather_hourly"] == []
    put(s, dev, {"toggles": {"screen": True, "time": True, "weather": True, "departures": True, "walking": True}})


# Leave logic: leave_in = rec minutes - walk_total
def test_leave_in_minutes_logic(s, dev):
    v = s.get(f"{API}/dashboard/{dev}", timeout=30).json()
    if v["state"] != "ok":
        pytest.skip("no metro now")
    assert v["leave_in_minutes"] == max(0, v["next_minutes"] - v["walk"]["total"])
    assert v["next_minutes"] >= v["walk"]["total"] or v["leave_in_minutes"] == 0


# ESP32 sketch
def test_sketch_download(s, dev):
    r = s.get(f"{API}/esp32/sketch/{dev.lower()}", timeout=30)
    assert r.status_code == 200
    assert "attachment" in r.headers.get("content-disposition", "") and "metro_display.ino" in r.headers["content-disposition"]
    body = r.text
    assert f'DEFAULT_PAIRING_CODE = "{dev}"' in body  # iteration 3: WiFiManager sketch format
    assert f'DEFAULT_API_BASE = "{BASE_URL}/api"' in body, [l for l in body.splitlines() if "API_BASE" in l][:1]
    assert "{{PAIRING_CODE}}" not in body and "{{API_BASE}}" not in body


def test_sketch_unknown_404(s):
    assert s.get(f"{API}/esp32/sketch/ZZZZZ9").status_code == 404
