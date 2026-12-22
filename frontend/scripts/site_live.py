import json,pathlib,sys,time,urllib.request,urllib.error
from playwright.sync_api import sync_playwright
U="https://optigoing.fr"; O=pathlib.Path("photos"); O.mkdir(exist_ok=True); bad=0
H={"User-Agent":"optigo-verif","Content-Type":"application/json"}
def get(p): return urllib.request.urlopen(urllib.request.Request(U+p,headers=H),timeout=20).read().decode()
def code(p,b,**h):
    try: return urllib.request.urlopen(urllib.request.Request(U+p,json.dumps(b).encode(),{**H,**h}),timeout=20).status
    except urllib.error.HTTPError as e: return e.code
def ck(n,ok,x=""):
    global bad; bad+=not ok; print("OK  " if ok else "NON ",n,x)
t=time.time(); v=""; s=0
while time.time()-t<800 and not (v=="13.6.35" and s==401):
    try: v=get("/app/version.txt").strip(); s=code("/api/account/prefs",{})
    except Exception as e: print(e)
    if not (v=="13.6.35" and s==401): time.sleep(12)
ck("site 13.6.35 et serveur à jour",v=="13.6.35" and s==401,(v,s))
r=code("/api/account/signup",{"email":"verif-refus@optigoing.fr","password":"x"*12,"name":"Verif"},Origin=U); ck("création refusée depuis un navigateur",r==403,r)
with sync_playwright() as p:
    for n,b,o in (("pc",p.chromium.launch(),{"viewport":{"width":1440,"height":900}}),("android",p.chromium.launch(),{k:v for k,v in p.devices["Pixel 7"].items() if k!="default_browser_type"}),("iphone",p.webkit.launch(),{k:v for k,v in p.devices["iPhone 14"].items() if k!="default_browser_type"})):
        g=b.new_context(locale="fr-FR",**o).new_page()
        g.goto(U); g.wait_for_timeout(2500); ck(n+" accueil ouvert à tous",g.locator("#q input").count()==1)
        for r in ("/app/","/app/carte","/app/settings"):
            g.goto(U+r); g.wait_for_timeout(5000); ck(f"{n} {r} demande la connexion",g.get_by_test_id("web-gate").count()==1)
        c=g.get_by_text("Créer un compte").count(); ck(n+(" peut créer (avec code)" if n=="iphone" else " ne peut pas créer"),(c>0)==(n=="iphone"),c)
        g.get_by_test_id("account-email").fill("personne@optigoing.fr"); g.get_by_test_id("account-password").fill("mauvais"); g.get_by_test_id("account-go").click(); g.wait_for_timeout(3000)
        ck(n+" mauvais identifiants refusés",g.get_by_text("incorrect").count()>0); g.screenshot(path=O/f"{n}.png")
sys.exit(bool(bad))
