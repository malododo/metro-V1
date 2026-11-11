import json, os, sys, time, subprocess, httpx, resource
H={"User-Agent":"QuaiDheure/8.0 (github.com/malododo/metro-V1)"}
def p(*a): print(*a, flush=True)
if len(sys.argv) > 2 and sys.argv[1] == "one":
    net = sys.argv[2]; meta = json.load(open("cand.json"))[net]
    sys.path.insert(0, ".")
    from gtfs import Gtfs, build_index, parse_trip_updates
    path=f"/tmp/{net}.zip"; used=None
    for u in meta["static"]:
        try:
            t=time.time()
            with httpx.stream("GET", u, follow_redirects=True, timeout=180, headers=H) as r:
                r.raise_for_status()
                with open(path,"wb") as f:
                    for ch in r.iter_bytes(1<<20): f.write(ch)
            if os.path.getsize(path) < 1000: raise RuntimeError("vide")
            used=u; break
        except Exception as e: p(f"  ✗ {u[:90]} : {e}")
    if not used: p(f"✗✗ {net}: aucun lien"); sys.exit(0)
    t0=time.time(); g=Gtfs(path); t1=time.time()
    rss=resource.getrusage(resource.RUSAGE_SELF).ru_maxrss/1024
    idx=build_index(g)
    modes={}
    for r in idx["routes"]: modes[r[3]]=modes.get(r[3],0)+1
    ends=[b for _,_,b in g.calendar.values()]+list(g.exceptions)
    codes=sorted({r[1] for r in idx["routes"] if r[3]!="bus"})[:20]
    p(f"✓ {net}: zip {os.path.getsize(path)/1e6:.1f} Mo, {len(idx['stations'])} stations, {len(idx['routes'])} lignes {modes} non-bus {codes}, fin {max(ends) if ends else None}, lecture {t1-t0:.0f}s, RSS {rss:.0f} Mo via {used[:70]}")
    if meta.get("rt"):
        try:
            r=httpx.get(meta["rt"], timeout=20, follow_redirects=True, headers=H)
            rt=parse_trip_updates(r.content)
            trips=set(g.trip_index.keys())
            match=len([k for k in rt if k in trips]) if trips else -1
            p(f"   RT {r.status_code} {len(r.content)} o, {len(rt)} courses, {match} reconnues")
        except Exception as e: p(f"   RT ✗ {e}")
    sys.exit(0)
c=httpx.Client(timeout=60, follow_redirects=True, headers=H)
p("=== A. recherche Grenoble / Nantes / Perpignan / Limoges / Amiens / Brest")
ds=c.get("https://transport.data.gouv.fr/api/datasets").json()
for d in ds:
    for r in d.get("resources",[]):
        u=(r.get("original_url") or "")+" "+(r.get("url") or "")
        if any(k in u.lower() for k in ["mobilites-m","naolib","nantesmetropole","perpignan","limoges","amiens","stl-limoges","sankeo","ametis"]) and (r.get("format") or "").upper() in ("GTFS","GTFS-RT"):
            p(d.get("title"),"|",r.get("format"),"|",r.get("title"),"|",r.get("url"),"|",r.get("original_url"))
for u in ["https://data.mobilites-m.fr/api/gtfs/SEM","https://data.mobilites-m.fr/api/gtfs-rt/SEM","https://data.mobilites-m.fr/api/gtfs/C38"]:
    try:
        r=c.get(u); p(u, r.status_code, r.headers.get("content-type"), len(r.content))
    except Exception as e: p(u,"ERR",e)
p("\n=== B. réseaux")
for net in json.load(open("cand.json")):
    out=subprocess.run([sys.executable,"probe2.py","one",net],capture_output=True,text=True,timeout=900)
    p(out.stdout.strip() or out.stderr.strip()[-600:])
p("\n=== C. photon")
import urllib.parse
for q,lat,lon in [("44 rue des abbesses",48.88,2.34),("8 rue charles banaudi",43.77,7.49),("place du capitole",43.6,1.44),("chamonix",45.9,6.87),("la brigue",43.77,7.49)]:
    r=c.get(f"https://photon.komoot.io/api/?q={urllib.parse.quote(q)}&limit=5&lang=fr&lat={lat}&lon={lon}&location_bias_scale=0.4")
    p(q, [ (f["properties"].get("name"), f["properties"].get("housenumber"), f["properties"].get("street"), f["properties"].get("city"), f["properties"].get("type"), f["properties"].get("osm_key"), f["properties"].get("osm_value")) for f in r.json()["features"]])
