"""V13 (point 32, « L'heure de partir ») : ce que l'objet montre pour partir, et pour la maison. Pur, testé hors ligne
(tests/test_departs.py). Le serveur l'envoie à l'objet dans « depart » (programme 56 et plus) ; l'appli le montre aussi.

Un seul panneau à la fois, du plus urgent au moins urgent :
  1. « go »        C'est l'heure (de 1 min avant le départ à 3 min après) : le train et celui d'après s'il est encore sûr ;
  2. « countdown » Partez dans N min (20 min avant le départ) ;
  3. « wake »      Le réveil de trajet a sonné plus tôt : pourquoi, et la nouvelle heure de départ (jusqu'au compte à rebours) ;
  4. « incoming »  Qui rentre : « Léa arrive à 17:52 », où elle est (entre deux arrêts), jusqu'à son arrivée ;
  5. « house »     Ce matin à la maison : les départs de chacun (de l'heure de début à l'heure de fin choisies).
Les trajets viennent de « Partir » / « Sur l'objet » (db.trips, panel), des réveils de trajet (leur plan du jour) et de
« Prévenir la maison » (db.home_trips).
"""
from __future__ import annotations

from datetime import datetime
from typing import Any, Optional

COUNTDOWN_MIN = 20
GO_BEFORE, GO_AFTER = 60, 180          # secondes
WAKE_AFTER_RING_MIN = 90               # le panneau « réveil avancé » reste au plus 1 h 30


def hm(ts: int, tz) -> str:
    d = datetime.fromtimestamp(int(ts), tz)
    return f"{d.hour}:{d.minute:02d}"


def _line(l: dict) -> dict:
    return {"code": str(l.get("code", ""))[:6], "mode": l.get("mode", "metro")}


def from_trip(doc: Optional[dict]) -> Optional[dict]:
    """Un trajet de « Partir » / « Sur l'objet » (db.trips) en trajet de panneau, ou None (pas pour le panneau)."""
    if not doc or not doc.get("panel") or not doc.get("dep_ts"):
        return None
    legs = doc.get("legs") or []
    first = legs[0] if legs else {}
    return {"to": doc.get("to", ""), "dep_ts": int(doc["dep_ts"]), "arr_ts": int(doc.get("arr_ts") or doc["dep_ts"]),
            "safe_by_ts": doc.get("safe_by_ts"), "lines": [_line(l) for l in legs][:3], "board": first.get("from", ""),
            "board_ts": first.get("dep_ts"), "next_ts": doc.get("next_dep_ts"), "next_arr_ts": doc.get("next_arr_ts"),
            "next_ok": bool(doc.get("next_ok")), "arrive_by": None, "who": "", "verdict": doc.get("verdict"), "phone": bool(doc.get("phone"))}


def from_plan(plan: Optional[dict], trip: dict) -> Optional[dict]:
    """Le plan du jour d'un réveil de trajet (tripplan.py) en trajet de panneau."""
    if not plan or not plan.get("dep_ts"):
        return None
    return {"to": plan.get("to_name") or trip.get("to_name", ""), "dep_ts": int(plan["dep_ts"]), "arr_ts": int(plan["arr_ts"]),
            "safe_by_ts": plan.get("safe_by_ts"), "lines": [_line(l) for l in plan.get("lines") or []][:3], "board": plan.get("from", ""),
            "board_ts": None, "next_ts": plan.get("next_dep_ts"), "next_arr_ts": plan.get("next_arr_ts"), "next_ok": bool(plan.get("next_ok")),
            "arrive_by": trip.get("arrive_by"), "who": trip.get("who", ""), "verdict": plan.get("verdict"),
            "advance": plan.get("advance", 0), "reason": plan.get("reason"), "ring": plan.get("ring"), "lines_text": plan.get("lines_text", ""),
            "prep": trip.get("prep")}


def where_now(legs: list[dict], now: int) -> Optional[dict]:
    """Où en est-on d'un trajet en cours, d'après les heures des arrêts : {line, between: (a, b), progress}."""
    for l in legs:
        stops = l.get("stops") or []
        if not stops or not l.get("dep_ts") or not l.get("arr_ts"):
            continue
        if not (l["dep_ts"] <= now <= l["arr_ts"]):
            continue
        a = b = None
        for x, y in zip(stops, stops[1:]):
            if x["ts"] <= now <= y["ts"]:
                a, b = x["name"], y["name"]
                break
        return {"line": _line(l), "between": [a, b] if a and b else None}
    return None


def incoming_view(doc: dict, now: int, tz) -> Optional[dict]:
    """« Léa arrive à 17:52 » : None une fois arrivé (ou pas encore parti depuis plus de 30 min)."""
    arr, dep = int(doc.get("arr_ts") or 0), int(doc.get("dep_ts") or 0)
    if not arr or now > arr or now < dep - 1800:
        return None
    legs = doc.get("legs") or []
    w = where_now(legs, now)
    last = legs[-1] if legs else {}
    walk_end = max(0, round((arr - int(last.get("arr_ts") or arr)) / 60))
    span = max(60, arr - dep)
    return {"kind": "incoming", "who": doc.get("who") or "Quelqu'un", "arr": hm(arr, tz), "arr_ts": arr,
            "line": (w or {}).get("line") or (_line(legs[0]) if legs else None), "between": (w or {}).get("between"),
            "walk_end": walk_end, "shared": hm(int(doc.get("shared_ts") or dep), tz),
            "progress": round(min(1, max(0, (now - dep) / span)), 2)}


def house_view(plans: list[dict], now: int, tz) -> Optional[dict]:
    """Ce matin à la maison : chacun et son départ (3 au plus, dans l'ordre), ce qui cloche en court."""
    rows = []
    for p in sorted(plans, key=lambda x: x["dep_ts"]):
        if p["dep_ts"] < now - 300:
            continue
        r = p.get("reason") or {}
        note = (f"la {r['line']} : {r['text']}" if r.get("line") else r.get("text")) if p.get("advance") else (
            f"{p['to']} · sûr" if p.get("safe_by_ts") and p.get("arrive_by") and p.get("verdict") == "sur" else p["to"])
        rows.append({"who": p.get("who") or "", "line": p["lines"][0] if p["lines"] else None, "dep": hm(p["dep_ts"], tz), "note": (note or "")[:40]})
    return {"kind": "house", "rows": rows[:3], "now": hm(now, tz)} if rows else None


def panel(trips: list[dict], incoming: list[dict], now: int, tz, house: Optional[dict] = None) -> Optional[dict]:
    """Le panneau à montrer maintenant (voir l'en-tête), ou None. `trips` : trajets de panneau (from_trip, from_plan)."""
    def base(p: dict, kind: str) -> dict:
        nxt, nar = p.get("next_ts"), p.get("next_arr_ts")
        return {"kind": kind, "to": p["to"], "arrive_by": p.get("arrive_by"), "dep": hm(p["dep_ts"], tz), "dep_ts": p["dep_ts"],
                "arr": hm(p["arr_ts"], tz), "safe_by": hm(p["safe_by_ts"], tz) if p.get("safe_by_ts") else None,
                "lines": p["lines"], "board": p.get("board", ""), "next": hm(nxt, tz) if nxt else None,
                "next_arr": hm(nar, tz) if nar else None, "next_ok": bool(p.get("next_ok")), "who": p.get("who", ""),
                "phone": bool(p.get("phone"))}
    live = sorted((p for p in trips if p["dep_ts"] - now > -GO_AFTER), key=lambda p: p["dep_ts"])
    for p in live:
        if -GO_AFTER <= p["dep_ts"] - now <= GO_BEFORE:
            walk = max(0, round(((p.get("board_ts") or p["dep_ts"]) - p["dep_ts"]) / 60))
            return {**base(p, "go"), "walk": walk}
    for p in live:
        left = (p["dep_ts"] - now) / 60
        if 0 < left <= COUNTDOWN_MIN:
            return {**base(p, "countdown"), "left": max(1, round(left)), "total": COUNTDOWN_MIN}
    for p in live:
        if p.get("advance") and p.get("ring"):
            ring = int(datetime.fromisoformat(p["ring"]).timestamp())
            if ring <= now <= min(p["dep_ts"] - COUNTDOWN_MIN * 60, ring + WAKE_AFTER_RING_MIN * 60):
                r = p.get("reason") or {}
                return {**base(p, "wake"), "advance": p["advance"], "ring": hm(ring, tz), "reason_line": r.get("line", ""),
                        "reason": r.get("text", ""), "lines_text": p.get("lines_text", ""), "prep": p.get("prep")}
    for d in incoming:
        v = incoming_view(d, now, tz)
        if v:
            return v
    return house


def payload_lines(v: Optional[dict]) -> Optional[dict]:
    """Le panneau tel que l'objet le lit (des textes courts, pas de listes imbriquées au-delà d'un niveau)."""
    if not v:
        return None
    out: dict[str, Any] = dict(v)
    if out.get("kind") == "incoming" and out.get("arr_ts"):
        out["until"] = int(out["arr_ts"])  # l'objet l'efface tout seul à l'arrivée
    out.pop("arr_ts", None)  # l'objet garde dep_ts : il fait avancer le compte à rebours lui-même
    return _clean(out)


_SUBS = {"\u2019": "'", "\u2018": "'", "\u2013": "-", "\u2014": "-", "\u2026": "...", "\u202f": " ", "\u00a0": " ", "\u2192": ">"}


def _clean(x: Any) -> Any:
    """Les polices de l'objet n'ont que le latin-1 : apostrophe et tirets typographiques remplacés."""
    if isinstance(x, str):
        for a, b in _SUBS.items():
            x = x.replace(a, b)
        return x
    if isinstance(x, dict):
        return {k: _clean(v) for k, v in x.items()}
    if isinstance(x, list):
        return [_clean(v) for v in x]
    return x
