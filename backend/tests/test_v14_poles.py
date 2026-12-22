"""V14, lot 7 (22/12) : les pôles, le métro et le tram d'une même station, les fausses arrivées, la direction vers sa propre
gare, et l'alerte écrite une seule fois."""
import asyncio
from datetime import datetime

import pytest
from fastapi import HTTPException

import poles
import server as S
import horaires_routes as H  # noqa: E402 (après server)


def codes(st):
    return {(l["mode"], l["code"]) for l in st["lines"] if l["mode"] != "bus"}


def idf(lat, lon, name, r=60):
    return next(s for s in asyncio.run(S._map_idf(lat, lon, r, True)) if s["name"] == name)


def test_chatelet_les_halles_a_ses_metros():
    got = codes(idf(48.8617, 2.3471, "Châtelet - Les Halles", 200))
    assert {("rer", x) for x in "ABD"} | {("metro", x) for x in ("1", "4", "7", "11", "14")} <= got


def test_la_station_de_metro_garde_ses_lignes():
    assert codes(idf(48.8592, 2.3470, "Châtelet", 200)) == {("metro", x) for x in ("1", "4", "7", "11", "14")}


@pytest.mark.parametrize("lat,lon,name,want", [
    (48.8757, 2.3255, "Saint-Lazare", ("rer", "E")), (48.8752, 2.3277, "Haussmann Saint-Lazare", ("metro", "14")),
    (48.8803, 2.3553, "Gare du Nord", ("rer", "E")), (48.8534, 2.3440, "Saint-Michel Notre-Dame", ("metro", "10")),
    (48.8412, 2.3207, "Gare Montparnasse", ("metro", "13"))])
def test_les_autres_poles(lat, lon, name, want):
    assert want in codes(idf(lat, lon, name, 400))


def test_une_station_sans_correspondance_officielle_ne_change_pas():
    assert codes(idf(48.8494, 2.3370, "Luxembourg", 900)) == {("rer", "B")}


LYON = [("Jean Macé", 45.7461, 4.8424), ("Perrache", 45.7488, 4.8264), ("Grange Blanche", 45.7431, 4.8788),
        ("Charpennes Charles Hernu", 45.7705, 4.8633), ("Debourg", 45.7317, 4.8343)]


@pytest.mark.parametrize("name,lat,lon", LYON)
def test_lyon_metro_et_tram_ensemble(name, lat, lon):
    sts = [s for s in asyncio.run(S._map_gtfs("lyon", lat, lon, 500)) if s["name"] == name and codes(s)]
    assert sts and all({m for m, _ in codes(s)} == {"metro", "tram"} for s in sts)


def test_plus_aucune_station_coupee_en_deux():
    """Dans tous les réseaux : deux arrêts lourds du même nom, tout proches, ont les mêmes lignes."""
    bad = []
    for net in S.NETWORKS:
        if net == "idf" or not S.stop_index(net):
            continue
        for sts in S._link_stations(net).values():
            for i, a in enumerate(sts):
                for b in sts[i + 1:]:
                    if poles.dist(a, b) <= poles.MAX_TWIN_M and {l["mode"] for l in a["lines"]} != {l["mode"] for l in b["lines"]}:
                        la, lb = ({(l["mode"], l["code"]) for l in x["lines"] + S.linked_lines(net, x)} for x in (a, b))
                        if not {(l["mode"], l["code"]) for l in b["lines"]} <= la or not {(l["mode"], l["code"]) for l in a["lines"]} <= lb:
                            bad.append((net, a["name"]))
    assert not bad


def test_la_ligne_se_lit_a_sa_station():
    st = S.Station(id="gtfs:lyon:11853", name="Jean Macé", lat=45.7461, lon=4.8424)
    b = next(l for l in S._link_stations("lyon")[poles.key("Jean Macé")] if l["id"] != st.id)
    line = S.Line(id=b["lines"][0]["id"], code="B", mode="metro")
    assert S.line_stop(st, line).id == b["id"]
    assert H.stop_id_for(st.id, line.id) == b["id"]
    halles = S.Station(id="idfmap:IDFM:474151", name="Châtelet - Les Halles", lat=48.8617, lon=2.3471)
    assert S.line_stop(halles, S.Line(id="line:IDFM:C01384", code="14", mode="metro")).name == "Châtelet"
    assert S.line_stop(halles, S.Line(id="line:IDFM:C01742", code="A", mode="rer")).id == halles.id


def test_l_anneau():
    st = idf(48.8617, 2.3471, "Châtelet - Les Halles", 200)
    assert len(poles.ring(st["lines"])) == 6
    assert poles.ring([{"mode": "metro", "id": "line:IDFM:1", "color": "#FFBE00"}]) == []


def test_jamais_de_faux_trains(monkeypatch):
    async def rien(*a, **k):
        return None
    for f in ("gc_rows", "sncf_open_rows", "idf_arrivals"):
        monkeypatch.setattr(S, f, rien)
    monkeypatch.setattr(S, "sncf_key", lambda: None)
    monkeypatch.setattr(S, "GARE_DEMO", False)

    async def seule(g):
        return []
    monkeypatch.setattr(S, "gare_twins", seule)
    for board in ("departs", "arrivees"):
        with pytest.raises(HTTPException) as e:
            asyncio.run(H.gare_board(id="sncf:87276055", board=board, trains="tous"))
        assert e.value.status_code == 502
        assert asyncio.run(S.gare_rows_safe("sncf:87276055", datetime.now(S.PARIS), board)) == ([], False)


def test_aucune_arrivee_n_est_pas_une_panne(monkeypatch):
    async def vide(*a, **k):
        return []

    async def rien(*a, **k):
        return None
    monkeypatch.setattr(S, "gc_rows", vide)
    monkeypatch.setattr(S, "sncf_open_rows", rien)
    monkeypatch.setattr(S, "idf_arrivals", rien)
    monkeypatch.setattr(S, "sncf_key", lambda: None)
    assert asyncio.run(S.gare_rows("sncf:87000001", datetime.now(S.PARIS), "arrivees")) == ([], False)


def test_le_sens_vers_sa_propre_gare_disparait():
    d = {"demo": False, "directions": ["Gare de Lyon", "Montargis"], "groups": [{"name": "Paris Gare de Lyon", "names": ["Paris Gare de Lyon"], "partial": []}, {"name": "Montargis", "names": ["Montargis", "Montereau"], "partial": []}]}
    assert [g["name"] for g in H.drop_here(d, "Gare de Lyon")["groups"]] == ["Montargis"]
    assert H.drop_here(d, "Melun") is d
    seul = {"groups": [{"name": "Mairie d'Issy", "names": ["Mairie d'Issy"]}]}
    assert H.drop_here(seul, "Mairie d'Issy") is seul


def test_l_alerte_dit_la_ligne_une_fois():
    a = {"line_labels": ["RER A"], "tiny": "RER A: adaptation de l'offre", "level": 1, "lines": ["line:IDFM:C01742"]}
    t = H.traffic_line([a, {**a, "level": 3, "tiny": "Trafic interrompu"}])
    assert t["text"] == "RER A : Trafic interrompu" and t["n"] == 2
    assert H.traffic_line([a])["text"] == "RER A : Adaptation de l'offre"


def test_les_metros_autour_d_une_heure(monkeypatch):
    from datetime import timedelta
    now = datetime.now(S.PARIS)
    at = (now + timedelta(days=1)).replace(hour=12, minute=30, second=0, microsecond=0)

    async def fiche(station_id, line_id, day):
        assert day == at.date()
        return [(h * 3600 + m * 60, d) for h in range(6, 25) for m in range(1, 60, 3) for d in ("Châtelet", "Rosny-Bois-Perrier")], "gtfs"
    monkeypatch.setattr(S, "_timetable_secs", fiche)
    r = asyncio.run(H.line_times("gtfs:test:1", "gtfs:test:L", int(at.timestamp()), "Châtelet"))
    got = [datetime.fromtimestamp(x, S.PARIS).strftime("%H:%M") for x in r["times"]]
    assert got == ["12:25", "12:28", "12:31", "12:34", "12:37", "12:40"]
    assert asyncio.run(H.line_times("ch:1", "ch:2", int(at.timestamp())))["unsupported"]
    # minuit et demi : la fin de la journée de la veille
    nuit = (at + timedelta(days=1)).replace(hour=0, minute=30)
    r = asyncio.run(H.line_times("gtfs:test:1", "gtfs:test:L2", int(nuit.timestamp()), "Châtelet"))
    assert [datetime.fromtimestamp(x, S.PARIS).strftime("%H:%M") for x in r["times"]][2] == "00:31"


def test_la_recherche_donne_aussi_les_metros_du_pole(monkeypatch):
    rer = [{"id": f"line:IDFM:{i}", "code": c, "color": "#000", "text_color": "#FFF", "mode": "rer"} for i, c in (("C01742", "A"), ("C01743", "B"), ("C01728", "D"))]

    async def local(q):
        return [{"id": "idfmap:IDFM:474151", "name": "Châtelet - Les Halles", "lat": 48.86175, "lon": 2.34698, "network": "idf", "modes": ["rer"], "lines": rer}], []

    async def rien(*a, **k):
        return [], []
    monkeypatch.setattr(S, "_search_idf_local", local)
    for f in ("_search_idf", "_search_gtfs", "_search_ch"):
        monkeypatch.setattr(S, f, rien)
    st = asyncio.run(H.stations_search("chatelet les halles pole"))["stations"][0]
    assert {"A", "B", "D", "1", "4", "7", "11", "14"} <= {x["code"] for x in st["lines"]}
    assert st["modes"][:2] == ["metro", "rer"]
    assert len(rer) == 3  # la réponse gardée en mémoire ne grossit pas à chaque recherche


def test_saint_lazare_a_aussi_ses_trains():
    by = S._link_stations("idf")
    for n in ("Saint-Lazare", "Haussmann Saint-Lazare"):
        st = dict(by[poles.key(n)][0])
        codes = {x["code"] for x in st["lines"]} | {x["code"] for x in S.linked_lines("idf", st)}
        assert {"3", "12", "13", "14", "J", "L"} | ({"E"} if n[0] == "H" else set()) <= codes, (n, codes)
    les = by[poles.key("Les Halles")][0] if by.get(poles.key("Les Halles")) else None
    assert les is None or not {"A", "B", "D"} & {x["code"] for x in S.linked_lines("idf", les)}  # le métro seul reste seul
    assert all(x["id"].startswith("line:IDFM:") for x in by[poles.key("Gare Saint-Lazare")][0]["lines"])


def test_un_bus_au_nom_coupe_qui_finit_ici_n_est_pas_un_depart():
    assert H.ends_here("Gare d'Ermont Ea", "Gare d'Ermont - Eaubonne")
    assert H.ends_here("Gare d'Ermont Ea", "Ermont - Eaubonne")
    assert not H.ends_here("Gare d'Enghien-l", "Ermont - Eaubonne")
    assert not H.ends_here("Gare d'Ermont Ha", "Ermont - Eaubonne")  # Ermont Halte est une autre gare
    assert not H.ends_here("Parc des Sources", "Ermont - Eaubonne")
