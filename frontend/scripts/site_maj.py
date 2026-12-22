# Un navigateur qui a gardé l'ancien site reçoit-il le nouveau ? (V14, 22/12)
import subprocess,sys,time,tempfile,http.server,threading,os
from playwright.sync_api import sync_playwright
class H(http.server.BaseHTTPRequestHandler):
    def do_GET(s): s.send_response(200); s.send_header("Content-Type","application/json"); s.end_headers(); s.wfile.write(b"{}")
    do_POST=do_GET
    def log_message(s,*a): pass
threading.Thread(target=http.server.ThreadingHTTPServer(("0.0.0.0",8000),H).serve_forever,daemon=True).start()
R=os.getcwd()
def caddy(d):
    subprocess.run("docker rm -f caddyt",shell=True,capture_output=True)
    subprocess.run(f"docker run -d --name caddyt --network host --add-host api:127.0.0.1 -e DOMAIN=http://localhost:8080 -v {R}/{d}/Caddyfile:/etc/caddy/Caddyfile:ro -v {R}/{d}/site:/srv/site:ro -v {R}/{d}/app:/srv/app:ro caddy:2",shell=True,check=True,capture_output=True); time.sleep(4)
old=lambda g:"Ouvrir l’appli" in g.content() or "index-19220a65" in g.content()
B="http://localhost:8080"; bad=0
with sync_playwright() as p:
    for avec in ("sans-correction","new"):
        c=p.chromium.launch_persistent_context(tempfile.mkdtemp(),viewport={"width":412,"height":839},is_mobile=True,has_touch=True); g=c.new_page()
        caddy("old")
        for u in ("/","/app/","/app/dashboard"): g.goto(B+u); g.wait_for_timeout(2500); print(avec,"avant",u,"ancien" if old(g) else "nouveau")
        caddy(avec)
        res=[]
        for tour in range(4):
            for u in ("/","/app/","/app/dashboard"):
                g.goto("about:blank"); g.goto(B+u); g.wait_for_timeout(2500); res.append((tour+1,u,"ancien" if old(g) else "nouveau"))
        print(avec,*res,sep="\n   ")
        if avec=="new": bad=any(r[2]=="ancien" for r in res if r[0]>1)
        c.close()
print("RATÉ" if bad else "OK : le nouveau site dès la 2e visite, sans rien vider à la main"); sys.exit(bool(bad))
