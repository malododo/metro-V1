import time,sys,re,urllib.request
def get(u,h={}):
    r=urllib.request.urlopen(urllib.request.Request(u,headers={"User-Agent":"optigo-verif",**h}),timeout=20); return r,r.read().decode("utf8","replace")
S={"Sec-Fetch-Site":"none"}; t=time.time(); ok=False
while time.time()-t<600 and not ok:
    try: ok=get("https://optigoing.fr/")[0].headers.get("Cache-Control")=="no-cache"
    except Exception as e: print(e)
    if not ok: time.sleep(12)
print("correction en ligne" if ok else "PAS EN LIGNE",round(time.time()-t),"s"); bad=not ok
for u in ["https://optigoing.fr/","https://optigoing.fr/objet","https://optigoing.fr/app/","https://optigoing.fr/app/dashboard","https://optigoing.fr/health"]:
    for n,h in (("1re visite",S),("ensuite",{**S,"Cookie":"optigo_maj=1"}),("appli Android",{})):
        r,b=get(u,h); print(u[20:],n,r.status,"cache:",r.headers.get("Cache-Control"),"vide:",r.headers.get("Clear-Site-Data"),"cookie:",bool(r.headers.get("Set-Cookie")))
o=0
for i in range(40):
    b=get("https://optigoing.fr/")[1]; c=get("https://optigoing.fr/app/dashboard")[1]; o+=("Ouvrir l’appli" in b)+("index-19220a65" in c)
print("40 lectures de chaque page, anciennes reçues :",o); bad|=o>0
for h in ("https://www.optigoing.fr/","http://optigoing.fr/"):
    try: r,b=get(h); print(h,r.url,r.status,"ancien" if "Ouvrir l’appli" in b else "nouveau")
    except Exception as e: print(h,e)
sys.exit(bool(bad))
