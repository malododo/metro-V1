"""V14, lot 1 (20/12) : ce que les mesures sur le serveur ont montré à Bordeaux et à Lyon."""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
os.environ.setdefault("MONGO_URL", "mongodb://localhost:27017")
os.environ.setdefault("DB_NAME", "test")
import server as S  # noqa: E402


def st(sid, name, lat, lon, modes=("tram",)):
    return {"id": sid, "name": name, "lat": lat, "lon": lon, "modes": list(modes)}


def test_bordeaux_un_seul_hotel_de_ville_par_reseau():
    # trois « Hôtel de Ville » à moins de 60 m : le réseau de la région et deux quais du réseau de la ville
    region = st("gtfs:fre8bceb4ce1:MOBIITI:StopPlace:47276", "Hôtel de Ville", 44.83749, -0.57677)
    a = st("gtfs:bordeaux:THDVA", "Hôtel de Ville", 44.83760, -0.57690)
    b = st("gtfs:bordeaux:THDVB", "Hôtel de Ville", 44.83740, -0.57640)
    out = S.drop_cross_network_dupes([region, a, b])
    assert [x["id"] for x in out] == [a["id"], b["id"]]


def test_un_autre_nom_ou_trop_loin_reste():
    region = st("gtfs:fre8bceb4ce1:X", "Gare Saint-Jean", 44.82600, -0.55600)
    loin = st("gtfs:fre8bceb4ce1:Y", "Hôtel de Ville", 44.84500, -0.57677)
    ville = st("gtfs:bordeaux:THDVA", "Hôtel de Ville", 44.83760, -0.57690)
    assert len(S.drop_cross_network_dupes([region, loin, ville])) == 3


def test_sans_reseau_de_ville_rien_ne_change():
    xs = [st("gtfs:fre8bceb4ce1:A", "Mairie", 45.0, 1.0), st("gtfs:zest:B", "Mairie", 45.0001, 1.0)]
    assert S.drop_cross_network_dupes(xs) == xs


def test_reseaux_epingles_jamais_oublies():
    saved = dict(S._GTFS)
    keep = S.GTFS_KEEP
    try:
        S._GTFS.clear()
        S.GTFS_KEEP = 2
        S._gtfs_keep("bordeaux", (0, "b"))
        S._gtfs_keep("annecy", (0, "a"))
        S._gtfs_keep("agen", (0, "g"))
        assert "bordeaux" in S._GTFS and "annecy" not in S._GTFS and "agen" in S._GTFS
    finally:
        S._GTFS.clear()
        S._GTFS.update(saved)
        S.GTFS_KEEP = keep
