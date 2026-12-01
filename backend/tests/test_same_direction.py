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


def test_tuiles_de_la_carte(tmp_path):
    """V12 : une tuile lue dans net.mbtiles (ligne y retournée à la manière TMS), gzip annoncé ; sans fichier : 204."""
    import asyncio
    import gzip
    import sqlite3
    old = S.NET_PREBUILT
    try:
        S.NET_PREBUILT = tmp_path
        S._TILES.update({"db": None, "mtime": 0.0})
        assert asyncio.run(S.map_tile(10, 1, 2)).status_code == 204
        assert asyncio.run(S.map_tiles_info())["available"] is False
        c = sqlite3.connect(tmp_path / "net.mbtiles")
        c.execute("CREATE TABLE tiles (zoom_level integer, tile_column integer, tile_row integer, tile_data blob)")
        c.execute("INSERT INTO tiles VALUES (10, 1, ?, ?)", ((1 << 10) - 1 - 2, gzip.compress(b"tuile")))
        c.commit()
        c.close()
        r = asyncio.run(S.map_tile(10, 1, 2))
        assert r.status_code == 200 and r.headers["content-encoding"] == "gzip" and gzip.decompress(r.body) == b"tuile"
        assert asyncio.run(S.map_tile(10, 1, 3)).status_code == 204
        assert asyncio.run(S.map_tiles_info())["available"] is True
    finally:
        S.NET_PREBUILT = old
        S._TILES.update({"db": None, "mtime": 0.0})
