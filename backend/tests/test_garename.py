"""V14 (HOR-03) : la page d'une gare prend le premier résultat de /gares ; le nom exact doit passer devant."""
from garename import gare_rank, norm


def order(q, names):
    return sorted(names, key=lambda n: gare_rank(norm(q), n))


def test_ermont_tiret_avec_espaces():
    assert order("Ermont - Eaubonne", ["Ermont-Halte", "Paris Saint-Lazare", "Ermont-Eaubonne"])[0] == "Ermont-Eaubonne"


def test_gare_de_devant():
    assert gare_rank(norm("Ermont - Eaubonne"), "Gare d'Ermont - Eaubonne") == 0
    assert order("Gare de Lyon", ["Lyon Part-Dieu", "Paris Gare de Lyon"])[0] == "Paris Gare de Lyon"


def test_paris_devant():
    assert order("Saint-Lazare", ["Saint-Lazare-Haussmann", "Paris Saint-Lazare"])[0] == "Paris Saint-Lazare"


def test_rien_en_commun():
    assert gare_rank(norm("Ermont"), "Pontoise") == 4
