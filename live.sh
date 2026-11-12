#!/bin/bash
# Vérification en vrai : la recherche en deux temps (Photon demandé « par le téléphone », classé par le serveur).
B="$BACKEND_URL"
mkdir -p live
for i in $(seq 1 40); do curl -sS --max-time 60 "$B/api/geo/search?q=paris" > live/v.json; grep -q '"why"\|"sources"' live/v.json && break; sleep 20; done
two() {  # $1 = requête, $2 lat, $3 lon
  local e=$(python3 -c "import urllib.parse,sys;print(urllib.parse.quote(sys.argv[1]))" "$1")
  local t0=$(date +%s.%N)
  curl -sS --max-time 30 "$B/api/geo/search?q=$e&lat=$2&lon=$3" > live/get.json
  local t1=$(date +%s.%N)
  curl -sS --max-time 10 "https://photon.komoot.io/api/?q=$e&limit=10&lang=fr&lat=$2&lon=$3&location_bias_scale=0.3" > live/pn.json
  curl -sS --max-time 10 "https://photon.komoot.io/api/?q=$e&limit=10&lang=fr&lat=$2&lon=$3&location_bias_scale=0.6&zoom=9" > live/pk.json
  python3 - "$1" "$2" "$3" > live/body.json <<'PY'
import json, sys
f = lambda p: (json.load(open(p)).get("features") or [])[:12]
print(json.dumps({"q": sys.argv[1], "lat": float(sys.argv[2]), "lon": float(sys.argv[3]), "lang": "fr", "near": f("live/pn.json"), "known": f("live/pk.json")}))
PY
  local t2=$(date +%s.%N)
  curl -sS --max-time 30 -X POST -H "Content-Type: application/json" --data @live/body.json "$B/api/geo/search" > live/post.json
  local t3=$(date +%s.%N)
  python3 - "$1" <<PY
import json
g=json.load(open("live/get.json")); p=json.load(open("live/post.json"))
print("== «$1» GET %.1fs %s" % ($t1-$t0, g.get("sources")), [ (r["label"], r["city"][:24], r["cat"]) for r in g.get("results",[])[:3]])
print("   POST %.1fs %s" % ($t3-$t2, p.get("sources")), [ (r["label"], r["city"][:24], r["cat"]) for r in p.get("results",[])[:4]])
if not p.get("results"): print("   POST brut :", open("live/post.json").read()[:600]); print("   photon :", open("live/pn.json").read()[:200])
PY
}
two "sagrada familia" 48.86 2.35
two "colisée rome" 48.86 2.35
two "gare de lyon" 48.86 2.35
