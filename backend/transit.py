"""Logique pure (sans FastAPI ni Mongo) : choix du départ à recommander, réveil, durées.

Ce module n'importe que la bibliothèque standard, afin d'être testable seul
(`python -m unittest backend/tests/test_transit_unit.py`).
"""
from __future__ import annotations

import math
import re
from datetime import datetime, timedelta
from typing import Any, Optional

MODES = ("metro", "rer", "bus")

# Ids de modes physiques Navitia (PRIM / Île-de-France Mobilités) et rayon de recherche autour de l'adresse.
# Si un id ne correspond pas à vos données, c'est ici (et seulement ici) qu'il faut le changer.
RAIL_FILTER = "physical_mode.id=physical_mode:RapidTransit or physical_mode.id=physical_mode:LocalTrain or physical_mode.id=physical_mode:Train"

MODE_META = {
    "metro": {"label": "Métro", "filter": "physical_mode.id=physical_mode:Metro", "radius": 2500, "headway": (3, 3)},
    # RER et trains : un seul filtre « rail » (la source range parfois un Transilien en RER, ou l'inverse) ; chaque
    # ligne est ensuite classée par son numéro (A à E : RER ; H, J, K, L, N, P, R, U : Transilien) — voir repair_mode
    "rer": {"label": "RER", "filter": RAIL_FILTER, "radius": 3500, "headway": (6, 6)},
    "train": {"label": "Train", "filter": RAIL_FILTER, "radius": 3500, "headway": (12, 15)},
    "bus": {"label": "Bus", "filter": "physical_mode.id=physical_mode:Bus or physical_mode.id=physical_mode:BusRapidTransit", "radius": 1000, "headway": (5, 8)},
    "tram": {"label": "Tram", "filter": "physical_mode.id=physical_mode:Tramway", "radius": 1500, "headway": (5, 7)},
}
RER_CODES = frozenset("ABCDE")

HHMM_RE = re.compile(r"^([01]\d|2[0-3]):[0-5]\d$")


def hhmm(dt: datetime) -> str:
    return f"{dt.hour}:{dt.minute:02d}"


def parse_hhmm(s: str) -> tuple[int, int]:
    if not HHMM_RE.match(s or ""):
        raise ValueError("Invalid HH:MM")
    h, m = s.split(":")
    return int(h), int(m)


def minutes_until(dep_time: datetime, now: datetime) -> int:
    # à la seconde près (sans les fractions) : exactement le calcul que refait l'objet entre deux synchros
    return max(0, math.floor((dep_time - now.replace(microsecond=0)).total_seconds() / 60))


def summarize_departures(deps: list[dict], now: datetime, walk_total: int, use_walk: bool, following: int = 4) -> dict:
    """Choisit le départ à recommander parmi `deps` (triés, déjà filtrés par direction).

    Avec le temps de marche activé, on saute les départs qu'on ne peut plus attraper
    (minutes < temps de marche + marge) ; on garde le dernier si aucun n'est atteignable.
    """
    if not deps:
        return {"state": "no_service", "minutes": None, "time": None, "destination": None,
                "leave": None, "following": [], "skipped": None, "realtime": None}
    idx = 0
    if use_walk:
        found = next((i for i, d in enumerate(deps) if minutes_until(d["time"], now) >= walk_total), None)
        idx = len(deps) - 1 if found is None else found
    rec = deps[idx]
    m = minutes_until(rec["time"], now)
    return {
        "state": "ok",
        "minutes": m,
        "time": hhmm(rec["time"]),
        "destination": rec.get("destination", ""),
        "leave": max(0, m - walk_total) if use_walk else None,
        "following": [hhmm(d["time"]) for d in deps[idx + 1: idx + 1 + following]],
        "skipped": hhmm(deps[idx - 1]["time"]) if idx > 0 else None,
        # pour l'objet : les heures de passage elles-mêmes, il recompte les minutes chaque minute entre deux synchros
        "epochs": [int(d["time"].timestamp()) for d in deps[:10]],
        "walk": walk_total,
        "use_walk": use_walk,
        # 5.0 : passage lointain (≥ 100 min) — l'écran affiche l'heure et « Partir à … » au lieu de « 728 min »
        "far": m >= 100,
        "leave_at": hhmm(rec["time"] - timedelta(minutes=walk_total)) if use_walk and m >= 100 else None,
        # 10.0 : la minute affichée vient-elle du temps réel (True) ou des horaires prévus (False) ? None : inconnu (démo)
        "realtime": rec.get("realtime"),
    }


def mock_headway(mode: str, seed: int) -> int:
    lo, hi = MODE_META.get(mode, MODE_META["metro"])["headway"]
    return lo + (seed % 3 if lo == hi else seed % (hi - lo + 1))


# ------------------------------------------------------------------ réveil
def next_alarm(alarm: dict[str, Any], now: datetime) -> Optional[datetime]:
    """Prochaine sonnerie (aware, même fuseau que `now`), ou None si le réveil est coupé.
    6.0 : un réveil « once » (date AAAA-MM-JJ, celui d'un trajet) ne sonne que ce jour-là."""
    if not alarm.get("enabled"):
        return None
    if alarm.get("once"):
        try:
            d = datetime.strptime(str(alarm["once"]), "%Y-%m-%d").date()
        except ValueError:
            return None
        h, m = parse_hhmm(alarm.get("time", "07:00"))
        cand = datetime(d.year, d.month, d.day, h, m, tzinfo=now.tzinfo)
        return cand if cand > now else None
    days = {int(d) for d in (alarm.get("days") or [])}
    if not days:
        return None
    h, m = parse_hhmm(alarm.get("time", "07:00"))
    for add in range(0, 8):
        day = (now + timedelta(days=add)).date()
        cand = datetime(day.year, day.month, day.day, h, m, tzinfo=now.tzinfo)
        if cand > now and cand.weekday() in days:
            return cand
    return None


def normalize_days(days: Any) -> list[int]:
    if not isinstance(days, (list, tuple, set)):
        raise ValueError("days must be a list")
    out = set()
    for d in days:
        if isinstance(d, bool) or not isinstance(d, int) or not 0 <= d <= 6:
            raise ValueError("days must be integers between 0 (lundi) and 6 (dimanche)")
        out.add(d)
    return sorted(out)


def walk_for_stop(distance_m: float, pace_kmh: float, manual_minutes: int = 0) -> int:
    """Minutes de marche : valeur manuelle si > 0, sinon calcul (même formule que l'appli)."""
    if manual_minutes and manual_minutes > 0:
        return manual_minutes
    speed_m_per_min = pace_kmh * 1000 / 60
    return max(1, math.ceil(distance_m * 1.3 / speed_m_per_min))


# ------------------------------------------------------------------ choix des transports affichés
MAIN_ID = "main"


def order_entries(entries: list[dict], order: list[str] | None) -> list[dict]:
    """Trie les entrées selon `order` (liste d'ids). Les ids inconnus restent à la fin, dans leur ordre d'origine."""
    rank = {sid: i for i, sid in enumerate(order or [])}
    return sorted(entries, key=lambda e: rank.get(e["id"], len(rank)))  # tri stable


def visible_entries(entries: list[dict]) -> list[dict]:
    """Entrées à afficher. Si tout est masqué, on garde la première pour ne jamais montrer un écran vide."""
    shown = [e for e in entries if e.get("visible", True)]
    return shown or entries[:1]


def clean_order(order: Any, valid_ids: set[str]) -> list[str]:
    """Nettoie une liste d'ordre : uniquement des ids connus, sans doublon."""
    if not isinstance(order, (list, tuple)):
        raise ValueError("order must be a list")
    out: list[str] = []
    for sid in order:
        if not isinstance(sid, str):
            raise ValueError("order must contain strings")
        if sid in valid_ids and sid not in out:
            out.append(sid)
    return out


# ------------------------------------------------------------------ deux modes : Transport et Horloge
# Horloges : même ordre que logic.h (appui long sur le bouton de l'objet).
# « flip » : palettes façon tableau d'aéroport ; « station » : horloge de gare (aiguilles en bâton).
CLOCK_STYLES = ("digital", "classic", "stack", "dots", "flip", "analog", "station", "epure", "sun", "words", "poster", "grid", "calendar",
                "alarm")
# cadrans arrivés avec la 5.0 (programme n°18) : « stack » empilé, « dots » points lumineux, « sun » course du soleil
NEW_CLOCK_STYLES = ("stack", "dots", "sun")
# 10.0 : « epure » (un cercle, deux aiguilles) et « poster » (Affiche : l'heure en lettres, en très grand) ; un programme
# plus ancien montre à la place le cadran le plus proche
FACES10_FALLBACK = {"epure": "analog", "poster": "words", "nouveau": "classic"}  # 10.0 : « nouveau » = « 1900 » (secret)
# V13 : la famille « 1900 » ; un programme d'avant montre l'ancien « 1900 » ou les aiguilles
FACES13_FALLBACK = {"cartouche": "nouveau", "muguet": "analog"}
# 9/12 : « La plaque » et « L'indicateur » ; un programme d'avant montre le cartouche ou l'entrée
FACES13B_FALLBACK = {"plaque": "cartouche", "indicateur": "nouveau"}
FAMILY_1900 = ("nouveau", "cartouche", "muguet", "plaque", "indicateur")
# V14 (point 4) : les 6 nouveaux cadrans ; un programme d'avant montre le cadran le plus proche de sa famille
FACES14_FALLBACK = {"ligne": "analog", "temps": "epure", "croises": "words", "ticket": "poster", "frise": "calendar", "pourcent": "calendar"}
FACES14 = tuple(FACES14_FALLBACK)
# V13 : « Mes cadrans » — la liste de départ (un cadran de chaque famille), le cadran de l'écran toujours dedans
DEFAULT_MINE = ("stack", "analog", "nouveau", "calendar")
MINE_MAX = 12


def mine_or_default(mine: Optional[list], current: str) -> list:
    """Les cadrans gardés, dans l'ordre ; sans choix, la liste de départ (le cadran de l'écran en tête s'il n'y est pas)."""
    if mine:
        return list(dict.fromkeys(mine))[:MINE_MAX]
    base = list(DEFAULT_MINE)
    return base if current in base or current not in CLOCK_STYLES + FAMILY_1900 + FACES14 else [current] + base[:3]


def clock_style_for(style: str, firmware: int, faces10: int, home: int, faces13: int = 0, faces13b: int = 0, faces14: int = 0) -> str:
    """Le cadran que le programme de l'objet sait dessiner (ancien programme : le plus proche, sinon le numérique)."""
    if firmware < faces14 and style in FACES14_FALLBACK:
        style = FACES14_FALLBACK[style]
    if firmware < faces13b and style in FACES13B_FALLBACK:
        style = FACES13B_FALLBACK[style]
    if firmware < faces13 and style in FACES13_FALLBACK:
        style = FACES13_FALLBACK[style]
    if firmware < faces10 and style in FACES10_FALLBACK:
        style = FACES10_FALLBACK[style]
    if firmware < home and style in NEW_CLOCK_STYLES:
        style = "digital"
    return style


def next_screen(mode: str, style: str) -> tuple[str, str]:
    """Appui court sur le bouton : Transport ↔ Horloge (le style d'horloge choisi est conservé)."""
    return ("transport" if mode == "clock" else "clock"), style


def next_clock_style(style: str) -> str:
    """Appui long en mode Horloge : style suivant."""
    i = CLOCK_STYLES.index(style) if style in CLOCK_STYLES else -1
    return CLOCK_STYLES[(i + 1) % len(CLOCK_STYLES)]


def shown_count(transport_count: Optional[int], visible_flags: list[bool]) -> int:
    """Nombre de transports à l'écran : choix 1 à 4 de l'appli, sinon (anciens réglages) les arrêts cochés."""
    if transport_count:
        return max(1, min(4, transport_count, len(visible_flags) or 1))
    return max(1, min(3, sum(1 for v in visible_flags if v)))


# ------------------------------------------------------------------ batterie
BATTERY_DISPLAY = ("always", "low", "never")
LOW_BATTERY = 20  # en %


def battery_view(level: int | None) -> dict:
    """Niveau par paliers de 20 % → 0 à 5 barres. `low` : à recharger bientôt."""
    if level is None:
        return {"level": None, "bars": None, "low": False}
    lv = max(0, min(100, int(level)))
    return {"level": lv, "bars": min(5, int(lv / 20 + 0.5)), "low": lv <= LOW_BATTERY}


def battery_shown(setting: str, level: int | None) -> bool:
    """Doit-on dessiner la batterie sur l'écran de l'objet ?"""
    if level is None or setting == "never":
        return False
    return setting == "always" or level <= LOW_BATTERY


# ------------------------------------------------------------------ pause rapide
def pause_remaining_minutes(paused_until: str | None, now: datetime) -> Optional[int]:
    """Minutes restantes de pause (arrondi au-dessus), ou None si aucune pause n'est active."""
    if not paused_until:
        return None
    try:
        end = datetime.fromisoformat(paused_until)
    except ValueError:
        return None
    if end.tzinfo is None:
        end = end.replace(tzinfo=now.tzinfo)
    left = (end - now).total_seconds()
    return math.ceil(left / 60) if left > 0 else None


# ------------------------------------------------------------------ plusieurs réveils
MAX_ALARMS = 4
TRAFFIC_LOOKAHEAD_H = 12  # on n'avance un réveil que s'il sonne dans les 12 h


def local_day_number(dt: datetime) -> int:
    """Numéro de jour local (secondes locales depuis 1970 / 86400), comme dayNumber() du programme de l'objet."""
    return (int(dt.timestamp()) + int(dt.utcoffset().total_seconds())) // 86400


def traffic_adjusted(nxt: Optional[datetime], advance_min: int, reason: Optional[str], now: datetime) -> Optional[dict]:
    """Réveil avancé quand le trafic est perturbé : renvoie {time, day, minute, reason} ou None."""
    if not nxt or not reason or advance_min <= 0:
        return None
    if (nxt - now).total_seconds() > TRAFFIC_LOOKAHEAD_H * 3600:
        return None
    adj = nxt - timedelta(minutes=advance_min)
    if adj <= now:  # trop tard pour avancer : on garde l'heure prévue
        return None
    return {"time": hhmm(adj), "ring": adj.isoformat(), "day": local_day_number(adj), "minute": adj.hour * 60 + adj.minute,
            "reason": reason}


def soonest(views: list[dict]) -> Optional[dict]:
    """Le réveil actif qui sonnera le plus tôt (heure avancée comprise)."""
    def key(v):
        adj = v.get("adjusted")
        return datetime.fromisoformat(adj["ring"] if adj else v["next"])
    active = [v for v in views if v.get("next")]
    return min(active, key=key) if active else None


# ------------------------------------------------------------------ écran selon l'heure
def in_window(now_local: datetime, start: str, end: str, days: list[int]) -> bool:
    """Vrai si now est dans [start, end[ un jour de `days` (une plage peut passer minuit : elle compte pour le jour de début)."""
    sh, sm = parse_hhmm(start)
    eh, em = parse_hhmm(end)
    s, e = sh * 60 + sm, eh * 60 + em
    m = now_local.hour * 60 + now_local.minute
    wd = now_local.weekday()
    if s == e:
        return False
    if s < e:
        return wd in days and s <= m < e
    return (wd in days and m >= s) or (((wd - 1) % 7) in days and m < e)


def scheduled_screen(sched: dict, now_local: datetime) -> tuple[str, Optional[datetime]]:
    """Écran prévu par le programme et la date du prochain changement. La plage principale (start, end, days → screen,
    « transport » par défaut), puis jusqu'à cinq moments de plus (slots, V10) ; « other » (l'horloge par défaut) en dehors."""
    slots = [{"start": sched["start"], "end": sched["end"], "days": sched["days"], "screen": sched.get("screen") or "transport"},
             *(sched.get("slots") or [])]
    other = sched.get("other") or "clock"

    def screen_at(t: datetime) -> str:
        for sl in slots:
            if in_window(t, sl["start"], sl["end"], sl["days"]):
                return sl["screen"]
        return other

    cur = screen_at(now_local)
    # Les seuls moments où l'écran peut changer : les heures de début ou de fin, chaque jour. On teste les 8 prochains jours.
    base = now_local.replace(hour=0, minute=0, second=0, microsecond=0)
    cands = set()
    for d in range(9):
        day = base + timedelta(days=d)
        for sl in slots:
            for hm in (sl["start"], sl["end"]):
                h, m = parse_hhmm(hm)
                cands.add(day.replace(hour=h, minute=m))
    nxt = next((c for c in sorted(cands) if c > now_local and screen_at(c) != cur), None)
    return cur, nxt


# ------------------------------------------------------------------ autonomie de la batterie
BATTERY_LOG_MAX = 1500  # ~1 mois à un point par 30 min


def battery_estimate(log: list, now: datetime) -> dict:
    """Estime l'autonomie à partir de l'historique [(iso, niveau %)].

    On ne garde que la décharge en cours (depuis la dernière recharge), puis on calcule la pente (régression
    linéaire). Il faut au moins 6 h d'historique et 3 points de baisse pour annoncer quelque chose.
    """
    pts = []
    for iso, lv in log or []:
        try:
            pts.append((datetime.fromisoformat(iso), float(lv)))
        except (TypeError, ValueError):
            continue
    pts.sort()
    if len(pts) < 2:
        return {"hours_left": None, "days_left": None, "per_day": None, "charging": False}
    charging = pts[-1][1] > pts[-2][1] + 2
    seg = [pts[-1]]
    for p in reversed(pts[:-1]):
        if p[1] + 2 < seg[0][1]:  # le niveau remontait : c'était une recharge, la décharge commence après
            break
        seg.insert(0, p)
    span_h = (seg[-1][0] - seg[0][0]).total_seconds() / 3600
    drop = seg[0][1] - seg[-1][1]
    if charging or len(seg) < 3 or span_h < 6 or drop < 3:
        return {"hours_left": None, "days_left": None, "per_day": None, "charging": charging}
    t0 = seg[0][0]
    xs = [(p[0] - t0).total_seconds() / 3600 for p in seg]
    ys = [p[1] for p in seg]
    mx, my = sum(xs) / len(xs), sum(ys) / len(ys)
    den = sum((x - mx) ** 2 for x in xs)
    slope = sum((x - mx) * (y - my) for x, y in zip(xs, ys)) / den if den else 0  # % par heure (négatif)
    if slope >= -0.01:
        return {"hours_left": None, "days_left": None, "per_day": None, "charging": False}
    hours = ys[-1] / -slope
    return {"hours_left": round(hours), "days_left": round(hours / 24, 1), "per_day": round(-slope * 24, 1), "charging": False}


def append_battery_log(log: list, now: datetime, level: int, min_gap_min: int = 30) -> list:
    """Ajoute un point au plus toutes les 30 min (ou tout de suite si le niveau bouge de 5 points)."""
    log = list(log or [])
    if log:
        try:
            last_t, last_lv = datetime.fromisoformat(log[-1][0]), log[-1][1]
            if (now - last_t).total_seconds() < min_gap_min * 60 and abs(level - last_lv) < 5:
                return log
        except (TypeError, ValueError):
            log = []
    log.append([now.isoformat(), int(level)])
    return log[-BATTERY_LOG_MAX:]


# ------------------------------------------------------------------ message envoyé depuis le téléphone
def message_left_minutes(msg: Optional[dict], now: datetime) -> Optional[int]:
    if not msg or not msg.get("text"):
        return None
    return pause_remaining_minutes(msg.get("until"), now)


# ------------------------------------------------------------------ Vélib' (open data GBFS, sans clé)
def velib_view(info: dict, status: Optional[dict]) -> dict:
    """Station Vélib' : nom, vélos mécaniques, vélos électriques, places libres."""
    mech = ebike = 0
    for t in (status or {}).get("num_bikes_available_types", []) or []:
        mech += int(t.get("mechanical", 0) or 0)
        ebike += int(t.get("ebike", 0) or 0)
    ok = bool(status) and bool(status.get("is_renting", 1)) and bool(status.get("is_installed", 1))
    return {"id": str(info.get("station_id")), "name": info.get("name", ""), "lat": info.get("lat"), "lon": info.get("lon"),
            "mechanical": mech, "ebike": ebike, "docks": int((status or {}).get("num_docks_available", 0) or 0), "ok": ok}


def line_label(code: str, mode: str) -> str:
    return {"rer": f"RER {code}", "train": f"Train {code}", "bus": f"Bus {code}", "tram": code}.get(mode, f"M{code}")


# ------------------------------------------------------------------ quota PRIM
def quota_interval(daily_quota: int, used: int, seconds_left: float, active_keys: int,
                   floor: int = 30, ceiling: int = 3600, reserve: float = 0.1) -> Optional[int]:
    """Durée minimale (s) entre deux appels PRIM pour une même donnée, pour finir la journée sans dépasser le quota.

    `active_keys` = nombre de données différentes demandées en ce moment (arrêts, lignes…), qui se partagent le budget.
    On garde `reserve` (10 %) pour l'appli (recherche de stations, réglages). None = quota épuisé : ne plus appeler.
    """
    budget = daily_quota * (1 - reserve) - used
    if budget <= 0:
        return None
    return int(max(floor, min(ceiling, seconds_left * max(1, active_keys) / budget)))


def precip_text(hours: list) -> Optional[str]:
    """« Pluie vers 17h », « Pluie en ce moment », « Neige vers 9h » : la première averse des 12 prochaines heures."""
    for i, (t, code) in enumerate(hours):
        code = int(code)
        word = ("Orage" if code >= 95 else "Neige" if 71 <= code <= 77 or code in (85, 86)
                else "Pluie" if 51 <= code <= 67 or 80 <= code <= 82 else None)
        if word:
            return f"{word} en ce moment" if i == 0 else f"{word} vers {t.hour}h"
    return None


# ---------------------------------------------------------------- soleil et lune (calculs locaux, sans service)
def sun_times(lat: float, lon: float, day, tz) -> tuple[Optional[datetime], Optional[datetime]]:
    """Lever et coucher du soleil (algorithme NOAA simplifié, précis à ~1 min). None l'été au-delà du cercle polaire."""
    from datetime import date as _date, time as _time, timezone as _utc
    n = day.timetuple().tm_yday
    out = []
    for rising in (True, False):
        lng_hour = lon / 15
        t = n + ((6 if rising else 18) - lng_hour) / 24
        m = 0.9856 * t - 3.289
        l = (m + 1.916 * math.sin(math.radians(m)) + 0.020 * math.sin(math.radians(2 * m)) + 282.634) % 360
        ra = math.degrees(math.atan(0.91764 * math.tan(math.radians(l)))) % 360
        ra = (ra + (math.floor(l / 90) * 90 - math.floor(ra / 90) * 90)) / 15
        sin_dec = 0.39782 * math.sin(math.radians(l))
        cos_dec = math.cos(math.asin(sin_dec))
        cos_h = (math.cos(math.radians(90.833)) - sin_dec * math.sin(math.radians(lat))) / (cos_dec * math.cos(math.radians(lat)))
        if not -1 <= cos_h <= 1:
            out.append(None)
            continue
        h = (360 - math.degrees(math.acos(cos_h))) if rising else math.degrees(math.acos(cos_h))
        local_t = h / 15 + ra - 0.06571 * t - 6.622
        ut = (local_t - lng_hour) % 24
        base = datetime.combine(day, _time(0), tzinfo=_utc.utc) + timedelta(hours=ut)
        out.append(base.astimezone(tz))
    return out[0], out[1]


MOON_NAMES = ["Nouvelle lune", "Premier croissant", "Premier quartier", "Lune gibbeuse", "Pleine lune",
              "Lune gibbeuse", "Dernier quartier", "Dernier croissant"]


def moon_phase(when: datetime) -> dict:
    """Phase de la lune : âge en jours (0 à 29,5), indice 0-7 et nom. Référence : nouvelle lune du 6 janvier 2000."""
    ref = datetime(2000, 1, 6, 18, 14, tzinfo=when.tzinfo or None)
    age = ((when - ref).total_seconds() / 86400) % 29.530588853
    idx = int((age / 29.530588853) * 8 + 0.5) % 8
    return {"age": round(age, 1), "index": idx, "name": MOON_NAMES[idx],
            "illumination": round((1 - math.cos(2 * math.pi * age / 29.530588853)) / 2, 2)}


# ---------------------------------------------------------------- anniversaires et agenda
def birthdays_on(birthdays: list[dict], day) -> list[dict]:
    """Anniversaires du jour (29 février fêté le 28 les années non bissextiles), avec l'âge si l'année est connue."""
    leap = day.year % 4 == 0 and (day.year % 100 != 0 or day.year % 400 == 0)
    out = []
    for b in birthdays:
        d, m = b["day"], b["month"]
        if m == 2 and d == 29 and not leap:
            d = 28
        if d == day.day and m == day.month:
            age = day.year - b["year"] if b.get("year") else None
            out.append({"name": b["name"], "age": age})
    return out


def next_birthdays(birthdays: list[dict], day, limit: int = 3) -> list[dict]:
    """Prochains anniversaires (aujourd'hui compris) : nom, âge atteint, jours restants, date."""
    from datetime import date as _date
    out = []
    for b in birthdays:
        for y in (day.year, day.year + 1):
            leap = y % 4 == 0 and (y % 100 != 0 or y % 400 == 0)
            d = 28 if (b["month"] == 2 and b["day"] == 29 and not leap) else b["day"]
            try:
                when = _date(y, b["month"], d)
            except ValueError:
                break
            if when >= day:
                out.append({"name": b["name"], "age": (y - b["year"]) if b.get("year") else None,
                            "days": (when - day).days, "day": when.day, "month": when.month})
                break
    return sorted(out, key=lambda x: (x["days"], x["name"]))[:limit]


def battery_history(log: list, now: datetime, max_cycles: int = 2, max_days: int = 30) -> list:
    """Courbe de la batterie : un point par heure [epoch, %], sur les 2 dernières charges au plus."""
    pts = []
    for iso, lv in log or []:
        try:
            pts.append((datetime.fromisoformat(iso), int(lv)))
        except (TypeError, ValueError):
            continue
    pts = sorted(p for p in pts if (now - p[0]).total_seconds() <= max_days * 86400)
    hourly: dict = {}
    for t, lv in pts:  # le dernier relevé de chaque heure
        hourly[t.replace(minute=0, second=0, microsecond=0)] = lv
    out = [[int(t.timestamp()), lv] for t, lv in sorted(hourly.items())]
    # recharges : une montée continue d'au moins 10 points ; on garde la décharge en cours et la précédente
    charges, i = [], 1
    while i < len(out):
        if out[i][1] > out[i - 1][1] + 2:
            j = i
            while j + 1 < len(out) and out[j + 1][1] > out[j][1] + 2:
                j += 1
            if out[j][1] - out[i - 1][1] >= 10:
                charges.append(i)
            i = j + 1
        else:
            i += 1
    if len(charges) >= max_cycles:
        out = out[max(0, charges[-max_cycles] - 1):]
    return out


def birthday_text(found: list[dict]) -> Optional[str]:
    """« Anniversaire de Léa · 30 ans », ou « Anniversaires : Léa, Tom »."""
    if not found:
        return None
    if len(found) == 1:
        b = found[0]
        return f"Anniversaire de {b['name']}" + (f" · {b['age']} ans" if b["age"] else "")
    return "Anniversaires : " + ", ".join(b["name"] for b in found[:3])


def upcoming_events(events: list[dict], now_ts: int, horizon_s: int = 36 * 3600, limit: int = 5) -> list[dict]:
    """Événements pas encore terminés, du plus proche au plus lointain, dans l'horizon donné."""
    keep = [e for e in events if (e.get("end") or e["start"] + 3600) > now_ts and e["start"] <= now_ts + horizon_s]
    return sorted(keep, key=lambda e: (not e.get("all_day", False), e["start"]))[:limit]


def event_label(e: dict, now: datetime, tz) -> str:
    """« 14:30 · Dentiste », « Demain 9:00 · Réunion », « Aujourd'hui · Fête des voisins »."""
    start = datetime.fromtimestamp(e["start"], tz)
    today = now.astimezone(tz).date()
    day = "" if start.date() == today else ("Demain " if start.date() == today + timedelta(days=1) else start.strftime("%d/%m "))
    if e.get("all_day"):
        when = day.strip() or "Aujourd'hui"
        return f"{when} · {e['title']}"
    return f"{day}{start.hour}:{start.minute:02d} · {e['title']}"


# ---------------------------------------------------------------- info trafic : texte propre et version courte
import html as _html

_DAYS_FULL = ["lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi", "dimanche"]
_DAYS_ABBR = ["lun.", "mar.", "mer.", "jeu.", "ven.", "sam.", "dim."]
_MONTHS_FULL = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre",
                "novembre", "décembre"]
_MONTHS_ABBR = ["janv.", "févr.", "mars", "avril", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."]


def clean_alert_text(s: str) -> str:
    """Texte d'une perturbation sans HTML ni entités (« P&#233;riode » → « Période »), espaces normalisés."""
    s = s or ""
    for _ in range(2):  # parfois encodé deux fois (« &amp;#233; »)
        s = _html.unescape(s)
    s = re.sub(r"<[^>]+>", " ", s)
    s = s.replace(" ", " ").replace("’", "'")
    return re.sub(r"\s+", " ", s).strip()


def _days_run(m: "re.Match") -> str:
    found = [d for d in re.findall(r"[a-zé]+", m.group(0).lower()) if d in _DAYS_FULL]
    idx = [_DAYS_FULL.index(d) for d in found]
    if len(idx) >= 3 and idx == list(range(idx[0], idx[0] + len(idx))):
        return f"{_DAYS_ABBR[idx[0]]}-{_DAYS_ABBR[idx[-1]]}"
    if len(idx) == 2:
        return f"{_DAYS_ABBR[idx[0]]} et {_DAYS_ABBR[idx[1]]}"
    return ", ".join(_DAYS_ABBR[i] for i in idx)


def _num_date(m: "re.Match") -> str:
    d, mo = int(m.group(1) or m.group(3)), int(m.group(2) or m.group(4))
    return f"{d} {_MONTHS_ABBR[mo - 1]}" if 1 <= d <= 31 and 1 <= mo <= 12 else m.group(0)


def short_alert(text: str, limit: int = 110) -> str:
    """Version courte pour l'écran : jours, mois et heures abrégés, formules raccourcies, coupée à une phrase ou un mot.
    « Période : les mardi, mercredi, jeudi, vendredi, samedi de 04h30 à 06h00 » → « mar.-sam. 4h30-6h »."""
    s = clean_alert_text(text)
    s = re.sub(r"(?i)\b(pour (plus d'|en savoir plus)|plus d'informations?|retrouvez|consultez)\b.*$", "", s).strip()
    s = re.sub(r"(?i)\bp[ée]riode\s*:\s*", "", s)
    s = re.sub(r"(?i)\bmotif\s*:\s*", "", s)
    days = "|".join(_DAYS_FULL)
    s = re.sub(rf"(?i)\b(?:les |le )?(?:(?:{days})s?(?:, | et | )?){{2,}}", lambda m: _days_run(m) + " ", s)
    s = re.sub(rf"(?i)\b(?:les |le )({days})s?\b", lambda m: _DAYS_ABBR[_DAYS_FULL.index(m.group(1).lower())], s)
    s = re.sub(r"\b(\d{1,2})/(\d{1,2})/\d{2,4}\b|\b(\d\d)/(\d\d)\b", _num_date, s)  # « 03/11/2026 » → « 3 nov. »
    for full, ab in zip(_MONTHS_FULL, _MONTHS_ABBR):
        s = re.sub(rf"(?i)\b{full}\b", ab, s)
    s = re.sub(r"\b(\d{1,2}) ([a-zéû]+\.?) (\d{4})\b", r"\1 \2", s)  # l'année en cours est sous-entendue
    s = re.sub(r"(?i)\bdu (\d{1,2}) au (\d{1,2}) ([a-zéû]+\.?)", r"\1-\2 \3", s)
    s = re.sub(r"(?i)\bdu (\d{1,2} [a-zéû]+\.?) au (\d{1,2} [a-zéû]+\.?)", r"\1-\2", s)
    s = re.sub(r"\b0?(\d{1,2})h00\b", r"\1h", s)
    s = re.sub(r"\b0(\d)h(\d\d)\b", r"\1h\2", s)
    s = re.sub(r"(?i)\bde (\d{1,2}h\d*) à (\d{1,2}h\d*)", r"\1-\2", s)
    s = re.sub(r"(?i)\bà partir de\b", "dès", s)
    s = re.sub(r"(?i)\ble trafic est (interrompu|perturbé|ralenti)", r"trafic \1", s)
    s = re.sub(r"(?i)\bentre les stations\b", "entre", s)
    s = re.sub(r"(?i),? en raison d(?:e |')(?:la |l'|des |du |un |une )?([^.,;]+)", r" (\1)", s)
    s = re.sub(r"\b(\d{1,2}) ([a-zéû]+\.?)-(\d{1,2}) \2", r"\1-\3 \2", s)
    s = re.sub(r"\s+([,.;:])", r"\1", re.sub(r"\s+", " ", s)).strip(" ,;:-")
    if s:
        s = s[0].upper() + s[1:]
    if len(s) <= limit:
        return s
    # coupe propre : à la fin d'une phrase si possible, sinon à un mot
    cut = s[:limit]
    ends = [m.start() for m in re.finditer(r"[.;] (?=[A-ZÀ-Ý])", cut)]
    if ends and ends[-1] >= limit * 0.5:
        return cut[:ends[-1] + 1].strip()
    return _trim_words(cut[:cut.rfind(" ")] if " " in cut else cut)


_DANGLING = {"et", "de", "du", "des", "la", "le", "les", "à", "au", "aux", "entre", "pour", "sur", "en", "par", "vers", "d'", "l'"}


def _trim_words(s: str) -> str:
    """Pas de mot de liaison qui pend à la fin (« … entre Saint-Lazare et »)."""
    s = s.rstrip(" ,;:-")
    while " " in s and s.rsplit(" ", 1)[1].lower() in _DANGLING:
        s = s.rsplit(" ", 1)[0].rstrip(" ,;:-")
    return s


def tiny_alert(text: str, limit: int = 72) -> str:
    """Encore plus court, pour une seule ligne : sans parenthèses, puis sans la dernière précision."""
    s = re.sub(r"\s*\([^)]*\)", "", short_alert(text, 400)).strip()
    s = re.split(r"(?<=[.;])\s(?=[A-ZÀ-Ý])", s)[0].rstrip(".;")
    while len(s) > limit and ", " in s:
        s = s[:s.rfind(", ")]
    if len(s) <= limit:
        return s
    cut = s[:limit]
    return _trim_words(cut[:cut.rfind(" ")] if " " in cut else cut)


# ---------------------------------------------------------------- directions : deux sens par ligne
# Un métro a deux sens. Les terminus partiels (« Jules Joffrin » sur la 12) appartiennent au sens de leur terminus
# principal ; les branches (RER A : Cergy, Poissy, Saint-Germain) aussi, mais restent proposées une à une.
def _dnorm(s: str) -> str:
    import unicodedata
    s = unicodedata.normalize("NFKD", s or "").encode("ascii", "ignore").decode().lower()
    return re.sub(r"[^a-z0-9]", "", s)


def _bearing(lat0: float, lon0: float, lat: float, lon: float) -> float:
    """Cap (radians) de (lat0, lon0) vers (lat, lon), assez juste à l'échelle d'une ville."""
    dx = (lon - lon0) * math.cos(math.radians(lat0))
    dy = lat - lat0
    return math.atan2(dx, dy)


def _dist(lat0: float, lon0: float, lat: float, lon: float) -> float:
    dx = (lon - lon0) * math.cos(math.radians(lat0)) * 111320
    dy = (lat - lat0) * 110540
    return math.hypot(dx, dy)


def make_groups(buckets: list[list[tuple[str, Optional[float], Optional[float]]]], lat0: Optional[float] = None,
                lon0: Optional[float] = None) -> list[dict]:
    """[[(nom, lat, lon), …] par sens] → [{name, names, partial}] : le terminus le plus lointain d'abord."""
    out = []
    for b in buckets:
        uniq: dict[str, tuple[str, Optional[float], Optional[float]]] = {}
        for n, la, lo in b:
            if n and _dnorm(n) not in uniq:
                uniq[_dnorm(n)] = (n, la, lo)
        items = list(uniq.values())
        if not items:
            continue
        if lat0 is not None and all(la is not None for _, la, _ in items):
            items.sort(key=lambda t: -_dist(lat0, lon0, t[1], t[2]))
        names = [n for n, _, _ in items]
        out.append({"name": names[0], "names": names, "partial": names[1:]})
    return out


def group_by_geometry(lat0: float, lon0: float, dirs: list[tuple[str, float, float]]) -> list[dict]:
    """Sans autre indice : les deux terminus les plus éloignés l'un de l'autre font les deux sens, chaque autre
    destination rejoint celui dont la direction (vue de la station) est la plus proche."""
    pts = [(n, la, lo) for n, la, lo in dirs if la is not None and lo is not None]
    if len(pts) <= 2 or len(pts) != len(dirs):
        return make_groups([[d] for d in dirs], lat0, lon0)
    a, b = max(((p, q) for i, p in enumerate(pts) for q in pts[i + 1:]), key=lambda pq: _dist(pq[0][1], pq[0][2], pq[1][1], pq[1][2]))
    ba, bb = _bearing(lat0, lon0, a[1], a[2]), _bearing(lat0, lon0, b[1], b[2])

    def gap(x, y):
        d = abs(x - y) % (2 * math.pi)
        return min(d, 2 * math.pi - d)
    ga, gb = [a], [b]
    for p in pts:
        if p in (a, b):
            continue
        bp = _bearing(lat0, lon0, p[1], p[2])
        (ga if gap(bp, ba) <= gap(bp, bb) else gb).append(p)
    return make_groups([ga, gb], lat0, lon0)


def line_tree(points: list[tuple[str, float, float]]) -> dict[int, list[int]]:
    """Les stations d'une ligne reliées de proche en proche (l'arbre le plus court) : la ligne et ses branches, sans avoir
    besoin de leur ordre."""
    n = len(points)
    links: dict[int, list[int]] = {i: [] for i in range(n)}
    if n < 2:
        return links
    best = {i: (_dist(points[0][1], points[0][2], points[i][1], points[i][2]), 0) for i in range(1, n)}
    while best:
        i = min(best, key=lambda k: best[k][0])
        _, j = best.pop(i)
        links[i].append(j)
        links[j].append(i)
        for k in best:
            d = _dist(points[i][1], points[i][2], points[k][1], points[k][2])
            if d < best[k][0]:
                best[k] = (d, i)
    return links


def stations_ahead(points: list[tuple[str, float, float]], links: dict[int, list[int]], lat: float, lon: float, ends: list[str]) -> list[str]:
    """V14 (22/12, la 12 coupée après Porte de Versailles : « Pas de départ » à Abbesses vers Mairie d'Issy alors que des
    métros passaient) : les stations entre ici et le terminus choisi. Un métro qui s'arrête à l'une d'elles va dans ce sens."""
    if not points:
        return []
    here = min(range(len(points)), key=lambda i: _dist(lat, lon, points[i][1], points[i][2]))
    out: list[str] = []
    for goal in [i for i, p in enumerate(points) if matches_direction(p[0], ends)]:
        prev = {here: here}
        todo = [here]
        while todo:
            i = todo.pop()
            for k in links[i]:
                if k not in prev:
                    prev[k] = i
                    todo.append(k)
        i = goal
        while i != here and i in prev:
            out.append(points[i][0])
            i = prev[i]
    return list(dict.fromkeys(out))


def direction_names(direction: Optional[str], group: Optional[list[str]]) -> list[str]:
    names = [n for n in ([direction] if direction else []) + list(group or []) if n]
    return list(dict.fromkeys(names))


_DIR_FILLER = re.compile(r"\b(gare|station|paris|de|du|des|la|le|les|l|d|sncf|rer|centre|ville)\b")


def _dwords(s: str) -> set:
    """Les mots d'un terminus sans les mots de liaison (« Funiculaire de Montmartre - Gare haute » → funiculaire,
    montmartre, haute)."""
    import unicodedata
    s = re.sub(r"\(.*?\)", "", s or "")
    s = unicodedata.normalize("NFKD", s).encode("ascii", "ignore").decode().lower()
    s = re.sub(r"[^a-z0-9]+", " ", s).replace("st ", "saint ").replace("ste ", "sainte ")
    return {w for w in _DIR_FILLER.sub(" ", s).split() if w}


def matches_direction(dest: str, names: list[str]) -> bool:
    """Un passage va-t-il dans ce sens ? (« Mairie d'Issy » ≈ « Mairie d'Issy (Issy-les-Moulineaux) »). V11 : aussi
    quand PRIM écrit le terminus autrement (« Funiculaire Gare haute » pour « Funiculaire de Montmartre - Gare haute ») :
    tous les mots du nom le plus court sont dans l'autre, dont au moins un de 5 lettres."""
    nd = _dnorm(dest)
    wd = _dwords(dest)
    for n in names:
        nn = _dnorm(n)
        if nd and nn and (nd in nn or nn in nd):
            return True
        wn = _dwords(n)
        small, big = (wd, wn) if len(wd) <= len(wn) else (wn, wd)
        if small and small <= big and any(len(w) >= 5 for w in small):
            return True
    return False


# ---------------------------------------------------------------- 10.0 : trajet en cours (« Partir ») et fiche horaire
def trip_view(trip: Optional[dict], now_ts: int) -> Optional[dict]:
    """Le trajet lancé par « Partir » dans l'appli (enregistré tel quel, voir /devices/{id}/trip), prêt à afficher :
    None s'il est fini (arrivée passée depuis plus de 5 min) ou mal formé. `phase` : « before » (pas encore parti :
    « Partez dans 4 min »), « ride » (en route : la ligne en cours et où descendre), « arrived ». `text` tient en 80
    caractères (la place du message sur l'objet)."""
    if not isinstance(trip, dict):
        return None
    try:
        dep, arr = int(trip["dep_ts"]), int(trip["arr_ts"])
    except (KeyError, TypeError, ValueError):
        return None
    if arr < dep or now_ts > arr + 300:
        return None
    legs = [x for x in (trip.get("legs") or []) if isinstance(x, dict) and x.get("code")]
    phase = "before" if now_ts < dep else "ride" if now_ts < arr else "arrived"
    cur = None
    for x in legs:  # la ligne dans laquelle on est (ou la prochaine à prendre)
        try:
            if int(x.get("arr_ts") or 0) >= now_ts:
                cur = x
                break
        except (TypeError, ValueError):
            continue
    if cur is None and legs and phase != "arrived":
        cur = legs[-1]
    leave_in = max(0, math.ceil((dep - now_ts) / 60)) if phase == "before" else 0
    lines = " > ".join(str(x["code"]) for x in legs)
    arr_s, to = str(trip.get("arr") or ""), str(trip.get("to") or "")
    if phase == "before":
        text = f"Partez dans {leave_in} min" if leave_in else "Partez maintenant"
        text += f" · {lines}" if lines else ""
    elif phase == "ride":
        text = f"En route · {cur['code']} jusqu'à {cur.get('to') or to}" if cur else "En route"
    else:
        text = f"Arrivé · {to}" if to else "Arrivé"
    if arr_s and phase != "arrived":
        text += f" · arrivée {arr_s}"
    if len(text) > 80:
        text = text[:79].rstrip() + "…"
    line = {k: cur.get(k) for k in ("code", "color", "text_color", "mode")} if cur else None
    # 10.0 : l'écran « En route » de l'objet : le grand nombre (minutes avant de partir, puis avant de descendre),
    # l'avancée du trajet (0 à 1) et la frise : départ, chaque changement, arrivée
    if phase == "before":
        mins = leave_in
    elif phase == "ride" and cur is not None:
        try:
            mins = max(0, math.ceil((int(cur.get("arr_ts") or arr) - now_ts) / 60))
        except (TypeError, ValueError):
            mins = max(0, math.ceil((arr - now_ts) / 60))
    else:
        mins = 0
    progress = 0.0 if phase == "before" else 1.0 if phase == "arrived" else round((now_ts - dep) / max(1, arr - dep), 3)
    steps = [{"t": str(trip.get("dep") or ""), "label": str(trip.get("from_name") or "départ")}]
    for x in legs[1:]:  # l'heure de chaque changement, telle que l'appli l'a montrée (heure locale du trajet)
        steps.append({"t": str(x.get("dep") or ""), "label": f"changement · {x['code']}"})  # (pas de « → » : l'objet ne l'a pas)
    steps.append({"t": arr_s, "label": to or "arrivée"})
    return {"phase": phase, "leave_in": leave_in, "dep": str(trip.get("dep") or ""), "arr": arr_s, "to": to,
            "lines": lines, "line": line, "alight": (cur or {}).get("to"), "car": (cur or {}).get("car"), "text": text,
            "board": (cur or {}).get("from") or "", "mins": mins, "progress": max(0.0, min(1.0, progress)), "steps": steps[:4]}


_HEX = re.compile(r"^#[0-9A-Fa-f]{6}$")


def shared_trip_page(view: Optional[dict], legs: list, name: str, updated: str) -> str:
    """10.0 (Labo, « Partager mon trajet ») : la page qu'ouvre un proche, dans son navigateur. `view` : trip_view du
    trajet (None : fini, arrêté ou lien inconnu — la page le dit). Tout ce qui vient du téléphone est échappé ; les
    couleurs des lignes ne passent que si ce sont de vraies couleurs (#RRGGBB). Elle se recharge toute seule."""
    from html import escape as e
    who = e(name.strip()[:30])
    head = ('<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,'
            'initial-scale=1"><meta name="robots" content="noindex">' + ('<meta http-equiv="refresh" content="30">' if view else "")
            + "<title>OptiGo · trajet</title><style>"
            ":root{--bg:#F2F2F7;--card:#fff;--ink:#1C1C1E;--mute:#8E8E93;--line:#E5E5EA;--brand:#0A84FF}"
            "@media (prefers-color-scheme:dark){:root{--bg:#000;--card:#1C1C1E;--ink:#fff;--mute:#98989F;--line:#38383A}}"
            "body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.4 -apple-system,system-ui,Roboto,sans-serif}"
            "main{max-width:480px;margin:0 auto;padding:28px 16px 40px}.brand{color:var(--mute);font-size:14px}"
            "h1{font-size:30px;line-height:1.15;margin:6px 0 4px}.big{font-size:20px;font-weight:600}.mute{color:var(--mute)}"
            ".card{background:var(--card);border-radius:22px;padding:16px;margin-top:18px}"
            ".bar{height:8px;border-radius:4px;background:var(--line);overflow:hidden;margin-top:14px}"
            ".bar i{display:block;height:100%;background:var(--brand)}"
            ".b{display:inline-block;min-width:26px;padding:2px 7px;border-radius:13px;font-weight:700;font-size:14px;text-align:center;margin-right:6px}"
            ".step{display:flex;gap:12px;padding:8px 0;border-top:1px solid var(--line)}.step:first-child{border-top:0}"
            ".step b{width:48px;font-variant-numeric:tabular-nums}footer{margin-top:18px;font-size:13px}</style></head><body><main>"
            '<div class="brand">OptiGo</div>')
    if not view:
        return (head + "<h1>Ce trajet est terminé</h1><p class=\"mute\">Le lien s’éteint à l’arrivée, ou quand le trajet "
                "est arrêté.</p></main></body></html>")
    phase = view.get("phase")
    title = (f"{who} part bientôt" if phase == "before" else f"{who} est arrivé·e" if phase == "arrived" else f"{who} est en route") if who else (
        "Bientôt en route" if phase == "before" else "Arrivé" if phase == "arrived" else "En route")
    to = e(str(view.get("to") or ""))
    if phase == "before":
        big = f"Départ dans {view.get('leave_in', 0)} min" if view.get("leave_in") else "Départ maintenant"
    elif phase == "ride":
        big = f"Arrivée vers {e(str(view.get('arr') or ''))}"
    else:
        big = f"Arrivé à {to}" if to else "Arrivé"
    sub = f"vers {to}" if to and phase != "arrived" else ""
    cur = view.get("line") or {}
    now_line = ""
    if phase == "ride" and cur.get("code"):
        alight = e(str(view.get("alight") or ""))
        now_line = f'<p>{_badge(cur)} jusqu’à {alight}</p>' if alight else f"<p>{_badge(cur)}</p>"
    badges = "".join(_badge(x) for x in legs[:8] if isinstance(x, dict) and x.get("code"))
    steps = "".join(f'<div class="step"><b>{e(str(x.get("t") or ""))}</b><span>{e(str(x.get("label") or ""))}</span></div>' for x in view.get("steps") or [])
    pct = int(round(float(view.get("progress") or 0) * 100))
    return (head + f"<h1>{title}</h1><div class=\"big\">{big}</div><div class=\"mute\">{sub}</div>"
            f'<div class="bar"><i style="width:{pct}%"></i></div>{now_line}'
            f'<div class="card"><p style="margin-top:0">{badges}</p>{steps}</div>'
            f'<footer class="mute">Mis à jour à {e(updated)}. La page se met à jour toute seule ; le lien s’éteint à l’arrivée.</footer>'
            "</main></body></html>")


def _badge(x: dict) -> str:
    from html import escape as e
    bg = x.get("color") if _HEX.match(str(x.get("color") or "")) else "#8E8E93"
    fg = x.get("text_color") if _HEX.match(str(x.get("text_color") or "")) else "#FFFFFF"
    return f'<span class="b" style="background:{bg};color:{fg}">{e(str(x.get("code"))[:8])}</span>'


def fireflies_step(alarms: list, now: datetime) -> tuple:
    """10.0 (Labo, « Lucioles ») : (étape, prochain passage) d'après le prochain réveil allumé. Étapes 1 à 5 de 30 à 5 min
    avant (une toutes les 5 min : le fond noir s'éclaircit), 6 les 5 dernières minutes (fond blanc), 0 sinon. Le
    prochain passage : le début de la demi-heure (si le réveil est dans les 6 h), puis chaque palier de 5 minutes."""
    rings = []
    for a in alarms or []:
        if not isinstance(a, dict) or not a.get("enabled"):
            continue
        adj = a.get("adjusted") if isinstance(a.get("adjusted"), dict) else {}
        iso = adj.get("ring") or a.get("next")
        try:
            r = datetime.fromisoformat(str(iso))
        except (TypeError, ValueError):
            continue
        if r.tzinfo is not None and r > now:
            rings.append(r)
    if not rings:
        return 0, None
    ring = min(rings)
    left = (ring - now).total_seconds()
    if left > 30 * 60:
        return 0, (ring - timedelta(minutes=30)) if left <= 6 * 3600 else None
    level = max(1, min(6, 7 - math.ceil(left / 300)))  # (25, 30] min : 1 … (0, 5] min : 6
    k = math.ceil(left / 300) - 1  # le palier suivant : réveil − k × 5 min
    return level, (ring - timedelta(seconds=300 * k)) if k >= 1 else None


# 10.0 (Labo, « Prévision du retard ») : ce que les passages en direct ont montré, heure par heure. Chaque fois qu'un
# passage est sur le point de partir (dans les 3 minutes), l'écart entre l'heure en direct et l'heure prévue est noté,
# par ligne, arrêt, jour de la semaine et heure ; au bout de quelques semaines, « Ce bus a souvent 4 min de retard le
# jeudi matin », et l'heure corrigée.
def delay_sample(dep: dict, now: datetime) -> Optional[int]:
    """Le retard (en minutes, de −5 à 60) d'un passage sur le point de partir, s'il a une heure prévue et une en direct."""
    t, aimed = dep.get("time"), dep.get("aimed")
    if not dep.get("realtime") or not isinstance(t, datetime) or not isinstance(aimed, datetime):
        return None
    if not 0 <= (t - now).total_seconds() <= 180:
        return None
    return max(-5, min(60, round((t - aimed).total_seconds() / 60)))


def day_part(h: int) -> str:
    return "matin" if 5 <= h < 12 else "après-midi" if 12 <= h < 18 else "soir" if 18 <= h < 23 else "nuit"


DAYS_NAMES = ["lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi", "dimanche"]


def delay_hint_from(doc: Optional[dict], weekday: int, hour: int, min_samples: int = 6) -> Optional[dict]:
    """Le retard habituel à retenir pour ce créneau (au moins `min_samples` passages, 2 minutes en moyenne), sinon None."""
    if not doc:
        return None
    n = float(doc.get("n") or 0)
    if n < min_samples:
        return None
    mean = float(doc.get("sum") or 0) / n
    if mean < 1.5:
        return None
    return {"minutes": int(round(mean)), "day": DAYS_NAMES[weekday], "part": day_part(hour), "n": int(n)}


# ---------------------------------------------------------------- 10.0 : easter eggs de l'objet (calculs purs)
SNOW_CODES = {71, 73, 75, 77, 85, 86}  # codes météo WMO de la neige


def ascii_caps(s: str, n: int) -> str:
    """En capitales sans accents (les palettes de l'objet n'ont que l'alphabet de base), coupé à n lettres."""
    import unicodedata
    t = unicodedata.normalize("NFD", str(s or "").replace("’", "'")).encode("ascii", "ignore").decode().upper()
    t = re.sub(r"[^A-Z0-9 '\-]", " ", t)
    return re.sub(r" +", " ", t).strip()[:n]


def flap_rows(entries: list, limit: int = 4) -> list:
    """Le tableau à palettes : [ligne, destination, minutes] des prochains départs (3, 13 et 2 lettres)."""
    rows = []
    for e in entries or []:
        if not isinstance(e, dict) or e.get("state") != "ok":
            continue
        m = e.get("minutes")
        rows.append([ascii_caps((e.get("line") or {}).get("code", ""), 3), ascii_caps(e.get("destination") or e.get("direction") or "", 13),
                     "--" if m is None else ("99" if m > 99 else str(m))])
        if len(rows) >= limit:
            break
    return rows or [["", "QUAI D HEURE", ""]]


def first_snow_day(weather_code: Optional[int], today: str, known: Optional[str], season_start: str) -> Optional[str]:
    """Le jour de la première neige de l'hiver : celui déjà connu s'il est de cet hiver, sinon aujourd'hui s'il neige
    (de novembre à avril), sinon rien. Les dates sont « AAAA-MM-JJ » ; season_start : le 1er septembre de l'hiver."""
    if known and known >= season_start:
        return known
    month = int(today[5:7])
    if weather_code in SNOW_CODES and (month >= 11 or month <= 4):
        return today
    return None


def season_start(today: str) -> str:
    y, m = int(today[:4]), int(today[5:7])
    return f"{y if m >= 9 else y - 1}-09-01"


def ghost_departure(entries: list) -> list:
    """Le 1er avril : un départ fantôme en tête de la case, « Ligne 0 → La Lune · 3 min » (la case garde sa taille)."""
    if not entries:
        return entries
    ghost = {**entries[0], "id": "ghost", "mode": "metro", "line": {"id": "ghost", "code": "0", "color": "#B8860B", "text_color": "#FFFFFF", "mode": "metro"},
             "direction": "La Lune", "destination": "La Lune", "minutes": 3, "time": None, "leave": 0, "following": [], "state": "ok",
             "realtime": False, "warn": False}
    return [ghost, *entries[:-1]] if len(entries) > 1 else [ghost]


TIMETABLE_DAYS = ("week", "sat", "sun")


def timetable_day(kind: str, today: Any) -> Any:
    """Le jour à montrer pour une fiche horaire : aujourd'hui s'il est du bon type, sinon le prochain (semaine = du
    lundi au vendredi, samedi, dimanche)."""
    for i in range(7):
        d = today + timedelta(days=i)
        wd = d.weekday()
        if (kind == "week" and wd < 5) or (kind == "sat" and wd == 5) or (kind == "sun" and wd == 6):
            return d
    return today


def timetable_view(secs: list, now_sec: Optional[int] = None) -> dict:
    """Les passages d'une journée de service (secondes depuis minuit ; au-delà de 24 h pour ceux d'après minuit) rangés
    par heure, dans l'ordre de la journée (les passages de 0 h et 1 h du matin à la fin) : [{"h": 5, "m": [32, 47]}, …],
    le premier, le dernier et, si `now_sec` est donné (aujourd'hui), le prochain passage {"h", "m"}."""
    s = sorted({int(x) for x in secs if isinstance(x, (int, float)) and 0 <= x < 30 * 3600})
    rows: list[dict] = []
    for x in s:
        h, m = divmod(x // 60, 60)
        if rows and rows[-1]["k"] == h:
            if rows[-1]["m"][-1] != m:
                rows[-1]["m"].append(m)
        else:
            rows.append({"k": h, "h": h % 24, "m": [m]})

    def fmt(x: int) -> str:
        return f"{(x // 3600) % 24}:{(x // 60) % 60:02d}"

    nxt = next((x for x in s if x >= now_sec), None) if now_sec is not None else None
    return {"hours": [{"h": r["h"], "m": r["m"]} for r in rows], "first": fmt(s[0]) if s else None,
            "last": fmt(s[-1]) if s else None, "count": len(s),
            "next": {"h": (nxt // 3600) % 24, "m": (nxt // 60) % 60} if nxt is not None else None,
            "bands": timetable_bands(s, now_sec)}


# V10, point 17 : un métro ou un tram se lit en fréquence. La journée en tranches (jusqu'à 7 h, l'heure de pointe du
# matin, la journée, celle du soir, la soirée), et pour chacune l'écart entre deux passages : « toutes les 2 min »,
# « toutes les 4 à 6 min » (du quart le plus serré au quart le plus large, pour qu'un trou isolé ne compte pas).
BAND_EDGES = (7 * 3600, 9 * 3600 + 1800, 16 * 3600 + 1800, 20 * 3600)


def timetable_bands(s: list, now_sec: Optional[int] = None) -> list[dict]:
    if len(s) < 3:
        return []

    def fmt(x: int) -> str:
        return f"{(x // 3600) % 24}:{(x // 60) % 60:02d}"

    edges = [s[0], *[e for e in BAND_EDGES if s[0] < e < s[-1]], s[-1] + 1]
    out = []
    for a, b in zip(edges, edges[1:]):
        inside = [x for x in s if a <= x < b]
        gaps = sorted(round((y - x) / 60) for x, y in zip(inside, inside[1:]) if y > x)
        if not gaps:
            continue
        lo, hi = gaps[len(gaps) // 4], gaps[(len(gaps) * 3) // 4]
        lo, hi = max(1, lo), max(1, hi)
        end = min(b, s[-1])
        out.append({"from": fmt(a), "to": fmt(end), "lo": lo, "hi": hi,
                    "now": now_sec is not None and a <= now_sec < b})
    return out


# ---------------------------------------------------------------- 10.0 : la barre d'info de l'objet
# V14 (OBJ-02, maquette A validée le 22/12) : une seule place au pied de l'écran, le plus urgent gagne :
#   1. une ligne coupée ; 2. un rendez-vous dans l'heure ; 3. une autre perturbation ; 4. l'agenda ou le mot du jour, sur
#   le trait (« band »). Jamais deux à la fois : le bandeau mordait sur l'agenda. La phrase est écrite pour tenir.
INFO_BAR_PERIOD = 300
CUT_LEVEL = 3            # la ligne est coupée
GRAVE_LEVEL = 2          # alert_level : 2 « très perturbé », 3 « trafic interrompu »
INFO_LEADS = (0, 10, 15, 20, 30, 45, 60)  # minutes pour aller au rendez-vous (0 : pas d'heure de départ)


def alert_active(a: Any) -> bool:
    """Une alerte qui vaut maintenant (pas des travaux à venir)."""
    return isinstance(a, dict) and not a.get("upcoming")


def alert_grave(a: Any) -> bool:
    return alert_active(a) and int(a.get("level") or 0) >= GRAVE_LEVEL


BAR_CHARS = 46           # ce qui tient sur une ligne du bandeau, même avec le plus grand texte
_STATE = {3: "Trafic interrompu", 2: "Trafic très perturbé"}


def brief_alert(a: dict, end: Optional[str] = None) -> str:
    """La phrase du bandeau : « Interrompu après Porte de Versailles » (`end` : le terminus du moment, quand la ligne
    s'arrête avant), « Interrompu entre A et B », la phrase courte si elle tient, sinon l'état du trafic."""
    level = int(a.get("level") or 0)
    if level >= CUT_LEVEL:
        if end and len(f"Interrompu après {end}") <= BAR_CHARS:
            return f"Interrompu après {end}"
        m = re.search(r"(?i)interrompue? entre (?:les stations )?([^.,;(]+)", short_alert(str(a.get("text") or ""), 400))
        s = f"Interrompu entre {m.group(1).strip()}" if m else ""
        return s if s and " et " in s and len(s) <= BAR_CHARS else _STATE[3]
    s = str(a.get("tiny") or tiny_alert(str(a.get("text") or "")))
    if s and len(s) <= BAR_CHARS:
        return s
    return "Travaux" if (a.get("kind") == "travaux" and level < 2) else _STATE.get(level, "Trafic perturbé")


def alert_where(a: dict, brief: str = "") -> str:
    """V14 (OBJ-03) : l'endroit d'une perturbation, court : « Pigalle - Jules Joffrin », « après Porte de Versailles »,
    ou rien. Écrit à côté du nom de la ligne touchée sur Tableau, Quai et Londres."""
    for s in (brief, short_alert(str(a.get("text") or ""), 400), str(a.get("title") or "")):
        m = re.search(r"(?i)\bentre (?:les stations )?([^.,;:(]+?) et ([^.,;:(]+)", s)
        if m:
            b = re.split(r"(?i)\s(?:jusqu|dès|depuis|en raison|suite|pour|à partir|du \d|le \d|de \d)", m.group(2))[0]
            w = f"{m.group(1).strip()} - {b.strip()}"
            if len(w) <= 44:
                return w
        m = re.search(r"(?i)\baprès ([A-ZÀ-Ý][^.,;:(]+)", s)
        if m and len(m.group(1)) <= 36:
            return f"après {m.group(1).strip()}"
    return ""


def alert_state(a: dict) -> str:
    """Un mot : « Interrompu », « Travaux » ou « Perturbé » (OBJ-03)."""
    level = int(a.get("level") or 0)
    return "Interrompu" if level >= CUT_LEVEL else "Travaux" if a.get("kind") == "travaux" and level < GRAVE_LEVEL else "Perturbé"


def _h(d: datetime) -> str:
    return f"{d.hour} h {d.minute:02d}" if d.minute else f"{d.hour} h"


def _dayname(d: datetime, now: datetime) -> str:
    n = (d.date() - now.date()).days
    return "aujourd’hui" if n == 0 else "demain" if n == 1 else f"{_DAYS_FULL[d.weekday()]} {d.day}" + ("" if n < 7 and d.month == now.month else f" {_MONTHS_FULL[d.month - 1]}")


def alert_period(periods: list, now: datetime) -> Optional[tuple]:
    """La période d'une alerte qui compte maintenant : celle en cours, sinon la prochaine. `periods` : [début, fin] en secondes."""
    ps = [(datetime.fromtimestamp(b, now.tzinfo), datetime.fromtimestamp(e, now.tzinfo)) for b, e in periods or [] if b and e and e > b]
    live = [p for p in ps if p[0] <= now <= p[1]]
    later = sorted(p for p in ps if p[0] > now)
    return live[0] if live else later[0] if later else None


def alert_when(periods: list, now: datetime) -> str:
    """V14 (ALERTE-02) : quand, en clair : « mercredi 23, toute la journée », « aujourd’hui, jusqu’à 15 h 30 »,
    « demain, de 22 h 30 à 1 h », « jusqu’au vendredi 26 ». Rien si on ne sait pas."""
    p = alert_period(periods, now)
    if not p:
        return ""
    b, e = p
    live = b <= now
    last = e - timedelta(hours=5)  # une nuit appartient au jour où elle commence
    if live:
        if (last.date() - now.date()).days > 60:
            return "en ce moment"
        if last.date() > now.date():
            return f"jusqu’au {_DAYS_FULL[last.weekday()]} {last.day} {_MONTHS_FULL[last.month - 1]}"
        return "aujourd’hui, jusqu’à la fin du service" if e.hour in (0, 1, 2, 3, 4) or (e.hour, e.minute) >= (23, 30) else f"aujourd’hui, jusqu’à {_h(e)}"
    day = _dayname(b, now)
    if last.date() > (b - timedelta(hours=3)).date():
        return f"{'du ' + day if day[0].isalpha() and day not in ('demain', 'aujourd’hui') else 'de ' + day} au {_DAYS_FULL[last.weekday()]} {last.day} {_MONTHS_FULL[last.month - 1]}"
    if b.hour < 6 and (e.date() > b.date() or e.hour >= 23):
        return f"{day}, toute la journée"
    return f"{day}, de {_h(b)} à {_h(e)}"


def alert_title(a: dict, now: datetime) -> str:
    """« Très perturbé demain », « Interrompu », « Travaux ce soir » (ALERTE-02)."""
    word = alert_state(a)
    if word == "Perturbé" and int(a.get("level") or 0) == GRAVE_LEVEL:
        word = "Très perturbé"
    p = alert_period(a.get("periods") or [], now)
    if not p or p[0] <= now:
        return word
    n = (p[0].date() - now.date()).days
    return f"{word} {'ce soir' if n == 0 and p[0].hour >= 17 else 'aujourd’hui' if n == 0 else 'demain' if n == 1 else _dayname(p[0], now)}"


def alert_head(a: dict) -> str:
    """« Ligne 12 perturbée », « RER A interrompu », « Travaux · Bus 40 » (OBJ-03)."""
    lab = str(next(iter(a.get("line_labels") or []), "") or next(iter(a.get("line_codes") or []), ""))
    state = alert_state(a)
    if not lab:
        return {"Travaux": "Travaux", "Interrompu": "Trafic interrompu"}.get(state, "Trafic perturbé")
    metro = re.fullmatch(r"M?(\d+(?: ?bis|b)?)", lab)
    name = f"Ligne {metro.group(1)}" if metro else lab
    return f"Travaux · {name}" if state == "Travaux" else f"{name} {state.lower()}{'e' if metro else ''}"


def info_bar(alerts: list, events: list, now: datetime, tz: Any, alerts_on: bool = True, lead: int = 20,
             band: Optional[str] = None, horizon_s: int = 3600, ends: Optional[dict] = None) -> dict:
    """La barre d'info : une info au plus, la plus urgente, et le mot du jour qui va sur le trait quand il n'y en a pas
    (`band`). `events` : rendez-vous de l'agenda ({title, start, end?, all_day?}) ; `ends` : le terminus du moment des
    lignes coupées ({identifiant de ligne: nom})."""
    live = [a for a in alerts or [] if alert_active(a) and int(a.get("level") or 0) >= 1] if alerts_on else []
    live.sort(key=lambda a: -int(a.get("level") or 0))  # tri stable : à gravité égale, l'ordre de mes lignes

    def alert_item(a: dict) -> dict:
        end = next((ends[x] for x in a.get("lines") or [] if ends and x in ends), None)
        brief = brief_alert(a, end)
        return {"kind": "alert", "cause": a.get("kind") or "perturbation", "title": a.get("title") or "", "text": str(a.get("text") or ""),
                "short": brief, "tiny": brief, "line_codes": list(a.get("line_codes") or []), "level": int(a.get("level") or 1),
                "state": alert_state(a), "head": alert_head(a), "where": alert_where(a, brief)}

    def event_item(e: dict) -> dict:
        st = datetime.fromtimestamp(int(e["start"]), tz)
        item = {"kind": "event", "time": f"{st.hour}:{st.minute:02d}", "title": str(e.get("title") or "")[:60],
                "start": int(e["start"]), "leave": None, "leave_ts": None}
        if lead and lead > 0:
            lv = int(e["start"]) - int(lead) * 60
            lt = datetime.fromtimestamp(lv, tz)
            item["leave"], item["leave_ts"] = f"{lt.hour}:{lt.minute:02d}", lv
        return item

    now_ts = int(now.timestamp())
    soon = sorted((e for e in events or [] if isinstance(e, dict) and not e.get("all_day")
                   and isinstance(e.get("start"), (int, float)) and now_ts < e["start"] <= now_ts + horizon_s),
                  key=lambda e: e["start"])
    item = (alert_item(live[0]) if live and int(live[0].get("level") or 0) >= CUT_LEVEL
            else event_item(soon[0]) if soon else alert_item(live[0]) if live else None)
    out = {"items": [item] if item else [], "period": INFO_BAR_PERIOD, "band": None if item else band}
    # V14 (OBJ-03) : l'autre info, pour Tableau à une ligne où chacune a sa place (les autres écrans n'en montrent qu'une)
    if live and soon and item:
        out["also"] = event_item(soon[0]) if item["kind"] == "alert" else alert_item(live[0])
    return out


def disrupted_lines(alerts: list) -> tuple[set, set]:
    """Lignes perturbées maintenant (perturbation légère ou grave) : leurs identifiants, et les codes des alertes
    qui n'en donnent pas (en secours). Les travaux à venir et les simples informations ne comptent pas."""
    ids: set = set()
    codes: set = set()
    for a in alerts or []:
        if not alert_active(a) or int(a.get("level") or 0) < 1:
            continue
        if a.get("lines"):
            ids.update(str(x) for x in a["lines"])
        else:
            codes.update(str(c) for c in a.get("line_codes") or [])
    return ids, codes


def line_warn(line: Optional[dict], keys: tuple[set, set]) -> bool:
    """La ligne d'une case est-elle perturbée ? (« warn » : le petit ⚠ dans la case)"""
    if not isinstance(line, dict):
        return False
    ids, codes = keys
    return str(line.get("id") or "") in ids or (bool(codes) and str(line.get("code") or "") in codes)


# ---------------------------------------------------------------- 10.0 : page Police
def text_step_of(step: int, screen_text: str) -> int:
    """Taille du texte de l'objet, de 1 à 6 (3 : d'origine, 5 : l'ancien « Grand ») : le cran choisi dans la page
    Police, sinon l'ancien réglage « Normale / Grande »."""
    return step if isinstance(step, int) and 1 <= step <= 6 else (5 if screen_text == "grand" else 3)


# ---------------------------------------------------------------- 10.0 (V10, point A) : changer l'objet de serveur
def device_api_url(raw: Optional[str]) -> Optional[str]:
    """L'adresse que le serveur donne à l'objet dans /sync (champ « api », programme 35 et plus), d'après la variable
    DEVICE_API_URL : « https://62.83.133.222.sslip.io » ou la même avec /api. None si elle est vide ou mal formée
    (pas de https, espaces, guillemets) : l'objet garde alors son adresse."""
    u = (raw or "").strip().rstrip("/")
    if not u:
        return None
    if not u.endswith("/api"):
        u += "/api"
    if not re.fullmatch(r"https://[A-Za-z0-9.\-]+(:\d{1,5})?(/[A-Za-z0-9._\-]+)*/api", u) or len(u) > 120:
        return None
    return u



# ---------------------------------------------------------------- V10, point 17 : les trains, un par colonne
def route_tables(data: dict, station_id: str, station_name: str, names: Optional[list[str]] = None) -> list[dict]:
    """Les grilles d'une ligne de train (RER, Transilien, TER) depuis une station, d'après « route_schedules » de Navitia :
    une colonne par train (son code mission : ZEUS, QIKY…), une ligne par arrêt à partir de la station, « None » là où
    le train ne s'arrête pas. Seulement les trains qui s'arrêtent à la station ; `names` : un seul sens."""
    out = []
    for rs in data.get("route_schedules") or []:
        di = rs.get("display_informations") or {}
        dest = di.get("direction") or ""
        if names and not matches_direction(dest, names):
            continue
        table = rs.get("table") or {}
        rows = table.get("rows") or []
        heads = table.get("headers") or []

        def is_here(r: dict) -> bool:
            sp = r.get("stop_point") or {}
            sa = sp.get("stop_area") or {}
            return sa.get("id") == station_id or _dnorm(sp.get("name") or "") == _dnorm(station_name)

        i0 = next((i for i, r in enumerate(rows) if is_here(r)), None)
        if i0 is None:
            continue
        rows = rows[i0:]

        def hm(dt: dict) -> Optional[str]:
            v = (dt or {}).get("date_time") or ""
            return f"{int(v[9:11])}:{v[11:13]}" if len(v) >= 13 else None

        trains = []
        for j, h in enumerate(heads):
            times = [hm((r.get("date_times") or [{}] * (j + 1))[j] if j < len(r.get("date_times") or []) else {}) for r in rows]
            if not times or times[0] is None:
                continue
            hd = h.get("display_informations") or {}
            trains.append({"code": hd.get("trip_short_name") or hd.get("headsign") or hd.get("name") or "", "times": times})
        # un arrêt où aucun des trains montrés ne s'arrête : on le retire
        keep = [k for k in range(len(rows)) if any(tr["times"][k] for tr in trains)]
        stops = [(rows[k].get("stop_point") or {}).get("name") or "" for k in keep]
        trains = [{"code": tr["code"], "times": [tr["times"][k] for k in keep]} for tr in trains]
        if trains:
            out.append({"direction": dest, "stops": stops, "trains": trains})
    return out


def line_neighbors(data: dict, station_id: str, station_name: str, names: Optional[list[str]] = None) -> Optional[dict]:
    """V12.1 (Mes lieux, le plan de ligne en fondu) : la station d'avant, celle d'après et le terminus, dans le sens
    suivi, d'après « route_schedules » de Navitia (les arrêts y sont dans l'ordre du trajet). None si la station n'y est
    pas. `names` : les noms du sens suivi (sinon le premier sens trouvé)."""
    best = None
    for rs in data.get("route_schedules") or []:
        dest = (rs.get("display_informations") or {}).get("direction") or ""
        if names and not matches_direction(dest, names):
            continue
        rows = (rs.get("table") or {}).get("rows") or []

        def here(r: dict) -> bool:
            sp = r.get("stop_point") or {}
            sa = sp.get("stop_area") or {}
            return sa.get("id") == station_id or _dnorm(sp.get("name") or "") == _dnorm(station_name)

        i0 = next((i for i, r in enumerate(rows) if here(r)), None)
        if i0 is None:
            continue
        nm = [((r.get("stop_point") or {}).get("name") or "") for r in rows]
        best = {"prev": nm[i0 - 1] if i0 > 0 else None, "next": nm[i0 + 1] if i0 + 1 < len(nm) else None,
                "terminus": dest or (nm[-1] if nm else None), "station": nm[i0]}
        break
    return best
