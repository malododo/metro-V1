"""Itération 10 (appli 8.0) : la carte (/map/stops), les nouvelles séparations des cases, la connexion par code e-mail
et la recherche limitée aux réseaux proches. Comme les autres tests : serveur lancé (EXPO_BACKEND_URL), sans clé PRIM
ni envoi d'e-mails configuré."""
import os
import random
import string

import pytest
import requests

API = f"{os.environ.get('EXPO_BACKEND_URL').rstrip('/')}/api"


def rand_id():
    return "V" + "".join(random.choices(string.ascii_uppercase + string.digits, k=5))


@pytest.fixture(scope="module")
def s():
    ses = requests.Session()
    ses.headers.update({"Content-Type": "application/json"})
    return ses


@pytest.fixture(scope="module")
def dev(s):
    did = rand_id()
    s.post(f"{API}/devices/{did}")
    return did


def test_map_stops_paris(s):
    # l'index IDFM est livré avec le serveur : la carte marche sans clé PRIM
    r = s.get(f"{API}/map/stops", params={"lat": 48.8846, "lon": 2.3382, "r": 700}, timeout=60)
    assert r.status_code == 200
    st = r.json()["stations"]
    assert st, "aucune station autour d'Abbesses"
    names = [x["name"] for x in st]
    assert any("Abbesses" in n for n in names)
    # une seule pastille par station (métro et bus fusionnés)
    abb = [x for x in st if x["name"] == "Abbesses"]
    assert len(abb) == 1
    assert abb[0]["id"].startswith("idfmap:") or abb[0]["id"].startswith("stop_area:")
    assert all(x["lines"] and x["modes"] for x in st)
    assert len(st) <= 150


def test_map_stops_validation(s):
    assert s.get(f"{API}/map/stops", params={"lat": 120, "lon": 2.3, "r": 500}).status_code in (400, 422)


@pytest.mark.parametrize("style", ["discret", "noir", "cadre", "pointille", "relief", "aere", "etiquette"])
def test_card_styles(s, dev, style):
    assert s.put(f"{API}/devices/{dev}", json={"card_style": style, "home_cards": style}).status_code == 200
    d = s.get(f"{API}/devices/{dev}").json()
    assert d["card_style"] == style and d["home_cards"] == style


def test_card_style_rejected(s, dev):
    assert s.put(f"{API}/devices/{dev}", json={"card_style": "fluo"}).status_code == 422


def test_mail_code_without_mail(s):
    # sans SMTP ni Resend, le serveur le dit clairement (503) au lieu de faire semblant
    r = s.post(f"{API}/account/code", json={"email": f"{rand_id().lower()}@example.com"})
    assert r.status_code in (200, 503)
    if r.status_code == 503:
        assert r.json().get("detail")


def test_mail_code_confirm_wrong(s):
    r = s.post(f"{API}/account/code/confirm", json={"email": "personne@example.com", "code": "000000", "name": ""})
    assert r.status_code in (400, 401, 404, 429)
