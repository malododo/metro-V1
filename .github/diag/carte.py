"""Diagnostic de la carte (V10) : réseaux servis à Paris, lignes sans tracé (traits droits), trou de la ligne 12."""
import gzip, json, math, os, statistics, sys, urllib.request

B = os.environ["B"].rstrip("/")
def get(u, timeout=120):
    req = urllib.request.Request(u, headers={"Accept-Encoding": "gzip", "User-Agent": "quaidheure-diag"})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        data = r.read()
        if r.headers.get("Content-Encoding") == "gzip" or data[:2] == b"\x1f\x8b":
            data = gzip.decompress(data)
    return json.loads(data)

def km(a, b):
    (x1, y1), (x2, y2) = a, b
    p = math.pi / 180
    h = math.sin((y2 - y1) * p / 2) ** 2 + math.cos(y1 * p) * math.cos(y2 * p) * math.sin((x2 - x1) * p / 2) ** 2
    return 12742 * math.asin(math.sqrt(min(1, h)))

d = get(f"{B}/api/map/network?lat=48.86&lon=2.35")
print("réseaux :", d.get("networks"), "loading :", d.get("loading"), "objets :", len(d["features"]))
lines = [f for f in d["features"] if f["properties"].get("kind") == "line"]
by = {}
for f in lines:
    pid = f["properties"]["id"]
    net = pid.split(":")[1] if pid.startswith("gtfs:") else "idf"
    segs = [km(a, b) for part in f["geometry"]["coordinates"] for a, b in zip(part, part[1:])]
    by.setdefault(net, []).append((f["properties"].get("mode"), f["properties"].get("code"), len(f["geometry"]["coordinates"]),
                                   sum(len(p) for p in f["geometry"]["coordinates"]), round(statistics.median(segs), 2) if segs else 0,
                                   round(max(segs), 1) if segs else 0, f["properties"].get("color")))
for net, rows in by.items():
    rows.sort(key=lambda r: -r[5])
    print(f"\n== {net} : {len(rows)} lignes ; médiane des segments > 2 km : {sum(1 for r in rows if r[4] > 2)} ; segment > 15 km : {sum(1 for r in rows if r[5] > 15)}")
    for r in rows[:25]:
        print("  ", r)
sts = [f for f in d["features"] if f["properties"].get("kind") == "st"]
print("\nstations :", len(sts), "exemple :", json.dumps(sts[0]["properties"], ensure_ascii=False)[:300] if sts else None)

# la ligne 12 entre Trinité (2.3326, 48.8763) et Notre-Dame-de-Lorette (2.3381, 48.8760)
mid = (2.3354, 48.8762)
for f in lines:
    p = f["properties"]
    if p.get("mode") == "metro" and str(p.get("code")) == "12":
        print("\nligne 12 :", p["id"], "morceaux :", len(f["geometry"]["coordinates"]))
        for i, part in enumerate(f["geometry"]["coordinates"]):
            dmin = min(km(mid, q) for q in part)
            print(f"   morceau {i}: {len(part)} points, du {part[0]} au {part[-1]}, au plus près du trou : {dmin * 1000:.0f} m")

# la même chose dans le fichier d'origine d'IDFM
print("\n--- fichier IDFM (traces-du-reseau-ferre-idf)")
try:
    g = get("https://data.iledefrance-mobilites.fr/api/explore/v2.1/catalog/datasets/traces-du-reseau-ferre-idf/exports/geojson", 300)
    for f in g["features"]:
        pr = f["properties"]
        txt = json.dumps(pr, ensure_ascii=False)
        if ('"12"' in txt or "M12" in txt or "Métro 12" in txt) and ("METRO" in txt.upper()):
            geom = f["geometry"]
            parts = geom["coordinates"] if geom["type"] == "MultiLineString" else [geom["coordinates"]]
            dmin = min(km(mid, tuple(q[:2])) for part in parts for q in part)
            print("  ", {k: pr[k] for k in list(pr)[:8]}, "| morceaux :", len(parts), "| au plus près du trou :", f"{dmin * 1000:.0f} m")
except Exception as e:  # noqa: BLE001
    print("  injoignable :", e)
