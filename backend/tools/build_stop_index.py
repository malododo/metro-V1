"""Index léger des stations de chaque réseau en données ouvertes (backend/data/stops/<réseau>.json.gz).

Lancé chaque semaine par GitHub (.github/workflows/stops.yml) : télécharge le GTFS de chaque réseau de networks.json,
garde les stations, leurs lignes et les terminus de chaque sens. Le serveur s'en sert pour chercher une station ou
trouver les arrêts proches sans charger tout le réseau (Lyon et Milan font 300 Mo une fois décompressés).

    python tools/build_stop_index.py                      # tous les réseaux
    python tools/build_stop_index.py nancy zest           # seulement ceux-là
    python tools/build_stop_index.py --probe "nancy:Washington Foch" --probe "lyon:Bellecour"
"""
from __future__ import annotations

import argparse
import gzip
import json
import os
import sys
import tempfile
import time
from datetime import date

import httpx

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.dirname(HERE))
from gtfs import ROUTE_MODES, Gtfs, StopIndex, build_index  # noqa: E402
from gtfs_prep import headers_for, prepare  # noqa: E402

NETWORKS = {k: v for k, v in json.load(open(os.path.join(HERE, "..", "networks.json"), encoding="utf-8")).items() if not k.startswith("_")}
# 8.0 : l'Île-de-France aussi (ses horaires restent ceux de PRIM) : seulement pour la carte, les stations et leurs lignes
NETWORKS["idf"] = {"static": ["https://www.data.gouv.fr/api/1/datasets/r/d34a4b53-5d6d-41b5-9cd9-bb738637b7e9",
                              "https://eu.ftp.opendatasoft.com/stif/GTFS/IDFM-gtfs.zip"]}
OUT = os.path.join(HERE, "..", "data", "stops")
UA = {"User-Agent": "QuaiDheure/5.0 (github.com/malododo/metro-V1)"}


def download(urls: list[str], dest: str) -> str:
    """10.0 : chaque lien est essayé trois fois (5 s puis 30 s d'attente) quand le serveur coupe ou ne répond pas ;
    une erreur 4xx passe tout de suite au lien suivant."""
    err = None
    for u in urls:
        for attempt in range(3):
            try:
                # 20 s pour se connecter (un serveur muet ne bloque plus 3 minutes), 180 s pour lire
                with httpx.stream("GET", u, follow_redirects=True, timeout=httpx.Timeout(180, connect=20), headers={**UA, **headers_for(u)}) as r:
                    r.raise_for_status()
                    with open(dest, "wb") as f:
                        for chunk in r.iter_bytes(1 << 20):
                            f.write(chunk)
                if os.path.getsize(dest) < 1000:
                    raise RuntimeError("fichier vide")
                return u
            except Exception as e:  # noqa: BLE001
                err = e
                print(f"  ✗ {u.split('?')[0]} : {e}")
                code = getattr(getattr(e, "response", None), "status_code", 0) or 0
                if 400 <= code < 500 or attempt == 2:
                    break
                time.sleep((5, 30)[attempt])
    raise RuntimeError(f"aucun lien ne répond ({err})")


def build(net: str, meta: dict) -> dict:
    t0 = time.time()
    with tempfile.TemporaryDirectory() as d:
        path = os.path.join(d, f"{net}.zip")
        url = download(meta["static"], path)
        size = os.path.getsize(path)
        prepare(path, meta.get("prep"), ROUTE_MODES)  # V14 lot 10 : les corrections de networks.json
        g = Gtfs(path, None, meta.get("remap"))
    data = build_index(g)
    ends = [b for _, _, b in g.calendar.values()] + list(g.exceptions)
    data = {"net": net, "built": date.today().isoformat(), "valid_to": max(ends) if ends else None, "source": url.split("?")[0],
            "zip_mb": round(size / 1e6, 1), **data}
    os.makedirs(OUT, exist_ok=True)
    raw = json.dumps(data, ensure_ascii=False, separators=(",", ":")).encode()
    dest = os.path.join(OUT, f"{net}.json.gz")
    # 10.0 : un index qui n'a pas changé (hors date de fabrication) n'est pas réécrit : le dépôt ne grossit pas chaque
    # semaine de plusieurs centaines de fichiers identiques
    try:
        old = json.loads(gzip.decompress(open(dest, "rb").read()))
        same = {k: v for k, v in old.items() if k != "built"} == {k: v for k, v in json.loads(raw).items() if k != "built"}
    except Exception:  # noqa: BLE001 (pas encore d'index, ou illisible)
        same = False
    if not same:
        with open(dest, "wb") as f:
            f.write(gzip.compress(raw, compresslevel=9, mtime=0))
    modes = {}
    for r in data["routes"]:
        modes[r[3]] = modes.get(r[3], 0) + 1
    print(f"✓ {net}: {len(data['stations'])} stations, {len(data['routes'])} lignes {modes}, zip {data['zip_mb']} Mo, "
          f"index {len(raw) // 1024} ko, valable jusqu'au {data['valid_to']} ({time.time() - t0:.0f} s)")
    return data


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("nets", nargs="*")
    ap.add_argument("--probe", action="append", default=[], help="réseau:recherche, vérifiée après coup")
    a = ap.parse_args()
    failed = []
    for net in a.nets or list(NETWORKS):
        print(f"— {net}")
        try:
            build(net, NETWORKS[net])
        except Exception as e:  # noqa: BLE001
            print(f"✗ {net}: {e}")
            failed.append(net)
    bad_probe = False
    for p in a.probe:
        net, q = p.split(":", 1)
        f = os.path.join(OUT, f"{net}.json.gz")
        if not os.path.exists(f):
            print(f"? {p}: pas d'index")
            continue
        ix = StopIndex(json.loads(gzip.open(f).read()))
        hits = ix.search(q, 5)
        print(f"🔎 {net} « {q} » → " + (" | ".join(f"{h['name']} [{', '.join(l['code'] for l in h['lines'])}]" for h in hits) or "RIEN"))
        if hits:
            h = hits[0]
            for l in h["lines"][:3]:
                print(f"     {l['code']} : " + " / ".join(gp["name"] for gp in ix.direction_groups(h["id"], l["id"])))
        bad_probe |= not hits
    if failed:
        print("Réseaux en échec : " + ", ".join(failed))
    if bad_probe:
        print("::warning::Une recherche de contrôle n'a rien trouvé (voir 🔎 ci-dessus)")
    sys.exit(1 if len(failed) == len(a.nets or NETWORKS) else 0)


if __name__ == "__main__":
    main()
