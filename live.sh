#!/bin/bash
# Vérification en vrai du serveur 9.0 (Render) : recherche de lieux, conseil de rame sur un vrai trajet, nouvelle ville.
B="$BACKEND_URL"
mkdir -p live
for i in $(seq 1 40); do curl -sS --max-time 60 "$B/api/geo/search?q=paris" > live/v.json; grep -q '"sources"' live/v.json && break; echo "attente du déploiement…"; sleep 20; done
echo "== version : $(head -c 300 live/v.json | grep -o '"sources".*')"
q() { curl -sS --max-time 90 "$B/api$1" > "live/$2.json"; echo "== $2 : $(head -c 900 live/$2.json)"; echo; }
q "/geo/search?q=mont%20blanc&lat=48.86&lon=2.35" geo_montblanc
q "/geo/search?q=louvre&lat=48.86&lon=2.35" geo_louvre
q "/geo/search?q=salle%20de%20sport&lat=48.884&lon=2.338" geo_sport
q "/geo/search?q=sagrada%20familia" geo_sagrada
# Opéra → Pyramides : ligne 8 puis 14 à Madeleine (ou 7 puis 14) — le conseil de voiture doit apparaître
q "/journey?from_id=2.33190%3B48.87150&to_id=2.33470%3B48.86560&from_name=Op%C3%A9ra&to_name=Pyramides" journey_opera
python3 - <<'PY'
import json
try:
    d=json.load(open("live/journey_opera.json"))
    for j in d.get("journeys",[])[:4]:
        print("trajet", j.get("dep"), j.get("arr"), [ (l.get("line",{}).get("code"), l.get("from"), l.get("to"), l.get("position")) for l in j.get("legs",[]) if l.get("kind")=="ride"])
except Exception as e: print("journey ?", e)
PY
q "/journey?from_id=2.37640%3B48.84500&to_id=2.29450%3B48.87380&from_name=Gare%20de%20Lyon&to_name=Etoile" journey_gdl
python3 - <<'PY'
import json
try:
    d=json.load(open("live/journey_gdl.json"))
    for j in d.get("journeys",[])[:4]:
        print("trajet", j.get("dep"), j.get("arr"), [ (l.get("line",{}).get("code"), l.get("from"), l.get("to"), l.get("position")) for l in j.get("legs",[]) if l.get("kind")=="ride"])
except Exception as e: print("journey ?", e)
PY
q "/stations/nearby?lat=49.8942&lon=2.2958&mode=bus" amiens_nearby
q "/stations/search?q=gare&lat=42.698&lon=2.895" perpignan_search
