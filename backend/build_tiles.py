"""V12 (1/12) : les lignes et les stations de la carte en tuiles vectorielles (comme le fond de carte).

Lit les réseaux préparés par build_maps.py (un fichier .json.gz par ville), les rassemble sans doublon et écrit un seul
GeoJSON (une ligne par objet) que tippecanoe transforme en net.mbtiles (couche « net », zooms 6 à 14). Le serveur sert
ces tuiles (/api/map/tiles/{z}/{x}/{y}.pbf) ; le moteur de carte du téléphone les dessine lui-même, pendant le geste.

Usage : python build_tiles.py <dossier des cartes> <fichier GeoJSON de sortie>
"""
import glob
import gzip
import json
import os
import sys

src, out = sys.argv[1], sys.argv[2]
seen = set()
n_files = n_feats = 0
with open(out, "w") as f:
    for p in sorted(glob.glob(os.path.join(src, "*.json.gz"))):
        try:
            d = json.loads(gzip.decompress(open(p, "rb").read()))
        except Exception:  # noqa: BLE001 — les arrêts des régions ont un autre format : on les saute
            continue
        if not isinstance(d, dict) or d.get("type") != "FeatureCollection" or d.get("loading"):
            continue
        n_files += 1
        for x in d.get("features", []):
            pr = x.get("properties") or {}
            k = (pr.get("kind"), pr.get("id"), pr.get("code"), pr.get("mode"), json.dumps(x["geometry"]["coordinates"])[:200])
            if k in seen:
                continue
            seen.add(k)
            # tippecanoe : rangs et profondeurs gardés tels quels ; les stations au-dessus des lignes
            x["tippecanoe"] = {"layer": "net", "minzoom": 6}
            f.write(json.dumps(x, ensure_ascii=False, separators=(",", ":")) + "\n")
            n_feats += 1
print(f"{n_files} réseaux, {n_feats} objets → {out}")
