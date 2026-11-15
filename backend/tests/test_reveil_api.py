"""Réveils 10.0 — l'API (serveur lancé, EXPO_BACKEND_URL), comme les autres tests d'API.

Ce qui est vérifié : suivre le réveil du téléphone ne met plus les réveils de l'appli en attente (appli 10.0), et
plus jamais deux fois ; le doublon « même heure qu'un réveil de Quai d'heure » est écarté ; l'heure du réveil
« Téléphone » n'est pas écrasée par une liste ancienne de l'appli ; « reçu par l'objet » ; les nouveaux champs
(écran au réveil, aussi dans l'Horloge) ; ce que l'objet reçoit reste lisible par l'ancien programme.
"""
import os
import random
import string
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

import pytest
import requests

BASE = os.environ.get("EXPO_BACKEND_URL")
pytestmark = pytest.mark.skipif(not BASE, reason="serveur non lancé (EXPO_BACKEND_URL)")
API = f"{(BASE or '').rstrip('/')}/api"
PARIS = ZoneInfo("Europe/Paris")


def rand_id():
    return "R" + "".join(random.choices(string.ascii_uppercase + string.digits, k=5))


@pytest.fixture(scope="module")
def s():
    ses = requests.Session()
    ses.headers.update({"Content-Type": "application/json"})
    return ses


def new_dev(s, alarms):
    did = rand_id()
    assert s.post(f"{API}/devices/{did}").status_code == 200
    assert s.put(f"{API}/devices/{did}", json={"alarms": alarms}).status_code == 200
    return did


def tomorrow_at(h, m):
    d = datetime.now(PARIS) + timedelta(days=1)
    return d.replace(hour=h, minute=m, second=0, microsecond=0)


def test_new_fields_roundtrip(s):
    did = new_dev(s, [{"id": "a1", "enabled": True, "time": "07:00", "days": [0, 1, 2, 3, 4, 5, 6], "snooze_minutes": 9,
                       "traffic_advance": 10, "screen": "transport", "phone_clock": True}])
    d = s.get(f"{API}/devices/{did}").json()
    assert d["alarms"][0]["screen"] == "transport" and d["alarms"][0]["phone_clock"] is True
    assert s.put(f"{API}/devices/{did}", json={"alarms": [{**d["alarms"][0], "screen": "salon"}]}).status_code == 422
    disp = s.get(f"{API}/display/{did}").json()
    a = disp["alarms"][0]
    # l'ancien programme lit time, days, enabled, snooze_minutes, gentle, adjusted : tout est là, comme avant
    assert a["time"] == "07:00" and a["enabled"] and a["days"] == [0, 1, 2, 3, 4, 5, 6] and "adjusted" in a
    assert a["effective"] == "7:00"
    assert disp["clock"]["dst"] == "eu"


def test_follow_keeps_app_alarms(s):
    did = new_dev(s, [{"id": "a1", "enabled": True, "time": "06:30", "days": [0, 1, 2, 3, 4, 5, 6], "snooze_minutes": 9}])
    at = tomorrow_at(7, 15)
    r = s.post(f"{API}/devices/{did}/phone_alarm", json={"follow": True, "keep_others": True, "at": int(at.timestamp() * 1000), "by": "app"})
    assert r.status_code == 200, r.text
    al = {a["id"]: a for a in r.json()["alarms"]}
    assert al["a1"]["enabled"] and not al["a1"]["held"]      # 10.0 : le réveil de l'appli reste allumé
    assert al["telephone"]["enabled"] and al["telephone"]["time"] == "07:15"
    assert r.json()["phone_alarm"]["by"] == "app"


def test_old_app_holds_only_once(s):
    did = new_dev(s, [{"id": "a1", "enabled": True, "time": "06:30", "days": [0, 1, 2, 3, 4], "snooze_minutes": 9}])
    r = s.post(f"{API}/devices/{did}/phone_alarm", json={"follow": True, "at": None})
    assert {a["id"]: a for a in r.json()["alarms"]}["a1"]["held"]  # appli d'avant la 10.0 : comme avant
    alarms = [{**a, "enabled": True} for a in r.json()["alarms"]]   # rallumé à la main
    assert s.put(f"{API}/devices/{did}", json={"alarms": alarms}).status_code == 200
    r = s.post(f"{API}/devices/{did}/phone_alarm", json={"follow": True, "at": None})
    assert {a["id"]: a for a in r.json()["alarms"]}["a1"]["enabled"]  # plus éteint une deuxième fois


def test_same_time_is_not_doubled(s):
    did = new_dev(s, [{"id": "a1", "enabled": True, "time": "07:00", "days": [0, 1, 2, 3, 4, 5, 6], "snooze_minutes": 9, "phone_clock": True}])
    at = tomorrow_at(7, 0)
    r = s.post(f"{API}/devices/{did}/phone_alarm", json={"follow": True, "keep_others": True, "at": int(at.timestamp() * 1000)}).json()
    assert r["phone_alarm"]["same"] == "a1"
    assert not any(a["id"] == "telephone" and a["enabled"] for a in r["alarms"])


def test_full_list_is_reported(s):
    four = [{"id": f"a{i}", "enabled": False, "time": f"0{i}:00", "days": [0], "snooze_minutes": 9} for i in range(1, 5)]
    did = new_dev(s, four)
    at = tomorrow_at(7, 10)
    r = s.post(f"{API}/devices/{did}/phone_alarm", json={"follow": True, "keep_others": True, "at": int(at.timestamp() * 1000)}).json()
    assert r["phone_alarm"]["full"] is True


def test_stale_list_does_not_move_phone_alarm(s):
    did = new_dev(s, [{"id": "a1", "enabled": True, "time": "06:30", "days": [0], "snooze_minutes": 9}])
    first = tomorrow_at(7, 15)
    r = s.post(f"{API}/devices/{did}/phone_alarm", json={"follow": True, "keep_others": True, "at": int(first.timestamp() * 1000)}).json()
    stale = r["alarms"]
    later = tomorrow_at(8, 5)
    s.post(f"{API}/devices/{did}/phone_alarm", json={"at": int(later.timestamp() * 1000)})  # le téléphone a changé d'heure
    stale = [{**a, "snooze_minutes": 5} if a["id"] == "telephone" else a for a in stale]
    d = s.put(f"{API}/devices/{did}", json={"alarms": stale, "alarm": stale[0]}).json()  # liste chargée avant
    ph = next(a for a in d["alarms"] if a["id"] == "telephone")
    assert ph["time"] == "08:05" and ph["snooze_minutes"] == 5


def test_received_by_device(s):
    did = new_dev(s, [{"id": "a1", "enabled": True, "time": "06:30", "days": [0], "snooze_minutes": 9}])
    assert s.get(f"{API}/devices/{did}").json()["alarm_sync"]["received"] is False
    assert s.post(f"{API}/device/{did}/sync", json={"wifi_ok": True, "firmware": 23}).status_code == 200
    st = s.get(f"{API}/devices/{did}").json()["alarm_sync"]
    assert st["received"] is True and st["firmware"] == 23 and st["seen_at"]
    s.put(f"{API}/devices/{did}", json={"alarms": [{"id": "a1", "enabled": True, "time": "06:45", "days": [0], "snooze_minutes": 9}]})
    assert s.get(f"{API}/devices/{did}").json()["alarm_sync"]["received"] is False  # pas encore relu par l'objet
