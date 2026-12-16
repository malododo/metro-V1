"""16/12 (Malo : « fidèle au tracé des lignes ») : les vraies voies des lignes de métro, tram, RER et train, lues dans
OpenStreetMap, pour remplacer les tracés grossiers des fichiers d'horaires (lines.refine_osm).

Sur GitHub (workflow Cartes) : l'extrait d'OpenStreetMap (Geofabrik) est d'abord réduit par osmium aux relations
« route » de ces modes et à leurs voies ; ce script lit ce petit fichier (pyosmium) et écrit un JSON compressé :

    {"ways": {"123": [[lon, lat], …]}, "routes": [{"t": "subway", "ref": "4", "name": …, "net": …, "w": [123, …]}]}

Seules les voies de la relation sont gardées (pas les quais ni les arrêts). Usage :
    python tools/osm_routes.py routes.osm.pbf osm_routes.json.gz
"""
import gzip
import json
import sys

import osmium

TYPES = {"subway", "tram", "light_rail", "train", "monorail", "funicular"}
SKIP_ROLES = ("platform", "stop", "station", "entry", "exit", "halt")


class Rel(osmium.SimpleHandler):
    def __init__(self):
        super().__init__()
        self.routes = []
        self.want = set()

    def relation(self, r):
        t = r.tags.get("route")
        if t not in TYPES:
            return
        ws = [m.ref for m in r.members if m.type == "w" and not (m.role or "").startswith(SKIP_ROLES)]
        if not ws:
            return
        self.routes.append({"t": t, "ref": r.tags.get("ref") or "", "name": r.tags.get("name") or "",
                            "net": r.tags.get("network") or "", "op": r.tags.get("operator") or "", "w": ws})
        self.want.update(ws)


class Ways(osmium.SimpleHandler):
    def __init__(self, want):
        super().__init__()
        self.want = want
        self.ways = {}

    def way(self, w):
        if w.id not in self.want:
            return
        try:
            pts = [[round(n.location.lon, 6), round(n.location.lat, 6)] for n in w.nodes]
        except osmium.InvalidLocationError:
            pts = [[round(n.location.lon, 6), round(n.location.lat, 6)] for n in w.nodes if n.location.valid()]
        if len(pts) >= 2:
            self.ways[str(w.id)] = pts


def main(src: str, out: str) -> None:
    rel = Rel()
    rel.apply_file(src)
    ways = Ways(rel.want)
    ways.apply_file(src, locations=True)
    routes = [r for r in rel.routes if any(str(w) in ways.ways for w in r["w"])]
    with gzip.open(out, "wt", encoding="utf-8") as f:
        json.dump({"ways": ways.ways, "routes": routes}, f, separators=(",", ":"), ensure_ascii=False)
    print(f"OpenStreetMap : {len(routes)} lignes, {len(ways.ways)} voies → {out}")


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
