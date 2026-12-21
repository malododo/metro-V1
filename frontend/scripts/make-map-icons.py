"""Les images des icônes de la carte (V14, UX-31), faites avec le dessin de src/map/iconArt.ts : assets/map/qh-i-*.png.
À relancer seulement si ce dessin change :  python3 scripts/make-map-icons.py   (demande playwright et la police Inter)"""
import base64
import re
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
art = re.search(r"ICON_JS = `(.*?)`;", (ROOT / "src/map/iconArt.ts").read_text(), re.S).group(1)
IDS = ["metro", "rer", "tram", "train", "bus", "pole"] + [f"ring-{n}" for n in range(1, 7)]
with sync_playwright() as p:
    b = p.chromium.launch()
    pg = b.new_page()
    pg.set_content("<p style='font:800 13px Inter'>MRT</p><script>" + art + "</script>")
    pg.evaluate("document.fonts.load('800 13px Inter')")
    for i in IDS:
        for r in (2, 3):
            url = pg.evaluate("""([id,r])=>{const x=qhIcon(id,r),c=document.createElement('canvas');c.width=x.img.width;c.height=x.img.height;
                c.getContext('2d').putImageData(x.img,0,0);return c.toDataURL('image/png')}""", ["qh-i-" + i, r])
            (ROOT / f"assets/map/qh-i-{i}@{r}x.png").write_bytes(base64.b64decode(url.split(",")[1]))
    b.close()
print("ok")
