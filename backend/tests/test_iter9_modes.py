"""Itération 9 : mode Transport (1, 2 ou 3 transports) et mode Horloge (styles + personnalisation, fond noir).
Comme les autres tests : serveur lancé (EXPO_BACKEND_URL), données de démo sans clé PRIM."""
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
            "address": {"label": "T", "city": "Paris", **PARIS}, "extras": [stop(s, "rer", "x1"), stop(s, "bus", "x2")],
            "transport_count": 1, "widgets": None}
    assert s.put(f"{API}/devices/{did}", json={"profile_key": "home", "profile": prof}).status_code == 200
    return did


@pytest.mark.parametrize("n,order,want", [(1, ["x1", "main", "x2"], ["x1"]), (2, ["x2", "main", "x1"], ["x2", "main"]),
                                          (3, [], ["main", "x1", "x2"])])
def test_transport_count(s, dev, n, order, want):
    assert s.put(f"{API}/devices/{dev}", json={"profile_key": "home", "profile": {"transport_count": n, "stop_order": order}}).status_code == 200
    v = s.get(f"{API}/dashboard/{dev}", params={"profile": "home"}).json()
    tw = v["widgets"][0]
    assert tw["type"] == "transit" and tw["settings"]["count"] == n
    assert [e["id"] for e in tw["data"]["entries"]] == want


def test_transport_count_validation(s, dev):
    assert s.put(f"{API}/devices/{dev}", json={"profile_key": "home", "profile": {"transport_count": 0}}).status_code == 422


def test_clock_options_and_words_style(s, dev):
    o = {"dark": True, "show_date": False, "show_weather": True, "show_alarm": False, "ticks": "hours", "numerals": "quarters",
         "digits": "thin", "leading_zero": False}
    assert s.put(f"{API}/devices/{dev}", json={"display_mode": "clock", "clock_style": "words", "clock_options": o}).status_code == 200
    d = s.get(f"{API}/display/{dev}").json()
    assert d["clock_style"] == "words" and {k: d["clock_options"][k] for k in o} == o and d["dark"] is True
    assert s.put(f"{API}/devices/{dev}", json={"clock_options": {**o, "ticks": "x"}}).status_code == 422
    s.put(f"{API}/devices/{dev}", json={"display_mode": "transport"})


def test_transport_dark(s, dev):
    assert s.put(f"{API}/devices/{dev}", json={"transport_dark": True}).status_code == 200
    d = s.get(f"{API}/display/{dev}").json()
    assert d["display_mode"] == "transport" and d["dark"] is True
    s.put(f"{API}/devices/{dev}", json={"transport_dark": False})


@pytest.mark.parametrize("style", ["grid", "calendar", "classic"])
def test_new_clock_styles(s, dev, style):
    assert s.put(f"{API}/devices/{dev}", json={"display_mode": "clock", "clock_style": style}).status_code == 200
    assert s.get(f"{API}/display/{dev}").json()["clock_style"] == style
    s.put(f"{API}/devices/{dev}", json={"display_mode": "transport", "clock_style": "digital"})


def test_screen_corners_and_refresh(s, dev):
    assert s.put(f"{API}/devices/{dev}", json={"screen_corners": "round", "refresh_minutes": 5}).status_code == 200
    d = s.get(f"{API}/display/{dev}").json()
    assert d["screen"] == {"corners": 44, "refresh": 300, "clean": 60}
    assert s.put(f"{API}/devices/{dev}", json={"refresh_minutes": 3}).status_code == 422
    s.put(f"{API}/devices/{dev}", json={"screen_corners": "soft", "refresh_minutes": 1})
