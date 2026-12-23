"""Temps réel des réseaux en données ouvertes (10.0) : lecteurs GTFS-RT et SIRI, sonde, couverture des grandes villes.

- GTFS-RT TripUpdates (« rt » dans networks.json) : un lien, une liste de liens, ou {"url", "key_env", "key_param" ou
  "key_header", "headers"} pour un flux à clé. La clé est lue dans os.environ (variable d'environnement Render) : sans
  elle, le flux est simplement ignoré. Décodé par gtfs.parse_trip_updates (sans paquet protobuf), gardé 30 s. Si le
  flux tombe : la dernière réponse (5 min au plus), puis rien, et les horaires prévus reprennent sans bruit.
  Les identifiants « à la NeTEx » (« NAVINEO:VehicleJourney::6345321:LOC ») ou préfixés (« TCAR:1 ») reçoivent aussi
  leur forme courte, pour retrouver les courses d'un GTFS qui ne les écrit pas pareil.
- SIRI (« siri » dans networks.json) : SIRI-Lite (JSON, GET) ou SIRI 2.0 (XML, SOAP), service StopMonitoring. Les arrêts
  du flux sont retrouvés par leur nom et leur position (StopPointsDiscovery, une fois par jour) : les identifiants n'ont
  pas besoin d'être ceux du GTFS. Débit limité (« rate » demandes par minute et par réseau).
- Sonde : pour chaque réseau, la dernière réponse du flux (heure, nombre de courses, erreur), et la dernière fois qu'un
  passage affiché venait vraiment du temps réel. Un flux « à l'essai » (« rt_trial ») ne compte comme temps réel
  qu'après avoir été vu en service.
- Couverture : les 30 plus grandes agglomérations de France métropolitaine (INSEE, unités urbaines 2020, population
  2019) et, pour chacune, « live » (temps réel), « soon » (en cours : clé à créer, flux à l'essai ou en panne) ou
  « scheduled » (horaires prévus). Les autres réseaux, en France et ailleurs, sont comptés à part.

Les fonctions de lecture (parse_*, pick_refs, line_matches, with_aliases, network_state, coverage) sont pures : testées
hors ligne dans tests/test_realtime.py. Le réseau (httpx) n'est importé qu'au moment d'appeler un flux.
"""
from __future__ import annotations

import asyncio
import json
import logging
import os
import re
import time
import uuid
import xml.etree.ElementTree as ET
from collections import deque
from datetime import datetime, timedelta, timezone
from typing import Any, Callable, Iterable, Mapping, Optional

from gtfs import PARIS, haversine_m, id_core, norm, parse_trip_updates
from gtfs_prep import headers_for

logger = logging.getLogger("realtime")

UA = {"User-Agent": "OptiGo/14 (+https://optigoing.fr)"}
RT_TTL = 30            # secondes : un flux GTFS-RT est relu au plus toutes les 30 s
RT_STALE = 300         # la dernière réponse sert encore 5 min si le flux tombe
SIRI_TTL = 45          # passages SIRI d'un arrêt gardés 45 s
DISCOVERY_TTL = 86400  # liste des arrêts SIRI : une fois par jour
TIMEOUT = 6.0          # délai d'attente court : au-delà, horaires prévus
TRIAL_DAYS = 14        # un flux à l'essai vu en service dans les 14 derniers jours compte comme temps réel


# ---------------------------------------------------------------------- configuration des flux
def rt_sources(spec: Any, env: Mapping[str, str] | None = None) -> list[dict]:
    """« rt » de networks.json → [{"url", "headers", "params", "key_env", "enabled"}]. Un flux à clé sans sa variable
    d'environnement est rendu avec enabled=False (jamais d'erreur)."""
    env = os.environ if env is None else env
    items = spec if isinstance(spec, list) else [spec] if spec else []
    out = []
    for it in items:
        if isinstance(it, str):
            it = {"url": it}
        if not isinstance(it, dict) or not it.get("url"):
            continue
        src = {"url": it["url"], "headers": dict(it.get("headers") or {}), "params": {}, "key_env": it.get("key_env"),
               "enabled": True}
        if it.get("key_env"):
            key = (env.get(it["key_env"]) or "").strip()
            if not key:
                src["enabled"] = False
            elif it.get("key_header"):
                src["headers"][it["key_header"]] = key
            else:
                src["params"][it.get("key_param") or "apiKey"] = key
        out.append(src)
    return out


def siri_config(meta: Mapping, env: Mapping[str, str] | None = None) -> Optional[dict]:
    """« siri » de networks.json, avec la clé lue dans l'environnement ; None s'il n'y en a pas."""
    env = os.environ if env is None else env
    s = meta.get("siri")
    if not isinstance(s, dict) or not s.get("url"):
        return None
    cfg = {"url": s["url"], "kind": s.get("kind", "soap"), "requestor": s.get("requestor", "open-data"),
           "rate": int(s.get("rate", 10)), "auth": s.get("auth"), "key_env": s.get("key_env"), "key": None, "enabled": True}
    if s.get("key_env"):
        cfg["key"] = (env.get(s["key_env"]) or "").strip() or None
        cfg["enabled"] = cfg["key"] is not None
    return cfg


# ---------------------------------------------------------------------- identifiants
def with_aliases(rt: dict) -> dict:
    """Ajoute la forme courte de chaque course et de chaque arrêt (« TCAR:1 » → « 1 »), sans écraser un vrai
    identifiant. gtfs.Gtfs.departures cherche l'identifiant exact, puis sa forme courte."""
    out: dict[str, dict] = {}
    for tid, stops in rt.items():
        st = dict(stops)
        for k, v in stops.items():
            if k.startswith(("~d:", "~s:")):
                c = id_core(k[3:])
                if c != k[3:]:
                    st.setdefault(f"{k[:3]}{c}", v)
            elif not k.startswith("~"):
                c = id_core(k)
                if c != k:
                    st.setdefault(c, v)
        out[tid] = st
    for tid in list(out):
        c = id_core(tid)
        if c != tid:
            out.setdefault(c, out[tid])
    return out


# ---------------------------------------------------------------------- sonde
PROBE: dict[str, dict] = {}


def probe_of(net: str) -> dict:
    return PROBE.setdefault(net, {"ok_at": None, "fail_at": None, "fail_since": None, "trips": None, "error": None,
                                  "live_at": None, "served_at": None, "saved_live_at": None})


def note_served(net: str, live: bool, trial: bool = False, now: Optional[float] = None) -> bool:
    """Des passages viennent d'être servis pour ce réseau. True quand il faut enregistrer la preuve (réseau à l'essai vu
    en temps réel, pas plus d'une fois par heure)."""
    now = time.time() if now is None else now
    p = probe_of(net)
    p["served_at"] = now
    if not live:
        return False
    p["live_at"] = now
    if trial and (p["saved_live_at"] is None or now - p["saved_live_at"] > 3600):
        p["saved_live_at"] = now
        return True
    return False


def _note_fetch(net: str, ok: bool, trips: Optional[int] = None, error: Optional[str] = None):
    p = probe_of(net)
    if ok:
        p["ok_at"], p["trips"], p["error"], p["fail_since"] = time.time(), trips, None, None
    else:
        p["fail_at"], p["error"] = time.time(), (error or "")[:160]
        p["fail_since"] = p["fail_since"] or p["fail_at"]


# ---------------------------------------------------------------------- GTFS-RT
_RT: dict[str, tuple[float, dict]] = {}
_RT_LOCKS: dict[str, asyncio.Lock] = {}


async def _get(url: str, headers: dict, params: dict, timeout: float = TIMEOUT, auth=None) -> bytes:
    import httpx  # le serveur l'a toujours ; les tests hors ligne n'en ont pas besoin
    async with httpx.AsyncClient(timeout=httpx.Timeout(timeout, connect=3.0), follow_redirects=True,
                                 headers={**UA, **headers_for(url), **headers}, auth=auth) as c:
        r = await c.get(url, params=params or None)
    r.raise_for_status()
    return r.content


_RT_FAILS: dict[str, int] = {}


async def trip_updates(net: str, meta: Mapping, fetch: Optional[Callable] = None) -> dict:
    """Heures réelles du réseau ({course: {arrêt: heure}}), tous ses flux GTFS-RT réunis ; {} si aucun ne répond."""
    srcs = [s for s in rt_sources(meta.get("rt")) if s["enabled"]]
    if not srcs:
        return {}
    hit = _RT.get(net)
    if hit and time.time() - hit[0] < RT_TTL:
        return hit[1]
    # V14 (PERF-02, 21/12 : chaque fiche de Laval ou de La Brigue mettait 1,5 à 2,8 s, le temps de relire le flux en
    # direct) : une réponse de moins de 5 min sert tout de suite pendant que le flux est relu en arrière-plan ; sans
    # réponse du tout, on attend le flux 1,5 s au plus (les horaires prévus sinon, le direct arrivera à la demande suivante)
    task = _RT_TASKS.get(net)
    if task is None or task.done():
        task = _RT_TASKS[net] = asyncio.ensure_future(_refresh(net, srcs, fetch))
    if hit and hit[1] and time.time() - hit[0] < RT_STALE:
        return hit[1]
    try:
        return await asyncio.wait_for(asyncio.shield(task), RT_FIRST_WAIT)
    except asyncio.TimeoutError:
        return {}


_RT_TASKS: dict = {}
RT_FIRST_WAIT = 1.5


async def _refresh(net: str, srcs: list, fetch: Optional[Callable]) -> dict:
    hit = _RT.get(net)
    lock = _RT_LOCKS.setdefault(net, asyncio.Lock())
    async with lock:
        hit = _RT.get(net)
        if hit and time.time() - hit[0] < RT_TTL:
            return hit[1]
        fetch = fetch or _get
        res = await asyncio.gather(*[fetch(s["url"], s["headers"], s["params"]) for s in srcs], return_exceptions=True)
        merged: dict = {}
        errors = []
        for s, r in zip(srcs, res):
            if isinstance(r, BaseException):
                errors.append(f"{s['url'].split('?')[0]} : {type(r).__name__}")
                continue
            try:
                merged.update(await asyncio.to_thread(parse_trip_updates, r))
            except Exception as e:  # noqa: BLE001 — flux illisible : comme s'il ne répondait pas
                errors.append(f"{s['url'].split('?')[0]} : illisible ({e})")
        if errors and len(errors) == len(srcs):
            logger.warning("GTFS-RT %s : %s", net, " ; ".join(errors))
            _note_fetch(net, False, error=errors[0])
            # V10 : un flux en panne est réessayé de plus en plus loin (10 s, 20 s, 40 s… jusqu'à 5 min), pour ne
            # pas faire attendre chaque passage demandé
            n = _RT_FAILS[net] = _RT_FAILS.get(net, 0) + 1
            wait = min(300, 10 * 2 ** min(n - 1, 5))
            if hit and time.time() - hit[0] < RT_STALE:  # la dernière réponse, en attendant
                _RT[net] = (time.time() - RT_TTL + wait, hit[1])
                return hit[1]
            _RT[net] = (time.time() - RT_TTL + wait, {})
            return {}
        _RT_FAILS.pop(net, None)
        _note_fetch(net, True, trips=len(merged))
        out = with_aliases(merged)
        _RT[net] = (time.time(), out)
        return out


_PROBE_RUN = {"at": 0.0}


async def probe_all(networks: Mapping[str, Mapping], every: float = 900, limit: int = 6):
    """La sonde active : chaque flux GTFS-RT est relu (au plus toutes les 15 min), pour savoir s'il répond et combien de
    courses il donne. Lancée en arrière-plan par la page Couverture."""
    if time.time() - _PROBE_RUN["at"] < every:
        return
    _PROBE_RUN["at"] = time.time()
    sem = asyncio.Semaphore(limit)

    async def one(net, meta):
        async with sem:
            try:
                await trip_updates(net, meta)
            except Exception as e:  # noqa: BLE001
                _note_fetch(net, False, error=str(e))

    await asyncio.gather(*[one(n, m) for n, m in networks.items() if any(s["enabled"] for s in rt_sources(m.get("rt")))])


# ---------------------------------------------------------------------- SIRI : lecture (pure)
def _local(tag: str) -> str:
    return tag.rsplit("}", 1)[-1]


def _val(x: Any) -> str:
    """Valeur SIRI-Lite : « A », {"value": "A"} ou [{"value": "A"}] → « A »."""
    if isinstance(x, list):
        x = x[0] if x else ""
    if isinstance(x, dict):
        x = x.get("value", x.get("Value", ""))
    return "" if x is None else str(x).strip()


def _when(s: str) -> Optional[datetime]:
    if not s:
        return None
    try:
        d = datetime.fromisoformat(s.replace("Z", "+00:00"))
    except ValueError:
        try:
            d = datetime.strptime(s, "%Y-%m-%dT%H:%M:%S%z")
        except ValueError:
            return None
    return d if d.tzinfo else d.replace(tzinfo=PARIS)


def _visit(line_ref: str, published: str, dest: str, stop: str, exp: str, aimed: str) -> Optional[dict]:
    e, a = _when(exp), _when(aimed)
    if not (e or a):
        return None
    return {"line": published or id_core(line_ref), "line_ref": line_ref, "destination": dest, "stop": stop,
            "time": e or a, "realtime": e is not None}


def _xml_find(el, *names: str) -> str:
    want = set(names)
    for x in el.iter():
        if _local(x.tag) in want and (x.text or "").strip():
            return x.text.strip()
    return ""


def parse_siri_visits(payload: bytes | str | dict) -> list[dict]:
    """Réponse StopMonitoring (SIRI-Lite JSON ou SIRI XML/SOAP) → [{line, line_ref, destination, stop, time, realtime}].
    « realtime » : l'heure vient de ExpectedDepartureTime/ExpectedArrivalTime, pas de l'horaire prévu."""
    out: list[dict] = []
    if isinstance(payload, (bytes, str)):
        text = payload.decode("utf-8", "replace") if isinstance(payload, bytes) else payload
        if text.lstrip().startswith(("{", "[")):
            payload = json.loads(text)
        else:
            root = ET.fromstring(text.encode("utf-8"))
            for v in root.iter():
                if _local(v.tag) != "MonitoredStopVisit":
                    continue
                call = next((x for x in v.iter() if _local(x.tag) == "MonitoredCall"), v)
                it = _visit(_xml_find(v, "LineRef"), _xml_find(v, "PublishedLineName"),
                            _xml_find(v, "DestinationName", "DirectionName") or _xml_find(call, "DestinationDisplay"),
                            _xml_find(v, "MonitoringRef") or _xml_find(call, "StopPointRef"),
                            _xml_find(call, "ExpectedDepartureTime", "ExpectedArrivalTime"),
                            _xml_find(call, "AimedDepartureTime", "AimedArrivalTime"))
                if it:
                    out.append(it)
            return out

    def walk(o):
        if isinstance(o, dict):
            for k, v in o.items():
                if k == "MonitoredStopVisit" and isinstance(v, list):
                    yield from v
                else:
                    yield from walk(v)
        elif isinstance(o, list):
            for v in o:
                yield from walk(v)

    for v in walk(payload):
        mvj = v.get("MonitoredVehicleJourney") or {}
        call = mvj.get("MonitoredCall") or {}
        dest = _val(mvj.get("DestinationName")) or _val(mvj.get("DirectionName")) or _val(call.get("DestinationDisplay"))
        it = _visit(_val(mvj.get("LineRef")), _val(mvj.get("PublishedLineName")), dest,
                    _val(v.get("MonitoringRef")) or _val(call.get("StopPointRef")),
                    _val(call.get("ExpectedDepartureTime")) or _val(call.get("ExpectedArrivalTime")),
                    _val(call.get("AimedDepartureTime")) or _val(call.get("AimedArrivalTime")))
        if it:
            out.append(it)
    return out


def parse_siri_stop_points(payload: bytes | str | dict) -> list[dict]:
    """Réponse StopPointsDiscovery → [{ref, name, lat, lon, lines}] (les arrêts sans position sont gardés, lat=None)."""
    out: list[dict] = []

    def add(ref, name, lat, lon, lines):
        try:
            la, lo = (float(lat), float(lon)) if lat not in (None, "") and lon not in (None, "") else (None, None)
        except (TypeError, ValueError):
            la = lo = None
        if ref:
            out.append({"ref": ref, "name": name, "lat": la, "lon": lo, "lines": [x for x in lines if x]})

    if isinstance(payload, (bytes, str)):
        text = payload.decode("utf-8", "replace") if isinstance(payload, bytes) else payload
        if text.lstrip().startswith(("{", "[")):
            payload = json.loads(text)
        else:
            root = ET.fromstring(text.encode("utf-8"))
            for p in root.iter():
                if _local(p.tag) != "AnnotatedStopPointRef":
                    continue
                lines = [(x.text or "").strip() for x in p.iter() if _local(x.tag) == "LineRef"]
                add(_xml_find(p, "StopPointRef"), _xml_find(p, "StopName"), _xml_find(p, "Latitude"),
                    _xml_find(p, "Longitude"), lines)
            return out

    def walk(o):
        if isinstance(o, dict):
            if "StopPointRef" in o and ("StopName" in o or "Location" in o):
                yield o
                return
            for v in o.values():
                yield from walk(v)
        elif isinstance(o, list):
            for v in o:
                yield from walk(v)

    for p in walk(payload):
        loc = p.get("Location") or {}
        lines = []
        for ln in p.get("Lines") or []:
            lines.append(_val(ln.get("LineRef", ln)) if isinstance(ln, dict) else _val(ln))
        add(_val(p.get("StopPointRef")), _val(p.get("StopName")), loc.get("Latitude", loc.get("latitude")),
            loc.get("Longitude", loc.get("longitude")), lines)
    return out


def pick_refs(points: Iterable[dict], name: str, lat: float, lon: float, line_code: str = "", limit: int = 3) -> list[str]:
    """Les arrêts SIRI d'une station : même nom à moins de 250 m (ou tout arrêt à moins de 60 m), les plus proches
    d'abord ; ceux où passe la ligne avant les autres quand le flux le dit."""
    nn = norm(name)
    cands = []
    for p in points:
        if p.get("lat") is None:
            continue
        d = haversine_m(lat, lon, p["lat"], p["lon"])
        pn = norm(p.get("name") or "")
        same = bool(nn and pn and (pn == nn or (min(len(pn), len(nn)) >= 4 and (pn in nn or nn in pn))))
        if (same and d <= 250) or d <= 60:
            serves = any(line_matches(line_code, ln, ln) for ln in p.get("lines") or []) if line_code else True
            no_info = not p.get("lines")
            cands.append((0 if serves else 1 if no_info else 2, d, p["ref"]))
    cands.sort()
    if line_code and any(c[0] < 2 for c in cands):
        cands = [c for c in cands if c[0] < 2]
    return list(dict.fromkeys(c[2] for c in cands))[:limit]


_LINE_WORDS = re.compile(r"^(ligne|line|lignes|tram|tramway|bus|metro|métro|navette|chrono|express)\s+", re.I)


def _codes(s: str) -> set[str]:
    s = (s or "").strip()
    out = {norm(s), norm(_LINE_WORDS.sub("", s)), norm(id_core(s))}
    out.discard("")
    return out


def line_matches(code: str, published: str, line_ref: str = "") -> bool:
    """« T1 » ≈ « Tram T1 », « 12 » ≈ « Ligne 12 » ≈ « RTM:Line::12:LOC » (mais « T1 » n'est pas le bus « 1 »)."""
    want = _codes(code)
    return bool(want and (want & (_codes(published) | _codes(line_ref))))


def siri_merge(live: list[dict], scheduled: list[dict]) -> list[dict]:
    """Les passages en temps réel, puis les horaires prévus au-delà du dernier passage connu du flux."""
    if not live:
        return scheduled
    last = max(d["time"] for d in live)
    return sorted(live + [d for d in scheduled if d["time"] > last + timedelta(seconds=60)], key=lambda d: d["time"])


# ---------------------------------------------------------------------- SIRI : appels
def soap_envelope(service: str, requestor: str, ref: Optional[str] = None, now: Optional[datetime] = None) -> str:
    """Requête SIRI 2.0 (profil France) : « GetStopMonitoring » (avec MonitoringRef) ou « StopPointsDiscovery »."""
    ts = (now or datetime.now(timezone.utc)).strftime("%Y-%m-%dT%H:%M:%S.000Z")
    mid = f"OptiGo::Message::{uuid.uuid4()}:LOC"
    req = f"<siri:RequestorRef>{requestor}</siri:RequestorRef>"
    if service == "StopPointsDiscovery":
        body = (f'<sw:StopPointsDiscovery xmlns:sw="http://wsdl.siri.org.uk" xmlns:siri="http://www.siri.org.uk/siri">'
                f'<Request version="2.0"><siri:RequestTimestamp>{ts}</siri:RequestTimestamp>{req}'
                f"<siri:MessageIdentifier>{mid}</siri:MessageIdentifier></Request><RequestExtension/>"
                f"</sw:StopPointsDiscovery>")
    else:
        body = (f'<sw:GetStopMonitoring xmlns:sw="http://wsdl.siri.org.uk" xmlns:siri="http://www.siri.org.uk/siri">'
                f"<ServiceRequestInfo><siri:RequestTimestamp>{ts}</siri:RequestTimestamp>{req}"
                f"<siri:MessageIdentifier>{mid}</siri:MessageIdentifier></ServiceRequestInfo>"
                f'<Request version="2.0"><siri:RequestTimestamp>{ts}</siri:RequestTimestamp>'
                f"<siri:MessageIdentifier>{mid}</siri:MessageIdentifier>"
                f"<siri:MonitoringRef>{_xml_escape(ref or '')}</siri:MonitoringRef>"
                f"<siri:StopVisitTypes>departures</siri:StopVisitTypes></Request><RequestExtension/>"
                f"</sw:GetStopMonitoring>")
    return ('<?xml version="1.0" encoding="UTF-8"?><S:Envelope xmlns:S="http://schemas.xmlsoap.org/soap/envelope/">'
            f"<S:Body>{body}</S:Body></S:Envelope>")


def _xml_escape(s: str) -> str:
    return s.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")


_SIRI_HITS: dict[str, deque] = {}
_SIRI_CACHE: dict[str, tuple[float, Any]] = {}


def _allow(net: str, rate: int) -> bool:
    """Débit limité : `rate` appels par minute et par réseau (au-delà, les horaires prévus)."""
    q = _SIRI_HITS.setdefault(net, deque())
    now = time.time()
    while q and now - q[0] > 60:
        q.popleft()
    if len(q) >= max(1, rate):
        return False
    q.append(now)
    return True


async def _siri_call(cfg: dict, service: str, ref: Optional[str] = None) -> bytes:
    import httpx
    auth = (cfg["key"], "") if cfg.get("key") and cfg.get("auth", "basic") == "basic" else None
    async with httpx.AsyncClient(timeout=httpx.Timeout(TIMEOUT, connect=3.0), follow_redirects=True, headers=UA,
                                 auth=auth) as c:
        if cfg["kind"] == "lite":
            base = cfg["url"].rstrip("/")
            path = {"StopPointsDiscovery": "stoppoints-discovery", "StopMonitoring": "stop-monitoring"}[service]
            params = {"MonitoringRef": ref} if ref else {}
            if cfg.get("key") and cfg.get("auth") == "param":
                params["apiKey"] = cfg["key"]
            r = await c.get(f"{base}/{path}", params=params)
        else:
            r = await c.post(cfg["url"], content=soap_envelope("StopPointsDiscovery" if service == "StopPointsDiscovery"
                                                                  else "GetStopMonitoring", cfg["requestor"], ref),
                             headers={"Content-Type": "text/xml; charset=utf-8", "SOAPAction": ""})
    r.raise_for_status()
    return r.content


async def siri_points(net: str, cfg: dict, call: Optional[Callable] = None) -> list[dict]:
    """Les arrêts du flux SIRI (une fois par jour ; un échec est réessayé après 30 min)."""
    key = f"points:{net}"
    hit = _SIRI_CACHE.get(key)
    if hit and hit[0] > time.time():
        return hit[1]
    try:
        pts = parse_siri_stop_points(await (call or _siri_call)(cfg, "StopPointsDiscovery"))
        _SIRI_CACHE[key] = (time.time() + (DISCOVERY_TTL if pts else 1800), pts)
        return pts
    except Exception as e:  # noqa: BLE001
        logger.warning("SIRI %s : liste des arrêts indisponible (%s)", net, e)
        _note_fetch(net, False, error=f"SIRI arrêts : {type(e).__name__}")
        old = hit[1] if hit else []
        _SIRI_CACHE[key] = (time.time() + 1800, old)
        return old


async def siri_departures(net: str, meta: Mapping, station: Optional[dict], route: Optional[dict], groups: list[dict],
                          matches: Callable[[str, list], bool], call: Optional[Callable] = None) -> Optional[list[dict]]:
    """Passages en temps réel d'une station pour une ligne (SIRI StopMonitoring), rangés dans les sens connus.
    None si le flux n'est pas branché, sans clé, saturé, en panne, ou sans passage pour cette ligne."""
    cfg = siri_config(meta)
    if not cfg or not cfg["enabled"] or not station or not route:
        return None
    pts = await siri_points(net, cfg, call)
    refs = pick_refs(pts, station["name"], station["lat"], station["lon"], route.get("code", ""))
    if not refs:
        return None
    visits: list[dict] = []
    ok = False
    for ref in refs:
        key = f"sm:{net}:{ref}"
        hit = _SIRI_CACHE.get(key)
        if hit and hit[0] > time.time():
            visits += hit[1]
            ok = True
            continue
        if not _allow(net, cfg["rate"]):
            if hit:
                visits += hit[1]
            continue
        try:
            got = parse_siri_visits(await (call or _siri_call)(cfg, "StopMonitoring", ref))
            _SIRI_CACHE[key] = (time.time() + SIRI_TTL, got)
            _note_fetch(net, True, trips=len(got))
            visits += got
            ok = True
        except Exception as e:  # noqa: BLE001
            logger.warning("SIRI %s %s : %s", net, ref, e)
            _note_fetch(net, False, error=f"SIRI : {type(e).__name__}")
            if hit:
                visits += hit[1]
    if not ok and not visits:
        return None
    out, seen = [], set()
    for v in visits:
        if not line_matches(route.get("code", ""), v["line"], v["line_ref"]):
            continue
        gp = next((g for g in groups if matches(v["destination"], g["names"])), None)
        dest = gp["name"] if gp else v["destination"]
        k = (int(v["time"].timestamp()) // 30, dest)
        if k in seen:
            continue
        seen.add(k)
        out.append({"time": v["time"], "destination": dest, "direction_id": 0, "realtime": v["realtime"]})
    out.sort(key=lambda d: d["time"])
    return out[:12] or None


# ---------------------------------------------------------------------- couverture des 30 plus grandes villes
# INSEE, unités urbaines 2020, population municipale 2019, France métropolitaine (Pointe-à-Pitre, 26e en France
# entière, n'a pas de réseau dans l'appli). [rang, agglomération, habitants, modes du réseau principal, réseaux]
TOP30: list[tuple[int, str, int, list[str], list[str]]] = [
    (1, "Paris et Île-de-France", 10858852, ["metro", "rer", "tram", "bus"], ["idf"]),
    (2, "Lyon", 1685494, ["metro", "tram", "bus"], ["lyon"]),
    (3, "Marseille et Aix-en-Provence", 1614501, ["metro", "tram", "bus"], ["marseille", "aix"]),
    (4, "Lille", 1051609, ["metro", "tram", "bus"], ["lille"]),
    (5, "Toulouse", 1035280, ["metro", "tram", "bus"], ["toulouse"]),
    (6, "Bordeaux", 986879, ["tram", "bus"], ["bordeaux"]),
    (7, "Nice", 952329, ["tram", "bus"], ["nice"]),
    (8, "Nantes", 664335, ["tram", "bus"], ["nantes"]),
    (9, "Toulon", 586475, ["bus"], ["toulon"]),
    (10, "Douai et Lens", 504092, ["bus"], ["lens", "douai"]),
    (11, "Strasbourg", 478280, ["tram", "bus"], ["strasbourg"]),
    (12, "Rouen", 471893, ["metro", "bus"], ["rouen"]),
    (13, "Avignon", 458828, ["tram", "bus"], ["avignon"]),
    (14, "Montpellier", 458189, ["tram", "bus"], ["montpellier"]),
    (15, "Grenoble", 452864, ["tram", "bus"], ["grenoble"]),
    (16, "Saint-Étienne", 374318, ["tram", "bus"], ["saintetienne"]),
    (17, "Rennes", 364133, ["metro", "bus"], ["rennes"]),
    (18, "Tours", 361956, ["tram", "bus"], ["tours"]),
    (19, "Béthune", 355596, ["bus"], ["lens"]),
    (20, "Valenciennes", 334571, ["tram", "bus"], ["valenciennes"]),
    (21, "Metz", 288143, ["bus"], ["metz"]),
    (22, "Nancy", 286818, ["tram", "bus"], ["nancy"]),
    (23, "Orléans", 283961, ["tram", "bus"], ["orleans"]),
    (24, "Clermont-Ferrand", 274141, ["tram", "bus"], ["clermont"]),
    (25, "Bayonne", 257137, ["bus"], ["bayonne"]),
    (26, "Mulhouse", 247044, ["tram", "bus"], ["mulhouse"]),
    (27, "Dijon", 246987, ["tram", "bus"], ["dijon"]),
    (28, "Angers", 245093, ["tram", "bus"], ["angers"]),
    (29, "Le Havre", 233414, ["tram", "bus"], ["lehavre"]),
    (30, "Le Mans", 220948, ["tram", "bus"], ["lemans"]),
]
GOAL = 0.8
COUNTRY = {"milan": "IT", "monaco": "MC", "lausanne": "CH"}  # les autres réseaux de networks.json sont en France
_ORDER = {"live": 0, "soon": 1, "scheduled": 2}


def network_state(net: str, meta: Mapping, env: Mapping[str, str], probe: Mapping[str, dict],
                  now: Optional[float] = None) -> tuple[str, str]:
    """(« live » | « soon » | « scheduled », raison). Raisons de « soon » : « key » (clé à créer), « trial » (flux à
    l'essai, pas encore vu en service), « down » (le flux échoue à chaque essai depuis plus de 20 min)."""
    now = time.time() if now is None else now
    if net == "idf":  # PRIM (Île-de-France Mobilités) : clé gratuite PRIM_API_KEY
        return ("live", "") if (env.get("PRIM_API_KEY") or "").strip() else ("soon", "key")
    if meta.get("provider") == "ch":  # transport.opendata.ch : prévisions des CFF, sans clé
        return "live", ""
    srcs = rt_sources(meta.get("rt"), env)
    siri = siri_config(meta, env)
    live = meta.get("live")
    if not srcs and not siri and not live:
        return "scheduled", ""
    enabled = live == "hongkong" or any(s["enabled"] for s in srcs) or bool(siri and siri["enabled"]) or (
        live == "grandlyon" and bool(env.get("GRANDLYON_LOGIN")) and bool(env.get("GRANDLYON_PASSWORD")))
    if not enabled:
        return "soon", "key"
    p = probe.get(net) or {}
    if meta.get("rt_trial") and not (p.get("live_at") and now - p["live_at"] < TRIAL_DAYS * 86400):
        return "soon", "trial"
    since, fail = p.get("fail_since"), p.get("fail_at")
    if since and fail and fail - since >= 1200 and not (p.get("live_at") and now - p["live_at"] < 3600):
        return "soon", "down"
    return "live", ""


def coverage(networks: Mapping[str, Mapping], env: Optional[Mapping[str, str]] = None,
             probe: Optional[Mapping[str, dict]] = None, now: Optional[float] = None,
             down: Iterable[str] = ()) -> dict:
    """Où les minutes sont en direct : les 30 plus grandes agglomérations, puis les autres réseaux. `down` : réseaux dont
    la source refuse la clé en ce moment (PRIM qui répond « jeton refusé »)."""
    env = os.environ if env is None else env
    probe = PROBE if probe is None else probe
    now = time.time() if now is None else now
    states = {k: network_state(k, v, env, probe, now) for k, v in networks.items()}
    for k in down:
        if states.get(k, ("", ""))[0] == "live":
            states[k] = ("soon", "down")

    def label(k):
        return (networks.get(k) or {}).get("label", k)

    cities = []
    used: set[str] = set()
    for rank, name, pop, modes, nets in TOP30:
        avail = [n for n in nets if n in networks]
        used.update(avail)
        best = min((states[n] for n in avail), key=lambda s: _ORDER[s[0]]) if avail else ("scheduled", "")
        cities.append({"rank": rank, "name": name, "population": pop, "modes": modes, "state": best[0], "reason": best[1],
                       "networks": [{"id": n, "label": label(n), "state": states[n][0], "reason": states[n][1]} for n in avail]})
    count = {s: sum(c["state"] == s for c in cities) for s in _ORDER}
    others = [{"id": k, "label": label(k), "country": (networks.get(k) or {}).get("country") or COUNTRY.get(k, "FR"), "state": states[k][0], "reason": states[k][1]}
              for k in networks if k not in used]
    # ordre alphabétique sans tenir compte des accents (« Épinal » avec les E, « Béziers » avant « Bourges »)
    others.sort(key=lambda o: (o["country"] != "FR", _ORDER[o["state"]], norm(o["label"].split(" · ")[0])))
    keys = sorted({v for k, m in networks.items() for v in _key_envs(m)} | ({"PRIM_API_KEY"} if "idf" in networks else set()))
    return {
        "total": len(cities), "live": count["live"], "soon": count["soon"], "scheduled": count["scheduled"],
        "goal": GOAL, "goal_count": int(round(GOAL * len(cities))), "reached": count["live"] >= round(GOAL * len(cities)),
        "cities": cities,
        "others": {"total": len(others), "live": sum(o["state"] == "live" for o in others),
                   "france": sum(o["country"] == "FR" for o in others), "networks": others},
        "keys": [{"env": k, "set": bool((env.get(k) or "").strip())} for k in keys],
        "source": "INSEE, unités urbaines 2020 (population 2019)",
        "checked_at": datetime.fromtimestamp(now, timezone.utc).isoformat(),
    }


def _key_envs(meta: Mapping) -> list[str]:
    out = [s["key_env"] for s in rt_sources(meta.get("rt"), {}) if s.get("key_env")]
    s = meta.get("siri")
    if isinstance(s, dict) and s.get("key_env"):
        out.append(s["key_env"])
    if meta.get("live") == "grandlyon":
        out += ["GRANDLYON_LOGIN", "GRANDLYON_PASSWORD"]
    return out
