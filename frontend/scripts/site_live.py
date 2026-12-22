import json,pathlib,sys,time,urllib.request
from playwright.sync_api import sync_playwright
U="https://optigoing.fr"; O=pathlib.Path("photos"); O.mkdir(exist_ok=True); bad=0
def get(p): return urllib.request.urlopen(urllib.request.Request(U+p,headers={"User-Agent":"optigo-verif"}),timeout=20).read().decode()
def ck(n,ok,x=""):
    global bad; bad+=not ok; print("OK  " if ok else "NON ",n,x)
t=time.time(); v=""
while time.time()-t<600 and v!="13.6.34":
    try: v=get("/app/version.txt").strip()
    except Exception as e: print(e)
    if v!="13.6.34": time.sleep(12)
ck("version en ligne",v=="13.6.34",v)
with sync_playwright() as p:
    ph=[("pc",p.chromium.launch(),{"viewport":{"width":1440,"height":900}}),("android",p.chromium.launch(),{k:v for k,v in p.devices["Pixel 7"].items() if k!="default_browser_type"}),("iphone",p.webkit.launch(),{k:v for k,v in p.devices["iPhone 14"].items() if k!="default_browser_type"})]
    for n,b,o in ph:
        g=b.new_context(locale="fr-FR",**o).new_page()
        g.goto(U); g.wait_for_timeout(2500); ck(n+" nouvel accueil ouvert à tous",g.locator("#q input").count()==1); g.screenshot(path=O/f"{n}-1.png")
        for r in ("/app/","/app/carte","/app/dashboard","/app/settings"):
            g.goto(U+r); g.wait_for_timeout(5000); ck(f"{n} {r} demande le code",g.get_by_test_id("web-gate").count()==1)
        g.screenshot(path=O/f"{n}-2.png")
        g.get_by_test_id("web-gate-code").fill("QUAI-0000"); 
        if n=="pc": g.get_by_test_id("web-gate-enter").click(); g.wait_for_timeout(3000); ck("mauvais code refusé",g.get_by_test_id("web-gate-error").count()==1)
sys.exit(bool(bad))
