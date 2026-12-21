"""10.0 · Temps réel (realtime.py), hors ligne : flux GTFS-RT fabriqués à la main (identifiants « à la NeTEx » ou
préfixés), réponses SIRI-Lite (JSON) et SIRI (SOAP), choix des arrêts SIRI par nom et position, sonde et couverture des
30 plus grandes villes. Aucun appel réseau : les lectures de flux sont remplacées par des fonctions de test."""
import asyncio
import io
import json
import time
import zipfile
from datetime import datetime, timedelta
from pathlib import Path

import realtime as rt
from gtfs import PARIS, Gtfs, id_core, parse_trip_updates
from test_gtfs import GTFS, at, make_zip
from transit import summarize_departures

DATA = Path(__file__).parent / "data"
NETWORKS = {k: v for k, v in json.loads((Path(__file__).parent.parent / "networks.json").read_text(encoding="utf-8")).items()
            if not k.startswith("_")}
NETWORKS["idf"] = {"label": "Île-de-France"}
NETWORKS["lausanne"] = {"label": "Lausanne · tl", "provider": "ch"}


def matches(dest, names):
    return any(dest.lower() in n.lower() or n.lower() in dest.lower() for n in names)


# ---------------------------------------------------------------------- configuration
def test_rt_sources_and_keys():
    assert rt.rt_sources(None) == []
    one = rt.rt_sources("https://a/tu.pb", {})
    assert [s["url"] for s in one] == ["https://a/tu.pb"] and one[0]["enabled"]
    many = rt.rt_sources(["https://a", "https://b"], {})
    assert [s["url"] for s in many] == ["https://a", "https://b"]
    keyed = {"url": "https://k/tu", "key_env": "ZZ_KEY"}
    assert rt.rt_sources(keyed, {})[0]["enabled"] is False  # pas de clé : flux ignoré, jamais d'erreur
    s = rt.rt_sources(keyed, {"ZZ_KEY": " abc "})[0]
    assert s["enabled"] and s["params"] == {"apiKey": "abc"}
    s = rt.rt_sources({**keyed, "key_header": "apikey", "headers": {"Origin": "qh"}}, {"ZZ_KEY": "abc"})[0]
    assert s["headers"] == {"Origin": "qh", "apikey": "abc"} and s["params"] == {}
    assert rt.siri_config({"siri": {"url": "u", "key_env": "ZZ_TOKEN"}}, {})["enabled"] is False
    assert rt.siri_config({"siri": {"url": "u"}}, {})["enabled"] is True
    assert rt.siri_config({}, {}) is None


def test_networks_json_sources_are_valid():
    for k, m in NETWORKS.items():
        for s in rt.rt_sources(m.get("rt"), {}):
            assert s["url"].startswith("https://"), k
        if m.get("siri"):
            assert rt.siri_config(m, {})["kind"] in ("soap", "lite"), k
    # Rouen : trois flux (Transdev Rouen, TAE, TNI) réunis
    assert len(rt.rt_sources(NETWORKS["rouen"]["rt"], {})) == 3
    # Caen (Twisto, 32e ville) : flux de Bus Tracker, compté seulement une fois vu en service
    assert NETWORKS["caen"]["rt_trial"] and rt.network_state("caen", NETWORKS["caen"], {}, {}) == ("soon", "trial")
    # un flux à clé ne garde jamais sa clé dans networks.json : seulement le nom de la variable d'environnement
    for k, m in NETWORKS.items():
        for s in rt.rt_sources(m.get("rt"), {}):
            assert not s["params"] and "key" not in {h.lower() for h in s["headers"]}, k


# ---------------------------------------------------------------------- GTFS-RT
def test_id_core():
    assert id_core("NAVINEO:VehicleJourney::6345321:LOC") == "6345321"
    assert id_core("NAVINEO:StopPoint:BP:1003:LOC") == "1003"
    assert id_core("STIF:StopPoint:Q:12345:") == "12345"
    assert id_core("TCAR:1") == "1"
    assert id_core("4521") == "4521" and id_core("") == ""


def test_aliases_find_trips_written_differently():
    raw = parse_trip_updates((DATA / "realtime_tripupdates.pb").read_bytes())
    assert set(raw) == {"NAVINEO:VehicleJourney::t1:LOC", "TCAR:t2"}
    feed = rt.with_aliases(raw)
    assert feed["t1"]["A1"] == feed["NAVINEO:VehicleJourney::t1:LOC"]["NAVINEO:StopPoint:BP:A1:LOC"]
    g = Gtfs(GTFS)
    deps = g.departures("PA", "T1", at(7, 58), feed)
    by = {d["time"].strftime("%H:%M"): d["realtime"] for d in deps}
    assert by.get("08:03") is True and by.get("08:21") is True  # t1 et t2 en retard, en direct
    assert by.get("08:12") is False  # t3 : horaires prévus
    # sans les formes courtes, les courses ne sont pas retrouvées : horaires prévus
    assert not any(d["realtime"] for d in g.departures("PA", "T1", at(7, 58), raw))


def test_aliases_never_override_real_ids():
    feed = rt.with_aliases({"1": {"A": 10}, "TCAR:1": {"A": 20}})
    assert feed["1"]["A"] == 10 and feed["TCAR:1"]["A"] == 20


def test_static_ids_with_prefix_find_short_feed_ids():
    # le GTFS écrit « TCAR:t1 », le flux « t1 » : retrouvé par la forme courte côté GTFS
    z = zipfile.ZipFile(io.BytesIO(GTFS))
    files = {n: z.read(n).decode() for n in z.namelist()}
    files["trips.txt"] = files["trips.txt"].replace("T1,S,t1,", "T1,S,TCAR:t1,")
    files["stop_times.txt"] = files["stop_times.txt"].replace("\nt1,08:", "\nTCAR:t1,08:")
    g = Gtfs(make_zip(files))
    assert "TCAR:t1" in g.trip_index
    feed = rt.with_aliases({"t1": {"A1": int(at(8, 4).timestamp())}})
    deps = g.departures("PA", "T1", at(7, 58), feed)
    assert deps[0]["time"].strftime("%H:%M") == "08:04" and deps[0]["realtime"]


def test_trip_updates_merges_feeds_and_falls_back():
    pb = (DATA / "realtime_tripupdates.pb").read_bytes()

    async def fetch(url, headers, params):
        if "down" in url:
            raise TimeoutError("trop long")
        return pb

    rt._RT.clear()
    meta = {"rt": ["https://ok/tu.pb", "https://down/tu.pb", {"url": "https://key/tu.pb", "key_env": "ZZ_ABSENT"}]}
    feed = asyncio.run(rt.trip_updates("t_merge", meta, fetch))
    assert "t1" in feed and "TCAR:t2" in feed  # un flux en panne n'empêche pas l'autre
    assert rt.PROBE["t_merge"]["trips"] == 2 and rt.PROBE["t_merge"]["error"] is None
    # tous les flux en panne, pas de réponse récente : rien (horaires prévus), et la sonde le note
    feed = asyncio.run(rt.trip_updates("t_down", {"rt": "https://down/x"}, fetch))
    assert feed == {} and rt.PROBE["t_down"]["error"]
    # en panne juste après une bonne réponse : la dernière réponse sert encore
    rt._RT["t_merge"] = (time.time() - rt.RT_TTL - 1, rt._RT["t_merge"][1])
    feed = asyncio.run(rt.trip_updates("t_merge", {"rt": "https://down/x"}, fetch))
    assert "t1" in feed
    # flux illisible : comme en panne
    async def garbage(url, headers, params):
        return b"\x0f\xff\xff"
    assert asyncio.run(rt.trip_updates("t_garbage", {"rt": "https://g/x"}, garbage)) == {}
    # V10 : un flux en panne est réessayé de plus en plus loin (10 s, puis 20 s, 40 s…)
    calls = []

    async def down(url, headers, params):
        calls.append(url)
        raise TimeoutError("trop long")
    rt._RT.pop("t_back", None)
    rt._RT_FAILS.pop("t_back", None)
    asyncio.run(rt.trip_updates("t_back", {"rt": "https://down/y"}, down))
    asyncio.run(rt.trip_updates("t_back", {"rt": "https://down/y"}, down))
    assert len(calls) == 1  # pas de nouvel appel tout de suite
    rt._RT["t_back"] = (rt._RT["t_back"][0] - 11, {})
    asyncio.run(rt.trip_updates("t_back", {"rt": "https://down/y"}, down))
    assert len(calls) == 2 and rt._RT_FAILS["t_back"] == 2
    assert rt._RT["t_back"][0] - (time.time() - rt.RT_TTL) > 15  # la fois suivante, 20 s d'attente
    # aucun flux branché (ou clé absente) : aucun appel
    assert asyncio.run(rt.trip_updates("t_none", {"rt": {"url": "https://k", "key_env": "ZZ_ABSENT"}}, fetch)) == {}


# ---------------------------------------------------------------------- SIRI
def test_parse_siri_lite_json():
    v = rt.parse_siri_visits((DATA / "siri_lite_stop_monitoring.json").read_bytes())
    assert len(v) == 3
    assert v[0]["line"] == "Tram A" and v[0]["destination"] == "Parc des Sports" and v[0]["realtime"]
    assert v[0]["time"] == datetime(2026, 11, 11, 8, 2, tzinfo=PARIS)
    assert v[1]["realtime"] is False and v[1]["time"].strftime("%H:%M") == "08:06"  # horaire prévu seulement
    assert v[2]["realtime"] and v[2]["stop"] == "STRAS:StopPoint:Q:HOMME_01:LOC"


def test_parse_siri_soap_xml():
    v = rt.parse_siri_visits((DATA / "siri_soap_stop_monitoring.xml").read_bytes())
    assert [(x["line"], x["realtime"]) for x in v] == [("T1", True), ("1", False)]
    assert v[0]["time"].strftime("%H:%M:%S") == "08:01:30" and v[0]["destination"] == "Les Caillols"
    assert v[0]["line_ref"] == "RTM:Line::T1:LOC"
    assert rt.parse_siri_visits(b"<a/>") == []


def test_stop_points_and_pick_refs():
    pts = rt.parse_siri_stop_points((DATA / "siri_soap_stop_points.xml").read_bytes())
    assert len(pts) == 3 and pts[0]["lines"] == ["RTM:Line::T1:LOC", "RTM:Line::1:LOC"]
    assert abs(pts[0]["lat"] - 48.6901) < 1e-9
    # la ligne T1 passe au quai 154 : lui seul ; sans ligne : les deux quais proches, jamais celui à 15 km
    assert rt.pick_refs(pts, "Gare A", 48.6902, 6.1802, "T1") == ["RTM:StopPoint:Q:00000154:LOC"]
    assert rt.pick_refs(pts, "Gare A", 48.6901, 6.1801) == ["RTM:StopPoint:Q:00000154:LOC", "RTM:StopPoint:Q:00000155:LOC"]
    assert rt.pick_refs(pts, "Ailleurs", 48.70, 6.19) == []
    # SIRI-Lite (JSON)
    lite = {"StopPointsDelivery": {"AnnotatedStopPointRef": [
        {"StopPointRef": {"value": "S:1"}, "StopName": {"value": "Homme de Fer"},
         "Location": {"Longitude": 7.7455, "Latitude": 48.5848}, "Lines": [{"value": "A"}]}]}}
    p = rt.parse_siri_stop_points(json.dumps(lite))
    assert p == [{"ref": "S:1", "name": "Homme de Fer", "lat": 48.5848, "lon": 7.7455, "lines": ["A"]}]


def test_line_matches():
    assert rt.line_matches("T1", "Tram T1")
    assert rt.line_matches("12", "", "RTM:Line::12:LOC")
    assert rt.line_matches("A", "Tram A") and rt.line_matches("C1", "Ligne C1")
    assert not rt.line_matches("T1", "1", "RTM:Line::1:LOC")  # le tram T1 n'est pas le bus 1
    assert not rt.line_matches("", "1")


def test_soap_envelope():
    x = rt.soap_envelope("GetStopMonitoring", "open-data", "A&B", datetime(2026, 11, 11, 7, 0))
    assert "<siri:RequestorRef>open-data</siri:RequestorRef>" in x and "<siri:MonitoringRef>A&amp;B</siri:MonitoringRef>" in x
    assert "GetStopMonitoring" in x and x.startswith("<?xml")
    assert "StopPointsDiscovery" in rt.soap_envelope("StopPointsDiscovery", "open-data")


def test_siri_departures_end_to_end_and_merge():
    points = (DATA / "siri_soap_stop_points.xml").read_bytes()
    sm = (DATA / "siri_soap_stop_monitoring.xml").read_bytes()
    calls = []

    async def call(cfg, service, ref=None):
        calls.append((service, ref))
        return points if service == "StopPointsDiscovery" else sm

    meta = {"siri": {"url": "https://siri/RTM", "kind": "soap", "rate": 5}}
    station = {"name": "Gare A", "lat": 48.6902, "lon": 6.1802}
    groups = [{"name": "Les Caillols", "names": ["Les Caillols"]}]
    out = asyncio.run(rt.siri_departures("t_siri", meta, station, {"code": "T1"}, groups, matches, call))
    assert [(d["time"].strftime("%H:%M:%S"), d["destination"], d["realtime"]) for d in out] == [("08:01:30", "Les Caillols", True)]
    # deuxième demande : arrêts et passages en cache, aucun nouvel appel
    n = len(calls)
    asyncio.run(rt.siri_departures("t_siri", meta, station, {"code": "T1"}, groups, matches, call))
    assert len(calls) == n
    # sans clé : rien n'est appelé
    assert asyncio.run(rt.siri_departures("t_key", {"siri": {"url": "u", "key_env": "ZZ_ABSENT"}}, station,
                                          {"code": "T1"}, groups, matches, call)) is None
    # fusion : le temps réel, puis les horaires prévus au-delà
    sched = [{"time": at(8, 0), "destination": "Les Caillols", "realtime": False},
             {"time": at(8, 15), "destination": "Les Caillols", "realtime": False}]
    merged = rt.siri_merge(out, sched)
    assert [d["time"].strftime("%H:%M") for d in merged] == ["08:01", "08:15"]
    assert rt.siri_merge([], sched) == sched


def test_siri_rate_limit():
    assert all(rt._allow("t_rate", 3) for _ in range(3))
    assert rt._allow("t_rate", 3) is False


# ---------------------------------------------------------------------- sonde et couverture
def test_network_state():
    env = {"PRIM_API_KEY": "x"}
    now = time.time()
    assert rt.network_state("idf", {}, env, {}, now) == ("live", "")
    assert rt.network_state("idf", {}, {}, {}, now) == ("soon", "key")
    assert rt.network_state("lausanne", {"provider": "ch"}, {}, {}, now) == ("live", "")
    assert rt.network_state("x", {"static": ["s"]}, {}, {}, now) == ("scheduled", "")
    assert rt.network_state("x", {"rt": "https://a"}, {}, {}, now) == ("live", "")
    assert rt.network_state("x", {"rt": {"url": "https://a", "key_env": "K"}}, {}, {}, now) == ("soon", "key")
    assert rt.network_state("x", {"siri": {"url": "u", "key_env": "K"}}, {"K": "v"}, {}, now) == ("live", "")
    assert rt.network_state("x", {"live": "grandlyon"}, {}, {}, now) == ("soon", "key")
    assert rt.network_state("x", {"live": "grandlyon"}, {"GRANDLYON_LOGIN": "a", "GRANDLYON_PASSWORD": "b"}, {}, now)[0] == "live"
    # à l'essai : compté en temps réel seulement une fois vu en service (et pendant 14 jours)
    trial = {"rt": "https://a", "rt_trial": True}
    assert rt.network_state("x", trial, {}, {}, now) == ("soon", "trial")
    assert rt.network_state("x", trial, {}, {"x": {"live_at": now - 3600}}, now) == ("live", "")
    assert rt.network_state("x", trial, {}, {"x": {"live_at": now - 20 * 86400}}, now) == ("soon", "trial")
    # en panne à chaque essai depuis plus de 20 min : « en cours » ; une seule erreur ne suffit pas
    assert rt.network_state("x", {"rt": "https://a"}, {}, {"x": {"fail_since": now - 1500, "fail_at": now}}, now) == ("soon", "down")
    assert rt.network_state("x", {"rt": "https://a"}, {}, {"x": {"fail_since": now, "fail_at": now}}, now) == ("live", "")


def test_note_served_saves_trial_proof_once_an_hour():
    rt.PROBE.pop("t_srv", None)
    assert rt.note_served("t_srv", False, True) is False
    assert rt.note_served("t_srv", True, True, now=1000.0) is True
    assert rt.note_served("t_srv", True, True, now=2000.0) is False
    assert rt.note_served("t_srv", True, True, now=5000.0) is True
    assert rt.note_served("t_srv", True, False) is False
    assert rt.PROBE["t_srv"]["live_at"] is not None


def test_coverage_top30():
    env = {"PRIM_API_KEY": "x", "GRANDLYON_LOGIN": "a", "GRANDLYON_PASSWORD": "b"}
    c = rt.coverage(NETWORKS, env, {})
    assert c["total"] == 30 and len(c["cities"]) == 30 and c["goal_count"] == 24
    assert [x["rank"] for x in c["cities"]] == list(range(1, 31))
    assert all(n["id"] in NETWORKS for x in c["cities"] for n in x["networks"])  # chaque ville a son réseau
    assert c["live"] + c["soon"] + c["scheduled"] == 30
    assert c["live"] >= 24 and c["reached"]
    by = {x["name"]: x for x in c["cities"]}
    assert by["Rouen"]["state"] == "live"
    assert by["Strasbourg"]["state"] == "soon" and by["Strasbourg"]["reason"] == "key"
    assert by["Mulhouse"]["reason"] == "trial"
    assert {k["env"] for k in c["keys"]} >= {"PRIM_API_KEY", "CTS_API_TOKEN", "GRANDLYON_LOGIN"}
    assert all(set(k) == {"env", "set"} for k in c["keys"])  # jamais la valeur d'une clé
    assert "x" not in json.dumps(c["keys"])
    # les autres réseaux : en France et ailleurs (Suisse, Milan, Monaco)
    assert c["others"]["total"] == len(NETWORKS) - len({n["id"] for x in c["cities"] for n in x["networks"]})
    assert {o["country"] for o in c["others"]["networks"]} >= {"FR", "CH", "IT"}
    live_fr = [o["label"].split(" · ")[0] for o in c["others"]["networks"] if o["country"] == "FR" and o["state"] == "live"]
    assert live_fr.index("Béziers") < live_fr.index("Bourges") and live_fr.index("Épinal") < live_fr.index("Évreux") < live_fr.index("Menton")
    # Mulhouse vu en service : compté ; la clé PRIM refusée : Paris n'est plus compté
    c2 = rt.coverage(NETWORKS, env, {"mulhouse": {"live_at": time.time()}}, down=["idf"])
    by2 = {x["name"]: x for x in c2["cities"]}
    assert by2["Mulhouse"]["state"] == "live" and by2["Paris et Île-de-France"]["reason"] == "down"
    assert c2["live"] == c["live"]
    # sans aucune clé : Paris et Lyon attendent leur clé
    c3 = rt.coverage(NETWORKS, {}, {})
    assert c3["live"] == c["live"] - 2


def test_summary_says_live_or_scheduled():
    now = at(7, 58)
    deps = [{"time": now + timedelta(minutes=4), "destination": "A", "realtime": True},
            {"time": now + timedelta(minutes=9), "destination": "A", "realtime": False}]
    assert summarize_departures(deps, now, 5, False)["realtime"] is True
    assert summarize_departures(deps, now, 6, True)["realtime"] is False  # le premier n'est plus attrapable
    assert summarize_departures([{"time": now + timedelta(minutes=4), "destination": "A"}], now, 0, False)["realtime"] is None
    assert summarize_departures([], now, 0, False)["realtime"] is None


def test_v14_grandes_villes_a_lessai():
    """V14, point 12 : les grandes villes encore à l'essai ont un centre (la sonde du serveur y cherche des passages
    toutes les 6 h) ; Grenoble lit aussi la nouvelle adresse de Mobilités M (data.mobilites-m.fr, réseau SEM)."""
    big = {n for *_x, nets in rt.TOP30 for n in nets}
    trial = sorted(n for n in big if NETWORKS.get(n, {}).get("rt_trial"))
    assert {"marseille", "aix", "strasbourg", "grenoble", "valenciennes", "mulhouse"} <= set(trial)
    assert all(NETWORKS[n].get("center") for n in trial)
    urls = [s["url"] for s in rt.rt_sources(NETWORKS["grenoble"]["rt"], {})]
    assert urls[0].startswith("https://data.mobilites-m.fr/api/gtfs-rt/SEM/") and len(urls) == 2


def test_v14_siri_valenciennes_niort():
    """V14, point 12 : le flux GTFS-RT de Transvilles est vide (15 octets) ; son SIRI (Ara d'enRoute, RequestorRef
    « open-data ») est branché. Niort (Tanlib) : SIRI de Nouvelle-Aquitaine Mobilités (Okina), « opendata »."""
    v = rt.siri_config(NETWORKS["valenciennes"], {})
    assert v["url"] == "https://ara-api.enroute.mobi/transvilles/siri" and v["requestor"] == "open-data" and v["enabled"]
    n = rt.siri_config(NETWORKS["niort"], {})
    assert "datasetId=CA_DU_NIORTAIS" in n["url"] and n["requestor"] == "opendata" and NETWORKS["niort"]["rt_trial"]
    assert rt.network_state("niort", NETWORKS["niort"], {}, {}) == ("soon", "trial")  # en direct seulement une fois vu


def test_direct_garde_sert_sans_attendre():
    """V14 (PERF-02) : une réponse de moins de 5 min sert tout de suite, même si le flux met 3 s à répondre."""
    async def slow(url, headers, params):
        await asyncio.sleep(3)
        return b""

    async def go():
        rt._RT["t_slow"] = (time.time() - rt.RT_TTL - 5, {"c1": {"s1": 1}})
        t0 = time.time()
        feed = await rt.trip_updates("t_slow", {"rt": "https://slow/x"}, slow)
        assert feed == {"c1": {"s1": 1}} and time.time() - t0 < 0.5
        rt._RT.pop("t_none2", None)
        t0 = time.time()
        assert await rt.trip_updates("t_none2", {"rt": "https://slow/y"}, slow) == {}  # rien de gardé : 1,5 s au plus
        assert time.time() - t0 < 2.0
    asyncio.run(go())
