"""V14 lot 10 : Hong Kong en direct (VILLE-02), les villes d'Italie remises au propre (VILLE-01), chaque ville à son heure
(VILLE-03), la fiche sans grille horaire (VILLE-05). Sans réseau : de vraies réponses, raccourcies."""
import asyncio
import csv
import io
import os
import sys
import zipfile
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import gtfs as G  # noqa: E402
import gtfs_prep as P  # noqa: E402
import hongkong as H  # noqa: E402

HK, PARIS = ZoneInfo("Asia/Hong_Kong"), ZoneInfo("Europe/Paris")
NOW = datetime(2026, 12, 23, 8, 35, 15, tzinfo=HK)
MTR = {"data": {"EAL-ADM": {"UP": [{"dest": "LOW", "plat": "7", "time": "2026-12-23 08:37:11", "valid": "Y"},
                                   {"dest": "LMC", "plat": "7", "time": "2026-12-23 08:39:11", "valid": "Y"},
                                   {"dest": "LOW", "plat": "7", "time": "2026-12-23 08:41:11", "valid": "N"}]}},
       "isdelay": "N", "status": 1, "message": "successful"}


def zip_of(files: dict) -> bytes:
    b = io.BytesIO()
    with zipfile.ZipFile(b, "w") as z:
        for k, v in files.items():
            z.writestr(k, v)
    return b.getvalue()


# ------------------------------------------------------------------ VILLE-02 : lire les réponses
def test_metro_heures_de_hong_kong_et_trains_non_valides():
    r = H.parse_mtr(MTR, "EAL", "ADM")
    assert [d["dest"] for d in r["deps"]] == ["LOW", "LMC"]
    assert r["deps"][0]["time"] == datetime(2026, 12, 23, 1, 37, 11, tzinfo=PARIS)  # 8 h 37 là-bas, 1 h 37 à Paris
    assert not r["delay"] and r["alert"] is None


def test_metro_service_modifie_une_phrase_et_aucun_train():
    r = H.parse_mtr({"status": 0, "message": "Special train service  arrangements are now in place", "isdelay": "Y"}, "TWL", "TST")
    assert r["deps"] == [] and r["delay"] and r["alert"] == "Special train service arrangements are now in place"


def test_tram_des_minutes():
    r = H.parse_lrt({"status": 1, "system_time": "2026-12-23 08:35:00", "platform_list": [{"platform_id": 3, "route_list": [
        {"route_no": "610", "dest_en": "Tuen Mun Ferry Pier", "time_en": "4 mins", "stop": 0},
        {"route_no": "614", "dest_en": "Tuen Mun Ferry Pier", "time_en": "Arriving", "stop": 0},
        {"route_no": "615", "dest_en": "Siu Hong", "time_en": "2 mins", "stop": 1}]}]}, NOW)
    assert [(d["route"], (d["time"] - datetime(2026, 12, 23, 8, 35, tzinfo=HK)).seconds // 60) for d in r["deps"]] == [("614", 0), ("610", 4)]


def test_bus_une_seule_fois_et_heure_prevue_dite_prevue():
    row = {"co": "KMB", "route": "1A", "dir": "O", "dest_en": "STAR FERRY", "eta": "2026-12-23T08:41:00+08:00", "rmk_en": ""}
    r = H.parse_bus({"data": [row, {**row, "service_type": 2}, {**row, "eta": None}, {**row, "eta": "2026-12-23T08:55:00+08:00", "rmk_en": "Scheduled Bus"}]}, "KMB")
    assert [d["realtime"] for d in r["deps"]] == [True, False]


GROUPS = [{"name": "Lo Wu", "names": ["Lo Wu", "Lok Ma Chau"], "partial": ["Lok Ma Chau"]}, {"name": "Admiralty", "names": ["Admiralty"], "partial": []}]


def test_ranger_dans_le_bon_sens():
    assert H.fit({"dest": "Lok Ma Chau", "dir": 0}, GROUPS)["hit"] == "Lok Ma Chau"
    assert H.fit({"dest": "Tai Po Market", "dir": 0}, GROUPS)["hit"] == "Lo Wu"  # terminus partiel : son sens
    assert H.fit({"dest": "Ailleurs", "dir": 0}, GROUPS, flip=True)["hit"] == "Admiralty"  # Citybus dit l'inverse de KMB
    assert H.fit({"dest": "Ailleurs", "dir": None}, GROUPS) is None


ST = {"id": "MTR:ADM", "name": "Admiralty", "children": ["MTR:ADM"]}
ROUTE = {"id": "MTR:EAL", "code": "EAL", "mode": "metro"}
NAMES = {"LOW": "Lo Wu", "LMC": "Lok Ma Chau"}


def ask_live(fetch, st=ST, route=ROUTE, groups=GROUPS, **k):
    return H.live(st, route, groups, lambda q: True, NAMES.get, NOW, fetch=fetch, **k)


def test_direct_puis_panne_jamais_d_heure_inventee():
    H._GOT.clear()
    calls = []

    async def good(url):
        calls.append(url)
        return MTR

    async def bad(url):
        raise OSError("coupé")

    async def go():
        a, b = await asyncio.gather(ask_live(good), ask_live(good))
        assert len(calls) == 1 and a["deps"] == b["deps"]  # une seule demande pour deux fiches
        assert [(d["destination"], d["realtime"]) for d in a["deps"]] == [("Lo Wu", True), ("Lok Ma Chau", True)]
        e = next(iter(H._GOT.values()))
        e["at"] -= 30  # une demi-minute plus tard, en panne : la réponse d'avant sert encore
        assert (await ask_live(bad))["deps"]
        await asyncio.sleep(0.01)
        e["at"] -= 90
        r = await ask_live(bad)
        assert r["deps"] is None and not r["pending"]
    asyncio.run(go())


def test_source_lente_on_n_attend_pas():
    H._GOT.clear()

    async def slow(url):
        await asyncio.sleep(0.4)
        return MTR

    async def go():
        t = asyncio.get_running_loop().time()
        d, pending = await H.ask("lent", slow, wait=0.05)
        assert d is None and pending and asyncio.get_running_loop().time() - t < 0.2
        await asyncio.sleep(0.45)
        assert (await H.ask("lent", slow))[0] == MTR
    asyncio.run(go())


def test_deux_compagnies_sur_la_meme_ligne():
    assert {x[0] for x in H.urls_of(["KMB:AAA", "CTB:001", "MTR:TST"], "KMB+CTB:101")} == {"KMB", "CTB"}
    assert [x[0] for x in H.urls_of(["KMB:AAA", "CTB:001"], "CTB:1")] == ["CTB"]


# ------------------------------------------------------------------ VILLE-05 : la fiche sans grille
def test_fiche_d_un_bus():
    times = {"KMB:1A": {"0|Star Ferry": {"from": "Sau Mau Ping (Central)", "st": "1",
                                         "days": {"week": [[315, 420, 900], [420, 600, 300], [600, 1020, 600], [1020, 1200, 360], [1470, 1470, 0]]}}}}
    c = H.bus_card(times, "KMB:1A", ["Star Ferry"], "week")
    assert (c["first"], c["last"], c["from"]) == ("5:15", "0:30", "Sau Mau Ping (Central)")
    assert c["peak"] == [5, 6] and c["rest"] == [10, 10]
    assert H.bus_card(times, "KMB:1A", ["Star Ferry"], "sun") == {"none": True, "from": "Sau Mau Ping (Central)"}
    assert H.bus_card(times, "KMB:9", ["X"], "week") is None


def test_releve_apres_minuit_et_bientot():
    late = datetime(2026, 12, 23, 0, 50, tzinfo=HK)
    deps = [{"time": late + timedelta(minutes=m), "destination": "Central"} for m in (3, 9, 15)]
    ((day, dest), o), = H.observe(deps, late).items()
    assert (day, dest, o["first"], o["last"]) == ("2026-12-22", "Central", 24 * 60 + 53, 25 * 60 + 5)  # encore le mardi 22
    assert o["gaps"] == {"24": [6]} or o["gaps"] == {"24": [6, 6]}
    docs = [{"day": f"2026-12-{d:02d}", "dest": "Central", "first": 360, "last": 1505, "dawn": 2, "night": 3,
             "gaps": {str(h): [2, 3, 2, 3] for h in range(7, 20)}} for d in (21, 22)]
    c = H.rail_card(docs, "week")
    assert c["soon"] and c["first"] is None  # deux jours : pas assez
    c = H.rail_card(docs + [{**docs[0], "day": "2026-12-23"}], "week")
    assert (c["first"], c["last"], c["peak"], c["rest"], c["soon"]) == ("6:00", "1:05", [2, 3], [2, 3], False)
    assert H.rail_card(docs, "sun")["soon"]


# ------------------------------------------------------------------ VILLE-03 : l'heure de la ville
def network(tz):
    g = G.Gtfs(zip_of({"routes.txt": "route_id,route_short_name,route_type\nR,1,1\n",
                       "stops.txt": "stop_id,stop_name,stop_lat,stop_lon\nS,Ici,22.3,114.1\nT,Bout,22.4,114.1\n",
                       "trips.txt": "route_id,service_id,trip_id,trip_headsign,direction_id\nR,D,A,Bout,0\nR,D,B,Bout,0\n",
                       "stop_times.txt": "trip_id,arrival_time,departure_time,stop_id,stop_sequence\nA,08:00:00,08:00:00,S,1\nA,08:10:00,08:10:00,T,2\n"
                                         "B,08:30:00,08:30:00,S,1\nB,08:40:00,08:40:00,T,2\n",
                       "calendar.txt": "service_id,monday,tuesday,wednesday,thursday,friday,saturday,sunday,start_date,end_date\nD,1,1,1,1,1,1,1,20260101,20271231\n"}))
    g.tz = tz
    return g


def test_le_meme_instant_deux_villes():
    at = datetime(2026, 12, 23, 1, 10, tzinfo=PARIS)  # 8 h 10 à Hong Kong
    d = network(HK).departures("S", "R", at)
    assert [(x["time"].hour, x["time"].minute) for x in d] == [(8, 30)] and d[0]["time"] - at == timedelta(minutes=20)
    assert network(PARIS).departures("S", "R", at) == []
    assert G.Gtfs.tz == PARIS  # la France ne change pas


def test_changement_d_heure_a_paris():
    g = network(PARIS)
    for day in (datetime(2026, 3, 29, 7, 50, tzinfo=PARIS), datetime(2026, 10, 25, 7, 50, tzinfo=PARIS)):
        d = g.departures("S", "R", day)
        assert [(x["time"].hour, x["time"].minute) for x in d] == [(8, 0), (8, 30)]
        assert d[0]["time"].timestamp() - day.timestamp() == 600


# ------------------------------------------------------------------ VILLE-01 : le fichier d'une ville remis au propre
def test_lignes_reunies_noms_et_couleurs(tmp_path):
    f = tmp_path / "v.zip"
    f.write_bytes(zip_of({
        "routes.txt": "route_id,route_short_name,route_type,route_color,route_text_color\n1,T1,0,E3001B,FFFFFF\n2,T1,0,E3001B,FFFFFF\n3,MEA,1,FFFFFF,FFFFFF\n4,X,3,,\n",
        "stops.txt": "stop_id,stop_name,stop_lat,stop_lon\nS,Fermata 25 - SAN DONA',45,12\nT,CA' ROSSA,45.1,12\n",
        "trips.txt": "route_id,service_id,trip_id,trip_headsign,direction_id\n1,D,A,VENEZIA,0\n2,D,B,FAVARO,1\n2,D,C,FAVARO,1\n3,D,E,\"BATTISTINI (MA)\",0\n",
        "stop_times.txt": "trip_id,arrival_time,departure_time,stop_id,stop_sequence\n" + "".join(f"{t},08:00:00,08:00:00,S,1\n{t},09:00:00,09:00:00,T,2\n" for t in "ABCE"),
        "calendar_dates.txt": "service_id,date,exception_type\nD,20261223,1\n"}))
    conf = {"merge": True, "italian": True, "names": [["^Fermata \\S+ - ", ""], ["\\s*\\(MA\\)", ""]], "codes": {"MEA": "A"}, "colors": {"metro:A": "#F68B1F"}}
    mt = f.stat().st_mtime
    assert P.prepare(str(f), conf, G.ROUTE_MODES) and not P.prepare(str(f), conf, G.ROUTE_MODES)  # une seule fois
    assert abs(f.stat().st_mtime - mt) < 1
    g = G.Gtfs(str(f))
    assert sorted((r["code"], r["color"], r["text_color"]) for r in g.routes.values()) == [("A", "#F68B1F", "#111111"), ("T1", "#E3001B", "#FFFFFF")]
    assert {s["name"] for s in g.stations.values()} == {"San Donà", "Ca' Rossa"}
    t1 = next(k for k, r in g.routes.items() if r["code"] == "T1")
    assert [x["name"] for x in g.direction_groups("S", t1)] == ["Venezia", "Favaro"]
    assert set(g.trip_index) == {"A", "B", "C", "E"}  # le direct retrouve toujours ses courses


def test_noms_colles_de_hong_kong():
    assert G.tidy_name("AsiaWorld-Expo") == "AsiaWorld-Expo" and G.tidy_name("MacDonnell Road") == "MacDonnell Road"
    assert G.tidy_name("BraboisHopitaux") == "Brabois Hopitaux"


def test_reseaux_declares():
    import json
    d = json.load(open(os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "networks.json"), encoding="utf-8"))
    for k in ("roma", "napoli", "torino", "bologna", "bari", "venezia", "padova", "trieste"):
        assert d[k]["country"] == "IT" and d[k]["rt"] and d[k]["credit"] and "tz" not in d[k]
    assert d["hongkong"]["tz"] == "Asia/Hong_Kong" and not d["hongkong"].get("rt")
    assert P.headers_for(d["napoli"]["rt"])["X-BusOne-Use"] and not P.headers_for(d["roma"]["rt"])
    assert all(n.get("tz", "Europe/Paris") == "Europe/Paris" for k, n in d.items() if k != "hongkong" and not k.startswith("_"))
    csv.field_size_limit()


# ------------------------------------------------------------------ VILLE-04 : les tracés
def test_bouts_que_les_voies_ne_couvrent_pas():
    import lines as L
    old = [[(14.0 + k * 0.001, 40.85) for k in range(60)]]
    new = [[(14.0 + k * 0.001, 40.85) for k in range(40)]]
    stop = (14.058, 40.85)
    got = L.leftovers(old, new, [stop])
    assert len(got) == 1 and abs(got[0][0][0] - 14.039) < 0.002 and abs(got[0][-1][0] - 14.058) < 0.002  # jusqu'à la station neuve, collé aux voies
    assert L.leftovers(old, new, [(14.02, 40.85)]) == []  # personne là-bas : rien à ajouter
    # une branche qui longe le tronc avant de le rejoindre : son bout suit sa voie jusqu'à le toucher
    trunk = [(14.0 + k * 0.001, 40.85) for k in range(60)]
    way = [(14.02 + k * 0.001, 40.85 + max(0, k - 4) * 0.0008 if k else 40.85) for k in range(20)]
    cut = [trunk, way[7:]]
    got = L.rejoin(cut, [way], L._xy(40.85))
    assert got[0] == trunk and L._dist_to_parts(got[1][0], [trunk], L._xy(40.85)) < 12 and got[1][-1] == way[-1]


def test_courbes_d_une_ville():
    import json as J

    import pytest
    pytest.importorskip("scipy")
    import courbes as K
    def ln(i, code, color, lat, n0=0, n1=120):
        return {"type": "Feature", "properties": {"kind": "line", "id": f"gtfs:x:{i}", "code": code, "mode": "metro", "color": color},
                "geometry": {"type": "MultiLineString", "coordinates": [[[114.1 + k * 0.0004, lat] for k in range(n0, n1)]]}}
    def st(name, x, lat, ids):
        return {"type": "Feature", "properties": {"kind": "st", "name": name, "lines": J.dumps([{"id": f"gtfs:x:{i}", "code": i, "mode": "metro"} for i in ids])},
                "geometry": {"type": "Point", "coordinates": [x, lat]}}
    fs = [ln("A", "A", "#ED1D24", 22.3), ln("B", "B", "#007DC5", 22.30005), ln("C", "C", "#007DC5", 22.30005),
          st("Bout", 114.1, 22.3, "ABC"), st("Fin", 114.14, 22.3, "ABC")]
    got, rep = K.curve_city(fs, "x")
    offs = {k: {o for _, o in v if o} for k, v in got.items()}
    assert max(offs["gtfs:x:A"], key=abs) * max(offs["gtfs:x:B"], key=abs) < 0  # de chaque côté
    assert offs["gtfs:x:B"] == offs["gtfs:x:C"]  # même couleur : le même trait
    assert max(p[0] for c, _ in got["gtfs:x:A"] for p in c) < 114.1412  # la voie d'arrière-gare après « Fin » est coupée
    assert K.KX == pytest.approx(111320 * 0.6580, abs=60)  # Paris retrouvé ensuite


def test_un_seul_des_deux_sens():
    import lines as L
    """Deux tunnels qui se séparent puis se retrouvent : la ligne ne garde que celui de la station."""
    main = [(12.50 + k * 0.001, 41.90) for k in range(40)]
    side = [(12.51 + k * 0.001, 41.90 + 0.0025 * (1 - abs(k - 5) / 5)) for k in range(11)]
    got = L.one_side([main, side], [(12.505, 41.90), (12.515, 41.9025)])
    assert len(got) == 1 and got[0][0] == main[0] and got[0][-1] == main[-1]
    assert L._dist_to_parts((12.515, 41.9025), got, L._xy(41.9)) < 5
    assert L.one_side([main, side], [(12.505, 41.90)]) == [main]
    assert len(L.one_side([main, side], [(12.515, 41.90), (12.515, 41.9025)])) == 2, "deux rues, deux arrêts : les deux restent"


def test_course_publiee_deux_fois():
    """Naples : la même course dans deux calendriers. Une seule à l'écran, celle qui est en direct ; une seule dans la fiche."""
    g = G.Gtfs(zip_of({"routes.txt": "route_id,route_short_name,route_type\nR,R2,3\n",
                       "stops.txt": "stop_id,stop_name,stop_lat,stop_lon\nS,Ici,40.8,14.2\nT,Bout,40.9,14.2\n",
                       "trips.txt": "route_id,service_id,trip_id,trip_headsign,direction_id\nR,D,A,Bout,0\nR,E,B,Bout,0\nR,D,C,Bout,0\n",
                       "stop_times.txt": "trip_id,arrival_time,departure_time,stop_id,stop_sequence\n" + "".join(
                           f"{t},08:{m}:00,08:{m}:00,S,1\n{t},09:00:00,09:00:00,T,2\n" for t, m in (("A", "10"), ("B", "10"), ("C", "25"))),
                       "calendar_dates.txt": "service_id,date,exception_type\nD,20261223,1\nE,20261223,1\n"}))
    now = datetime(2026, 12, 23, 8, 0, tzinfo=PARIS)
    d = g.departures("S", "R", now, {"B": {"S": int(now.timestamp()) + 720}})
    assert [(x["time"].minute, x["realtime"]) for x in d] == [(12, True), (25, False)] and "_same" not in d[0]
    assert len(g.timetable("S", "R", now.date())) == 2


def test_nom_sans_prefixe_du_transporteur():
    sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "tools"))
    import build_hongkong as B
    assert B.title("[KMB Tour HK] TSIM SHA TSUI") == "Tsim Sha Tsui"


def test_trace_publie_au_large_de_l_afrique():
    """Milan : les trams ont de fausses coordonnées ; les voies d'OpenStreetMap prennent le relais d'après les stations."""
    import lines as L
    way = [[9.10 + k * 0.001, 45.46] for k in range(60)]
    ln = {"id": "x:16", "code": "16", "mode": "tram", "parts": [[(-4.356, 0.0004), (-4.355, 0.0005)]]}

    class Osm:
        ways = {"1": way}
        by_ref = {"16": [{"t": "tram", "w": [1]}]}

        def candidates(self, code, mode):
            return self.by_ref.get(code, [])
    assert L.refine_osm([ln], Osm(), stops={"x:16": [(9.10 + k * 0.01, 45.46) for k in range(6)]}, keep_rest=True) == 1
    assert ln["parts"][0][0][0] > 9 and len(ln["parts"]) == 1
