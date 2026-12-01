"""V11 : enquête ponctuelle sur le serveur (lancée par diagnostic.yml, partie « enquete ») : temps de réponse des adresses
que l'appli appelle le plus, le funiculaire de Montmartre, la fiche d'une station, Marseille sur la carte. Aucun secret."""
import json
import os
import time
import urllib.request

B = os.environ["B"].rstrip("/") + "/api"


def get(path, data=None, timeout=40):
    t0 = time.time()
    try:
        req = urllib.request.Request(B + path, data=json.dumps(data).encode() if data is not None else None,
                                     headers={"Content-Type": "application/json", "Accept-Encoding": "identity"})
        with urllib.request.urlopen(req, timeout=timeout) as r:
            body = r.read()
        dt = time.time() - t0
        print(f"{dt:6.2f} s  {len(body):8d} o  {path[:110]}")
        return json.loads(body)
    except Exception as e:  # noqa: BLE001
        print(f"{time.time() - t0:6.2f} s  ÉCHEC {path[:110]} : {str(e)[:160]}")
        return None


print("=== Temps de réponse")
for p in ["/status", "/map/networks", "/map/network?lat=43.30&lon=5.37", "/map/network?lat=45.76&lon=4.84",
          "/map/network?lat=48.86&lon=2.35", "/around?lat=48.8822&lon=2.3375", "/stations/search?q=pigalle&lat=48.882&lon=2.337",
          "/map/stops/region?lat=48.86&lon=2.35", "/stations/nearby?lat=48.8846&lon=2.3382&mode=metro"]:
    get(p)
    get(p)

print("=== V12 : tuiles de la carte, État du serveur (Labo)")
import math
def tile(lat, lon, z):
    n = 2 ** z
    return z, int((lon + 180) / 360 * n), int((1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2 * n)
get("/map/tiles.json")
for lat, lon, z in [(48.86, 2.35, 12), (48.86, 2.35, 14), (43.30, 5.37, 12), (45.76, 4.84, 13), (48.86, 2.35, 8)]:
    zz, x, y = tile(lat, lon, z)
    try:
        t0 = time.time()
        with urllib.request.urlopen(urllib.request.Request(B + f"/map/tiles/{zz}/{x}/{y}.pbf", headers={"Accept-Encoding": "gzip"}), timeout=20) as r:
            body = r.read()
            print(f"{time.time() - t0:6.2f} s  {len(body):8d} o  tuile {zz}/{x}/{y} ({r.status}, {r.headers.get('Content-Encoding')})")
    except Exception as e:  # noqa: BLE001
        print("tuile", zz, x, y, "ÉCHEC", e)
print(json.dumps(get("/labo/serveur"), ensure_ascii=False)[:900])

print("=== Marseille : contenu du réseau de la carte")
d = get("/map/network?lat=43.30&lon=5.37", timeout=90)
if d:
    fs = d.get("features") or []
    kinds = {}
    for f in fs:
        k = (f.get("properties") or {}).get("kind")
        m = (f.get("properties") or {}).get("mode")
        kinds[f"{k}:{m}"] = kinds.get(f"{k}:{m}", 0) + 1
    print("networks", d.get("networks"), "loading", d.get("loading"), "bbox", d.get("bbox"), kinds)
nets = get("/map/networks")
if nets:
    for n in nets.get("networks", []):
        if n["id"] in ("marseille", "lyon", "idf"):
            print(n)

print("=== Funiculaire de Montmartre")
s = get("/stations/search?q=funiculaire&lat=48.885&lon=2.343")
for st in (s or {}).get("stations", [])[:4]:
    print(" station", st.get("id"), st.get("name"), [(l.get("id"), l.get("code"), l.get("mode")) for l in st.get("lines", [])])
for ln in (s or {}).get("lines", [])[:3]:
    print(" ligne", ln)
sts = (s or {}).get("stations", [])
if sts:
    st = sts[0]
    full = get(f"/stations/lines?station_id={st['id']}&lat={st['lat']}&lon={st['lon']}&name=" + urllib.request.quote(st["name"]))
    if full:
        S = full.get("station") or {}
        print(" lignes", [(l.get("id"), l.get("code"), l.get("mode")) for l in S.get("lines", [])])
        nx = get("/stop/next", data=S, timeout=60)
        print(" stop/next", json.dumps(nx, ensure_ascii=False)[:1500])

print("=== Pigalle (fiche de la carte)")
s = get("/stations/search?q=pigalle&lat=48.882&lon=2.337")
sts = (s or {}).get("stations", [])
if sts:
    st = sts[0]
    full = get(f"/stations/lines?station_id={st['id']}&lat={st['lat']}&lon={st['lon']}&name=" + urllib.request.quote(st["name"]))
    if full:
        nx = get("/stop/next", data=full.get("station"), timeout=60)
        print(" stop/next", json.dumps(nx, ensure_ascii=False)[:800])
        get("/stop/next", data=full.get("station"), timeout=60)
