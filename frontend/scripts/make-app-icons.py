# V12 (point 7) : les icônes de l'appli, redessinées comme les maquettes du PDF V12 (pages 8 et 9), en deux styles.
#   · Classique : le dessin blanc sur une couleur en léger dégradé (les trous — phares, ticket — laissent voir le fond) ;
#   · Signature : toujours un fond noir, et un seul détail du dessin en couleur.
# Les dessins sont tracés en SVG (même trait partout) puis rendus par Chromium (Playwright), donc nets et identiques aux
# maquettes. Produit, dans assets/app-icons :
#   fg_<dessin>.png              premier plan blanc (432 px) : icône adaptative Classique, et icône « thème » d'Android
#   fgs_<dessin>_<couleur>.png   premier plan Signature (432 px), le détail en couleur
#   <dessin>_<couleur>.png       icône complète Classique (288 px), pour l'appli
#   <dessin>_<couleur>_sig.png   icône complète Signature (288 px)
#   leg_<nom>.png                icône complète 192 px (anciens Android, raccourcis)
#   nt_<dessin>.png              silhouette blanche 96 px (petite icône des notifications)
# et src/appIconImages.ts (la table des images pour l'appli).
#   python scripts/make-app-icons.py
import base64, os
from playwright.sync_api import sync_playwright

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "..", "assets", "app-icons")
TS = os.path.join(HERE, "..", "src", "appIconImages.ts")
DESIGNS = ["quai", "rame", "ticket", "ligne", "pastille", "depart"]  # « pastille » s'appelle « Go » dans l'appli
# Classique : (haut, bas) du dégradé ; Signature : la couleur du détail
CLASSIC = {"nuit": ("#2C2C2E", "#000000"), "bleu": ("#4BA3FF", "#0060DF"), "vert": ("#3CC97A", "#128A47"), "corail": ("#FF8077", "#F0453A"),
           "violet": ("#8A4FD0", "#4E1B86"), "orange": ("#FFA43A", "#E46D00"), "rose": ("#FF6FAE", "#D62E78"), "menthe": ("#2FD3B6", "#008C76"),
           "or": ("#D9A93A", "#9A6E08")}
SIGNATURE = {"jaune": "#FFD60A", "bleu": "#409CFF", "vert": "#32D74B", "corail": "#FF6961", "violet": "#BF5AF2", "orange": "#FF9F0A",
             "rose": "#FF6FAE", "menthe": "#63E6E2", "or": "#E0B33A"}
SIG_BG = ("#2C2C2E", "#000000")
W = "#fff"
ST = 'stroke-width="15" stroke-linecap="round" stroke-linejoin="round" fill="none"'
_n = [0]


def uid():
    _n[0] += 1
    return _n[0]


def masked(white, cuts):
    i = uid()
    return (f'<mask id="m{i}" maskUnits="userSpaceOnUse" x="0" y="0" width="300" height="300"><rect width="300" height="300" fill="#fff"/>{cuts}</mask>'
            f'<g mask="url(#m{i})">{white}</g>')


# chaque dessin dans une boîte de 300 (la partie visible de l'icône) ; a = couleur du détail (blanc en Classique)
def quai(a, classic):
    return (f'<circle cx="150" cy="122" r="82" stroke="{W}" {ST}/><path d="M150 122V64A58 58 0 0 1 208 122Z" fill="{a}"/>'
            f'<circle cx="150" cy="122" r="10" fill="{W}"/><path d="M58 248H242" stroke="{a}" {ST}/>')


def rame(a, classic):
    body = '<path d="M110 40H190A42 42 0 0 1 232 82V178A42 42 0 0 1 190 220H110A42 42 0 0 1 68 178V82A42 42 0 0 1 110 40Z" fill="#fff"/>'
    cuts = '<rect x="96" y="66" width="108" height="70" rx="14" fill="#000"/><circle cx="108" cy="180" r="15" fill="#000"/><circle cx="192" cy="180" r="15" fill="#000"/>'
    s = masked(body, cuts) + f'<path d="M62 252H238" stroke="{W}" {ST} stroke-width="13"/>'
    if not classic:
        s += f'<circle cx="108" cy="180" r="15" fill="{a}"/><circle cx="192" cy="180" r="15" fill="{a}"/>'
    return s


def ticket(a, classic):
    body = ('<path d="M58 92H242A16 16 0 0 1 258 108V134A20 20 0 0 0 258 170V196A16 16 0 0 1 242 212H58A16 16 0 0 1 42 196V170A20 20 0 0 0 '
            '42 134V108A16 16 0 0 1 58 92Z" fill="#fff"/>')
    cuts = ('<path d="M82 128H150M82 156H128" stroke="#000" stroke-width="12" stroke-linecap="round"/><path d="M40 184H260" stroke="#000" stroke-width="7"/>'
            '<circle cx="212" cy="130" r="17" fill="#000"/>')
    s = masked(body, cuts)
    if not classic:
        s += f'<circle cx="212" cy="130" r="17" fill="{a}"/>'
    return s


def ligne(a, classic):
    # le trait s'arrête au bord des ronds : il n'entre plus dedans
    return (f'<path d="M228 104V118" stroke="{W}" {ST}/><path d="M205.4 172.6L163 215A30 30 0 0 1 142 224H106" stroke="{W}" {ST}/>'
            f'<circle cx="228" cy="150" r="24" stroke="{W}" {ST}/><circle cx="74" cy="224" r="24" stroke="{W}" {ST}/><circle cx="228" cy="70" r="34" fill="{a}"/>')


def pastille(a, classic):  # « Go » : une flèche dans un rond (plus le « M » des entrées de métro)
    return f'<circle cx="150" cy="150" r="88" stroke="{W}" {ST}/><path d="M104 150H192M156 114L192 150L156 186" stroke="{a}" {ST} stroke-width="17"/>'


def depart(a, classic):
    return (f'<text x="138" y="196" font-family="Inter" font-weight="800" font-size="168" letter-spacing="-6" fill="{W}" text-anchor="end">3</text>'
            f'<text x="152" y="194" font-family="Inter" font-weight="700" font-size="50" fill="{W}">min</text><path d="M58 240H242" stroke="{a}" {ST}/>')


GLYPH = {"quai": quai, "rame": rame, "ticket": ticket, "ligne": ligne, "pastille": pastille, "depart": depart}


def tile(d, classic, color, size):
    top, bot = CLASSIC[color] if classic else SIG_BG
    a = W if classic else SIGNATURE[color]
    i = uid()
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 300" width="{size}" height="{size}"><defs>'
            f'<linearGradient id="g{i}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="{top}"/><stop offset="1" stop-color="{bot}"/></linearGradient>'
            f'<linearGradient id="h{i}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".10"/><stop offset=".5" stop-color="#fff" stop-opacity="0"/></linearGradient></defs>'
            f'<rect width="300" height="300" rx="68" fill="url(#g{i})"/><rect width="300" height="300" rx="68" fill="url(#h{i})"/>'
            f'<g transform="translate(30 30) scale(0.8)">{GLYPH[d](a, classic)}</g>'
            f'<rect x=".75" y=".75" width="298.5" height="298.5" rx="67.5" fill="none" stroke="#fff" stroke-opacity=".08" stroke-width="1.5"/></svg>')


def fg(d, classic, color=None):
    # icône adaptative : 108 dp, dont 72 dp visibles au centre → la boîte de 300 devient 288 px sur 432, décalée de 72
    a = W if classic else SIGNATURE[color]
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 432 432" width="432" height="432">'
            f'<g transform="translate(100.8 100.8) scale(0.768)">{GLYPH[d](a, classic)}</g></svg>')


def notif(d):
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="22 22 256 256" width="96" height="96">{GLYPH[d](W, True)}</svg>'


def names():
    out = []
    for d in DESIGNS:
        for c in CLASSIC:
            if c != "or" or d == "ticket":
                out.append((d, c, True, f"{d}_{c}"))
        for c in SIGNATURE:
            if c != "or" or d == "ticket":
                out.append((d, c, False, f"{d}_{c}_sig"))
    return out


def main():
    os.makedirs(OUT, exist_ok=True)
    for f in os.listdir(OUT):
        if f.endswith(".png"):
            os.remove(os.path.join(OUT, f))
    jobs = []
    for d in DESIGNS:
        jobs.append((f"fg_{d}.png", fg(d, True), 432))
        jobs.append((f"nt_{d}.png", notif(d), 96))
        for c in SIGNATURE:
            if c != "or" or d == "ticket":
                jobs.append((f"fgs_{d}_{c}.png", fg(d, False, c), 432))
    for d, c, classic, n in names():
        jobs.append((f"{n}.png", tile(d, classic, c, 288), 288))
        jobs.append((f"leg_{n}.png", tile(d, classic, c, 192), 192))
    with sync_playwright() as p:
        b = p.chromium.launch()
        pg = b.new_page()
        for fname, svg, size in jobs:
            pg.set_viewport_size({"width": size, "height": size})
            pg.set_content(f'<html><body style="margin:0;background:transparent">{svg}</body></html>')
            pg.screenshot(path=os.path.join(OUT, fname), omit_background=True, clip={"x": 0, "y": 0, "width": size, "height": size})
        b.close()
    # la table des images pour l'appli (require statiques : Metro les met dans le paquet)
    lines = ["// Fait par scripts/make-app-icons.py (V12, point 7) : ne pas modifier à la main.", "/* eslint-disable */",
             "export const ICON_IMAGES: Record<string, number> = {"]
    lines += [f'  {n}: require("../assets/app-icons/{n}.png"),' for _, _, _, n in names()]
    lines += ["};", "// premier plan seul (Classique : blanc ; Signature : le détail en couleur), pour l'animation d'ouverture",
              "export const ICON_FG: Record<string, number> = {"]
    for d in DESIGNS:
        lines.append(f'  {d}: require("../assets/app-icons/fg_{d}.png"),')
        for c in SIGNATURE:
            if c != "or" or d == "ticket":
                lines.append(f'  {d}_{c}_sig: require("../assets/app-icons/fgs_{d}_{c}.png"),')
    lines += ["};", ""]
    open(TS, "w").write("\n".join(lines))
    print(len(jobs), "images")


if __name__ == "__main__":
    main()
