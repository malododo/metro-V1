"""V14, point 11 (revue de sécurité) : supprimer un compte créé avec un code par e-mail ; l'anniversaire quitte les
écrans ; les erreurs de code PIN survivent à un redémarrage du serveur ; « Tout effacer » efface un message passé."""
import asyncio
import hashlib
import os
import sys
import time

import pytest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
os.environ.setdefault("MONGO_URL", "mongodb://localhost:27017")
os.environ.setdefault("DB_NAME", "test")
import server as S  # noqa: E402
from fastapi import HTTPException  # noqa: E402


def _get(d, k):
    for part in k.split("."):
        if isinstance(d, list):
            return [x.get(part) for x in d if isinstance(x, dict)]
        d = d.get(part) if isinstance(d, dict) else None
    return d


def _match(d, q):
    for k, v in q.items():
        got = _get(d, k)
        if isinstance(got, list) and not isinstance(v, list):
            if v not in got:
                return False
        elif got != v:
            return False
    return True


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
        for k, v in upd.get("$inc", {}).items():
            d[k] = d.get(k, 0) + v

    async def delete_one(self, q):
        d = await self.find_one(q)
        if d:
            self.docs.remove(d)

    async def delete_many(self, q):
        self.docs = [d for d in self.docs if not _match(d, q)]

    def find(self, q, proj=None):
        docs = [d for d in self.docs if _match(d, q)]

        class Cur:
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
        for n in ("accounts", "devices", "mail_codes", "backups", "pin_fails"):
            setattr(self, n, Col())


@pytest.fixture
def db(monkeypatch):
    d = DB()
    monkeypatch.setattr(S, "db", d)
    S._pin_fails.clear()
    S._acc_state.clear()
    return d


def run(c):
    return asyncio.run(c)


def _setup(db, monkeypatch):
    acc = {"_id": "A1", "email": "ami@ex.fr", "name": "Ami", "pw": S.hash_password("inconnu-du-tout"), "verified": True,
           "devices": [{"id": "ECRAN1"}], "birthday": {"day": 3, "month": 5}}
    run(db.accounts.insert_one(acc))
    run(db.devices.insert_one({"device_id": "ECRAN1", "account_ids": ["A1"], "shares": [],
                               "birthdays": [{"id": "acc-A1", "name": "Ami", "day": 3, "month": 5}, {"id": "b1", "name": "Léa"}]}))
    run(db.devices.insert_one({"device_id": "PARTAG", "account_ids": ["Z9", "A1"], "shares": [{"email": "ami@ex.fr"}],
                               "birthdays": [{"id": "acc-A1", "name": "Ami", "day": 3, "month": 5}]}))

    async def cur(_a):
        a = await db.accounts.find_one({"_id": "A1"})
        if not a:
            raise HTTPException(401, "Connexion nécessaire")
        return a
    monkeypatch.setattr(S, "current_account", cur)


def test_suppression_avec_un_code_mail(db, monkeypatch):
    _setup(db, monkeypatch)
    # sans mot de passe connu ni code : refusé
    with pytest.raises(HTTPException):
        run(S.delete_account(S.DeleteAccountIn(email="ami@ex.fr", password="")))
    # un code faux : refusé, compté
    run(db.mail_codes.insert_one({"_id": "ami@ex.fr", "h": hashlib.sha256(b"123456").hexdigest(), "x": time.time() + 600, "n": 0}))
    with pytest.raises(HTTPException):
        run(S.delete_account(S.DeleteAccountIn(email="ami@ex.fr", code="999999")))
    assert run(db.mail_codes.find_one({"_id": "ami@ex.fr"}))["n"] == 1
    # le bon code : le compte part, son anniversaire et son rattachement quittent tous les écrans
    assert run(S.delete_account(S.DeleteAccountIn(email="ami@ex.fr", code="123456")))["deleted"]
    assert run(db.accounts.find_one({"_id": "A1"})) is None
    e1, e2 = run(db.devices.find_one({"device_id": "ECRAN1"})), run(db.devices.find_one({"device_id": "PARTAG"}))
    assert [b["id"] for b in e1["birthdays"]] == ["b1"] and e2["birthdays"] == []
    assert e1["account_ids"] == [] and e2["account_ids"] == ["Z9"]
    assert run(db.mail_codes.find_one({"_id": "ami@ex.fr"})) is None  # le code ne resservira pas


def test_suppression_par_mot_de_passe_toujours(db, monkeypatch):
    _setup(db, monkeypatch)
    with pytest.raises(HTTPException):
        run(S.delete_account(S.DeleteAccountIn(email="autre@ex.fr", password="inconnu-du-tout")))
    assert run(S.delete_account(S.DeleteAccountIn(email="ami@ex.fr", password="inconnu-du-tout")))["deleted"]


def test_erreurs_pin_survivent_au_redemarrage(db):
    dev = S.Device(device_id="PINPIN", pin_hash=S.pin_hash("PINPIN", "1234"))

    async def essais():
        for _ in range(10):
            with pytest.raises(HTTPException):
                S.check_pin(dev, "0000")
        await asyncio.sleep(0)  # les écritures en base partent
    run(essais())
    assert len(run(db.pin_fails.find_one({"_id": "PINPIN"}))["t"]) == 10
    S._pin_fails.clear()  # le serveur redémarre
    run(S.load_pin_fails())
    with pytest.raises(HTTPException) as e:
        S.check_pin(dev, "1234")  # même le bon code attend la fin de la pause
    assert e.value.status_code == 429
