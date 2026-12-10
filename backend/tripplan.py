"""V13 (point 32, « L'heure de partir ») : le réveil de trajet. Pur, testé hors ligne (tests/test_tripplan.py).

Un réveil peut porter un trajet : « arriver à Travail à 9:00, prêt en 45 min ». Le matin (et dès 4 h 30), le serveur
demande au calculateur les trajets qui arrivent avant 9:00, chacun avec sa marge relevée (reliability.py), et en tire
le plan du jour :
  - le trajet : le départ le plus tardif dont l'arrivée sûre tient avant l'heure ; sinon le plus tardif qui arrive à
    l'heure (« juste ») ; sinon le premier qui arrive ;
  - le réveil : départ − préparation. Jamais plus tard que l'heure réglée ; plus tôt de `max_advance` minutes au plus ;
    s'il avance de 3 min ou plus, c'est un « réveil avancé », avec sa raison (la ligne perturbée d'habitude, sinon
    « Trajet plus long ce matin »).
"""
from __future__ import annotations

from datetime import datetime, timedelta
from typing import Any, Optional

DEFAULT_MARGIN = 5     # minutes, tant que la ligne n'a pas assez de relevés
ADVANCED_FROM = 3      # un réveil plus tôt de 3 min ou plus est « avancé »
START_HOUR = 4.5       # le plan du jour se calcule à partir de 4 h 30
REFRESH_MIN = 15       # recalculé au plus toutes les 15 min


def safe_by(j: dict) -> int:
    s = (j.get("safe") or {}).get("safe_by_ts")
    arr = j.get("arr_ts") or j.get("dep_ts", 0) + int(j.get("minutes", 0)) * 60
    return int(s) if s else int(arr) + DEFAULT_MARGIN * 60


def choose(journeys: list[dict], deadline_ts: int) -> Optional[dict]:
    """Le trajet du jour (voir l'en-tête)."""
    js = [j for j in journeys if j.get("dep_ts")]
    if not js:
        return None
    arr = lambda j: j.get("arr_ts") or j["dep_ts"] + int(j.get("minutes", 0)) * 60  # noqa: E731
    sure = [j for j in js if safe_by(j) <= deadline_ts]
    if sure:
        return max(sure, key=lambda j: j["dep_ts"])
    on_time = [j for j in js if arr(j) <= deadline_ts]
    if on_time:
        return max(on_time, key=lambda j: j["dep_ts"])
    return min(js, key=arr)


def lines_of(j: dict) -> list[dict]:
    return [l["line"] for l in j.get("legs", []) if l.get("kind") == "ride" and l.get("line")]


def lines_text(j: dict) -> str:
    """« la 2 puis la 6 » · « la 12 » · « le RER B » (pour l'objet et la notification)."""
    def one(l):
        code, mode = l.get("code", ""), l.get("mode", "")
        return f"le RER {code}" if mode == "rer" else (f"le bus {code}" if mode == "bus" else (f"le tram {code}" if mode == "tram" else f"la {code}"))
    ls = [one(l) for l in lines_of(j)]
    return " puis ".join(ls[:3])


def disruption_of(j: dict) -> Optional[tuple[str, str]]:
    """(code de ligne, texte) de la première ligne perturbée du trajet."""
    for l in j.get("legs", []):
        if l.get("kind") == "ride" and l.get("disruption"):
            return l["line"].get("code", ""), str(l["disruption"])
    return None


def following(journeys: list[dict], chosen: Optional[dict]) -> Optional[dict]:
    """Le trajet d'après par les mêmes lignes (« sinon 8:19 »), s'il y en a un."""
    if not chosen:
        return None
    sig = lambda j: ">".join(l["code"] for l in lines_of(j))  # noqa: E731
    later = [j for j in journeys if j.get("dep_ts", 0) > chosen["dep_ts"] and sig(j) == sig(chosen)]
    return min(later, key=lambda j: j["dep_ts"]) if later else None


def plan(trip: dict, journey: Optional[dict], base_ring: datetime, now: datetime, usual: Optional[dict] = None,
         after: Optional[dict] = None, deadline_ts: Optional[int] = None) -> Optional[dict]:
    """Le plan du jour, ou None (aucun trajet). `trip` : {prep, max_advance, arrive_by, to_name}. `usual` : le trajet
    d'habitude (le plan d'un jour normal), pour dire quelle ligne a changé."""
    if not journey:
        return None
    tz = base_ring.tzinfo
    dep = datetime.fromtimestamp(journey["dep_ts"], tz)
    prep = int(trip.get("prep", 45))
    want = dep - timedelta(minutes=prep)
    earliest = base_ring - timedelta(minutes=int(trip.get("max_advance", 20)))
    ring = min(base_ring, max(want, earliest))
    advance = int(round((base_ring - ring).total_seconds() / 60))
    advanced = advance >= ADVANCED_FROM
    reason = None
    if advanced:
        d = disruption_of(usual or {}) or disruption_of(journey)
        if d:
            reason = {"line": d[0], "text": d[1][:80]}
        else:
            reason = {"line": "", "text": "Trajet plus long ce matin"}
    safe = journey.get("safe") or {}
    return {"day": base_ring.strftime("%Y-%m-%d"), "computed_at": int(now.timestamp()),
            "ring": ring.isoformat(), "ring_hm": f"{ring.hour}:{ring.minute:02d}", "advance": advance if advanced else 0,
            "dep_ts": int(journey["dep_ts"]), "arr_ts": int(journey.get("arr_ts") or journey["dep_ts"] + int(journey.get("minutes", 0)) * 60),
            "safe_by_ts": safe_by(journey), "verdict": safe.get("verdict"), "days": safe.get("days", 0),
            "lines": [{k: l.get(k) for k in ("code", "color", "text_color", "mode")} for l in lines_of(journey)],
            "lines_text": lines_text(journey), "from": next((l.get("from") for l in journey.get("legs", []) if l.get("kind") == "ride"), ""),
            "to_name": trip.get("to_name", ""), "tight": want < earliest, "reason": reason,
            "rel": next((l.get("rel") for l in journey.get("legs", []) if l.get("kind") == "ride" and l.get("rel")), None),
            "next_dep_ts": int(after["dep_ts"]) if after else None,
            "next_arr_ts": int(after.get("arr_ts") or after["dep_ts"]) if after else None,
            "next_ok": bool(after and deadline_ts and safe_by(after) <= deadline_ts)}


def due(plan_: Optional[dict], base_ring: datetime, now: datetime, arrive_by: datetime) -> bool:
    """Faut-il (re)calculer le plan ? Le jour du réveil, de 4 h 30 (ou 3 h avant le réveil) jusqu'à l'heure d'arrivée,
    et au plus toutes les REFRESH_MIN minutes ; plus du tout une fois parti."""
    if base_ring.date() != now.date() and (base_ring - now).total_seconds() > 3 * 3600:
        return False
    start = min(base_ring - timedelta(hours=3), base_ring.replace(hour=4, minute=30, second=0, microsecond=0))
    if now < start or now > arrive_by:
        return False
    if not plan_ or plan_.get("day") != base_ring.strftime("%Y-%m-%d"):
        return True
    if plan_.get("dep_ts") and now.timestamp() > plan_["dep_ts"]:
        return False
    return now.timestamp() - int(plan_.get("computed_at") or 0) >= REFRESH_MIN * 60


def adjusted_of(plan_: Optional[dict], base_ring: Optional[datetime]) -> Optional[dict]:
    """Ce que l'objet lit (« adjusted », comme pour un réveil avancé par le trafic) quand le plan avance le réveil."""
    if not plan_ or not base_ring or not plan_.get("advance") or plan_.get("day") != base_ring.strftime("%Y-%m-%d"):
        return None
    ring = datetime.fromisoformat(plan_["ring"])
    r = plan_.get("reason") or {}
    text = (f"{r['line']} : " if r.get("line") else "") + (r.get("text") or "")
    day = (int(ring.timestamp()) + int(ring.utcoffset().total_seconds())) // 86400  # comme dayNumber() de l'objet
    return {"time": plan_["ring_hm"], "ring": plan_["ring"], "day": day,
            "minute": ring.hour * 60 + ring.minute, "reason": text or "Trajet"}


def usual_ring(journey: dict, prep: int, tz) -> datetime:
    """L'heure de réveil d'un jour normal (posée dans le réveil quand on l'enregistre)."""
    return datetime.fromtimestamp(journey["dep_ts"], tz) - timedelta(minutes=prep)


def summary(plan_: dict, tz) -> dict[str, Any]:
    """Le plan pour l'appli et l'objet, en heures lisibles."""
    hm = lambda ts: (lambda d: f"{d.hour}:{d.minute:02d}")(datetime.fromtimestamp(ts, tz))  # noqa: E731
    return {**plan_, "dep": hm(plan_["dep_ts"]), "arr": hm(plan_["arr_ts"]), "safe_by": hm(plan_["safe_by_ts"])}
