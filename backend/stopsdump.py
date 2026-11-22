"""Les arrêts d'une région pour la carte, à garder dans le téléphone (V10, point 5).

La carte demandait au serveur les arrêts autour de la vue à chaque mouvement (/api/map/stops) : « Les arrêts
arrivent… », jusqu'à une minute quand le serveur dormait, et rien sans réseau. Désormais la page de la carte télécharge
une fois les arrêts de toute la région (/api/map/stops/region), les garde (Cache Storage de la WebView, comme les fonds
de carte), et trouve elle-même ceux autour de la vue (frontend/src/map/stopsRules.ts, même calcul que /map/stops).

Ici : la forme compacte de ce fichier. Les stations sont exactement celles de /map/stops (même identifiant, même nom,
mêmes lignes, déjà fusionnées et triées par server.py), sans la distance ; chaque ligne n'est écrite qu'une fois.
  {"v": 1, "built": "2026-11-22", "complete": true, "rank": ["metro", "rer", "train", "tram", "bus"],
   "nets": [{"id": "idf", "n": 12000, "bbox": [ouest, sud, est, nord]}, …],
   "lines": [[id, code, color, text_color, mode], …],
   "st": [[id, nom, lat, lon, [indices des lignes]], …]}
« complete » : tous les réseaux de la région y sont ; sinon la carte continue de demander au serveur.

Sans dépendance : testé seul dans tests/test_stopsdump.py.
"""
from typing import Iterable, Optional

RANK = ["metro", "rer", "train", "tram", "bus"]


def pack(parts: Iterable[tuple[str, Optional[list]]], built: str) -> dict:
    """`parts` : (réseau, ses stations au format de /map/stops, ou None s'il n'a pas pu être lu)."""
    table: dict[tuple, int] = {}
    lines: list[list] = []
    st: list[list] = []
    nets: list[dict] = []
    complete = True
    for net, stations in parts:
        if not stations:
            complete = False
            nets.append({"id": net, "n": 0, "bbox": None})
            continue
        lats = [s["lat"] for s in stations]
        lons = [s["lon"] for s in stations]
        nets.append({"id": net, "n": len(stations), "bbox": [round(min(lons), 4), round(min(lats), 4), round(max(lons), 4), round(max(lats), 4)]})
        for s in stations:
            idx = []
            for ln in s.get("lines") or []:
                key = (ln.get("id"), ln.get("code"), ln.get("color"), ln.get("text_color"), ln.get("mode") or "bus")
                if key not in table:
                    table[key] = len(lines)
                    lines.append(list(key))
                idx.append(table[key])
            st.append([s["id"], s["name"], round(s["lat"], 6), round(s["lon"], 6), idx])
    return {"v": 1, "built": built, "complete": complete and bool(nets), "rank": RANK, "nets": nets, "lines": lines, "st": st}
