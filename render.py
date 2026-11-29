# Rend chaque vue de views.json avec le vrai style de la carte (navigateur du conteneur Playwright) ; écrit <vue>.png et
# <vue>.json (positions à l'écran) dans le dossier de sortie.
import json, os, sys
from playwright.sync_api import sync_playwright
src, out = sys.argv[1], sys.argv[2]
os.makedirs(out, exist_ok=True)
GL = ["--enable-unsafe-swiftshader", "--use-angle=swiftshader", "--ignore-gpu-blocklist", "--enable-webgl"]
views = json.load(open(f'{src}/views.json'))
with sync_playwright() as p:
    b = p.chromium.connect(os.environ['PW_WS'], headers={"x-playwright-launch-options": json.dumps({"args": GL})})
    pg = b.new_page(viewport={'width': 390, 'height': 844}, device_scale_factor=2)
    pg.on('console', lambda m: print('console:', m.text[:200]) if m.type in ('error', 'warning') else None)
    pg.goto('http://127.0.0.1:8099/render.html', wait_until='load', timeout=120000)
    pg.evaluate('window.ready', )
    for v in views:
        try:
            info = pg.evaluate('(v) => window.apply(v)', v)
            pg.screenshot(path=f"{out}/{v['name']}.png")
            json.dump(info, open(f"{out}/{v['name']}.json", 'w'))
            print('ok', v['name'])
        except Exception as e:
            print('échec', v['name'], e)
    b.close()
