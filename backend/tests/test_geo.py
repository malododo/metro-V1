"""Recherche de lieux (9.0) : le classement de geo.py sur de vraies réponses d'IGN et de Photon, enregistrées."""
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import geo  # noqa: E402

DATA = json.load(open(os.path.join(os.path.dirname(__file__), "data", "geo_fixture.json"), encoding="utf-8"))
NEAR = {"paris": {"lat": 48.8566, "lon": 2.3522}, "nice": {"lat": 43.7, "lon": 7.27}}


def ranked(key):
    tag, q = key.split("|", 1)
    r = DATA[key]
    c = [geo.from_ign_addr(f) for f in r["ign_addr"]["features"] if (f["properties"].get("score") or 0) > 0.3]
    c += [geo.from_ign_poi(f) for f in r["ign_poi"]["features"]]
    c += [geo.from_photon(f, i, False) for i, f in enumerate(r["photon"]["features"])]
    c += [geo.from_photon(f, i, True) for i, f in enumerate(r["photon_b6"]["features"])]
    return [geo.public(x) for x in geo.rank(q, c, NEAR[tag])]


def first(key):
    return ranked(key)[0]


def test_house_number_far_away():
    a = first("paris|8 rue Charles Banaudi")
    assert a["label"] == "8 Rue Charles Banaudi" and "La Brigue" in a["city"] and a["kind"] == "address"


def test_famous_places_first():
    assert first("paris|tour eiffel")["label"] == "Tour Eiffel"
    assert first("paris|tour eifel")["label"] == "Tour Eiffel"  # une faute de frappe
    m = first("paris|mont blanc")
    assert m["label"] == "Mont Blanc" and m["cat"] == "peak" and m["lat"] > 45.7
    assert first("paris|lac d'annecy")["cat"] == "water"
    assert first("paris|aiguille du midi")["cat"] == "peak"
    assert "Chamonix" in first("paris|chamoni")["label"]
    assert first("paris|louvre")["label"] == "Musée du Louvre"
    s = first("paris|sacre coeur")
    assert "Sacré" in s["label"] and "Paris" in s["city"]
    assert first("paris|gare de lyon")["cat"] == "station"
    assert "Lyon" in first("paris|place bellecour")["city"]
    assert first("paris|puy de dome")["cat"] == "peak"


def test_abroad():
    assert "Zermatt" in first("paris|zermatt")["label"]
    assert "Rome" in first("paris|colisee rome")["city"]


def test_city_named_in_query_beats_distance():
    a = first("paris|place de la comedie montpellier")
    assert "Montpellier" in a["city"]


def test_generic_search_is_nearby():
    for k in ("nice|salle de sport", "nice|basic fit"):
        top = ranked(k)[:2]
        assert all(geo.haversine_km(43.7, 7.27, x["lat"], x["lon"]) < 30 for x in top), k


def test_exact_address():
    a = first("paris|12 boulevard haussmann")
    assert a["label"] == "12 Boulevard Haussmann" and "Paris" in a["city"]


def test_normalization():
    assert geo.norm("Sacré-Cœur") == "sacre coeur"
    assert geo.norm("St-Michel") == "saint michel"
    assert geo.text_score("chamoni", "Chamonix-Mont-Blanc", "") > 0.5


def test_search_full_with_phone_photon():
    """Photon refuse le serveur : le téléphone donne ses réponses, IGN est demandé ici, tout est classé ensemble."""
    import asyncio
    r = DATA["paris|mont blanc"]

    class Resp:
        def __init__(self, data, code=200):
            self.status_code, self._d = code, data

        def json(self):
            return self._d

    class Client:
        async def get(self, url, timeout=None):
            if "photon" in url:
                return Resp({}, 403)  # refusé
            return Resp(r["ign_poi"] if "index=poi" in url else r["ign_addr"])

    out = asyncio.run(geo.search_full(Client(), "mont blanc", NEAR["paris"]))
    assert {k: out["sources"][k] for k in ("ign", "poi", "osm")} == {"ign": True, "poi": True, "osm": False} and out["sources"]["why"]["osm"] == "403"
    with_phone = asyncio.run(geo.search_full(Client(), "mont blanc", NEAR["paris"], photon={"near": r["photon"]["features"], "known": r["photon_b6"]["features"]}))
    assert with_phone["sources"]["osm"] is True
    assert with_phone["results"][0]["kind"] in ("peak", "nature", "place") or "Mont Blanc" in with_phone["results"][0]["label"]
    assert with_phone["results"][0]["label"] == first("paris|mont blanc")["label"]


def test_photon_pause_after_two_failures():
    import asyncio
    r = DATA["paris|tour eiffel"]
    calls = {"photon": 0}

    class Resp:
        def __init__(self, data, code=200):
            self.status_code, self._d = code, data

        def json(self):
            return self._d

    class Client:
        async def get(self, url, timeout=None):
            if "photon" in url:
                calls["photon"] += 1
                raise TimeoutError()
            return Resp(r["ign_poi"] if "index=poi" in url else r["ign_addr"])

    geo._OSM.update(fails=0, pause_until=0.0)
    for _ in range(2):
        asyncio.run(geo.search_full(Client(), "tour eiffel", NEAR["paris"]))
    assert calls["photon"] == 4 and geo._OSM["pause_until"] > 0
    out = asyncio.run(geo.search_full(Client(), "tour eiffel", NEAR["paris"]))
    assert calls["photon"] == 4 and out["sources"]["why"]["osm"] == "pause" and out["results"][0]["label"].startswith("Tour Eiffel")
    geo._OSM.update(fails=0, pause_until=0.0)


def test_budget_answers_without_the_slowest_source():
    """V14, point 1 : avec un temps limite, on classe ce qui est arrivé ; la source trop lente est notée « budget »."""
    import asyncio
    import time

    key = "paris|tour eiffel"
    r = DATA[key]

    class Resp:
        def __init__(self, j):
            self.status_code, self._j = 200, j

        def json(self):
            return self._j

    class Client:
        async def get(self, url, timeout=None):
            if "photon" in url:
                await asyncio.sleep(5)  # Photon très lent
                return Resp(r["photon"])
            if "wikipedia" in url:
                return Resp({})
            return Resp(r["ign_poi"] if "index=poi" in url else r["ign_addr"])

    t0 = time.time()
    out = asyncio.run(geo.search_full(Client(), "tour eiffel", NEAR["paris"], budget=0.3))
    assert time.time() - t0 < 1.5
    assert out["sources"]["why"]["osm"] == "budget"
    assert out["results"] and out["results"][0]["label"] == "Tour Eiffel"


def test_wiki_twin_shows_the_address():
    """V14 : un lieu trouvé par Wikipédia et par IGN : la ligne montre l'adresse d'IGN, pas la description de Wikipédia."""
    wiki = {"name": "Rue du Renard", "sub": "rue de Paris, en France", "lat": 48.8585, "lon": 2.3513, "kind": "place", "cat": "street",
            "cc": "FR", "w": 0.9, "rb": 0.3, "num": None, "src": "wiki", "id": "wiki:1", "city": ""}
    ign = {"name": "Rue du Renard", "sub": "75004 Paris", "lat": 48.8587, "lon": 2.3515, "kind": "street", "cat": "street",
           "cc": "FR", "w": 0.45, "num": None, "src": "ign", "id": "ign:2", "city": "Paris"}
    out = [geo.public(x) for x in geo.rank("rue du renard", [wiki, ign], NEAR["paris"])]
    assert len(out) == 1 and out[0]["city"] == "75004 Paris"
