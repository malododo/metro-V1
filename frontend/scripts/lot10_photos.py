"""Essai du lot 10 : les vrais écrans de l'appli (version navigateur) avec Hong Kong et l'Italie. Ne sert qu'à la branche lot10."""
import json, sys, urllib.parse, urllib.request
from pathlib import Path
from playwright.sync_api import sync_playwright
URL, CODE, OUT = sys.argv[1].rstrip("/"), sys.argv[2], Path(sys.argv[3]); OUT.mkdir(parents=True, exist_ok=True)
def post(path, body, token=None):
    h = {"Content-Type": "application/json", **({"Authorization": "Bearer " + token} if token else {})}
    return json.load(urllib.request.urlopen(urllib.request.Request(URL + "/api" + path, json.dumps(body).encode(), h)))
T = post("/account/signup", {"email": "l10@optigoing.fr", "password": "motdepasse1", "name": "Malo"})["token"]
post("/account/devices", {"device_id": CODE, "name": "Mon écran"}, T)
KEEP = {"account_token_b": T, "account_token": T, "device_id": CODE, "tutorial_seen": "1", "lang_pref": "fr", "news_seen": "14.0", "home_page": "1"}
INIT = "".join(f"localStorage.getItem({json.dumps(k)}) ?? localStorage.setItem({json.dumps(k)}, {json.dumps(json.dumps(v))});" for k, v in KEEP.items())
get = lambda p: json.load(urllib.request.urlopen(URL + "/api" + p, timeout=60))
def find(q, net):
    return next(s for s in get(f"/stations/search?q={urllib.parse.quote(q)}")["stations"] if s["network"] == net)
S = {}
for k, q, net in [("tst", "tsim sha tsui", "hongkong"), ("adm", "admiralty", "hongkong"), ("termini", "termini", "roma"), ("nuova", "porta nuova", "torino"), ("gari", "garibaldi", "napoli"), ("mestre", "mestre centro", "venezia"), ("santo", "eremitani", "padova"), ("opi", "conconello", "trieste"), ("duomo", "duomo m1", "milan"), ("hks", "siu hong", "hongkong")]:
    try: S[k] = find(q, net); print(k, S[k]["id"], S[k]["name"], [l["code"] for l in S[k]["lines"]][:8])
    except Exception as e: print("introuvable", q, net, repr(e)[:80])
J = lambda s: urllib.parse.quote(json.dumps({k: s[k] for k in ("id", "name", "lat", "lon")}))
def any_(s, code):
    l = next(l for l in s["lines"] if l["code"] == code)
    return "/app/horaires?any=" + urllib.parse.quote(json.dumps({"station": {k: s[k] for k in ("id", "name", "lat", "lon")}, "line": l})) + "&via=station"
with sync_playwright() as p:
    b = p.chromium.launch(args=["--enable-unsafe-swiftshader", "--use-angle=swiftshader", "--ignore-gpu-blocklist", "--enable-webgl"])
    def ctx(w, h, m=True):
        c = b.new_context(locale="fr-FR", timezone_id="Europe/Paris", viewport={"width": w, "height": h}, device_scale_factor=2, is_mobile=m, has_touch=m)
        c.add_init_script(f"try{{{INIT}}}catch(e){{}}"); g = c.new_page()
        g.on("pageerror", lambda e: print("ERREUR", g.url[len(URL):][:60], str(e)[:300])); return g
    g = ctx(390, 844)
    def go(r, shot, wait=6000, full=False):
        try:
            g.goto(URL + r, wait_until="load", timeout=60000); g.wait_for_timeout(wait); g.screenshot(path=str(OUT / f"{shot}.png"), full_page=full)
        except Exception as e: print("RATÉ", shot, repr(e)[:200])
    card = lambda s: "/app/carte?" + urllib.parse.urlencode({"stop": s["id"], "nom": s["name"], "lat": s["lat"], "lon": s["lon"]})
    go(f"/app/horaires?station={J(S['tst'])}", "01-hk-station"); go(any_(S["tst"], "TWL"), "02-hk-fiche"); go(any_(S["adm"], "EAL"), "03-hk-fiche-eal")
    try:
        bus = next(s for s in get("/stations/search?q=star%20ferry")["stations"] if s["network"] == "hongkong" and any(l["code"] == "1A" for l in s["lines"]))
        go(any_(bus, "1A"), "04-hk-bus"); go(f"/app/horaires?station={J(bus)}", "05-hk-bus-station")
    except Exception as e: print("bus", repr(e)[:100])
    go(f"/app/horaires?station={J(S['termini'])}", "06-rome-station"); go(any_(S["termini"], "A"), "07-rome-fiche")
    for k in ("tst", "adm", "termini"): go(card(S[k]), f"1-carte-{k}", 11000)
    go("/app/reglages/temps-reel", "08-temps-reel", 4000)
    try: g.get_by_test_id("realtime-others-italy").click(timeout=5000); g.wait_for_timeout(800); g.get_by_test_id("realtime-foot").scroll_into_view_if_needed(); g.wait_for_timeout(500); g.screenshot(path=str(OUT / "09-temps-reel-italie.png"))
    except Exception as e: print("italie", repr(e)[:150])
    # les villes, vues de haut
    g = ctx(1100, 1100, False)
    for k in S:
        try:
            g.goto(URL + card(S[k]), wait_until="load", timeout=60000); g.wait_for_timeout(7000)
            for _ in range(6 if k in ("adm",) else 5 if k not in ("tst", "termini", "hks") else 2): g.mouse.move(640, 520); g.mouse.wheel(0, 400); g.wait_for_timeout(700)
            g.wait_for_timeout(5000); g.screenshot(path=str(OUT / f"2-ville-{k}.png"))
        except Exception as e: print("RATÉ ville", k, repr(e)[:200])
