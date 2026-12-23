"""V14 lot 10 (23/12) : collecte des vraies données d'Italie et de Hong Kong, pour les brancher et les essayer.

Écrit tout dans le dossier donné : les horaires et le direct (deux lectures) de chaque ville d'Italie, les fichiers de
Hong Kong (MTR, KMB, Citybus, tram léger, fréquences du Transport Department) et les lignes d'OpenStreetMap.
"""
import asyncio
import gzip
import json
import os
import sys
import time
import urllib.parse

import httpx

OUT = sys.argv[1]
os.makedirs(OUT, exist_ok=True)
B = "https://proxy.busone.app"
IT = {
    "roma": (["https://romamobilita.it/sites/default/files/rome_static_gtfs.zip"],
             ["https://romamobilita.it/sites/default/files/rome_rtgtfs_trip_updates_feed.pb"]),
    "napoli": ([f"{B}/anm/gtfs.zip", "https://www.anm.it/google/google-transit.zip"], [f"{B}/anm/gtfs-rt/trip-updates.pb"]),
    "torino": ([f"{B}/gtt/gtfs.zip", "https://www.gtt.to.it/open_data/gtt_gtfs.zip"], [f"{B}/gtt/gtfs-rt/trip-updates.pb"]),
    "bologna": ([f"{B}/tper/gtfs.zip"], [f"{B}/tper/gtfs-rt/trip-updates.pb"]),
    "bari": ([f"{B}/amtab/gtfs.zip"], [f"{B}/amtab/gtfs-rt/trip-updates.pb"]),
    "venezia": ([f"{B}/actv-aut/gtfs.zip", "http://actv.avmspa.it/sites/default/files/attachments/opendata/automobilistico/actv_aut.zip"],
                [f"{B}/actv-aut/gtfs-rt/trip-updates.pb", "https://tpl.actv.it/aut/GTFSRT/tripUpdates"]),
    "venezia_nav": ([f"{B}/actv-nav/gtfs.zip", "http://actv.avmspa.it/sites/default/files/attachments/opendata/navigazione/actv_nav.zip"],
                    [f"{B}/actv-nav/gtfs-rt/trip-updates.pb", "https://tpl.actv.it/nav/GTFSRT/tripUpdates"]),
    "padova": ([f"{B}/biv/gtfs.zip"], [f"{B}/biv/gtfs-rt/trip-updates.pb"]),
    "trieste": ([f"{B}/TPLFVG/gtfs.zip"], [f"{B}/TPLFVG/gtfs-rt/trip-updates.pb"]),
    "firenze": ([f"{B}/toscana/gtfs.zip"], [f"{B}/toscana/gtfs-rt/trip-updates.pb"]),
    "verona": ([f"{B}/atv/gtfs.zip"], [f"{B}/atv/gtfs-rt/trip-updates.pb"]),
}
HK = {
    "mtr_lines.csv": "https://opendata.mtr.com.hk/data/mtr_lines_and_stations.csv",
    "lr_stops.csv": "https://opendata.mtr.com.hk/data/light_rail_routes_and_stops.csv",
    "mtr_dict.pdf": "https://opendata.mtr.com.hk/doc/Next_Train_DataDictionary_v1.7.pdf",
    "kmb_route.json": "https://data.etabus.gov.hk/v1/transport/kmb/route/",
    "kmb_stop.json": "https://data.etabus.gov.hk/v1/transport/kmb/stop",
    "kmb_route_stop.json": "https://data.etabus.gov.hk/v1/transport/kmb/route-stop",
    "ctb_route.json": "https://rt.data.gov.hk/v2/transport/citybus/route/ctb",
    "ctb_rs_1.json": "https://rt.data.gov.hk/v2/transport/citybus/route-stop/CTB/1/outbound",
    "ctb_eta.json": "https://rt.data.gov.hk/v2/transport/citybus/eta/CTB/001027/1",
    "ctb_batch.json": "https://rt.data.gov.hk/v1/transport/batch/stop-eta/CTB/001027?lang=en",
    "td_gtfs.zip": "https://static.data.gov.hk/td/pt-headway-en/gtfs.zip",
    "sched_TWL_TST.json": "https://rt.data.gov.hk/v1/transport/mtr/getSchedule.php?line=TWL&sta=TST&lang=en",
    "sched_EAL_ADM.json": "https://rt.data.gov.hk/v1/transport/mtr/getSchedule.php?line=EAL&sta=ADM&lang=en",
    "sched_AEL_HOK.json": "https://rt.data.gov.hk/v1/transport/mtr/getSchedule.php?line=AEL&sta=HOK&lang=en",
    "sched_TKL_NOP.json": "https://rt.data.gov.hk/v1/transport/mtr/getSchedule.php?line=TKL&sta=NOP&lang=en",
    "lr_600.json": "https://rt.data.gov.hk/v1/transport/mtr/lrt/getSchedule?station_id=600",
    "lr_600b.json": "https://rt.data.gov.hk/v1/transport/mtr/lrt/getSchedule?station_id=295",
}
H = {"User-Agent": "OptiGo/14 (+https://optigoing.fr)", "X-BusOne-Client": "OptiGo/14 optigo.app@gmail.com", "X-BusOne-Use": "personal"}
log = []


def note(*a):
    s = " ".join(str(x) for x in a)
    log.append(s)
    print(s, flush=True)


async def get(c, url, name):
    t0 = time.time()
    try:
        r = await c.get(url)
        note(name, r.status_code, len(r.content), f"{time.time() - t0:.2f}s", r.headers.get("content-type"), "last-mod", r.headers.get("last-modified"), "cache", r.headers.get("cache-control"), "etag", bool(r.headers.get("etag")))
        if r.status_code == 200:
            with open(os.path.join(OUT, name), "wb") as f:
                f.write(r.content)
            return True
    except Exception as e:  # noqa: BLE001
        note(name, "ÉCHEC", type(e).__name__, e)
    return False


async def main():
    async with httpx.AsyncClient(timeout=120, follow_redirects=True, headers=H) as c:
        for n, u in HK.items():
            await get(c, u, "hk_" + n)
        for city, (st, rt) in IT.items():
            for u in st:
                if await get(c, u, f"it_{city}.zip"):
                    break
            for turn in (1, 2):
                for i, u in enumerate(rt):
                    await get(c, u, f"it_{city}_rt{i}_{turn}.pb")
                if turn == 1:
                    await asyncio.sleep(2)
        # les lignes de Hong Kong dans OpenStreetMap : relations, voies, et gares
        q = ('[out:json][timeout:300];(relation["type"="route"]["route"~"^(subway|train|light_rail|tram|monorail)$"](22.14,113.82,22.57,114.42););'
             'out body geom;node["railway"~"^(station|halt|stop|tram_stop)$"](22.14,113.82,22.57,114.42);out;')
        for ep in ("https://overpass-api.de/api/interpreter", "https://overpass.kumi.systems/api/interpreter"):
            try:
                r = await c.post(ep, data={"data": q}, timeout=330)
                note("osm hk", ep, r.status_code, len(r.content))
                if r.status_code == 200:
                    with gzip.open(os.path.join(OUT, "hk_osm.json.gz"), "wb") as f:
                        f.write(r.content)
                    break
            except Exception as e:  # noqa: BLE001
                note("osm hk", ep, e)
    with open(os.path.join(OUT, "journal.txt"), "w") as f:
        f.write("\n".join(log))


asyncio.run(main())
