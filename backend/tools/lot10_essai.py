"""Essai du lot 10 : le serveur entier (localhost:8001) contre les vraies sources. Ne sert qu'à la branche lot10."""
import collections, json, random, sys, time, urllib.parse, urllib.request
from concurrent.futures import ThreadPoolExecutor
B = "http://localhost:8001/api"
random.seed(10)
T = collections.defaultdict(list)
def call(u, b=None, m=None, tag=""):
    t = time.time()
    r = urllib.request.Request(B + u, data=json.dumps(b).encode() if b is not None else None, headers={"Content-Type": "application/json"}, method=m)
    try:
        with urllib.request.urlopen(r, timeout=90) as x:
            d = json.load(x)
    except urllib.error.HTTPError as e:
        d = {"HTTP": e.code, "body": e.read()[:200].decode()}
    except Exception as e:
        d = {"ERR": repr(e)[:100]}
    if tag: T[tag].append(round((time.time() - t) * 1000))
    return d
def q(s): return urllib.parse.quote(str(s), safe="")
def stops(city, idx, n, mode=None):
    from gzip import decompress
    d = json.loads(decompress(open(f"data/stops/{city}.json.gz", "rb").read()))
    R = d["routes"]; out = []
    S = [s for s in d["stations"] if mode is None or any(R[l[0]][3] in mode for l in s[4])]
    for s in random.sample(S, min(n, len(S))):
        ls = [{"id": f"gtfs:{city}:{R[l[0]][0]}", "code": R[l[0]][1], "mode": R[l[0]][3], "color": R[l[0]][4], "text_color": R[l[0]][5]} for l in s[4]][:8]
        out.append({"id": f"gtfs:{city}:{s[0]}", "name": s[1], "lat": s[2], "lon": s[3], "distance_m": 0, "lines": ls})
    return out
rep = {}
IT = ["roma", "napoli", "torino", "bologna", "bari", "venezia", "padova", "trieste"]
print("attente des lectures d'avance…", flush=True)
t0 = time.time()
for city in IT + ["hongkong"]:
    st = stops(city, 0, 1)[0]
    while time.time() - t0 < 900:
        r = call("/stop/next", st)
        if not r.get("loading"): break
        time.sleep(3)
    print(city, "prête après", round(time.time() - t0), "s", flush=True)
for city in IT + ["hongkong"]:
    A = stops(city, 0, 10, ("metro", "tram")) + stops(city, 0, 14, ("bus",))
    ok = live = rows = 0; empty = []; c = collections.Counter()
    for st in A:
        r = call("/stop/next", st, tag=f"{city} 1re"); 
        for _ in range(3):
            if r.get("partial"): time.sleep(1.2); r = call("/stop/next", st)
        call("/stop/next", st, tag=f"{city} 2e")
        L = r.get("lines") or []
        got = any(d.get("minutes") for l in L for d in l["directions"])
        ok += got
        if not got: empty.append(st["name"] + " " + ",".join(x["code"] for x in st["lines"][:4]) + " " + json.dumps(r, ensure_ascii=False)[:160])
        for l in L: c[l.get("live")] += 1
        # le direct et les sens, ligne par ligne
        ln = st["lines"][0]
        dirs = call(f"/stations/directions?station_id={q(st['id'])}&line_id={q(ln['id'])}&lat={st['lat']}&lon={st['lon']}", tag=f"{city} sens")
        for g in (dirs.get("groups") or [])[:1]:
            tt = call(f"/lines/timetable?station_id={q(st['id'])}&line_id={q(ln['id'])}&direction={q(g['name'])}&group={q('|'.join(g['names']))}&day=week", tag=f"{city} fiche")
            rows += bool(tt.get("count") or tt.get("card"))
            if len(rep.setdefault(city, [])) < 2: rep[city].append({"st": st["name"], "ligne": ln["code"], "suivants": r, "fiche": {k: v for k, v in tt.items() if k != "hours"}})
    print(f"== {city} : {ok}/{len(A)} arrêts avec un passage ; fiches {rows}/{len(A)} ; états {dict(c)}", flush=True)
    for e in empty[:6]: print("     vide :", e)
cov = call("/realtime/coverage")
print("couverture", [(n["id"], n["country"], n["state"], n["reason"]) for n in cov.get("others", {}).get("networks", []) if n["country"] != "FR"])
# part du direct parmi les courses en cours : /labo ne le dit pas, on le lit dans les départs
for city in IT:
    n = lv = 0
    for st in stops(city, 0, 40):
        for ln in st["lines"][:2]:
            r = call(f"/departures?station_id={q(st['id'])}&line_id={q(ln['id'])}")
            for d in (r.get("departures") or [])[:3]:
                n += 1; lv += bool(d.get("realtime"))
    print(f"   {city} : {lv}/{n} des trois prochains passages en direct")
# Hong Kong : dix stations comparées à la source, au même moment
def raw(line, sta):
    return json.load(urllib.request.urlopen(f"https://rt.data.gov.hk/v1/transport/mtr/getSchedule.php?line={line}&sta={sta}&lang=en", timeout=20))
from datetime import datetime, timezone, timedelta
same = tot = 0
for line, sta in [("TWL","TST"),("TWL","MOK"),("ISL","CEN"),("ISL","CAB"),("EAL","SHT"),("TML","TAW"),("KTL","KWT"),("TKL","HAH"),("TCL","TUC"),("SIL","OCP"),("AEL","KOW"),("DRL","SUN")]:
    st = {"id": f"gtfs:hongkong:MTR:{sta}", "name": sta, "lat": 22.3, "lon": 114.17, "distance_m": 0, "lines": [{"id": f"gtfs:hongkong:MTR:{line}", "code": line, "mode": "metro", "color": "#000000", "text_color": "#FFFFFF"}]}
    r = call("/stop/next", st)
    if r.get("partial"): time.sleep(1.5); r = call("/stop/next", st)
    try: d = raw(line, sta)["data"][f"{line}-{sta}"]
    except Exception as e: print("   source", line, sta, e); continue
    now = datetime.now(timezone(timedelta(hours=8))).replace(tzinfo=None)
    first = {k: [round((datetime.fromisoformat(x["time"]) - now).total_seconds() / 60) for x in d.get(k, [])][:3] for k in ("UP", "DOWN")}
    mine = {x["destination"]: x["minutes"][:3] for l in r.get("lines", []) for x in l["directions"]}
    a, b = sorted(v[0] for v in first.values() if v), sorted(v[0] for v in mine.values() if v)
    good = bool(b) and all(min(abs(y - max(0, x)) for x in sum(first.values(), [])) <= 1 for y in b)
    tot += 1; same += good
    print("  ", line, sta, "source", first, "OptiGo", mine, r.get("traffic"), "✓" if good else "✗")
print(f"Hong Kong : {same}/{tot} stations à une minute près")
# un écran à Paris, un à Hong Kong, le même jour
for did, sid, ln in (("LOTPAR", None, None), ("LOTHKG", "gtfs:hongkong:MTR:TST", "gtfs:hongkong:MTR:TWL")):
    call(f"/devices/{did}", {}, "POST")
    if sid:
        prof = {"station": {"id": sid, "name": "Tsim Sha Tsui", "lat": 22.2977, "lon": 114.1722, "lines": []}, "line": {"id": ln, "code": "TWL", "mode": "metro", "color": "#ED1D24", "text_color": "#FFFFFF"}, "both_directions": True}
        d = call(f"/devices/{did}", {"profile_key": "home", "profile": prof}, "PUT")
        print("   profil", d.get("profiles", {}).get("home", {}).get("timezone"), d.get("HTTP"), d.get("body"))
    v = call(f"/display/{did}")
    if v.get("state") == "ok" or sid is None:
        print("  ", did, v.get("clock"), v.get("line"), v.get("next_time"), v.get("next_minutes"), v.get("next_departures"), "écran allumé", v.get("screen_on"))
    else: print("  ", did, json.dumps(v)[:600])
for u in ("/search?q=tsim%20sha%20tsui", "/stations/search?q=tsim%20sha%20tsui&lat=22.3&lon=114.17", "/stations/search?q=termini&lat=41.9&lon=12.5"):
    r = call(u, tag="recherche"); print(u, json.dumps(r, ensure_ascii=False)[:500])
r = call("/map/stops?lat=22.2977&lon=114.1722&r=700", tag="carte"); print("carte TST", len(r.get("stations", [])), [s["name"] for s in r.get("stations", [])][:12])
r = call("/map/network?lat=22.33&lon=114.17", tag="réseau"); print("réseau HK", collections.Counter((f["properties"]["kind"], f["properties"].get("mode")) for f in r.get("features", [])), r.get("loading"))
print("\nTEMPS (ms) : médiane, 90 %, max")
for k, v in T.items():
    v.sort(); print(f"  {k:22s} {v[len(v)//2]:5d} {v[int(len(v)*.9)]:5d} {v[-1]:5d}  ({len(v)})")
json.dump(rep, open(sys.argv[1], "w"), ensure_ascii=False, indent=1)
