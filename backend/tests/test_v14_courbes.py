"""V14 (MAP-13) : les courbes d'Île-de-France (backend/courbes.py), hors ligne."""
import pytest

np = pytest.importorskip("numpy")
pytest.importorskip("scipy")

import courbes as K  # noqa: E402


def turns(p):
    a = np.diff(np.asarray(p), axis=0)
    h = np.degrees(np.arctan2(a[:, 1], a[:, 0]))
    return np.abs((np.diff(h) + 180) % 360 - 180)


def test_un_angle_droit_devient_une_courbe():
    p = np.array([(0, 0), (1000, 0), (1000, 1000)], float)
    (c,) = K.curve_line([p], "metro")
    assert turns(K.thin(c)).max() < 13
    assert np.hypot(*(c[0] - p[0])) < 1 and np.hypot(*(c[-1] - p[-1])) < 1  # les terminus ne bougent pas
    assert K.cKDTree(K.resample(p, 2)).query(c)[0].max() < 50  # et le coin coupé reste dans la largeur d’un carrefour


def test_une_ligne_droite_reste_droite_et_legere():
    (c,) = K.curve_line([np.array([(0, 0), (3000, 0)], float)], "rer")
    assert len(K.thin(c)) == 2


def test_une_branche_quitte_le_tronc_sans_angle_ni_trou():
    tronc = np.array([(0, 0), (4000, 0)], float)
    branche = np.array([(2000, 0), (2600, 500), (3200, 1500)], float)
    out = K.curve_line([tronc, branche], "metro")
    assert len(out) == 2
    b = min(out, key=K.length)
    assert min(np.hypot(*(K.resample(max(out, key=K.length), 2) - e).T).min() for e in (b[0], b[-1])) < 3
    assert turns(K.thin(b)).max() < 13


def test_cote_a_cote_de_part_et_d_autre_quel_que_soit_le_sens():
    a = np.array([(0, 0), (3000, 0)], float)
    b = np.array([(3600, -500), (3000, 5), (0, 5), (-600, -500)], float)  # dessinée dans l'autre sens
    seen = {}
    for k, p, off in K.side_by_side([("a", "metro", [a]), ("b", "metro", [b])]):
        i = int(np.abs(p[:, 0] - 1500).argmin()) if p[:, 0].min() <= 1500 <= p[:, 0].max() else None
        if i is not None:
            d = np.sign(p[-1][0] - p[0][0])
            seen[k] = off * d  # ramené au même sens
    assert sorted(seen.values()) == [-0.5, 0.5]


def test_deux_lignes_qui_se_croisent_ne_se_decalent_pas():
    out = K.side_by_side([("a", "metro", [np.array([(0, 0), (2000, 0)], float)]), ("b", "metro", [np.array([(1000, -900), (1000, 900)], float)])])
    assert all(off == 0 for _, _, off in out)


def test_openstreetmap_ailleurs_ou_incomplet_garde_le_fichier_officiel():
    officiel = [np.array([(0, 0), (3000, 0)], float) + (2.35 * K.KX, 48.86 * K.KY)]
    ways = {"1": K.to_ll(officiel[0][:1] + np.array([(0, 0), (1000, 0)]))}
    assert K.osm_metro("1", {"ways": ways, "routes": [{"t": "subway", "ref": "1", "w": [1]}]}, officiel) == []
    assert K.osm_metro("1", {}, officiel) == []
    ways = {"1": K.to_ll(officiel[0] + (0, 4))}
    assert K.osm_metro("1", {"ways": ways, "routes": [{"t": "subway", "ref": "1", "w": [1]}]}, officiel)


def test_une_correspondance_se_pose_au_croisement():
    import json
    a, b = np.array([(0, 0), (1000, 0)], float), np.array([(500, -500), (500, 500)], float)
    lon, lat = K.to_ll([(420, 60)])[0]
    st = {"geometry": {"coordinates": [lon, lat]}, "properties": {"lines": json.dumps([{"id": "a"}, {"id": "b"}])}}
    assert K.place_hubs({"a": [a], "b": [b]}, [st]) == 1
    assert np.hypot(*(K.to_xy([st["geometry"]["coordinates"]])[0] - (500, 0))) < 6
    assert st["properties"]["lon0"] == lon


def test_un_train_emmele_au_rer_est_range_dessous_et_son_faux_detour_retire():
    rer = [np.array([(0, 0), (6000, 0)], float)]
    train = K.to_ll([(0, 8), (2000, 8), (2300, 90), (2900, 90), (3200, 8), (6000, 8)])
    out = [K.to_xy(p) for p in K.under_rer([train], rer)]
    assert max(np.abs(p[:, 1]).max() for p in out) < 35
    loin = K.to_ll([(0, 900), (6000, 900)])
    assert K.under_rer([loin], rer) == [loin]


def test_un_ter_gris_en_double_part_le_reste_seul_reste():
    autre = [np.array([(0, 0), (6000, 0)], float)]
    rest, km0, km1 = K.alone([K.to_ll([(0, 20), (6000, 20)])], autre)
    assert rest == [] and km0 > 5.9 and km1 == 0
    rest, _, km1 = K.alone([K.to_ll([(0, 20), (12000, 20)])], autre)
    assert len(rest) == 1 and 5 < km1 < 7
