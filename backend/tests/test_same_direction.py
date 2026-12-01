"""V11 : le sens choisi reconnu quel que soit le nom donné par PRIM (le funiculaire de Montmartre restait sans horaire)."""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
os.environ.setdefault("MONGO_URL", "mongodb://localhost:27017")
os.environ.setdefault("DB_NAME", "test")
import server as S  # noqa: E402


def test_funiculaire_meme_sens():
    assert S.same_direction("Funiculaire de Montmartre - Gare haute", "Funiculaire Gare haute")
    assert S.same_direction("Funiculaire de Montmartre - Gare basse", "Funiculaire Gare basse")


def test_funiculaire_autre_sens():
    assert not S.same_direction("Funiculaire de Montmartre - Gare haute", "Funiculaire Gare basse")


def test_terminus_differents():
    for a, b in [("Porte Dauphine", "Nation"), ("Mairie d'Issy", "Porte de la Chapelle"), ("Pont de Sèvres", "Mairie de Montreuil"),
                 ("Marne-la-Vallée Chessy", "Boissy-Saint-Léger"), ("Saint-Denis Université", "Asnières-Gennevilliers Les Courtilles")]:
        assert not S.same_direction(a, b), (a, b)


def test_memes_terminus():
    assert S.same_direction("Gare Saint-Lazare", "Paris Saint-Lazare")
    assert S.same_direction("Mairie d'Issy", "Mairie d'Issy")


def test_tableau_de_bord_funiculaire():
    from transit import matches_direction
    assert matches_direction("Funiculaire Gare haute", ["Funiculaire de Montmartre - Gare haute"])
    assert not matches_direction("Funiculaire Gare basse", ["Funiculaire de Montmartre - Gare haute"])
    assert not matches_direction("Nation", ["Porte Dauphine"])


def test_labo_serveur_sans_veille():
    """V12 : la page Labo › État du serveur répond même sans veille ni cartes (développement, CI)."""
    import asyncio
    r = asyncio.run(S.labo_serveur())
    assert set(r) >= {"memory", "veille", "cartes", "uptime_h", "live"}
