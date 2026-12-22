"""V12.0.2 : seul l'organisateur (Malo) gère la bêta — l'identifiant d'un téléphone (6 lettres, partagé avec l'objet)
ne suffit plus ; le jeton d'un testeur n'est plus rendu à qui donne seulement son identifiant."""
import asyncio
import os
import sys

import pytest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
os.environ.setdefault("MONGO_URL", "mongodb://localhost:27017")
os.environ.setdefault("DB_NAME", "test")
import server as S  # noqa: E402
from fastapi import HTTPException  # noqa: E402


def _match(d, q):
    return all(d.get(k) == v for k, v in q.items())


class Col:
    def __init__(self):
        self.docs = []

    async def find_one(self, q, proj=None):
        return next((d for d in self.docs if _match(d, q)), None)

    async def insert_one(self, d):
        d = dict(d)
        d.setdefault("_id", len(self.docs) + 1)
        self.docs.append(d)

    async def update_one(self, q, upd, upsert=False):
        d = await self.find_one(q)
        if d is None:
            if not upsert:
                return
            d = dict(q)
            self.docs.append(d)
        for k, v in upd.get("$set", {}).items():
            d[k] = v
        for k, v in upd.get("$addToSet", {}).items():
            d.setdefault(k, [])
            if v not in d[k]:
                d[k].append(v)

    async def delete_one(self, q):
        d = await self.find_one(q)
        if d:
            self.docs.remove(d)

    def find(self, q):
        docs = [d for d in self.docs if _match(d, q)]

        class Cur:
            def sort(self, *a):
                return self

            def limit(self, *a):
                return self

            def __aiter__(self):
                self.i = iter(docs)
                return self

            async def __anext__(self):
                try:
                    return next(self.i)
                except StopIteration:
                    raise StopAsyncIteration

        return Cur()


class DB:
    def __init__(self):
        self.beta = Col()
        self.beta_testers = Col()


@pytest.fixture
def db(monkeypatch):
    d = DB()
    monkeypatch.setattr(S, "db", d)
    S._BETA["tok"].clear()
    return d


def run(c):
    return asyncio.run(c)


def test_identifiant_seul_ne_suffit_plus(db):
    # l'organisateur d'avant la clé : config avec admin = son identifiant, et son jeton de testeur
    run(db.beta.insert_one({"_id": "config", "admin": "MALO01", "code": "QUAI-ABCD"}))
    run(db.beta_testers.insert_one({"device": "MALO01", "name": "Malo", "token": "tok-malo"}))
    st = run(S.beta_state(None, device="MALO01"))
    assert st["admin"] is False and "code" not in st and st["token"] is None and st["admin_setup"] is True
    # quelqu'un qui connaît l'identifiant, sans le jeton : refusé
    with pytest.raises(HTTPException):
        run(S.beta_claim(S.BetaDevice(device="MALO01")))
    with pytest.raises(HTTPException):
        run(S.beta_new_code(S.BetaDevice(device="MALO01")))
    with pytest.raises(HTTPException):
        run(S.beta_promote(S.BetaPromote(device="MALO01", name="0007")))
    # le vrai téléphone (avec son jeton) reçoit la clé une fois
    r = run(S.beta_claim(S.BetaDevice(device="MALO01"), x_beta_token="tok-malo"))
    key = r["key"]
    assert key and run(db.beta.find_one({"_id": "config"}))["admin_key"] != key  # seule l'empreinte est gardée
    st = run(S.beta_state(None, device="MALO01", x_beta_key=key))
    assert st["admin"] and st["code"] == "QUAI-ABCD" and st["token"] == "tok-malo"
    # plus personne ne peut redemander la clé, même avec le jeton
    with pytest.raises(HTTPException):
        run(S.beta_claim(S.BetaDevice(device="MALO01"), x_beta_token="tok-malo"))
    assert run(S.beta_new_code(S.BetaDevice(device="MALO01"), x_beta_key=key))["code"].startswith("QUAI-")
    with pytest.raises(HTTPException):
        run(S.beta_new_code(S.BetaDevice(device="MALO01"), x_beta_key="mauvaise"))


def test_jeton_et_depart_proteges(db):
    run(db.beta.insert_one({"_id": "config", "admin": "MALO01", "code": "QUAI-ABCD"}))
    run(db.beta_testers.insert_one({"device": "AMI001", "name": "Ami", "token": "tok-ami"}))
    assert run(S.beta_state(None, device="AMI001"))["token"] is None
    assert run(S.beta_state(None, device="AMI001", x_beta_token="tok-ami"))["token"] == "tok-ami"
    # l'écran suivi a changé : le jeton le reconnaît encore, un faux jeton non
    assert run(S.beta_state(None, device="AUTRE9", x_beta_token="tok-ami"))["member"] is True
    assert run(S.beta_state(None, device="AUTRE9", x_beta_token="faux"))["member"] is False
    run(S.beta_leave(S.BetaLeave(device="AMI001")))  # sans jeton : rien
    assert run(db.beta_testers.find_one({"device": "AMI001"}))
    run(S.beta_leave(S.BetaLeave(device="AMI001", token="tok-ami")))
    assert run(db.beta_testers.find_one({"device": "AMI001"})) is None


def test_codes_essayes_limites(db):
    run(db.beta.insert_one({"_id": "config", "admin": "MALO01", "code": "QUAI-ABCD"}))
    for _ in range(8):
        with pytest.raises(HTTPException):
            run(S.beta_join(S.BetaJoin(device="PIRATE", code="QUAI-0000")))
    with pytest.raises(HTTPException) as e:
        run(S.beta_join(S.BetaJoin(device="PIRATE", code="QUAI-ABCD")))
    assert e.value.status_code == 429


def test_organisateur_rattache_au_compte(db, monkeypatch):
    """V13 : l'organisateur retrouve la bêta après une réinstallation (clé perdue) en se reconnectant avec son adresse ;
    un autre compte, ou un compte à l'adresse non confirmée, n'y a pas droit."""
    comptes = {"Bearer malo": {"_id": "acc-malo", "verified": True, "name": "Matthew"},
               "Bearer ami": {"_id": "acc-ami", "verified": True},
               "Bearer pasconfirme": {"_id": "acc-malo", "verified": False}}

    async def fake_account(authorization):
        a = comptes.get(S._hs(authorization) or "")
        if not a:
            raise HTTPException(401, "Connexion nécessaire")
        return a

    monkeypatch.setattr(S, "current_account", fake_account)
    run(db.beta.insert_one({"_id": "config", "code": "QUAI-ABCD"}))
    # le premier téléphone, connecté, prend la bêta : son compte devient celui de l'organisateur
    key = run(S.beta_claim(S.BetaDevice(device="MALO01"), authorization="Bearer malo"))["key"]
    assert run(db.beta.find_one({"_id": "config"}))["admin_account"] == "acc-malo"
    assert run(S.beta_state(None, device="MALO01", x_beta_key=key, authorization="Bearer malo"))["admin"]
    # V14 (sécurité) : son téléphone, mais un autre compte connecté (ou aucun) : plus d'outils d'admin, même avec la clé
    assert run(S.beta_state(None, device="MALO01", x_beta_key=key, authorization="Bearer ami"))["admin"] is False
    assert run(S.beta_state(None, device="MALO01", x_beta_key=key))["admin"] is False
    with pytest.raises(HTTPException):
        run(S.beta_new_code(S.BetaDevice(device="MALO01"), x_beta_key=key, authorization="Bearer ami"))
    # réinstallation : nouvel identifiant, plus de clé ; reconnecté avec son adresse → organisateur et testeur
    st = run(S.beta_state(None, device="NEUF02", authorization="Bearer malo"))
    assert st["admin"] and st["member"] and st["token"] and st["code"] == "QUAI-ABCD"
    assert run(db.beta.find_one({"_id": "config"}))["admin"] == "NEUF02"
    assert run(S.beta_new_code(S.BetaDevice(device="NEUF02"), authorization="Bearer malo"))["code"].startswith("QUAI-")
    # un autre compte, ou une adresse pas confirmée, ou personne : rien
    for auth in ("Bearer ami", "Bearer pasconfirme", None):
        kw = {"authorization": auth} if auth else {}
        assert run(S.beta_state(None, device="AUTRE3", **kw))["admin"] is False
        with pytest.raises(HTTPException):
            run(S.beta_new_code(S.BetaDevice(device="AUTRE3"), **kw))


def test_organisateur_davant_rattache_en_se_connectant(db, monkeypatch):
    async def fake_account(authorization):
        if S._hs(authorization) == "Bearer malo":
            return {"_id": "acc-malo", "verified": True}
        raise HTTPException(401, "Connexion nécessaire")

    monkeypatch.setattr(S, "current_account", fake_account)
    run(db.beta.insert_one({"_id": "config", "admin": "MALO01", "admin_key": S._key_hash("cle"), "code": "QUAI-ABCD"}))
    assert run(S.beta_state(None, device="MALO01", x_beta_key="cle", authorization="Bearer malo"))["admin"]
    assert run(db.beta.find_one({"_id": "config"}))["admin_account"] == "acc-malo"
