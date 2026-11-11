import csv, io, json, os, sys, time, zipfile, resource, httpx
H={"User-Agent":"QuaiDheure/8.0 (github.com/malododo/metro-V1)"}
def p(*a): print(*a, flush=True)
c=httpx.Client(timeout=300, follow_redirects=True, headers=H)
ds=c.get("https://transport.data.gouv.fr/api/datasets").json()
cands=[]
for d in ds:
    t=(d.get("title") or "")
    if "le-de-France" in t or "IDFM" in t or "Ile-de-France" in t:
        for r in d.get("resources",[]):
            if (r.get("format") or "").upper()=="GTFS":
                p(d.get("id"),"|",t,"|",r.get("title"),"|",r.get("url"),"|",r.get("original_url"),"|",r.get("filesize"))
                cands.append(r.get("original_url") or r.get("url"))
url=next((u for u in cands if "data.iledefrance-mobilites.fr" in (u or "") and "gtfs" in u.lower()), None) or (cands[0] if cands else None)
p("URL", url)
t=time.time()
with c.stream("GET", url) as r:
    r.raise_for_status()
    with open("/tmp/idf.zip","wb") as f:
        for ch in r.iter_bytes(1<<20): f.write(ch)
p("zip", os.path.getsize("/tmp/idf.zip")/1e6, "Mo", round(time.time()-t), "s")
z=zipfile.ZipFile("/tmp/idf.zip")
for i in z.infolist(): p("  ", i.filename, round(i.file_size/1e6,1), "Mo")
rows=list(csv.reader(io.TextIOWrapper(z.open("stops.txt"),encoding="utf-8-sig")))
head=rows[0]; p(head)
ix={h:i for i,h in enumerate(head)}
for r in rows[1:]:
    if r[ix["stop_name"]] in ("Nation","Châtelet","Gare de Lyon","Abbesses"): p(r)
p("routes:", next(csv.reader(io.TextIOWrapper(z.open("routes.txt"),encoding="utf-8-sig"))))
n=0
for r in csv.reader(io.TextIOWrapper(z.open("routes.txt"),encoding="utf-8-sig")):
    n+=1
    if n<6: p(r)
sys.path.insert(0,".")
from gtfs import Gtfs, build_index
t=time.time(); g=Gtfs("/tmp/idf.zip"); p("Gtfs", round(time.time()-t),"s RSS", resource.getrusage(resource.RUSAGE_SELF).ru_maxrss//1024, "Mo")
idx=build_index(g)
p("index", len(idx["stations"]), "stations", len(idx["routes"]), "lignes", len(json.dumps(idx))//1024, "ko")
for st in idx["stations"]:
    if st[1] in ("Nation","Abbesses","Châtelet"): p(st[:4], [idx["routes"][x[0]][:4] for x in st[4]][:8])
