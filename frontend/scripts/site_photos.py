"""V14 (lot 8) : le site et l'appli dans le navigateur, photographiés et contrôlés (lancé par .github/workflows/site-essai.yml).

    python site_photos.py <adresse> <code de l'écran> <dossier>
Ordinateur : Chromium. iPhone : le moteur de Safari (WebKit) de Playwright, à la taille d'un iPhone. Ce n'est pas un vrai iPhone.
"""
import json
import sys
import urllib.parse
import urllib.request
from pathlib import Path

from playwright.sync_api import sync_playwright

URL, CODE, OUT = sys.argv[1].rstrip("/"), sys.argv[2], Path(sys.argv[3])
OUT.mkdir(parents=True, exist_ok=True)
log: list[str] = []
bad = 0


def check(name, ok, why=""):
    global bad
    bad += not ok
    log.append(f"{'OK  ' if ok else 'NON '} {name}{' : ' + str(why)[:900] if why and not ok else ''}")
    print(log[-1], flush=True)


def post(path, body, token=None):
    """Comme l'appli Android : sans Origin."""
    h = {"Content-Type": "application/json", **({"Authorization": "Bearer " + token} if token else {})}
    return json.load(urllib.request.urlopen(urllib.request.Request(URL + "/api" + path, json.dumps(body).encode(), h)))


MAIL, MDP = "essai@optigoing.fr", "motdepasse1"
TOKEN = post("/account/signup", {"email": MAIL, "password": MDP, "name": "Malo"})["token"]
post("/account/devices", {"device_id": CODE, "name": "Mon écran"}, TOKEN)
KEEP = {"account_token_b": TOKEN, "account_token": TOKEN, "device_id": CODE, "tutorial_seen": "1", "lang_pref": "fr", "news_seen": "14.0", "home_page": "1"}
MAPLOG = "addEventListener('message', (e) => { const d = e.data && e.data.__qh; if (typeof d === 'string' && /\"type\":\"(log|error|ready)/.test(d)) console.warn('CARTE ' + d.slice(0, 200)); });"
INIT = "".join(f"localStorage.getItem({json.dumps(k)}) ?? localStorage.setItem({json.dumps(k)}, {json.dumps(json.dumps(v))});" for k, v in KEEP.items())
st = json.load(urllib.request.urlopen(f"{URL}/api/stations/search?q=chatelet"))["stations"][0]
Q = urllib.parse.urlencode({"stop": st["id"], "nom": st["name"], "lat": st["lat"], "lon": st["lon"]})


def session(browser, name, setup=True, **o):
    ctx = browser.new_context(locale="fr-FR", timezone_id="Europe/Paris", geolocation={"latitude": 48.8606, "longitude": 2.3470}, permissions=["geolocation"], **o)
    if setup:
        ctx.add_init_script(f"try{{{INIT}}}catch(e){{}}")
    ctx.add_init_script(MAPLOG)
    page = ctx.new_page()
    page.on("pageerror", lambda e: (log.append(f"ERREUR {name} {page.url[len(URL):][:60]} : {str(e)[:300]}"), print(log[-1])))

    net = {}

    def seen_net(r):
        h = urllib.parse.urlsplit(r.url)
        k = h.netloc + ("/".join(h.path.split("/")[:4]) if "localhost" in h.netloc else "")
        net.setdefault(k, {}).setdefault(str(r.status), 0)
        net[k][str(r.status)] += 1
    page.on("response", seen_net)
    page.on("requestfailed", lambda r: log.append(f"RATÉ {name} {r.url[:140]} {r.failure}") if len(log) < 400 else None)
    page.on("console", lambda m: log.append(f"CONSOLE {name} {m.type} {m.text[:260]}") if m.type in ("error", "warning") and len(log) < 400 else None)
    page.on("close", lambda: log.append(f"RÉSEAU {name} {json.dumps(net)}"))

    def go(route, shot=None, wait=3500, full=False):
        try:
            page.goto(URL + route, wait_until="load", timeout=60000)
        except Exception as e:  # noqa: BLE001
            check(f"{name} {route}", False, e)
        t = page.evaluate("""async () => { const t0 = performance.now(); while (performance.now() - t0 < 20000 && !(document.querySelector('#root')?.innerText || document.querySelector('main')?.innerText || '').trim()) await new Promise((r) => setTimeout(r, 50)); return Math.round(performance.now()); }""")
        if route.startswith("/app"):
            log.append(f"     {name} {route[:40]} : premier texte à {t} ms")
        page.wait_for_timeout(wait)
        w = page.evaluate("document.documentElement.scrollWidth - innerWidth")
        check(f"{name} {route[:50]} : rien ne dépasse en largeur", w <= 0, w)
        if shot:
            snap(shot, full)

    def snap(shot, full=False):
        page.screenshot(path=str(OUT / f"{name}-{shot}.png"), full_page=full)

    def tap(tid, wait=1200):
        try:
            page.get_by_test_id(tid).first.click(timeout=6000)
            page.wait_for_timeout(wait)
            return True
        except Exception as e:  # noqa: BLE001
            check(f"{name} toucher {tid}", False, e)
            return False

    seen = lambda tid: page.get_by_test_id(tid).count() > 0  # noqa: E731
    return ctx, page, go, snap, tap, seen


with sync_playwright() as p:
    GL = ["--enable-unsafe-swiftshader", "--use-angle=swiftshader", "--ignore-gpu-blocklist", "--enable-webgl"]
    chrome, safari = p.chromium.launch(args=GL), p.webkit.launch()

    # ---------------------------------------------------------------- ordinateur
    ctx, page, go, snap, tap, seen = session(chrome, "pc", viewport={"width": 1440, "height": 900})
    go("/", "01-accueil", 1200, True)
    page.fill("#q input", "chat")
    page.wait_for_timeout(3500)
    snap("02-recherche")
    check("la recherche du site trouve des stations", page.locator(".res").count() > 0)
    go("/objet", "03-objet", 800, True)
    go("/aide", "04-aide", 800, True)
    go("/chez-moi", "05-chez-moi", 800, True)
    go("/app/dashboard", "10-connecte", 7000)
    check("accueil large : trois colonnes", seen("wide-home") and seen("wide-map") and seen("wide-screen"))
    page.mouse.move(700, 600)
    page.mouse.wheel(0, 900)
    page.wait_for_timeout(1000)
    snap("11-connecte-bas")
    if tap("mode-switch-clock", 3000):
        snap("12-horloge")
        tap("mode-switch-transport", 1500)
    go("/app/carte", "20-carte", 9000)
    go(f"/app/carte?{Q}", "21-station", 11000)
    check("la fiche d'une station s'ouvre depuis le site", seen("map-card-wide"))
    if tap("map-act-warn", 2000):
        snap("22-prevenir")
    go("/app/carte", None, 5000)
    if tap("map-wide-search", 1500):
        page.keyboard.type("nation")
        page.wait_for_timeout(3000)
        snap("23-carte-recherche")
    go("/app/itineraire", "30-trajet", 4000)
    go("/app/settings", "31-reglages", 3500)
    check("pas de Widgets dans un navigateur", not seen("row-widgets"))
    go("/app/reglages/notifications", "32-notifications", 3000)
    go("/app/horaires", "33-horaires", 4000)
    go("/app/mon-ecran", "34-mon-ecran", 3000)
    for old, new in (("/station?id=" + urllib.parse.quote(st["id"]) + "&n=x", "/app/carte?stop="), ("/trafic", "/app/dashboard"), ("/compte", "/app/reglages/compte"), ("/compte#chez", "/chez-moi"), ("/app", "/app/")):
        page.goto(URL + old)
        page.wait_for_timeout(1500)
        check(f"l'ancien lien {old[:12]} marche encore", new in page.url, page.url)
    ctx.close()

    # un visiteur qui n'a rien réglé
    ctx, page, go, snap, tap, seen = session(chrome, "visiteur", False, viewport={"width": 1440, "height": 900})
    go("/app/", "00-connexion", 4000)
    check("ordinateur : il faut se connecter", seen("web-gate"))
    check("ordinateur : pas de création de compte", not seen("account-mode-signup") and page.get_by_text("Créer un compte").count() == 0)
    refused = page.evaluate("""async () => (await fetch('/api/account/signup', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({email: 'intrus@essai.fr', password: 'motdepasse', name: 'X'})})).status""")
    check("le serveur refuse aussi la création depuis un navigateur", refused == 403, refused)
    go(f"/app/carte?{Q}", None, 4000)
    check("ordinateur : la carte demande la connexion", seen("web-gate") and not seen("map-card-wide"))
    page.get_by_test_id("account-email").fill(MAIL)
    page.get_by_test_id("account-password").fill("mauvais-mdp")
    tap("account-go", 2500)
    check("mauvais mot de passe refusé", seen("web-gate"))
    # le téléphone a rangé ses réglages dans le compte : sombre, et l'accueil arrangé
    mine = {"theme_pref": json.dumps("dark"), "phone_shortcuts_v1": json.dumps(json.dumps(["map", "timetables"]))}
    post("/account/prefs", {"items": mine, "first": True, "source": "app"}, TOKEN)
    page.get_by_test_id("account-password").fill(MDP)
    tap("account-go", 13000)
    check("connecté : la page demandée s'ouvre", seen("map-card-wide") and not seen("web-gate"))
    snap("02-station")
    local = lambda k: page.evaluate("(k) => localStorage.getItem(k)", k)  # noqa: E731
    check("les réglages du téléphone arrivent dans le navigateur", all(local(k) == v for k, v in mine.items()), {k: local(k) for k in mine})
    go("/app/dashboard", "03-accueil-sombre", 7000)
    go("/app/reglages/apparence", "04-apparence", 3500)
    b = page.get_by_test_id("theme-auto").bounding_box()  # à la souris : la ligne autour, sans action, passe pour éteinte
    if b:
        page.mouse.click(b["x"] + b["width"] / 2, b["y"] + b["height"] / 2)
        page.wait_for_timeout(5000)
        got = post("/account/prefs", {"items": {}, "first": False, "source": "app"}, TOKEN)["prefs"]["theme_pref"]
        check("un réglage changé dans le navigateur part dans le compte", got == json.dumps("auto"), got)
    post("/account/prefs", {"items": {"accent_pref": json.dumps("vert")}, "first": False, "source": "app"}, TOKEN)
    go("/app/dashboard", "05-accueil-vert", 7000)
    check("un changement du téléphone arrive à l'ouverture suivante", local("accent_pref") == json.dumps("vert"), local("accent_pref"))
    post("/account/prefs", {"items": {"accent_pref": json.dumps("bleu")}, "first": False, "source": "app"}, TOKEN)
    ctx.close()

    # ---------------------------------------------------------------- iPhone (moteur de Safari)
    phone = {k: v for k, v in p.devices["iPhone 14"].items() if k != "default_browser_type"}
    ctx, page, go, snap, tap, seen = session(safari, "iphone-neuf", False, **phone)
    go("/app/", "00-connexion", 5000)
    check("iPhone : la connexion d'abord", seen("web-gate"))
    page.get_by_text("Créer un compte").first.click()
    page.wait_for_timeout(1000)
    for f, v in (("account-invite", "QUAI-FAUX"), ("account-name", "Ami"), ("account-email", "ami@essai.fr"), ("account-password", "motdepasse2")):
        page.get_by_test_id(f).fill(v)
    tap("account-go", 3000)
    snap("01-creer")
    check("iPhone : un mauvais code ne crée rien", seen("web-gate") and page.get_by_text("Ce code d’invitation ne marche pas.").count() > 0)
    page.get_by_test_id("account-invite").fill("quai-test")
    tap("account-go", 8000)
    snap("02-cree")
    check("iPhone : le bon code crée le compte et ouvre l'appli", not seen("web-gate"))
    ctx.close()

    ctx, page, go, snap, tap, seen = session(safari, "iphone", **phone)
    go("/", "01-accueil", 1500, True)
    check("sur iPhone, la ligne iPhone ouvre l'appli", "/app/?iphone=1" in (page.locator("#poche .set > :first-child").get_attribute("href") or ""))
    go("/objet", "02-objet", 1000, True)
    go("/app/dashboard", "10-guide", 8000)
    check("le guide iPhone se montre", seen("ios-guide"))
    if tap("ios-guide-later", 1200):
        snap("11-connecte")
    go("/app/dashboard", "12-connecte", 6000)
    check("le guide ne revient pas", not seen("ios-guide"))
    go(f"/app/carte?{Q}", "20-station", 12000)
    check("iPhone : la fiche d'une station s'ouvre", seen("map-card"))
    # tirer la feuille vers le haut, au doigt
    box = page.get_by_test_id("map-card-grab").first.bounding_box() if seen("map-card-grab") else None
    if box:
        page.get_by_test_id("map-card-grab").first.click()
        page.wait_for_timeout(1500)
        snap("21-station-grand")
    if tap("map-act-warn", 2500):
        snap("22-prevenir")
        if seen("map-warn-go"):
            tap("map-warn-go", 2000)
            snap("23-prevenir-guide")
    go("/app/reglages/notifications", "30-notifications", 3000)
    go("/app/settings", "31-reglages", 3000)
    go("/app/itineraire", "32-trajet", 4000)
    ctx.close()

    # iPhone, OptiGo ouvert depuis l'écran d'accueil : les alertes existent (iOS 16.4) ; ici, on le fait croire à la page
    ctx, page, go, snap, tap, seen = session(safari, "installe", **phone)
    ctx.add_init_script("Object.defineProperty(navigator,'standalone',{get:()=>true});")
    go("/app/demarrer", "01-ouvert", 7000)
    check("ouvert depuis l'écran d'accueil : pas de guide", not seen("ios-guide"))
    ctx.close()

    # Chromium : le petit programme des alertes s'installe et le serveur donne sa clé
    ctx = chrome.new_context(permissions=["notifications"])
    page = ctx.new_page()
    page.goto(URL + "/app/dashboard")
    page.wait_for_timeout(2000)
    r = page.evaluate("""async () => { const g = await navigator.serviceWorker.register('/app/sw.js', {scope:'/app/'}); await navigator.serviceWorker.ready;
      const k = await (await fetch('/api/push/key')).json(); return [g.scope, k.key.length]; }""")
    check("les alertes : le programme s'installe, la clé arrive", r[0].endswith("/app/") and r[1] == 87, r)
    ctx.close()

# la vraie carte (tuiles vectorielles, stations, lignes) et non le fond gris de secours
grey = [l for l in log if "CARTE" in l and "raster " in l]
log.append(f"{'NON ' if grey else 'OK  '} la carte se dessine sans fond de secours ({len(grey)} fois en secours)")
bad += bool(grey)

(OUT / "compte-rendu.txt").write_text("\n".join(log) + "\n")
print(f"{bad} contrôle(s) raté(s)")
sys.exit(1 if bad else 0)
