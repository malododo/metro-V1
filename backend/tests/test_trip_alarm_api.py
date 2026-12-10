"""V13 (point 32) — le réveil de trajet par l'API (serveur lancé, données de démonstration sans clé PRIM).

Vérifié : « Demain matin » (/trip_plan : réveil, départ, arrivée, arrivée sûre), un réveil qui porte un trajet
s'enregistre et revient tel quel, et /journey ajoute « safe » à chaque trajet (sans verdict tant que rien n'est relevé).
"""
import os
import random
import string
from datetime import date, timedelta

import pytest
import requests

API = f"{os.environ.get('EXPO_BACKEND_URL', 'http://localhost:8001').rstrip('/')}/api"


@pytest.fixture(scope="module")
def s():
    ses = requests.Session()
    ses.headers.update({"Content-Type": "application/json"})
    return ses


@pytest.fixture(scope="module")
def dev(s):
    did = "T" + "".join(random.choices(string.ascii_uppercase + string.digits, k=5))
    assert s.post(f"{API}/devices/{did}").status_code in (200, 201)
    return did


TOMORROW = (date.today() + timedelta(days=1)).isoformat()


def test_trip_plan_preview(s):
    r = s.get(f"{API}/trip_plan", params={"from_id": "stop_area:IDFM:71370", "to_id": "stop_area:IDFM:71139", "from_name": "Abbesses",
                                          "to_name": "Travail", "arrive_by": "09:00", "day": TOMORROW, "prep": 45})
    assert r.status_code == 200, r.text
    d = r.json()
    p = d["plan"]
    assert p and p["ring_hm"] and p["dep"] and p["arr"] and p["safe_by"]
    h, m = map(int, p["arr"].split(":"))
    assert h * 60 + m <= 9 * 60  # le trajet arrive avant l'heure demandée
    dh, dm = map(int, p["dep"].split(":"))
    rh, rm = map(int, p["ring_hm"].split(":"))
    assert (dh * 60 + dm) - (rh * 60 + rm) == 45  # le réveil : départ − préparation
    assert p["advance"] == 0


def test_trip_plan_rejects_bad_time(s):
    r = s.get(f"{API}/trip_plan", params={"from_id": "a", "to_id": "b", "arrive_by": "9h", "day": TOMORROW})
    assert r.status_code == 422


def test_alarm_with_trip_roundtrip(s, dev):
    trip = {"from_id": "stop_area:IDFM:71370", "from_name": "Abbesses", "to_id": "stop_area:IDFM:71139", "to_name": "Travail",
            "arrive_by": "09:00", "prep": 45, "max_advance": 20, "on_object": True, "who": ""}
    al = [{"id": "trip1", "label": "Travail", "enabled": True, "time": "07:24", "days": [0, 1, 2, 3, 4], "snooze_minutes": 9,
           "gentle": True, "traffic_advance": 20, "trip": trip}]
    r = s.put(f"{API}/devices/{dev}", json={"alarms": al})
    assert r.status_code == 200, r.text
    got = s.get(f"{API}/devices/{dev}").json()["alarms"][0]
    assert got["trip"]["to_name"] == "Travail" and got["trip"]["prep"] == 45
    bad = [{**al[0], "trip": {**trip, "prep": 1}}]
    assert s.put(f"{API}/devices/{dev}", json={"alarms": bad}).status_code == 422


def test_journey_has_safety(s):
    r = s.get(f"{API}/journey", params={"from_id": "stop_area:IDFM:71370", "to_id": "stop_area:IDFM:71139"})
    assert r.status_code == 200
    for j in r.json()["journeys"]:
        assert "safe" in j and j["safe"]["verdict"] is None  # rien de relevé en essai


def test_home_trip_and_house(s, dev):
    import time
    now = int(time.time())
    body = {"from_name": "Lycée", "to": "Maison", "dep": "17:31", "arr": "17:52", "dep_ts": now - 600, "arr_ts": now + 900, "who": "Léa",
            "legs": [{"code": "2", "mode": "metro", "from": "Barbès", "to": "Pigalle", "dep_ts": now - 300, "arr_ts": now + 300,
                      "stops": [{"name": "Barbès", "ts": now - 300}, {"name": "Anvers", "ts": now - 60}, {"name": "Pigalle", "ts": now + 300}]}]}
    r = s.put(f"{API}/devices/{dev}/home_trip", json=body)
    assert r.status_code == 200, r.text
    v = r.json()["view"]
    assert v["kind"] == "incoming" and v["who"] == "Léa" and v["between"] == ["Anvers", "Pigalle"]
    assert s.put(f"{API}/devices/{dev}", json={"house": {"morning": True, "start": "07:00", "end": "09:00", "incoming": True, "beep": False}}).status_code == 200
    assert s.get(f"{API}/devices/{dev}").json()["house"]["incoming"] is True
    assert s.delete(f"{API}/devices/{dev}/home_trip", params={"who": "Léa"}).status_code == 200


def test_trip_panel_flag(s, dev):
    import time
    now = int(time.time())
    body = {"from_name": "Maison", "to": "École", "dep": "21:26", "arr": "21:53", "dep_ts": now + 300, "arr_ts": now + 1800,
            "panel": True, "safe_by_ts": now + 2100, "verdict": "sur", "next_dep_ts": now + 600, "next_arr_ts": now + 2100, "next_ok": True,
            "legs": [{"code": "12", "mode": "metro", "from": "Abbesses", "dep_ts": now + 480, "arr_ts": now + 1500}]}
    assert s.put(f"{API}/devices/{dev}/trip", json=body).status_code == 200
    assert s.delete(f"{API}/devices/{dev}/trip").status_code == 200
