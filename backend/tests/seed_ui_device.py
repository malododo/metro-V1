"""Helper: create/configure a UI test device (TUIQA2) at Châtelet for Playwright tests."""
import os
import sys

import requests

API = os.environ.get("EXPO_BACKEND_URL").rstrip("/") + "/api"
DID = sys.argv[1] if len(sys.argv) > 1 else "TUIQA2"
s = requests.Session()
st = s.get(f"{API}/stations/nearby", params={"lat": 48.8606, "lon": 2.3470}, timeout=30).json()["stations"][0]
line = next((l for l in st["lines"] if l["code"] == "1"), st["lines"][0])
s.post(f"{API}/devices/{DID}")
prof = {"station": {k: st[k] for k in ("id", "name", "lat", "lon", "distance_m", "lines")}, "line": line,
        "both_directions": True, "direction": None, "walk_auto": 3, "margin": 1, "timezone": "Europe/Paris",
        "weather_mode": "now", "departures_count": 2,
        "address": {"label": "TEST 12 rue de Rivoli", "city": "Paris", "lat": 48.8606, "lon": 2.3470}}
r = s.put(f"{API}/devices/{DID}", json={"profile_key": "home", "profile": prof})
print(r.status_code, st["name"], line["code"])
d = s.get(f"{API}/dashboard/{DID}").json()
print({k: d.get(k) for k in ("state", "next_minutes", "leave_in_minutes", "walk", "following")})
