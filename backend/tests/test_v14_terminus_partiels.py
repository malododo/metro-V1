"""V14 (22/12) : la 12 coupée après Porte de Versailles. À Abbesses vers Mairie d'Issy, les métros « Porte de Versailles »
comptent ; ceux qui vont vers Mairie d'Aubervilliers, non."""
import asyncio
from datetime import datetime, timedelta

import server as S

M12 = S.Line(id="line:IDFM:C01382", code="12", mode="metro")
ABBESSES = S.Station(id="stop_area:IDFM:71432", name="Abbesses", lat=48.88461, lon=2.33823)


def departs(monkeypatch, station, line, direction, dests):
    now = datetime.now(S.PARIS)
    trains = [{"time": now + timedelta(minutes=2 + i), "destination": d, "realtime": True, "aimed": None} for i, d in enumerate(dests)]

    async def faux(sid, lid):
        return trains

    async def rien(*a, **k):
        return None

    async def noms(st, ln, d, g):
        return [d]
    monkeypatch.setattr(S, "prim_key", lambda: "x")
    monkeypatch.setattr(S, "prim_departures", faux)
    monkeypatch.setattr(S, "record_delays", rien)
    monkeypatch.setattr(S, "departure_names", noms)
    deps, _ = asyncio.run(S.fetch_stop_departures(station, line, direction, False, now))
    return [d["destination"] for d in deps]


def test_ligne_coupee_les_metros_arretes_avant_comptent(monkeypatch):
    got = departs(monkeypatch, ABBESSES, M12, "Mairie d'Issy", ["Porte de Versailles", "Mairie d'Aubervilliers", "Porte de Versailles"])
    assert got == ["Porte de Versailles", "Porte de Versailles"]


def test_l_autre_sens_ne_prend_pas_ceux_la(monkeypatch):
    got = departs(monkeypatch, ABBESSES, M12, "Mairie d'Aubervilliers", ["Porte de Versailles", "Mairie d'Aubervilliers", "Front Populaire"])
    assert got == ["Mairie d'Aubervilliers", "Front Populaire"]


def test_la_13_garde_ses_branches(monkeypatch):
    la_fourche = S.Station(id="stop_area:IDFM:1", name="Place de Clichy", lat=48.88366, lon=2.32744)
    m13 = S.Line(id="line:IDFM:C01383", code="13", mode="metro")
    got = departs(monkeypatch, la_fourche, m13, "Saint-Denis - Université", ["Asnières - Gennevilliers - Les Courtilles", "Châtillon - Montrouge", "Saint-Denis - Université"])
    assert got == ["Saint-Denis - Université"]


def test_un_rer_ne_change_que_s_il_n_y_a_rien(monkeypatch):
    gdl = S.Station(id="stop_area:IDFM:73626", name="Gare de Lyon", lat=48.84446, lon=2.37403)
    d = S.Line(id="line:IDFM:C01728", code="D", mode="rer")
    assert departs(monkeypatch, gdl, d, "Melun", ["Villeneuve-Saint-Georges", "Melun"]) == ["Melun"]
    assert departs(monkeypatch, gdl, d, "Melun", ["Villeneuve-Saint-Georges", "Creil"]) == ["Villeneuve-Saint-Georges"]


def sens(direction, dests, line=M12, station=ABBESSES, **k):
    return asyncio.run(S.shown_direction(station, line, direction, k.get("both", False), [], [{"destination": d} for d in dests]))


def test_le_terminus_ecrit_est_celui_des_metros():
    assert sens("Mairie d'Issy", ["Porte de Versailles", "Porte de Versailles"]) == "Porte de Versailles"


def test_un_seul_metro_jusqu_au_bout_garde_le_terminus_choisi():
    assert sens("Mairie d'Issy", ["Porte de Versailles", "Mairie d'Issy"]) == "Mairie d'Issy"
    assert sens("Mairie d'Issy", []) == "Mairie d'Issy"


def test_les_deux_sens_n_ecrivent_pas_de_terminus():
    assert sens(None, ["Porte de Versailles"], both=True) is None


def test_un_nom_inconnu_ne_remplace_rien():
    assert sens("Mairie d'Issy", ["Métro"]) == "Mairie d'Issy"


def test_un_terminus_partiel_deja_dans_le_groupe_s_ecrit_aussi():
    got = asyncio.run(S.shown_direction(ABBESSES, M12, "Mairie d'Issy", False, ["Mairie d'Issy", "Porte de Versailles"], [{"destination": "Porte de Versailles"}]))
    assert got == "Porte de Versailles"
