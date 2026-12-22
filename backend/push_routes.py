"""Les alertes dans le navigateur (V14, SITE-04) : /api/push/key, /api/push/plan, /api/push/off, et la boucle qui les envoie.

Rien n'est gardé après l'envoi : une alerte attend dans `push_jobs`, part à son heure, et elle est effacée (retirée de la
base AVANT l'envoi : jamais deux fois). Un navigateur désabonné (404 ou 410) perd toutes les siennes.
"""
import asyncio
import json
import time
from datetime import datetime, timedelta, timezone
from typing import List

import httpx
from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, Field

import guard
import push
import server as S

router = APIRouter()
_RATE = guard.Window(60, 600)     # 60 demandes par adresse en 10 minutes
MAX_PER_OWNER = 40
_KEY: dict = {}


async def key() -> str:
    if "pem" not in _KEY:
        await S.db.settings.update_one({"_id": "vapid"}, {"$setOnInsert": {"pem": push.new_key()}}, upsert=True)
        _KEY["pem"] = (await S.db.settings.find_one({"_id": "vapid"}))["pem"]
    return _KEY["pem"]


class Sub(BaseModel):
    endpoint: str = Field(max_length=1000)
    p256dh: str = Field(max_length=200)
    auth: str = Field(max_length=60)


class PlanIn(BaseModel):
    sub: Sub
    prefix: str = Field(pattern=r"^[a-z][a-z-]{1,20}-$")
    items: List[dict] = Field(default_factory=list, max_length=100)


class OffIn(BaseModel):
    endpoint: str = Field(max_length=1000)


def _slow(request: Request) -> None:
    ip = guard.client_ip(request.headers.get("x-forwarded-for"), request.client.host if request.client else None)
    if not guard.local(ip) and _RATE.hit(ip):
        raise HTTPException(429, "Trop de demandes, réessayez dans quelques minutes")


@router.get("/push/key")
async def push_key():
    return {"key": push.public(await key())}


@router.post("/push/plan")
async def push_plan(body: PlanIn, request: Request):
    """Remplace les alertes d'une famille pour ce navigateur (comme sur le téléphone : replaceScheduled, src/notify.ts)."""
    _slow(request)
    if not push.good_endpoint(body.sub.endpoint) or not push.good_keys(body.sub.p256dh, body.sub.auth):
        raise HTTPException(400, "Ce navigateur ne reçoit pas d'alertes")
    own, now = push.owner(body.sub.endpoint), time.time()
    items = push.clean_items(body.prefix, body.items, now)
    await S.db.push_jobs.delete_many({"own": own, "prefix": body.prefix})
    if await S.db.push_jobs.count_documents({"own": own}) + len(items) > MAX_PER_OWNER:
        raise HTTPException(429, "Trop d'alertes en attente")
    if items:
        await S.db.push_jobs.insert_many([{**x, "at": datetime.fromtimestamp(x["at"], timezone.utc), "own": own, "prefix": body.prefix, "sub": body.sub.model_dump()} for x in items])
    return {"planned": len(items)}


@router.post("/push/off")
async def push_off(body: OffIn):
    await S.db.push_jobs.delete_many({"own": push.owner(body.endpoint)})
    return {"ok": True}


async def send(sub: dict, note: dict, client: httpx.AsyncClient) -> int:
    pem = await key()
    data = push.encrypt(sub["p256dh"], sub["auth"], json.dumps(note, ensure_ascii=False).encode())
    r = await client.post(sub["endpoint"], content=data, headers={
        "Authorization": push.vapid(pem, sub["endpoint"]), "Content-Encoding": "aes128gcm", "Content-Type": "application/octet-stream",
        "TTL": "600", "Urgency": "high"})
    return r.status_code


async def push_tick(client: httpx.AsyncClient) -> int:
    """Envoie ce qui est dû. Rend le nombre d'alertes parties."""
    n = 0
    while n < 500:
        now = datetime.now(timezone.utc)
        job = await S.db.push_jobs.find_one_and_delete({"at": {"$lte": now + timedelta(seconds=2)}}, sort=[("at", 1)])
        if not job:
            return n
        at = job["at"] if job["at"].tzinfo else job["at"].replace(tzinfo=timezone.utc)
        if (now - at).total_seconds() > push.LATE_S:
            continue
        note = {k: job[k] for k in ("id", "title", "body", "url")}
        for again in (True, False):
            try:
                code = await send(job["sub"], note, client)
            except httpx.HTTPError as e:
                code = 0
                S.logger.info("alerte du navigateur : %s", type(e).__name__)
            if code in (404, 410):
                await S.db.push_jobs.delete_many({"own": job["own"]})
            elif (code == 0 or code == 429 or code >= 500) and again:
                await asyncio.sleep(3)
                continue
            elif not 200 <= code < 300:
                S.logger.warning("alerte du navigateur refusée : %s", code)
            else:
                n += 1
            break
    return n


async def push_loop() -> None:
    async with httpx.AsyncClient(timeout=15) as client:
        while True:
            try:
                await push_tick(client)
            except Exception as e:  # noqa: BLE001
                S.logger.warning("boucle des alertes : %s", e)
            await asyncio.sleep(5)
