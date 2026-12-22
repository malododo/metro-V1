"""V14 : un train ne fait pas de « Z » à l'entrée d'une gare (vu à Gare de Lyon le 22/12)."""
import pathlib
import re

SRC = (pathlib.Path(__file__).parents[1] / "build_tiles.py").read_text()
NS: dict = {}
exec(re.search(r"^def unzig\(.*?\n\n\n", SRC, re.S | re.M).group(0), NS)  # le fichier entier construit les tuiles à l'import
unzig = NS["unzig"]


def test_le_z_de_gare_de_lyon_disparait():
    g = [[2.37309, 48.84455], [2.37383, 48.84412], [2.37514, 48.84457], [2.3790, 48.8428], [2.383, 48.841]]
    assert unzig(g) == [g[0], g[2], g[3], g[4]]


def test_une_vraie_courbe_reste():
    g = [[2.0, 48.0], [2.01, 48.0], [2.018, 48.004], [2.022, 48.01], [2.022, 48.02]]
    assert unzig(g) == g
    assert unzig([]) == [] and unzig(g[:2]) == g[:2]
