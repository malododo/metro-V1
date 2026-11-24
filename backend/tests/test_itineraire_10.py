"""10.0, chantier « itinéraire » : le trajet en cours (« Partir »), la fiche horaire (jour, rangement par heure) et la
lecture des horaires d'une journée dans un réseau GTFS. Tests hors ligne, sans serveur ni base."""
import os
import sys
from datetime import date

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import transit as t  # noqa: E402
from gtfs import Gtfs  # noqa: E402
from test_gtfs import GTFS  # noqa: E402  (le petit réseau fabriqué à la main)

T0 = 1_794_000_000
TRIP = {
    "from_name": "Domicile", "to": "Travail", "dep": "8:42", "arr": "9:08", "dep_ts": T0, "arr_ts": T0 + 26 * 60,
    "legs": [
        {"code": "12", "color": "#007852", "text_color": "#FFFFFF", "mode": "metro", "from": "Abbesses", "dep": "8:46", "to": "Pasteur", "dep_ts": T0 + 240, "arr_ts": T0 + 960, "car": "Montez au milieu (voiture 3 sur 5)"},
        {"code": "6", "color": "#6ECA97", "text_color": "#000000", "mode": "metro", "from": "Pasteur", "dep": "8:59", "to": "Bir-Hakeim", "dep_ts": T0 + 1020, "arr_ts": T0 + 1380},
    ],
}


def test_trip_before_departure():
    v = t.trip_view(TRIP, T0 - 4 * 60 - 10)
    assert v["phase"] == "before" and v["leave_in"] == 5
    assert v["text"] == "Partez dans 5 min · 12 > 6 · arrivée 9:08"
    assert v["line"]["code"] == "12" and v["alight"] == "Pasteur" and v["car"].startswith("Montez au milieu")


def test_trip_riding_shows_current_line():
    v = t.trip_view(TRIP, T0 + 1100)
    assert v["phase"] == "ride" and v["line"]["code"] == "6"
    assert v["text"] == "En route · 6 jusqu'à Bir-Hakeim · arrivée 9:08"


def test_trip_ends_five_minutes_after_arrival():
    assert t.trip_view(TRIP, T0 + 26 * 60 + 60)["phase"] == "arrived"
    assert t.trip_view(TRIP, T0 + 26 * 60 + 301) is None


def test_trip_malformed_is_ignored():
    assert t.trip_view(None, T0) is None
    assert t.trip_view({"dep_ts": "x"}, T0) is None
    assert t.trip_view({**TRIP, "arr_ts": T0 - 1}, T0) is None


def test_trip_text_fits_the_object():
    long = {**TRIP, "legs": [{**TRIP["legs"][0], "to": "Une station au nom vraiment très très long, bien plus que de raison"}]}
    v = t.trip_view(long, T0 + 300)
    assert len(v["text"]) <= 80 and v["text"].endswith("…")


def test_timetable_day_kinds():
    mon, sat, sun = date(2026, 11, 16), date(2026, 11, 21), date(2026, 11, 22)
    assert t.timetable_day("week", mon) == mon
    assert t.timetable_day("sat", mon) == sat and t.timetable_day("sun", mon) == sun
    assert t.timetable_day("week", sat) == date(2026, 11, 23)  # samedi : la semaine qui vient
    assert t.timetable_day("sun", sun) == sun


def test_timetable_view_groups_by_hour_and_after_midnight_last():
    secs = [5 * 3600 + 32 * 60, 5 * 3600 + 47 * 60, 5 * 3600 + 47 * 60 + 20, 8 * 3600 + 11 * 60, 24 * 3600 + 41 * 60]
    v = t.timetable_view(secs, now_sec=8 * 3600)
    assert v["hours"] == [{"h": 5, "m": [32, 47]}, {"h": 8, "m": [11]}, {"h": 0, "m": [41]}]
    assert v["first"] == "5:32" and v["last"] == "0:41" and v["count"] == 5
    assert v["next"] == {"h": 8, "m": 11}
    assert t.timetable_view(secs)["next"] is None  # un autre jour : pas de « prochain passage »
    assert t.timetable_view([])["first"] is None


def test_gtfs_timetable_one_day():
    g = Gtfs(GTFS)
    wed = date(2026, 11, 11)
    rows = g.timetable("PA", "T1", wed)
    # t1 8:00 et t2 8:20 (quai A1), t3 8:12 (quai A2), t4 8:12 (retour, quai A2) ; t5 seulement le week-end
    assert [s for s, _ in rows] == [8 * 3600, 8 * 3600 + 720, 8 * 3600 + 720, 8 * 3600 + 1200]
    assert {d for _, d in rows} == {"Centre C", "Place B", "Gare A"}
    sat = g.timetable("PA", "T1", date(2026, 11, 14))
    assert 8 * 3600 + 2400 in [s for s, _ in sat]
    assert g.timetable("PA", "T1", date(2026, 12, 25)) == []  # service retiré ce jour-là
    assert g.timetable("PA", "nope", wed) == [] and g.timetable("ZZ", "T1", wed) == []


def test_trip_screen_fields():
    v = t.trip_view(TRIP, T0 - 4 * 60 - 10)
    assert v["mins"] == 5 and v["progress"] == 0.0 and v["board"] == "Abbesses"
    assert v["steps"] == [{"t": "8:42", "label": "Domicile"}, {"t": "8:59", "label": "changement · 6"}, {"t": "9:08", "label": "Travail"}]
    r = t.trip_view(TRIP, T0 + 600)  # dans la 12 : 6 minutes avant Pasteur, un peu plus d'un tiers du trajet
    assert r["phase"] == "ride" and r["mins"] == 6 and r["alight"] == "Pasteur" and 0.38 <= r["progress"] <= 0.39
    a = t.trip_view(TRIP, T0 + 26 * 60 + 30)
    assert a["phase"] == "arrived" and a["progress"] == 1.0 and a["mins"] == 0


# ---- 10.0 Labo, « Partager mon trajet » : la page qu'ouvre un proche
def test_shared_page_shows_trip_and_escapes():
    legs = TRIP["legs"] + [{"code": "<b>", "color": "red;background:url(x)", "text_color": "#FFFFFF"}]
    v = t.trip_view(TRIP, T0 + 1100)
    page = t.shared_trip_page(v, legs, "Malo <script>", "9:01")
    assert "Malo &lt;script&gt; est en route" in page and "<script>" not in page
    assert "Arrivée vers 9:08" in page and "jusqu’à Bir-Hakeim" in page
    assert 'background:#007852' in page and "url(x)" not in page and "&lt;b&gt;" in page
    assert 'http-equiv="refresh"' in page and "Mis à jour à 9:01" in page


def test_shared_page_before_and_ended():
    v = t.trip_view(TRIP, T0 - 4 * 60 - 10)
    assert "Départ dans 5 min" in t.shared_trip_page(v, TRIP["legs"], "", "8:37")
    ended = t.shared_trip_page(None, [], "Malo", "9:20")
    assert "Ce trajet est terminé" in ended and "refresh" not in ended and "Malo" not in ended


def test_timetable_bands_read_as_frequency():
    """V10, point 17 : un métro « toutes les 2 min » à l'heure de pointe, « toutes les 4 à 6 min » tôt le matin."""
    from transit import timetable_bands
    early = list(range(5 * 3600 + 1800, 7 * 3600, 300))                     # toutes les 5 min
    rush = list(range(7 * 3600, 9 * 3600 + 1800, 120))                     # toutes les 2 min
    day = list(range(9 * 3600 + 1800, 21 * 3600, 240))                      # toutes les 4 min
    b = timetable_bands(early + rush + day, now_sec=8 * 3600)
    assert b[0]["from"] == "5:30" and b[0]["to"] == "7:00" and b[0]["lo"] == b[0]["hi"] == 5
    assert b[1]["lo"] == b[1]["hi"] == 2 and b[1]["now"] is True
    assert b[-1]["to"] == "20:58"
    assert timetable_bands([3600]) == []


def test_route_tables_one_train_per_column():
    """V10, point 17 : un train par colonne avec son code mission, à partir de la station ; « None » sans arrêt."""
    from transit import route_tables
    row = lambda sid, name, *dts: {"stop_point": {"name": name, "stop_area": {"id": sid}}, "date_times": [{"date_time": x} for x in dts]}
    data = {"route_schedules": [{
        "display_informations": {"direction": "Saint-Germain-en-Laye (Saint-Germain-en-Laye)"},
        "table": {"headers": [{"display_informations": {"trip_short_name": "ZEUS"}}, {"display_informations": {"trip_short_name": "QIKY"}}, {"display_informations": {"trip_short_name": "NEMO"}}],
                  "rows": [row("sa:vin", "Vincennes", "20261124T075800", "", "20261124T080600"),
                           row("sa:nat", "Nation", "20261124T080200", "20261124T080600", ""),
                           row("sa:gdl", "Gare de Lyon", "20261124T080500", "", ""),
                           row("sa:sgl", "Saint-Germain-en-Laye", "20261124T083400", "20261124T083800", "")]}}]}
    t = route_tables(data, "sa:nat", "Nation")
    assert len(t) == 1 and t[0]["stops"] == ["Nation", "Gare de Lyon", "Saint-Germain-en-Laye"]
    assert [x["code"] for x in t[0]["trains"]] == ["ZEUS", "QIKY"]       # NEMO ne s'arrête pas à Nation
    assert t[0]["trains"][1]["times"] == ["8:06", None, "8:38"]
    assert route_tables(data, "sa:nat", "Nation", ["Boissy-Saint-Léger"]) == []
