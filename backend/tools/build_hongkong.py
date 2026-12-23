"""V14 lot 10 (VILLE-02) : Hong Kong, réuni dans un seul fichier au format des autres villes (GTFS), une fois par semaine sur
GitHub (.github/workflows/hongkong.yml, branche « hongkong »).

Hong Kong ne publie pas ses horaires de métro : seulement les prochains trains, station par station. Ce fichier dit donc
où sont les stations, quelles lignes y passent, dans quel sens et par quel chemin ; ses courses ne roulent aucun jour
(service « JAMAIS ») : aucune heure prévue ne peut en sortir. Les minutes viennent du direct (backend/hongkong.py), et la
fiche des bus de « hk_horaires.json » (premier, dernier, fréquence au départ du terminus), rangé dans le même zip.

Sources (licence data.gov.hk) :
- lignes, arrêts, fréquences : MTR, KMB, Citybus et le Transport Department, réunis par hkbus/hk-bus-crawling ;
- tracés des bus : Transport Department (CSDI), réunis par hkbus/route-waypoints ;
- stations et couleurs du métro : OpenStreetMap (ODbL).

    python tools/build_hongkong.py <hk-bus-crawling> <route-waypoints> <osm.json.gz> <sortie.zip>
"""
from __future__ import annotations

import collections
import csv
import gzip
import io
import json
import math
import os
import re
import sys
import zipfile

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.dirname(HERE))
from lines import simplify  # noqa: E402

LINES = {  # code → (nom, couleur officielle, texte)
    "AEL": ("Airport Express", "00888A", "FFFFFF"), "TCL": ("Tung Chung Line", "F7943E", "111111"),
    "TML": ("Tuen Ma Line", "923011", "FFFFFF"), "TKL": ("Tseung Kwan O Line", "7D499D", "FFFFFF"),
    "EAL": ("East Rail Line", "53B7E8", "111111"), "SIL": ("South Island Line", "B6BD00", "111111"),
    "TWL": ("Tsuen Wan Line", "ED1D24", "FFFFFF"), "ISL": ("Island Line", "007DC5", "FFFFFF"),
    "KTL": ("Kwun Tong Line", "00AB4E", "FFFFFF"), "DRL": ("Disneyland Resort Line", "F173AC", "111111"),
}
BUS = {"KMB": ("D9001B", "FFFFFF"), "CTB": ("FFD400", "111111"), "KMB+CTB": ("D9001B", "FFFFFF")}
UPPER = {"MTR", "BBI", "KMB", "HK", "HKIA", "II", "III", "IV", "YMCA", "YWCA", "PTI", "HKU", "CUHK", "HKUST", "IVE", "GTC", "BMW", "TV", "TVB", "LRT", "PLA", "SKH", "TWGHS", "NTEAA", "DSD",
         "HKSKH", "CCC", "PLK", "EMSD", "KMC", "HZMB", "HSBC", "THEI", "VTC", "HSUHK", "BHKAEC", "II-III", "N", "S", "E", "W", "NO"}
LOWER = {"of", "the", "and", "at", "to", "in", "on", "near", "via", "for", "from", "by", "or", "de"}


def title(s: str) -> str:
    """« TSIM SHA TSUI BBI - MIDDLE ROAD (TS101) » → « Tsim Sha Tsui BBI - Middle Road » (le code de l'arrêt n'aide personne)."""
    s = re.sub(r"\s*\([A-Z]{2}\d{3}[A-Z]?\)\s*$", "", re.sub(r"\s+", " ", (s or "").replace("<br>", " ")).strip())
    s = re.sub(r"^\[[^\]]*\]\s*", "", s)  # « [KMB Tour HK] TSIM SHA TSUI… »
    letters = [c for c in s if c.isalpha()]
    if not letters or not all(c.isupper() for c in letters):
        return s
    out = []
    for i, w in enumerate(re.split(r"([ \-/(,.]+)", s)):
        if not w or not w[0].isalnum() or w in UPPER or re.fullmatch(r"[A-Z]?\d+[A-Z]?", w):
            out.append(w)
        elif i and w.lower() in LOWER:
            out.append(w.lower())
        else:
            out.append(w[0].upper() + w[1:].lower())
    return "".join(out)


def dist_m(a, b) -> float:
    k = math.cos(math.radians(a[0]))
    return math.hypot((a[0] - b[0]) * 111320, (a[1] - b[1]) * 111320 * k)


def osm_stations(path: str) -> dict:
    """Code de station MTR → position de sa gare dans OpenStreetMap (le milieu de ses quais)."""
    pts = collections.defaultdict(list)
    for e in json.load(gzip.open(path))["elements"]:
        if e.get("type") == "node":
            r = (e.get("tags") or {}).get("ref") or ""
            for c in re.split(r"[;, ]+", r):
                if re.fullmatch(r"[A-Z]{3}", c):
                    pts[c].append((e["lat"], e["lon"]))
    return {c: (sum(p[0] for p in ps) / len(ps), sum(p[1] for p in ps) / len(ps)) for c, ps in pts.items()}


def osm_tracks(path: str) -> dict:
    """Référence (« EAL », « 610 ») → les parcours d'OpenStreetMap, chacun en un seul trait continu sur ses voies."""
    out = collections.defaultdict(list)
    for e in json.load(gzip.open(path))["elements"]:
        t = e.get("tags") or {}
        if e.get("type") != "relation" or t.get("route") not in ("subway", "light_rail") or "MTR" not in (t.get("operator") or "") + (t.get("name") or "") + (t.get("network") or ""):
            continue
        ways = [[(p["lon"], p["lat"]) for p in m.get("geometry") or [] if p] for m in e.get("members") or []
                if m.get("type") == "way" and not (m.get("role") or "").startswith(("platform", "stop"))]
        pts = follow([w for w in ways if len(w) > 1])
        if len(pts) > 1:
            out[t.get("ref") or ""].append(pts)
    return out


def follow(ways: list) -> list:
    """Les voies d'un parcours mises bout à bout, chacune dans le bon sens. Un trou de plus de 400 m : le parcours est refusé."""
    if not ways:
        return []
    gap = lambda a, b: dist_m((a[1], a[0]), (b[1], b[0]))  # noqa: E731
    first = ways[0]
    if len(ways) > 1 and min(gap(first[0], p) for p in (ways[1][0], ways[1][-1])) < min(gap(first[-1], p) for p in (ways[1][0], ways[1][-1])):
        first = first[::-1]
    out = list(first)
    for w in ways[1:]:
        if gap(out[-1], w[-1]) < gap(out[-1], w[0]):
            w = w[::-1]
        if gap(out[-1], w[0]) > 400:
            return []
        out += w[1:] if gap(out[-1], w[0]) < 1 else w
    return out


def rail_shape(tracks: dict, ref: str, stops: list) -> list:
    """La portion du parcours qui passe par ces stations, dans leur ordre ; [] si aucune ne les suit toutes à moins de 300 m."""
    best = None
    for pts in tracks.get(ref) or []:
        ring = dist_m((pts[0][1], pts[0][0]), (pts[-1][1], pts[-1][0])) < 60  # une ligne en boucle (705, 706) part d'où l'on veut
        for q in (pts + pts[1:], pts[::-1] + pts[::-1][1:]) if ring else (pts, pts[::-1]):
            at, far, ok = 0, 0.0, True
            idx = []
            for _, la, lo in stops:
                # le point le plus proche, sans jamais revenir en arrière (une boucle passe deux fois au même endroit)
                ds = [(dist_m((la, lo), (y, x)), i) for i, (x, y) in enumerate(q[at:], at)]
                if not ds:
                    ok = False
                    break
                near = min(ds)[0]
                d, i = next((d, i) for d, i in ds if d <= near + 40)
                while i + 1 < len(q) and dist_m((la, lo), (q[i + 1][1], q[i + 1][0])) < d:
                    i += 1
                    d = dist_m((la, lo), (q[i][1], q[i][0]))
                far = max(far, d)
                at = i
                idx.append(i)
            if ok and far < 300 and idx[-1] > idx[0]:
                score = (far, len(q))
                if best is None or score < best[0]:
                    best = (score, q[idx[0]:idx[-1] + 1])
    return best[1] if best else []


def day_kinds(mask: list) -> list[str]:
    """[dim, lun, mar, …] → « week », « sat », « sun » (un service de semaine roule au moins trois jours ouvrés)."""
    m = [str(x) == "1" for x in mask]
    return (["week"] if sum(m[1:6]) >= 3 else []) + (["sat"] if m[6] else []) + (["sun"] if m[0] else [])


def mins(t: str, after: int = 0) -> int:
    v = int(t[:2]) * 60 + int(t[2:4])
    return v + 1440 if v < after else v


def freq_table(freq: dict, days: dict) -> dict:
    """Les départs du terminus par type de jour : [[de, à, toutes les x secondes], …] ; un départ seul : [t, t, 0]."""
    out: dict = {}
    for svc, tab in (freq or {}).items():
        for kind in day_kinds(days.get(svc) or ["0"] * 7):
            for a, v in tab.items():
                t = mins(a)
                t += 1440 if t < 180 else 0  # 0 h 30 finit la journée de la veille
                if v:
                    out.setdefault(kind, []).append([t, mins(v[0], t), int(v[1])])
                else:
                    out.setdefault(kind, []).append([t, t, 0])
    return {k: sorted(v) for k, v in out.items()}


def merge_tables(a: dict, b: dict) -> dict:
    return {k: sorted({tuple(x) for x in (a.get(k) or []) + (b.get(k) or [])}) for k in {*a, *b}}


def main(crawl: str, wp: str, osm: str, out: str) -> None:
    d = json.load(open(os.path.join(crawl, "routeFareList.min.json"), encoding="utf-8"))
    routes_in, stops_in, twins = d["routeList"], d["stopList"], d["stopMap"]
    where, tracks = osm_stations(osm), osm_tracks(osm)
    # les numéros exploités ensemble par KMB et Citybus (tunnels) : une seule ligne
    joint = {r["route"] for r in routes_in.values() if {"kmb", "ctb"} <= set(r["co"])}
    flip: dict[str, bool] = {}  # Citybus appelle « aller » ce que KMB appelle « retour », selon la ligne
    for r in routes_in.values():
        b = r.get("bound") or {}
        if "kmb" in b and "ctb" in b:
            flip[r["route"]] = b["kmb"] != b["ctb"]
    lines: dict[str, list] = {}
    trips: list[tuple] = []       # (route, direction, terminus, [arrêts], copies, tracé)
    used: dict[str, tuple] = {}   # arrêt → (nom, lat, lon)
    times: dict[str, dict] = {}
    shapes: dict[str, list] = {}
    skipped = collections.Counter()

    def name_of(sid: str) -> str:
        return title((stops_in.get(sid) or {}).get("name", {}).get("en") or "")

    # un même arrêt chez KMB et chez Citybus : le même nom (celui de Citybus, écrit normalement), donc la même station
    alias: dict[str, str] = {}
    for sid, tw in twins.items():
        for co, other in tw:
            if co == "ctb" and len(sid) == 16 and sid in stops_in and other in stops_in:
                a, b = stops_in[sid]["location"], stops_in[other]["location"]
                if dist_m((a["lat"], a["lng"]), (b["lat"], b["lng"])) <= 80:
                    alias.setdefault(sid, other)

    def stop(co: str, sid: str) -> str:
        key = f"{co}:{sid.removeprefix('LR') if co == 'LR' else sid}"
        if key not in used:
            loc = stops_in[sid]["location"]
            p = (float(loc["lat"]), float(loc["lng"]))
            if co == "MTR":
                q = where.get(sid)
                if q and dist_m(p, q) < 600:
                    p = q
                else:
                    skipped[f"{sid} sans position OpenStreetMap"] += 1
            used[key] = (name_of(alias.get(sid, sid)) or name_of(sid), *p)
        return key

    for r in routes_in.values():
        co, no, st = r["co"], str(r["route"]), str(r.get("serviceType") or "1")
        orig, dest = title(r["orig"]["en"]), title(r["dest"]["en"])
        if "mtr" in co and no in LINES:
            rid = f"MTR:{no}"
            lines[rid] = [no, LINES[no][0], "1", LINES[no][1], LINES[no][2]]
            trips.append((rid, 0 if r["bound"]["mtr"].endswith("UT") else 1, dest, [stop("MTR", s) for s in r["stops"]["mtr"]], 5 if st == "1" else 1, ""))
        elif "lightRail" in co:
            if not re.fullmatch(r"\d{3}P?", no):  # « 506P* », « SPR » : des services exceptionnels, jamais dans le direct
                continue
            rid = f"LR:{no}"
            lines[rid] = [no, "Light Rail", "0", "", ""]
            trips.append((rid, 0 if r["bound"]["lightRail"] == "O" else 1, dest, [stop("LR", s) for s in r["stops"]["lightRail"]], 5 if st == "1" else 1, ""))
        elif "kmb" in co or "ctb" in co:
            who = "KMB+CTB" if no in joint else "KMB" if "kmb" in co else "CTB"
            rid = f"{who}:{no}"
            lines[rid] = [no, "KMB · Citybus" if who == "KMB+CTB" else "KMB" if who == "KMB" else "Citybus", "3", *BUS[who]]
            b = r.get("bound") or {}
            way = b.get("kmb") or b.get("ctb") or "O"
            if "kmb" not in b and flip.get(no):
                way = "I" if way == "O" else "O"
            di = 0 if way.startswith("O") else 1
            shp = ""
            gid = r.get("gtfsId")
            if gid:
                bo = b.get("ctb") or b.get("kmb") or "O"
                for f in (f"{gid}-{bo[0]}.json", f"{gid}-{'I' if bo[0] == 'O' else 'O'}.json"):
                    if os.path.exists(os.path.join(wp, f)):
                        shp = f[:-5]
                        break
            first = True
            for c in ("kmb", "ctb"):
                if c in r["stops"]:
                    seq = [stop(c.upper(), s) for s in r["stops"][c] if s in stops_in]
                    if len(seq) < 2:
                        continue
                    ok = shp if shp and shape_of(wp, shp, shapes, [used[s] for s in seq]) else ""
                    trips.append((rid, di, dest, seq, (5 if st == "1" else 1) if first else 1, ok))
                    first = False
            tab = freq_table(r.get("freq"), d["serviceDayMap"])
            if tab:
                k = f"{di}|{dest}"
                old = times.setdefault(rid, {}).get(k)
                times[rid][k] = {"from": orig, "st": st, "days": tab} if not old else {**old, "days": merge_tables(old["days"], tab)}
    # les vraies voies du métro et du tram (sans elles, les stations sont trop loin les unes des autres pour deviner le chemin)
    for n, (rid, di, dest, seq, copies, shp) in enumerate(trips):
        if rid.startswith(("MTR:", "LR:")):
            pts = rail_shape(tracks, lines[rid][0], [used[x] for x in seq])
            if pts:
                key = f"{rid}|{di}|{dest}|{len(seq)}"
                shapes[key] = pts
                trips[n] = (rid, di, dest, seq, copies, key)
            else:
                skipped[f"{lines[rid][0]} vers {dest} sans voies"] += 1
    for f in ("AEL", "TCL", "TML", "TKL", "EAL", "SIL", "TWL", "ISL", "KTL", "DRL"):
        assert f"MTR:{f}" in lines, f"la ligne {f} manque"
    on = sum(1 for x in shapes if "|" in x)
    assert on >= 40, f"seulement {on} parcours de métro et de tram sur leurs voies : le fichier d'avant reste"
    # la couleur de chaque ligne du tram, celle d'OpenStreetMap (la même que sur ses plans)
    lr = {}
    for e in json.load(gzip.open(osm))["elements"]:
        t = e.get("tags") or {}
        if e.get("type") == "relation" and t.get("route") == "light_rail" and t.get("ref") and re.fullmatch(r"#[0-9A-Fa-f]{6}", t.get("colour") or ""):
            lr.setdefault(t["ref"], t["colour"][1:].upper())
    from gtfs_prep import text_on
    for rid, ln in lines.items():
        if rid.startswith("LR:"):
            c = lr.get(ln[0]) or lr.get(ln[0] + "P") or "C8A600"
            c = {"000000": "5B5B5B"}.get(c, c)
            ln[3], ln[4] = c, text_on(c)

    def table(head: list, rows) -> str:
        buf = io.StringIO()
        w = csv.writer(buf, lineterminator="\n")
        w.writerow(head)
        w.writerows(rows)
        return buf.getvalue()
    tr, stt, n = [], [], 0
    for rid, di, dest, seq, copies, shp in trips:
        for _ in range(copies):
            n += 1
            tid = f"hk{n}"
            tr.append([rid, "JAMAIS", tid, dest, di, shp])
            stt += [[tid, "12:00:00", "12:00:00", s, k + 1] for k, s in enumerate(seq)]
    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED, compresslevel=9) as z:
        z.writestr("agency.txt", table(["agency_id", "agency_name", "agency_url", "agency_timezone"],
                                       [["HK", "Hong Kong (data.gov.hk)", "https://data.gov.hk", "Asia/Hong_Kong"]]))
        z.writestr("routes.txt", table(["route_id", "agency_id", "route_short_name", "route_long_name", "route_type", "route_color", "route_text_color"],
                                       [[rid, "HK", ln[0], ln[1], ln[2], ln[3], ln[4]] for rid, ln in lines.items()]))
        z.writestr("stops.txt", table(["stop_id", "stop_name", "stop_lat", "stop_lon"], [[k, v[0], f"{v[1]:.6f}", f"{v[2]:.6f}"] for k, v in used.items()]))
        z.writestr("trips.txt", table(["route_id", "service_id", "trip_id", "trip_headsign", "direction_id", "shape_id"], tr))
        z.writestr("stop_times.txt", table(["trip_id", "arrival_time", "departure_time", "stop_id", "stop_sequence"], stt))
        z.writestr("calendar.txt", table(["service_id", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday", "start_date", "end_date"],
                                         [["JAMAIS", 0, 0, 0, 0, 0, 0, 0, "20200101", "20991231"]]))
        z.writestr("shapes.txt", table(["shape_id", "shape_pt_lat", "shape_pt_lon", "shape_pt_sequence"],
                                       [[s, f"{y:.6f}", f"{x:.6f}", i] for s, pts in shapes.items() for i, (x, y) in enumerate(pts)]))
        z.writestr("hk_horaires.json", json.dumps({"lines": times, "flip": sorted(k for k, v in flip.items() if v)}, ensure_ascii=False, separators=(",", ":")))
    c = collections.Counter(x[2] for x in lines.values())
    print(f"Hong Kong : {c['1']} métros, {c['0']} trams, {c['3']} bus ; {len(used)} arrêts ; {len(trips)} parcours ; {len(shapes)} tracés de bus ; "
          f"{len(times)} lignes de bus avec leurs fréquences ; {sum(1 for x in shapes if "|" in x)} parcours sur leurs voies ; zip {os.path.getsize(out) / 1e6:.1f} Mo ; {dict(skipped)}")


def shape_of(wp: str, key: str, shapes: dict, stops: list) -> bool:
    """Le vrai chemin du bus, simplifié à 3 m ; refusé s'il passe à plus de 150 m d'un arrêt sur cinq (mauvaise ligne)."""
    if key not in shapes:
        g = json.load(open(os.path.join(wp, key + ".json"), encoding="utf-8"))["features"][0]["geometry"]
        parts = g["coordinates"] if g["type"] == "MultiLineString" else [g["coordinates"]]
        pts: list = []
        for p in parts:
            for x in p:
                if not pts or pts[-1] != (x[0], x[1]):
                    pts.append((x[0], x[1]))
        shapes[key] = simplify(pts, 3.0) if len(pts) > 2 else pts
    pts = shapes[key]
    if len(pts) < 2:
        shapes.pop(key)
        return False
    far = 0
    for _, la, lo in stops:
        k = math.cos(math.radians(la))
        best = 1e9
        for (ax, ay), (bx, by) in zip(pts, pts[1:]):
            dx, dy = (bx - ax) * k, by - ay
            L = dx * dx + dy * dy
            t = max(0.0, min(1.0, (((lo - ax) * k) * dx + (la - ay) * dy) / L)) if L else 0.0
            best = min(best, math.hypot((ax - lo) * k + t * dx, ay - la + t * dy) * 111320)
        far += best > 150
    return far * 5 <= len(stops)


if __name__ == "__main__":
    main(*sys.argv[1:5])
