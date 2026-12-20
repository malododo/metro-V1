"""V14 (HOR-03) : la liste de toutes les gares (code UIC, position), lue sans supposer le nom exact des colonnes."""
from garelist import nearest, parse_csv, search

CSV_A = "\ufeffnom;libellecourt;segment_drg;position_geographique;codeinsee;codes_uic\n" \
        "Ermont-Eaubonne;EEB;b;48.9800, 2.2709;95219;87271429\n" \
        "Paris Saint-Lazare;PSL;a;48.8763, 2.3253;75108;87384008\n" \
        "Cergy Préfecture;CYP;b;49.0357, 2.0791;95127;87381848\n" \
        "Sans position;XXX;c;;00000;87000000\n"
CSV_B = "UIC,Name,Latitude,Longitude\n0087393579,Massy-Palaiseau,48.7254,2.2594\n8739357,Court,48.7,2.2\n"


def test_colonnes_nom_uic_position():
    g = parse_csv(CSV_A)
    assert [x["uic"] for x in g] == ["87271429", "87384008", "87381848"]
    assert g[0]["name"] == "Ermont-Eaubonne" and abs(g[0]["lat"] - 48.98) < 1e-6 and abs(g[0]["lon"] - 2.2709) < 1e-6


def test_autres_colonnes_et_codes_longs():
    g = parse_csv(CSV_B)
    assert [x["uic"] for x in g] == ["87393579"]  # le code à 7 chiffres (sans sa clé) est laissé de côté


def test_gare_la_plus_proche_d_une_station():
    g = parse_csv(CSV_A)
    assert nearest(g, 48.98035, 2.27076)["uic"] == "87271429"  # la station « Ermont - Eaubonne » d'IDFM
    assert nearest(g, 48.70, 2.0) is None


def test_recherche_par_mots():
    g = parse_csv(CSV_A)
    assert search(g, "Ermont - Eaubonne")[0]["uic"] == "87271429"
    assert search(g, "cergy pref")[0]["name"] == "Cergy Préfecture"
    assert search(g, "x") == []


def test_fichier_vide_ou_inconnu():
    assert parse_csv("") == [] and parse_csv("a;b\n1;2\n") == []
