"""Iteration 6: RER + bus, arrêts supplémentaires, widget « transit », mode horloge, réveil, bouton de l'objet.

Même principe que les autres tests : ils appellent un serveur déjà lancé (variable EXPO_BACKEND_URL).
Sans clé PRIM, le serveur répond avec des données de démonstration, ce qui suffit ici.
"""
import os
import random
import string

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
    """Appareil neuf avec un trajet principal (métro) copié de ABC123."""
    src = s.get(f"{API}/devices/ABC123").json()
    home = src["profiles"][src["active_profile"]]
    did = rand_id()
    assert s.post(f"{API}/devices/{did}").status_code == 200
    prof = {k: home[k] for k in ("address", "station", "line", "direction", "both_directions", "walk_auto")}
    prof["widgets"] = None
    prof["extras"] = []
    r = s.put(f"{API}/devices/{did}", json={"profile_key": "home", "profile": prof})
    assert r.status_code == 200, r.text
    return did


PARIS = {"lat": 48.8566, "lon": 2.3522}


# ------------------------------------------------------------------ stations par mode
@pytest.mark.parametrize("mode,expected", [("metro", "metro"), ("rer", "rer"), ("bus", "bus")])
def test_nearby_by_mode(s, mode, expected):
    r = s.get(f"{API}/stations/nearby", params={**PARIS, "mode": mode})
    assert r.status_code == 200, r.text
    data = r.json()
    assert data["mode"] == mode
    assert data["stations"], "au moins une station/gare/arrêt attendu"
    for st in data["stations"]:
        assert st["lines"], st
        assert all(l["mode"] == expected for l in st["lines"]), st["lines"]


def test_nearby_default_is_metro(s):
    assert s.get(f"{API}/stations/nearby", params=PARIS).json()["mode"] == "metro"


def test_nearby_invalid_mode(s):
    assert s.get(f"{API}/stations/nearby", params={**PARIS, "mode": "tram"}).status_code == 422


def test_directions_for_rer_and_bus_lines(s):
    for mode in ("rer", "bus"):
        st = s.get(f"{API}/stations/nearby", params={**PARIS, "mode": mode}).json()["stations"][0]
        line = st["lines"][0]
        r = s.get(f"{API}/stations/directions", params={"station_id": st["id"], "line_id": line["id"]})
        assert r.status_code == 200, r.text
        assert len(r.json()["directions"]) >= 1


# ------------------------------------------------------------------ arrêts supplémentaires + widget transit
def extra_from(s, mode, extra_id, both=False):
    st = s.get(f"{API}/stations/nearby", params={**PARIS, "mode": mode}).json()["stations"][0]
    line = st["lines"][0]
    dirs = s.get(f"{API}/stations/directions", params={"station_id": st["id"], "line_id": line["id"]}).json()["directions"]
    return {"id": extra_id, "station": st, "line": line, "direction": None if both else dirs[0], "both_directions": both}


def test_extras_appear_in_dashboard_and_default_layout(s, dev):
    extras = [extra_from(s, "rer", "x1", both=True), extra_from(s, "bus", "x2")]
    r = s.put(f"{API}/devices/{dev}", json={"profile_key": "home", "profile": {"extras": extras, "widgets": None, "transport_count": 3}})
    assert r.status_code == 200, r.text
    v = s.get(f"{API}/dashboard/{dev}", params={"profile": "home"}).json()
    assert [e["id"] for e in v["transit"]] == ["main", "x1", "x2"]
    assert [e["mode"] for e in v["transit"]][1:] == ["rer", "bus"]
    for e in v["transit"]:
        assert e["state"] in ("ok", "no_service")
        assert e["walk_total"] >= 2
        if e["state"] == "ok":
            assert isinstance(e["minutes"], int) and e["minutes"] >= 0
    # la disposition par défaut devient le tableau « transit » + pied de page
    types = {w["type"]: w for w in v["widgets"]}
    assert "transit" in types and types["transit"]["h"] == 3 and types["transit"]["w"] == 2
    assert len(types["transit"]["data"]["entries"]) == 3
    assert "station" not in types and "clock" in types


def test_transit_in_display_payload(s, dev):
    d = s.get(f"{API}/display/{dev}").json()
    assert d["display_mode"] == "transport"
    w = next(w for w in d["widgets"] if w["type"] == "transit")
    assert len(w["data"]["entries"]) == 3
    assert {"clock", "alarm"} <= set(d)


def test_extras_limit_and_duplicates(s, dev):
    extras = [extra_from(s, "metro", f"y{i}") for i in range(7)]  # plusieurs lignes du même mode : permis
    assert s.put(f"{API}/devices/{dev}", json={"profile_key": "home", "profile": {"extras": extras}}).status_code == 200
    extras = [extra_from(s, "bus", f"y{i}") for i in range(8)]
    assert s.put(f"{API}/devices/{dev}", json={"profile_key": "home", "profile": {"extras": extras}}).status_code == 422
    dup = [extra_from(s, "bus", "same"), extra_from(s, "rer", "same")]
    assert s.put(f"{API}/devices/{dev}", json={"profile_key": "home", "profile": {"extras": dup}}).status_code == 422
    s.put(f"{API}/devices/{dev}", json={"profile_key": "home", "profile": {"extras": []}})


def test_transit_widget_size_rules(s, dev):
    def put(widgets):
        return s.put(f"{API}/devices/{dev}", json={"profile_key": "home", "profile": {"widgets": widgets}})

    ok = [{"id": "t", "type": "transit", "x": 0, "y": 0, "w": 2, "h": 3, "settings": {"count": 2}}]
    assert put(ok).status_code == 200
    tall_next = [{"id": "n", "type": "next", "x": 0, "y": 0, "w": 2, "h": 4, "settings": {}}]  # tout widget s'adapte à sa case
    assert put(tall_next).status_code == 200
    bad_count = [{"id": "t", "type": "transit", "x": 0, "y": 0, "w": 2, "h": 2, "settings": {"count": 9}}]
    assert put(bad_count).status_code == 422
    # le nombre de transports affichés dépend de la case : 1 dans une petite case, 2 dans un bandeau large
    small = [{"id": "t", "type": "transit", "x": 0, "y": 0, "w": 1, "h": 1, "settings": {"count": 3}}]
    assert put(small).status_code == 200
    v = s.get(f"{API}/dashboard/{dev}", params={"profile": "home"}).json()
    assert len(next(w for w in v["widgets"] if w["type"] == "transit")["data"]["entries"]) == 1
    one_row = [{"id": "t", "type": "transit", "x": 0, "y": 0, "w": 2, "h": 1, "settings": {"count": 3}}]
    assert put(one_row).status_code == 200
    v = s.get(f"{API}/dashboard/{dev}", params={"profile": "home"}).json()
    assert len(next(w for w in v["widgets"] if w["type"] == "transit")["data"]["entries"]) <= 2
    column = [{"id": "t", "type": "transit", "x": 0, "y": 0, "w": 1, "h": 4, "settings": {"count": 3}}]  # colonne : 2 au plus, lisibles
    assert put(column).status_code == 200
    v = s.get(f"{API}/dashboard/{dev}", params={"profile": "home"}).json()
    assert 1 <= len(next(w for w in v["widgets"] if w["type"] == "transit")["data"]["entries"]) <= 2  # ici, un seul trajet
    put(None)


def test_remove_extras_restores_classic_layout(s, dev):
    assert s.put(f"{API}/devices/{dev}", json={"profile_key": "home", "profile": {"extras": [], "widgets": None}}).status_code == 200
    v = s.get(f"{API}/dashboard/{dev}", params={"profile": "home"}).json()
    types = [w["type"] for w in v["widgets"]]
    assert types == ["transit", "clock", "weather"] and len(v["transit"]) == 1
    tw = next(w for w in v["widgets"] if w["type"] == "transit")
    assert tw["settings"]["count"] == 1 and tw["data"]["entries"][0]["mode"] == "metro"


def test_rer_as_main_line(s):
    did = rand_id()
    assert s.post(f"{API}/devices/{did}").status_code == 200
    st = s.get(f"{API}/stations/nearby", params={**PARIS, "mode": "rer"}).json()["stations"][0]
    line = st["lines"][0]
    prof = {"station": st, "line": line, "direction": None, "both_directions": True, "walk_auto": 5}
    assert s.put(f"{API}/devices/{did}", json={"profile_key": "home", "profile": prof}).status_code == 200
    v = s.get(f"{API}/dashboard/{did}", params={"profile": "home"}).json()
    assert v["line"]["mode"] == "rer" and v["state"] == "ok"
    assert v["widgets"][0]["type"] in ("transit", "next")  # écran par défaut : « Mes transports »


# ------------------------------------------------------------------ réveil + mode d'affichage
def test_alarm_defaults_and_roundtrip(s):
    did = rand_id()
    d = s.post(f"{API}/devices/{did}").json()
    assert d["display_mode"] == "transport"
    assert d["alarm"] == {"id": "a1", "label": "", "enabled": False, "time": "07:00", "days": [0, 1, 2, 3, 4],
                          "snooze_minutes": 9, "gentle": True, "traffic_advance": 0, "held": False, "once": None,
                          "screen": None, "phone_clock": False}  # 10.0 : écran au réveil, aussi dans l'Horloge
    alarm = {"enabled": True, "time": "06:45", "days": [4, 0, 0, 2], "snooze_minutes": 5}
    r = s.put(f"{API}/devices/{did}", json={"alarm": alarm})
    assert r.status_code == 200, r.text
    assert r.json()["alarm"]["days"] == [0, 2, 4]  # trié, sans doublon
    disp = s.get(f"{API}/display/{did}").json()
    assert disp["alarm"]["enabled"] and disp["alarm"]["time"] == "06:45" and disp["alarm"]["next"]
    assert isinstance(disp["alarm"]["next_in_minutes"], int)


@pytest.mark.parametrize("bad", [
    {"enabled": True, "time": "25:00", "days": [0], "snooze_minutes": 9},
    {"enabled": True, "time": "07:00", "days": [7], "snooze_minutes": 9},
    {"enabled": True, "time": "07:00", "days": [0], "snooze_minutes": 0},
    {"enabled": True, "time": "07:00", "days": [0], "snooze_minutes": 31},
    {"enabled": True, "time": "7h00", "days": [0], "snooze_minutes": 9},
])
def test_alarm_validation(s, bad):
    did = rand_id()
    s.post(f"{API}/devices/{did}")
    assert s.put(f"{API}/devices/{did}", json={"alarm": bad}).status_code == 422


def test_disabled_alarm_has_no_next(s):
    did = rand_id()
    s.post(f"{API}/devices/{did}")
    disp = s.get(f"{API}/display/{did}").json()
    assert disp["alarm"]["enabled"] is False and disp["alarm"]["next"] is None


def test_clock_mode_is_lean_and_works_unconfigured(s):
    did = rand_id()
    s.post(f"{API}/devices/{did}")
    assert s.put(f"{API}/devices/{did}", json={"display_mode": "clock"}).status_code == 200
    d = s.get(f"{API}/display/{did}").json()
    assert d["display_mode"] == "clock" and d["screen_on"] is True
    c = d["clock"]
    assert {"epoch", "utc_offset", "time", "date"} <= set(c)
    assert c["utc_offset"] in (3600, 7200)  # Paris
    assert "widgets" not in d  # aucun appel PRIM / météo en mode horloge


def test_clock_mode_ignores_quiet_hours_but_not_screen_toggle(s, dev):
    assert s.put(f"{API}/devices/{dev}", json={"display_mode": "clock", "profile_key": "home",
                                              "profile": {"quiet_start": "00:00", "quiet_end": "23:59"}}).status_code == 200
    assert s.get(f"{API}/display/{dev}").json()["screen_on"] is True
    s.put(f"{API}/devices/{dev}", json={"profile_key": "home", "profile": {"toggles": {
        "screen": False, "time": True, "weather": True, "departures": True, "walking": True}}})
    assert s.get(f"{API}/display/{dev}").json()["screen_on"] is False
    s.put(f"{API}/devices/{dev}", json={"display_mode": "transport", "profile_key": "home", "profile": {
        "quiet_start": "00:00", "quiet_end": "06:00", "toggles": {
            "screen": True, "time": True, "weather": True, "departures": True, "walking": True}}})


def test_alarm_independent_from_pause(s):
    """Le réveil est renvoyé à l'objet même quand l'écran est éteint (mode pause)."""
    did = rand_id()
    s.post(f"{API}/devices/{did}")
    s.put(f"{API}/devices/{did}", json={"alarm": {"enabled": True, "time": "06:30", "days": [0, 1, 2, 3, 4, 5, 6], "snooze_minutes": 9},
                                        "profile_key": "home", "profile": {"toggles": {
                                            "screen": False, "time": True, "weather": True, "departures": True, "walking": True}}})
    d = s.get(f"{API}/display/{did}").json()
    assert d["screen_on"] is False
    assert d["alarm"]["enabled"] is True and d["alarm"]["time"] == "06:30"


def test_button_changes_mode_on_server(s):
    did = rand_id()
    s.post(f"{API}/devices/{did}")
    r = s.post(f"{API}/device/{did}/mode", json={"display_mode": "clock"})
    assert r.status_code == 200 and r.json()["display_mode"] == "clock"
    assert s.get(f"{API}/devices/{did}").json()["display_mode"] == "clock"
    assert s.post(f"{API}/device/{did}/mode", json={"display_mode": "weird"}).status_code == 422
    assert s.post(f"{API}/device/NOPE99/mode", json={"display_mode": "clock"}).status_code == 404


def test_status_without_battery_keeps_last_level(s):
    did = rand_id()
    s.post(f"{API}/devices/{did}")
    assert s.post(f"{API}/device/{did}/status", json={"battery_level": 80, "wifi_ok": True}).status_code == 200
    r = s.post(f"{API}/device/{did}/status", json={"wifi_ok": True})
    assert r.status_code == 200
    assert r.json()["battery_level"] == 80
    assert s.post(f"{API}/device/{did}/status", json={"battery_level": 101}).status_code == 422


# ------------------------------------------------------------------ firmware
def test_sketch_is_one_self_contained_file(s):
    r = s.get(f"{API}/esp32/sketch/ABC123")
    assert r.status_code == 200
    t = r.text
    for h in ("logic.h", "widgets_minimal.h", "clock_alarm.h", "art_1900.h"):
        assert f'#include "{h}"' not in t, h
    for marker in ("secondsToNextRing", "void drawTransit", "void ringAlarm", "BOARD_FIREBEETLE"):
        assert marker in t, marker
    assert "{{PAIRING_CODE}}" not in t and "{{API_BASE}}" not in t
