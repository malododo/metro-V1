"""Positionnement dans la rame (9.0) : où monter pour être au plus près de sa correspondance ou de sa sortie.

Données ouvertes d'Île-de-France Mobilités et de la RATP (« Positionnement dans la rame », Licence Ouverte 2.0),
pour le métro : pour chaque quai d'arrivée (stop_point) et chaque correspondance (autre quai) ou sortie (accès), la
voiture conseillée (1 = en tête … n = en queue) et « Avant / Milieu / Arrière ».
Écrit data/rame.json.gz : { quai d'arrivée : [[quai ou accès, "s"|"a", nom, ligne, voiture, voitures, a, équipement]] }.

    python tools/build_rame.py [fichier.csv]     (sans fichier : téléchargé depuis data.gouv.fr)
"""
import csv
import gzip
import io
import json
import os
import sys
import urllib.request

URL = "https://www.data.gouv.fr/api/1/datasets/r/03092c2d-a291-497d-acb2-c9975e6ef5bc"
OUT = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "data", "rame.json.gz")
AVG = {"avant": "f", "milieu": "m", "arrière": "b", "arriere": "b"}


def main():
    if len(sys.argv) > 1:
        raw = open(sys.argv[1], "rb").read()
    else:
        raw = urllib.request.urlopen(urllib.request.Request(URL, headers={"User-Agent": "QuaiDHeure"}), timeout=60).read()
    text = raw.decode("utf-8-sig")
    idx = {}
    n = 0
    for r in csv.DictReader(io.StringIO(text), delimiter=";"):
        try:
            pos, mx = int(r["position"]), int(r["position_max"])
        except (TypeError, ValueError):
            continue
        if not (1 <= pos <= mx <= 12):
            continue
        kind = "a" if r["to_type"] == "access_point" else "s"
        idx.setdefault(str(r["from_id"]), []).append(
            [str(r["to_id"]), kind, r["to_name"].strip(), r["line_name"].strip(), pos, mx, AVG.get((r["position_average"] or "").strip().lower(), ""),
             (r.get("equipment_type") or "").strip()])
        n += 1
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    with gzip.open(OUT, "wt", encoding="utf-8") as f:
        json.dump(idx, f, ensure_ascii=False, separators=(",", ":"))
    print(f"{n} lignes, {len(idx)} quais → {OUT} ({os.path.getsize(OUT)} octets)")


if __name__ == "__main__":
    main()
