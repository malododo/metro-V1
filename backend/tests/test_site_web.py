"""Le site web : les routes /api/site/… sur un serveur lancé (données de démonstration, sans clé PRIM).
Lancer :  EXPO_BACKEND_URL=http://localhost:8001 python -m pytest -q tests/test_site_web.py   (depuis backend/)"""
import os

import requests

BASE = os.environ.get("EXPO_BACKEND_URL", "http://localhost:8001").rstrip("/") + "/api"


def _station():
    r = requests.get(f"{BASE}/stations/search", params={"q": "nation"}, timeout=30)
    assert r.status_code == 200
    sts = r.json()["stations"]
    assert sts, "la recherche de démonstration ne trouve rien"
    return sts[0]


def test_station_board():
    st = _station()
    r = requests.get(f"{BASE}/site/station", params={"id": st["id"], "name": st["name"]}, timeout=60)
    assert r.status_code == 200, r.text
    b = r.json()
    assert b["station"]["name"] and isinstance(b["lines"], list) and "alerts" in b and b["time"]
    for e in b["lines"]:
        assert "line" in e and (e["directions"] is None or isinstance(e["directions"], list))
    # la même station est gardée et partagée : la deuxième réponse est identique
    assert requests.get(f"{BASE}/site/station", params={"id": st["id"]}, timeout=30).json()["at"] == b["at"]


def test_line_and_last():
    st = _station()
    b = requests.get(f"{BASE}/site/station", params={"id": st["id"]}, timeout=60).json()
    if not b["lines"]:
        return
    lid = b["lines"][0]["line"]["id"]
    r = requests.get(f"{BASE}/site/line", params={"station_id": st["id"], "line_id": lid}, timeout=60)
    assert r.status_code == 200 and "directions" in r.json()
    r = requests.get(f"{BASE}/site/last", params={"station_id": st["id"], "line_id": lid}, timeout=60)
    assert r.status_code == 200 and isinstance(r.json()["directions"], list)
    assert requests.get(f"{BASE}/site/line", params={"station_id": st["id"], "line_id": "nope"}, timeout=60).status_code == 404


def test_chez_needs_account_and_hides_unknown_pages():
    assert requests.get(f"{BASE}/site/chez", timeout=30).status_code == 401
    assert requests.get(f"{BASE}/site/chez/inconnu-0000", timeout=30).status_code == 404
    r = requests.post(f"{BASE}/site/chez/inconnu-0000/mot", json={"text": "Coucou"}, timeout=30)
    assert r.status_code == 404
