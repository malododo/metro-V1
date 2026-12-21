"""7.0 : les modes de transport — tram, RER, train (Transilien, TER), métro, bus — quoi qu'en disent les sources."""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
os.environ.setdefault("MONGO_URL", "mongodb://localhost:27017")
os.environ.setdefault("DB_NAME", "test")

import server as S  # noqa: E402


def test_navitia_mode():
    assert S.navitia_mode("physical_mode:Tramway") == "tram"
    assert S.navitia_mode({"id": "physical_mode:BusRapidTransit", "name": "TZen"}) == "bus"
    assert S.navitia_mode("physical_mode:RapidTransit") == "rer"
    assert S.navitia_mode({"id": "commercial_mode:RER", "name": "RER"}) == "rer"
    assert S.navitia_mode("physical_mode:LocalTrain") == "train"
    assert S.navitia_mode({"name": "Train Transilien"}) == "train"
    assert S.navitia_mode({"id": "commercial_mode:TER", "name": "TER"}) == "train"
    assert S.navitia_mode("physical_mode:Metro") == "metro"
    assert S.navitia_mode({"name": "Noctilien"}) == "bus"
    assert S.navitia_mode("physical_mode:Bus") == "bus"


def test_repair_mode_by_code():
    assert S.repair_mode("J", "rer") == "train"
    assert S.repair_mode("L", None) == "train"
    assert S.repair_mode("A", "train") == "rer"
    assert S.repair_mode("T3b", "bus") == "tram"
    assert S.repair_mode("T11", "rer") == "tram"
    assert S.repair_mode("TZen 4", "bus") == "bus"
    assert S.repair_mode("14", "metro") == "metro"
    assert S.repair_mode("96", "bus") == "bus"


def test_navitia_line_uses_the_code():
    ln = S.navitia_line({"id": "line:IDFM:C01739", "code": "J", "color": "CDCD00", "text_color": "000000",
                         "physical_modes": [{"id": "physical_mode:LocalTrain", "name": "Train"}]})
    assert ln.mode == "train" and ln.code == "J"
    ln = S.navitia_line({"id": "line:IDFM:C01742", "code": "A", "name": "RER A", "physical_modes": [{"id": "physical_mode:RapidTransit"}]})
    assert ln.mode == "rer"
    ln = S.navitia_line({"id": "line:IDFM:C01390", "code": "T3b", "physical_modes": [{"id": "physical_mode:Tramway"}]})
    assert ln.mode == "tram"


def test_networks_at_overlap():
    assert S.networks_at(43.738, 7.425)[0] == "monaco"  # Monte-Carlo
    assert "zest" in S.networks_at(43.738, 7.425)  # … et le Zest de Menton passe aussi
    assert S.networks_at(43.776, 7.497)[0] == "zest"
    # V10 : la vallée de la Roya (lignes de montagne du Zest), à 35 km de Menton : La Brigue, Tende, Sospel
    assert S.networks_at(44.0436, 7.5823)[0] == "zest"
    assert S.networks_at(44.090, 7.594)[0] == "zest"
    assert S.networks_at(43.873, 7.517)[0] == "zest"
    assert S.networks_at(48.857, 2.352)[0] == "idf"  # 10.0 : PRIM d'abord ; les TER des régions voisines ensuite
    assert S.networks_at(44.84, -0.58)[0] == "bordeaux"  # 8.0 : Bordeaux (TBM)
    assert S.networks_at(43.604, 1.444)[0] == "toulouse"
    assert S.networks_at(47.218, -1.554)[0] == "nantes"
    assert S.networks_at(42.70, 9.45)[0] == "bastia"  # 9.0 : Bastia, Ajaccio, Perpignan, Amiens…
    assert S.networks_at(49.894, 2.296)[0] == "amiens"
    assert S.networks_at(50.432, 2.833)[0] == "lens"  # Lens, pas Arras ni Douai tout près
    assert S.networks_at(46.0, -6.0) == ["idf"]  # en plein golfe de Gascogne : rien de connu, PRIM par défaut
    # 10.0 : un réseau de toute la France n'est proposé que là où il a des arrêts (ses cases), pas dans tout son rayon
    for lat, lon in ((44.518, 3.500), (45.76, 4.83), (48.69, 6.18)):
        for k in S.networks_at(lat, lon):
            if k in S._AUTO_CELLS:
                assert S.in_cells(lat, lon, S._AUTO_CELLS[k]), k


def test_tram_with_replacement_buses_stays_tram():
    ln = S.navitia_line({"id": "line:IDFM:C01389", "code": "T2", "physical_modes": [{"id": "physical_mode:Bus"}, {"id": "physical_mode:Tramway"}]})
    assert ln.mode == "tram"
    ln = S.navitia_line({"id": "line:x", "code": "4", "physical_modes": [{"id": "physical_mode:Bus"}]})
    assert ln.mode == "bus"


def test_suburban_bus_letters_stay_bus():
    assert S.repair_mode("A", "bus") == "bus"
    assert S.repair_mode("L", "bus") == "bus"
    ln = S.navitia_line({"id": "line:y", "code": "C", "physical_modes": [{"id": "physical_mode:Bus"}]})
    assert ln.mode == "bus"


def test_search_rank():
    names = [("Gare de Lyon", 2500), ("Lyon Part-Dieu", 400000), ("Gare Saint-Lazare", 3000), ("Lyon", 1800)]
    got = sorted(names, key=lambda x: S.search_rank("lyon", x[0], x[1]))
    assert got[0][0] == "Lyon" and got[-1][0] == "Lyon Part-Dieu"
    got = sorted([("Saint-Lazare", 3000), ("Gare Saint-Lazare", 2900), ("Lazare Carnot", 800)], key=lambda x: S.search_rank("st lazare", x[0], x[1]))
    assert got[0][0] in ("Saint-Lazare", "Gare Saint-Lazare")


def test_legacy_modes_for_old_firmware():
    out = S.legacy_modes({"transit": [{"line": {"code": "J", "mode": "train"}}, {"line": {"code": "A", "mode": "rer"}}], "x": "train"})
    assert out["transit"][0]["line"]["mode"] == "rer" and out["transit"][1]["line"]["mode"] == "rer" and out["x"] == "train"


def test_gtfs_memory_keeps_only_recent_networks():
    # 10.0 : toute la France, mais seulement les GTFS_KEEP réseaux servis le plus récemment en mémoire
    saved = dict(S._GTFS)
    try:
        S._GTFS.clear()
        for i in range(S.GTFS_KEEP + 3):
            S._gtfs_keep(f"n{i}", (0.0, object()))
        assert len(S._GTFS) == S.GTFS_KEEP and "n0" not in S._GTFS and f"n{S.GTFS_KEEP + 2}" in S._GTFS
    finally:
        S._GTFS.clear()
        S._GTFS.update(saved)


def test_api_routes_lead_to_their_own_function():
    """V10 : une fonction glissée entre « @api_router.get(…) » et la sienne prend sa place (la liste des stations
    proches a répondu « false » un moment). Chaque adresse de l'API mène à une fonction qui n'est pas un simple test."""
    # V14 (ARCH-01) : les horaires, les cartes et les écrans ont chacun leur fichier
    import cartes_routes, comptes_routes, ecrans_routes, horaires_routes  # noqa: E401
    every = [r for m in (S.api_router, *(x.router for x in (cartes_routes, comptes_routes, ecrans_routes, horaires_routes))) for r in m.routes]
    if not hasattr(S.app, "openapi"):
        return  # sans FastAPI (essais hors ligne)
    routes = {r.path.removeprefix("/api"): r.endpoint.__name__ for r in every if hasattr(r, "endpoint")}
    assert routes["/stations/nearby"] == "stations_nearby"
    assert routes["/lines/trains"] == "line_trains"
    assert routes["/lines/timetable"] == "line_timetable"
    import inspect
    for r in every:  # (V14, ARCH-04 : FastAPI récent range les routes incluses autrement dans app.routes)
        ep = getattr(r, "endpoint", None)
        if ep:
            assert inspect.signature(ep).return_annotation is not bool, f"{r.path} → {ep.__name__}"


def test_sncf_without_key():
    # V10, point 20 : les gares SNCF par le fichier national public, sans clé
    net = S.sncf_net()
    assert net and S.NETWORKS[net]["label"] == "SNCF"
    assert S.sncf_station("87686006") == "StopArea:OCE87686006"  # Paris Gare de Lyon
    import asyncio
    os.environ.pop("SNCF_API_KEY", None)
    res = asyncio.run(S.list_gares("Tende"))
    assert any(g["name"].startswith("Tende") and g["id"].startswith("sncf:") for g in res["gares"])


def test_siri_for_regions_and_new_networks():
    # V10, point 21 : Laval, La Roche-sur-Yon et les réseaux des Pays de la Loire sans flux lisent le SIRI régional
    assert S.NETWORKS["laval"]["siri"]["url"].startswith("https://api.okina.fr/gateway/pdl/")
    assert S.NETWORKS["saintbrieuc"].get("siri")
    pdl = [k for k, v in S.AUTO_NETWORKS.items() if v.get("region") == "52" and not v.get("rt")]
    assert pdl and all(S.NETWORKS[k].get("siri") for k in pdl)
