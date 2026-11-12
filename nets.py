"""Sonde 9.0 : de nouveaux réseaux de bus et de tram en France. Pour chaque ville : le jeu de données du Point d'accès
national (transport.data.gouv.fr), son GTFS téléchargé et lu pour de vrai (gtfs.py du serveur), et son temps réel."""
import json, os, re, sys, time, subprocess, unicodedata, resource
import httpx
H = {"User-Agent": "QuaiDheure/9.0 (github.com/malododo/metro-V1)"}
def p(*a): print(*a, flush=True)
T = [  # clé, ville, marque, lat, lon, rayon
 ("perpignan","Perpignan","Sankéo",42.698,2.895,20),("limoges","Limoges","STL",45.833,1.261,18),("larochelle","La Rochelle","Yélo",46.160,-1.151,18),
 ("amiens","Amiens","Ametis",49.894,2.296,18),("lehavre","Le Havre","LiA",49.494,0.108,20),("bayonne","Bayonne","Txik Txak",43.493,-1.475,25),
 ("valence","Valence","Citéa",44.933,4.892,20),("chambery","Chambéry","Synchro Bus",45.564,5.918,18),("lorient","Lorient","Izilo",47.748,-3.370,20),
 ("quimper","Quimper","QUB",47.996,-4.102,15),("vannes","Vannes","Kicéo",47.658,-2.760,18),("saintnazaire","Saint-Nazaire","STRAN",47.273,-2.214,18),
 ("dunkerque","Dunkerque","DK’Bus",51.034,2.377,20),("valenciennes","Valenciennes","Transvilles",50.358,3.523,22),("troyes","Troyes","TCAT",48.297,4.074,15),
 ("beziers","Béziers","BeeMob",43.344,3.216,15),("larochesuryon","La Roche-sur-Yon","Impulsyon",46.670,-1.427,15),("niort","Niort","Tanlib",46.323,-0.459,18),
 ("angouleme","Angoulême","Möbius",45.649,0.156,15),("chartres","Chartres","Filibus",48.446,1.489,15),("cherbourg","Cherbourg","Cap Cotentin",49.639,-1.616,15),
 ("saintbrieuc","Saint-Brieuc","TUB",48.514,-2.765,15),("calais","Calais","Imag’in",50.951,1.858,15),("boulogne","Boulogne-sur-Mer","Marinéo",50.726,1.614,15),
 ("arras","Arras","Artis",50.291,2.777,15),("douai","Douai","Évéole",50.370,3.080,15),("lens","Lens","Tadao",50.432,2.833,25),
 ("colmar","Colmar","Trace",48.079,7.358,15),("belfort","Belfort","Optymo",47.638,6.863,15),("montbeliard","Montbéliard","evolitY",47.510,6.798,18),
 ("bourges","Bourges","AggloBus",47.081,2.399,15),("blois","Blois","Azalys",47.586,1.335,15),("laval","Laval","TUL",48.073,-0.770,15),
 ("saintmalo","Saint-Malo","MAT",48.649,-2.026,12),("cannes","Cannes","Palm Bus",43.552,7.017,15),("antibes","Antibes","Envibus",43.580,7.125,15),
 ("ajaccio","Ajaccio","Muvistrada",41.919,8.738,12),("bastia","Bastia","Bastia Bus",42.697,9.450,12),("gap","Gap","Linéa",44.559,6.078,10),
 ("carcassonne","Carcassonne","RTCA",43.213,2.351,15),("narbonne","Narbonne","Citibus",43.184,3.004,15),("tarbes","Tarbes","TLP",43.233,0.078,15),
 ("agen","Agen","Tempo",44.203,0.616,12),("perigueux","Périgueux","Péribus",45.184,0.721,12),("brive","Brive","Libéo",45.159,1.533,12),
 ("montauban","Montauban","Montauban Bus",44.018,1.355,12),("albi","Albi","Albibus",43.929,2.148,10),("bourgenbresse","Bourg-en-Bresse","Rubis",46.205,5.225,12),
 ("macon","Mâcon","Tréma",46.307,4.828,12),("chalon","Chalon-sur-Saône","Zoom",46.781,4.854,12),("nevers","Nevers","Taneo",46.990,3.159,12),
 ("auxerre","Auxerre","Léo",47.799,3.567,12),("evreux","Évreux","Transurbain",49.024,1.151,12),("saintquentin","Saint-Quentin","Pastel",49.847,3.287,12),
 ("beauvais","Beauvais","Corolis",49.430,2.083,12),("compiegne","Compiègne","TIC",49.418,2.826,12),("charleville","Charleville-Mézières","TAC",49.773,4.721,12),
 ("epinal","Épinal","Imagine",48.173,6.449,12),("thionville","Thionville","Citéline",49.358,6.168,15),("vienne","Vienne","L’va",45.525,4.874,12),
 ("annemasse","Annemasse","Tac",46.193,6.234,10),("sete","Sète","Mobilité Sète",43.404,3.693,10),("arles","Arles","Envia",43.677,4.630,12),
 ("frejus","Fréjus","Agglobus",43.433,6.737,12),("lemans","Le Mans","Setram",48.006,0.199,20),("nimes","Nîmes","Tango",43.837,4.36,18),
]
def n(s): return re.sub(r"[^a-z0-9]+"," ",unicodedata.normalize("NFD",(s or "").lower()).encode("ascii","ignore").decode()).strip()
SKIP = re.compile(r"scolaire|tad|transport a la demande|interurbain|regional|region|departement|ter |sncf|navette|cars|velo|covoit|parking|irve|zfe", re.I)

if len(sys.argv) > 2 and sys.argv[1] == "one":
    meta = json.loads(sys.argv[2])
    sys.path.insert(0, ".")
    from gtfs import Gtfs, build_index, parse_trip_updates
    path = f"/tmp/{meta['key']}.zip"; used = None
    for u in meta["static"]:
        try:
            with httpx.stream("GET", u, follow_redirects=True, timeout=180, headers=H) as r:
                r.raise_for_status()
                with open(path, "wb") as f:
                    for ch in r.iter_bytes(1 << 20): f.write(ch)
            if os.path.getsize(path) < 1000: raise RuntimeError("vide")
            used = u; break
        except Exception as e: p(f"  ✗ {u[:100]} : {e}")
    if not used: print(json.dumps({"key": meta["key"], "ok": False, "why": "aucun lien"})); sys.exit(0)
    t0 = time.time()
    try:
        g = Gtfs(path); idx = build_index(g)
    except Exception as e:
        print(json.dumps({"key": meta["key"], "ok": False, "why": f"lecture {e}"[:200]})); sys.exit(0)
    modes = {}
    for r in idx["routes"]: modes[r[3]] = modes.get(r[3], 0) + 1
    ends = [b for _, _, b in g.calendar.values()] + list(g.exceptions)
    import math
    lat0, lon0 = meta["center"]
    near = sum(1 for st in idx["stations"] if math.hypot((st[2]-lat0)*111, (st[3]-lon0)*111*math.cos(math.radians(lat0))) < meta["radius_km"])
    out = {"key": meta["key"], "ok": True, "url": used, "mb": round(os.path.getsize(path)/1e6, 1), "stations": len(idx["stations"]), "near": near,
           "routes": len(idx["routes"]), "modes": modes, "end": max(ends) if ends else None, "secs": round(time.time()-t0, 1),
           "rss": round(resource.getrusage(resource.RUSAGE_SELF).ru_maxrss/1024), "sample": [st[1] for st in idx["stations"][:5]]}
    if meta.get("rt"):
        try:
            r = httpx.get(meta["rt"], timeout=25, follow_redirects=True, headers=H)
            rt = parse_trip_updates(r.content); trips = set(g.trip_index.keys())
            out["rt"] = {"status": r.status_code, "trips": len(rt), "match": len([k for k in rt if k in trips])}
        except Exception as e: out["rt"] = {"err": str(e)[:120]}
    print(json.dumps(out, ensure_ascii=False)); sys.exit(0)

c = httpx.Client(timeout=120, follow_redirects=True, headers=H)
ds = c.get("https://transport.data.gouv.fr/api/datasets").json()
p("jeux de données :", len(ds))
os.makedirs("nets", exist_ok=True)
found = {}
for key, city, brand, lat, lon, rad in T:
    nc = n(city); nb = n(brand)
    hits = []
    for d in ds:
        if d.get("type") != "public-transit": continue
        title = d.get("title") or ""
        aoms = " ".join(n(a.get("name","")) for a in (d.get("covered_area") or {}).get("aom", []) if isinstance(a, dict)) if isinstance((d.get("covered_area") or {}).get("aom"), list) else n(json.dumps(d.get("covered_area") or {}, ensure_ascii=False))
        hay = n(title) + " " + aoms + " " + n(d.get("slug") or "")
        score = (3 if nb and nb in hay else 0) + (2 if nc in hay else 0)
        if not score: continue
        res = d.get("resources") or []
        gt = [r for r in res if (r.get("format") or "").upper() == "GTFS"]
        rt = [r for r in res if (r.get("format") or "").upper() == "GTFS-RT"]
        if not gt: continue
        if SKIP.search(n(title)) and nb not in hay: score -= 2
        hits.append((score, d, gt, rt))
    hits.sort(key=lambda x: -x[0])
    p(f"\n## {key} ({city} · {brand}) : {len(hits)} jeux")
    for score, d, gt, rt in hits[:4]:
        p(f"  [{score}] {d.get('title')} | {d.get('slug')}")
        for r in gt[:3]: p(f"     GTFS {r.get('title')} | {r.get('url')} | {r.get('original_url')} | dispo {r.get('is_available')} | fin {(r.get('metadata') or {}).get('end_date')}")
        for r in rt[:3]: p(f"     RT   {r.get('title')} | {r.get('url')} | {r.get('original_url')}")
    if not hits: continue
    score, d, gt, rt = hits[0]
    gt = sorted(gt, key=lambda r: (not r.get("is_available", True), -(len((r.get("metadata") or {}).get("end_date") or ""))))
    static = []
    for r in gt[:2]:
        for u in (r.get("original_url"), r.get("url")):
            if u and u not in static: static.append(u)
    rtu = next((r.get("original_url") or r.get("url") for r in rt if "trip" in n((r.get("title") or "") + " " + (r.get("original_url") or "") + " " + (r.get("url") or ""))), None) or (rt[0].get("original_url") or rt[0].get("url") if rt else None)
    meta = {"key": key, "label": f"{city} · {brand}", "city": city, "center": [lat, lon], "radius_km": rad, "static": static[:3], "dataset": d.get("slug")}
    if rtu: meta["rt"] = rtu
    o = subprocess.run([sys.executable, "nets.py", "one", json.dumps(meta)], capture_output=True, text=True, timeout=600)
    line = (o.stdout.strip().splitlines() or [""])[-1]
    for l in o.stdout.strip().splitlines()[:-1]: p(l)
    try: res = json.loads(line)
    except Exception: res = {"ok": False, "why": (o.stderr or o.stdout)[-300:]}
    p("  →", json.dumps(res, ensure_ascii=False))
    found[key] = {"meta": meta, "res": res}
json.dump(found, open("nets/found.json", "w"), ensure_ascii=False, indent=1)
p("\nfin :", sum(1 for v in found.values() if v["res"].get("ok")), "réseaux lus sur", len(T))
