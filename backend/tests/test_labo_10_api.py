"""10.0 (Labo), sur le serveur lancé (EXPO_BACKEND_URL) : « Partager mon trajet » — le lien montre le trajet en cours,
puis s'éteint quand le trajet est remplacé ou arrêté."""
import os
import time

import requests

BASE = os.environ.get("EXPO_BACKEND_URL", "http://localhost:8001").rstrip("/")
API = f"{BASE}/api"
DID = "ABC123"  # appareil de référence (tests/seed_ui_device.py)


def _trip(now: int) -> dict:
    return {"from_name": "Domicile", "to": "Travail", "dep": "8:42", "arr": "9:08", "dep_ts": now - 60, "arr_ts": now + 1500,
            "legs": [{"code": "12", "color": "#007852", "text_color": "#FFFFFF", "mode": "metro", "from": "Abbesses", "to": "Pasteur",
                      "dep_ts": now - 30, "arr_ts": now + 900}]}


def test_share_trip_link_lives_until_trip_changes():
    s = requests.Session()
    now = int(time.time())
    s.delete(f"{API}/devices/{DID}/trip")
    assert s.post(f"{API}/devices/{DID}/trip/share", json={"name": "Malo"}).status_code == 404  # pas de trajet
    assert s.put(f"{API}/devices/{DID}/trip", json=_trip(now)).status_code == 200
    r = s.post(f"{API}/devices/{DID}/trip/share", json={"name": "Malo"})
    assert r.status_code == 200
    url = r.json()["url"]
    token = url.rsplit("/", 1)[-1]
    assert r.json()["until"] == now + 1500 and len(token) >= 8
    # le même trajet garde le même lien
    assert s.post(f"{API}/devices/{DID}/trip/share", json={}).json()["url"] == url
    page = s.get(f"{BASE}/t/{token}")
    assert page.status_code == 200 and "Malo est en route" in page.text and "Pasteur" in page.text
    assert page.headers.get("cache-control") == "no-store"
    # un nouveau trajet : l'ancien lien s'éteint
    assert s.put(f"{API}/devices/{DID}/trip", json=_trip(now)).status_code == 200
    assert s.get(f"{BASE}/t/{token}").status_code == 410
    # arrêté : plus rien à partager
    token2 = s.post(f"{API}/devices/{DID}/trip/share", json={}).json()["url"].rsplit("/", 1)[-1]
    assert token2 != token
    s.delete(f"{API}/devices/{DID}/trip")
    assert s.get(f"{BASE}/t/{token2}").status_code == 410
    assert s.get(f"{BASE}/t/inconnu").status_code == 410
