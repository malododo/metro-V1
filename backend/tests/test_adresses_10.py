"""10.0 · « Choisir un lieu en confiance » : 200 vraies adresses (France, Espagne, Italie, Suisse) cherchées comme dans
l'appli, sur les vraies sources (IGN, OpenStreetMap/Photon, Wikipédia), par la recherche du serveur (geo.search_full).
Chaque lieu doit sortir parmi les trois premiers résultats, à moins de quelques centaines de mètres de sa position.

Test « en ligne » : il appelle les vraies sources, il est donc lent et dépend d'elles. Il ne tourne que si
QH_ONLINE=1 (job « Adresses (en ligne) » de .github/workflows/tests.yml, informatif, à part des autres tests) :
    cd backend && QH_ONLINE=1 python -m pytest -q -m online tests/test_adresses_10.py

Les positions sont celles des lieux eux-mêmes (gares, mairies, musées, monuments : leur point sur Wikipédia ou sur
la carte), arrondies à 4 décimales. Tolérance : 400 m, 700 m pour les lieux très étendus (parcs, stades, citadelles).
"""
import asyncio
import os
import sys

import pytest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import geo  # noqa: E402

ONLINE = pytest.mark.skipif(os.environ.get("QH_ONLINE") != "1", reason="test en ligne : lancer avec QH_ONLINE=1")

BIG = 700  # parcs, stades, citadelles, sites étendus
# (ce que l'on tape, latitude, longitude, tolérance en mètres)
PLACES = [
    # ---------------------------------------------------------------- Paris et autour (35)
    ("Tour Eiffel, Paris", 48.8584, 2.2945, 400),
    ("Musée du Louvre", 48.8606, 2.3376, 400),
    ("Arc de Triomphe, Paris", 48.8738, 2.2950, 400),
    ("Cathédrale Notre-Dame de Paris", 48.8530, 2.3499, 400),
    ("Basilique du Sacré-Cœur, Montmartre", 48.8867, 2.3431, 400),
    ("Musée d'Orsay", 48.8600, 2.3266, 400),
    ("Centre Pompidou, Paris", 48.8606, 2.3522, 400),
    ("Gare du Nord, Paris", 48.8809, 2.3553, 400),
    ("Gare de Lyon, Paris", 48.8443, 2.3743, 400),
    ("Gare Montparnasse", 48.8409, 2.3198, 400),
    ("Gare Saint-Lazare", 48.8763, 2.3253, 400),
    ("Gare de l'Est, Paris", 48.8768, 2.3592, 400),
    ("Hôtel de Ville de Paris", 48.8566, 2.3522, 400),
    ("Place de la Concorde", 48.8656, 2.3212, 400),
    ("Palais Garnier, Paris", 48.8720, 2.3316, 400),
    ("Panthéon, Paris", 48.8462, 2.3464, 400),
    ("Jardin du Luxembourg", 48.8462, 2.3372, BIG),
    ("Place de la Bastille", 48.8532, 2.3692, 400),
    ("Hôtel des Invalides", 48.8550, 2.3125, BIG),
    ("Grand Palais, Paris", 48.8661, 2.3125, 400),
    ("Place des Vosges", 48.8556, 2.3655, 400),
    ("Sainte-Chapelle, Paris", 48.8554, 2.3450, 400),
    ("Place de la République, Paris", 48.8674, 2.3636, 400),
    ("Musée Rodin", 48.8553, 2.3159, 400),
    ("Cimetière du Père-Lachaise", 48.8614, 2.3933, BIG),
    ("Parc des Buttes-Chaumont", 48.8809, 2.3828, BIG),
    ("Stade de France, Saint-Denis", 48.9245, 2.3602, BIG),
    ("Basilique de Saint-Denis", 48.9356, 2.3596, 400),
    ("Château de Versailles", 48.8049, 2.1204, BIG),
    ("Grande Arche de la Défense", 48.8925, 2.2360, 400),
    ("Moulin Rouge, Paris", 48.8841, 2.3322, 400),
    ("55 rue du Faubourg Saint-Honoré, Paris", 48.8704, 2.3167, 400),
    ("Musée du quai Branly", 48.8611, 2.2978, 400),
    ("Place Vendôme", 48.8675, 2.3294, 400),
    ("Château de Vincennes", 48.8427, 2.4358, BIG),
    # ---------------------------------------------------------------- Lyon (13)
    ("Gare de Lyon Part-Dieu", 45.7605, 4.8597, 400),
    ("Gare de Lyon Perrache", 45.7485, 4.8260, 400),
    ("Place Bellecour, Lyon", 45.7578, 4.8320, 400),
    ("Basilique Notre-Dame de Fourvière", 45.7623, 4.8224, 400),
    ("Hôtel de ville de Lyon", 45.7676, 4.8360, 400),
    ("Place des Terreaux, Lyon", 45.7673, 4.8336, 400),
    ("Musée des Confluences", 45.7326, 4.8180, 400),
    ("Parc de la Tête d'Or, Lyon", 45.7772, 4.8556, 900),
    ("Cathédrale Saint-Jean, Lyon", 45.7608, 4.8272, 400),
    ("Opéra de Lyon", 45.7677, 4.8361, 400),
    ("Groupama Stadium, Décines", 45.7652, 4.9822, BIG),
    ("Halles de Lyon Paul Bocuse", 45.7632, 4.8508, 400),
    ("Place de la Croix-Rousse, Lyon", 45.7745, 4.8317, 400),
    # ---------------------------------------------------------------- Marseille (11)
    ("Gare de Marseille-Saint-Charles", 43.3027, 5.3806, 400),
    ("Notre-Dame de la Garde, Marseille", 43.2840, 5.3713, 400),
    ("Vieux-Port, Marseille", 43.2951, 5.3740, BIG),
    ("Mucem, Marseille", 43.2967, 5.3611, 400),
    ("Hôtel de ville de Marseille", 43.2963, 5.3700, 400),
    ("Cathédrale de la Major, Marseille", 43.2994, 5.3651, 400),
    ("Stade Vélodrome, Marseille", 43.2698, 5.3959, BIG),
    ("Palais Longchamp, Marseille", 43.3046, 5.3943, 400),
    ("Château d'If", 43.2799, 5.3254, 400),
    ("Abbaye Saint-Victor, Marseille", 43.2905, 5.3655, 400),
    ("Cité radieuse, 280 boulevard Michelet, Marseille", 43.2611, 5.3962, 400),
    # ---------------------------------------------------------------- Toulouse (10)
    ("Capitole de Toulouse", 43.6045, 1.4440, 400),
    ("Gare de Toulouse-Matabiau", 43.6111, 1.4536, 400),
    ("Basilique Saint-Sernin, Toulouse", 43.6084, 1.4419, 400),
    ("Couvent des Jacobins, Toulouse", 43.6036, 1.4399, 400),
    ("Cité de l'espace, Toulouse", 43.5866, 1.4935, BIG),
    ("Place Wilson, Toulouse", 43.6050, 1.4483, 400),
    ("Pont Neuf, Toulouse", 43.5995, 1.4382, 400),
    ("Musée des Augustins, Toulouse", 43.6007, 1.4460, 400),
    ("Cathédrale Saint-Étienne de Toulouse", 43.6000, 1.4513, 400),
    ("Stadium de Toulouse", 43.5833, 1.4342, BIG),
    # ---------------------------------------------------------------- Lille (9)
    ("Gare Lille-Flandres", 50.6365, 3.0707, 400),
    ("Gare Lille-Europe", 50.6392, 3.0756, 400),
    ("Grand-Place, Lille", 50.6370, 3.0633, 400),
    ("Palais des Beaux-Arts de Lille", 50.6305, 3.0624, 400),
    ("Hôtel de ville de Lille", 50.6311, 3.0705, 400),
    ("Citadelle de Lille", 50.6413, 3.0446, BIG),
    ("Vieille Bourse, Lille", 50.6372, 3.0641, 400),
    ("Cathédrale Notre-Dame-de-la-Treille, Lille", 50.6402, 3.0623, 400),
    ("Stade Pierre-Mauroy, Villeneuve-d'Ascq", 50.6119, 3.1305, BIG),
    # ---------------------------------------------------------------- Bordeaux (10)
    ("Gare de Bordeaux-Saint-Jean", 44.8259, -0.5560, 400),
    ("Place de la Bourse, Bordeaux", 44.8412, -0.5694, 400),
    ("Grand Théâtre de Bordeaux", 44.8426, -0.5741, 400),
    ("Cathédrale Saint-André de Bordeaux", 44.8377, -0.5776, 400),
    ("Palais Rohan, hôtel de ville de Bordeaux", 44.8378, -0.5793, 400),
    ("Cité du Vin, Bordeaux", 44.8625, -0.5503, 400),
    ("Place des Quinconces, Bordeaux", 44.8445, -0.5737, 400),
    ("Pont de pierre, Bordeaux", 44.8380, -0.5626, 400),
    ("Porte Cailhau, Bordeaux", 44.8397, -0.5693, 400),
    ("Basilique Saint-Michel, Bordeaux", 44.8347, -0.5671, 400),
    # ---------------------------------------------------------------- Nantes (9)
    ("Gare de Nantes", 47.2175, -1.5420, 400),
    ("Château des ducs de Bretagne, Nantes", 47.2160, -1.5497, 400),
    ("Cathédrale de Nantes", 47.2181, -1.5508, 400),
    ("Les Machines de l'île, Nantes", 47.2066, -1.5641, 400),
    ("Passage Pommeraye, Nantes", 47.2132, -1.5604, 400),
    ("Place Royale, Nantes", 47.2149, -1.5594, 400),
    ("Jardin des plantes de Nantes", 47.2193, -1.5430, 400),
    ("Stade de la Beaujoire, Nantes", 47.2560, -1.5247, BIG),
    ("Tour Bretagne, Nantes", 47.2181, -1.5603, 400),
    # ---------------------------------------------------------------- Strasbourg (9)
    ("Cathédrale Notre-Dame de Strasbourg", 48.5818, 7.7509, 400),
    ("Gare de Strasbourg", 48.5850, 7.7346, 400),
    ("Place Kléber, Strasbourg", 48.5834, 7.7458, 400),
    ("Petite France, Strasbourg", 48.5806, 7.7413, 500),
    ("Parlement européen, Strasbourg", 48.5976, 7.7695, BIG),
    ("Palais Rohan, Strasbourg", 48.5810, 7.7523, 400),
    ("Place Gutenberg, Strasbourg", 48.5805, 7.7480, 400),
    ("Parc de l'Orangerie, Strasbourg", 48.5917, 7.7745, BIG),
    ("Barrage Vauban, Strasbourg", 48.5795, 7.7363, 400),
    # ---------------------------------------------------------------- Nice (9)
    ("Gare de Nice-Ville", 43.7046, 7.2619, 400),
    ("Place Masséna, Nice", 43.6971, 7.2706, 400),
    ("Hôtel Negresco, Nice", 43.6947, 7.2582, 400),
    ("Colline du Château, Nice", 43.6953, 7.2806, 500),
    ("Musée Matisse, Nice", 43.7193, 7.2762, 400),
    ("Cours Saleya, Nice", 43.6955, 7.2754, 400),
    ("Allianz Riviera, Nice", 43.7050, 7.1926, BIG),
    ("Cathédrale Saint-Nicolas, Nice", 43.7039, 7.2531, 400),
    ("Musée national Marc Chagall, Nice", 43.7092, 7.2693, 400),
    # ---------------------------------------------------------------- Rennes (8)
    ("Gare de Rennes", 48.1035, -1.6722, 400),
    ("Parlement de Bretagne, Rennes", 48.1124, -1.6788, 400),
    ("Place Sainte-Anne, Rennes", 48.1144, -1.6801, 400),
    ("Hôtel de ville de Rennes", 48.1115, -1.6797, 400),
    ("Parc du Thabor, Rennes", 48.1140, -1.6702, BIG),
    ("Cathédrale Saint-Pierre de Rennes", 48.1115, -1.6835, 400),
    ("Roazhon Park, Rennes", 48.1075, -1.7128, BIG),
    ("Les Champs Libres, Rennes", 48.1054, -1.6744, 400),
    # ---------------------------------------------------------------- ailleurs en France (27)
    ("Place de la Comédie, Montpellier", 43.6086, 3.8800, 400),
    ("Gare de Montpellier-Saint-Roch", 43.6046, 3.8807, 400),
    ("Palais des Papes, Avignon", 43.9508, 4.8076, 400),
    ("Pont Saint-Bénézet, Avignon", 43.9539, 4.8051, 400),
    ("Place Stanislas, Nancy", 48.6936, 6.1832, 400),
    ("Cathédrale Notre-Dame de Reims", 49.2536, 4.0341, 400),
    ("Cathédrale Notre-Dame de Rouen", 49.4402, 1.0951, 400),
    ("Gros-Horloge, Rouen", 49.4407, 1.0904, 400),
    ("Centre Pompidou-Metz", 49.1083, 6.1814, 400),
    ("Cathédrale Saint-Étienne de Metz", 49.1202, 6.1758, 400),
    ("Gare de Grenoble", 45.1914, 5.7146, 400),
    ("Bastille, Grenoble", 45.1988, 5.7253, 500),
    ("Place de Jaude, Clermont-Ferrand", 45.7772, 3.0822, 400),
    ("Palais des ducs de Bourgogne, Dijon", 47.3216, 5.0415, 400),
    ("Château d'Angers", 47.4700, -0.5596, 400),
    ("Cathédrale Saint-Gatien de Tours", 47.3954, 0.6955, 400),
    ("Cité de Carcassonne", 43.2063, 2.3637, BIG),
    ("Abbaye du Mont-Saint-Michel", 48.6360, -1.5115, BIG),
    ("Cathédrale Notre-Dame d'Amiens", 49.8946, 2.3022, 400),
    ("Mémorial de Caen", 49.1972, -0.3838, 400),
    ("Cathédrale Sainte-Croix d'Orléans", 47.9019, 1.9097, 400),
    ("Palais des rois de Majorque, Perpignan", 42.6936, 2.8946, 400),
    ("Citadelle de Besançon", 47.2312, 6.0322, BIG),
    ("Palais de l'Île, Annecy", 45.8987, 6.1268, 400),
    ("Arènes de Nîmes", 43.8348, 4.3597, 400),
    ("Maison Carrée, Nîmes", 43.8382, 4.3561, 400),
    ("Château de Chambord", 47.6162, 1.5170, BIG),
    # ---------------------------------------------------------------- Espagne (18)
    ("Sagrada Família, Barcelone", 41.4036, 2.1744, 400),
    ("Park Güell, Barcelone", 41.4145, 2.1527, BIG),
    ("Casa Batlló, Barcelone", 41.3916, 2.1650, 400),
    ("Casa Milà, Barcelone", 41.3953, 2.1619, 400),
    ("Camp Nou, Barcelone", 41.3809, 2.1228, BIG),
    ("Plaça de Catalunya, Barcelone", 41.3870, 2.1700, 400),
    ("Gare de Barcelone-Sants", 41.3792, 2.1400, 400),
    ("Musée du Prado, Madrid", 40.4138, -3.6921, 400),
    ("Puerta del Sol, Madrid", 40.4169, -3.7035, 400),
    ("Palais royal de Madrid", 40.4180, -3.7143, 400),
    ("Plaza Mayor, Madrid", 40.4155, -3.7074, 400),
    ("Stade Santiago-Bernabéu, Madrid", 40.4531, -3.6883, BIG),
    ("Gare de Madrid-Atocha", 40.4065, -3.6895, 400),
    ("Alhambra, Grenade", 37.1761, -3.5881, BIG),
    ("Mosquée-cathédrale de Cordoue", 37.8789, -4.7794, 400),
    ("Cathédrale de Séville", 37.3858, -5.9931, 400),
    ("Musée Guggenheim, Bilbao", 43.2687, -2.9340, 400),
    ("Cathédrale de Saint-Jacques-de-Compostelle", 42.8806, -8.5446, 400),
    # ---------------------------------------------------------------- Italie (18)
    ("Colisée, Rome", 41.8902, 12.4922, 400),
    ("Fontaine de Trevi, Rome", 41.9009, 12.4833, 400),
    ("Panthéon, Rome", 41.8986, 12.4769, 400),
    ("Basilique Saint-Pierre, Rome", 41.9022, 12.4539, 400),
    ("Piazza Navona, Rome", 41.8992, 12.4731, 400),
    ("Gare de Rome-Termini", 41.9010, 12.5016, 500),
    ("Duomo di Milano", 45.4641, 9.1919, 400),
    ("Gare de Milan-Centrale", 45.4862, 9.2046, 400),
    ("Teatro alla Scala, Milan", 45.4674, 9.1895, 400),
    ("Castello Sforzesco, Milan", 45.4705, 9.1793, 400),
    ("Galerie des Offices, Florence", 43.7678, 11.2553, 400),
    ("Cathédrale Santa Maria del Fiore, Florence", 43.7731, 11.2560, 400),
    ("Ponte Vecchio, Florence", 43.7680, 11.2531, 400),
    ("Place Saint-Marc, Venise", 45.4341, 12.3388, 400),
    ("Pont du Rialto, Venise", 45.4380, 12.3359, 400),
    ("Tour de Pise", 43.7230, 10.3966, 400),
    ("Mole Antonelliana, Turin", 45.0690, 7.6933, 400),
    ("Arènes de Vérone", 45.4390, 10.9944, 400),
    # ---------------------------------------------------------------- Suisse (14)
    ("Gare de Genève-Cornavin", 46.2102, 6.1424, 400),
    ("Jet d'eau de Genève", 46.2074, 6.1557, 400),
    ("Palais des Nations, Genève", 46.2266, 6.1405, BIG),
    ("Cathédrale Saint-Pierre, Genève", 46.2011, 6.1486, 400),
    ("Zürich Hauptbahnhof", 47.3779, 8.5402, 400),
    ("Grossmünster, Zurich", 47.3700, 8.5440, 400),
    ("Gare de Berne", 46.9490, 7.4391, 400),
    ("Zytglogge, Berne", 46.9479, 7.4478, 400),
    ("Palais fédéral, Berne", 46.9466, 7.4440, 400),
    ("Kapellbrücke, Lucerne", 47.0516, 8.3076, 400),
    ("Gare de Lausanne", 46.5167, 6.6291, 400),
    ("Cathédrale de Lausanne", 46.5225, 6.6355, 400),
    ("Château de Chillon", 46.4142, 6.9275, 400),
    ("Gare de Bâle CFF", 47.5476, 7.5897, 400),
]


def test_two_hundred_places():
    assert len(PLACES) == 200
    assert len({q for q, *_ in PLACES}) == 200


async def _search(q: str):
    import httpx

    async with httpx.AsyncClient(headers={"User-Agent": "QuaiDHeure/10.0 (tests)"}, follow_redirects=True) as c:
        return (await geo.search_full(c, q, None, "fr", 5))["results"]


def _found(q: str):
    for _ in range(2):  # une source lente une fois : on redemande
        res = asyncio.run(_search(q))
        if res:
            return res
    return []


@pytest.mark.online
@ONLINE
@pytest.mark.parametrize("q,lat,lon,tol", PLACES, ids=[p[0] for p in PLACES])
def test_place_is_found_nearby(q, lat, lon, tol):
    res = _found(q)
    assert res, f"rien trouvé pour « {q} »"
    best = min(geo.haversine_km(lat, lon, r["lat"], r["lon"]) * 1000 for r in res[:3])
    assert best <= tol, f"« {q} » : le plus proche des 3 premiers est à {best:.0f} m ({res[0]['label']}, {res[0]['city']})"
