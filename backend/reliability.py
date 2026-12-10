"""V13 (point 32, « L'heure de partir ») : la ponctualité réelle de chaque ligne, mesurée par notre serveur.

À chaque lecture des prochains passages d'un arrêt (PRIM), on note pour l'heure en cours :
  - le retard des trains qui partent maintenant (heure réelle − heure prévue), quand le transporteur donne l'heure prévue
    (RER, Transilien, trains, beaucoup de bus) ;
  - le plus grand écart entre deux trains et l'écart moyen (le métro ne donne souvent que l'heure réelle : un train qui
    manque se voit à l'écart qui double).
Un document par arrêt, ligne, jour et heure (collection « punctuality », gardée 60 jours). Pour un jour, « le retard »
est le plus grand retard noté, sinon l'attente en plus (le plus grand écart moins l'écart moyen de ce jour-là).

Ce qu'on en tire pour un trajet (marge, « sûr » ou « juste ») est calculé ici, sans base ni réseau : testé hors ligne
(tests/test_reliability.py). Rien n'est inventé : moins de MIN_DAYS jours relevés, pas de verdict (« on apprend encore »).
"""
from __future__ import annotations

import math
from datetime import datetime, timedelta
from typing import Any, Iterable, Optional

KEEP_DAYS = 60
MIN_DAYS = 5          # en dessous : pas de « sûr » ni de « juste »
WINDOW_DAYS = 20      # les 20 derniers jours de même sorte (semaine, ou week-end)
NOW_SPAN = (-30, 90)  # un passage « part maintenant » : de 30 s avant à 90 s après la lecture
GAP_SPAN = 30 * 60    # les écarts entre trains : sur la demi-heure qui vient


def doc_id(station: str, line: str, day: str, hour: int) -> str:
    return f"{station}|{line}|{day}|{hour:02d}"


def observe(deps: Iterable[dict], now: datetime) -> Optional[dict]:
    """Ce qu'une lecture des passages apprend : {"delay": minutes ou None, "max_gap", "gap_sum", "gap_n"} (None : rien).
    `deps` : [{"time": datetime, "realtime": bool, "aimed": datetime | None}], triés ou non."""
    live = sorted((d for d in deps if d.get("realtime") and d.get("time")), key=lambda d: d["time"])
    if not live:
        return None
    delay = None
    for d in live:
        dt = (d["time"] - now).total_seconds()
        if NOW_SPAN[0] <= dt <= NOW_SPAN[1] and d.get("aimed"):
            late = max(0.0, (d["time"] - d["aimed"]).total_seconds() / 60)
            delay = late if delay is None else max(delay, late)
    times = [d["time"] for d in live if -60 <= (d["time"] - now).total_seconds() <= GAP_SPAN]
    gaps = [(b - a).total_seconds() / 60 for a, b in zip(times, times[1:]) if (b - a).total_seconds() > 20]
    if delay is None and not gaps:
        return None
    return {"delay": None if delay is None else round(delay, 1), "max_gap": round(max(gaps), 1) if gaps else None,
            "gap_sum": round(sum(gaps), 1), "gap_n": len(gaps)}


def update_ops(station: str, line: str, now: datetime, obs: dict) -> tuple[str, dict]:
    """L'écriture Mongo (upsert) d'une observation : maximums et sommes du jour, pour l'heure de `now` (heure locale)."""
    day = now.strftime("%Y-%m-%d")
    _id = doc_id(station, line, day, now.hour)
    mx: dict[str, float] = {}
    if obs.get("delay") is not None:
        mx["max_delay"] = obs["delay"]
    if obs.get("max_gap") is not None:
        mx["max_gap"] = obs["max_gap"]
    ops: dict[str, Any] = {"$inc": {"n": 1, "gap_sum": obs.get("gap_sum") or 0, "gap_n": obs.get("gap_n") or 0},
                           "$setOnInsert": {"station": station, "line": line, "day": day, "hour": now.hour,
                                            "wk": now.weekday(), "at": now}}
    if mx:
        ops["$max"] = mx
    return _id, ops


def day_late(doc: dict) -> Optional[float]:
    """Le retard d'un jour, en minutes : le plus grand retard noté ; sinon l'attente en plus (écart max − écart moyen)."""
    if doc.get("max_delay") is not None:
        return float(doc["max_delay"])
    n, s, g = doc.get("gap_n") or 0, doc.get("gap_sum") or 0, doc.get("max_gap")
    if n and g is not None:
        return max(0.0, float(g) - s / n)
    return None


def _rank(vals: list[float], q: float) -> float:
    """Le quantile q par le rang le plus proche (p90 de 10 jours : le 9e)."""
    v = sorted(vals)
    k = max(0, min(len(v) - 1, math.ceil(q * len(v)) - 1))
    return v[k]


def weekend(d: datetime) -> bool:
    return d.weekday() >= 5


def summarize(docs: Iterable[dict], hour: int, when: datetime) -> dict:
    """Les jours de même sorte que `when` (semaine ou week-end), à l'heure `hour` (et l'heure d'à côté si rien),
    sur les WINDOW_DAYS derniers : {"days", "series": [(jour, retard)], "p90", "p75"} (p90/p75 None si moins de MIN_DAYS)."""
    we = weekend(when)
    today = when.strftime("%Y-%m-%d")
    by_day: dict[str, float] = {}
    best: dict[str, int] = {}
    for d in docs:
        if (d.get("wk", 0) >= 5) != we or d.get("day", "") >= today:
            continue
        h = d.get("hour")
        if h is None or abs(h - hour) > 1:
            continue
        late = day_late(d)
        if late is None:
            continue
        dist = abs(h - hour)
        day = d["day"]
        if day not in by_day or dist < best[day] or (dist == best[day] and late > by_day[day]):
            by_day[day], best[day] = late, dist
    days = sorted(by_day)[-WINDOW_DAYS:]
    series = [(day, round(by_day[day], 1)) for day in days]
    vals = [x for _, x in series]
    enough = len(vals) >= MIN_DAYS
    return {"days": len(vals), "series": series, "p90": round(_rank(vals, .9), 1) if enough else None,
            "p75": round(_rank(vals, .75), 1) if enough else None}


def moment(hour: int) -> str:
    return "matin" if 5 <= hour < 12 else ("après-midi" if 12 <= hour < 18 else "soir")


def _ratio(rate: float) -> tuple[int, int]:
    """Une fréquence en mots simples : 0,26 → (1, 4) ; 0,5 → (1, 2) ; 0,66 → (2, 3)."""
    for a, b in ((1, 10), (1, 5), (1, 4), (1, 3), (1, 2), (2, 3), (3, 4)):
        if rate <= a / b + 0.04:
            return a, b
    return 9, 10


def trip_verdict(journey: dict, stats: list[dict], deadline_ts: Optional[int] = None) -> dict:
    """Le verdict d'un trajet. `stats` : le résumé (summarize) de chaque trajet en transport, dans l'ordre des legs.
    Retour : {"verdict": "sur" | "juste" | None, "margin": minutes | None, "safe_by_ts", "days", "series", "transfer": {…} | None}
    - marge : le plus grand p90 des lignes du trajet (2 min au moins) ;
    - avec une heure limite : « sûr » si l'arrivée + la marge tient avant ; sinon « juste » ;
    - sans heure limite : « juste » si une correspondance est ratée 15 % des jours ou plus, ou si la marge dépasse
      10 min ; sinon « sûr » ;
    - moins de MIN_DAYS jours sur une ligne : pas de verdict."""
    rides = [l for l in journey.get("legs", []) if l.get("kind") == "ride"]
    out: dict[str, Any] = {"verdict": None, "margin": None, "safe_by_ts": None, "days": 0, "series": [], "transfer": None}
    if not rides or len(stats) != len(rides):
        return out
    out["days"] = min(s["days"] for s in stats)
    out["series"] = stats[0]["series"]
    if any(s["p90"] is None for s in stats):
        return out
    margin = max(2, math.ceil(max(s["p90"] for s in stats)))
    arr = journey.get("arr_ts") or rides[-1].get("arr_ts")
    out["margin"] = margin
    if arr:
        out["safe_by_ts"] = int(arr) + margin * 60
    # les correspondances : l'attente prévue au changement contre les retards du trajet d'avant, jour par jour
    legs = journey.get("legs", [])
    for i in range(len(rides) - 1):
        a, b = rides[i], rides[i + 1]
        if not a.get("arr_ts") or not b.get("dep_ts"):
            continue
        ia, ib = legs.index(a), legs.index(b)
        walk = sum(l.get("minutes", 0) for l in legs[ia + 1:ib] if l.get("kind") == "walk")
        slack = (b["dep_ts"] - a["arr_ts"]) / 60 - walk
        lates = [x for _, x in stats[i]["series"]]
        if not lates:
            continue
        missed = sum(1 for x in lates if x > slack)
        rate = missed / len(lates)
        if rate >= 0.15 and (out["transfer"] is None or rate > out["transfer"]["rate"]):
            k, n = _ratio(rate)
            out["transfer"] = {"at": b.get("from", ""), "rate": round(rate, 2), "k": k, "n": n, "slack": round(slack, 1)}
    if deadline_ts:
        ok = out["safe_by_ts"] is not None and out["safe_by_ts"] <= deadline_ts and out["transfer"] is None
        out["verdict"] = "sur" if ok else "juste"
    else:
        out["verdict"] = "juste" if (out["transfer"] is not None or margin > 10) else "sur"
    return out


def first_ride_hour(journey: dict, tz) -> Optional[int]:
    for l in journey.get("legs", []):
        if l.get("kind") == "ride" and l.get("dep_ts"):
            return datetime.fromtimestamp(l["dep_ts"], tz).hour
    return None


def keys_of(journey: dict) -> list[Optional[tuple[str, str]]]:
    """(arrêt, ligne) de chaque trajet en transport (None : inconnu, ligne hors Île-de-France)."""
    out = []
    for l in journey.get("legs", []):
        if l.get("kind") == "ride":
            r = l.get("rel") or {}
            out.append((r["station"], r["line"]) if r.get("station") and r.get("line") else None)
    return out


def since(now: datetime) -> str:
    """Le premier jour à lire : tout ce qu'on garde (KEEP_DAYS), pour avoir assez de week-ends."""
    return (now - timedelta(days=KEEP_DAYS)).strftime("%Y-%m-%d")


def short_id(x: str) -> str:
    """« stop_area:IDFM:71370 » → « 71370 », « line:IDFM:C01382 » → « C01382 » : la même clé pour les passages lus
    et pour les trajets du calculateur."""
    return (x or "").split(":")[-1]
