import pathlib,sys,urllib.request
from playwright.sync_api import sync_playwright
U="https://optigoing.fr"; O=pathlib.Path("photos"); O.mkdir(exist_ok=True); L=[]
for p in ["/","/app","/app/","/app/index.html","/app/dashboard","/app/carte","/app/demarrer","/app/station-carte","/app/version.txt","/compte","/station"]:
    try:
        r=urllib.request.urlopen(urllib.request.Request(U+p,headers={"User-Agent":"Mozilla/5.0 (Linux; Android 15) Chrome/140 Mobile"}),timeout=20); b=r.read().decode("utf8","replace"); import re
        L.append(f"{p} -> {r.url} {r.status} {len(b)} js={re.findall(r'entry-[0-9a-f]+',b)[:1]} {({k:v for k,v in r.headers.items() if k.lower() in ('cache-control','etag','last-modified','age','clear-site-data')})}")
    except Exception as e: L.append(f"{p} {e}")
with sync_playwright() as p:
    b=p.chromium.launch(args=["--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader"]); c=b.new_context(locale="fr-FR",**p.devices["Pixel 7"]); g=c.new_page()
    g.on("pageerror",lambda e:L.append("ERREUR "+str(e)[:200]))
    g.goto(U+"/app/"); g.wait_for_timeout(6000); g.screenshot(path=O/"android-1.png"); L.append(g.url)
    try:
        g.get_by_text("Commencer").first.click(timeout=5000); g.wait_for_timeout(5000); g.screenshot(path=O/"android-2.png"); L.append(g.url+" "+g.inner_text("body")[:300].replace("\n"," | "))
    except Exception as e: L.append(str(e)[:200])
    g.goto(U+"/app/carte"); g.wait_for_timeout(12000); g.screenshot(path=O/"android-3.png")
    b.close()
(O/"compte-rendu.txt").write_text("\n".join(L)); print("\n".join(L))
