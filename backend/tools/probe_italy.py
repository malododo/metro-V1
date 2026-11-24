"""V10.5 — sonde des réseaux italiens avant de les ajouter à networks.json.

Pour chaque ville : les flux GTFS gratuits trouvés dans le catalogue de la Mobility Database (le cadre du flux contient
le centre de la ville) et les liens connus en plus. Pour chaque flux : téléchargé ou non, nombre d'arrêts près du
centre, modes (bus, tram, métro…), dernier jour d'horaires. Pour chaque direct (GTFS-RT) : nombre de courses lues et
part des courses retrouvées dans les horaires. Écrit data/italy_probe.json et un résumé lisible.

    python tools/probe_italy.py
"""
import asyncio
import csv
import io
import json
import math
import os
import sys
import time
import zipfile

import httpx

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.dirname(HERE))
import gtfs  # noqa: E402

CATALOG = "https://files.mobilitydatabase.org/feeds_v2.csv"

# Ville → centre et liens connus en plus du catalogue (producteurs, relevés le 24 novembre 2026).
CITIES = {
    "roma": {"city": "Roma", "center": [41.893, 12.483], "static": ["https://romamobilita.it/sites/default/files/rome_static_gtfs.zip"],
             "rt": ["https://romamobilita.it/sites/default/files/rome_rtgtfs_trip_updates_feed.pb"]},
    "milano": {"city": "Milano", "center": [45.464, 9.19], "static": ["https://dati.comune.milano.it/gtfs.zip"], "rt": []},
    "napoli": {"city": "Napoli", "center": [40.852, 14.268], "static": ["http://www.anm.it/google/google-transit.zip"], "rt": []},
    "torino": {"city": "Torino", "center": [45.07, 7.686], "static": ["https://www.gtt.to.it/open_data/gtt_gtfs.zip"],
               "rt": ["http://percorsieorari.gtt.to.it/das_gtfsrt/trip_update.aspx"]},
    "genova": {"city": "Genova", "center": [44.407, 8.934],
               "static": ["https://www.amt.genova.it/amt/GTFS/GTFS_AMT_GENOVA.zip",
                          "http://opendatagoogletransit.comune.genova.it/downloads/google_transit.zip"], "rt": []},
    "bologna": {"city": "Bologna", "center": [44.494, 11.343],
                "static": ["https://solweb.tper.it/web/tools/open-data/open-data-download.aspx?source=solweb.tper.it&filename=gommagtfsbo&format=zip",
                           "https://solweb.tper.it/web/tools/open-data/open-data-download.aspx?source=solweb.tper.it&filename=gommagtfsbo&version=20260122&format=zip"],
                "rt": []},
    "firenze": {"city": "Firenze", "center": [43.773, 11.255],
                "static": ["https://dati.toscana.it/dataset/8bb8f8fe-fe7d-41d0-90dc-49f2456180d1/resource/20813d08-a8dd-48ad-9fd5-38ca16a2fd79/download/48-urbanoareametropolitanafiorentina.gtfs"],
                "rt": []},
    "venezia": {"city": "Venezia", "center": [45.437, 12.333],
                "static": ["http://actv.avmspa.it/sites/default/files/attachments/opendata/navigazione/actv_nav.zip",
                           "http://actv.avmspa.it/sites/default/files/attachments/opendata/automobilistico/actv_aut.zip"], "rt": []},
    "mestre": {"city": "Mestre", "center": [45.49, 12.243],
               "static": ["http://actv.avmspa.it/sites/default/files/attachments/opendata/automobilistico/actv_aut.zip"], "rt": []},
    "palermo": {"city": "Palermo", "center": [38.116, 13.361], "static": [], "rt": []},
    "cagliari": {"city": "Cagliari", "center": [39.217, 9.113], "static": ["https://www.arstspa.info/arst-cagliari-it.zip"], "rt": []},
    # De réserve, si une ville ne passe pas la sonde.
    "bari": {"city": "Bari", "center": [41.117, 16.871], "static": [], "rt": []},
    "trieste": {"city": "Trieste", "center": [45.65, 13.777], "static": [], "rt": []},
    "verona": {"city": "Verona", "center": [45.438, 10.993], "static": [], "rt": []},
    "catania": {"city": "Catania", "center": [37.502, 15.087], "static": [], "rt": []},
}
NEAR_KM = 6
MODES = {"0": "tram", "1": "métro", "2": "train", "3": "bus", "4": "bateau", "5": "tram à câble", "6": "téléphérique",
         "7": "funiculaire", "11": "trolleybus", "12": "monorail"}


def km(a, b) -> float:
    la1, lo1, la2, lo2 = map(math.radians, (a[0], a[1], b[0], b[1]))
    h = math.sin((la2 - la1) / 2) ** 2 + math.cos(la1) * math.cos(la2) * math.sin((lo2 - lo1) / 2) ** 2
    return 6371 * 2 * math.asin(math.sqrt(h))


def rows(z: zipfile.ZipFile, name: str):
    names = {n.split("/")[-1]: n for n in z.namelist()}
    if name not in names:
        return []
    return csv.DictReader(io.TextIOWrapper(z.open(names[name]), encoding="utf-8-sig", errors="replace"))


def read_static(data: bytes, center) -> dict:
    z = zipfile.ZipFile(io.BytesIO(data))
    near = total = 0
    sample = []
    for r in rows(z, "stops.txt"):
        try:
            p = (float(r["stop_lat"]), float(r["stop_lon"]))
        except (KeyError, ValueError):
            continue
        total += 1
        if km(p, center) <= NEAR_KM:
            near += 1
            if len(sample) < 6 and (r.get("location_type") or "0") in ("0", "1"):
                sample.append(r.get("stop_name"))
    modes: dict[str, int] = {}
    for r in rows(z, "routes.txt"):
        rtp = (r.get("route_type") or "").strip()
        m = MODES.get(rtp, rtp)
        modes[m] = modes.get(m, 0) + 1
    end = ""
    for r in rows(z, "calendar.txt"):
        end = max(end, r.get("end_date") or "")
    if not end:
        for r in rows(z, "calendar_dates.txt"):
            end = max(end, r.get("date") or "")
    trips = {r.get("trip_id") for r in rows(z, "trips.txt")}
    agencies = [r.get("agency_name") for r in rows(z, "agency.txt")][:4]
    return {"stops": total, "near": near, "modes": modes, "end": end, "trips": len(trips), "agencies": agencies,
            "sample": sample, "_trips": trips}


async def fetch(c: httpx.AsyncClient, url: str) -> tuple[bytes | None, str]:
    try:
        r = await c.get(url, timeout=httpx.Timeout(120, connect=25))
        if r.status_code != 200:
            return None, f"HTTP {r.status_code}"
        return r.content, ""
    except Exception as e:  # noqa: BLE001
        return None, f"{type(e).__name__}: {e}"[:160]


def catalog_rows(text: str) -> list[dict]:
    out = []
    for r in csv.DictReader(io.StringIO(text)):
        if (r.get("location.country_code") or "").upper() != "IT":
            continue
        if (r.get("status") or "") in ("deprecated", "inactive"):
            continue
        if (r.get("urls.authentication_type") or "0") not in ("", "0"):
            continue  # clé demandée : pas gratuit au sens de la V10.5
        out.append(r)
    return out


def in_box(r: dict, p) -> bool:
    try:
        a, b = float(r["location.bounding_box.minimum_latitude"]), float(r["location.bounding_box.maximum_latitude"])
        c, d = float(r["location.bounding_box.minimum_longitude"]), float(r["location.bounding_box.maximum_longitude"])
    except (KeyError, ValueError):
        return False
    if b - a > 2.5 or d - c > 2.5:
        return False  # flux national ou régional trop large (trains)
    return a <= p[0] <= b and c <= p[1] <= d


async def main() -> None:
    t0 = time.time()
    report: dict = {"built": time.strftime("%Y-%m-%d %H:%M"), "cities": {}}
    async with httpx.AsyncClient(follow_redirects=True, headers={"User-Agent": "OptiGo/10.5 (+https://github.com/malododo/metro-V1)"}) as c:
        cat_raw, err = await fetch(c, CATALOG)
        cat = catalog_rows(cat_raw.decode("utf-8", "replace")) if cat_raw else []
        report["catalog"] = {"rows_it": len(cat), "error": err}
        for key, city in CITIES.items():
            ctr = city["center"]
            statics = [{"url": u, "from": "connu"} for u in city["static"]]
            rts = [{"url": u, "from": "connu"} for u in city["rt"]]
            ids = set()
            for r in cat:
                if r.get("data_type") == "gtfs" and in_box(r, ctr):
                    ids.add(r["id"])
                    for u in (r.get("urls.direct_download"), r.get("urls.latest")):
                        if u and u not in [s["url"] for s in statics]:
                            statics.append({"url": u, "from": r["id"], "provider": r.get("provider"), "name": r.get("name")})
            for r in cat:
                if r.get("data_type") == "gtfs_rt" and (set((r.get("static_reference") or "").split("|")) & ids or in_box(r, ctr)):
                    if "tu" in (r.get("entity_type") or "tu") and r.get("urls.direct_download"):
                        if r["urls.direct_download"] not in [x["url"] for x in rts]:
                            rts.append({"url": r["urls.direct_download"], "from": r["id"], "provider": r.get("provider"),
                                        "entity": r.get("entity_type")})
            all_trips: set = set()
            for s in statics[:10]:
                data, err = await fetch(c, s["url"])
                if not data:
                    s["error"] = err
                    continue
                try:
                    info = read_static(data, ctr)
                except Exception as e:  # noqa: BLE001
                    s["error"] = f"zip: {e}"[:160]
                    continue
                all_trips |= info.pop("_trips")
                s.update(info, size_mb=round(len(data) / 1e6, 1))
            for x in rts[:6]:
                data, err = await fetch(c, x["url"])
                if not data:
                    x["error"] = err
                    continue
                try:
                    tu = gtfs.parse_trip_updates(data)
                except Exception as e:  # noqa: BLE001
                    x["error"] = f"protobuf: {e}"[:160]
                    continue
                x["trips"] = len(tu)
                x["matched"] = len(set(tu) & all_trips)
                x["size_kb"] = round(len(data) / 1e3, 1)
            report["cities"][key] = {"city": city["city"], "center": ctr, "static": statics, "rt": rts}
            print(f"{key}: {len(statics)} horaires, {len(rts)} direct ({round(time.time() - t0)} s)", flush=True)
    os.makedirs(os.path.join(HERE, "..", "data"), exist_ok=True)
    with open(os.path.join(HERE, "..", "data", "italy_probe.json"), "w") as f:
        json.dump(report, f, ensure_ascii=False, indent=1)
    lines = []
    for key, v in report["cities"].items():
        lines.append(f"\n## {v['city']}")
        for s in v["static"]:
            if s.get("error"):
                lines.append(f"  ✗ {s['url'][:90]} — {s['error']}")
            elif "near" not in s:
                lines.append(f"  · {s['url'][:90]} [{s.get('from')}] pas essayé")
            else:
                lines.append(f"  ✓ {s['url'][:90]} [{s.get('from')}] {s['near']}/{s['stops']} arrêts près, fin {s['end']}, "
                             f"{s['size_mb']} Mo, {s['modes']}, {s['agencies'][:2]}, ex. {s['sample'][:3]}")
        for x in v["rt"]:
            if "trips" not in x and not x.get("error"):
                lines.append(f"  · direct {x['url'][:90]} pas essayé")
            elif x.get("error"):
                lines.append(f"  ✗ direct {x['url'][:90]} — {x['error']}")
            else:
                lines.append(f"  ✓ direct {x['url'][:90]} [{x.get('from')}] {x['trips']} courses, {x['matched']} retrouvées")
    txt = "\n".join(lines)
    print(txt)
    with open(os.path.join(HERE, "..", "data", "italy_probe.txt"), "w") as f:
        f.write(txt)


if __name__ == "__main__":
    asyncio.run(main())
