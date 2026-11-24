"""10.0 (chantier compte), sur le serveur lancé (EXPO_BACKEND_URL), sans e-mail configuré : diagnostic des e-mails,
renvoi du code limité, vraie suppression d'un écran (l'objet revient à l'association, le code peut être réassocié),
état des écrans, sauvegarde exportée puis restaurée."""
import base64
import json
import os
import random
import string

import pytest
import requests

API = f"{os.environ.get('EXPO_BACKEND_URL', 'http://localhost:8001').rstrip('/')}/api"


def rand_id():
    return "W" + "".join(random.choices(string.ascii_uppercase + string.digits, k=5))


@pytest.fixture(scope="module")
def s():
    ses = requests.Session()
    ses.headers.update({"Content-Type": "application/json"})
    return ses


@pytest.fixture(scope="module")
def account(s):
    email = f"{rand_id().lower()}@exemple.fr"
    r = s.post(f"{API}/account/signup", json={"email": email, "password": "motdepasse1", "name": "Malo"})
    assert r.status_code == 200
    return {"email": email, "auth": {"Authorization": f"Bearer {r.json()['token']}"}, "account": r.json()["account"]}


def test_mail_status_has_no_secret(s):
    r = s.get(f"{API}/mail/status")
    assert r.status_code == 200
    j = r.json()
    assert {"ready", "smtp", "resend", "last_ok", "last_fail", "hint"} <= set(j)
    assert "password" not in j["smtp"] and "key" not in j["resend"]
    for k in ("SMTP_PASS", "RESEND_API_KEY"):
        v = os.environ.get(k)
        if v:
            assert v not in r.text


def test_verify_resend_is_limited(s, account):
    a = account["account"]
    assert "verify_mail" in a and "verify_wait" in a and a["auto_backup"] is True
    r = s.post(f"{API}/account/verify/resend", headers=account["auth"])
    assert r.status_code == 200
    j = r.json()
    assert j["sent"] is False and j["retry_after"] > 0  # le mail de l'inscription vient de partir (ou d'être tenté)
    r = s.post(f"{API}/account/verify/send", headers=account["auth"])  # l'ancienne adresse marche toujours
    assert r.status_code == 200 and r.json()["sent"] is False


def test_delete_screen_for_real(s, account):
    did = rand_id()
    assert s.post(f"{API}/devices/{did}").status_code == 200
    assert s.post(f"{API}/account/devices", json={"device_id": did, "name": "Cuisine"}, headers=account["auth"]).status_code == 200
    # sans le compte qui l'a relié : interdit
    tr = s.get(f"{API}/devices/{did}/traces").json()
    assert tr["can_delete"] is False and tr["accounts"] == 1
    assert s.delete(f"{API}/devices/{did}").status_code == 401
    tr = s.get(f"{API}/devices/{did}/traces", headers=account["auth"]).json()
    assert tr["can_delete"] is True
    r = s.delete(f"{API}/devices/{did}", headers=account["auth"])
    assert r.status_code == 200 and r.json()["deleted"] and r.json()["erased"]["accounts"] == 1
    # partout : plus dans le compte, 410 pour l'appli (même un téléphone qui l'avait gardé ne le recrée pas)
    acc = s.get(f"{API}/account", headers=account["auth"]).json()
    assert all(d["id"] != did for d in acc["devices"])
    assert s.post(f"{API}/devices/{did}").status_code == 410
    assert s.get(f"{API}/devices/{did}").status_code == 410
    st = s.post(f"{API}/screens/state", json={"ids": [did]}).json()["screens"]
    assert st[0]["status"] == "deleted"
    # l'objet (programme n°23) : l'état d'un écran jamais réglé → écran d'association, sans réveil
    p = s.post(f"{API}/device/{did}/sync", json={"wifi_ok": True, "firmware": 23}).json()
    assert p["state"] == "not_configured" and p["display_mode"] == "transport" and p["alarms"] == []
    assert s.get(f"{API}/display/{did}").json()["state"] == "not_configured"
    # supprimer encore : sans erreur ; réassocier (QR code / code) : un écran neuf
    assert s.delete(f"{API}/devices/{did}", headers=account["auth"]).json().get("already")
    r = s.post(f"{API}/devices/{did}/members", json={"name": "Moi"})
    assert r.status_code == 200 and r.json()["device_id"] == did
    assert s.get(f"{API}/devices/{did}").status_code == 200


def test_unknown_code_still_404(s):
    assert s.post(f"{API}/device/{rand_id()}/sync", json={"wifi_ok": True}).status_code == 404


def test_same_unknown_code_asked_again_is_not_blocked(s):
    """V10, point 3 : un téléphone qui redemande sans cesse le même écran inconnu reçoit 404, jamais 429 (qui ouvrait
    l'écran du code PIN dans l'appli)."""
    did = rand_id()
    codes = {s.get(f"{API}/devices/{did}").status_code for _ in range(35)}
    assert codes == {404}


def test_screens_state(s):
    did = rand_id()
    s.post(f"{API}/devices/{did}")
    st = s.post(f"{API}/screens/state", json={"ids": [did, "ZZ", rand_id()]}).json()["screens"]
    by = {x["id"]: x for x in st}
    assert by[did]["status"] == "ok" and by[did]["online"] is None  # jamais connecté
    assert "ZZ" not in by and sum(1 for x in st if x["status"] == "unknown") == 1


def test_backup_export_and_restore(s):
    a, b = rand_id(), rand_id()
    s.post(f"{API}/devices/{a}")
    s.post(f"{API}/devices/{b}")
    assert s.put(f"{API}/devices/{a}", json={"screen_font": "journal", "transport_style": "tableau"}).status_code == 200
    exp = s.get(f"{API}/devices/{a}/backup", params={"name": "Cuisine"}).json()
    assert exp["format"] == "quaidheure-ecran" and exp["version"] == 1 and "pin_hash" not in exp["config"]
    link = s.post(f"{API}/devices/{a}/backup/link", json={"name": "Cuisine"}).json()["url"]
    dl = s.get(f"{API.rsplit('/api', 1)[0]}{link}")
    assert dl.status_code == 200 and "attachment" in dl.headers.get("content-disposition", "") and dl.json()["format"] == "quaidheure-ecran"
    data_url = "data:application/json;base64," + base64.b64encode(json.dumps(exp).encode()).decode()
    pre = s.post(f"{API}/devices/{b}/restore", json={"file": data_url}).json()
    assert pre["ok"] and pre["name"] == "Cuisine"
    assert s.get(f"{API}/devices/{b}").json()["screen_font"] != "journal"  # seulement vérifié
    done = s.post(f"{API}/devices/{b}/restore", json={"file": data_url, "apply": True}).json()
    assert done["restored"] and done["device"]["screen_font"] == "journal" and done["device"]["device_id"] == b
    kinds = [x["kind"] for x in s.get(f"{API}/devices/{b}/backups").json()["backups"]]
    assert "avant_restauration" in kinds
    bad = s.post(f"{API}/devices/{b}/restore", json={"file": json.dumps({"format": "x"})})
    assert bad.status_code == 422 and bad.json()["detail"]


def test_crash_reports_are_kept_and_summarized(s):
    """V10, point 4 : l'appli envoie ses plantages ; le serveur les garde sans rien de personnel et les résume."""
    msg = f"TypeError: essai {rand_id()}"
    r = s.post(f"{API}/crash", json={"crashes": [
        {"kind": "render", "msg": msg, "stack": "at Carte\nat App", "where": "/carte", "version": "10.0.9", "os": "android 35", "count": 2, "at": 1},
        {"kind": "fatal", "msg": msg, "where": "/carte", "version": "10.0.9", "os": "android 35", "email": "malo@exemple.fr"},
    ]})
    assert r.status_code == 200 and r.json()["kept"] == 2
    g = next(x for x in s.get(f"{API}/crash/summary").json()["groups"] if x["msg"] == msg)
    assert g["count"] == 3 and g["where"] == "/carte" and "email" not in g
    assert s.post(f"{API}/crash", json={"crashes": [{"msg": "x" * 401}]}).status_code == 422
