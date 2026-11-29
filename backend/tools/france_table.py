"""V11 (D11) : « Objectif France entière » — un tableau par territoire et par réseau, à partir de ce que le dépôt sait
déjà (networks.json, networks_auto.json, data/coverage_france.json, data/france_report.json). Écrit docs/france-v11.md.

    python tools/france_table.py

Ce qui ne se lit pas sans télécharger chaque fichier (licence exacte, dates de validité, tracés) est marqué « à vérifier »
plutôt qu'inventé ; la sonde hebdomadaire (france-gaps.yml) les complétera.
"""
import json
from pathlib import Path
from urllib.parse import urlparse

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT.parent / "docs" / "france-v11.md"
cov = json.loads((ROOT / "data" / "coverage_france.json").read_text(encoding="utf-8"))
rep = json.loads((ROOT / "data" / "france_report.json").read_text(encoding="utf-8"))
nets = {k: v for k, v in json.loads((ROOT / "networks.json").read_text(encoding="utf-8")).items() if not k.startswith("_")}
auto = json.loads((ROOT / "networks_auto.json").read_text(encoding="utf-8"))
REGION = {r["code"]: r["name"] for r in cov["regions"]}
# territoires attendus (régions métropolitaines, Corse, outre-mer) : ceux absents du calcul apparaissent quand même
EXPECTED = {"11": "Île-de-France", "24": "Centre-Val de Loire", "27": "Bourgogne-Franche-Comté", "28": "Normandie", "32": "Hauts-de-France",
            "44": "Grand Est", "52": "Pays de la Loire", "53": "Bretagne", "75": "Nouvelle-Aquitaine", "76": "Occitanie",
            "84": "Auvergne-Rhône-Alpes", "93": "Provence-Alpes-Côte d’Azur", "94": "Corse",
            "01": "Guadeloupe", "02": "Martinique", "03": "Guyane", "04": "La Réunion", "06": "Mayotte"}


def host(u: str) -> str:
    try:
        return urlparse(u).netloc.replace("www.", "")
    except Exception:  # noqa: BLE001
        return "?"


lines = ["# Objectif France entière (V11, D11)", "",
         f"Calculé depuis les données du dépôt ({cov.get('built', '?')}). France : {cov['france']['networks']} réseaux, "
         f"{cov['france']['live_networks']} en direct ; horaires prévus pour {cov['france']['schedules']} % de la population, "
         f"direct pour {cov['france']['live']} %.", "",
         "## Par territoire", "",
         "| Territoire | Communes servies | Population : horaires prévus | Population : direct | Réseaux (dont direct) | Grandes communes sans rien | Action |",
         "|---|---|---|---|---|---|---|"]
by = {r["code"]: r for r in cov["regions"]}
for code, name in EXPECTED.items():
    r = by.get(code)
    if not r:
        lines.append(f"| {name} | — | — | — | 0 | tout | chercher la source sur transport.data.gouv.fr (pas encore dans le calcul) |")
        continue
    miss = ", ".join(m["name"] for m in r.get("missing", [])[:3]) or "—"
    act = "rien d’urgent" if r["live"] >= 90 else ("trouver un flux direct (SIRI régional, GTFS-RT)" if r["schedules"] >= 90 else "ajouter les réseaux manquants")
    lines.append(f"| {r['name']} | {r['served']}/{r['communes']} | {r['schedules']} % | {r['live']} % | {r['networks']} ({r['live_networks']}) | {miss} | {act} |")

lines += ["", "## Par réseau", "",
          "Licence et validité : « à vérifier » tant que le fichier n’a pas été relu par la sonde (pas inventé ici).", "",
          "| Territoire | Réseau | Source | Licence | Validité | Horaires prévus | Direct | Tracés | Trajets | Dernier test | Manque | Action |",
          "|---|---|---|---|---|---|---|---|---|---|---|---|"]
rows = []
for k, v in {**nets, **auto}.items():
    reg = REGION.get(str(v.get("region") or ""), "—" if v.get("auto") else "liste à la main")
    live = "GTFS-RT" if v.get("rt") else ("SIRI" if v.get("siri") else "non")
    src = host((v.get("static") or ["?"])[0])
    manque = "le direct" if live == "non" else "—"
    action = "sonder un flux SIRI ou GTFS-RT" if live == "non" else "surveiller"
    rows.append((reg, v.get("label", k), src, "à vérifier", "à vérifier", "oui" if v.get("static") else "non", live, "à vérifier", "horaires prévus", "sonde hebdomadaire", manque, action))
rows.append(("Île-de-France", "IDFM (PRIM)", "prim.iledefrance-mobilites.fr", "licence IDFM", "continu", "oui", "oui", "oui", "oui", "en service", "—", "quota PRIM (D05)"))
for r in sorted(rows):
    lines.append("| " + " | ".join(r) + " |")
lines += ["", f"Fichiers du point d’accès lus : {rep['files']} sur {rep['datasets']} jeux ; écartés : {len(rep['skipped'])} ; sans direct : {len(rep['not_live'])}."]
OUT.parent.mkdir(exist_ok=True)
OUT.write_text("\n".join(lines) + "\n", encoding="utf-8")
print(OUT, len(rows), "réseaux")
