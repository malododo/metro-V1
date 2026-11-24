"""10.0 — Toute la France (backend/france.py) : choix des horaires du point d'accès national, géométrie d'un réseau,
doublons, couverture par région. Sans réseau."""
from france import live_gap, CommuneGrid, Grid, cells, commune_point, in_cells, coverage, geometry, line_code, pick_feeds, same_network, why_skipped


def ds(i, title="Réseau urbain", publisher="Agglo", resources=None, **kw):
    return {"id": f"5cdbefd68b4c41178efda2{i:02d}", "type": "public-transit", "title": title, "publisher": {"name": publisher},
            "legal_owners": [], "offers": [{"nom_commercial": f"Réseau {i}", "nom_aom": f"Agglo {i}"}],
            "resources": resources if resources is not None else [gtfs(100 + i)], **kw}


def fid(i, k=1):
    """L'identifiant d'un réseau : « fr » + la fin du numéro du jeu de données, « -2 »… pour ses autres fichiers."""
    return "fr" + f"5cdbefd68b4c41178efda2{i:02d}"[-10:] + ("" if k == 1 else f"-{k}")


def gtfs(rid, title="gtfs.zip", size=300_000, available=True):
    return {"id": rid, "format": "GTFS", "type": "main", "title": title, "is_available": available, "filesize": size,
            "url": f"https://www.data.gouv.fr/api/1/datasets/r/0000-{rid}", "original_url": f"https://static.example/{rid}.zip"}


def rt(rid, features=("trip_updates",)):
    return {"id": rid, "format": "gtfs-rt", "type": "api", "features": list(features), "is_available": True,
            "original_url": f"https://rt.example/{rid}"}


def test_pick_feeds_keeps_public_transit_and_skips_known_idfm_school_and_long_distance():
    feeds = pick_feeds([
        ds(1),
        ds(2, resources=[gtfs(102), rt(902)]),
        ds(3, publisher="Île-de-France Mobilités"),
        ds(4, title="Transport scolaire du département"),
        ds(5, publisher="FlixBus France"),
        ds(6, resources=[gtfs(106, size=40_000_000)]),
        ds(7, resources=[gtfs(107, available=False)]),
        ds(8),  # déjà lu par networks.json
        {**ds(9), "type": "road-data"},
        ds(10, sub_types=["long_distance_coach"]),
    ], known_urls=["https://transport.data.gouv.fr/resources/108/download"])
    ids = sorted(feeds)
    assert ids == sorted([fid(1), fid(2), fid(6), fid(7)])  # 7 : marqué indisponible, mais essayé quand même
    a = feeds[fid(1)]
    assert a["label"] == "Réseau 1" and a["aom"] == "Agglo 1" and a["auto"] and "rt" not in a
    assert a["static"][0] == "https://transport.data.gouv.fr/resources/101/download"
    assert feeds[fid(2)]["rt"] == "https://rt.example/902"  # le flux des horaires en direct (trip_updates)
    assert feeds[fid(6)]["subset"] is True  # 40 Mo : seuls les arrêts demandés en mémoire


def test_pick_feeds_several_files_get_stable_suffixes_and_no_guessed_realtime():
    feeds = pick_feeds([ds(11, resources=[gtfs(211, "tram.zip"), gtfs(212, "bus.zip"), rt(911)])])
    assert sorted(feeds) == sorted([fid(11), fid(11, 2)])
    assert feeds[fid(11)]["static"][0].endswith("/212/download")  # « bus.zip » avant « tram.zip »
    assert all(m["rt"] == "https://rt.example/911" for m in feeds.values())  # V10 : le flux suit les deux fichiers


def test_pick_feeds_skips_vehicle_positions_only_realtime():
    feeds = pick_feeds([ds(12, resources=[gtfs(312), rt(913, ("vehicle_positions",))])])
    assert "rt" not in feeds[fid(12)]


def test_geometry_median_center_and_radius_ignore_one_far_stop():
    pts = [(48.69 + i * 0.001, 6.18 + i * 0.001) for i in range(40)] + [(43.3, 5.4)]  # un arrêt à Marseille, par erreur
    (lat, lon), r = geometry(pts)
    assert abs(lat - 48.71) < 0.01 and abs(lon - 6.2) < 0.01
    assert 10 <= r < 20
    assert geometry([]) is None


def test_same_network_when_most_stops_match():
    base = [(45.0 + i * 0.01, 5.0) for i in range(50)]
    g = Grid(base)
    assert same_network([(la + 0.0003, lo) for la, lo in base], g)  # à 30 m : les mêmes arrêts
    assert not same_network([(la, lo + 0.05) for la, lo in base], g)  # à 4 km : un autre réseau


def commune(code, reg, pop, lat, lon, nom=None):
    return {"code": code, "nom": nom or code, "codeRegion": reg, "population": pop, "centre": {"coordinates": [lon, lat]}}


def test_coverage_by_region_population_weighted():
    communes = [
        commune("54395", "44", 100_000, 48.69, 6.18, "Nancy"),
        commune("54001", "44", 1_000, 48.50, 6.00, "Petit-Village"),
        commune("57463", "44", 115_000, 49.12, 6.18, "Metz"),
        commune("2A004", "94", 70_000, 41.92, 8.74, "Ajaccio"),
    ]
    stops = Grid([(48.691, 6.181), (49.121, 6.181), (41.921, 8.741)])
    live = Grid([(48.691, 6.181)])
    cov = coverage(communes, stops, live, networks={"nancy": {"region": "44", "live": True}, "metz": {"region": "44"}})
    ge, co = cov["regions"]
    assert ge["name"] == "Grand Est" and co["name"] == "Corse"
    assert ge["schedules"] == round(100 * 215_000 / 216_000) and ge["live"] == round(100 * 100_000 / 216_000)
    assert ge["networks"] == 2 and ge["live_networks"] == 1
    assert co["schedules"] == 100 and co["live"] == 0
    assert cov["france"]["communes"] == 4 and cov["france"]["served"] == 3
    assert ge["missing"] == []  # Petit-Village : moins de 2 000 habitants, pas dans la liste à vérifier


def test_overseas_regions_after_metropolitan():
    cov = coverage([commune("97411", "04", 150_000, -20.88, 55.45), commune("13055", "93", 870_000, 43.29, 5.37)], Grid([]), Grid([]))
    assert [r["code"] for r in cov["regions"]] == ["93", "04"]
    assert cov["regions"][0]["missing"][0]["code"] == "13055"


def test_commune_grid_region_of_a_point():
    cg = CommuneGrid([commune("54395", "44", 1, 48.69, 6.18), commune("69123", "84", 1, 45.76, 4.83)])
    assert cg.region(48.7, 6.2) == "44" and cg.region(45.75, 4.85) == "84"
    assert cg.region(10.0, -60.0) is None


def test_same_stops_but_other_lines_is_not_a_duplicate():
    base = [(45.0 + i * 0.01, 5.0) for i in range(50)]
    g = Grid(base)
    near = [(la + 0.0003, lo) for la, lo in base]
    # le réseau urbain republié : mêmes arrêts, mêmes lignes → doublon
    assert same_network(near, g, codes=["Ligne 1", "L2", "3"], other_codes=["1", "2", "3", "4"])
    # les cars de la région aux mêmes arrêts, avec leurs propres lignes → gardés
    assert not same_network(near, g, codes=["101", "102", "T72"], other_codes=["1", "2", "3", "4"])
    assert line_code("Ligne 12") == "12" and line_code("L 4") == "4" and line_code("T3a") == "T3A"


def test_community_gtfs_when_no_main_file_and_report_reasons():
    community = {**gtfs(501), "type": "community"}
    assert fid(13) in pick_feeds([ds(13, resources=[community])])
    assert sorted(pick_feeds([ds(14, resources=[gtfs(502), {**gtfs(503), "type": "community"}])])) == [fid(14)]
    netex = {"id": 504, "format": "NeTEx", "type": "main", "url": "https://x/netex.zip"}
    assert why_skipped(ds(15, resources=[netex])) == "sans-gtfs:NeTEx"
    assert why_skipped(ds(16, title="Transport scolaire")) == "scolaire-ou-evenement"
    assert why_skipped(ds(17, publisher="FlixBus")) == "idf-ou-longue-distance"
    assert why_skipped(ds(18), known_urls=["https://transport.data.gouv.fr/resources/118/download"]) == "deja-lu"
    assert why_skipped(ds(19)) is None


def test_commune_point_is_the_town_hall():
    arles = {**commune("13004", "93", 51_000, 43.55, 4.66, "Arles"), "mairie": {"coordinates": [4.6277, 43.6766]}}
    assert commune_point(arles) == (43.6766, 4.6277)  # la mairie, pas le centre de la commune (en Camargue)
    assert commune_point(commune("54395", "44", 1, 48.69, 6.18)) == (48.69, 6.18)
    cov = coverage([arles], Grid([(43.678, 4.63)]), Grid([]))
    assert cov["regions"][0]["schedules"] == 100


def test_cells_keep_a_ferry_network_out_of_inland_towns():
    ferry = cells([(43.30, 5.36), (41.92, 8.74), (36.80, 10.18)])  # Marseille, Ajaccio, Tunis
    keys = {tuple(c) for c in ferry}
    assert in_cells(43.29, 5.40, keys) and in_cells(41.90, 8.70, keys)
    assert not in_cells(44.518, 3.500, keys)  # Mende


def test_urban_and_school_network_is_kept_and_query_strings_matter():
    assert fid(20) in pick_feeds([ds(20, title="Réseau urbain et scolaire TBM")])
    assert why_skipped(ds(21, title="Réseau scolaire de Pas-de-Calais (62)")) == "scolaire-ou-evenement"
    a = {**gtfs(601), "original_url": "https://exs.cityway.fr/gtfs.aspx?key=OPENDATA&operatorCode=GRANVILLE"}
    # networks.json lit l'opérateur de Saint-Malo sur le même serveur : Granville n'est pas « déjà lu » pour autant
    known = ["https://exs.cityway.fr/gtfs.aspx?key=OPENDATA&operatorCode=SAINTMALO"]
    assert fid(22) in pick_feeds([ds(22, resources=[a])], known_urls=known)
    assert why_skipped(ds(22, resources=[a]), known_urls=known) is None


def test_same_numbers_but_other_colors_is_another_network():
    base = [(47.39 + i * 0.002, 0.69) for i in range(50)]
    g = Grid(base)
    near = [(la + 0.0003, lo) for la, lo in base]
    tours = ["1|#E2001A", "2|#0069B4", "3|#00A650", "4|#F39200"]
    # le car régional Rémi : ses lignes 1 à 4 passent aux mêmes arrêts, mais avec ses propres couleurs
    assert not same_network(near, g, codes=["1|#6C2B83", "2|#6C2B83", "3|#6C2B83"], other_codes=tours)
    # le même réseau de Tours republié : mêmes numéros, mêmes couleurs (écrites autrement)
    assert same_network(near, g, codes=["Ligne 1|e2001a", "2|#0069B4", "3|"], other_codes=tours)


def test_big_networks_keep_only_requested_stations():
    """V10, point 2 : la SNCF nationale (poids du fichier inconnu, 3 421 gares sur 538 km) et les grands réseaux
    régionaux passent en « subset » ; un réseau de ville reste lu en entier."""
    import france as fr
    assert fr.needs_subset({"stops": 3421, "radius_km": 538.1})
    assert fr.needs_subset({"stops": 17971, "radius_km": 90})
    assert fr.needs_subset({"subset": True, "stops": 10})
    assert not fr.needs_subset({"stops": 1245, "radius_km": 20.4})
    assert not fr.needs_subset({})



def test_trip_updates_all_feeds():
    # V10 : deux flux d'horaires en direct (urbain et interurbain) : les deux sont lus ; un flux sans « features » mais
    # nommé « trip-updates » aussi ; les positions des véhicules seules, non
    unnamed = {"id": 915, "format": "gtfs-rt", "type": "api", "features": [], "is_available": True,
               "original_url": "https://rt.example/gtfs-rt-trip-updates"}
    unknown = {"id": 917, "format": "gtfs-rt", "type": "api", "features": [], "is_available": False,
               "original_url": "https://pysae.example/groups/x/gtfs-rt"}
    alerts = {"id": 918, "format": "gtfs-rt", "type": "api", "features": [], "original_url": "https://rt.example/gtfs-rt-alerts"}
    feeds = pick_feeds([ds(13, resources=[gtfs(313), rt(913), rt(914), unnamed, rt(916, ("vehicle_positions",)), unknown, alerts])])
    assert feeds[fid(13)]["rt"] == ["https://rt.example/913", "https://rt.example/914", "https://rt.example/gtfs-rt-trip-updates",
                                    "https://pysae.example/groups/x/gtfs-rt"]


def test_live_gap():
    assert live_gap(ds(20, resources=[gtfs(320), rt(920)])) is None
    assert live_gap(ds(21, resources=[gtfs(321), {"format": "SIRI Lite", "url": "https://siri.example"}])) == "siri"
    assert live_gap(ds(22, resources=[gtfs(322), rt(922, ("vehicle_positions",))])) == "positions"
    assert live_gap(ds(23, resources=[gtfs(323)])) == "rien"
