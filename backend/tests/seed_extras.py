"""V11 : deux lignes de plus (en réserve) sur l'appareil de démonstration, pour essayer la page Transport (glisser une ligne
d'un groupe à l'autre). Usage : EXPO_BACKEND_URL=… python seed_extras.py CAPT01"""
import os
import sys

import requests

API = os.environ["EXPO_BACKEND_URL"].rstrip("/") + "/api"
DID = sys.argv[1] if len(sys.argv) > 1 else "CAPT01"
d = requests.get(f"{API}/devices/{DID}", timeout=30).json()
prof = (d.get("profiles") or {}).get("home") or {}
st = prof["station"]
extras = []
for lat, lon, tag in ((48.8738, 2.2950, "etoile"), (48.8443, 2.3740, "lyon")):
    s = requests.get(f"{API}/stations/nearby", params={"lat": lat, "lon": lon}, timeout=30).json()["stations"][0]
    ln = s["lines"][0]
    extras.append({"id": f"x-{tag}", "station": {k: s[k] for k in ("id", "name", "lat", "lon", "distance_m", "lines")},
                   "line": ln, "both_directions": True, "visible": False})
prof["extras"] = extras
prof["transport_count"] = 1
r = requests.put(f"{API}/devices/{DID}", json={"profile_key": "home", "profile": prof}, timeout=30)
print(r.status_code, [x["station"]["name"] for x in extras], r.text[:200] if r.status_code >= 300 else "")
