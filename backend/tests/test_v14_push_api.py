"""V14 (SITE-04) : une alerte du navigateur, du dépôt à l'envoi, avec une vraie base (MongoDB) et un faux service d'envoi.
Lancer : MONGO_URL=mongodb://localhost:27017 python -m pytest -q tests/test_v14_push_api.py"""
import asyncio
import json
import os
import sys
import time
from datetime import datetime, timedelta, timezone

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
os.environ.setdefault("MONGO_URL", "mongodb://localhost:27017")
os.environ.setdefault("DB_NAME", "essai_push")
import httpx  # noqa: E402
import pytest  # noqa: E402
from cryptography.hazmat.primitives.asymmetric import ec  # noqa: E402
from cryptography.hazmat.primitives.ciphers.aead import AESGCM  # noqa: E402
from fastapi import HTTPException  # noqa: E402

import push  # noqa: E402
import server as S  # noqa: E402  (en premier : il charge lui-même push_routes)
import push_routes as R  # noqa: E402


class Req:
    headers: dict = {}
    client = None


def read(key, auth, data):
    """Ce que fait le navigateur : il déchiffre."""
    salt, n = data[:16], data[20]
    pub = data[21:21 + n]
    ikm = push._hkdf(push.unb64(auth), key.exchange(ec.ECDH(), ec.EllipticCurvePublicKey.from_encoded_point(ec.SECP256R1(), pub)),
                     b"WebPush: info\x00" + push.point(key.public_key()) + pub, 32)
    return json.loads(AESGCM(push._hkdf(salt, ikm, b"Content-Encoding: aes128gcm\x00", 16)).decrypt(push._hkdf(salt, ikm, b"Content-Encoding: nonce\x00", 12), data[21 + n:], None)[:-1])


def test_du_depot_a_l_envoi():
    async def go():
        await S.db.push_jobs.delete_many({})
        me, auth = ec.generate_private_key(ec.SECP256R1()), push.b64(b"0123456789abcdef")
        sub = {"endpoint": "https://web.push.apple.com/essai", "p256dh": push.b64(push.point(me.public_key())), "auth": auth}
        item = lambda dt, i="passage-1", **k: {"id": i, "title": "C’est l’heure de partir", "body": "Métro 12", "at": (time.time() + dt) * 1000, "url": "/carte", **k}  # noqa: E731
        plan = lambda prefix, items: R.push_plan(R.PlanIn(sub=sub, prefix=prefix, items=items), Req())  # noqa: E731
        got, answer = [], {"code": 201}

        def service(r):
            got.append(r)
            return httpx.Response(answer["code"])
        async with httpx.AsyncClient(transport=httpx.MockTransport(service)) as c:
            assert await plan("passage-", [item(1)]) == {"planned": 1}
            assert await plan("passage-", [item(1, title="Changé")]) == {"planned": 1}  # la même famille se remplace
            assert await plan("leave-", [item(3600, "leave-now")]) == {"planned": 1}
            assert await R.push_tick(c) == 1 and len(got) == 1  # celle d'une heure plus tard attend
            assert read(me, auth, got[0].content) == {"id": "passage-1", "title": "Changé", "body": "Métro 12", "url": "/carte"}
            assert got[0].headers["authorization"].startswith("vapid t=") and got[0].headers["content-encoding"] == "aes128gcm"
            assert await R.push_tick(c) == 0  # jamais deux fois
            await plan("passage-", [item(1)])
            await S.db.push_jobs.update_many({"prefix": "passage-"}, {"$set": {"at": datetime.now(timezone.utc) - timedelta(hours=1)}})
            assert await R.push_tick(c) == 0 and len(got) == 1  # trop tard : pas envoyée
            answer["code"] = 410  # désabonné : tout ce qui attendait pour lui part avec
            await plan("passage-", [item(1)])
            assert await R.push_tick(c) == 0 and await S.db.push_jobs.count_documents({}) == 0
        with pytest.raises(HTTPException):
            await R.push_plan(R.PlanIn(sub={**sub, "endpoint": "https://ailleurs.example/x"}, prefix="passage-", items=[]), Req())
        assert (await R.push_key())["key"] == push.public(await R.key())
    asyncio.run(go())
