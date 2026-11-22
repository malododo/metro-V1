"""10.0 (easter eggs), sur le serveur lancé (EXPO_BACKEND_URL) : 7 touchers sur la version → l'objet (programme 29 et
plus) reçoit le tableau à palettes pendant une minute ; un objet plus ancien ne reçoit rien ; le compteur de passages
avance à chaque lecture."""
import os

import requests

BASE = os.environ.get("EXPO_BACKEND_URL", "http://localhost:8001").rstrip("/")
API = f"{BASE}/api"
DID = "ABC123"  # appareil de référence (tests/seed_ui_device.py)


def _restore_firmware(s, fw):
    # les autres tests lisent cet appareil : il retrouve son programme d'avant
    if fw is not None:
        s.post(f"{API}/device/{DID}/sync", json={"wifi_ok": True, "firmware": fw})


def test_flap_board_for_new_firmware_only():
    s = requests.Session()
    fw = s.get(f"{API}/devices/{DID}").json().get("firmware_version")
    try:
        _flap(s)
    finally:
        _restore_firmware(s, fw)


def _flap(s):
    r = s.post(f"{API}/devices/{DID}/easter", json={"kind": "flap"})
    assert r.status_code == 200 and r.json()["until"] > 0
    old = s.post(f"{API}/device/{DID}/sync", json={"wifi_ok": True, "firmware": 28}).json()
    assert "easter" not in old  # le programme 28 ne sait pas dessiner le tableau : rien ne change pour lui
    new = s.post(f"{API}/device/{DID}/sync", json={"wifi_ok": True, "firmware": 29}).json()
    flap = new.get("easter")
    assert flap and flap["kind"] == "flap" and isinstance(flap["rows"], list)
    for code, dest, mins in flap["rows"]:  # trois cases pour la ligne, treize pour la destination, deux pour les minutes
        assert len(code) <= 3 and len(dest) <= 13 and len(mins) <= 2
    assert s.post(f"{API}/devices/{DID}/easter", json={"kind": "autre"}).status_code == 422


def test_sync_counter_moves():
    s = requests.Session()
    a = s.get(f"{API}/devices/{DID}").json().get("syncs", 0)
    s.post(f"{API}/device/{DID}/sync", json={"wifi_ok": True})
    b = s.get(f"{API}/devices/{DID}").json().get("syncs", 0)
    assert b == a + 1
