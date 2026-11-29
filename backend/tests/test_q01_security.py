"""V11 (Q01) : le code PIN ne s'ouvre plus avec un partage vers une adresse non confirmée, ni avec un jeton fermé ou
d'un compte supprimé ; l'adresse du client est celle que Caddy a vue. Hors ligne : sans base."""
import asyncio
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
os.environ.setdefault("MONGO_URL", "mongodb://localhost:27017")
os.environ.setdefault("DB_NAME", "test")

import pytest  # noqa: E402
from fastapi import HTTPException  # noqa: E402

import server as S  # noqa: E402


def _dev():
    return S.Device(device_id="PIN123", pin_hash=S.pin_hash("PIN123", "4321"), account_ids=["owner"],
                    shares=[S.Share(email="lea@exemple.fr", by="Malo")])


def _as(caller):
    S.CALLER.set(caller)


def test_share_opens_pin_only_for_confirmed_address():
    S._pin_fails.clear()
    dev = _dev()
    _as({"a": "x1", "e": "lea@exemple.fr", "v": 0, "ok": True})
    S.check_pin(dev, None)  # adresse confirmée : passe
    _as({"a": "x2", "e": "lea@exemple.fr", "v": 0, "ok": False})
    with pytest.raises(HTTPException) as e:
        S.check_pin(dev, None)  # même adresse, jamais confirmée : le code est demandé
    assert e.value.status_code == 403
    _as({"a": "owner", "e": "malo@exemple.fr", "v": 0, "ok": False})
    S.check_pin(dev, None)  # le compte qui a relié l'écran passe toujours
    _as(None)


def test_right_pin_still_works_and_lock_after_ten():
    S._pin_fails.clear()
    dev = _dev()
    _as(None)
    S.check_pin(dev, "4321")
    for _ in range(10):
        with pytest.raises(HTTPException):
            S.check_pin(dev, "0000")
    with pytest.raises(HTTPException) as e:
        S.check_pin(dev, "4321")  # bloqué, même avec le bon code
    assert e.value.status_code == 429
    S._pin_fails.clear()


class _Accounts:
    def __init__(self, doc):
        self.doc = doc

    async def find_one(self, *_a, **_k):
        return self.doc


class _DB:
    def __init__(self, doc):
        self.accounts = _Accounts(doc)


def test_closed_or_deleted_token_is_ignored(monkeypatch):
    from bson import ObjectId
    aid = str(ObjectId())
    t = {"a": aid, "e": "lea@exemple.fr", "v": 1, "x": 9e12}
    for doc, expect in (({"ver": 1, "verified": True}, True), ({"ver": 2, "verified": True}, None), (None, None)):
        S._acc_state.clear()
        monkeypatch.setattr(S, "db", _DB(doc))
        out = asyncio.run(S.live_caller(t))
        assert (out is not None and out["ok"]) if expect else out is None


def test_caller_ip_uses_last_forwarded_address():
    class R:
        headers = {"x-forwarded-for": "1.2.3.4, 203.0.113.9"}

        class client:
            host = "10.0.0.2"
    assert S.caller_ip(R()) == "203.0.113.9"
