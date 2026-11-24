# (relancé pour mesurer la liste des stations proches sans PRIM arrêt par arrêt)
"""Diagnostic de vitesse (V10) : temps de réponse du serveur pour ce que l'appli demande au premier lancement et sur la
carte. N'affiche aucun secret."""
import gzip, json, os, random, time, urllib.request

B = os.environ["B"].rstrip("/")
def t(path, n=1):
    out = []
    for _ in range(n):
        t0 = time.time()
        try:
            req = urllib.request.Request(B + path, headers={"Accept-Encoding": "gzip"})
            with urllib.request.urlopen(req, timeout=120) as r:
                raw = r.read()
                size = len(raw)
                code = r.status
                try:
                    body = json.loads(gzip.decompress(raw) if raw[:2] == b"\x1f\x8b" else raw)
                    if isinstance(body, dict) and isinstance(body.get("stations"), list):
                        code = f"{code}, {len(body['stations'])} stations"
                except Exception:  # noqa: BLE001
                    pass
        except Exception as e:  # noqa: BLE001
            size, code = 0, str(e)[:60]
        out.append(f"{time.time() - t0:5.2f} s ({size // 1024} Ko, {code})")
    print(f"{path[:95]:95s} " + " | ".join(out))

# un point jamais demandé (pas dans le cache du serveur), puis le même une seconde fois
lat, lon = 48.83 + random.random() * 0.06, 2.27 + random.random() * 0.12
print(f"point : {lat:.4f}, {lon:.4f}")
for m in ("metro", "rer", "train", "tram", "bus"):
    t(f"/api/stations/nearby?lat={lat:.5f}&lon={lon:.5f}&mode={m}", 2)
t(f"/api/around?lat={lat:.5f}&lon={lon:.5f}", 2)
t("/api/geo/search?q=12%20rue%20des%20abbesses%20paris", 2)
t("/api/stations/search?q=chatelet", 2)
# V10 : comme l'appli (depuis chez soi), avec des mots jamais demandés
for q in ("nation", "gare de lyon", "republique", "bastille", "porte maillot"):
    t(f"/api/stations/search?q={q.replace(' ', '%20')}&lat={lat:.5f}&lon={lon:.5f}", 2)
t(f"/api/map/stops?lat={lat:.5f}&lon={lon:.5f}&r=800", 2)
t("/api/map/network?lat=48.86&lon=2.35", 2)
t("/api/map/stops/region?lat=48.86&lon=2.35", 2)
t(f"/api/map/lines?lat={lat:.5f}&lon={lon:.5f}&r=4000&z=15&modes=bus", 2)
