"""Metro e-ink companion API regression tests (devices, stations, dashboard, display, status)."""
import math
import os
import random
import string
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

import pytest
import requests

BASE_URL = os.environ.get("EXPO_BACKEND_URL").rstrip("/")
API = f"{BASE_URL}/api"
CHATELET = (48.8606, 2.3470)


def rand_id():
    return "T" + "".join(random.choices(string.ascii_uppercase + string.digits, k=5))


@pytest.fixture(scope="module")
def s():
    ses = requests.Session()
    ses.headers.update({"Content-Type": "application/json"})
    return ses


@pytest.fixture(scope="module")
def nearby(s):
    r = s.get(f"{API}/stations/nearby", params={"lat": CHATELET[0], "lon": CHATELET[1]}, timeout=30)
    assert r.status_code == 200
    return r.json()


@pytest.fixture(scope="module")
def configured_dev(s, nearby):
    did = rand_id()
    assert s.post(f"{API}/devices/{did}").status_code == 200
    st = nearby["stations"][0]
    line = st["lines"][0]
    dr = s.get(f"{API}/stations/directions", params={"station_id": st["id"], "line_id": line["id"]}, timeout=30).json()
    prof = {"station": {k: st[k] for k in ("id", "name", "lat", "lon", "distance_m", "lines")}, "line": line,
            "direction": dr["directions"][0] if dr["directions"] else None, "both_directions": not dr["directions"],
            "walk_auto": 3, "margin": 1, "address": {"label": "TEST addr", "city": "Paris", "lat": CHATELET[0], "lon": CHATELET[1]}}
    r = s.put(f"{API}/devices/{did}", json={"profile_key": "home", "profile": prof})
    assert r.status_code == 200
    yield did


# Devices: register / validation
class TestDevices:
    def test_register_valid(self, s):
        did = rand_id()
        r = s.post(f"{API}/devices/{did.lower()}")
        assert r.status_code == 200
        d = r.json()
        assert d["device_id"] == did and d["active_profile"] == "home"
        assert "_id" not in d and set(d["profiles"].keys()) == {"home", "work"}

    @pytest.mark.parametrize("bad", ["ABC12", "ABC1234", "ABC-12"])
    def test_register_invalid(self, s, bad):
        assert s.post(f"{API}/devices/{bad}").status_code == 400

    def test_register_idempotent(self, s):
        did = rand_id()
        s.post(f"{API}/devices/{did}")
        s.put(f"{API}/devices/{did}", json={"active_profile": "work"})
        assert s.post(f"{API}/devices/{did}").json()["active_profile"] == "work"

    def test_get_unknown_404(self, s):
        assert s.get(f"{API}/devices/ZZZZZ9").status_code == 404

    def test_put_partial_merge(self, s):
        did = rand_id()
        s.post(f"{API}/devices/{did}")
        s.put(f"{API}/devices/{did}", json={"profile_key": "home", "profile": {"margin": 3, "pace": "fast"}})
        s.put(f"{API}/devices/{did}", json={"profile_key": "home", "profile": {"quiet_start": "23:00"}})
        g = s.get(f"{API}/devices/{did}").json()
        h = g["profiles"]["home"]
        assert h["margin"] == 3 and h["pace"] == "fast" and h["quiet_start"] == "23:00" and h["quiet_end"] == "06:00"
        assert g["profiles"]["work"]["margin"] == 1

    def test_put_invalid_profile_value(self, s):
        did = rand_id()
        s.post(f"{API}/devices/{did}")
        r = s.put(f"{API}/devices/{did}", json={"profile_key": "home", "profile": {"pace": "sprint"}})
        assert r.status_code in (400, 422), f"got {r.status_code}"

    def test_put_invalid_quiet_time_does_not_break_dashboard(self, s):
        did = rand_id()
        s.post(f"{API}/devices/{did}")
        s.put(f"{API}/devices/{did}", json={"profile_key": "home", "profile": {"quiet_start": "abc"}})
        r = s.get(f"{API}/dashboard/{did}")
        assert r.status_code == 200, f"dashboard got {r.status_code} after invalid quiet_start"


# Stations
class TestStations:
    def test_nearby_real(self, nearby):
        if nearby["demo"]:
            pytest.skip("sans clé PRIM : données de démonstration")
        assert nearby["demo"] is False
        assert len(nearby["stations"]) == 3
        for st in nearby["stations"]:
            assert st["lines"], st["name"]
            exp = max(1, math.ceil(st["distance_m"] * 1.3 / (4.8 * 1000 / 60)))
            assert st["walk_minutes"] == exp

    def test_nearby_sorted(self, nearby):
        d = [x["distance_m"] for x in nearby["stations"]]
        assert d == sorted(d)

    def test_directions(self, s, nearby):
        st = nearby["stations"][0]
        r = s.get(f"{API}/stations/directions", params={"station_id": st["id"], "line_id": st["lines"][0]["id"]}, timeout=30)
        assert r.status_code == 200
        j = r.json()
        if j["demo"]:
            pytest.skip("sans clé PRIM : données de démonstration")
        assert j["demo"] is False and isinstance(j["directions"], list) and len(j["directions"]) >= 1
        print("directions", st["name"], st["lines"][0]["code"], j["directions"])


# Dashboard + display
class TestDashboard:
    def test_not_configured(self, s):
        did = rand_id()
        s.post(f"{API}/devices/{did}")
        j = s.get(f"{API}/dashboard/{did}?profile=work").json()
        assert j["state"] == "not_configured" and j["configured"] is False
        assert j["device"]["paired"] is False

    def test_messages_recents_effaces(self, s):
        """V14 (vidéo du 23/12) : « Tout effacer » : plus aucun message récent, ni dans l'écran ni dans l'accueil."""
        did = rand_id()
        s.post(f"{API}/devices/{did}")
        for k in range(8):
            s.put(f"{API}/devices/{did}", json={"message_text": f"Mot {k}", "message_minutes": 60})
        s.put(f"{API}/devices/{did}", json={"message_text": ""})
        assert len(s.get(f"{API}/dashboard/{did}").json()["message_history"]) == 8
        r = s.put(f"{API}/devices/{did}", json={"message_forget_all": True})
        assert r.status_code == 200 and r.json()["message_history"] == []
        assert s.get(f"{API}/dashboard/{did}").json()["message_history"] == []

    def test_configured_dashboard(self, s, configured_dev):
        j = s.get(f"{API}/dashboard/{configured_dev}?profile=home", timeout=30).json()
        print("dashboard:", {k: j.get(k) for k in ("state", "next_minutes", "leave_in_minutes", "following", "skipped", "weather", "quiet_now", "screen_on", "demo")})
        if j.get("demo"):
            pytest.skip("sans clé PRIM : données de démonstration")
        assert j["configured"] is True and j["demo"] is False
        assert j["state"] in ("ok", "no_metro")
        if j["state"] == "ok":
            assert isinstance(j["next_minutes"], int)
            assert j["leave_in_minutes"] == max(0, j["next_minutes"] - j["walk"]["total"])
            assert isinstance(j["following"], list)
        assert j["walk"]["total"] == 4
        assert j["weather"] is None or "temperature" in j["weather"]

    def test_abc123_dashboard(self, s):
        r = s.get(f"{API}/dashboard/ABC123", timeout=30)
        assert r.status_code == 200 and r.json()["configured"] is True

    def test_display_unknown_404(self, s):
        assert s.get(f"{API}/display/QQQQQ7").status_code == 404

    def test_display_compact(self, s, configured_dev):
        j = s.get(f"{API}/display/{configured_dev}", timeout=30).json()
        for k in ("time", "screen_on", "state", "station", "line", "next_minutes", "next_departures", "temperature", "show"):
            assert k in j
        assert j["line"]

    def test_display_quiet_hours(self, s, configured_dev):
        now = datetime.now(ZoneInfo("Europe/Paris"))
        st = (now - timedelta(minutes=30)).strftime("%H:%M")
        en = (now + timedelta(minutes=30)).strftime("%H:%M")
        s.put(f"{API}/devices/{configured_dev}", json={"profile_key": "home", "profile": {"quiet_start": st, "quiet_end": en}})
        j = s.get(f"{API}/display/{configured_dev}", timeout=30).json()
        assert j["screen_on"] is False
        d = s.get(f"{API}/dashboard/{configured_dev}", timeout=30).json()
        assert d["quiet_now"] is True
        s.put(f"{API}/devices/{configured_dev}", json={"profile_key": "home", "profile": {"quiet_start": "00:00", "quiet_end": "00:00"}})
        assert s.get(f"{API}/display/{configured_dev}", timeout=30).json()["screen_on"] is True

    def test_display_weather_toggle_off(self, s, configured_dev):
        tog = {"screen": True, "time": True, "weather": False, "departures": True, "walking": True}
        s.put(f"{API}/devices/{configured_dev}", json={"profile_key": "home", "profile": {"toggles": tog}})
        j = s.get(f"{API}/display/{configured_dev}", timeout=30).json()
        assert j["temperature"] is None and j["show"]["weather"] is False
        tog["weather"] = True
        s.put(f"{API}/devices/{configured_dev}", json={"profile_key": "home", "profile": {"toggles": tog}})


# Device status
class TestStatus:
    @pytest.mark.parametrize("inp,exp", [(67, 60), (100, 100), (0, 0), (9, 0), (11, 20)])
    def test_round(self, s, configured_dev, inp, exp):
        r = s.post(f"{API}/device/{configured_dev}/status", json={"battery_level": inp, "wifi_ok": True})
        assert r.status_code == 200 and r.json()["battery_level"] == exp

    def test_round_half_values(self, s, configured_dev):
        # 50 -> nearest step; Python banker's rounding gives 40 (inconsistent with 70 -> 80)
        r50 = s.post(f"{API}/device/{configured_dev}/status", json={"battery_level": 50}).json()["battery_level"]
        r70 = s.post(f"{API}/device/{configured_dev}/status", json={"battery_level": 70}).json()["battery_level"]
        print("50->", r50, "70->", r70)
        assert (r50, r70) in ((60, 80), (40, 60)), f"inconsistent half rounding 50->{r50} 70->{r70}"

    def test_out_of_range(self, s, configured_dev):
        assert s.post(f"{API}/device/{configured_dev}/status", json={"battery_level": 150}).status_code == 422

    def test_unknown_404(self, s):
        assert s.post(f"{API}/device/QQQQQ7/status", json={"battery_level": 50}).status_code == 404

    def test_status_reflected(self, s, configured_dev):
        s.post(f"{API}/device/{configured_dev}/status", json={"battery_level": 67, "wifi_ok": False})
        g = s.get(f"{API}/devices/{configured_dev}").json()
        assert g["battery_level"] == 60 and g["wifi_ok"] is False and g["last_seen"]
        d = s.get(f"{API}/dashboard/{configured_dev}", timeout=30).json()["device"]
        assert d["paired"] is True and d["online"] is True and d["wifi_ok"] is False
