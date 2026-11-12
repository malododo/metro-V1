# Sonde 9.0 : ce que répondent IGN (adresses, lieux), Photon et Nominatim pour des recherches réelles
import json, os, time, urllib.parse, urllib.request
Q = ["8 rue Charles Banaudi"]
Q_ALL = ["8 rue Charles Banaudi", "8 rue charles banaudi nice", "tour eiffel", "tour eifel", "mont blanc", "aiguille du midi", "lac d'annecy",
     "gare de lyon", "gare part dieu", "chamonix", "chamoni", "puy de dome", "pic du midi", "louvre", "10 rue de rivoli paris",
     "sagrada familia", "colisee rome", "duomo milano", "zermatt", "jet d'eau geneve", "mont saint michel", "aeroport cdg", "orly",
     "carrefour market nice", "lycee henri iv", "hopital necker", "stade de france", "disneyland", "dune du pilat", "gorges du verdon",
     "plaza mayor madrid", "rambla barcelona", "place bellecour", "vieux port marseille", "45 avenue jean medecin nice",
     "salle de sport", "basic fit", "universite paul sabatier", "chu toulouse", "matterhorn", "lago di como", "cervin", "les deux alpes",
     "rue de la paix", "12 boulevard haussmann", "place de la comedie montpellier", "capitole toulouse", "gare saint charles", "nice ville",
     "piazza san marco", "puerta del sol", "montmartre", "sacre coeur", "versailles chateau", "parc des princes"]
NEAR = {"lat": 48.8566, "lon": 2.3522}
NICE = {"lat": 43.7, "lon": 7.27}
UA = {"User-Agent": "QuaiDHeure/9.0 (probe; contact malododo@users.noreply.github.com)"}
def get(url):
    try:
        req = urllib.request.Request(url, headers=UA)
        with urllib.request.urlopen(req, timeout=15) as r:
            return json.loads(r.read().decode())
    except Exception as e:
        return {"error": str(e)}
out = {}
os.makedirs("geo", exist_ok=True)
for q in Q:
    e = urllib.parse.quote(q)
    for tag, near in (("paris", NEAR), ("nice", NICE)):
        if tag == "nice" and q not in ("8 rue Charles Banaudi", "carrefour market nice", "salle de sport", "basic fit", "rue de la paix", "gare de lyon"):
            continue
        b = f"&lat={near['lat']}&lon={near['lon']}"
        r = {
            "ign_addr": get(f"https://data.geopf.fr/geocodage/search?q={e}&limit=7&autocomplete=1{b}"),
            "ign_poi": get(f"https://data.geopf.fr/geocodage/search?q={e}&limit=7&index=poi{b}"),
            "photon": get(f"https://photon.komoot.io/api/?q={e}&limit=10&lang=fr{b}&location_bias_scale=0.3"),
            "photon_free": get(f"https://photon.komoot.io/api/?q={e}&limit=10&lang=fr"),
            "photon_b6": get(f"https://photon.komoot.io/api/?q={e}&limit=10&lang=fr{b}&location_bias_scale=0.6&zoom=9"),
            "nominatim_off": None and get(f"https://nominatim.openstreetmap.org/search?q={e}&format=jsonv2&limit=8&addressdetails=1&accept-language=fr"),
        }
        time.sleep(1.1)
        out[f"{tag}|{q}"] = r
        print(tag, q, {k: (len(v.get("features", [])) if isinstance(v, dict) and "features" in v else (len(v) if isinstance(v, list) else v)) for k, v in r.items()})
json.dump(out, open("geo/raw.json", "w"), ensure_ascii=False)
