# Contrôle de optigoing.fr après une mise en ligne (V14, lot 8) : lecture seule.
import json, pathlib, sys, time, urllib.request, urllib.parse
from playwright.sync_api import sync_playwright
U="https://optigoing.fr"; O=pathlib.Path("photos"); O.mkdir(exist_ok=True); L=[]; bad=0
def get(p):
    r=urllib.request.urlopen(urllib.request.Request(U+p,headers={"User-Agent":"optigo-verif"}),timeout=20); return r.status,dict(r.headers),r.read()
def ck(n,ok,x=""):
    global bad; bad+=not ok; L.append(f"{'OK  ' if ok else 'NON '} {n} {x}")
t0=time.time(); up=False
while time.time()-t0<900 and not up:
    try: up=get("/app/version.txt")[2].strip()==b"13.6.33" and get("/api/push/key")[0]==200 and b"iPhone" in get("/")[2]
    except Exception as e: last=e
    if not up: time.sleep(15)
ck("nouvelle version servie",up,f"après {time.time()-t0:.0f} s")
for p in ["/","/objet","/aide","/chez-moi","/mentions","/confidentialite","/app/","/app/sw.js","/app/manifest.json","/api/push/key","/health"]:
    try: s,h,b=get(p); ck(p,s==200,f"{s} {len(b)} o, cache {h.get('Cache-Control')}")
    except Exception as e: ck(p,False,e)
st=None
try:
    r=json.loads(get("/api/stations/search?q=chatelet")[2]); r=r.get("results") or r.get("stations") or r; st=r[0]; L.append("     station "+json.dumps(st,ensure_ascii=False)[:200])
except Exception as e: ck("recherche",False,e)
with sync_playwright() as p:
    for nom,b,o in (("pc",p.chromium.launch(args=["--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader"]),{"viewport":{"width":1440,"height":900}}),("iphone",p.webkit.launch(),p.devices["iPhone 14"])):
        c=b.new_context(locale="fr-FR",**o)
        c.add_init_script("addEventListener('message',(e)=>{const d=e.data&&e.data.__qh;if(typeof d==='string'&&/raster [^\"]|\"type\":\"error/.test(d))console.warn('CARTE '+d.slice(0,200))})")
        g=c.new_page(); g.on("pageerror",lambda e:L.append(f"ERREUR {nom} {str(e)[:200]}")); g.on("console",lambda m:L.append(f"{nom} {m.text}") if "CARTE" in m.text else None)
        g.goto(U,wait_until="load"); g.wait_for_timeout(2500); g.screenshot(path=O/f"{nom}-1.png")
        g.fill("#q input","chatelet"); g.wait_for_timeout(4000); ck(nom+" recherche",g.locator(".res").count()>0); g.locator(".res").first.click(); g.wait_for_timeout(15000)
        L.append("     "+g.url[:160]); ck(nom+" fiche station","Départs" in g.inner_text("body")); g.screenshot(path=O/f"{nom}-2.png")
        b.close()
(O/"compte-rendu.txt").write_text("\n".join(L)+"\n"); print("\n".join(L)); sys.exit(bool(bad))
