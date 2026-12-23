"""V14 lot 10 (VILLE-01) : un fichier d'horaires remis au propre juste après son téléchargement.

Certaines villes d'Italie publient une ligne en plusieurs morceaux (Venise : 768 « lignes » pour 94 bus et 2 trams, une par
sens et par variante), écrivent « MEA » pour le métro A de Rome, ou du blanc comme couleur de tram à Naples. Les corrections
sont écrites une fois, dans le fichier lui-même : la fiche, la carte, l'index des stations et l'objet lisent alors la même
chose. Les identifiants des courses et des arrêts ne changent pas : le direct les retrouve toujours.

Réglé dans networks.json, sous « prep » :
    merge   : true — les lignes de même numéro et de même genre n'en font qu'une
    codes   : {"MEA": "A"} — un numéro réécrit
    colors  : {"metro:A": "#F68B1F", "tram": "#009640"} — une couleur par ligne, ou par genre quand elle manque
    modes   : {"SIR1": "0"} — un genre réécrit (route_type) : le tram de Padoue est publié comme un bus
    drop    : ["RMG"] — des lignes à ne pas montrer
    names   : [["^Fermata \\d+ - ", ""]] — corrections des noms d'arrêts et de terminus (expressions régulières, dans l'ordre)
    heads   : "last" — le terminus d'une course est le nom de son dernier arrêt (Padoue écrit « Orlandini - Lion » dans les
              deux sens) ; ["SIR1"] dans « keep_heads » : sauf pour ces lignes
    italian : true — les abréviations courantes dépliées (« Staz.ne » → « Stazione », « P.za » → « Piazza »)
"""
from __future__ import annotations

import csv
import io
import os
import re
import warnings
import zipfile
from collections import Counter

MARK = "optigo_prep.txt"
VERSION = "2"


def headers_for(url: str) -> dict:
    """Ce que demande la source : BusOne (Italie) veut savoir qui l'appelle et pourquoi (usage gratuit, non commercial)."""
    if "busone.app" in (url or ""):
        return {"X-BusOne-Client": "OptiGo/14 (+https://optigoing.fr)", "X-BusOne-Use": "personal"}
    return {}


def _table(z: zipfile.ZipFile, name: str) -> tuple[list[str], list[list[str]]]:
    with z.open(name) as f:
        r = csv.reader(io.TextIOWrapper(f, "utf-8-sig", newline=""))
        head = [h.strip() for h in next(r, [])]
        return head, [x for x in r if x]


def _dump(head: list[str], rows: list[list[str]]) -> str:
    buf = io.StringIO()
    w = csv.writer(buf, lineterminator="\n")
    w.writerow(head)
    w.writerows(rows)
    return buf.getvalue()


def _hex(c: str) -> str:
    c = (c or "").strip().lstrip("#").upper()
    return c if re.fullmatch(r"[0-9A-F]{6}", c) else ""


def text_on(color: str) -> str:
    """Du noir ou du blanc, celui qui se lit le mieux sur cette couleur (contraste des règles WCAG)."""
    c = _hex(color) or "000000"
    lin = [(v / 12.92 if v <= 0.03928 else ((v + 0.055) / 1.055) ** 2.4) for v in (int(c[i:i + 2], 16) / 255 for i in (0, 2, 4))]
    lum = 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2]
    return "111111" if (lum + 0.05) / 0.05 > 1.05 / (lum + 0.05) * 1.25 else "FFFFFF"


_IT = [(r"\bSTAZ\.?NE\b\.?", "Stazione"), (r"\bSTAZ\.", "Stazione"), (r"\bP\.?ZZ?A\b\.?", "Piazza"), (r"\bP\.?LE\b\.?", "Piazzale"),
       (r"\bL\.?GO\b\.?", "Largo"), (r"\bV\.LE\b\.?", "Viale"), (r"\bC\.?SO\b\.?", "Corso"), (r"\bP\.TE\b\.?", "Ponte"), (r"\bF\.TE\b\.?", "Fondamente"),
       (r"\bOSP\.", "Ospedale"), (r"\bDEP\.", "Deposito")]


_ACC = str.maketrans("aeiouAEIOU", "àèìòùÀÈÌÒÙ")
_KEEP = {"SFMR", "AMTAB", "XXIV", "XXVI", "VIII", "XVII", "XIII", "CNOS", "INPS", "INA"}


def _italian(s: str, shout: bool) -> str:
    """« SAN DONA' » → « San Donà », « Stazione MESTRE FS » → « Stazione Mestre FS », « Vittorio Emanuele Ii » → « II »."""
    from gtfs import tidy_name
    s = re.sub(r"\.(?=[A-Za-zÀ-ÿ]{3})", ". ", s)
    s = re.sub(r"(?<=[A-Za-z]{2})([aeiouAEIOU])['’`](?=$|[\s/),.-])", lambda m: m.group(1).translate(_ACC), s)  # « Ca' » reste
    if shout:
        s = tidy_name(s.upper())
    else:
        s = re.sub(r"\b[A-ZÀ-Ü]{4,}\b", lambda m: m.group(0) if m.group(0) in _KEEP else m.group(0).capitalize(), s)
    return re.sub(r"\b[IVX][ivx]+\b", lambda m: m.group(0).upper(), s)


def namer(conf: dict):
    """La correction d'un nom (arrêt ou terminus) ; un nom tout en capitales le reste, l'appli le remet en forme ensuite."""
    rules = [(re.compile(a, re.I), b) for a, b in (conf.get("names") or [])]
    short = [(re.compile(a, re.I), b) for a, b in _IT] if conf.get("italian") else []
    memo: dict[str, str] = {}

    def fix(n: str) -> str:
        if n not in memo:
            out = n
            for a, b in rules:
                out = a.sub(b, out)
            shout = out.isupper()  # avant de déplier « P.ZA » : sinon « Piazza DI Porta Maggiore »
            for a, b in short:
                out = a.sub(b, out)
            if conf.get("italian"):
                out = _italian(out, shout)
            memo[n] = re.sub(r"\s+", " ", out).strip(" -,") if out.strip(" -,") else ("" if out != n else n)
        return memo[n]
    return fix


def _last_stops(z: zipfile.ZipFile) -> dict[str, str]:
    """course → son dernier arrêt."""
    last: dict[str, tuple[int, str]] = {}
    with z.open("stop_times.txt") as f:
        r = csv.reader(io.TextIOWrapper(f, "utf-8-sig", newline=""))
        ix = {h.strip(): i for i, h in enumerate(next(r, []))}
        a, b, c = ix["trip_id"], ix["stop_id"], ix["stop_sequence"]
        for x in r:
            try:
                q = int(x[c])
                if q >= last.get(x[a], (-1, ""))[0]:
                    last[x[a]] = (q, x[b])
            except (IndexError, ValueError):
                continue
    return {k: v for k, (_, v) in last.items()}


def _mark(conf: dict) -> str:
    return f"{VERSION}|{sorted(conf.items(), key=str)}"


def is_ready(path: str, conf: dict) -> bool:
    """Ce fichier a-t-il déjà été mis au propre avec ces réglages ?"""
    with zipfile.ZipFile(path) as z:
        return MARK in z.namelist() and z.read(MARK).decode() == _mark(conf)


def prepare(path: str, conf: dict, modes: dict) -> bool:
    """Réécrit routes.txt, trips.txt et stops.txt du zip (ajoutés à la fin : le zip n'est pas recompressé, et c'est la dernière
    version d'un fichier qui est lue). `modes` : route_type → genre (gtfs.ROUTE_MODES). True si quelque chose a été fait."""
    if not conf:
        return False
    if is_ready(path, conf):
        return False
    mark = _mark(conf)
    with zipfile.ZipFile(path) as z:
        rh, routes = _table(z, "routes.txt")
        th, trips = _table(z, "trips.txt")
        sh, stops = _table(z, "stops.txt")
        last = _last_stops(z) if conf.get("heads") else {}  # « last », ou « missing » : seulement les courses sans terminus
    for col in ("route_short_name", "route_color", "route_text_color"):
        if col not in rh:
            rh.append(col)
            for r in routes:
                r.append("")
    n = len(rh)
    routes = [(r + [""] * n)[:n] for r in routes]
    ix = {h: i for i, h in enumerate(rh)}
    codes, colors, drop = conf.get("codes") or {}, conf.get("colors") or {}, set(conf.get("drop") or [])
    ti = th.index("route_id")
    used = Counter(t[ti] for t in trips if len(t) > ti)
    out, target, first = [], {}, {}
    # la plus empruntée d'abord : c'est elle qui garde son nom et son identifiant (à égalité, le plus petit)
    for r in sorted(routes, key=lambda r: (-used[r[ix["route_id"]]], r[ix["route_id"]])):
        rid = r[ix["route_id"]]
        code = r[ix["route_short_name"]].strip()
        if code in drop or (conf.get("merge") and not used[rid]):
            continue
        code = codes.get(code, code)
        if code in (conf.get("modes") or {}):
            r[ix["route_type"]] = conf["modes"][code]
        mode = modes.get(r[ix["route_type"]] if "route_type" in ix else "3", "bus")
        r[ix["route_short_name"]] = code
        fixed = colors.get(f"{mode}:{code}") or (colors.get(f"metro:M{code}") if mode == "metro" and code.isdigit() else None)  # Milan : « 1 »
        color = _hex(fixed or "") or _hex(r[ix["route_color"]])
        if not color or color in ("FFFFFF", "000000"):  # pas de couleur, ou du blanc sur blanc : celle du genre
            color = _hex(colors.get(mode) or "")
        r[ix["route_color"]] = color
        # le texte publié est gardé s'il se lit ; sinon (noir sur noir, jaune sur blanc…) on choisit
        txt = _hex(r[ix["route_text_color"]])
        r[ix["route_text_color"]] = text_on(color) if color and (fixed or not txt or txt == color or text_on(color) != txt) else txt
        if conf.get("merge") and code:
            k = (mode, code)
            if k in first:
                target[rid] = first[k]
                continue
            first[k] = rid
        out.append(r)
    fix = namer(conf)
    si, sn = sh.index("stop_id"), sh.index("stop_name")
    for x in stops:
        if len(x) > sn:
            x[sn] = fix(x[sn])
    name_of = {x[si]: x[sn] for x in stops if len(x) > sn}
    hi = th.index("trip_headsign") if "trip_headsign" in th else None
    if hi is None:
        th.append("trip_headsign")
        hi = len(th) - 1
    di = th.index("trip_id")
    own = {r[ix["route_id"]] for r in routes if r[ix["route_short_name"]] in (conf.get("keep_heads") or [])}
    for t in trips:
        t += [""] * (len(th) - len(t))
        end = name_of.get(last.get(t[di], ""), "") if conf.get("heads") == "last" and t[ti] not in own else ""
        t[hi] = end or fix(t[hi]) or name_of.get(last.get(t[di], ""), "")
    keep = {r[ix["route_id"]] for r in out}
    rows = []
    for t in trips:
        rid = target.get(t[ti], t[ti])
        if rid in keep:
            t[ti] = rid
            rows.append(t)
    st = os.stat(path)
    with warnings.catch_warnings():
        warnings.simplefilter("ignore")  # « Duplicate name » : voulu, voir plus haut
        with zipfile.ZipFile(path, "a", zipfile.ZIP_DEFLATED, compresslevel=1) as z:
            z.writestr("routes.txt", _dump(rh, out))
            z.writestr("trips.txt", _dump(th, rows))
            z.writestr("stops.txt", _dump(sh, stops))
            z.writestr(MARK, mark)
    os.utime(path, (st.st_atime, st.st_mtime))  # la date reste celle du téléchargement (rechargé une fois par jour)
    return True


if __name__ == "__main__":  # python gtfs_prep.py <fichier.zip>, les réglages sur l'entrée standard (voir server._gtfs_zip)
    import json
    import sys
    from gtfs import ROUTE_MODES
    prepare(sys.argv[1], json.loads(sys.stdin.read()), ROUTE_MODES)
