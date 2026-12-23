"""V11 (1/12) : les cartes de toutes les grandes villes préparées par GitHub (workflow cartes.yml), plus par le serveur.

Même calcul que le serveur (server._network_build1 et server._region_stops_build1), mêmes noms de fichiers : le serveur
les reçoit par la branche « cartes » (deploy/update.sh) et les sert tels quels (MAP_PREBUILT_DIR). Il n'a plus à lire
les horaires des réseaux ni à garder leurs tracés en mémoire pour la carte.

Usage : python build_maps.py <dossier de sortie>
"""
import asyncio
import gzip
import json
import os
import sys
import time

OUT = os.path.abspath(sys.argv[1] if len(sys.argv) > 1 else "cartes-out")
os.makedirs(OUT, exist_ok=True)
os.environ["MAP_CACHE_DIR"] = OUT
os.environ["MAP_CACHE_MAX_MB"] = "4000"
os.environ.setdefault("MONGO_URL", "mongodb://localhost:27017")
os.environ.setdefault("DB_NAME", "cartes")
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import server as S  # noqa: E402

WANT = ("metro", "rer", "train", "tram")


async def one_city(net: str) -> str:
    n = S.NETWORKS.get(net)
    if not n:
        return f"{net} : inconnu"
    lat, lon = n["center"]
    nets = S.networks_at(lat, lon)[:3]
    key = f"v3:{','.join(nets)}:{','.join(WANT)}"
    t0 = time.time()
    body = {"loading": True}
    for _ in range(40):  # les tracés des réseaux voisins se lisent en arrière-plan : on redemande jusqu'à ce qu'ils soient là
        gz, _ = await S._network_build1(lat, lon, nets, WANT, key)
        body = json.loads(gzip.decompress(gz))
        if not body.get("loading"):
            break
        await asyncio.sleep(15)
    lines = sum(1 for f in body.get("features", []) if f["properties"].get("kind") == "line")
    try:
        await S._region_stops_build1(lat, lon, nets, ",".join(nets), force=True)
        region = "arrêts ok"
    except Exception as e:  # noqa: BLE001
        region = f"arrêts : {e}"
    S._traces_trim()
    return f"{net} ({','.join(nets)}) : {lines} lignes, {'PRÊT' if not body.get('loading') else 'INCOMPLET'}, {region}, {time.time() - t0:.0f} s"


async def main() -> None:
    S.TRACES_KEEP = 10
    report = []
    only = os.environ.get("SEULEMENT", "").split()  # quelques villes (essais) ; vide : toutes
    for net in [n for n in S.HEAVY_NETWORKS if not only or n in only]:
        try:
            r = await one_city(net)
        except Exception as e:  # noqa: BLE001
            r = f"{net} : ÉCHEC {e}"
        print(r, flush=True)
        report.append(r)
    with open(os.path.join(OUT, "LISEZ-MOI.txt"), "w") as f:
        f.write("Cartes préparées par GitHub (backend/build_maps.py), " + time.strftime("%Y-%m-%d %H:%M UTC", time.gmtime()) + "\n")
        f.write("\n".join(report) + "\n")


if __name__ == "__main__":
    asyncio.run(main())
