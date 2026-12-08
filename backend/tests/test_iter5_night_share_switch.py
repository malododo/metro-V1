# Iteration 5: default minimalist layout, night mode, layout sharing, auto switch, French holidays, ESP32 sketch
import os
import sys
from datetime import date, datetime, timedelta
from zoneinfo import ZoneInfo

import pytest
import requests

BASE_URL = os.environ.get("EXPO_PUBLIC_BACKEND_URL").rstrip("/")
API = f"{BASE_URL}/api"
DEV = "TSTSC1"
AS_DEV = "TSTAS5"  # temp device for auto switch
PARIS = ZoneInfo("Europe/Paris")


def put(dev, body):
    return requests.put(f"{API}/devices/{dev}", json=body, timeout=30)


def window_around_now(before=30, after=30):
    now = datetime.now(PARIS)
    s = (now - timedelta(minutes=before)).strftime("%H:%M")
    e = (now + timedelta(minutes=after)).strftime("%H:%M")
    return s, e


@pytest.fixture(scope="module", autouse=True)
def restore():
    orig = requests.get(f"{API}/devices/{DEV}", timeout=30).json()
    put(DEV, {"profile_key": "home", "profile": {"widgets": None}})
    yield orig
    put(DEV, {"auto_switch": False, "profile_key": "home",
              "profile": {"widgets": None, "quiet_start": "00:00", "quiet_end": "06:00", "night_mode": True}})


# Default widgets
class TestDefaultLayout:
    def test_default_widgets(self):
        d = requests.get(f"{API}/dashboard/{DEV}", timeout=30).json()
        if d["quiet_now"]:
            pytest.skip("quiet now")
        ws = {w["type"]: w for w in d["widgets"]}
        # Mode Transport par défaut (itération 9) : le tableau 1/2/3 transports + heure et météo
        assert [(w["type"], w["x"], w["y"], w["w"], w["h"]) for w in d["widgets"]] == [("transit", 0, 0, 2, 3), ("clock", 0, 3, 1, 1), ("weather", 1, 3, 1, 1)]
        e = ws["transit"]["data"]["entries"][0]
        assert "leave" in e and isinstance(e["following"], list)
        assert d["widgets_custom"] is False

    def test_weather_tomorrow(self):
        d = requests.get(f"{API}/dashboard/{DEV}", timeout=30).json()
        assert d["weather"] is not None
        t = d["weather"]["tomorrow"]
        assert "min" in t and "max" in t


# Night mode
class TestNightMode:
    def test_default_true(self):
        r = requests.get(f"{API}/devices/{DEV}", timeout=30).json()
        assert r["profiles"]["home"]["night_mode"] is True

    def test_night_on(self):
        s, e = window_around_now()
        r = put(DEV, {"profile_key": "home", "profile": {"quiet_start": s, "quiet_end": e, "night_mode": True}})
        assert r.status_code == 200
        d = requests.get(f"{API}/dashboard/{DEV}", timeout=30).json()
        assert d["quiet_now"] is True
        n = d["night"]
        assert n and set(["time", "date", "tomorrow", "wake"]) <= set(n)
        assert n["wake"] == e and n["tomorrow"] is not None
        disp = requests.get(f"{API}/display/{DEV}", timeout=30).json()
        assert disp["night"] and disp["night"]["wake"] == e

    def test_night_skip(self):
        # V13 (point 12) : « Voir sur l'écran maintenant » : la nuit est suspendue un moment, puis reprend
        s, e = window_around_now()
        put(DEV, {"profile_key": "home", "profile": {"quiet_start": s, "quiet_end": e, "night_mode": True}})
        put(DEV, {"night_skip_minutes": 15})
        d = requests.get(f"{API}/dashboard/{DEV}", timeout=30).json()
        assert d["quiet_now"] is False and d.get("night") is None
        assert 0 < d["night_skip_left"] <= 15
        put(DEV, {"night_skip_minutes": 0})
        d = requests.get(f"{API}/dashboard/{DEV}", timeout=30).json()
        assert d["quiet_now"] is True and d["night_skip_left"] is None

    def test_night_off(self):
        put(DEV, {"profile_key": "home", "profile": {"night_mode": False}})
        d = requests.get(f"{API}/dashboard/{DEV}", timeout=30).json()
        assert d.get("night") is None
        disp = requests.get(f"{API}/display/{DEV}", timeout=30).json()
        assert disp["night"] is None
        put(DEV, {"profile_key": "home", "profile": {"night_mode": True, "quiet_start": "00:00", "quiet_end": "06:00"}})


# Layout sharing
class TestLayoutShare:
    W = [{"id": "a", "type": "station", "x": 0, "y": 0, "w": 2, "h": 1, "settings": {}},
         {"id": "b", "type": "clock", "x": 0, "y": 3, "w": 1, "h": 1, "settings": {}}]

    def test_share_and_get(self):
        r = requests.post(f"{API}/layouts", json={"widgets": self.W}, timeout=30)
        assert r.status_code == 200
        code = r.json()["code"]
        assert len(code) == 6
        g = requests.get(f"{API}/layouts/{code.lower()}", timeout=30)
        assert g.status_code == 200
        assert [w["id"] for w in g.json()["widgets"]] == ["a", "b"]

    def test_invalid_layout(self):
        bad = [dict(self.W[0]), dict(self.W[0], id="c")]  # overlap
        assert requests.post(f"{API}/layouts", json={"widgets": bad}, timeout=30).status_code == 422
        oob = [dict(self.W[0], x=1)]
        assert requests.post(f"{API}/layouts", json={"widgets": oob}, timeout=30).status_code == 422

    def test_unknown(self):
        assert requests.get(f"{API}/layouts/ZZZZZ9", timeout=30).status_code == 404


# Auto switch
class TestAutoSwitch:
    def test_invalid_time(self):
        assert put(DEV, {"work_start": "25:00"}).status_code == 422
        assert put(DEV, {"work_end": "9:00"}).status_code == 422

    def test_save_fields(self):
        r = put(DEV, {"auto_switch": True, "work_start": "17:30", "work_end": "19:45"})
        assert r.status_code == 200
        g = requests.get(f"{API}/devices/{DEV}", timeout=30).json()
        assert g["auto_switch"] is True and g["work_start"] == "17:30" and g["work_end"] == "19:45"
        put(DEV, {"auto_switch": False, "work_start": "17:00", "work_end": "20:00"})

    def test_display_uses_work(self, restore):
        sys.path.insert(0, "/app/backend")
        import server
        requests.post(f"{API}/devices/{AS_DEV}", timeout=30)
        home = restore["profiles"]["home"]
        prof = {k: home[k] for k in ("station", "line", "direction", "both_directions")}
        put(AS_DEV, {"profile_key": "home", "profile": prof})
        put(AS_DEV, {"profile_key": "work", "profile": {"station": None, "line": None}})
        s, e = window_around_now()
        put(AS_DEV, {"auto_switch": True, "work_start": s, "work_end": e})
        disp = requests.get(f"{API}/display/{AS_DEV}", timeout=30).json()
        assert disp["profile"] == "home"  # work not configured -> home
        put(AS_DEV, {"profile_key": "work", "profile": prof})
        disp = requests.get(f"{API}/display/{AS_DEV}", timeout=30).json()
        expected = "home" if server.is_rest_day(datetime.now(PARIS).date()) else "work"
        assert disp["profile"] == expected
        # outside window -> home
        put(AS_DEV, {"work_start": "03:00", "work_end": "03:01"})
        assert requests.get(f"{API}/display/{AS_DEV}", timeout=30).json()["profile"] == "home"


# Holidays
class TestHolidays:
    def test_holidays(self):
        sys.path.insert(0, "/app/backend")
        import server
        for d in [date(2026, 1, 1), date(2026, 4, 6), date(2026, 5, 14), date(2026, 5, 25), date(2026, 7, 14)]:
            assert server.is_french_holiday(d), d
        assert not server.is_french_holiday(date(2026, 6, 3))
        assert not server.is_french_holiday(date(2026, 4, 5))  # Easter Sunday itself not in list (weekend anyway)


# ESP32 sketch
def test_sketch():
    r = requests.get(f"{API}/esp32/sketch/{DEV}", timeout=30)
    assert r.status_code == 200
    assert "drawNight" in r.text and '#include "widgets_minimal.h"' not in r.text and DEV in r.text


# Regression: 'next' widget count must be validated (else dashboard 500, and shared layouts can break importers)
def test_next_count_validated():
    bad = [{"id": "n", "type": "next", "x": 0, "y": 1, "w": 2, "h": 2, "settings": {"count": "abc"}}]
    assert requests.post(f"{API}/layouts", json={"widgets": bad}, timeout=30).status_code == 422
    r = put(AS_DEV, {"profile_key": "home", "profile": {"widgets": bad}})
    try:
        assert r.status_code == 422
    finally:
        put(AS_DEV, {"profile_key": "home", "profile": {"widgets": None}})
