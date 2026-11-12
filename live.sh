#!/bin/bash
B="$BACKEND_URL"
for i in $(seq 1 40); do curl -sS --max-time 60 "$B/api/geo/search?q=paris" > v.json; grep -q '"wiki"' v.json && [ $i -gt 12 ] && break; sleep 20; done
for q in "sagrada familia|48.86|2.35" "colisee rome|48.86|2.35" "cervin|48.86|2.35" "duomo milano|48.86|2.35" "tour eiffel|48.86|2.35" "gare de lyon|48.86|2.35" "salle de sport|48.884|2.338" "8 rue charles banaudi|48.86|2.35" "plaza mayor madrid|48.86|2.35" "lac leman|48.86|2.35" "louvre|48.86|2.35" "montpellier|48.86|2.35"; do
  IFS='|' read -r t la lo <<< "$q"
  e=$(python3 -c "import urllib.parse,sys;print(urllib.parse.quote(sys.argv[1]))" "$t")
  s=$(date +%s.%N); curl -sS --max-time 30 "$B/api/geo/search?q=$e&lat=$la&lon=$lo" > r.json; d=$(python3 -c "print(round($(date +%s.%N)-$s,1))")
  python3 - "$t" "$d" <<'PY'
import json,sys
r=json.load(open("r.json"))
print("==", sys.argv[1], sys.argv[2]+"s", r.get("sources"), [(x["label"], x["city"][:30], x["cat"], x["cc"]) for x in r.get("results",[])[:3]])
PY
done
