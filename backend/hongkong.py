"""V14 lot 10 (VILLE-02) : le direct de Hong Kong — MTR (métro), tram du nord-ouest, KMB et Citybus (data.gov.hk, sans clé).

Hong Kong n'a pas de flux unique : on demande les prochains passages d'une station (métro : d'une station et d'une ligne).
Chaque réponse est gardée 15 s ; jusqu'à 90 s, elle sert tout de suite pendant qu'une nouvelle arrive derrière ; la
toute première fois, on attend 1,2 s au plus. Une seule demande à la fois par arrêt, connexions gardées ouvertes (Hong
Kong est loin : rouvrir une connexion coûte trois allers-retours).

Jamais d'heure inventée : sans réponse, `live` rend None et l'appli dit « pas de direct ».

La lecture des réponses (parse_*) est pure : testée hors ligne dans tests/test_v14_hongkong.py. Le relevé des premiers et
derniers trains (VILLE-05 : Hong Kong ne les publie pas) est tout en bas.
"""
from __future__ import annotations

import asyncio
import json
import logging
import re
import time
from collections import OrderedDict
from datetime import datetime, timedelta
from typing import Optional
from zoneinfo import ZoneInfo

logger = logging.getLogger("hongkong")
HK = ZoneInfo("Asia/Hong_Kong")
MTR_URL = "https://rt.data.gov.hk/v1/transport/mtr/getSchedule.php?line={line}&sta={sta}&lang=en"
LR_URL = "https://rt.data.gov.hk/v1/transport/mtr/lrt/getSchedule?station_id={sta}"
KMB_URL = "https://data.etabus.gov.hk/v1/transport/kmb/stop-eta/{sta}"
CTB_URL = "https://rt.data.gov.hk/v1/transport/batch/stop-eta/CTB/{sta}?lang=en"
FRESH, STALE, FIRST_WAIT = 15, 90, 1.2
RETRY = (0.5, 0.9, 1.4, 2.0, 2.6)
MTR_LINES = ("AEL", "TCL", "TML", "TKL", "EAL", "SIL", "TWL", "ISL", "KTL", "DRL")


# ---------------------------------------------------------------------- lecture (pure)
def _hk(t: str) -> Optional[datetime]:
    """« 2026-12-23 08:36:11 » (heure de Hong Kong) ou « 2026-12-23T08:41:10+08:00 »."""
    try:
        d = datetime.fromisoformat(t)
    except (TypeError, ValueError):
        return None
    return d if d.tzinfo else d.replace(tzinfo=HK)


def parse_mtr(data: dict, line: str, sta: str) -> dict:
    """{"deps": [{time, dest (code), dir, platform, realtime}], "delay": bool, "alert": texte ou None}."""
    out = {"deps": [], "delay": str(data.get("isdelay") or "N").upper() == "Y", "alert": None}
    if str(data.get("status")) == "0":  # service modifié : la MTR ne donne plus les trains, mais une phrase
        msg = re.sub(r"\s+", " ", str(data.get("message") or "")).strip()
        out["alert"] = msg or None
        return out
    d = (data.get("data") or {}).get(f"{line}-{sta}") or {}
    for way, k in (("UP", 0), ("DOWN", 1)):
        for x in d.get(way) or []:
            t = _hk(x.get("time"))
            if t is None or str(x.get("valid") or "Y").upper() != "Y" or not x.get("dest"):
                continue
            # EAL : « RAC », le train passe par le champ de courses
            out["deps"].append({"time": t, "dest": x["dest"], "dir": k, "platform": str(x.get("plat") or ""), "realtime": True})
    out["deps"].sort(key=lambda x: x["time"])
    return out


def parse_lrt(data: dict, now: datetime) -> dict:
    """Le tram : des minutes (« 4 mins », « Arriving », « - »), pas des heures."""
    out = {"deps": [], "delay": False, "alert": None}
    if str(data.get("status", 1)) == "0":
        return out
    at = _hk(str(data.get("system_time") or "")) or now
    if abs((at - now).total_seconds()) > 600:
        at = now
    for p in data.get("platform_list") or []:
        for r in p.get("route_list") or []:
            if str(r.get("stop") or 0) == "1":  # ne circule plus
                continue
            s = str(r.get("time_en") or "").strip().lower()
            m = re.match(r"(\d+)\s*min", s)
            if m:
                n = int(m.group(1))
            elif s in ("arriving", "departing", "-"):
                n = 0
            else:
                continue
            out["deps"].append({"time": at + timedelta(minutes=n), "route": str(r.get("route_no") or ""), "dest": str(r.get("dest_en") or ""),
                                "dir": None, "platform": str(p.get("platform_id") or ""), "realtime": True})
    out["deps"].sort(key=lambda x: x["time"])
    return out


def parse_bus(data: dict, co: str) -> dict:
    """KMB (« dest_en ») et Citybus (« dest »). KMB répète le même bus sous chacune de ses variantes : une seule fois."""
    out = {"deps": [], "delay": False, "alert": None}
    seen = set()
    for x in data.get("data") or []:
        t = _hk(x.get("eta"))
        if t is None or (x.get("co") and x["co"] != co):
            continue
        k = (x.get("route"), x.get("dir"), x["eta"])
        if k in seen:
            continue
        seen.add(k)
        note = str(x.get("rmk_en") or x.get("rmk") or "")
        out["deps"].append({"time": t, "route": str(x.get("route") or ""), "dest": str(x.get("dest_en") or x.get("dest") or ""),
                            "dir": 0 if str(x.get("dir") or "O")[:1] == "O" else 1, "platform": "",
                            "realtime": "schedul" not in note.lower()})  # « Scheduled Bus » : une heure prévue, dite prévue
    out["deps"].sort(key=lambda x: x["time"])
    return out


def _n(s: str) -> str:
    return re.sub(r"[^a-z0-9]", "", (s or "").lower())


def fit(dep: dict, groups: list[dict], flip: bool = False) -> Optional[dict]:
    """Le sens de la fiche où ranger ce passage : son terminus exact s'il est connu, sinon le sens donné par la source."""
    d = _n(dep["dest"])
    for g in groups:
        for nm in g["names"]:
            if _n(nm) == d:
                return {**g, "hit": nm}
    for g in groups:
        for nm in g["names"]:
            a = _n(nm)
            if len(d) > 5 and len(a) > 5 and (a.startswith(d) or d.startswith(a)):
                return {**g, "hit": nm}
    if dep.get("dir") is None:
        return {**groups[0], "hit": groups[0]["name"]} if len(groups) == 1 else None
    k = dep["dir"] ^ (1 if flip else 0)
    g = next((g for g in groups if g.get("dir") == k), None) or (groups[k] if k < len(groups) else groups[0] if groups else None)
    return {**g, "hit": g["name"]} if g else None


# ---------------------------------------------------------------------- demandes, gardées et partagées
_GOT: "OrderedDict[str, dict]" = OrderedDict()  # adresse → {"at", "data", "task", "fail"}
_CLIENT: dict = {"c": None}
_GATE: dict = {"s": None, "loop": None}
STATS = {"asked": 0, "failed": 0, "ms": [], "ok_at": None, "error": None}


async def _get(url: str) -> dict:
    import httpx  # le serveur l'a toujours ; les tests hors ligne n'en ont pas besoin
    if _CLIENT["c"] is None:
        _CLIENT["c"] = httpx.AsyncClient(timeout=httpx.Timeout(6, connect=4), follow_redirects=True, http2=False,
                                         limits=httpx.Limits(max_connections=24, max_keepalive_connections=16, keepalive_expiry=120),
                                         headers={"User-Agent": "OptiGo/14 (+https://optigoing.fr)"})
    r = await _CLIENT["c"].get(url)
    for pause in RETRY:  # « trop de demandes » (429) : la source se libère en quelques secondes ; pendant ce temps l'appli dit
        if r.status_code != 429:  # que le direct arrive et redemande, au lieu de « pas de direct »
            break
        STATS["busy"] = STATS.get("busy", 0) + 1
        await asyncio.sleep(pause)
        r = await _CLIENT["c"].get(url)
    r.raise_for_status()
    return r.json()


async def _refresh(url: str, fetch) -> None:
    e = _GOT.setdefault(url, {"at": 0.0, "data": None, "task": None, "fail": 0.0})
    loop = asyncio.get_running_loop()
    if _GATE["loop"] is not loop:
        _GATE.update(s=asyncio.Semaphore(16), loop=loop)
    async with _GATE["s"]:
        t0 = time.time()
        STATS["asked"] += 1
        try:
            e["data"] = await fetch(url)
            e["at"], e["fail"] = time.time(), 0.0
            STATS.update(ok_at=e["at"], error=None)
            STATS["ms"] = (STATS["ms"] + [round((time.time() - t0) * 1000)])[-200:]
        except Exception as ex:  # noqa: BLE001 — une panne : l'ancienne réponse sert encore un peu, puis « pas de direct »
            e["fail"] = time.time()
            STATS["failed"] += 1
            STATS["error"] = f"{type(ex).__name__} {str(ex)[:80]}"
            logger.info("Hong Kong %s : %s", url.split("/v1/")[-1][:60], STATS["error"])
    while len(_GOT) > 1500:
        _GOT.popitem(last=False)


async def ask(url: str, fetch=None, wait: float = FIRST_WAIT) -> tuple[Optional[dict], bool]:
    """(réponse, encore en route ?)."""
    fetch = fetch or _get
    e = _GOT.setdefault(url, {"at": 0.0, "data": None, "task": None, "fail": 0.0})
    _GOT.move_to_end(url)
    age = time.time() - e["at"]
    if e["data"] is not None and age < FRESH:
        return e["data"], False
    t = e["task"]
    if (t is None or t.done()) and time.time() - e["fail"] > 3:
        t = e["task"] = asyncio.ensure_future(_refresh(url, fetch))
    if e["data"] is not None and age < STALE:
        return e["data"], False
    if t is None or t.done():
        return None, False
    try:
        await asyncio.wait_for(asyncio.shield(t), wait)
    except asyncio.TimeoutError:
        return None, True
    return (e["data"], False) if time.time() - e["at"] < STALE else (None, False)


def urls_of(children: list[str], rid: str) -> list[tuple[str, str, str]]:
    """Les demandes à faire pour une ligne à une station : [(source, adresse, arrêt)]."""
    kind, code = rid.split(":", 1)
    out = []
    for c in children:
        co, s = c.split(":", 1)
        if kind == "MTR" and co == "MTR":
            out.append(("MTR", MTR_URL.format(line=code, sta=s), s))
        elif kind == "LR" and co == "LR":
            out.append(("LR", LR_URL.format(sta=s), s))
        elif co in ("KMB", "CTB") and co in kind.split("+"):
            out.append((co, (KMB_URL if co == "KMB" else CTB_URL).format(sta=s), s))
    return out


async def live(st: dict, route: dict, groups: list[dict], serves, name_of, now: datetime, flips=frozenset(), fetch=None) -> dict:
    """Les prochains passages d'une ligne à une station : {"deps": [...] ou None (pas de direct), "pending", "delay", "alert"}.
    `serves(quai)` : la ligne s'y arrête ; `name_of(code)` : le nom d'une station du métro."""
    kind, code = route["id"].split(":", 1)
    todo = urls_of([c for c in st["children"] if serves(c)], route["id"])
    got = await asyncio.gather(*[ask(u, fetch) for _, u, _ in todo])
    out = {"deps": None, "pending": False, "delay": False, "alert": None}
    seen = set()
    for (src, _, sta), (data, pending) in zip(todo, got):
        out["pending"] = out["pending"] or pending
        if data is None:
            continue
        try:
            r = parse_mtr(data, code, sta) if src == "MTR" else parse_lrt(data, now) if src == "LR" else parse_bus(data, src)
        except Exception as e:  # noqa: BLE001 — réponse illisible : comme si elle n'était pas venue
            logger.warning("Hong Kong %s %s illisible : %s", src, sta, e)
            continue
        out["delay"] = out["delay"] or r["delay"]
        out["alert"] = out["alert"] or r["alert"]
        out["deps"] = out["deps"] if out["deps"] is not None else []
        for d in r["deps"]:
            if src != "MTR" and d["route"] != route["code"]:
                continue
            if src == "MTR":
                d["dest"] = name_of(d["dest"]) or d["dest"]
            g = fit(d, groups, flip=src == "CTB" and "+" in kind and code in flips) if groups else {"hit": d["dest"], "dir": d["dir"]}
            if g is None:
                g = {"hit": d["dest"], "dir": d["dir"]}
            k = (int(d["time"].timestamp()) // 60, _n(g["hit"]), d["platform"])
            if k in seen and src != "MTR":  # le même tram annoncé deux fois
                continue
            seen.add(k)
            out["deps"].append({"time": d["time"].astimezone(HK), "destination": g["hit"], "direction_id": g.get("dir") or 0,
                                "realtime": d["realtime"], "platform": d["platform"]})
    if out["deps"]:
        out["deps"].sort(key=lambda x: x["time"])
    return out


# ---------------------------------------------------------------------- la fiche d'un bus (VILLE-05)
def _hm(m: int) -> str:
    return f"{m // 60 % 24}:{m % 60:02d}"


def every(rows: list, a: int, b: int) -> Optional[list]:
    """[min, max] minutes entre deux départs dans la tranche a–b (minutes de la journée) ; None s'il n'y en a pas assez."""
    ts = sorted({t for x, y, step in rows for t in (range(x * 60, y * 60 + 1, step) if step else [x * 60])})
    ts = [t for t in ts if a * 60 <= t <= b * 60]
    gaps = sorted(round((q - p) / 60) for p, q in zip(ts, ts[1:]) if q > p)
    if len(gaps) < 2:
        return None
    lo, hi = gaps[len(gaps) // 10], gaps[(len(gaps) * 9) // 10]  # sans le trou ou le doublon isolé
    return [max(1, lo), max(1, hi)]


def day_card(rows: list, week: bool) -> dict:
    """Premier et dernier départs, et la fréquence : heure de pointe (7–9 h 30, 17–19 h 30, en semaine) et le reste."""
    first = min(r[0] for r in rows)
    last = max(r[1] for r in rows)
    peak = None
    if week:
        p = [x for x in (every(rows, 420, 570), every(rows, 1020, 1170)) if x]
        peak = [min(x[0] for x in p), max(x[1] for x in p)] if p else None
    rest = every(rows, 600, 960) if week else every(rows, 480, 1200)
    n = len({t for x, y, step in rows for t in (range(x * 60, y * 60 + 1, step) if step else [x * 60])})
    return {"first": _hm(first), "last": _hm(last), "peak": peak, "rest": rest, "count": n}


def bus_card(times: dict, rid: str, names: list[str], day: str) -> Optional[dict]:
    """La fiche d'une ligne de bus dans un sens : les départs du terminus publiés par le Transport Department."""
    tab = times.get(rid) or {}
    want = {_n(x) for x in names}
    mine = [v for k, v in tab.items() if not want or _n(k.split("|", 1)[1]) in want] or []
    main_ = next((v for v in mine if str(v.get("st")) == "1" and v["days"].get(day)), None) or next((v for v in mine if v["days"].get(day)), None)
    if not mine:
        return None
    if main_ is None:
        return {"none": True, "from": mine[0].get("from")}
    return {"from": main_["from"], **day_card(main_["days"][day], day == "week")}


# ---------------------------------------------------------------------- le relevé du métro et du tram (VILLE-05)
# La MTR ne publie ni premier, ni dernier train, ni fréquence : le serveur les relève lui-même. Toutes les 5 min autour de
# l'ouverture et de la fermeture (0 h à 2 h, 5 h à 7 h), toutes les 20 min dans la journée, il lit chaque station et note par
# jour, ligne, station et terminus : le premier train vu, le dernier, et les écarts entre trains. La fiche ne montre un
# chiffre qu'après assez de jours (DAYS_MIN) ; avant : « Bientôt ».
KEEP_DAYS, DAYS_MIN = 14, 3


def service_day(t: datetime) -> str:
    """La journée de service : jusqu'à 3 h du matin, c'est encore la veille."""
    return (t.astimezone(HK) - timedelta(hours=3)).date().isoformat()


def day_type(day: str) -> str:
    wd = datetime.fromisoformat(day).weekday()
    return "week" if wd < 5 else "sat" if wd == 5 else "sun"


def observe(deps: list[dict], now: datetime) -> dict:
    """Ce qu'une lecture apprend : {(jour, terminus): {"first", "last" (minutes, au-delà de 24 h après minuit), "gaps": {heure: [min]}}}."""
    by: dict = {}
    for d in deps:
        if d["time"] < now - timedelta(minutes=2) or d["time"] > now + timedelta(hours=2):
            continue
        t = d["time"].astimezone(HK)
        day = service_day(t)
        m = int((t - datetime.fromisoformat(day).replace(tzinfo=HK)).total_seconds() // 60)
        by.setdefault((day, d["destination"]), []).append(m)
    out = {}
    for k, ms in by.items():
        ms.sort()
        gaps: dict = {}
        for a, b in zip(ms, ms[1:]):
            if 0 < b - a <= 60:
                gaps.setdefault(str(a // 60), []).append(b - a)
        out[k] = {"first": ms[0], "last": ms[-1], "gaps": gaps}
    return out


def ops_of(obs: dict, at: int) -> dict:
    """L'écriture en base : le plus tôt, le plus tard, et les écarts ajoutés (somme, nombre, plus petit, plus grand par heure)."""
    ops: dict = {"$min": {"first": obs["first"]}, "$max": {"last": obs["last"]}, "$inc": {"reads": 1}, "$push": {}}
    if at < 420:
        ops["$inc"]["dawn"] = 1   # lu avant 7 h : le premier train de ce jour est fiable
    if at > 1380:
        ops["$inc"]["night"] = 1  # lu après 23 h : le dernier aussi
    for h, g in obs["gaps"].items():
        ops["$push"][f"gaps.{h}"] = {"$each": g[:6], "$slice": -24}
    if not ops["$push"]:
        ops.pop("$push")
    return ops


def _mid(v: list) -> float:
    v = sorted(v)
    return v[len(v) // 2]


def rail_card(docs: list[dict], day: str) -> dict:
    """La fiche d'un sens du métro d'après les relevés. « soon » tant qu'il n'y a pas assez de jours."""
    mine = [d for d in docs if day_type(d["day"]) == day]
    need = DAYS_MIN if day == "week" else 1
    dawn = [d for d in mine if d.get("dawn")]
    night = [d for d in mine if d.get("night")]
    out: dict = {"days": len({d["day"] for d in docs}), "soon": True, "first": None, "last": None, "peak": None, "rest": None}
    if len({d["day"] for d in dawn}) >= need:
        out["first"] = _hm(int(_mid([d["first"] for d in dawn])))
    if len({d["day"] for d in night}) >= need:
        out["last"] = _hm(int(_mid([d["last"] for d in night])))

    def span(hours) -> Optional[list]:
        g = sorted(x for d in mine for h in hours for x in (d.get("gaps") or {}).get(str(h), []))
        if len({d["day"] for d in mine}) < need or len(g) < 12:
            return None
        return [int(g[len(g) // 5]), int(g[(len(g) * 4) // 5])]
    if day == "week":
        out["peak"] = span((7, 8, 17, 18))
        out["rest"] = span((10, 11, 12, 13, 14, 15))
    else:
        out["rest"] = span(range(8, 20))
    out["soon"] = not (out["first"] and out["last"] and out["rest"])
    return out
