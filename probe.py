import json, sys, time, urllib.parse, httpx
H={"User-Agent":"QuaiDheure-probe/8.0 (github.com/malododo/metro-V1)"}
c=httpx.Client(timeout=60, follow_redirects=True, headers=H)
def p(*a): print(*a, flush=True)
p("=== 1. transport.data.gouv.fr")
ds=c.get("https://transport.data.gouv.fr/api/datasets").json()
p("datasets", len(ds))
CITIES=["toulouse","tisséo","tisseo","bordeaux","tbm","montpellier","tam","strasbourg","cts","rennes","star","lille","ilévia","ilevia","nantes","naolib","tan","grenoble","m réso","mréso","sémitag","dijon","divia","brest","bibus","saint-étienne","saint-etienne","stas","tours","fil bleu","angers","irigo","clermont","t2c","reims","citura","rouen","astuce","caen","twisto","metz","le met","orléans","tao","toulon","mistral","le mans","setram","avignon","orizo","mulhouse","soléa","perpignan","limoges","besançon","ginko","amiens","poitiers","vitalis","la rochelle","yélo","pau","idelis","nîmes","tango","annecy","sibra","valence","citea","aix","lepilote","pays d'aix","nancy","nice"]
for d in ds:
    t=(d.get("title") or "")+" | "+(d.get("slug") or "")
    tl=t.lower()
    if d.get("type")!="public-transit": continue
    if not any(k in tl for k in CITIES): continue
    gt=[r for r in d.get("resources",[]) if (r.get("format") or "").upper() in ("GTFS","GTFS-RT")]
    if not gt: continue
    p("\n#", d.get("id"), "|", d.get("title"), "|", d.get("slug"))
    for r in gt:
        p("   ", r.get("format"), "|", r.get("title"), "|", r.get("url"), "|", r.get("original_url"), "|", r.get("filesize"), "|", (r.get("updated") or "")[:10], "|", r.get("features") or "")

p("\n=== 2. géocodage")
Q=["8 rue Charles banaudi","8 rue charles bonaudi menton","44 rue des abbesses","tour eiffel","mont blanc","col du galibier","aiguille du midi","isola 2000","pic du midi","gare de lyon","capitole toulouse","promenade des anglais"]
for q in Q:
    for name,url in [("ban-old",f"https://api-adresse.data.gouv.fr/search/?q={urllib.parse.quote(q)}&limit=3&autocomplete=1"),
                     ("geopf",f"https://data.geopf.fr/geocodage/search?q={urllib.parse.quote(q)}&limit=3&autocomplete=1"),
                     ("geopf-poi",f"https://data.geopf.fr/geocodage/search?q={urllib.parse.quote(q)}&limit=3&index=poi"),
                     ("photon",f"https://photon.komoot.io/api/?q={urllib.parse.quote(q)}&limit=3&lang=fr&lat=43.7&lon=7.27"),]:
        try:
            r=c.get(url); j=r.json()
            out=[]
            for f in j.get("features",[])[:3]:
                pr=f.get("properties",{})
                out.append(f"{pr.get('label') or pr.get('name')} [{pr.get('type') or pr.get('osm_value')}/{pr.get('category') or pr.get('countrycode') or ''}] {pr.get('city') or pr.get('citycode') or ''} {pr.get('score','')}")
            p(f"{q!r:32} {name:9} {r.status_code} {r.url.host} -> {out}")
        except Exception as e:
            p(f"{q!r:32} {name:9} ERR {e}")
    time.sleep(0.6)
p("\n=== 3. tuiles")
for u in ["https://a.basemaps.cartocdn.com/light_all/12/2128/1494@2x.png","https://a.basemaps.cartocdn.com/dark_all/12/2128/1494@2x.png","https://tile.openstreetmap.org/12/2128/1494.png","https://tiles.openfreemap.org/styles/positron"]:
    try:
        r=c.get(u); p(u, r.status_code, r.headers.get("content-type"), len(r.content))
    except Exception as e: p(u, "ERR", e)
