"""Le site (10.1) : les routes publiques qu'utilise le site web, sous /api/site/…

- /site/station : les prochains passages de toutes les lignes d'une station, en une réponse gardée 30 s et partagée
  entre tous les visiteurs (les quotas PRIM ne dépendent pas du nombre de visiteurs) ;
- /site/line : une seule ligne (les bus, ouverts à la demande) ;
- /site/last : le dernier passage de ce soir, par sens ;
- /site/chez : la page « Chez moi » (un lien à donner à ses invités : venir, rentrer, laisser un mot sur l'écran).

Chargé à la fin de server.py (il en reprend les fonctions) : `import server as S` y trouve tout déjà défini.
"""
import asyncio
import re
import secrets
import time
import unicodedata
from datetime import datetime, timedelta
from typing import Optional

from fastapi import Header, HTTPException, Query, Request
from pydantic import BaseModel, Field

import server as S

router = S.api_router
BOARD_TTL = 30          # secondes : une station est relue au plus deux fois par minute, quel que soit le nombre de visiteurs
EAGER_MAX = 12          # lignes lues d'un coup (métro, RER, train, tram) ; les bus s'ouvrent à la demande
BUS_EAGER = 6           # une station desservie seulement par des bus : ses premiers bus d'un coup
MODE_RANK = {"metro": 0, "rer": 1, "train": 2, "tram": 3, "bus": 4}


def _now() -> datetime:
    return datetime.now(S.PARIS)


async def _directions(station: "S.Station", line: "S.Line", now: datetime) -> dict:
    """Une ligne à une station : chaque sens et ses deux prochains passages, en minutes."""
    try:
        deps, demo = await S.fetch_stop_departures(station, line, None, True, now)
    except Exception:  # noqa: BLE001
        return {"line": line.model_dump(), "directions": [], "error": True}
    if demo:
        return {"line": line.model_dump(), "directions": [], "demo": True, "error": True}
    by_dest: dict[str, list] = {}
    for d in sorted(deps, key=lambda d: d["time"]):
        dest = S.clean_place(d["destination"]) or "?"
        if S.norm(dest) == S.norm(station.name):  # terminus : ces trains ne repartent pas
            continue
        by_dest.setdefault(dest, []).append(max(0, round((d["time"] - now).total_seconds() / 60)))
    dirs = [{"destination": k, "minutes": v[:2]} for k, v in sorted(by_dest.items(), key=lambda kv: kv[1][0]) if v[0] <= 90]
    return {"line": line.model_dump(), "directions": dirs[:3], "demo": demo}


async def _station(station_id: str, name: str = "", lat: Optional[float] = None, lon: Optional[float] = None) -> "S.Station":
    try:
        res = await S.station_lines(station_id=station_id, name=name, slat=lat, slon=lon)
    except HTTPException:
        raise HTTPException(502, "Cette station ne répond pas pour le moment : nouvel essai dans un instant")
    st = res["station"]
    return S.Station(**{k: st[k] for k in ("id", "name", "lat", "lon", "lines")}), bool(res.get("demo"))


async def _alerts(lines: list) -> list:
    """L'info trafic des lignes affichées (gardée 5 min par ligne sur le serveur, comme pour l'appli)."""
    try:
        return await S.lines_alerts([l for l in lines if l.mode != "bus"] or lines[:3])
    except Exception:  # noqa: BLE001
        return []


@router.get("/site/station")
async def site_station(id: str = Query(max_length=120), name: str = "", lat: Optional[float] = None, lon: Optional[float] = None):
    """Toute une station, pour la page du site et le plein écran."""
    id = id.strip()[:120]
    key = f"site:board:{id}"
    if (hit := S.cache_get(key)) is not None:
        return hit
    station, demo = await _station(id, name[:80], lat, lon)
    now = _now()
    lines = sorted(station.lines, key=lambda l: (MODE_RANK.get(l.mode, 5), len(l.code), l.code))
    rails = [l for l in lines if l.mode != "bus"]
    buses = [l for l in lines if l.mode == "bus"]
    eager = rails[:EAGER_MAX] if rails else buses[:BUS_EAGER]
    boards = await asyncio.gather(*[_directions(station, l, now) for l in eager])
    alerts = await _alerts(eager)
    for b in boards:
        mine = [a for a in alerts if b["line"]["code"] in a.get("line_codes", [])]
        now_a = next((a for a in mine if not a.get("upcoming")), None)
        b["state"] = ({"kind": now_a.get("kind") or "perturbation", "text": now_a.get("short") or now_a.get("text", "")}
                      if now_a else None)
    eager_ids = {l.id for l in eager}
    rest = [{"line": l.model_dump(), "directions": None} for l in lines if l.id not in eager_ids]
    out = {"station": {"id": station.id, "name": station.name, "lat": station.lat, "lon": station.lon},
           "demo": demo or any(b.get("demo") for b in boards), "time": now.strftime("%H:%M"), "at": int(now.timestamp()),
           "lines": list(boards) + rest,
           "alerts": [{k: a.get(k) for k in ("kind", "title", "short", "text", "line_labels", "upcoming")} for a in alerts[:4]]}
    S.cache_set(key, out, BOARD_TTL)
    return out


@router.get("/site/line")
async def site_line(station_id: str, line_id: str):
    """Une ligne de la station (un bus qu'on ouvre)."""
    key = f"site:line:{station_id}:{line_id}"
    if (hit := S.cache_get(key)) is not None:
        return hit
    station, _ = await _station(station_id)
    line = next((l for l in station.lines if l.id == line_id), None)
    if line is None:
        raise HTTPException(404, "Ligne inconnue à cette station")
    out = await _directions(station, line, _now())
    S.cache_set(key, out, BOARD_TTL)
    return out


def _day_kind(d: datetime) -> str:
    return "sat" if d.weekday() == 5 else "sun" if d.weekday() == 6 else "week"


@router.get("/site/last")
async def site_last(station_id: str, line_id: str):
    """Le dernier passage de ce soir, dans chaque sens (d'après les horaires prévus)."""
    now = _now()
    service = now - timedelta(hours=4)  # à 0 h 30, « ce soir » est encore la journée d'hier
    key = f"site:last:{station_id}:{line_id}:{service.date().isoformat()}"
    if (hit := S.cache_get(key)) is not None:
        return hit
    groups: list = []
    if not station_id.startswith(("ch:", "nav:", "gtfs:", "mock:")) and S.prim_key() is not None:
        try:
            groups = await S.prim_direction_groups(station_id, line_id)
        except Exception:  # noqa: BLE001
            groups = []
    day = _day_kind(service)
    out: list = []
    try:
        if groups:
            for g in groups[:2]:
                tt = await S.line_timetable(station_id=station_id, line_id=line_id, direction=g["name"],
                                            group="|".join(g.get("names") or []), day=day)
                if tt.get("last") and not tt.get("demo"):
                    out.append({"destination": g["name"], "last": tt["last"]})
        else:
            tt = await S.line_timetable(station_id=station_id, line_id=line_id, direction="", group="", day=day)
            if tt.get("last") and not tt.get("demo"):
                out.append({"destination": "", "last": tt["last"]})
    except HTTPException:
        out = []
    res = {"directions": out}
    S.cache_set(key, res, 6 * 3600 if out else 600)
    return res


# ---------------------------------------------------------------- « Chez moi »
class ChezIn(BaseModel):
    device_id: str = Field(min_length=3, max_length=20)
    name: str = Field(min_length=1, max_length=30)
    station_id: str = Field(min_length=2, max_length=120)
    station_name: str = Field(min_length=1, max_length=80)
    lat: float
    lon: float
    walk: int = Field(default=5, ge=0, le=40)


class MotIn(BaseModel):
    text: str = Field(min_length=1, max_length=60)
    sender: str = Field(default="", max_length=20)


_mot_ip: dict[str, list] = {}
_mot_page: dict[str, list] = {}


def _slugify(name: str) -> str:
    s = unicodedata.normalize("NFKD", name).encode("ascii", "ignore").decode().lower()
    s = re.sub(r"[^a-z0-9]+", "-", s).strip("-")[:16] or "chez"
    return f"{s}-{secrets.token_hex(2)}"


def _chez_public(doc: dict) -> dict:
    return {"slug": doc["_id"], "name": doc["name"], "walk": doc.get("walk", 5), "on": doc.get("on", True),
            "station": doc["station"], "device_name": doc.get("device_name", "")}


@router.post("/site/chez")
async def chez_create(body: ChezIn, authorization: Optional[str] = Header(default=None)):
    """Crée (ou remplace) la page « Chez moi » d'un écran du compte."""
    acc = await S.current_account(authorization)
    dev_id = body.device_id.upper()
    own = next((d for d in acc.get("devices", []) if d["id"] == dev_id), None)
    if own is None:
        raise HTTPException(403, "Cet écran n'est pas relié à votre compte")
    aid = str(acc["_id"])
    old = await S.db.chez.find_one({"account": aid, "device_id": dev_id})
    slug = old["_id"] if old else _slugify(body.name)
    doc = {"account": aid, "device_id": dev_id, "device_name": own.get("name", ""), "name": body.name.strip(),
           "station": {"id": body.station_id, "name": body.station_name.strip(), "lat": body.lat, "lon": body.lon},
           "walk": body.walk, "on": True, "created_at": (old or {}).get("created_at") or _now().isoformat()}
    await S.db.chez.update_one({"_id": slug}, {"$set": doc}, upsert=True)
    return _chez_public({"_id": slug, **doc})


@router.get("/site/chez")
async def chez_mine(authorization: Optional[str] = Header(default=None)):
    acc = await S.current_account(authorization)
    return [_chez_public(d) async for d in S.db.chez.find({"account": str(acc["_id"])})]


@router.put("/site/chez/{slug}/on")
async def chez_toggle(slug: str, on: bool, authorization: Optional[str] = Header(default=None)):
    acc = await S.current_account(authorization)
    r = await S.db.chez.update_one({"_id": slug, "account": str(acc["_id"])}, {"$set": {"on": on}})
    if not r.matched_count:
        raise HTTPException(404, "Page introuvable")
    return {"ok": True, "on": on}


@router.delete("/site/chez/{slug}")
async def chez_delete(slug: str, authorization: Optional[str] = Header(default=None)):
    acc = await S.current_account(authorization)
    await S.db.chez.delete_one({"_id": slug, "account": str(acc["_id"])})
    return {"ok": True}


@router.get("/site/chez/{slug}")
async def chez_get(slug: str):
    """La page publique : un prénom et une station, jamais d'adresse ni de code d'écran."""
    doc = await S.db.chez.find_one({"_id": slug[:40]})
    if not doc or not doc.get("on", True):
        raise HTTPException(404, "Cette page n'existe pas ou a été désactivée")
    pub = _chez_public(doc)
    pub.pop("device_name", None)
    pub.pop("on", None)
    return pub


@router.post("/site/chez/{slug}/mot")
async def chez_mot(slug: str, body: MotIn, request: Request):
    """Un invité laisse un mot : il s'affiche sur l'écran pendant 3 heures (comme un message envoyé de l'appli)."""
    doc = await S.db.chez.find_one({"_id": slug[:40]})
    if not doc or not doc.get("on", True):
        raise HTTPException(404, "Cette page n'existe pas ou a été désactivée")
    t = time.time()
    ip = S.caller_ip(request)
    by_ip = [x for x in _mot_ip.get(ip, []) if x > t - 600]
    by_page = [x for x in _mot_page.get(slug, []) if x > t - 3600]
    if len(by_ip) >= 3 or len(by_page) >= 10:
        raise HTTPException(429, "Trop de mots d'un coup : réessayez un peu plus tard")
    text = S.screen_text(body.text)[:60]
    sender = S.screen_text(body.sender)[:20]
    if not text:
        raise HTTPException(422, "Le mot est vide")
    until = (_now() + timedelta(hours=3)).isoformat()
    msg = {"text": text, "until": until, "sender": sender}
    r = await S.db.devices.update_one({"device_id": doc["device_id"]}, {"$set": {"message": msg}})
    if not r.matched_count:
        raise HTTPException(404, "L'écran n'existe plus")
    _mot_ip[ip] = by_ip + [t]
    _mot_page[slug] = by_page + [t]
    return {"ok": True}
