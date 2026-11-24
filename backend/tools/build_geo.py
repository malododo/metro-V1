"""V10 — Où chaque réseau a vraiment des arrêts (backend/data/geo.json), d'après son index des stations.

Le rayon écrit à la main dans networks.json (« Menton · Zest » : 14 km) oubliait les lignes de montagne : la vallée de
la Roya (Sospel, Breil, Saorge, La Brigue, Tende) est à 35 km de Menton, et le réseau n'y était jamais proposé. Ici,
pour chaque index : les cases de 0,25° où il a des arrêts, et la distance de son arrêt le plus loin à son centre.
Le serveur élargit le rayon à cette distance et ne propose le réseau que près de ses cases.

    python tools/build_geo.py          # refait data/geo.json (lancé chaque semaine après les index, stops.yml)
"""
from __future__ import annotations

import gzip
import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.dirname(HERE))
from france import cells, haversine_km  # noqa: E402

STOPS = os.path.join(HERE, "..", "data", "stops")
OUT = os.path.join(HERE, "..", "data", "geo.json")


def points(index: dict) -> list[tuple[float, float]]:
    out = []
    for s in index.get("stations") or []:
        try:
            la, lo = float(s[2]), float(s[3])
        except (TypeError, ValueError, IndexError):
            continue
        if la or lo:
            out.append((la, lo))
    return out


def geo(pts: list[tuple[float, float]]) -> dict:
    # un arrêt seul dans sa case, loin de tout (coordonnées fausses : Bastia avait un arrêt « à 4 900 km ») ne compte pas
    from collections import Counter

    n = Counter((int(la // 0.25), int(lo // 0.25)) for la, lo in pts)
    kept = [p for p in pts if n[(int(p[0] // 0.25), int(p[1] // 0.25))] >= 2] or pts
    pts = kept
    lats = sorted(p[0] for p in pts)
    lons = sorted(p[1] for p in pts)
    c = (lats[len(lats) // 2], lons[len(lons) // 2])
    far = max(haversine_km(c[0], c[1], la, lo) for la, lo in pts)
    return {"center": [round(c[0], 4), round(c[1], 4)], "far_km": round(far, 1), "cells": cells(pts)}


def main() -> None:
    out = {}
    for f in sorted(os.listdir(STOPS)):
        if not f.endswith(".json.gz"):
            continue
        try:
            pts = points(json.loads(gzip.open(os.path.join(STOPS, f)).read()))
        except Exception as e:  # noqa: BLE001
            print(f"  ✗ {f} : {e}")
            continue
        if pts:
            out[f[: -len(".json.gz")]] = geo(pts)
    with open(OUT, "w", encoding="utf-8") as fh:
        json.dump(out, fh, ensure_ascii=False, separators=(",", ":"), sort_keys=True)
    print(f"geo.json : {len(out)} réseaux")


if __name__ == "__main__":
    main()
