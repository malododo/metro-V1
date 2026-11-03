"""Itération 8 : widgets par arrêt, Vélib', réveils multiples (+ avance si trafic perturbé), écran selon l'heure,
message, autonomie, partage. Comme les autres tests : serveur lancé (EXPO_BACKEND_URL), données de démo sans clé PRIM."""
import os
import random
import string

import pytest
import requests

API = f"{os.environ.get('EXPO_BACKEND_URL').rstrip('/')}/api"
PARIS = {"lat": 48.8566, "lon": 2.3522}


def rand_id():
    return "T" + "".join(random.choices(string.ascii_uppercase + string.digits, k=5))


@pytest.fixture(scope="module")
def s():
    ses = requests.Session()
    ses.headers.update({"Content-Type": "application/json"})
    return ses


def stop(s, mode, sid):
    st = s.get(f"{API}/stations/nearby", params={**PARIS, "mode": mode}).json()["stations"][0]
    st = {k: st[k] for k in ("id", "name", "lat", "lon", "distance_m", "lines")}
    return {"id": sid, "station": st, "line": st["lines"][0], "direction": None, "both_directions": True}


@pytest.fixture(scope="module")
def dev(s):
    did = rand_id()
    s.post(f"{API}/devices/{did}")
    m = stop(s, "metro", "main")
    prof = {"station": m["station"], "line": m["line"], "direction": None, "both_directions": True, "walk_auto": 4,
            "address": {"label": "T", "city": "Paris", **PARIS}, "extras": [stop(s, "rer", "x1"), stop(s, "bus", "x2")]}
    assert s.put(f"{API}/devices/{did}", json={"profile_key": "home", "profile": prof}).status_code == 200
    return did


W = lambda i, t, x, y, w=1, h=1, **st: {"id": i, "type": t, "x": x, "y": y, "w": w, "h": h, "settings": st}


def test_widget_follows_chosen_stop(s, dev):
    ws = [W("n1", "next", 0, 0, 1, 2, stop="x1"), W("n2", "next", 1, 0, 1, 2, stop="x2"), W("st", "station", 0, 2, 2, 1, stop="x1")]
    assert s.put(f"{API}/devices/{dev}", json={"profile_key": "home", "profile": {"widgets": ws}}).status_code == 200
    by = {w["id"]: w for w in s.get(f"{API}/dashboard/{dev}", params={"profile": "home"}).json()["widgets"]}
    assert by["n1"]["data"]["mode"] == "rer" and by["n2"]["data"]["mode"] == "bus" and by["st"]["data"]["stop"] == "x1"
    s.put(f"{API}/devices/{dev}", json={"profile_key": "home", "profile": {"widgets": None}})


def test_invalid_stop_setting(s, dev):
    r = s.put(f"{API}/devices/{dev}", json={"profile_key": "home", "profile": {"widgets": [W("n", "next", 0, 0, stop=5)]}})
    assert r.status_code == 422


def test_velib_nearby_and_widget(s, dev):
    v = s.get(f"{API}/velib/nearby", params=PARIS).json()
    assert len(v["stations"]) == 3 and {"mechanical", "ebike", "docks", "distance_m"} <= set(v["stations"][0])
    sid = v["stations"][0]["id"]
    assert s.put(f"{API}/devices/{dev}", json={"profile_key": "home", "profile": {"widgets": [W("v", "velib", 0, 0, 2, 1, station_id=sid)]}}).status_code == 200
    w = s.get(f"{API}/dashboard/{dev}", params={"profile": "home"}).json()["widgets"][0]
    assert w["type"] == "velib" and w["data"]["station"]["id"] == sid
    s.put(f"{API}/devices/{dev}", json={"profile_key": "home", "profile": {"widgets": None}})


def test_several_alarms(s, dev):
    al = [{"id": "sem", "label": "Semaine", "enabled": True, "time": "06:45", "days": [0, 1, 2, 3, 4], "traffic_advance": 15},
          {"id": "we", "label": "Week-end", "enabled": True, "time": "09:30", "days": [5, 6]}]
    d = s.put(f"{API}/devices/{dev}", json={"alarms": al}).json()
    assert [a["id"] for a in d["alarms"]] == ["sem", "we"]
    disp = s.get(f"{API}/display/{dev}").json()
    assert len(disp["alarms"]) == 2 and disp["alarm"]["next"]
    assert s.put(f"{API}/devices/{dev}", json={"alarms": al * 3}).status_code == 422
    assert s.put(f"{API}/devices/{dev}", json={"alarms": [al[0], al[0]]}).status_code == 422
    assert s.put(f"{API}/devices/{dev}", json={"alarms": [{**al[0], "traffic_advance": 90}]}).status_code == 422


def test_screen_schedule_and_manual_priority(s, dev):
    sch = {"enabled": True, "start": "00:00", "end": "23:59", "days": [0, 1, 2, 3, 4, 5, 6]}
    assert s.put(f"{API}/devices/{dev}", json={"screen_schedule": sch}).status_code == 200
    d = s.get(f"{API}/display/{dev}").json()
    assert d["display_mode"] == "transport" and d["next_switch"]
    d = s.post(f"{API}/device/{dev}/sync", json={"display_mode": "clock", "clock_style": "analog"}).json()
    assert d["display_mode"] == "clock"
    assert s.get(f"{API}/devices/{dev}").json()["screen_override_until"]
    s.put(f"{API}/devices/{dev}", json={"screen_schedule": {**sch, "enabled": False}, "display_mode": "transport"})


def test_message(s, dev):
    assert s.put(f"{API}/devices/{dev}", json={"message_text": "Pense au pain", "message_minutes": 60, "message_sender": "Malo"}).status_code == 200
    m = s.get(f"{API}/display/{dev}").json()["message"]
    assert m["text"] == "Pense au pain" and m["sender"] == "Malo" and m["minutes_left"] in (59, 60)
    s.put(f"{API}/devices/{dev}", json={"message_text": ""})
    assert s.get(f"{API}/display/{dev}").json()["message"] is None
    assert s.put(f"{API}/devices/{dev}", json={"message_text": "x" * 81}).status_code == 422


def test_battery_estimate_shape(s, dev):
    s.post(f"{API}/device/{dev}/sync", json={"battery_level": 70})
    d = s.get(f"{API}/devices/{dev}").json()
    assert "battery_log" not in d and set(d["battery_estimate"]) == {"hours_left", "days_left", "per_day", "charging"}


def test_family_members(s, dev):
    s.post(f"{API}/devices/{dev}/members", json={"name": "Malo"})
    d = s.post(f"{API}/devices/{dev}/members", json={"name": "Léa"}).json()
    assert [m["name"] for m in d["members"]] == ["Malo", "Léa"]
    d = s.delete(f"{API}/devices/{dev}/members/Malo").json()
    assert [m["name"] for m in d["members"]] == ["Léa"]
    assert s.post(f"{API}/devices/NOPE99/members", json={"name": "x"}).status_code == 404
