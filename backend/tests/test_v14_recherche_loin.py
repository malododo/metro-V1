"""V14 (22/12) : une station d'une autre ville se trouve aussi depuis Paris, après celles d'ici."""
from horaires_routes import search_rank


def tri(q, *l):
    return [x[0] for x in sorted(l, key=lambda x: search_rank(q, *x))]


def test_loin_mais_du_meme_nom_avant_un_vague_voisin():
    assert tri("Rihour", ("Rochechouart - Clignancourt", 3000, False), ("Rihour", 204000, True)) == ["Rihour", "Rochechouart - Clignancourt"]


def test_pres_dabord():
    assert tri("Hôtel de Ville", ("Hôtel de Ville", 390000, True), ("Hôtel de Ville", 1200, True), ("Hôtel de Ville d'Ivry", 6000, False))[:2] == ["Hôtel de Ville", "Hôtel de Ville d'Ivry"]


def test_les_noms_des_autres_villes_sont_lus():
    import horaires_routes as H
    assert H.far_names() > 500
    assert "lyon" in H._FAR["bellecour"] and "lille" in H._FAR["wazemmes"] and "toulouse" in H._FAR["capitole"]


def test_un_pole_remplace_la_gare_seule():
    import server as S
    g = {"id": "gtfs:sncf:1", "name": "Paris Gare de Lyon Hall 1 - 2", "lat": 48.84495, "lon": 2.37348, "modes": ["train"]}
    p = {"id": "stop_area:IDFM:73626", "name": "Gare de Lyon", "lat": 48.844569, "lon": 2.375146, "modes": ["bus", "metro", "rer", "train"]}
    assert S.prefer_sncf_gares([g, p], "sncf") == [p]
    seul = {**p, "modes": ["bus"]}
    assert S.prefer_sncf_gares([g, seul], "sncf") == [g, seul]


def test_la_station_se_pose_la_ou_la_carte_la_dessine(tmp_path, monkeypatch):
    import json
    import horaires_routes as H
    import server as S
    (tmp_path / "stations.json").write_text(json.dumps([["Laval", -0.76112, 48.07635], ["Gare de Lyon", 2.37275, 48.84511], ["Hôtel de Ville", -0.57626, 44.83733]]))
    monkeypatch.setattr(S, "NET_PREBUILT", tmp_path)
    assert H.drawn_at("Laval", 48.07626, -0.76093) == [-0.76112, 48.07635]
    assert H.drawn_at("Hôtel de Ville", 44.83766, -0.57638) == [-0.57626, 44.83733]
    assert H.drawn_at("Paris Gare de Lyon Hall 1 - 2", 48.84495, 2.37348) == [2.37275, 48.84511]
    assert H.drawn_at("Bercy", 48.8451, 2.3728) is None


def test_sans_position_seulement_les_reseaux_du_mot():
    import horaires_routes as H
    if not H._NAMES:
        H.far_names()
    assert "lyon" in H.wide_nets("bellecour") and "roma" in H.wide_nets("colosseo") and "hongkong" in H.wide_nets("tsim sha tsui")
    assert len(H.wide_nets("bellecour")) <= H.WIDE_MOST + 5 and len(H.wide_nets("gare")) <= H.WIDE_MOST + 5
    assert not H.wide_nets("zzxqzz")
