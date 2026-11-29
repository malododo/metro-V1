"""V11 suite, point 15 : les rames en direct (métro, RER, tram d'Île-de-France).

Le serveur demande à PRIM les horaires de toutes les lignes en une seule requête (« estimated-timetable », réponse SIRI
Lite), environ une fois par minute et seulement quand une carte est ouverte, sous le quota du jour. Pour chaque course
on garde l'arrêt d'avant (déjà passé), le prochain et celui d'après, avec leurs heures : le téléphone place la rame
entre eux sur le tracé et la fait avancer toute seule entre deux mises à jour.

Ce fichier ne fait que lire : `parse_et` (la réponse de PRIM → les rames) et `load_quays` (le référentiel des arrêts
d'IDFM → les quais « Q:… » et leurs coordonnées). Les appels réseau et le cache sont dans server.py.
"""
from __future__ import annotations

import re
from datetime import datetime, timezone
from typing import Iterable, Optional

QUAY_RE = re.compile(r"StopPoint:Q:(\d+)")
LINE_RE = re.compile(r"Line::(C\d+)")
HEAVY_TYPES = {"metro", "rail", "tram", "funicular"}


def _val(x) -> str:
    """SIRI Lite écrit souvent {"value": "…"} ; parfois la chaîne seule, parfois une liste de {"value"}."""
    if isinstance(x, dict):
        return str(x.get("value") or "")
    if isinstance(x, list):
        return _val(x[0]) if x else ""
    return str(x or "")


def _ts(s: Optional[str]) -> Optional[float]:
    if not s:
        return None
    try:
        return datetime.fromisoformat(s.replace("Z", "+00:00")).astimezone(timezone.utc).timestamp()
    except ValueError:
        return None


def load_quays(rows: Iterable[dict]) -> dict[str, tuple[float, float, str]]:
    """Le référentiel des arrêts d'IDFM (export « arrets ») → {numéro de quai : (lon, lat, nom)}, rail, métro et tram."""
    out: dict[str, tuple[float, float, str]] = {}
    for r in rows:
        if (r.get("arrtype") or "").lower() not in HEAVY_TYPES:
            continue
        g = r.get("arrgeopoint") or {}
        try:
            lon, lat = float(g["lon"]), float(g["lat"])
        except (KeyError, TypeError, ValueError):
            continue
        out[str(r.get("arrid"))] = (lon, lat, r.get("arrname") or "")
    return out


def _call_time(c: dict, arrive: bool) -> Optional[float]:
    keys = ("ExpectedArrivalTime", "ExpectedDepartureTime", "AimedArrivalTime", "AimedDepartureTime") if arrive else \
        ("ExpectedDepartureTime", "ExpectedArrivalTime", "AimedDepartureTime", "AimedArrivalTime")
    for k in keys:
        t = _ts(c.get(k))
        if t is not None:
            return t
    return None


def _delay_min(c: dict) -> int:
    e = _ts(c.get("ExpectedArrivalTime")) or _ts(c.get("ExpectedDepartureTime"))
    a = _ts(c.get("AimedArrivalTime")) or _ts(c.get("AimedDepartureTime"))
    return int(round((e - a) / 60)) if e is not None and a is not None else 0


def journeys(data: dict) -> Iterable[dict]:
    sd = ((data or {}).get("Siri") or {}).get("ServiceDelivery") or {}
    for d in sd.get("EstimatedTimetableDelivery") or []:
        for fr in d.get("EstimatedJourneyVersionFrame") or []:
            yield from fr.get("EstimatedVehicleJourney") or []


def parse_et(data: dict, quays: dict, lines: dict[str, dict], now: float, horizon: float = 1800) -> list[dict]:
    """La réponse de PRIM → les rames en circulation. `lines` : référence IDFM (« C01371 ») → la ligne de l'appli
    ({id, code, mode, color, text_color}), seulement métro, RER, tram. Une rame : sa ligne, sa destination, l'arrêt
    d'avant (s'il est encore dans la réponse), le prochain et celui d'après (lon, lat, heure), son retard en minutes et
    ses prochains arrêts (nom, heure). Les courses dont le prochain arrêt est à plus de `horizon` secondes sont
    ignorées (pas encore parties)."""
    out: list[dict] = []
    seen: set[str] = set()
    for j in journeys(data):
        m = LINE_RE.search(_val(j.get("LineRef")))
        ln = lines.get(m.group(1)) if m else None
        if not ln:
            continue
        calls = ((j.get("EstimatedCalls") or {}).get("EstimatedCall")) or []
        pts = []
        for c in calls:
            q = QUAY_RE.search(_val(c.get("StopPointRef")))
            info = quays.get(q.group(1)) if q else None
            if not info:
                continue
            arr, dep = _call_time(c, True), _call_time(c, False)
            if arr is None and dep is None:
                continue
            pts.append((info, arr if arr is not None else dep, dep if dep is not None else arr, c))
        if not pts:
            continue
        pts.sort(key=lambda p: p[1])
        nxt = next((i for i, p in enumerate(pts) if p[2] >= now - 15), None)
        if nxt is None or pts[nxt][1] - now > horizon:
            continue
        # pas encore partie de son terminus (premier arrêt de la course dans plus de 2 minutes) : pas sur la carte
        if nxt == 0 and pts[0][1] - now > 120:
            continue
        ref = _val((j.get("FramedVehicleJourneyRef") or {}).get("DatedVehicleJourneyRef")) or _val(j.get("DatedVehicleJourneyRef"))
        rid = ref or f"{ln['id']}:{pts[nxt][0][2]}:{int(pts[nxt][1])}"
        if rid in seen:
            continue
        seen.add(rid)

        def stop(p):
            return {"name": p[0][2], "lon": round(p[0][0], 6), "lat": round(p[0][1], 6), "at": int(p[1]), "dep": int(p[2])}

        dest = _val(j.get("DestinationName")) or _val(calls[-1].get("DestinationDisplay")) if calls else ""
        if not dest and pts:
            dest = pts[-1][0][2]
        out.append({
            "id": rid[-48:],
            "line": ln["id"], "code": ln.get("code") or "", "mode": ln.get("mode") or "metro",
            "color": ln.get("color") or "#888888", "text_color": ln.get("text_color") or "#FFFFFF",
            "dest": dest,
            "prev": stop(pts[nxt - 1]) if nxt > 0 else None,
            "next": stop(pts[nxt]),
            "after": stop(pts[nxt + 1]) if nxt + 1 < len(pts) else None,
            "delay": _delay_min(pts[nxt][3]),
            "calls": [{"name": p[0][2], "at": int(p[1])} for p in pts[nxt:nxt + 6]],
        })
    return out


def in_box(r: dict, box: tuple[float, float, float, float], pad: float = 0.01) -> bool:
    w, s, e, n = box
    for k in ("prev", "next"):
        p = r.get(k)
        if p and w - pad <= p["lon"] <= e + pad and s - pad <= p["lat"] <= n + pad:
            return True
    return False
