"""V14 (MAP-02) : quand le réseau n'a pas de vrai tracé, ses stations désignent les vraies voies."""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import lines as L  # noqa: E402

LAT = 45.76
P = lambda x, y: [round(4.85 + x / 77900, 6), round(LAT + y / 110540, 6)]  # noqa: E731  (mètres → degrés)
# une voie qui fait un grand détour (400 m) entre deux stations ; l'ancien trait va tout droit
VOIE = [P(0, 0), P(800, 400), P(1600, 400), P(2400, 0), P(3200, 0), P(4000, 0)]
STOPS = [P(0, 0), P(2400, 0), P(3200, 0), P(4000, 0)]


def osm(ref="T7", t="tram", extra=()):
    return L.OsmIndex({"ways": {"1": VOIE[:3], "2": VOIE[2:], "9": [P(0, 5000), P(4000, 5000)]},
                       "routes": [{"t": t, "ref": ref, "w": [1, 2]}, {"t": "tram", "ref": "X", "w": [9]}, *extra]})


def line(code="T7", mode="tram"):
    return {"id": "l", "code": code, "mode": mode, "parts": [[P(0, 0), P(2400, 0), P(4000, 0)]]}


def test_les_stations_designent_la_voie():
    o = osm()
    assert L.refine_line(line(), o) is None  # l'ancien contrôle refusait : le trait s'écarte trop
    data = [line()]
    assert L.refine_osm(data, o, stops={"l": STOPS}) == 1
    assert [round(y, 4) for _, y in data[0]["parts"][0]][1] == round(P(0, 400)[1], 4)


def test_un_numero_qui_ne_dit_rien():
    data = [line("Métro", "metro")]  # Rouen : « Métro » dans les horaires, tram « M » pour OpenStreetMap
    assert L.refine_osm(data, osm("M"), stops={"l": STOPS}) == 1


def test_une_station_sans_voie_on_ne_touche_a_rien():
    before = line()
    data = [line()]
    assert L.refine_osm(data, osm(), stops={"l": STOPS[:3] + [P(4000, 900), P(4000, 1800)]}) == 0
    assert data[0]["parts"] == before["parts"]


def test_sans_stations_comme_avant():
    assert L.refine_osm([line()], osm()) == 0
