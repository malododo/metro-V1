"""Les écrans (V14, ARCH-01) : créer, lire et régler un écran et son code PIN, ses lieux, ses lignes, ses images, son
trajet en cours, ses sauvegardes, et ce que l'objet affiche. Mêmes adresses (/api/devices/…, /api/device/…).

Les modèles, les caches et ce qui sert à plusieurs domaines restent dans server.py : on les lit par `S`, au moment de
l'appel. Chargé à la fin de server.py, comme comptes_routes.py.
"""
import alarms as alarm_logic
import asyncio
import base64
import departs
import guard
import hashlib
import hmac
import httpx
import json
import math
import os
import re
import secrets
import time
import tripplan
import unicodedata
from bson import ObjectId
from datetime import datetime, timedelta, timezone
from fastapi import APIRouter, HTTPException, Header, Request
from fastapi.responses import PlainTextResponse, Response
from fetes import fete_du_jour
from pathlib import Path
from pydantic import ValidationError
from transit import MAIN_ID, MAX_ALARMS, alert_state, alert_where, append_battery_log, battery_estimate, battery_shown, battery_view, birthday_text, birthdays_on, clean_alert_text, clean_order, clock_style_for, delay_hint_from, device_api_url, disrupted_lines, event_label, fireflies_step, first_snow_day, flap_rows, ghost_departure, info_bar, line_warn, matches_direction, message_left_minutes, mine_or_default, moon_phase, next_alarm, next_birthdays, order_entries, parse_hhmm, pause_remaining_minutes, precip_text, scheduled_screen, season_start, short_alert, shown_count, soonest, summarize_departures, sun_times, text_step_of, tiny_alert, traffic_adjusted, trip_view, upcoming_events, velib_view, visible_entries, walk_for_stop
from typing import Any, List, Literal, Optional
from zoneinfo import ZoneInfo

import server as S

router = APIRouter()


def profile_shown_count(p: "Profile") -> int:
    return shown_count(p.transport_count, [p.main_visible] + [x.visible for x in p.extras])


def my_layout(p: "Profile") -> List[S.Widget]:
    """Les cases de « Sur mesure » : celles à l'écran, sinon les dernières gardées, sinon quatre cases de départ."""
    if p.widgets is not None and p.sur_mesure is not False:
        return p.widgets
    if p.my_widgets:
        return p.my_widgets
    return [S.Widget(id="m-transit", type="transit", x=0, y=0, w=2, h=2, settings={"count": 1}),
            S.Widget(id="m-agenda", type="agenda", x=2, y=0, w=2, h=2),
            S.Widget(id="m-clock", type="clock", x=0, y=2, w=2, h=2, settings={"show_date": True}),
            S.Widget(id="m-weather", type="weather", x=2, y=2, w=2, h=2, settings={"mode": "hourly"})]


def default_home_widgets(p: "Profile") -> List[S.Widget]:
    """Écran Maison par défaut : l'agenda en grand, la météo, les tâches de la maison, le mois, les anniversaires."""
    return [
        S.Widget(id="agenda", type="agenda", x=0, y=0, w=2, h=4),
        S.Widget(id="weather", type="weather", x=2, y=0, w=2, h=1, settings={"mode": "day"}),
        S.Widget(id="chores", type="chores", x=2, y=1, w=2, h=2, settings={"items": []}),
        S.Widget(id="birthday", type="birthday", x=2, y=3, w=2, h=1),
    ]


def default_widgets(p: "Profile") -> List[S.Widget]:
    """Mode Transport par défaut : 1, 2 ou 3 transports (mise en page dédiée à chaque nombre) + heure et météo en bas."""
    city = S.CITIES.get(p.timezone, "Paris")
    return [
        S.Widget(id="transit", type="transit", x=0, y=0, w=4, h=3, settings={"count": S.profile_shown_count(p)}),
        S.Widget(id="clock", type="clock", x=0, y=3, w=2, h=1, settings={"city": city, "timezone": p.timezone}),
        S.Widget(id="weather", type="weather", x=2, y=3, w=2, h=1, settings={"mode": p.weather_mode}),
    ]


def easter(year: int):
    a, b, c = year % 19, year // 100, year % 100
    d, e = b // 4, b % 4
    f = (b + 8) // 25
    g = (b - f + 1) // 3
    h = (19 * a + b - d - g + 15) % 30
    i, k = c // 4, c % 4
    l = (32 + 2 * e + 2 * i - h - k) % 7
    m = (a + 11 * h + 22 * l) // 451
    month = (h + l - 7 * m + 114) // 31
    day = ((h + l - 7 * m + 114) % 31) + 1
    return datetime(year, month, day).date()


def is_french_holiday(d) -> bool:
    fixed = {(1, 1), (5, 1), (5, 8), (7, 14), (8, 15), (11, 1), (11, 11), (12, 25)}
    if (d.month, d.day) in fixed:
        return True
    e = S.easter(d.year)
    return d in (e + timedelta(days=1), e + timedelta(days=39), e + timedelta(days=50))


def is_rest_day(d) -> bool:
    return d.weekday() >= 5 or S.is_french_holiday(d)


def effective_profile(dev: "Device", now: datetime) -> str:
    """Auto switch: show the Travail journey during the chosen evening window on working days."""
    if (dev.auto_switch and dev.profiles.get("work") and dev.profiles["work"].station
            and not S.is_rest_day(now.date()) and S.in_quiet(now, dev.work_start, dev.work_end)):
        return "work"
    if dev.auto_switch and dev.profiles.get("home") and dev.profiles["home"].station:
        return "home"
    return dev.active_profile


def walk_from(origin, station, pace: str, manual: int = 0, known: int = 0) -> tuple[int, bool]:
    """Minutes de marche d'un lieu jusqu'à un arrêt, mesurées ici : la distance envoyée par le téléphone peut venir
    d'une recherche faite ailleurs (une station choisie à l'autre bout de la France comptait 4 min de marche).
    Renvoie (minutes, à pied ?) ; (0, False) quand l'arrêt est trop loin du lieu pour y aller à pied.
    origin None (aucun vrai lieu connu) : on garde le temps déjà connu (known), sinon la distance de l'arrêt."""
    if manual and manual > 0:
        return manual, True
    if origin is None and known and known > 0:
        return known, True
    if origin is not None and station is not None and station.lat is not None and origin.lat is not None:
        d = S.haversine_m(origin.lat, origin.lon, station.lat, station.lon)
    else:
        d = float(getattr(station, "distance_m", 0) or 0)
    if d > S.WALK_MAX_M:
        return 0, False
    return S.walk_minutes(d, pace), True


def dir_core(s: str) -> str:
    """V11 : le cœur d'un nom de terminus (« Gare Saint-Lazare » et « Paris Saint-Lazare » → « saintlazare »)."""
    s = re.sub(r"\(.*?\)", "", s or "")
    s = unicodedata.normalize("NFKD", s).encode("ascii", "ignore").decode().lower()
    s = re.sub(r"[^a-z0-9]+", " ", s).replace("st ", "saint ").replace("ste ", "sainte ")
    return re.sub(r"[^a-z0-9]", "", S.DIR_FILLER.sub(" ", s))


def dir_words(s: str) -> set:
    """Les mots d'un nom de terminus, sans les mots de liaison (« Funiculaire de Montmartre - Gare haute » →
    {funiculaire, montmartre, haute})."""
    s = re.sub(r"\(.*?\)", "", s or "")
    s = unicodedata.normalize("NFKD", s).encode("ascii", "ignore").decode().lower()
    s = re.sub(r"[^a-z0-9]+", " ", s).replace("st ", "saint ").replace("ste ", "sainte ")
    return {w for w in S.DIR_FILLER.sub(" ", s).split() if w}


def same_direction(a: str, b: str) -> bool:
    na, nb = S.norm(a), S.norm(b)
    if na and nb and (na in nb or nb in na):
        return True
    ca, cb = S.dir_core(a), S.dir_core(b)  # V11 : « Gare Saint-Lazare » choisi, « Paris Saint-Lazare » annoncé
    if len(ca) >= 4 and ca == cb:
        return True
    # V11 : « Funiculaire de Montmartre - Gare haute » choisi, « Funiculaire Gare haute » annoncé par PRIM : tous les mots
    # du nom le plus court sont dans l'autre (au moins un mot de 5 lettres, pour ne pas confondre deux terminus)
    wa, wb = S.dir_words(a), S.dir_words(b)
    small, big = (wa, wb) if len(wa) <= len(wb) else (wb, wa)
    return bool(small) and small <= big and any(len(w) >= 5 for w in small)


def in_quiet(now: datetime, start: str, end: str) -> bool:
    def m(s):
        h, mi = s.split(":")
        return int(h) * 60 + int(mi)
    cur, s, e = now.hour * 60 + now.minute, m(start), m(end)
    if s == e:
        return False
    return s <= cur < e if s < e else (cur >= s or cur < e)


async def prim_directions(station_id: str, line_id: str) -> List[str]:
    data = await S.prim_get(f"/v2/navitia/stop_areas/{station_id}/lines/{line_id}/routes", {"depth": 1})
    names = []
    for r in data.get("routes", []):
        d = r.get("direction", {})
        n = (d.get("stop_area") or {}).get("name") or d.get("name") or r.get("name")
        n = re.sub(r"\s*\(.*?\)\s*$", "", n or "").strip()
        if n and not any(S.norm(n) == S.norm(x) for x in names):
            names.append(n)
    return names


def weather_view(raw: dict) -> dict:
    """Public weather payload; hours/halves are computed in the weather location's local time."""
    tz = ZoneInfo(raw.get("_tz", "Europe/Paris"))
    now = datetime.now(tz)
    hours = [(datetime.fromisoformat(t), temp, code) for t, temp, code in raw["_hours"]]
    target = now.date() + (timedelta(days=1) if now.hour >= 18 else timedelta())  # evening → tomorrow
    out = {k: v for k, v in raw.items() if not k.startswith("_")}
    out["halves"] = [{"label": label, **S._wx(temp, code)}
                     for label, hour in (("Matin", 9), ("Après-midi", 15))
                     for (t, temp, code) in hours if t.date() == target and t.hour == hour]
    start = now.replace(minute=0, second=0, microsecond=0)
    out["hourly"] = [{"label": f"{t.hour}h", **S._wx(temp, code)} for t, temp, code in hours if t >= start][:8]
    out["precip"] = precip_text([(t, code) for t, temp, code in hours if start <= t < start + timedelta(hours=12)])
    # V14 (Chevet, « Pluie dans l'heure ») : la pluie de l'heure en cours ou de la suivante
    out["rain_hour"] = precip_text([(t, code) for t, temp, code in hours if start <= t < start + timedelta(hours=2)])
    return out


CHORE_ICONS = (("poubelle|tri |recycl|verre|déchet|encombrant", "trash"), ("plante|arros|jardin|fleur|pelouse", "sprout"),
               ("lessive|linge|repass|machine", "shirt"), ("course|marché|supermarché", "cart"), ("vaisselle|cuisine|repas|dîner", "food"),
               ("chat|chien|litière|poisson|promen", "paw"), ("lit|draps|chambre", "bed"),
               ("ménage|aspirat|salle de bain|nettoy|poussière|toilette|douche|sol|vitre", "brush"))


def chore_icon(title: str) -> str:
    """Le dessin d'une tâche de la maison, d'après ses mots (OBJ-05) ; « check » sinon."""
    t = str(title or "").lower() + " "
    return next((ic for words, ic in CHORE_ICONS if re.search(words, t)), "check")


def alert_rows(lines: list, items: list) -> List[dict]:
    """Case « Info trafic » : une rangée par ligne affichée (les lignes touchées d'abord), sans doublon."""
    out, seen = [], set()
    for ln in lines:
        if ln.id in seen:
            continue
        seen.add(ln.id)
        a = next((x for x in items if ln.id in (x.get("lines") or []) or (not x.get("lines") and ln.code in (x.get("line_codes") or []))), None)
        row = {"code": ln.code, "mode": ln.mode, "k": "Normal", "t": "Trafic normal", "s": ""}
        if a:
            st = alert_state(a)
            row.update(k=st, t={"Interrompu": "Trafic interrompu", "Travaux": "Travaux"}.get(st, "Trafic perturbé"),
                       s=S.screen_text(str(a.get("short") or a.get("text") or ""))[:110], w=S.screen_text(alert_where(a)))
        out.append(row)
    return sorted(out, key=lambda r: r["k"] == "Normal")[:4]


def month_next(view: dict, today, tz) -> List[dict]:
    """Case « Mois » : les deux prochains rendez-vous après aujourd'hui, à côté du calendrier (OBJ-05)."""
    out = []
    for e in sorted(view.get("_dev_agenda") or [], key=lambda x: x["start"]):
        d = datetime.fromtimestamp(e["start"], tz).date()
        if today < d <= today + timedelta(days=31):
            out.append({"d": f"{S.DAYS_LONG[d.weekday()]} {d.day}", "t": S.screen_text(str(e.get("title") or ""))[:40]})
    return out[:2]


def sun_frac(sun: dict, local: datetime) -> Optional[float]:
    """La place du soleil entre son lever et son coucher (0 à 1), rien la nuit."""
    try:
        a, b = (int(h) * 60 + int(m) for h, m in (str(sun[k]).split(":") for k in ("rise", "set")))
    except (KeyError, ValueError):
        return None
    k = (local.hour * 60 + local.minute - a) / max(1, b - a)
    return round(k, 3) if 0 <= k <= 1 else None


def shown_lines(p: "Profile") -> List[S.Line]:
    """Lignes affichées sur l'écran (pour les alertes et le réveil selon le trafic)."""
    if p.transport_count and p.line:
        by_id = {MAIN_ID: p.line, **{x.id: x.line for x in p.extras}}
        order = clean_order(p.stop_order, set(by_id)) + [k for k in by_id if k not in p.stop_order]
        return [by_id[k] for k in order[: S.profile_shown_count(p)]]
    out = [p.line] if p.line and p.main_visible else []
    out += [x.line for x in p.extras if x.visible]
    return out or ([p.line] if p.line else [])


def disruption_reason(alerts: List[dict]) -> Optional[str]:
    """Texte court quand une ligne affichée est perturbée maintenant (les travaux à venir ne comptent pas)."""
    now_alerts = [a for a in alerts if not a.get("upcoming") and a.get("kind") == "perturbation"]
    if not now_alerts:
        return None
    labels = list(dict.fromkeys(l for a in now_alerts for l in a.get("line_labels", a.get("line_codes", []))))
    return "Trafic perturbé" + (f" · {', '.join(labels[:2])}" if labels else "")


async def get_alerts(station: S.Station, line: S.Line, scope: str) -> List[dict]:
    if S.prim_key() is None or station.id.startswith("mock:"):
        return []
    try:
        lines = [line] if scope == "line" else ([line] + [l for l in station.lines if l.id != line.id])
        out: List[dict] = []
        for l in lines:
            out.extend(await S._line_alerts(l))
        out.sort(key=lambda a: a["priority"])
        seen, uniq = set(), []
        for a in out:
            if a["text"] not in seen:
                seen.add(a["text"])
                uniq.append(a)
        return uniq[:5]
    except Exception as e:
        S.logger.warning("alerts failed: %s", e)
        return []


async def velib_station(station_id: str) -> Optional[dict]:
    try:
        info = {str(x["station_id"]): x for x in await S.velib_feed("station_information", 3600)}
        status = {str(x["station_id"]): x for x in await S.velib_feed("station_status", 60)}
        if station_id in info:
            return velib_view(info[station_id], status.get(station_id))
    except Exception as e:
        S.logger.warning("Vélib' indisponible : %s", e)
    return S.mock_velib(station_id)


async def air_view(lat: float, lon: float) -> dict:
    """Qualité de l'air (indice européen, Open-Meteo, sans clé) et pollens présents."""
    key = f"air:{round(lat, 2)}:{round(lon, 2)}"
    if (c := S.cache_get(key)) is not None:
        return c
    out = {"label": "Qualité de l'air", "g": "w", "empty": "Indisponible pour le moment"}
    try:
        async with httpx.AsyncClient(timeout=8) as hc:
            r = await hc.get("https://air-quality-api.open-meteo.com/v1/air-quality",
                             params={"latitude": lat, "longitude": lon, "timezone": "auto",
                                     "current": "european_aqi,pm2_5,pm10,ozone," + ",".join(S.POLLENS)})
        cur = r.json().get("current") or {}
        aqi = cur.get("european_aqi")
        if aqi is not None:
            word = next(w for lim, w in S.AQI_LEVELS if aqi <= lim)
            rows = []
            for k, name in S.POLLENS.items():
                v = cur.get(k)
                if v and v >= 10:  # grains/m³ : au-dessus de 10, ça se sent
                    rows.append({"l": name, "r": "élevé" if v >= 50 else "moyen"})
            pm, o3 = cur.get("pm2_5"), cur.get("ozone")
            level = next(i for i, (lim, _) in enumerate(S.AQI_LEVELS, 1) if aqi <= lim)
            # V14 (OBJ-05) : la barre de 1 à 6, les particules, l'ozone et le pollen le plus fort
            top = max(rows, key=lambda r: r["r"] == "élevé") if rows else None
            parts = ([{"l": "Particules fines", "s": "PM2.5", "r": str(round(pm))}] if pm is not None else []) \
                + ([{"l": "Ozone", "r": str(round(o3))}] if o3 is not None else []) \
                + [{"l": f"Pollen : {top['l'].lower()}" if top else "Pollens", "s": "Pollens", "r": top["r"] if top else "aucun"}]
            out = {"label": "Qualité de l'air", "g": "w", "right": f"indice {round(aqi)}", "hero": word,
                   "heroSub": f"Indice {round(aqi)}" + (f" · PM2,5 {round(pm)} µg/m³" if pm is not None else ""),
                   "rows": rows or [{"l": "Pollens", "r": "faibles"}], "strip": f"Air : {word.lower()} ({round(aqi)})"
                   + (f" · {rows[0]['l']} {rows[0]['r']}" if rows else ""), "level": level, "parts": parts,
                   "pollen": f"{top['l']} : {top['r']}" if top else "pas de pollen"}
        S.cache_set(key, out, 1800)
    except Exception as e:  # noqa: BLE001
        S.logger.info("air quality failed: %s", e)
    return out


def french_holidays(year: int) -> list:
    e = S.easter(year)
    out = [(datetime(year, m, d).date(), n) for (m, d), n in S.HOLIDAY_NAMES.items()]
    out += [(e + timedelta(days=1), "Lundi de Pâques"), (e + timedelta(days=39), "Ascension"), (e + timedelta(days=50), "Lundi de Pentecôte")]
    return sorted(out)


def _in_days(n: int) -> str:
    return "aujourd'hui" if n == 0 else "demain" if n == 1 else f"dans {n} jours"


async def school_holidays(zone: str, today) -> list:
    """Vacances scolaires (zone A, B ou C) : calendrier officiel de l'Éducation nationale, gardé une journée."""
    key = f"vacances:{zone}:{today.isoformat()}"
    if (c := S.cache_get(key)) is not None:
        return c
    out = []
    try:
        async with httpx.AsyncClient(timeout=10) as hc:
            r = await hc.get("https://data.education.gouv.fr/api/explore/v2.1/catalog/datasets/fr-en-calendrier-scolaire/records",
                             params={"where": f'zones="Zone {zone}" and end_date>="{today.isoformat()}"',
                                     "order_by": "start_date", "limit": 20, "select": "description,start_date,end_date,population"})
        seen = set()
        for rec in r.json().get("results", []):
            if rec.get("population") not in (None, "-", "Élèves"):
                continue
            start = datetime.fromisoformat(rec["start_date"][:19]).date() + timedelta(days=1)  # « fin des cours » le vendredi soir
            name = rec.get("description", "Vacances")
            if name in seen:
                continue
            seen.add(name)
            out.append((start, name))
        S.cache_set(key, out, 86400)
    except Exception as e:  # noqa: BLE001
        S.logger.info("vacances scolaires : %s", e)
    return out


async def holiday_view(today, zone: str) -> dict:
    zone = zone if zone in ("A", "B", "C") else "C"
    days = [(d, n) for d, n in S.french_holidays(today.year) + S.french_holidays(today.year + 1) if d >= today][:3]
    for d, n in await S.school_holidays(zone, today):
        if d >= today - timedelta(days=16):
            days.append((d, n))
    days.sort()
    rows = [{"l": n, "r": S._in_days((d - today).days) if d >= today else "en cours"} for d, n in days[:5]]
    first = days[0] if days else None
    out = {"label": "Fériés et vacances", "g": "c", "right": f"zone {zone}", "rows": rows[1:] if first else [],
           "empty": "Rien à venir",
           # V14 (OBJ-05) : chaque date en entier, pour les cases de toutes les tailles
           "list": [{"l": n, "d": f"{S.DAYS_SHORT[d.weekday()]} {'1er' if d.day == 1 else d.day} {S.MONTHS_FR[d.month - 1]}",
                     "dl": f"{S.DAYS_LONG[d.weekday()]} {'1er' if d.day == 1 else d.day} {S.MONTHS_LONG[d.month - 1]}", "n": (d - today).days} for d, n in days[:5]]}
    if first:
        n = (first[0] - today).days
        out["hero"] = first[1]
        out["heroSub"] = f"{S.DAYS_LONG[first[0].weekday()]} {first[0].day} {S.MONTHS_FR[first[0].month - 1]} · {S._in_days(n)}" if n >= 0 else "en cours"
        out["strip"] = f"{first[1]} {S._in_days(n)}" if n >= 0 else f"{first[1]} : en cours"
    return out


def countdown_view(s: dict, today) -> dict:
    """Compte à rebours : « Vacances » dans 12 jours (date choisie dans l'appli, chaque année si `yearly`)."""
    title = str(s.get("title") or "Compte à rebours").translate({0x2019: "'", 0x2018: "'", 0x2013: "-", 0x2014: "-"})[:30]
    try:
        target = datetime.strptime(str(s.get("date", "")), "%Y-%m-%d").date()
    except ValueError:
        return {"title": title, "days": None, "date": ""}
    if s.get("yearly") and target < today:
        try:
            target = target.replace(year=today.year if target.replace(year=today.year) >= today else today.year + 1)
        except ValueError:  # 29 février
            target = target.replace(year=today.year + 1, day=28)
    days = (target - today).days
    return {"title": title, "days": days, "date": f"{S.DAYS_SHORT[target.weekday()]} {target.day} {S.MONTHS_FR[target.month - 1]}",
            "date_long": f"{S.DAYS_LONG[target.weekday()]} {target.day} {S.MONTHS_LONG[target.month - 1]}"}


def agenda_view(events: list, now: datetime, tz, limit: int = 4, hours: int = 36) -> list:
    """Prochains rendez-vous, prêts à dessiner : « 14:30 », « Demain » (ou « jeu. 6 »), titre."""
    out = []
    found = upcoming_events(events, int(now.timestamp()), hours * 3600, 60)
    found.sort(key=lambda e: (datetime.fromtimestamp(e["start"], tz).date(), not e.get("all_day", False), e["start"]))
    for e in found[:limit]:
        start = datetime.fromtimestamp(e["start"], tz)
        today = now.astimezone(tz).date()
        day = "" if start.date() == today else ("Demain" if start.date() == today + timedelta(days=1)
                                                 else f"{S.DAYS_SHORT[start.weekday()]} {start.day}")
        out.append({"time": "" if e.get("all_day") else f"{start.hour}:{start.minute:02d}", "day": day,
                    "title": e["title"], "label": event_label(e, now, tz)})
    return out


def wake_time_today(dev: S.Device, local: datetime) -> datetime:
    """Heure du réveil d'aujourd'hui (ou 7:00 sans réveil) : début de la fenêtre « au réveil »."""
    best = None
    for a in dev.alarms:
        if a.enabled and local.weekday() in a.days:
            h, m = map(int, a.time.split(":"))
            t = local.replace(hour=h, minute=m, second=0, microsecond=0)
            best = t if best is None or t < best else best
    return best or local.replace(hour=7, minute=0, second=0, microsecond=0)


def day_band(dev: S.Device, now: datetime, tz, shown: tuple = ()) -> Optional[str]:
    """Petit texte du jour posé sur le trait de l'écran : un anniversaire, sinon le prochain rendez-vous d'aujourd'hui.
    `shown` : cases déjà à l'écran (« agenda », « birthday ») : on ne répète pas ce qu'elles disent."""
    local = now.astimezone(tz)
    if dev.birthday_display != "never" and "birthday" not in shown:
        txt = birthday_text(birthdays_on([b.model_dump() for b in dev.birthdays], local.date()))
        if txt:
            start = S.wake_time_today(dev, local)
            if dev.birthday_display == "day" or start <= local < start + timedelta(hours=1):
                return txt
    if dev.agenda_on_screen and "agenda" not in shown:
        for e in upcoming_events([x.model_dump() for x in dev.agenda], int(now.timestamp()), 12 * 3600, 3):
            st = datetime.fromtimestamp(e["start"], tz)
            if st.date() == local.date() and (e.get("all_day") or st >= local - timedelta(minutes=10)):
                return event_label(e, now, tz)
    special = S.SPECIAL_DAYS.get((local.month, local.day))  # petites surprises du calendrier
    if special:
        return special
    if dev.quote_of_day:
        return S.quote_of_day(local.date())
    return None


def sun_view(p: S.Profile, now: datetime) -> Optional[dict]:
    src = p.address or p.station
    if not src:
        return None
    tz = ZoneInfo(p.timezone)
    rise, sset = sun_times(src.lat, src.lon, now.astimezone(tz).date(), tz)
    if not rise or not sset:
        return None
    local = now.astimezone(tz)
    return {"rise": f"{rise.hour}:{rise.minute:02d}", "set": f"{sset.hour}:{sset.minute:02d}", "night": not (rise <= local < sset)}


def away_view(dev: S.Device, now: datetime, tz) -> Optional[dict]:
    """Mode absence : écran éteint jusqu'au jour du retour (inclus le retour au matin)."""
    if not dev.away_until:
        return None
    try:
        back = datetime.fromisoformat(dev.away_until).replace(tzinfo=tz, hour=6)
    except ValueError:
        return None
    if now >= back:
        return None
    days = ["lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi", "dimanche"]
    months = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"]
    return {"until": int(back.timestamp()), "text": f"De retour le {days[back.weekday()]} {back.day} {months[back.month - 1]}"}


def effective_screen(dev: S.Device, now: datetime) -> tuple[str, str, Optional[datetime]]:
    """Écran à afficher maintenant : choix manuel, ou planning « écran selon l'heure » (sauf choix manuel récent)."""
    sch = dev.screen_schedule
    if not sch.enabled:
        return dev.display_mode, dev.clock_style, None
    mode, nxt = scheduled_screen(sch.model_dump(), now.astimezone(S.dev_tz(dev)))
    if dev.screen_override_until and pause_remaining_minutes(dev.screen_override_until, now) is not None:
        return dev.display_mode, dev.clock_style, nxt
    return mode, dev.clock_style, nxt


def manual_screen_change(dev: S.Device, mode: str, now: datetime) -> None:
    """Choix à la main (appli ou bouton) : il reste prioritaire jusqu'au prochain changement prévu par le planning."""
    dev.display_mode = mode
    if dev.screen_schedule.enabled:
        _, nxt = scheduled_screen(dev.screen_schedule.model_dump(), now.astimezone(S.dev_tz(dev)))
        dev.screen_override_until = nxt.isoformat() if nxt else None


@router.post("/devices/{device_id}")
async def register_device(device_id: str, request: Request = None, x_pin: Optional[str] = Header(default=None)):
    device_id = device_id.upper()
    if not re.fullmatch(r"[A-Z0-9]{6}", device_id):
        raise HTTPException(400, "Invalid pairing code")
    doc = await S.db.devices.find_one({"device_id": device_id})
    if not doc:
        if await S.device_deleted(device_id):  # 10.0 : un écran supprimé ne renaît pas d'un téléphone qui l'avait gardé
            raise HTTPException(410, "Cet écran a été supprimé")
        ip = S.caller_ip(request) if request is not None else "?"
        if not guard.local(ip) and S._new_devices.hit(ip):  # sinon on remplissait la base de faux écrans
            raise HTTPException(429, guard.SLOW_DOWN)
        dev = S.Device(device_id=device_id)
        await S.db.devices.insert_one(dev.to_mongo())
        doc = await S.db.devices.find_one({"device_id": device_id})
    dev = S.Device.from_mongo(doc)
    S.check_pin(dev, x_pin)
    return S.device_public(dev)


@router.get("/devices/{device_id}")
async def get_device(device_id: str, request: Request = None, x_pin: Optional[str] = Header(default=None)):
    dev = await S.load_device(device_id, request)
    S.check_pin(dev, x_pin)
    return S.device_public(dev)


@router.put("/devices/{device_id}")
async def update_device(device_id: str, body: S.DeviceUpdate, request: Request = None, x_pin: Optional[str] = Header(default=None)):
    dev = await S.load_device(device_id, request)
    S.check_pin(dev, x_pin)
    S.mark_live(dev.device_id)
    before = dev.to_mongo()
    # V11 suite, point 4 : une gare (ou un onglet) qui change → son tableau se prépare tout de suite, pour que l'objet,
    # à son prochain passage, n'attende pas le chargement des horaires
    if body.gare:
        asyncio.create_task(S.gare_rows_safe(body.gare.id, datetime.now(S.PARIS), body.gare.board, body.gare.trains))
    if body.active_profile:
        dev.active_profile = body.active_profile
    now = S.dev_now(dev)
    for k in ("auto_switch", "work_start", "work_end", "clock_style", "battery_display", "clock_options", "transport_dark",
              "screen_corners", "refresh_minutes", "auto_dark", "clean_minutes", "birthdays", "birthday_display",
              "agenda_on_screen", "away_alarms", "firmware_update", "screen_font", "transport_style", "london_light", "gare", "battery_style",
              "battery_percent", "sound", "message_daily", "quote_of_day", "photo_when", "screen_text", "light_sensor",
              "music_band", "music_seconds", "card_style", "home_cards", "photo_start", "photo_end", "follow_phone_alarm", "home_enabled", "mail_on",
              "messages_on", "messages_text", "info_alerts", "info_lead", "bold_digits", "labo_fireflies", "labo_ink", "house"):
        if getattr(body, k) is not None:
            setattr(dev, k, getattr(body, k))
    # 10.0 : la taille à 6 crans tient aussi l'ancien réglage à jour (lu par le programme n°23 et les anciennes appli) ;
    # une ancienne appli qui change « Normale / Grande » reprend la main
    if body.text_step is not None:
        dev.text_step = body.text_step
        dev.screen_text = "grand" if body.text_step >= 5 else "normal"
    elif body.screen_text is not None:
        dev.text_step = 0
    if body.agenda is not None:  # envoyé par le téléphone qui a relié son agenda
        dev.agenda = body.agenda
        dev.agenda_updated = now.isoformat()
    if body.away_until is not None:
        dev.away_until = body.away_until or None
    if body.show_qr:
        dev.show_qr_until = (now + timedelta(minutes=3)).isoformat()
    if body.sound_test:
        dev.sound_test_at = int(now.timestamp())
    if body.new_pin is not None:
        dev.pin_hash = S.pin_hash(dev.device_id, body.new_pin) if body.new_pin else None
    if body.screen_schedule is not None:
        dev.screen_schedule = body.screen_schedule
        dev.screen_override_until = None
    if body.display_mode is not None:
        S.manual_screen_change(dev, body.display_mode, now)
    if body.alarms is not None:
        ids = [a.id for a in body.alarms]
        if len(set(ids)) != len(ids):
            raise HTTPException(422, "Duplicate alarm id")
        new_alarms = alarm_logic.mark_user_off(alarm_logic.as_dicts(dev.alarms), alarm_logic.as_dicts(body.alarms))
        new_alarms = [S.Alarm(**a) for a in new_alarms]
        if dev.follow_phone_alarm:
            # 10.0 : la liste de l'appli a pu être chargée avant que le téléphone change son réveil : l'heure et les jours
            # du réveil « Téléphone » restent ceux reçus du téléphone (avant, l'objet sonnait à l'ancienne heure)
            new_alarms = [S.Alarm(**a) for a in alarm_logic.merge_phone_alarm(alarm_logic.as_dicts(dev.alarms),
                                                                             alarm_logic.as_dicts(new_alarms))]
        # V13 (point 32) : un réveil de trajet changé (ou retiré) refait son plan du jour
        old_trips = {a.id: (a.trip.model_dump() if a.trip else None) for a in dev.alarms}
        for a in new_alarms:
            if old_trips.get(a.id) != (a.trip.model_dump() if a.trip else None) or a.time != next((x.time for x in dev.alarms if x.id == a.id), a.time):
                dev.trip_plans.pop(a.id, None)
        dev.trip_plans = {k: v for k, v in dev.trip_plans.items() if any(a.id == k and a.trip for a in new_alarms)}
        dev.alarms = new_alarms
        dev.alarm = new_alarms[0] if new_alarms else S.Alarm()
    if body.clean_now:
        dev.clean_request_at = int(now.timestamp())
    if body.message_text is not None:
        txt = body.message_text.strip()
        minutes = 60 * 24 * 365 if body.message_forever else (body.message_minutes or 180)
        dev.message = (S.Message(text=txt, sender=(body.message_sender or "").strip(),
                               until=(now + timedelta(minutes=minutes)).isoformat()) if txt else None)
        if txt:  # derniers messages, pour les renvoyer d'un geste
            dev.message_history = ([txt] + [m for m in dev.message_history if m != txt])[:8]
    if body.message_forget_all:
        dev.message_history = []
        # V14 (point 11) : « Tout effacer » efface aussi un message déjà passé, resté en base jusqu'au suivant
        try:
            if dev.message and datetime.fromisoformat(dev.message.until) < now:
                dev.message = None
        except (TypeError, ValueError):
            pass
    elif body.message_forget:
        dev.message_history = [m for m in dev.message_history if m not in body.message_forget]
    if body.night_skip_minutes is not None:
        dev.night_skip_until = (S.dev_now(dev) + timedelta(minutes=body.night_skip_minutes)).isoformat() if body.night_skip_minutes else None
    if body.pause_minutes is not None:
        dev.paused_until = (S.dev_now(dev) + timedelta(minutes=body.pause_minutes)).isoformat() if body.pause_minutes else None
    if body.alarm is not None and body.alarms is None:  # ancien format : un seul réveil (ignoré s'il vient avec la liste)
        dev.alarm = body.alarm
        dev.alarms = [body.alarm.model_copy(update={"id": dev.alarms[0].id if dev.alarms else body.alarm.id})] + dev.alarms[1:]
    if body.profile_key and body.profile is not None:
        current = dev.profiles.get(body.profile_key, S.Profile(transport_count=1)).model_dump()
        had = (current.get("station") or {}).get("id")
        current.update(body.profile)
        S.follow_station_tz(current, body.profile, had)  # V14 (VILLE-03) : Hong Kong choisi → l'écran passe à son heure
        try:
            dev.profiles[body.profile_key] = S.Profile.model_validate(current)
        except ValidationError as e:
            raise HTTPException(422, e.errors(include_url=False, include_context=False))
    if body.places is not None:
        S.set_places(dev, body.places)
    if body.mail_on is False:  # mails déliés : plus rien n'en reste sur le serveur
        dev.mail = []
    if body.messages_on is False:  # messages déliés : pareil
        dev.messages = []
    await S.save_diff(dev, before)
    return S.device_public(dev)


async def record_status(dev: S.Device, battery_level: Optional[int], wifi_ok: bool, extra: Optional[dict] = None) -> Optional[int]:
    """Enregistre l'état envoyé par l'objet. Renvoie le niveau de batterie arrondi par paliers de 20 %."""
    if battery_level is None:  # carte sans mesure : on garde la dernière valeur connue
        level = dev.battery_level
    else:
        level = int(math.floor(battery_level / 20 + 0.5) * 20)
    update = {"battery_level": level, "wifi_ok": wifi_ok, "last_seen": datetime.now(timezone.utc).isoformat(), **(extra or {})}
    if battery_level is not None:  # valeur brute (non arrondie) pour estimer l'autonomie
        update["battery_log"] = append_battery_log(dev.battery_log, S.dev_now(dev), battery_level)
    await S.db.devices.update_one({"_id": ObjectId(dev.id)}, {"$set": update})
    for k, v in update.items():
        setattr(dev, k, v)
    return level


@router.post("/device/{device_id}/status")
async def device_status(device_id: str, body: S.StatusIn, request: Request = None):
    dev = await S.load_device(device_id, request)
    level = await S.record_status(dev, body.battery_level, body.wifi_ok)
    return {"ok": True, "battery_level": level, "wifi_ok": body.wifi_ok}


@router.post("/device/{device_id}/mode")
async def device_mode(device_id: str, body: S.ModeIn, request: Request = None):
    """Appelé par le bouton de l'objet pour changer d'affichage (Transports ↔ Horloge)."""
    dev = await S.load_device(device_id, request)
    S.manual_screen_change(dev, body.display_mode, S.dev_now(dev))
    update = {"display_mode": dev.display_mode, "screen_override_until": dev.screen_override_until}
    if body.clock_style:
        update["clock_style"] = body.clock_style
    await S.db.devices.update_one({"_id": ObjectId(dev.id)}, {"$set": update})
    return {"ok": True, **{k: v for k, v in update.items() if k != "screen_override_until"}}


def set_places(dev: S.Device, places: List[S.Place]) -> None:
    ids = [p.id for p in places]
    if len(set(ids)) != len(ids):
        raise HTTPException(422, "Duplicate place id")
    dev.places = list(places)[:S.MAX_PLACES]
    home = dev.profiles.setdefault("home", S.Profile(transport_count=1))
    if dev.places:
        home.address = dev.places[0].address  # le premier lieu donne la météo et l'heure du soleil
    valid = set(ids)
    for x in home.extras:
        if x.place_id and x.place_id not in valid:
            x.place_id = None
    if home.place_id and home.place_id not in valid:
        home.place_id = None


@router.put("/devices/{device_id}/places/{place_id}")
async def put_place(device_id: str, place_id: str, body: S.PlaceIn, request: Request = None, x_pin: Optional[str] = Header(default=None)):
    """Ajoute ou modifie un lieu (Domicile, Travail, Maison de vacances…). Appeler deux fois revient au même."""
    if not re.fullmatch(r"[A-Za-z0-9_-]{1,20}", place_id):
        raise HTTPException(400, "Invalid place id")
    dev = await S.load_device(device_id, request)
    S.check_pin(dev, x_pin)
    before = dev.to_mongo()
    pl = S.Place(id=place_id, **body.model_dump())
    places = list(dev.places)
    i = next((k for k, p in enumerate(places) if p.id == place_id), None)
    if i is None:
        if len(places) >= S.MAX_PLACES:
            raise HTTPException(409, "Too many places")
        places.append(pl)
    else:
        places[i] = pl
    S.set_places(dev, places)
    await S.save_diff(dev, before)
    return S.device_public(dev)


@router.delete("/devices/{device_id}/places/{place_id}")
async def delete_place(device_id: str, place_id: str, request: Request = None, x_pin: Optional[str] = Header(default=None)):
    """Retire un lieu ; ses lignes restent à l'écran (sans lieu)."""
    dev = await S.load_device(device_id, request)
    S.check_pin(dev, x_pin)
    before = dev.to_mongo()
    S.set_places(dev, [p for p in dev.places if p.id != place_id])
    await S.save_diff(dev, before)
    return S.device_public(dev)


def _set_main(p: S.Profile, body: "LineIn", place: Optional[S.Place]) -> None:
    p.station, p.line = body.station, body.line
    p.direction = None if body.both_directions else body.direction
    p.both_directions = body.both_directions
    p.direction_group = [] if body.both_directions else body.direction_group
    p.place_id = body.place_id
    if p.address is None:
        p.address = place.address if place else S.Address(label=body.station.name, lat=body.station.lat, lon=body.station.lon)
    p.walk_auto = body.walk_minutes or S.walk_from(place.address if place else p.address, body.station, p.pace)[0]
    p.walk_adjust = 0
    p.main_visible = body.visible


@router.post("/devices/{device_id}/lines")
async def add_line(device_id: str, body: S.LineIn, request: Request = None, x_pin: Optional[str] = Header(default=None)):
    """Ajoute une ligne à l'écran (ou la remplace si son id existe déjà : renvoyer la même demande ne crée pas de doublon).
    La toute première ligne devient le trajet principal."""
    dev = await S.load_device(device_id, request)
    S.check_pin(dev, x_pin)
    # V12 (correction) : un arrêt d'« Autour, à pied » (« idfmap:… ») est rangé sous son vrai identifiant PRIM, pour que
    # les directions, le plan de la ligne et les horaires le retrouvent ensuite
    if body.station.id.startswith("idfmap:") and S.prim_key() is not None:
        try:
            body.station.id = await S.idf_stop_for_line(body.station, body.line)
        except Exception as e:  # noqa: BLE001 — sans PRIM, la ligne est gardée telle quelle
            S.logger.info("idfmap %s : %s", body.station.id, e)
    before = dev.to_mongo()
    p = dev.profiles.setdefault("home", S.Profile(transport_count=1))
    place = next((x for x in dev.places if x.id == body.place_id), None)
    if body.id == MAIN_ID or not (p.station and p.line):
        S._set_main(p, body, place)
    else:
        x = S.ExtraStop(id=body.id, station=body.station, line=body.line, direction=None if body.both_directions else body.direction,
                      both_directions=body.both_directions, direction_group=[] if body.both_directions else body.direction_group,
                      walk_minutes=body.walk_minutes, place_id=body.place_id, visible=body.visible)
        i = next((k for k, e in enumerate(p.extras) if e.id == body.id), None)
        if i is not None:
            p.extras[i] = x
        elif len(p.extras) >= S.MAX_EXTRAS:
            raise HTTPException(409, "Too many lines")
        else:
            p.extras.append(x)
    await S.save_diff(dev, before)
    return S.device_public(dev)


@router.put("/devices/{device_id}/lines/{line_id}")
async def patch_line(device_id: str, line_id: str, body: S.LinePatch, request: Request = None, x_pin: Optional[str] = Header(default=None)):
    dev = await S.load_device(device_id, request)
    S.check_pin(dev, x_pin)
    before = dev.to_mongo()
    p = dev.profiles.setdefault("home", S.Profile(transport_count=1))
    # None : inchangé ; place_id "" : sans lieu
    data = {k: v for k, v in body.model_dump().items() if v is not None}
    if data.get("place_id") == "":
        data["place_id"] = None
    if line_id == MAIN_ID:
        if "both_directions" in data:
            p.both_directions = bool(data["both_directions"])
        if "direction" in data:
            p.direction = data["direction"]
        if "direction_group" in data:
            p.direction_group = data["direction_group"] or []
        if p.both_directions:
            p.direction, p.direction_group = None, []
        if "walk_minutes" in data and data["walk_minutes"] is not None:
            if data["walk_minutes"]:  # à la main : gardé tel quel (walk_adjust non nul = réglé à la main)
                p.walk_auto, p.walk_adjust = 0, int(data["walk_minutes"])
            else:  # « Calculé » : mesuré depuis le lieu de départ
                place = next((x for x in dev.places if x.id == p.place_id), None)
                p.walk_auto, p.walk_adjust = S.walk_from(place.address if place else p.address, p.station, p.pace)[0], 0
        if "place_id" in data:
            p.place_id = data["place_id"]
        if "visible" in data:
            p.main_visible = bool(data["visible"])
    else:
        x = next((e for e in p.extras if e.id == line_id), None)
        if x is None:
            raise HTTPException(404, "Line not found")
        for k, v in data.items():
            if k == "direction_group":
                v = v or []
            setattr(x, k, v)
        if x.both_directions:
            x.direction, x.direction_group = None, []
    await S.save_diff(dev, before)
    return S.device_public(dev)


@router.delete("/devices/{device_id}/lines/{line_id}")
async def delete_line(device_id: str, line_id: str, request: Request = None, x_pin: Optional[str] = Header(default=None)):
    """Retire une ligne. Retirer le trajet principal : la ligne suivante prend sa place."""
    dev = await S.load_device(device_id, request)
    S.check_pin(dev, x_pin)
    before = dev.to_mongo()
    p = dev.profiles.setdefault("home", S.Profile(transport_count=1))
    if line_id == MAIN_ID:
        if p.extras:
            x = p.extras.pop(0)
            p.station, p.line, p.direction, p.both_directions = x.station, x.line, x.direction, x.both_directions
            p.direction_group, p.place_id, p.main_visible = x.direction_group, x.place_id, x.visible
            p.walk_auto = x.walk_minutes or S.walk_minutes(x.station.distance_m, p.pace)
            p.walk_adjust = 0
            p.stop_order = [i for i in p.stop_order if i != x.id]
        else:
            p.station = p.line = None
            p.direction, p.both_directions, p.direction_group = None, False, []
    else:
        p.extras = [e for e in p.extras if e.id != line_id]
        p.stop_order = [i for i in p.stop_order if i != line_id]
    await S.save_diff(dev, before)
    return S.device_public(dev)


@router.put("/devices/{device_id}/lines_order")
async def lines_order(device_id: str, body: S.OrderIn, request: Request = None, x_pin: Optional[str] = Header(default=None)):
    dev = await S.load_device(device_id, request)
    S.check_pin(dev, x_pin)
    before = dev.to_mongo()
    p = dev.profiles.setdefault("home", S.Profile(transport_count=1))
    p.stop_order = clean_order(body.order, {MAIN_ID, *(e.id for e in p.extras)})
    await S.save_diff(dev, before)
    return S.device_public(dev)


def phone_alarm_list(alarms: List[S.Alarm], at: Optional[datetime]) -> Optional[List[S.Alarm]]:
    """Le réveil « Téléphone » de l'objet, calé sur le prochain réveil du téléphone (None : rien à changer)."""
    i = next((k for k, a in enumerate(alarms) if a.id == S.PHONE_ALARM_ID), None)
    if at is None:
        if i is None or not alarms[i].enabled:
            return None
        return [a.model_copy(update={"enabled": False}) if k == i else a for k, a in enumerate(alarms)]
    t = f"{at.hour:02d}:{at.minute:02d}"
    day = at.weekday()
    cur = alarms[i] if i is not None else None
    on = not (cur and cur.user_off)  # V11 (D28) : éteint à la main : il suit l'heure du téléphone mais reste éteint
    if cur and cur.enabled == on and cur.time == t and cur.days == [day]:
        return None
    base = cur.model_dump() if cur else S.Alarm().model_dump()
    a = S.Alarm(**{**base, "id": S.PHONE_ALARM_ID, "label": "Téléphone", "enabled": on, "time": t, "days": [day]})
    if i is not None:
        return [a if k == i else x for k, x in enumerate(alarms)]
    if len(alarms) >= MAX_ALARMS:
        return None
    return [a, *alarms]  # en tête : c'est lui que l'accueil et l'horloge annoncent


@router.post("/devices/{device_id}/phone_alarm")
async def phone_alarm(device_id: str, body: S.PhoneAlarmIn, request: Request = None, x_pin: Optional[str] = Header(default=None)):
    """Appelé par le téléphone dès que son prochain réveil change (récepteur Android, même appli fermée), par la tâche
    de fond toutes les 15 min et à l'ouverture de l'appli."""
    dev = await S.load_device(device_id, request)
    S.check_pin(dev, x_pin)
    before = dev.to_mongo()
    was_following = dev.follow_phone_alarm
    if body.follow is not None:
        dev.follow_phone_alarm = body.follow
    now = S.dev_now(dev)
    if body.follow is True and not was_following and not body.keep_others:
        # 5.0 (appli d'avant la 10.0) : l'objet sonne comme le téléphone, et seulement comme lui. Les autres réveils
        # allumés sont mis en attente, puis rallumés si l'on arrête de suivre le téléphone. 10.0 : seulement au moment
        # où l'on relie (avant, chaque envoi les éteignait de nouveau, même rallumés à la main).
        dev.alarms = [a.model_copy(update={"enabled": False, "held": True}) if a.id != S.PHONE_ALARM_ID and a.enabled else a
                      for a in dev.alarms]
    if not dev.follow_phone_alarm:
        if body.follow is False:
            dev.alarms = [a.model_copy(update={"enabled": True, "held": False}) if a.held else a
                          for a in dev.alarms if a.id != S.PHONE_ALARM_ID] or [S.Alarm()]
            dev.alarm = dev.alarms[0]
    else:
        tz = ZoneInfo((dev.profiles.get("home") or S.Profile()).timezone)
        at = datetime.fromtimestamp(body.at / 1000, tz) if body.at else None
        # 9.0 : le prochain réveil du téléphone a été écarté (rappel « heure du coucher » de 22 h, appli écartée…) : il
        # cache peut-être le vrai réveil du matin, que le téléphone enverra juste après. En attendant, on garde le réveil
        # déjà calé s'il n'a pas encore sonné, au lieu de l'éteindre.
        prev = (dev.phone_alarm or {}).get("at")
        keep = False
        if at is None and body.skipped and prev:
            try:
                p_at = datetime.fromisoformat(prev)
                # seulement s'il n'a pas sonné et si l'écarté passe avant lui (il le cache) ; un écarté plus tard veut
                # dire que le réveil d'avant a été éteint dans l'Horloge : on l'éteint aussi
                keep = p_at > now and body.skipped / 1000 < p_at.timestamp()
            except ValueError:
                keep = False
        # 10.0 : le téléphone sonne à l'heure d'un réveil de OptiGo (posé « aussi dans l'Horloge ») : c'est le même
        # réveil. Pas de réveil « Téléphone » en double (l'objet aurait affiché deux réveils et pu sonner deux fois).
        same = None if keep else alarm_logic.same_alarm(alarm_logic.as_dicts(dev.alarms), at)
        new = None if keep else S.phone_alarm_list(dev.alarms, None if same else at)
        # 10.0 : quatre réveils déjà sur l'objet : le réveil « Téléphone » n'a pas de place (avant : rien ne le disait)
        full = (not keep and not same and at is not None and new is None
                and not any(a.id == S.PHONE_ALARM_ID for a in dev.alarms) and len(dev.alarms) >= MAX_ALARMS)
        if new is not None:
            dev.alarms = new
            dev.alarm = new[0]
        dev.phone_alarm = {"at": prev if keep else (at.isoformat() if at else None), "synced": now.isoformat(), "app": (body.app or "")[:120],
                           "skipped": datetime.fromtimestamp(body.skipped / 1000, tz).isoformat() if body.skipped else None,
                           "same": same, "full": full, "by": (body.by or "")[:12] or None}
    await S.save_diff(dev, before)
    return {"ok": True, "follow": dev.follow_phone_alarm, "phone_alarm": dev.phone_alarm,
            "alarms": [a.model_dump() for a in dev.alarms]}


@router.put("/devices/{device_id}/trip")
async def put_trip(device_id: str, body: S.TripIn, request: Request = None, x_pin: Optional[str] = Header(default=None)):
    dev = await S.load_device(device_id, request)
    S.check_pin(dev, x_pin)
    if body.arr_ts < body.dep_ts:
        raise HTTPException(422, "Arrival before departure")
    doc = {**body.model_dump(by_alias=True), "at": datetime.now(timezone.utc).isoformat()}
    # un nouveau trajet n'hérite pas du lien partagé du précédent (le lien d'avant s'éteint)
    await S.db.trips.update_one({"_id": dev.device_id}, {"$set": doc, "$unset": {"share": ""}}, upsert=True)
    return {"ok": True, "trip": trip_view(doc, int(time.time()))}


@router.put("/devices/{device_id}/home_trip")
async def put_home_trip(device_id: str, body: S.HomeTripIn, request: Request = None, x_pin: Optional[str] = Header(default=None)):
    """V13 (point 32) · « Prévenir la maison » : le trajet vers Maison, montré par l'objet de l'entrée (« Léa arrive à
    17:52 ») jusqu'à l'arrivée. Un par personne ; s'efface tout seul 10 min après l'arrivée."""
    dev = await S.load_device(device_id, request)
    S.check_pin(dev, x_pin)
    if body.arr_ts < body.dep_ts:
        raise HTTPException(422, "Arrival before departure")
    who = (body.who or "").strip() or "Quelqu'un"
    doc = {**body.model_dump(by_alias=True), "who": who, "device_id": dev.device_id, "shared_ts": int(time.time()),
           "until": datetime.fromtimestamp(body.arr_ts + 600, timezone.utc)}
    await S.db.home_trips.update_one({"_id": f"{dev.device_id}|{who}"}, {"$set": doc}, upsert=True)
    return {"ok": True, "view": departs.incoming_view(doc, int(time.time()), S.dev_tz(dev))}


@router.delete("/devices/{device_id}/home_trip")
async def delete_home_trip(device_id: str, who: str = "", request: Request = None, x_pin: Optional[str] = Header(default=None)):
    dev = await S.load_device(device_id, request)
    S.check_pin(dev, x_pin)
    await S.db.home_trips.delete_one({"_id": f"{dev.device_id}|{(who or '').strip() or 'Quelqu' + chr(39) + 'un'}"})
    return {"ok": True}


async def depart_panel(dev: "Device", now: datetime, tz: str) -> Optional[dict]:
    """V13 (point 32) : le panneau de départ de l'objet (departs.py) : « Partir » / « Sur l'objet », les réveils de
    trajet du jour, qui rentre, et ce matin à la maison."""
    z = ZoneInfo(tz)
    nts = int(now.timestamp())
    trips = []
    try:
        doc = await S.db.trips.find_one({"_id": dev.device_id})
        if (p := departs.from_trip(doc)) is not None:
            trips.append(p)
    except Exception as e:  # noqa: BLE001
        S.logger.debug("depart trip: %s", e)
    today = now.astimezone(z).strftime("%Y-%m-%d")
    plans = []
    for a in dev.alarms:
        pl = dev.trip_plans.get(a.id) if a.trip and a.enabled else None
        if pl and pl.get("day") == today:
            p = departs.from_plan(pl, a.trip.model_dump())
            if p:
                plans.append(p)
                if a.trip.on_object:
                    trips.append(p)
    incoming = []
    if dev.house.incoming:
        try:
            incoming = await S.db.home_trips.find({"device_id": dev.device_id}).to_list(10)
        except Exception as e:  # noqa: BLE001
            S.logger.debug("depart home trips: %s", e)
    house = None
    local = now.astimezone(z)
    if dev.house.morning and local.weekday() in dev.house.days:
        sh, sm = parse_hhmm(dev.house.start)
        eh, em = parse_hhmm(dev.house.end)
        if sh * 60 + sm <= local.hour * 60 + local.minute <= eh * 60 + em and len(plans) >= 1:
            house = departs.house_view(plans, nts, z)
            if house:
                house["until"] = int(local.replace(hour=eh, minute=em, second=0, microsecond=0).timestamp())
    return departs.payload_lines(departs.panel(trips, incoming, nts, z, house))


@router.get("/devices/{device_id}/trip")
async def get_trip(device_id: str, request: Request = None, x_pin: Optional[str] = Header(default=None)):
    dev = await S.load_device(device_id, request)
    S.check_pin(dev, x_pin)
    doc = await S.db.trips.find_one({"_id": dev.device_id})
    return {"trip": trip_view(doc, int(time.time()))}


@router.delete("/devices/{device_id}/trip")
async def delete_trip(device_id: str, request: Request = None, x_pin: Optional[str] = Header(default=None)):
    dev = await S.load_device(device_id, request)
    S.check_pin(dev, x_pin)
    await S.db.trips.delete_one({"_id": dev.device_id})
    return {"ok": True}


@router.post("/devices/{device_id}/easter")
async def easter_egg(device_id: str, body: S.EasterIn, request: Request = None, x_pin: Optional[str] = Header(default=None)):
    dev = await S.load_device(device_id, request)
    S.check_pin(dev, x_pin)
    until = time.time() + 60
    await S.db.devices.update_one({"_id": ObjectId(dev.id)}, {"$set": {"flap_until": until}})
    return {"ok": True, "until": int(until)}


@router.post("/devices/{device_id}/trip/share")
async def share_trip(device_id: str, body: S.TripShareIn, request: Request = None, x_pin: Optional[str] = Header(default=None)):
    dev = await S.load_device(device_id, request)
    S.check_pin(dev, x_pin)
    doc = await S.db.trips.find_one({"_id": dev.device_id})
    view = trip_view(doc, int(time.time()))
    if not view or view["phase"] == "arrived":
        raise HTTPException(404, "No trip in progress")
    old = (doc or {}).get("share") or {}
    token = old.get("token") or secrets.token_urlsafe(9)
    # partager de nouveau le même trajet sans nom (depuis le raccourci) garde le prénom donné la première fois
    name = body.name.strip() or str(old.get("name") or "")
    await S.db.trips.update_one({"_id": dev.device_id}, {"$set": {"share": {"token": token, "name": name}}})
    await S.db.trip_shares.update_one({"_id": token}, {"$set": {"device": dev.device_id, "exp": int(doc["arr_ts"]) + 300}}, upsert=True)
    return {"url": f"{S.public_url(request)}/t/{token}", "until": int(doc["arr_ts"])}


async def delay_hint(station: S.Station, line: S.Line, now: datetime) -> Optional[dict]:
    """Le retard habituel de cette ligne à cet arrêt, pour ce jour et cette heure (lu au plus toutes les 10 minutes)."""
    if not station.id.startswith("IDFM:"):
        return None
    local = now.astimezone(S.PARIS)
    key = f"{line.id}|{station.id}|{local.weekday()}|{local.hour}"
    hit = S._DELAY_HINTS.get(key)
    if hit and hit[0] > time.time():
        return hit[1]
    try:
        hint = delay_hint_from(await S.db.delay_stats.find_one({"_id": key}), local.weekday(), local.hour)
    except Exception:  # noqa: BLE001
        hint = None
    S._DELAY_HINTS[key] = (time.time() + 600, hint)
    return hint


async def _real_stop(station: S.Station, line: S.Line, direction: Optional[str], both: bool):
    """Équivalent réel d'un arrêt choisi en démo (PRIM, ou données ouvertes de Nancy et Nice) : même nom, sinon le plus
    proche avec la même ligne."""
    mode = line.mode or "metro"
    net = S.network_at(station.lat, station.lon)
    if S.NETWORKS.get(net, {}).get("provider") == "gtfs":
        try:
            g = S.stop_index(net) or await S.gtfs_net(net, wait=0)
        except S.GtfsLoading:
            return None
        for st in g.nearby(station.lat, station.lon, mode, radius=1500):
            r = next((r for r in st["lines"] if r["code"].lstrip("0").upper() == line.code.lstrip("0").upper()), None)
            if r:
                groups = g.direction_groups(st["id"], r["id"])
                match = next((gp["name"] for gp in groups if direction and matches_direction(direction, gp["names"])), None)
                return (S.Station(id=f"gtfs:{net}:{st['id']}", name=st["name"], lat=st["lat"], lon=st["lon"], distance_m=station.distance_m,
                                lines=[S.gtfs_line(net, x) for x in st["lines"]]), S.gtfs_line(net, r), match, both or not match)
        return None
    if S.prim_key() is None:
        return None
    near = await S.prim_nearby(station.lat, station.lon, mode)
    cands = [st for st in near if any(l.code == line.code for l in st.lines)]
    if not cands:
        return None
    st = next((c for c in cands if S.norm(c.name) == S.norm(station.name)), cands[0])
    ln = next(l for l in st.lines if l.code == line.code)
    new_dir, new_both = direction, both
    if direction and not both:
        try:
            dirs = await S.prim_directions(st.id, ln.id)
        except Exception:
            dirs = []
        match = next((d for d in dirs if S.same_direction(d, direction) or S.norm(d) == S.norm(direction)), None)
        new_dir, new_both = (match, False) if match else (None, True)
    return st, ln, new_dir, new_both


async def upgrade_demo_stops(dev: S.Device) -> bool:
    """La clé PRIM vient d'être ajoutée : les arrêts choisis en démo deviennent les vrais arrêts, sans rien refaire.
    Une tentative toutes les 30 min au plus par objet ; True si quelque chose a changé (et a été enregistré)."""
    def upgradable(st: S.Station) -> bool:  # démo + une vraie source disponible (clé PRIM, ou données ouvertes du réseau)
        if not st.id.startswith("mock:"):
            return False
        return S.NETWORKS.get(S.network_at(st.lat, st.lon), {}).get("provider") == "gtfs" or S.prim_key() is not None
    todo = [(k, p) for k, p in dev.profiles.items()
            if (p.station and upgradable(p.station)) or any(upgradable(x.station) for x in p.extras)]
    if not todo or time.time() - S._upgrade_tried.get(dev.device_id, 0) < 300:
        return False
    S._upgrade_tried[dev.device_id] = time.time()
    changed = False
    try:
        for _, p in todo:
            if p.station and p.line and p.station.id.startswith("mock:"):
                r = await S._real_stop(p.station, p.line, p.direction, p.both_directions)
                if r:
                    p.station, p.line, p.direction, p.both_directions = r
                    changed = True
            for x in p.extras:
                if x.station.id.startswith("mock:"):
                    r = await S._real_stop(x.station, x.line, x.direction, x.both_directions)
                    if r:
                        x.station, x.line, x.direction, x.both_directions = r
                        changed = True
    except Exception as e:
        S.logger.warning("demo upgrade failed: %s", e)
    if changed:
        await S.db.devices.update_one({"device_id": dev.device_id},
                                    {"$set": {"profiles": {k: p.model_dump(by_alias=True) for k, p in dev.profiles.items()}}})
        S.logger.info("arrêts de démo remplacés par les vrais pour %s", dev.device_id)
    return changed


def transit_entry(entry_id: str, station: S.Station, line: S.Line, direction: Optional[str], both: bool,
                  summ: dict, walk_total: int, demo: bool) -> dict:
    return {"id": entry_id, "mode": line.mode, "line": line.model_dump(), "station": station.name,
            "direction": None if both else direction, "walk_total": walk_total, "demo": demo, **summ}


def clock_view(now: datetime, tz: str) -> dict:
    local = now.astimezone(ZoneInfo(tz))
    return {"epoch": int(now.timestamp()), "utc_offset": int(local.utcoffset().total_seconds()),
            "time": S.hhmm(local), "date": f"{S.DAYS_FR[local.weekday()]} {local.day} {S.MONTHS_FR[local.month - 1]}",
            "city": S.CITIES.get(tz, tz.split("/")[-1].replace("_", " ")), "timezone": tz,
            # 10.0 : « eu » : le fuseau change d'heure comme l'Europe ; l'objet (programme 24 et plus) change alors
            # d'heure tout seul s'il reste sans Wi-Fi cette nuit-là (les plus anciens ignorent ce champ)
            "dst": "eu" if alarm_logic.eu_dst(tz, local.year) else None}


def alarm_view(a: S.Alarm, now: datetime, tz: str, reason: Optional[str] = None, plans: Optional[dict] = None) -> dict:
    local = now.astimezone(ZoneInfo(tz))
    nxt = next_alarm(a.model_dump(), local)
    plan = (plans or {}).get(a.id) if a.trip else None
    if a.trip:  # V13 : le réveil de trajet suit son plan du jour (tripplan.py), pas l'avance « trafic perturbé »
        adj = tripplan.adjusted_of(plan, nxt) if nxt else None
    else:
        adj = traffic_adjusted(nxt, a.traffic_advance, reason, local) if nxt else None
    ring = datetime.fromisoformat(adj["ring"]) if adj else nxt
    # « adjusted » : l'heure effective quand la ligne est perturbée (l'objet la lit depuis toujours, pour ce jour-là
    # seulement, et garde l'heure normale en mémoire) ; « effective » : la même chose pour l'appli
    out = {**a.model_dump(), "next": nxt.isoformat() if nxt else None, "adjusted": adj,
           "next_in_minutes": int((ring - local).total_seconds() // 60) if ring else None,
           **alarm_logic.public_alarm_extras(a.model_dump(), adj)}
    if a.trip and plan and nxt and plan.get("day") == nxt.strftime("%Y-%m-%d"):
        out["plan"] = tripplan.summary(plan, ZoneInfo(tz))
    if a.trip and not a.trip.ring:  # le trajet de quelqu'un d'autre : l'objet ne sonne pas pour lui
        out.update(enabled=False, silent=True, next=None, adjusted=None, next_in_minutes=None)
    if a.once:  # l'objet ne connaît que les jours de la semaine : ce jour-là seulement, et coupé une fois passé
        out["days"] = [nxt.weekday()] if nxt else []
        out["enabled"] = bool(a.enabled and nxt and (nxt - local).total_seconds() < 6 * 86400)
    return out


def alarms_view(dev: S.Device, now: datetime, tz: str, reason: Optional[str] = None) -> tuple[list, dict]:
    """Tous les réveils + celui qui sonnera le plus tôt (pour l'écran et le résumé de l'appli)."""
    views = [S.alarm_view(a, now, tz, reason, dev.trip_plans) for a in dev.alarms]
    first = soonest(views) or (views[0] if views else S.alarm_view(S.Alarm(), now, tz))
    return views, first


def _arrive_dt(nxt: datetime, arrive_by: str) -> datetime:
    h, m = parse_hhmm(arrive_by)
    out = nxt.replace(hour=h, minute=m, second=0, microsecond=0)
    return out if out > nxt else out + timedelta(days=1)


async def refresh_trip_plans(dev: S.Device, now: datetime, tz: str):
    """V13 (point 32) : le plan du jour de chaque réveil de trajet (tripplan.py), recalculé de 4 h 30 au départ, au plus
    toutes les 15 min, quand l'objet ou l'appli passent. Une erreur du calculateur garde le plan d'avant."""
    changed = False
    local = now.astimezone(ZoneInfo(tz))
    for a in dev.alarms:
        if not (a.trip and a.enabled):
            continue
        nxt = next_alarm(a.model_dump(), local)
        if not nxt:
            continue
        arrive = S._arrive_dt(nxt, a.trip.arrive_by)
        if not tripplan.due(dev.trip_plans.get(a.id), nxt, local, arrive):
            continue
        try:
            res = await S.journey(from_id=a.trip.from_id, to_id=a.trip.to_id, from_name=a.trip.from_name, to_name=a.trip.to_name,
                                at=arrive.strftime("%Y-%m-%dT%H:%M"), arrive=True, profile="best", avoid="", count=5)
        except Exception as e:  # noqa: BLE001
            S.logger.info("trip plan %s: %s", a.id, e)
            continue
        js = res.get("journeys") or []
        j = tripplan.choose(js, int(arrive.timestamp()))
        usual = next((x for x in js if tripplan.disruption_of(x)), None)
        new = tripplan.plan(a.trip.model_dump(), j, nxt, local, usual, tripplan.following(js, j), int(arrive.timestamp()))
        if new:
            dev.trip_plans[a.id] = new
            changed = True
    if changed:
        keep = {k: v for k, v in dev.trip_plans.items() if any(x.id == k for x in dev.alarms)}
        dev.trip_plans = keep
        await S.db.devices.update_one({"_id": ObjectId(dev.id)}, {"$set": {"trip_plans": keep}})


def needs_traffic(dev: S.Device, now: datetime, tz: Optional[str] = None) -> bool:
    """Faut-il regarder le trafic pour avancer un réveil ? (un réveil concerné sonne dans les 12 h)
    10.0 : dans le fuseau de l'objet (avant : toujours Paris)."""
    zone = ZoneInfo(tz) if tz else S.PARIS
    for a in dev.alarms:
        if a.enabled and a.traffic_advance:
            nxt = next_alarm(a.model_dump(), now.astimezone(zone))
            if nxt and (nxt - now).total_seconds() <= 12 * 3600:
                return True
    return False


def widget_hidden(w: S.Widget, t: S.Toggles, custom: bool = False) -> bool:
    """Interrupteurs de l'écran par défaut (heure et météo en bas…). Une case placée à la main reste toujours visible."""
    if custom:
        return False
    return ((w.type == "clock" and not t.time) or (w.type == "weather" and not t.weather)
            or (w.type == "following" and not t.departures) or (w.type == "leave" and not t.walking))


def widget_off_now(w: S.Widget, now: datetime, tz: ZoneInfo) -> bool:
    """Une case réglée sur certains jours ou certaines heures (9.0) : cachée en dehors. L'heure de fin est exclue ;
    « 22 à 6 » passe minuit."""
    s = w.settings or {}
    local = now.astimezone(tz)
    days = s.get("days")
    if isinstance(days, list) and days and local.weekday() not in days:
        return True
    h = s.get("hours")
    if isinstance(h, list) and len(h) == 2:
        a, b, x = int(h[0]), int(h[1]), local.hour
        inside = a <= x < b if a < b else (x >= a or x < b)
        if not inside:
            return True
    return False


def without_live(w: dict, drop: tuple = ("realtime",)) -> dict:
    """10.0 : la case sans l'origine de ses minutes (« realtime »), pour un objet réglé sans « Direct ou prévu ». Sert
    aussi à ôter ce qui n'est que pour l'appli (« delay_hint », la prévision du retard du Labo)."""
    d = w.get("data")
    if not isinstance(d, dict):
        return w
    if w.get("type") == "transit" and isinstance(d.get("entries"), list):
        return {**w, "data": {**d, "entries": [{k: x for k, x in e.items() if k not in drop} if isinstance(e, dict) else e
                                               for e in d["entries"]]}}
    if "realtime" not in drop:
        return w
    if w.get("type") == "next" and "realtime" in d:
        return {**w, "data": {k: x for k, x in d.items() if k != "realtime"}}
    return w


def case_style(w: "Widget") -> dict:
    """10.0 : le style d'une case de transport, lu par l'objet (« style » ; rien pour « normal » ou les autres cases)."""
    st = (w.settings or {}).get("style")
    return {"style": st} if w.type in ("transit", "next") and st in ("compact", "detail") else {}


def stop_entry(view: dict, s: dict) -> Optional[dict]:
    """Entrée du tableau pour l'arrêt choisi dans le widget (None : trajet principal)."""
    sid = s.get("stop")
    if not sid or sid == MAIN_ID:
        return None
    return next((e for e in view.get("transit") or [] if e["id"] == sid), None)


async def widget_data(w: S.Widget, p: S.Profile, view: dict, now: datetime, station_alerts: List[dict]) -> dict:
    d = await S._widget_data(w, p, view, now, station_alerts)
    if w.type == "next":  # options de la case : « Partir dans » et passages suivants, affichés ou non
        if w.settings.get("show_leave") is False:
            d = {**d, "leave": None, "use_walk": False}
        if w.settings.get("show_then") is False:
            d = {**d, "following": []}
    # 10.0 : ligne perturbée (même légèrement) → « warn » : le petit ⚠ dans la case (sauf si on l'a coupé)
    if w.type in ("next", "transit") and w.settings.get("warn") is not False:
        keys = disrupted_lines(view.get("alerts") or [])
        if w.type == "next":
            d = {**d, "warn": line_warn(d.get("line"), keys)}
        else:
            d = {**d, "entries": [{**e, "warn": line_warn(e.get("line"), keys)} for e in d.get("entries") or []]}
    return d


async def _widget_data(w: S.Widget, p: S.Profile, view: dict, now: datetime, station_alerts: List[dict]) -> dict:
    s = w.settings
    e = S.stop_entry(view, s) if w.type in ("station", "next", "leave", "following") else None
    if e is not None:  # widget réglé sur un métro, RER ou bus ajouté
        count = int(s.get("count", 2))
        if w.type == "station":
            return {"station": e["station"], "line": e["line"], "direction": e["direction"], "stop": e["id"]}
        if w.type == "next":
            return {"minutes": e["minutes"], "time": e["time"], "mode": e["mode"], "stop": e["id"], "line": e["line"],
                    "station": e.get("station"), "direction": e.get("direction"), "state": e.get("state", "ok"),
                    "realtime": e.get("realtime"),
                    "epochs": e.get("epochs", []), "walk": e.get("walk", 0), "use_walk": e.get("use_walk", False),
                    "leave": e["leave"] if p.toggles.walking else None,
                    "following": e["following"][:count] if p.toggles.departures else []}
        if w.type == "leave":
            return {"minutes": e["leave"] if p.toggles.walking else None, "stop": e["id"]}
        return {"times": e["following"][:count], "stop": e["id"]}
    if w.type == "velib":
        sid = s.get("station_id")
        v = await S.velib_station(sid) if sid else None
        return {"station_id": sid, "station": v} if v else {"station_id": sid, "station": None}
    if w.type == "station":
        return {"station": view.get("station"), "line": view.get("line"), "direction": view.get("direction")}
    if w.type == "next":
        return {"minutes": view.get("next_minutes"), "time": view.get("next_time"),
                "station": view.get("station"), "direction": view.get("direction"),
                "state": "ok" if view.get("next_minutes") is not None else "no_service",
                **{k: ((view.get("transit") or [{}])[0].get(k)) for k in ("epochs", "walk", "use_walk")},
                "realtime": view.get("next_realtime"),
                "mode": (view.get("line") or {}).get("mode", "metro"), "line": view.get("line"),
                "leave": view.get("leave_in_minutes") if p.toggles.walking else None,
                "following": (view.get("following_all") or [])[: int(s.get("count", 2))] if p.toggles.departures else []}
    if w.type == "leave":
        return {"minutes": view.get("leave_in_minutes") if p.toggles.walking else None}
    if w.type == "following":
        return {"times": (view.get("following_all") or [])[: int(s.get("count", 2))]}
    if w.type == "clock":
        tz = s.get("timezone") or p.timezone
        local = now.astimezone(ZoneInfo(tz))
        return {"time": S.hhmm(local), "city": s.get("city") or S.CITIES.get(tz, tz.split("/")[-1].replace("_", " ")),
                "date": f"{S.DAYS_FR[local.weekday()]} {local.day} {S.MONTHS_FR[local.month - 1]}",
                "date_long": f"{S.DAYS_LONG[local.weekday()]} {local.day} {S.MONTHS_LONG[local.month - 1]}",
                "show_date": bool(s.get("show_date", False)), "week": local.isocalendar()[1]}
    if w.type == "weather":
        mode = s.get("mode", "now")
        if s.get("lat") is not None and s.get("lon") is not None:
            raw = await S.get_weather(float(s["lat"]), float(s["lon"]))
            wx = S.weather_view(raw) if raw else None
            city = s.get("city", "")
        else:
            wx = view.get("weather")
            city = (p.address.city.split(" ", 1)[-1] if p.address and p.address.city else "") or "Domicile"
        here = not (s.get("lat") is not None and s.get("lon") is not None)  # météo de chez soi : pas besoin d'écrire la ville
        return {"mode": mode, "city": city, "here": here, "weather": wx,
                "precip": (wx or {}).get("precip") if p.rain_alert else None}
    if w.type == "alerts":
        items = station_alerts if s.get("scope") == "station" else view.get("alerts", [])
        out = {"scope": s.get("scope", "line"), "items": items[:3]}
        if s.get("scope") != "station":  # V14 (OBJ-05) : une rangée par ligne affichée, « Trafic normal » compris
            out["lines"] = alert_rows(shown_lines(p), items)
        return out
    if w.type == "text":
        return {"text": str(s.get("text", ""))}
    if w.type == "agenda":
        return {"events": S.agenda_view(view.get("_dev_agenda") or [], now, ZoneInfo(p.timezone), 8, 72),
                "today": f"{S.DAYS_SHORT[now.astimezone(ZoneInfo(p.timezone)).weekday()]} {now.astimezone(ZoneInfo(p.timezone)).day}"}
    if w.type == "countdown":
        return S.countdown_view(s, now.astimezone(ZoneInfo(p.timezone)).date())
    if w.type == "quote":
        q = S.quote_of_day(now.astimezone(ZoneInfo(p.timezone)).date())
        return {"label": "Pensée du jour", "g": "q", "para": q, "strip": q,
                "mid": S.quote_of_day(now.astimezone(ZoneInfo(p.timezone)).date(), 30), "tiny": S.quote_of_day(now.astimezone(ZoneInfo(p.timezone)).date(), 21)}
    if w.type == "air":
        src = p.address or p.station
        return await S.air_view(src.lat, src.lon) if src else {"label": "Qualité de l'air", "g": "w", "empty": "Ajoutez votre adresse"}
    if w.type == "holiday":
        return await S.holiday_view(now.astimezone(ZoneInfo(p.timezone)).date(), str(s.get("zone") or "C"))
    if w.type == "todo" and s.get("source") == "google":
        title = str(s.get("title") or "À faire")[:24]
        got = await S.google_tasks(view.get("_dev_google"), view.get("_dev_id"), str(s.get("list") or "@default"))
        if got is None:
            return {"label": title, "g": "t", "rows": [], "empty": "Reliez Google Tasks dans l'appli" if not view.get("_dev_google") else "Google Tasks injoignable pour le moment",
                    "strip": f"{title} : Google Tasks à relier"}
        local = now.astimezone(ZoneInfo(p.timezone)).date()

        def due(d: Optional[str]) -> str:
            if not d:
                return ""
            try:
                dd = datetime.fromisoformat(d.replace("Z", "+00:00")).date()
            except ValueError:
                return ""
            k = (dd - local).days
            return "en retard" if k < 0 else "auj." if k == 0 else "demain" if k == 1 else S.DAYS_SHORT[dd.weekday()] if k < 7 else f"{dd.day}/{dd.month}"

        rows = [{"l": S.screen_text(i["title"])[:40], "c": 0, **({"r": due(i.get("due"))} if due(i.get("due")) else {})} for i in got[:8]]
        return {"label": title, "g": "t", "right": f"{len(got)} restante{'s' if len(got) > 1 else ''}" if got else "",
                "rows": rows, "left": len(got), "empty": "Tout est fait",
                "strip": (f"{title} : " + ", ".join(r["l"] for r in rows[:4])) if rows else f"{title} : tout est fait"}
    if w.type == "todo":
        items = [i for i in (s.get("items") or []) if isinstance(i, dict) and str(i.get("t", "")).strip()][:8]
        left = [i for i in items if not i.get("done")]
        title = str(s.get("title") or "À faire")[:24]
        rows = [{"l": str(i["t"])[:40], "c": 1 if i.get("done") else 0} for i in left + [i for i in items if i.get("done")]]
        return {"label": title, "g": "t", "right": f"{len(left)} restant{'s' if len(left) > 1 else ''}" if items else "",
                "rows": rows, "left": len(left), "empty": "Ajoutez des choses à faire dans l'appli",
                "strip": (f"{title} : " + ", ".join(str(i["t"]) for i in left[:4])) if left else f"{title} : tout est fait"}
    if w.type == "mail":
        tz = ZoneInfo(p.timezone)
        items = sorted(view.get("_dev_mail") or [], key=lambda m: -m["at"])
        n = len(items)
        rows = [{"l": (m["sender"] or m["app"] or "Mail")[:30], "r": S.hhmm(datetime.fromtimestamp(m["at"], tz))
                 if datetime.fromtimestamp(m["at"], tz).date() == now.astimezone(tz).date() else S.DAYS_SHORT[datetime.fromtimestamp(m["at"], tz).weekday()],
                 "s": m["subject"][:60]} for m in items[:6]]
        hero = f"{n} non lu{'s' if n > 1 else ''}" if n else ""
        return {"label": "Mails", "g": "e", "right": hero, "rows": rows, "count": n,
                "empty": "Aucun mail non lu" if view.get("_mail_on") else "Reliez vos mails dans l'appli",
                "strip": (f"{hero} · " + ", ".join(r["l"] for r in rows[:3])) if n else "Mails : aucun non lu"}
    if w.type == "messages":
        tz = ZoneInfo(p.timezone)
        items = sorted(view.get("_dev_messages") or [], key=lambda m: -m["at"])
        n = sum(m.get("count", 1) for m in items)
        show_text = view.get("_messages_text", True)

        def when(at: float) -> str:
            d = datetime.fromtimestamp(at, tz)
            return S.hhmm(d) if d.date() == now.astimezone(tz).date() else S.DAYS_SHORT[d.weekday()]

        def line(m: dict) -> str:
            c = m.get("count", 1)
            if not show_text or not m.get("text"):
                return f"{c} message{'s' if c > 1 else ''}" + (f" · {m['app']}" if m.get("app") else "")
            return (f"{m['sender']} : " if m.get("sender") else "") + m["text"]

        rows = [{"l": (m["who"] or m["app"] or "Message")[:30], "r": when(m["at"]), "s": line(m)[:60]} for m in items[:6]]
        hero = f"{n} non lu{'s' if n > 1 else ''}" if n else ""
        return {"label": "Messages", "g": "n", "right": hero, "rows": rows, "count": n,
                "empty": "Aucun message non lu" if view.get("_messages_on") else "Reliez vos messages dans l'appli",
                "strip": (f"{hero} · " + ", ".join(r["l"] for r in rows[:3])) if n else "Messages : aucun non lu"}
    if w.type == "chores":
        local = now.astimezone(ZoneInfo(p.timezone))
        wd = local.weekday()
        items = [i for i in (s.get("items") or []) if isinstance(i, dict) and str(i.get("t", "")).strip()][:12]
        done = set(s.get("done_on", {}).get(local.date().isoformat(), [])) if isinstance(s.get("done_on"), dict) else set()
        today = [i for i in items if wd in (i.get("days") or list(range(7)))]
        rows = [{"l": str(i["t"])[:40], "c": 1 if str(i["t"]) in done else 0} for i in today]
        rows.sort(key=lambda r: r["c"])
        later = []
        for k in range(1, 7):
            for i in items:
                if (wd + k) % 7 in (i.get("days") or []) and i not in today and str(i["t"]) not in [x["t"] for x in later]:
                    later.append({"t": str(i["t"]), "d": S.DAYS_SHORT[(wd + k) % 7], "n": k, "dl": "demain" if k == 1 else S.DAYS_LONG[(wd + k) % 7]})
        left = sum(1 for r in rows if not r["c"])
        return {"label": str(s.get("title") or "Maison")[:24], "g": "k",
                "right": f"{left} aujourd'hui" if rows else "", "rows": rows + [{"l": x["t"][:40], "r": x["d"]} for x in later[:3]],
                # V14 (OBJ-05) : un dessin par tâche, et le jour en toutes lettres
                "list": [{**r, "r": "aujourd'hui", "n": 0, "i": chore_icon(r["l"])} for r in rows]
                + [{"l": x["t"][:40], "r": x["dl"], "n": x["n"], "i": chore_icon(x["t"])} for x in later[:6]],
                "empty": "Ajoutez les tâches de la maison dans l'appli",
                "strip": ("Aujourd'hui : " + ", ".join(r["l"] for r in rows if not r["c"])) if left else "Maison : rien à faire aujourd'hui"}
    if w.type == "month":
        local = now.astimezone(ZoneInfo(p.timezone)).date()
        marks = set()
        for e in view.get("_dev_agenda") or []:
            d = datetime.fromtimestamp(e["start"], ZoneInfo(p.timezone)).date()
            if d.year == local.year and d.month == local.month:
                marks.add(d.day)
        bdays = [b["day"] for b in view.get("_dev_birthdays") or [] if b["month"] == local.month]
        first = local.replace(day=1)
        nxt = (first + timedelta(days=32)).replace(day=1)
        return {"year": local.year, "month": local.month, "today": local.day, "first_weekday": first.weekday(),
                "days": (nxt - first).days, "label": f"{S.MONTHS_LONG[local.month - 1]} {local.year}",
                "marks": sorted(marks), "birthdays": sorted(set(bdays)), "next": month_next(view, local, ZoneInfo(p.timezone))}
    if w.type == "sky":
        sun = S.sun_view(p, now)
        tz = ZoneInfo(p.timezone)
        moon = moon_phase(now.astimezone(tz))
        out = {"sun": sun, "moon": moon}
        frac = sun_frac(sun, now.astimezone(tz)) if sun else None
        if frac is not None:
            out["p"] = frac  # V14 (OBJ-05) : où en est le soleil sur son arc, de 0 (lever) à 1 (coucher)
        if sun:
            src = p.address or p.station
            rise, sset = sun_times(src.lat, src.lon, now.astimezone(tz).date(), tz)
            mins = int((sset - rise).total_seconds() // 60)
            out["day_length"] = f"{mins // 60} h {mins % 60:02d}"
            y_rise, y_set = sun_times(src.lat, src.lon, now.astimezone(tz).date() - timedelta(days=1), tz)
            if y_rise and y_set:
                delta = mins - int((y_set - y_rise).total_seconds() // 60)
                out["delta"] = delta  # minutes de jour gagnées (+) ou perdues (-) depuis hier
        return out
    if w.type == "birthday":
        return {"next": next_birthdays(view.get("_dev_birthdays") or [], now.astimezone(ZoneInfo(p.timezone)).date(), 6)}
    if w.type == "transit":
        allx = view.get("transit") or []
        entries = allx[: S.profile_shown_count(p)] if p.transport_count else visible_entries(allx)
        wide = w.w >= 3  # toute la largeur (ou presque)
        cased = p.widgets is not None or bool(view.get("_mine"))
        if not cased:
            cap = (4 if wide else 2) if w.h >= 3 else (2 if w.h == 2 or wide else 1)  # ce que la case peut montrer lisiblement
        else:  # V14 (OBJ-05) : une rangée par ligne, à chaque taille
            cap = w.w if w.h == 1 else (3 if w.w == 1 else 2) if w.h == 2 else 4 if wide else w.h
        n = max(1, min(int(s.get("count", 4 if cased else 3)), len(entries) or 1, cap))
        out = []
        for e in entries[:n]:
            e = dict(e)
            if not p.toggles.departures:
                e["following"] = []
            out.append(e)
        return {"entries": out}
    return {}


async def build_view(dev: S.Device, profile_key: str, layout: Optional[str] = None, screen: Optional[str] = None) -> dict:
    """Tout ce qu'affiche l'écran Transports (ou, avec screen="home", l'écran Maison) pour ce lieu."""
    p = dev.profiles.get(profile_key) or S.Profile()
    home = screen == "home"
    now = datetime.now(ZoneInfo(p.timezone))  # V14 (VILLE-03) : les heures calmes et le planning, à l'heure de l'objet
    view: dict[str, Any] = {
        "profile": profile_key, "configured": bool(p.station and p.line),
        "now": now.isoformat(), "time": S.hhmm(now.astimezone(ZoneInfo(p.timezone))),
        "timezone": p.timezone, "city": S.CITIES.get(p.timezone, "Paris"),
        "weather_mode": p.weather_mode, "departures_count": p.departures_count,
        "demo": False, "state": "ok", "toggles": p.toggles.model_dump(),
        "quiet_start": p.quiet_start, "quiet_end": p.quiet_end,
        # V13 (point 12) : « Voir sur l'écran maintenant » suspend la nuit un moment
        "quiet_now": S.in_quiet(now, p.quiet_start, p.quiet_end) and pause_remaining_minutes(dev.night_skip_until, now) is None,
        "night_skip_left": pause_remaining_minutes(dev.night_skip_until, now),
    }
    if not home:  # 10.0 : le trajet en cours (« Partir ») : l'aperçu de l'appli et l'objet montrent l'écran « En route »
        try:
            trip = trip_view(await S.db.trips.find_one({"_id": dev.device_id}), int(time.time()))
        except Exception:  # noqa: BLE001  (base absente dans les tests)
            trip = None
        if trip:
            view["trip"] = trip
    paused = pause_remaining_minutes(dev.paused_until, now)
    view["pause_minutes_left"] = paused
    view["screen_on"] = p.toggles.screen and not view["quiet_now"] and paused is None
    mode, style, nxt_switch = S.effective_screen(dev, now)
    view["display_mode"] = mode
    view["clock_style"] = style
    view["clock_options"] = dev.clock_options.model_dump()
    view["transport_dark"] = dev.transport_dark
    view["transport_count"] = S.profile_shown_count(p) if p.station else 1
    view["screen_schedule"] = {**dev.screen_schedule.model_dump(), "next_switch": nxt_switch.isoformat() if nxt_switch else None,
                               "override": dev.screen_override_until is not None and
                               pause_remaining_minutes(dev.screen_override_until, now) is not None}
    view["battery_display"] = dev.battery_display
    view["battery"] = {**battery_view(dev.battery_level), "estimate": battery_estimate(dev.battery_log, now)}
    view["clock"] = S.clock_view(now, p.timezone)
    await S.refresh_trip_plans(dev, now, p.timezone)  # V13 (point 32)
    view["alarms"], view["alarm"] = S.alarms_view(dev, now, p.timezone)
    view["message"] = S.effective_message(dev, now, ZoneInfo(p.timezone))
    view["message_history"] = dev.message_history
    walk_total = max(1, p.walk_auto + p.walk_adjust) + p.margin
    view["walk"] = {"minutes": max(1, p.walk_auto + p.walk_adjust), "margin": p.margin,
                    "pace": p.pace, "total": walk_total}
    places_by_id = {pl.id: pl for pl in dev.places}

    def origin_of(pid: Optional[str]):
        pl = places_by_id.get(pid or "")
        if pl:
            return pl.address
        # sans lieu, l'adresse peut n'être que la station principale recopiée : ce n'est pas d'où l'on part
        a = p.address
        if a is None or (p.station is not None and p.station.lat is not None and abs(a.lat - p.station.lat) < 1e-6 and abs(a.lon - p.station.lon) < 1e-6):
            return None
        return a

    if view["configured"]:
        # temps de marche du trajet principal : réglé à la main (ajusté), sinon mesuré depuis son lieu
        mw, main_on_foot = S.walk_from(origin_of(p.place_id), p.station, p.pace, (p.walk_auto + p.walk_adjust) if p.walk_adjust else 0, p.walk_auto)
        walk_total = max(1, mw) + p.margin
        view["walk"] = {"minutes": max(1, mw), "margin": p.margin, "pace": p.pace, "total": walk_total, "on_foot": main_on_foot}
    if not view["configured"]:
        view["state"] = "not_configured"
        view["layout"] = layout or "week"
        view["weekend_enabled"] = p.weekend_enabled
        return view
    view["station"] = p.station.name
    view["line"] = p.line.model_dump()
    view["direction"] = None if p.both_directions else p.direction

    use_walk = p.toggles.walking

    # Choix de la disposition (aucune E/S) …
    weekend_now = S.is_rest_day(now.date())
    use_weekend = not home and (layout == "weekend" or (layout is None and p.weekend_enabled and weekend_now))
    view["layout"] = "home" if home else "mine" if layout == "mine" else "weekend" if use_weekend else "week"
    view["weekend_enabled"] = p.weekend_enabled
    view["home_enabled"] = True  # V11 (D23)
    if home:
        widgets = p.home_widgets if p.home_widgets is not None else S.default_home_widgets(p)
    elif layout == "mine":  # V14 (EDIT-03) : les cases de Sur mesure, même quand un autre style est à l'écran
        widgets = my_layout(p)
    elif use_weekend:
        base = p.widgets if p.widgets is not None else S.default_widgets(p)
        widgets = p.widgets_weekend if p.widgets_weekend is not None else base
    else:
        widgets = p.widgets if p.widgets is not None else S.default_widgets(p)
    view["widgets_custom"] = home or layout == "mine" or p.widgets is not None
    view["cards"] = dev.home_cards if home else dev.card_style  # séparation des cases (cadres, traits, bandeaux)
    # écran Maison sans case de transport : aucun appel aux horaires (quota PRIM, batterie)
    needs_transit = not home or any(w.type in S.TRANSIT_WIDGETS for w in widgets)
    has_alert_widget = any(w.type == "alerts" for w in widgets)
    wants_station_alerts = any(w.type == "alerts" and w.settings.get("scope") == "station" for w in widgets)
    lat = p.address.lat if p.address else p.station.lat
    lon = p.address.lon if p.address else p.station.lon

    place_names = {pl.id: pl.name for pl in dev.places}

    async def extra_entry(x: S.ExtraStop) -> dict:
        """Arrêt supplémentaire (RER, bus, autre métro), avec son propre temps de marche."""
        xw, on_foot = S.walk_from(origin_of(x.place_id), x.station, p.pace, x.walk_minutes, walk_for_stop(x.station.distance_m, S.PACE_KMH[p.pace], 0))
        wt = xw + p.margin
        xdeps, xdemo = await S.fetch_stop_departures(x.station, x.line, x.direction, x.both_directions, now, x.direction_group)
        xs = summarize_departures(xdeps, now, wt, use_walk and on_foot, 4)
        return {**S.transit_entry(x.id, x.station, x.line, await S.shown_direction(x.station, x.line, x.direction, x.both_directions, x.direction_group, xdeps, xdemo), x.both_directions, xs, wt, xdemo), "visible": x.visible,
                "place_id": x.place_id, "place": place_names.get(x.place_id or ""), "too_far": not on_foot,
                "delay_hint": None if xdemo else await S.delay_hint(x.station, x.line, now)}

    async def weather_data() -> Optional[dict]:
        # toujours calculée : les cases Météo, l'horloge et « Aujourd'hui » en ont besoin, même sans le pied de page
        raw = await S.get_weather(lat, lon)
        return S.weather_view(raw) if raw else None

    async def nothing() -> None:
        return None

    async def no_deps() -> tuple[list, bool]:
        return [], False

    async def no_list() -> list:
        return []

    # … puis tous les appels réseau en parallèle : départs, arrêts supplémentaires, météo, alertes
    (deps, demo), extras, wx, line_alerts, station_alerts = await asyncio.gather(
        S.fetch_stop_departures(p.station, p.line, p.direction, p.both_directions, now, p.direction_group) if needs_transit else no_deps(),
        asyncio.gather(*[extra_entry(x) for x in p.extras]) if needs_transit else no_list(),
        weather_data(),
        S.lines_alerts(S.shown_lines(p)) if needs_transit else no_list(),  # en bandeau quand aucun widget « alertes » n'est placé
        S.get_alerts(p.station, p.line, "station") if wants_station_alerts else nothing(),
    )

    main_on_foot = view["walk"].get("on_foot", True)
    summ = summarize_departures(deps, now, walk_total, use_walk and main_on_foot, 4)
    if not needs_transit:
        pass
    elif summ["state"] == "no_service":
        view["state"] = "no_metro"
    else:
        view["next_minutes"] = summ["minutes"]
        view["next_time"] = summ["time"]
        view["next_destination"] = summ["destination"]
        view["next_realtime"] = summ.get("realtime")  # 10.0 : minute en direct (True) ou horaire prévu (False)
        view["leave_in_minutes"] = summ["leave"]
        view["following"] = summ["following"][: p.departures_count]
        view["following_all"] = summ["following"]
        view["skipped"] = summ["skipped"]

    main_dir = await S.shown_direction(p.station, p.line, p.direction, p.both_directions, p.direction_group, deps, demo) if needs_transit else p.direction
    if needs_transit and not p.both_directions:
        view["direction"] = main_dir
    main_entry = {**S.transit_entry(MAIN_ID, p.station, p.line, main_dir, p.both_directions, summ, walk_total, demo),
                  "visible": p.main_visible, "place_id": p.place_id, "place": place_names.get(p.place_id or ""), "too_far": not main_on_foot,
                  "delay_hint": None if demo or not needs_transit else await S.delay_hint(p.station, p.line, now)}
    view["transit"] = order_entries([main_entry, *extras], p.stop_order)
    if p.transport_count:  # les N premiers de la liste sont à l'écran
        n = S.profile_shown_count(p)
        for k, e in enumerate(view["transit"]):
            e["visible"] = k < n
    view["demo"] = demo or any(e["demo"] for e in extras)
    view["weather"] = wx

    # Gentle night mode: clock + tomorrow's weather during quiet hours
    if view["quiet_now"] and p.night_mode and p.toggles.screen:
        local = now.astimezone(ZoneInfo(p.timezone))
        upcoming_today = local.hour < 12  # after midnight, the "next day" is today
        view["night"] = {"time": S.hhmm(local), "date": f"{S.DAYS_FR[local.weekday()]} {local.day} {S.MONTHS_FR[local.month - 1]}",
                         "tomorrow": (wx or {}).get("day" if upcoming_today else "tomorrow"),
                         "label": "Aujourd'hui" if upcoming_today else "Demain", "wake": p.quiet_end}

    view["alerts"] = line_alerts
    view["alert_banner"] = line_alerts[0] if line_alerts and not has_alert_widget and not home else None
    reason = S.disruption_reason(line_alerts)
    view["disruption"] = reason
    if reason:  # réveils qui avancent quand le trafic est perturbé
        view["alarms"], view["alarm"] = S.alarms_view(dev, now, p.timezone, reason)

    view["_dev_agenda"] = [e.model_dump() for e in dev.agenda]
    view["_dev_birthdays"] = [b.model_dump() for b in dev.birthdays]
    view["_dev_mail"] = [m.model_dump() for m in dev.mail]
    if dev.google and dev.google.gmail and dev.google.refresh_token and any(w.type == "mail" for w in widgets):
        got = await S.gmail_unread(dev.device_id, dev.google.refresh_token)
        if got is not None:  # Gmail répond : ses non-lus, plus ceux des autres applis de mail du téléphone
            view["_dev_mail"] = got + [m for m in view["_dev_mail"] if (m.get("app") or "").lower() not in ("gmail",)]
    view["_mail_on"] = dev.mail_on or bool(dev.google and dev.google.gmail)
    view["_dev_messages"] = [m.model_dump() for m in dev.messages]
    view["_dev_google"] = dev.google.refresh_token if dev.google else None
    view["_dev_id"] = dev.device_id
    view["_messages_on"] = dev.messages_on
    view["_messages_text"] = dev.messages_text
    view["_mine"] = layout == "mine"
    view["widgets"] = []
    for w in widgets:
        view["widgets"].append({**w.model_dump(), "hidden": S.widget_hidden(w, p.toggles, home or layout == "mine" or p.widgets is not None) or S.widget_off_now(w, now, ZoneInfo(p.timezone)),
                                **S.case_style(w), "data": await S.widget_data(w, p, view, now, station_alerts or [])})
    view.pop("_mine", None)
    view.pop("_dev_agenda", None)
    view.pop("_dev_birthdays", None)
    view.pop("_dev_mail", None)
    view.pop("_mail_on", None)
    for k in ("_dev_messages", "_messages_on", "_messages_text", "_dev_google", "_dev_id"):
        view.pop(k, None)
    tz = ZoneInfo(p.timezone)
    shown = tuple(w["type"] for w in view["widgets"] if not w["hidden"])
    view["day_band"] = S.day_band(dev, now, tz, shown)
    # 10.0 : la barre d'info (V14, OBJ-02 : une seule info, la plus urgente ; le mot du jour quand il n'y en a pas) ; pas de perturbation si une case
    # « Info trafic » est déjà là, ni de rendez-vous si une case Agenda le montre (comme le mot du jour)
    events = [e.model_dump() for e in dev.agenda] if dev.agenda_on_screen and "agenda" not in shown else []
    # V14 (OBJ-02) : une ligne coupée dit où elle s'arrête : le terminus du moment, quand ce n'est pas celui choisi
    ends = {ln.id: e["direction"] for e, ln, want in [(main_entry, p.line, p.direction), *((e, x.line, x.direction) for e, x in zip(extras, p.extras))]
            if want and e.get("direction") and e["direction"] != want}
    bar = info_bar(line_alerts if not has_alert_widget and not home else [], events, now, tz,
                   alerts_on=dev.info_alerts, lead=dev.info_lead, band=view["day_band"], ends=ends)
    for it in [*bar["items"], *([bar["also"]] if bar.get("also") else [])]:  # les polices de l'objet n'ont ni émoji ni tiret long : « 14–15 » devient « 14-15 »
        for k in ("title", "text", "short", "tiny", "where"):
            if isinstance(it.get(k), str):
                it[k] = S.screen_text(it[k])
    view["info_bar"] = bar
    view["picture"] = S.picture_now(dev, p, now, tz)
    await S.music_refresh(dev)
    view["music"] = S.music_now(dev, now)
    view["london_light"] = dev.london_light
    if dev.transport_style == "gare" and dev.gare:  # aperçu du style « Gare » dans l'appli
        rows, gdemo = await S.gare_rows_safe(dev.gare.id, now, dev.gare.board, dev.gare.trains)
        view["gare"] = {"id": dev.gare.id, "name": dev.gare.name, "rows": rows, "demo": gdemo, "board": dev.gare.board, "trains": dev.gare.trains}
    view["agenda_next"] = S.agenda_view([e.model_dump() for e in dev.agenda], now, tz, 3)
    view["birthdays_today"] = birthdays_on([b.model_dump() for b in dev.birthdays], now.astimezone(tz).date())
    view["sun"] = S.sun_view(p, now)
    view["moon"] = moon_phase(now.astimezone(tz))
    view["fete"] = fete_du_jour(now.astimezone(tz))  # V14 (Calendrier) : la fête du jour, pour l'aperçu
    view["away"] = S.away_view(dev, now, tz)

    last_seen = dev.last_seen
    online = None
    if last_seen:
        online = (datetime.now(timezone.utc) - datetime.fromisoformat(last_seen)) < timedelta(minutes=15)
    view["device"] = {"battery_level": dev.battery_level, "wifi_ok": dev.wifi_ok,
                      "last_seen": last_seen, "online": online, "paired": last_seen is not None}
    return view


def mark_live(device_id: str) -> None:
    S._live[device_id] = time.time() + S.LIVE_WINDOW


def live_left(device_id: str) -> int:
    return max(0, int(S._live.get(device_id, 0) - time.time()))


@router.get("/dashboard/{device_id}")
async def dashboard(device_id: str, profile: Optional[Literal["home", "work"]] = None,
                    layout: Optional[Literal["week", "weekend", "mine"]] = None, screen: Optional[Literal["home"]] = None,
                    request: Request = None, x_pin: Optional[str] = Header(default=None)):
    dev = await S.load_device(device_id, request)
    S.check_pin(dev, x_pin)
    S.mark_live(dev.device_id)
    await S.upgrade_demo_stops(dev)
    view = await S.build_view(dev, profile or dev.active_profile, layout, screen)
    view.setdefault("device", {"battery_level": dev.battery_level, "wifi_ok": dev.wifi_ok,
                               "last_seen": dev.last_seen, "online": None, "paired": dev.last_seen is not None})
    return view


def sketch_source(folder: Path, code: str, api: str) -> str:
    """V13 (09/12, Malo : « Programme à téléverser ne marche pas ») : le programme de l'objet en un seul fichier.
    Chaque « #include "x.h" » d'un fichier du dossier est remplacé par ce fichier, à tous les niveaux et une seule fois.
    Avant, la liste des fichiers était écrite à la main : art_1900.h, renommé art_1900b.h le 8/12, manquait — le serveur
    répondait une erreur au lieu du programme."""
    seen: set = set()

    def inline(text: str) -> str:
        def rep(m):
            name = m.group(1)
            f = folder / name
            if not f.is_file():
                return m.group(0)  # un fichier d'Arduino (driver/rtc_io.h…) : laissé tel quel
            if name in seen:
                return f"// {name} : déjà inclus plus haut"
            seen.add(name)
            return inline(f.read_text(encoding="utf-8"))
        return re.sub(r'^[ \t]*#include "([^"]+)"[ \t]*$', rep, text, flags=re.M)

    src = inline((folder / "metro_display.ino").read_text(encoding="utf-8"))
    return src.replace("{{PAIRING_CODE}}", code).replace("{{API_BASE}}", api)


def _ink(img) -> tuple[bytes, bytes]:
    """Image (mode L, 800 × 480) → (bits pour l'objet, PNG d'aperçu)."""
    import io
    from PIL import Image, ImageOps
    bw = img.convert("1")  # tramage
    ink = bw.point(lambda v: 0 if v else 255).convert("1", dither=Image.Dither.NONE)  # 1 = noir
    png = io.BytesIO()
    bw.save(png, "PNG", optimize=True)
    return ink.tobytes(), png.getvalue()


def grain_bits(data: bytes) -> tuple[bytes, bytes]:
    """10.0 (Labo, « Le grain de l'encre ») : la photo tramée avec un grain de pellicule — un léger bruit avant la trame,
    qui donne des points irréguliers plutôt que les motifs réguliers d'une trame seule."""
    import io
    from PIL import Image, ImageChops, ImageEnhance, ImageOps
    img = Image.open(io.BytesIO(data))
    img = ImageOps.exif_transpose(img).convert("L")
    img = ImageOps.fit(img, (S.PIC_W, S.PIC_H), Image.LANCZOS)
    img = ImageOps.autocontrast(img, cutoff=2)
    img = ImageEnhance.Contrast(img).enhance(1.25)
    noise = Image.effect_noise((S.PIC_W, S.PIC_H), 22)  # gaussien, centré sur 128
    img = ImageChops.add(img, noise, scale=1.0, offset=-128)
    return S._ink(img)


def photo_bits(data: bytes) -> tuple[bytes, bytes]:
    import io
    from PIL import Image, ImageEnhance, ImageOps
    img = Image.open(io.BytesIO(data))
    img = ImageOps.exif_transpose(img).convert("L")
    img = ImageOps.fit(img, (S.PIC_W, S.PIC_H), Image.LANCZOS)
    img = ImageOps.autocontrast(img, cutoff=1)
    img = ImageEnhance.Contrast(img).enhance(1.15)  # l'encre aime le contraste
    return S._ink(img)


def _draw_font(px: int):
    from PIL import ImageFont
    for path in ("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", "DejaVuSans-Bold.ttf"):
        try:
            return ImageFont.truetype(path, px)
        except Exception:  # noqa: BLE001
            S._quiet()  # V14 (STAB-01) : comptée, plus avalée sans trace
            pass
    try:
        return ImageFont.load_default(size=px)  # Pillow ≥ 10.1 : police vectorielle intégrée
    except TypeError:
        return ImageFont.load_default()


def drawing_bits(strokes: List[S.Stroke], texts: Optional[List["DrawText"]] = None) -> tuple[bytes, bytes]:
    from PIL import Image, ImageDraw
    img = Image.new("L", (S.PIC_W, S.PIC_H), 255)
    d = ImageDraw.Draw(img)
    k = S.PIC_W / 1000
    for st in strokes:
        pts = [(st.points[i] * k, st.points[i + 1] * k) for i in range(0, len(st.points) - 1, 2)]
        w = {1: 4, 2: 8, 3: 14, 4: 22}[st.width]
        if len(pts) == 1:
            pts = pts * 2
        d.line(pts, fill=0, width=w, joint="curve")
        for x, y in (pts[0], pts[-1]):  # bouts arrondis
            d.ellipse((x - w / 2, y - w / 2, x + w / 2, y + w / 2), fill=0)
    for tx in texts or []:  # hauteur des lettres : 40, 64, 96 ou 140 (sur 1000 de large)
        px = round({1: 40, 2: 64, 3: 96, 4: 140}[tx.size] * k)
        d.text((tx.x * k, tx.y * k), tx.t, fill=0, font=S._draw_font(px))
    return S._ink(img)


async def save_picture(dev: S.Device, kind: str, bits: bytes, png: bytes) -> int:
    v = int(time.time())
    await S.db.pictures.update_one({"device_id": dev.device_id, "kind": kind},
                                 {"$set": {"device_id": dev.device_id, "kind": kind, "bits": bits, "png": png, "v": v}}, upsert=True)
    return v


def picture_now(dev: S.Device, p: "Profile", now: datetime, tz) -> Optional[dict]:
    """Image à montrer maintenant : le dessin (pendant sa durée), sinon la photo selon le moment choisi."""
    if dev.drawing_version and dev.drawing_until and pause_remaining_minutes(dev.drawing_until, now) is not None:
        return {"kind": "drawing", "v": dev.drawing_version, "path": f"/esp32/picture/{dev.device_id}/drawing"}
    ink = dev.labo_ink and dev.week_photos > 0  # 10.0 (Labo) : la photo de la semaine, tramée, l'heure dans un coin
    if (not dev.photo_version and not ink) or dev.photo_when == "off":
        return None
    local = now.astimezone(tz)
    paused = pause_remaining_minutes(dev.paused_until, now) is not None
    show = (dev.photo_when == "always"
            or (dev.photo_when == "weekend" and local.weekday() >= 5)
            or (dev.photo_when == "night" and S.in_quiet(local, p.quiet_start, p.quiet_end))
            or (dev.photo_when == "range" and S.in_quiet(local, dev.photo_start, dev.photo_end))
            or (dev.photo_when == "pause" and paused))
    if not show:
        return None
    if ink:  # une photo par semaine, à tour de rôle ; « v » change avec elle (l'objet la retélécharge une fois)
        i = local.isocalendar().week % min(dev.week_photos, 8)
        return {"kind": "photo", "v": dev.week_photos_v + i, "path": f"/esp32/picture/{dev.device_id}/week{i}", "pause": paused, "clock": True}
    # « pause » : l'objet montre la photo pendant la pause (au lieu de l'écran blanc)
    return {"kind": "photo", "v": dev.photo_version, "path": f"/esp32/picture/{dev.device_id}/photo", "pause": paused,
            "clock": bool(dev.labo_ink)}


def music_text(np: dict) -> str:
    """« Titre · Artiste » en Latin-1 (les polices de l'objet), 80 caractères au plus."""
    t = clean_alert_text(f"{np.get('title', '')}{' · ' + np['artist'] if np.get('artist') else ''}")
    t = t.translate({0x2013: "-", 0x2014: "-", 0x2019: "'", 0x2018: "'", 0x201C: '"', 0x201D: '"', 0x2026: "..."})
    return "".join(ch if ord(ch) < 256 else "?" for ch in t)[:80]


def music_now(dev: S.Device, now: datetime) -> Optional[dict]:
    """Le morceau lancé il y a moins de `music_seconds` : bandeau « En écoute » sur l'écran, puis il s'efface."""
    np = dev.now_playing
    if not dev.music_band or not np or not np.get("at"):
        return None
    try:
        start = datetime.fromisoformat(np["at"])
    except ValueError:
        return None
    until = start + timedelta(seconds=dev.music_seconds)
    if now >= until:
        return None
    return {"text": S.music_text(np), "app": np.get("app", ""), "until": int(until.timestamp())}


@router.put("/devices/{device_id}/photo")
async def put_photo(device_id: str, body: S.PhotoIn, request: Request = None, x_pin: Optional[str] = Header(default=None)):
    import base64
    dev = await S.load_device(device_id, request)
    S.check_pin(dev, x_pin)
    try:
        bits, png = S.photo_bits(base64.b64decode(body.image.split(",")[-1]))
    except Exception:
        raise HTTPException(422, "Image illisible")
    v = await S.save_picture(dev, "photo", bits, png)
    upd = {"photo_version": v, "photo_when": body.when or (dev.photo_when if dev.photo_when != "off" else "night")}
    await S.db.devices.update_one({"_id": ObjectId(dev.id)}, {"$set": upd})
    for k, val in upd.items():
        setattr(dev, k, val)
    return S.device_public(dev)


@router.delete("/devices/{device_id}/photo")
async def delete_photo(device_id: str, request: Request = None, x_pin: Optional[str] = Header(default=None)):
    dev = await S.load_device(device_id, request)
    S.check_pin(dev, x_pin)
    await S.db.devices.update_one({"_id": ObjectId(dev.id)}, {"$set": {"photo_version": None, "photo_when": "off"}})
    dev.photo_version, dev.photo_when = None, "off"
    return S.device_public(dev)


@router.put("/devices/{device_id}/photos/week")
async def put_week_photos(device_id: str, body: S.WeekPhotosIn, request: Request = None, x_pin: Optional[str] = Header(default=None)):
    """10.0 (Labo, « Le grain de l'encre ») : jusqu'à 8 photos, une par semaine, tramées avec du grain."""
    import base64
    dev = await S.load_device(device_id, request)
    S.check_pin(dev, x_pin)
    out = []
    for raw in body.images:
        try:
            out.append(S.grain_bits(base64.b64decode(raw.split(",")[-1])))
        except Exception:
            raise HTTPException(422, "Image illisible")
    v = int(time.time())
    for i, (bits, png) in enumerate(out):
        await S.save_picture(dev, f"week{i}", bits, png)
    upd = {"week_photos": len(out), "week_photos_v": v, "photo_when": body.when or (dev.photo_when if dev.photo_when != "off" else "night")}
    await S.db.devices.update_one({"_id": ObjectId(dev.id)}, {"$set": upd})
    for k, val in upd.items():
        setattr(dev, k, val)
    return S.device_public(dev)


@router.delete("/devices/{device_id}/photos/week")
async def delete_week_photos(device_id: str, request: Request = None, x_pin: Optional[str] = Header(default=None)):
    dev = await S.load_device(device_id, request)
    S.check_pin(dev, x_pin)
    await S.db.devices.update_one({"_id": ObjectId(dev.id)}, {"$set": {"week_photos": 0}})
    await S.db.pictures.delete_many({"device_id": dev.device_id, "kind": {"$regex": "^week"}})
    dev.week_photos = 0
    return S.device_public(dev)


@router.put("/devices/{device_id}/drawing")
async def put_drawing(device_id: str, body: S.DrawingIn, request: Request = None, x_pin: Optional[str] = Header(default=None)):
    dev = await S.load_device(device_id, request)
    S.check_pin(dev, x_pin)
    if not body.strokes and not body.texts:
        raise HTTPException(422, "Dessin vide")
    bits, png = S.drawing_bits(body.strokes, body.texts)
    v = await S.save_picture(dev, "drawing", bits, png)
    until = (S.dev_now(dev) + timedelta(minutes=body.minutes)).isoformat()
    await S.db.devices.update_one({"_id": ObjectId(dev.id)}, {"$set": {"drawing_version": v, "drawing_until": until}})
    dev.drawing_version, dev.drawing_until = v, until
    return S.device_public(dev)


@router.delete("/devices/{device_id}/drawing")
async def delete_drawing(device_id: str, request: Request = None, x_pin: Optional[str] = Header(default=None)):
    dev = await S.load_device(device_id, request)
    S.check_pin(dev, x_pin)
    await S.db.devices.update_one({"_id": ObjectId(dev.id)}, {"$set": {"drawing_until": None}})
    dev.drawing_until = None
    return S.device_public(dev)


@router.get("/devices/{device_id}/picture/{kind}.png")
async def picture_png(device_id: str, kind: Literal["photo", "drawing", "week0", "week1", "week2", "week3", "week4", "week5", "week6", "week7"], request: Request = None, x_pin: Optional[str] = Header(default=None)):
    """Aperçu (tel que l'objet le dessinera) pour l'appli."""
    dev = await S.load_device(device_id, request)
    S.check_pin(dev, x_pin)
    doc = await S.db.pictures.find_one({"device_id": dev.device_id, "kind": kind})
    if not doc:
        raise HTTPException(404, "No picture")
    return Response(content=bytes(doc["png"]), media_type="image/png", headers={"Cache-Control": "no-cache"})


@router.get("/esp32/picture/{device_id}/{kind}")
async def esp32_picture(device_id: str, kind: Literal["photo", "drawing", "week0", "week1", "week2", "week3", "week4", "week5", "week6", "week7"]):
    """Image 1 bit pour l'objet (48 000 octets)."""
    doc = await S.db.pictures.find_one({"device_id": device_id.upper(), "kind": kind})
    if not doc:
        raise HTTPException(404, "No picture")
    return Response(content=bytes(doc["bits"]), media_type="application/octet-stream")


def _resample(x: list, rate: int, out_rate: int = S.SND_RATE) -> list:
    if rate == out_rate or not x:
        return x
    step, n = rate / out_rate, int(len(x) * out_rate / rate)
    return [x[min(int(i * step), len(x) - 1)] for i in range(n)]


def sound_pcm(raw: bytes) -> bytes:
    """Fichier audio → 8 000 échantillons/s, 8 bits non signés, mono, au plus 12 s, silence du début retiré, normalisé."""
    import array
    if raw[:4] == b"RIFF":
        import io
        import wave
        with wave.open(io.BytesIO(raw)) as w:
            ch, sw, rate = w.getnchannels(), w.getsampwidth(), w.getframerate()
            frames = w.readframes(min(w.getnframes(), rate * (S.SND_MAX_S + 5)))
        if sw == 1:
            data = [(b - 128) * 256 for b in frames]
        elif sw == 2:
            data = array.array("h", frames).tolist()
        else:
            raise ValueError("format WAV non pris en charge")
        mono = [sum(data[i:i + ch]) // ch for i in range(0, len(data) - ch + 1, ch)]
        samples = S._resample(mono, rate)
    else:
        import miniaudio
        dec = miniaudio.decode(raw, output_format=miniaudio.SampleFormat.SIGNED16, nchannels=1, sample_rate=S.SND_RATE)
        samples = dec.samples.tolist()
    peak0 = max((abs(v) for v in samples), default=0)
    start = next((i for i, v in enumerate(samples) if abs(v) > peak0 * 0.05), 0)
    samples = samples[start:start + S.SND_RATE * S.SND_MAX_S]
    if len(samples) < S.SND_RATE // 4:
        raise ValueError("son trop court")
    peak = max(abs(v) for v in samples) or 1
    return bytes(max(0, min(255, 128 + int(v * 120 / peak))) for v in samples)


@router.put("/devices/{device_id}/sound_file")
async def put_sound_file(device_id: str, body: S.SoundFileIn, x_pin: Optional[str] = Header(default=None)):
    """Son de réveil choisi sur le téléphone : converti pour le buzzer de l'objet, qui le télécharge une fois."""
    dev = await S.load_device(device_id)
    S.check_pin(dev, x_pin)
    try:
        pcm = S.sound_pcm(base64.b64decode(body.audio.split(",")[-1]))
    except Exception as e:  # noqa: BLE001
        S.logger.info("son illisible : %s", e)
        raise HTTPException(422, "Fichier audio illisible : essayez un MP3 ou un WAV")
    v = int(time.time())
    await S.db.sounds.update_one({"device_id": dev.device_id}, {"$set": {"pcm": pcm, "v": v}}, upsert=True)
    dev.sound_file = {"name": body.name.strip()[:30], "v": v, "seconds": round(len(pcm) / S.SND_RATE, 1)}
    dev.sound.ringtone = "fichier"
    await S.db.devices.update_one({"device_id": dev.device_id}, {"$set": {"sound_file": dev.sound_file, "sound": dev.sound.model_dump()}})
    return S.device_public(dev)


@router.delete("/devices/{device_id}/sound_file")
async def delete_sound_file(device_id: str, x_pin: Optional[str] = Header(default=None)):
    dev = await S.load_device(device_id)
    S.check_pin(dev, x_pin)
    await S.db.sounds.delete_one({"device_id": dev.device_id})
    if dev.sound.ringtone == "fichier":
        dev.sound.ringtone = "bips"
    upd = {"sound_file": None, "sound": dev.sound.model_dump()}
    dev.sound_file = None
    await S.db.devices.update_one({"device_id": dev.device_id}, {"$set": upd})
    return S.device_public(dev)


@router.get("/esp32/sound/{device_id}")
async def esp32_sound(device_id: str):
    doc = await S.db.sounds.find_one({"device_id": device_id.upper()})
    if not doc:
        raise HTTPException(404, "No sound")
    return Response(content=bytes(doc["pcm"]), media_type="application/octet-stream")


@router.get("/esp32/sketch/{device_id}")
async def esp32_sketch(device_id: str, request: Request):
    dev = await S.load_device(device_id)
    proto = request.headers.get("x-forwarded-proto", request.url.scheme).split(",")[0]
    host = request.headers.get("x-forwarded-host") or request.headers.get("host")
    src = S.sketch_source(S.ROOT_DIR.parent / "esp32" / "metro_display", dev.device_id, f"{proto}://{host}/api")
    return PlainTextResponse(src, headers={"Content-Disposition": 'attachment; filename="metro_display.ino"'})


@router.post("/layouts")
async def share_layout(body: S.SharedLayout):
    alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
    import secrets as _s
    for _ in range(5):
        code = "".join(_s.choice(alphabet) for _ in range(6))
        if not await S.db.shared_layouts.find_one({"code": code}):
            break
    await S.db.shared_layouts.insert_one({"code": code, "widgets": [w.model_dump() for w in body.widgets], "grid_cols": S.GRID_COLS,
                                        "created_at": datetime.now(timezone.utc).isoformat()})
    return {"code": code}


@router.get("/layouts/{code}")
async def get_layout(code: str):
    doc = await S.db.shared_layouts.find_one({"code": code.upper()}, {"_id": 0})
    if not doc:
        raise HTTPException(404, "Layout not found")
    return {"code": doc["code"], "widgets": S.migrate_widgets(doc)["widgets"], "grid_cols": S.GRID_COLS}


def battery_payload(dev: S.Device) -> dict:
    """Ce que l'objet dessine pour la batterie (forme choisie) et si l'appli doit avertir."""
    return {**battery_view(dev.battery_level), "show": battery_shown(dev.battery_display, dev.battery_level),
            "display": dev.battery_display, "style": dev.battery_style, "percent": dev.battery_percent}


def daily_message_now(dev: S.Device, now: datetime, tz) -> Optional[str]:
    m = dev.message_daily
    if not m.enabled or not m.text.strip():
        return None
    local = now.astimezone(tz)
    if local.weekday() not in m.days:
        return None
    return m.text.strip() if S.in_quiet(local, m.start, m.end) else None


def effective_message(dev: S.Device, now: datetime, tz) -> Optional[dict]:
    """Le message du téléphone, sinon le message de chaque jour s'il est l'heure."""
    left = message_left_minutes(dev.message.model_dump() if dev.message else None, now)
    if left is not None:
        return {"text": dev.message.text, "sender": dev.message.sender, "until": dev.message.until,
                "minutes_left": min(left, 1440), "forever": left > 60 * 24 * 7}
    daily = S.daily_message_now(dev, now, tz)
    if not daily:
        return None
    local = now.astimezone(tz)
    eh, em = map(int, dev.message_daily.end.split(":"))
    end = local.replace(hour=eh, minute=em, second=0, microsecond=0)
    if end <= local:
        end += timedelta(days=1)
    return {"text": daily, "sender": "", "daily": True, "minutes_left": max(1, int((end - local).total_seconds() // 60))}


def theme_for(style: str, firmware: int) -> str:
    """Le style de l'écran Transport que le programme de l'objet sait dessiner."""
    return S.THEMES10_FALLBACK.get(style, style) if firmware < S.FACES10_FIRMWARE else style


def legacy_modes(obj):
    """Pour un programme de l'objet d'avant la 7.0 : « train » devient « rer » partout dans ce qu'on lui envoie."""
    if isinstance(obj, dict):
        return {k: ("rer" if k == "mode" and v == "train" else S.legacy_modes(v)) for k, v in obj.items()}
    if isinstance(obj, list):
        return [S.legacy_modes(x) for x in obj]
    return obj


async def display_payload(dev: S.Device) -> dict:
    out = await S._display_payload(dev)
    if out.get("away"):  # mode absence : l'écran montre seulement la date du retour
        out["screen_on"] = False
        if not dev.away_alarms:  # 10.0 : les réveils se taisent aussi sur l'écran Transports et Maison (avant : l'horloge seulement)
            out["alarms"] = [{**a, "enabled": False} for a in out.get("alarms") or []]
            if out.get("alarm"):
                out["alarm"] = {**out["alarm"], "enabled": False}
    if (dev.firmware_version or 0) < S.TRAIN_FIRMWARE:
        out = S.legacy_modes(out)
    if S.live_left(dev.device_id):
        out["live"] = S.live_left(dev.device_id)
    try:
        await S.add_easter(dev, out)
    except Exception as e:  # noqa: BLE001 — un petit secret ne doit jamais empêcher l'écran de s'afficher
        S.logger.warning("easter eggs: %s", e)
    return out


async def add_easter(dev: S.Device, out: dict) -> None:
    """10.0 : les easter eggs de l'objet (programme 29 et plus ; les autres ignorent ces champs). Le tableau à palettes
    une minute après 7 touchers sur la version ; le départ fantôme du 1er avril ; le liseré de la première neige.
    (11:11, « Midi », le Nouvel An et le cadran « 1900 » sont dessinés par l'objet lui-même.)"""
    if (dev.firmware_version or 0) < S.FACES10_FIRMWARE:
        return
    p = dev.profiles.get("home") or S.Profile()
    local = datetime.now(ZoneInfo(p.timezone))
    transit = next((w for w in out.get("widgets") or [] if w.get("type") == "transit" and isinstance(w.get("data"), dict)), None)
    if dev.flap_until and dev.flap_until > time.time():
        entries = (transit or {}).get("data", {}).get("entries") or []
        if not entries:  # horloge, écran Maison sans case de transport : les départs de la page Transports
            entries = (await S.build_view(dev, S.effective_profile(dev, S.dev_now(dev)))).get("transit") or []
        out["easter"] = {"kind": "flap", "rows": flap_rows(entries)}
    if local.month == 4 and local.day == 1 and transit:
        transit["data"] = {**transit["data"], "entries": ghost_departure(transit["data"].get("entries") or [])}
    src = p.address or p.station
    raw = await S.get_weather(src.lat, src.lon) if src else None
    code = (S.weather_view(raw) or {}).get("weather_code") if raw else None
    today = local.date().isoformat()
    first = first_snow_day(code, today, dev.first_snow, season_start(today))
    if first and first != dev.first_snow:
        dev.first_snow = first
        await S.db.devices.update_one({"_id": ObjectId(dev.id)}, {"$set": {"first_snow": first}})
    if first == today:
        out["snow"] = True


def auto_face_for(dev: S.Device, now: datetime) -> Optional[str]:
    """V14 : le cadran du moment quand l'horloge change toute seule (le jour ou l'heure, dans l'ordre de Mes cadrans)."""
    mine = mine_or_default(dev.clock_options.mine, dev.clock_style)
    if len(mine) < 2:
        return None
    p = dev.profiles.get("home") or S.Profile()
    local = now.astimezone(ZoneInfo(p.timezone))
    n = local.toordinal() if dev.clock_options.auto_face == "day" else local.toordinal() * 24 + local.hour
    return mine[n % len(mine)]


def day_events_view(dev: S.Device, now: datetime, tz) -> list:
    """V14 (La frise) : les rendez-vous d'aujourd'hui, en minutes depuis minuit, pour la frise de la journée (5 au plus)."""
    local = now.astimezone(tz)
    out = []
    for e in sorted((x.model_dump() for x in dev.agenda), key=lambda x: x["start"]):
        if e.get("all_day"):
            continue
        st = datetime.fromtimestamp(e["start"], tz)
        if st.date() != local.date():
            continue
        out.append({"m": st.hour * 60 + st.minute, "t": (e.get("title") or "")[:14]})
    return out[:5]


async def next_metro_view(dev: S.Device, key: str) -> Optional[dict]:
    """V14 : « Prochain métro » sur l'horloge — la première ligne de la page Transports et ses prochains passages
    (« 22:54 », …) ; l'objet en déduit lui-même les minutes, chaque minute, jusqu'à sa prochaine visite."""
    try:
        v = await S.build_view(dev, key)
    except Exception:
        S._quiet()  # V14 (STAB-01) : comptée, plus avalée sans trace
        return None
    for e in v.get("transit") or []:
        if e.get("state") != "ok" or not e.get("time") or not e.get("line"):
            continue
        times = [e["time"], *[x for x in (e.get("following") or []) if isinstance(x, str)]][:6]
        return {"code": str(e["line"].get("code") or "")[:4], "times": times}
    return None


async def _display_payload(dev: S.Device) -> dict:
    now = S.dev_now(dev)
    key = S.effective_profile(dev, now)
    p = dev.profiles.get(key) or S.Profile()
    paused = pause_remaining_minutes(dev.paused_until, now)
    mode, style, nxt_switch = S.effective_screen(dev, now)
    # V14 (point 3, Mes cadrans) : « Changer de cadran tout seul » — chaque jour ou chaque heure, le cadran suivant de Mes
    # cadrans (le même pour tout le jour ou toute l'heure, retrouvé par le calcul ; gardé pour que l'appli le montre)
    if mode == "clock" and dev.clock_options.auto_face != "off":
        auto = S.auto_face_for(dev, now)
        if auto and auto != style:
            style = auto
            if dev.clock_style != auto:
                dev.clock_style = auto
                await S.db.devices.update_one({"_id": ObjectId(dev.id)}, {"$set": {"clock_style": auto}})
    left = message_left_minutes(dev.message.model_dump() if dev.message else None, now)
    await S.refresh_trip_plans(dev, now, p.timezone)  # V13 (point 32) : le réveil de trajet du jour
    alarms, first = S.alarms_view(dev, now, p.timezone)
    tz = ZoneInfo(p.timezone)
    away = S.away_view(dev, now, tz)
    if away and not dev.away_alarms:  # absence : les réveils se taisent (sauf si l'on a choisi de les garder)
        alarms = [{**a, "enabled": False} for a in alarms]
        first = {**first, "enabled": False}
    sun = S.sun_view(p, now)
    night = bool(sun and sun["night"] and dev.auto_dark == "sun")  # fond noir du coucher au lever du soleil
    # 10.0 : l'objet revient voir le serveur juste avant un réveil qui peut avancer (ligne perturbée) et juste après un
    # réveil qui change son écran — sinon il ne se connecte que toutes les 15 min en mode horloge
    wake = None if (away and not dev.away_alarms) else alarm_logic.wake_points(alarm_logic.as_dicts(dev.alarms), now.astimezone(tz))
    # 10.0 (Labo, « Lucioles ») : l'étape de trame avant le réveil, et un passage toutes les 5 minutes pendant ce temps
    ff_level, ff_wake = (0, None) if (away and not dev.away_alarms) or not dev.labo_fireflies else fireflies_step(alarms, now)
    nxt_sync = min([x for x in (nxt_switch, wake, ff_wake) if x is not None], default=None)
    latest = S.firmware_latest()
    want_update = dev.firmware_update and latest is not None and (dev.firmware_version or 0) < latest
    fw = dev.firmware_version or 0
    style = clock_style_for(style, fw, S.FACES10_FIRMWARE, S.HOME_FIRMWARE, S.FACES13_FIRMWARE, S.FACES13B_FIRMWARE, S.FACES14_FIRMWARE)  # cadran inconnu d'un ancien programme
    # 9/12 : la liste de l'appui long aussi (un programme d'avant prendrait « plaque » pour l'affiche)
    mine = list(dict.fromkeys(clock_style_for(x, fw, S.FACES10_FIRMWARE, S.HOME_FIRMWARE, S.FACES13_FIRMWARE, S.FACES13B_FIRMWARE, S.FACES14_FIRMWARE)
                              for x in mine_or_default(dev.clock_options.mine, dev.clock_style)))
    common = {"profile": key, "clock_style": style, "battery": S.battery_payload(dev),
              "screen": {"corners": S.SCREEN_CORNERS[dev.screen_corners], "refresh": dev.refresh_minutes * 60,
                         "clean": dev.clean_minutes, "font": dev.screen_font,
                         # V11 suite, point 6 : « Rafraîchir » ; l'objet redessine tout l'écran si la demande est nouvelle
                         "clean_at": dev.clean_request_at or 0,
                         "size": dev.screen_text, "light_sensor": dev.light_sensor, "cards": dev.card_style,
                         # 10.0 (programme 24 et plus) : taille à 6 crans, grands chiffres plus gras
                         "text_step": text_step_of(dev.text_step, dev.screen_text), "bold_digits": dev.bold_digits},
              "picture": S.picture_now(dev, p, now, tz),
              "music": (await S.music_refresh(dev)) or S.music_now(dev, now),
              "transport_style": S.theme_for(dev.transport_style, dev.firmware_version or 0), "london_light": dev.london_light,
              "sound": {**dev.sound.model_dump(), **({"file": f"/esp32/sound/{dev.device_id}", "file_v": dev.sound_file["v"]}
                                                       if dev.sound.ringtone == "fichier" and dev.sound_file else {})},
              # « Écouter sur l'objet » : rejouée une fois (l'objet garde la date de la dernière écoute)
              "sound_test": dev.sound_test_at if dev.sound_test_at and now.timestamp() - dev.sound_test_at < 300 else None,
              # V13 : « Mes cadrans » toujours envoyé en entier (la liste de départ si l'on n'a rien choisi)
              "clock_options": {**dev.clock_options.model_dump(), "mine": mine},
              "dark": ((dev.clock_options.dark if mode == "clock" else dev.transport_dark) or night) and ff_level < 6,
              "fireflies": ff_level,
              "sun": sun, "moon": moon_phase(now.astimezone(tz)),
              "day_band": S.day_band(dev, now, tz),
              "away": away,
              "qr": f"QUAIDHEURE:{dev.device_id}" if dev.show_qr_until and pause_remaining_minutes(dev.show_qr_until, now) is not None else None,
              "update": {"version": latest, "path": "/esp32/firmware.bin"} if want_update else None,
              "paused": paused is not None, "pause_minutes_left": paused,
              "clock": S.clock_view(now, p.timezone), "alarm": first, "alarms": alarms,
              # prochain changement d'écran prévu (ou moment utile pour un réveil) : l'objet se synchronise à ce moment-là
              "next_switch": int(nxt_sync.timestamp()) if nxt_sync else None,
              "message": S.effective_message(dev, now, tz),
              # V13 (point 32) : le panneau de départ (programme 56 et plus ; les autres l'ignorent)
              "depart": await S.depart_panel(dev, now, p.timezone)}
    if common["depart"]:
        dd = common["depart"]
        soon = [x for x in (dd.get("dep_ts"),) if x]
        # l'objet revient pour le compte à rebours (il le fait avancer lui-même chaque minute), pour « C'est l'heure » et
        # toutes les 5 min pendant qu'une personne rentre
        pts = [datetime.fromtimestamp(x + o, now.tzinfo) for x in soon for o in (-S.COUNTDOWN_S, -60, 200)]
        if dd.get("kind") == "incoming":
            pts.append(now + timedelta(minutes=5))
        future = [x for x in pts if (x - now).total_seconds() >= 20]
        if future:
            cand = min(future)
            common["next_switch"] = int(min(cand.timestamp(), common["next_switch"] or cand.timestamp()))
    if mode == "clock":
        # Mode horloge : pas d'appel PRIM. Les heures calmes ne coupent pas l'horloge (c'est déjà l'affichage de nuit) ;
        # l'interrupteur « Écran » et la pause rapide, si.
        out = {"display_mode": "clock", "state": "ok", "screen_on": p.toggles.screen and paused is None,
               "demo": False, **common}
        # V14 : le prochain métro (si on l'a allumé) et les rendez-vous du jour (La frise) ; le nom de la station (1900)
        # V14 (réglages des cadrans) : ta station (Gare, 1900), la fête du jour et le prochain rendez-vous (Calendrier),
        # la pluie dans l'heure et le premier départ (Chevet)
        if p.station:
            out["station_name"] = p.station.name[:28]
        if style == "calendar" or "calendar" in mine:
            out["fete"] = fete_du_jour(now.astimezone(tz))
        if dev.clock_options.show_metro or style == "alarm":
            out["next_metro"] = await S.next_metro_view(dev, key)
        if style in ("frise", "calendar") or "frise" in mine or "calendar" in mine:
            out["day_events"] = S.day_events_view(dev, now, tz)
        if (style == "alarm" or dev.clock_options.show_weather) and (p.address or p.station):
            src = p.address or p.station
            raw = await S.get_weather(src.lat, src.lon)
            wx = S.weather_view(raw) if raw else None
            out["weather"] = {k: wx.get(k) for k in ("temperature", "icon", "day", "rain_hour")} if wx else None
        # la nuit aussi : un réveil peut avancer si une ligne de l'écran est perturbée (10.0 : n'importe quelle ligne
        # affichée, et dans le fuseau de l'objet)
        if S.needs_traffic(dev, now, p.timezone) and S.shown_lines(p):
            reason = S.disruption_reason(await S.lines_alerts(S.shown_lines(p)))
            if reason:
                out["alarms"], out["alarm"] = S.alarms_view(dev, now, p.timezone, reason)
                out["disruption"] = reason
        return out

    home = mode == "home"
    if home:  # l'écran Maison a sa propre séparation des cases (des cadres, d'origine)
        common["screen"] = {**common["screen"], "cards": dev.home_cards}
    v = await S.build_view(dev, key, screen="home" if home else None)
    t = v["toggles"]
    wx = v.get("weather") or {}
    fw = dev.firmware_version or 0
    board = dev.transport_style in ("tableau", "londres") and not v.get("widgets_custom")  # tableaux fixes : sans bandeau
    if dev.transport_style == "gare":  # grande gare : les trains au départ
        if dev.gare:
            rows, gdemo = await S.gare_rows_safe(dev.gare.id, now, dev.gare.board, dev.gare.trains)
            common["gare"] = {"id": dev.gare.id, "name": dev.gare.name, "rows": rows, "demo": gdemo, "board": dev.gare.board}
        else:
            common["gare"] = None
    # (10.0 : avec le style d'une case de transport quand il en a un, voir case_style)
    widgets = [{**{k: w[k] for k in ("type", "x", "y", "w", "h", "data")}, **({"style": w["style"]} if w.get("style") else {})}
               for w in v.get("widgets", []) if not w["hidden"]]
    # « Direct ou prévu » éteint : l'objet ne dessine pas la marque ; la prévision du retard reste dans l'appli
    widgets = [S.without_live(w, ("realtime", "delay_hint") if not t.get("live", True) else ("delay_hint",)) for w in widgets]
    if fw < S.MESSAGES_FIRMWARE:  # programme d'avant la 6.0 : les messages dessinés comme la liste des mails
        widgets = [{**w, "type": "mail"} if w["type"] == "messages" else w for w in widgets]
    if fw < S.HOME_FIRMWARE:  # programme d'avant la 5.0 : mails et tâches dessinés comme une liste « À faire »
        widgets = [{**w, "type": "todo"} if w["type"] in ("mail", "chores") else w for w in widgets]
    # 10.0 : le trajet lancé par « Partir » remplace l'écran Transport jusqu'à l'arrivée (« En route », drawTrip)
    trip = v.get("trip") if not home and fw >= S.FACES10_FIRMWARE else None
    return {
        "display_mode": "home" if home and fw >= S.HOME_FIRMWARE else "transport",
        **({"trip": trip} if trip else {}),
        "home_on": True,  # V11 (D23) : le bouton de l’objet passe toujours par Maison
        **common,
        **({"transport_style": "epure"} if home else {}),
        "alarm": v["alarm"],
        "alarms": v["alarms"],
        "disruption": v.get("disruption"),
        "night": v.get("night"),
        "time": v["time"],
        "screen_on": v["screen_on"],
        "quiet_end": v["quiet_end"],
        "state": v["state"],
        "station": v.get("station"),
        "line": (v.get("line") or {}).get("code"),
        "line_color": (v.get("line") or {}).get("color"),
        "direction": v.get("direction") or ("both" if v.get("configured") else None),
        "next_minutes": v.get("next_minutes"),
        "next_time": v.get("next_time"),
        "leave_in_minutes": v.get("leave_in_minutes") if t["walking"] else None,
        "next_departures": v.get("following", []) if t["departures"] else [],
        "city": v["city"],
        "timezone": v["timezone"],
        "temperature": wx.get("temperature") if t["weather"] else None,
        "weather_code": wx.get("weather_code") if t["weather"] else None,
        "weather_icon": wx.get("icon") if t["weather"] else None,
        "weather_mode": v["weather_mode"],
        "weather_day": wx.get("day") if t["weather"] else None,
        "weather_halves": wx.get("halves", []) if t["weather"] else [],
        "weather_hourly": wx.get("hourly", []) if t["weather"] else [],
        "show": {"time": t["time"], "weather": t["weather"], "departures": t["departures"], "walking": t["walking"]},
        "grid": {"cols": S.GRID_COLS, "rows": S.GRID_ROWS},
        "day_band": v.get("day_band"),  # sans répéter une case Agenda ou Anniversaire déjà à l'écran
        "custom_layout": bool(v.get("widgets_custom")),  # disposition « Sur mesure » : le style de tableau ne s'applique pas
        "widgets": widgets,
        # 10.0 : la barre d'info (programme 24 et plus) ; les plus anciens lisent toujours « alert_banner » et « day_band »
        # V14 (OBJ-03) : Tableau et Londres la montrent aussi, à leur façon, à partir du programme 68
        "info_bar": v.get("info_bar") if not board or fw >= S.BOARDS_FIRMWARE else None,
        "alert_banner": ({**{k: v["alert_banner"].get(k) for k in ("kind", "title", "text", "line_codes")},
                          "short": v["alert_banner"].get("short") or short_alert(v["alert_banner"].get("text", "")),
                          "tiny": v["alert_banner"].get("tiny") or tiny_alert(v["alert_banner"].get("text", ""))}
                         if v.get("alert_banner") and not board else None),
        "demo": v["demo"],
    }


@router.get("/display/{device_id}")
async def display(device_id: str, request: Request = None):
    try:
        dev = await S.load_device(device_id, request)  # V11 (Q01) : les codes inconnus essayés ici comptent aussi
    except HTTPException as e:
        if e.status_code == 410:  # 10.0 : écran supprimé → l'objet revient à l'écran d'association
            return S.pairing_payload(device_id.upper(), datetime.now(S.PARIS))
        raise
    return await S.display_payload(dev)


@router.post("/device/{device_id}/sync")
async def device_sync(device_id: str, body: S.SyncIn, request: Request = None):
    """Un seul aller-retour par cycle pour l'objet (au lieu de status + mode + display) : moins de Wi-Fi, moins de batterie."""
    try:
        dev = await S.load_device(device_id, request)
    except HTTPException as e:
        if e.status_code == 410:  # 10.0 : écran supprimé → l'objet revient à l'écran d'association
            return S.pairing_payload(device_id.upper(), datetime.now(S.PARIS))
        raise
    extra = {}
    if body.toggle_profile:  # double appui : pause d'une heure, ou reprise (un seul écran pour tous les lieux depuis la 4.0)
        now_p = S.dev_now(dev)
        paused = pause_remaining_minutes(dev.paused_until, now_p) is not None
        dev.paused_until = None if paused else (now_p + timedelta(minutes=60)).isoformat()
        extra["paused_until"] = dev.paused_until
    if body.firmware is not None:
        extra["firmware_version"] = body.firmware
        latest = S.firmware_latest()
        if dev.firmware_update and latest is not None and body.firmware >= latest:
            extra["firmware_update"] = False  # mise à jour faite
    if body.display_mode:  # écran changé avec le bouton de l'objet : prioritaire sur le planning jusqu'au prochain changement
        S.manual_screen_change(dev, body.display_mode, S.dev_now(dev))
        extra.update({"display_mode": dev.display_mode, "screen_override_until": dev.screen_override_until})
        if body.clock_style:
            extra["clock_style"] = body.clock_style
    # 10.0 : « Sur l'objet » — un réveil vient de sonner : l'objet montre l'écran choisi pour ce réveil, une seule fois
    # (un appui sur le bouton reprend ensuite la main, et l'emporte s'il arrive dans la même synchro)
    now_l = datetime.now(ZoneInfo((dev.profiles.get("home") or S.Profile()).timezone))
    ws = alarm_logic.wake_screen(alarm_logic.as_dicts(dev.alarms), now_l, dev.alarm_screen_done)
    if ws and not (dev.away_until and S.away_view(dev, now_l, now_l.tzinfo)):
        screen, key = ws
        extra["alarm_screen_done"] = key
        if not body.display_mode:  # V11 (D23) : Maison toujours disponible
            S.manual_screen_change(dev, screen, now_l)
            extra.update({"display_mode": dev.display_mode, "screen_override_until": dev.screen_override_until})
    # 10.0 : les réveils que l'objet vient de lire (« Reçu par l'objet » dans l'appli)
    extra["alarm_seen"] = {"sig": alarm_logic.alarms_signature(alarm_logic.as_dicts(dev.alarms)),
                           "at": datetime.now(timezone.utc).isoformat(), "fw": body.firmware}
    # 10.0 (easter egg) : le 1000e passage de l'objet, un petit mot pendant une heure (s'il n'y a pas déjà un message)
    syncs = (dev.syncs or 0) + 1
    extra["syncs"] = syncs
    await S.record_status(dev, body.battery_level, body.wifi_ok, extra)
    if syncs == 1000 and not message_left_minutes(dev.message.model_dump() if dev.message else None, S.dev_now(dev)):
        dev.message = S.Message(text="Mille passages à l'heure. Merci !", sender="OptiGo",
                              until=(S.dev_now(dev) + timedelta(hours=1)).isoformat())
        await S.db.devices.update_one({"_id": ObjectId(dev.id)}, {"$set": {"message": dev.message.model_dump()}})
    await S.upgrade_demo_stops(dev)
    out = await S.display_payload(dev)
    # 10.0 (V10, point A) : la bascule vers un autre serveur. Réglée sur l'ancien serveur seulement (variable
    # DEVICE_API_URL dans Render) ; l'objet (programme 35 et plus) teste l'adresse avant de la garder.
    if api := device_api_url(os.environ.get("DEVICE_API_URL")):
        out["api"] = api
    return out


@router.post("/devices/{device_id}/members")
async def add_member(device_id: str, body: S.MemberIn, request: Request = None, x_pin: Optional[str] = Header(default=None)):
    """Un téléphone rejoint l'objet avec son code : il pourra le régler lui aussi.
    10.0 : le code d'un écran supprimé (affiché par l'objet revenu à l'écran d'association) le réassocie, tout neuf."""
    try:
        dev = await S.load_device(device_id, request)
    except HTTPException as e:
        if e.status_code != 410:
            raise
        dev = await S.reclaim_device(device_id)
    S.check_pin(dev, x_pin)
    name = body.name.strip()
    if not any(m.name == name for m in dev.members):
        if len(dev.members) >= 10:
            raise HTTPException(422, "Too many members")
        dev.members.append(S.Member(name=name))
        await S.db.devices.update_one({"_id": ObjectId(dev.id)}, {"$set": {"members": [m.model_dump() for m in dev.members]}})
    return S.device_public(dev)


@router.delete("/devices/{device_id}/members/{name}")
async def remove_member(device_id: str, name: str, x_pin: Optional[str] = Header(default=None)):
    dev = await S.load_device(device_id)
    S.check_pin(dev, x_pin)
    dev.members = [m for m in dev.members if m.name != name]
    await S.db.devices.update_one({"_id": ObjectId(dev.id)}, {"$set": {"members": [m.model_dump() for m in dev.members]}})
    return S.device_public(dev)


async def reclaim_device(device_id: str) -> S.Device:
    """Un écran supprimé, réassocié : il repart de zéro, sous le même code."""
    did = device_id.upper()
    if not await S.db.devices.find_one({"device_id": did}):
        try:
            await S.db.devices.insert_one(S.Device(device_id=did).to_mongo())
        except Exception:  # noqa: BLE001  deux téléphones en même temps : l'autre l'a déjà recréé
            S._quiet()  # V14 (STAB-01) : comptée, plus avalée sans trace
            pass
    await S.db.deleted_devices.delete_one({"_id": did})
    return S.Device.from_mongo(await S.db.devices.find_one({"device_id": did}))


def pairing_payload(device_id: str, now: datetime) -> dict:
    """Ce que reçoit l'objet d'un écran supprimé : l'état d'un écran jamais réglé. Le programme de l'objet (n°23 et
    avant) dessine alors l'écran d'association (drawPairing : QR code « QUAIDHEURE:code » et le code en grand).
    Pas de réveil, ni photo, ni son, ni batterie ; une visite toutes les 2 minutes pour voir s'il est réassocié."""
    tz = "Europe/Paris"
    return {
        "display_mode": "transport", "state": "not_configured", "screen_on": True, "deleted": True,
        "profile": "home", "clock_style": "digital", "home_on": False,
        "battery": {**battery_view(None), "show": False, "display": "never", "style": "barres", "percent": False},
        "screen": {"corners": S.SCREEN_CORNERS["soft"], "refresh": 120, "clean": 60, "font": "helvetica", "size": "normal",
                   "light_sensor": False, "cards": "discret"},
        "picture": None, "music": None, "transport_style": "epure", "london_light": False, "sound_test": None,
        "clock_options": S.ClockOptions().model_dump(), "dark": False, "sun": None, "moon": None, "day_band": None,
        "away": None, "qr": None, "update": None, "paused": False, "pause_minutes_left": None,
        "clock": S.clock_view(now, tz), "alarm": {**S.Alarm().model_dump(), "enabled": False}, "alarms": [],
        "next_switch": None, "message": None, "disruption": None, "night": None, "time": S.hhmm(now.astimezone(ZoneInfo(tz))),
        "quiet_end": None, "station": None, "line": None, "line_color": None, "direction": None, "next_minutes": None,
        "next_time": None, "leave_in_minutes": None, "next_departures": [], "city": "Paris", "timezone": tz,
        "temperature": None, "weather_code": None, "weather_icon": None, "weather_mode": "now", "weather_day": None,
        "weather_halves": [], "weather_hourly": [],
        "show": {"time": True, "weather": False, "departures": False, "walking": False},
        "grid": {"cols": S.GRID_COLS, "rows": S.GRID_ROWS}, "custom_layout": False, "widgets": [], "alert_banner": None,
        "demo": False,
    }


def seen_state(last_seen: Optional[str], now: Optional[datetime] = None) -> dict:
    """{online, minutes_ago} : l'objet s'est-il connecté récemment ? (None : jamais connecté)."""
    if not last_seen:
        return {"online": None, "minutes_ago": None}
    try:
        t = datetime.fromisoformat(last_seen)
    except ValueError:
        return {"online": None, "minutes_ago": None}
    if t.tzinfo is None:
        t = t.replace(tzinfo=timezone.utc)
    ago = max(0, int(((now or datetime.now(timezone.utc)) - t).total_seconds() // 60))
    return {"online": ago < S.ONLINE_MINUTES, "minutes_ago": ago}


def may_delete(dev: S.Device, account_id: Optional[str], pin: Optional[str]) -> bool:
    """Qui peut supprimer un écran : s'il est relié à des comptes, l'un d'eux (ou qui a son code PIN) ; sinon, comme pour
    le régler, qui a son code (le code PIN, s'il y en a un, est vérifié avant par check_pin)."""
    if not dev.account_ids:
        return True
    if account_id and account_id in dev.account_ids:
        return True
    return bool(dev.pin_hash and pin and S.pin_hash(dev.device_id, pin) == dev.pin_hash)


async def caller_account_id(authorization: Optional[str]) -> Optional[str]:
    if not authorization:
        return None
    try:
        return str((await S.current_account(authorization))["_id"])
    except HTTPException:
        return None


def device_traces(dev: S.Device) -> dict:
    """Ce qui disparaîtra avec l'écran (la feuille « Supprimer… » de l'appli le dit exactement)."""
    return {**S.backup_summary(dev.model_dump(by_alias=True)),
            "photo": bool(dev.photo_version), "drawing": bool(dev.drawing_version), "sound": bool(dev.sound_file),
            "members": len(dev.members), "shares": len(dev.shares), "accounts": len(dev.account_ids),
            "google": bool(dev.google and dev.google.refresh_token), "paired": dev.last_seen is not None,
            "firmware": dev.firmware_version, **S.seen_state(dev.last_seen)}


def forget_device_caches(did: str) -> None:
    """Les traces gardées en mémoire par le serveur (en direct, Google, Gmail, essais de code PIN…)."""
    for d in (S._live, S._pin_fails, S._upgrade_tried, S._gmail_cache, S._google_access):
        d.pop(did, None)
    for k in [k for k in S._google_cache if k[0] == did]:
        S._google_cache.pop(k, None)
    for k in [k for k, v in S._google_states.items() if v and v[0] == did]:
        S._google_states.pop(k, None)


async def _delete_many(coll, q: dict) -> int:
    r = await coll.delete_many(q)
    return int(getattr(r, "deleted_count", 0) or 0)


async def erase_device(dev: S.Device) -> dict:
    """Efface tout ce qui touche à l'écran : ses réglages (lieux, lignes, cases, réveils…), sa photo, son dessin, son
    son, ses sauvegardes, ses partages, sa place dans chaque compte ; rend l'accès à Google. Le code est noté supprimé."""
    did = dev.device_id
    if dev.google and dev.google.refresh_token:
        try:
            async with httpx.AsyncClient(timeout=8) as c:
                await c.post("https://oauth2.googleapis.com/revoke", params={"token": dev.google.refresh_token})
        except Exception:  # noqa: BLE001
            S._quiet()  # V14 (STAB-01) : comptée, plus avalée sans trace
            pass
    # le code est noté supprimé AVANT d'effacer : l'objet ne voit jamais « Code inconnu » entre les deux
    await S.db.deleted_devices.update_one({"_id": did}, {"$set": {"at": datetime.now(timezone.utc).isoformat()}}, upsert=True)
    out = {"pictures": await S._delete_many(S.db.pictures, {"device_id": did}),
           "sounds": await S._delete_many(S.db.sounds, {"device_id": did}),
           "backups": await S._delete_many(S.db.backups, {"device_id": did}),
           "shares": len(dev.shares), "members": len(dev.members), "accounts": 0}
    async for acc in S.db.accounts.find({"devices.id": did}, {"devices": 1}):
        await S.db.accounts.update_one({"_id": acc["_id"]}, {"$set": {"devices": [d for d in acc.get("devices", []) if d.get("id") != did]}})
        out["accounts"] += 1
    await S.db.devices.delete_one({"device_id": did})
    S.forget_device_caches(did)
    S.logger.info("écran supprimé : %s", out)
    return out


@router.get("/devices/{device_id}/traces")
async def device_traces_route(device_id: str, request: Request = None, x_pin: Optional[str] = Header(default=None),
                              authorization: Optional[str] = Header(default=None)):
    """Avant de supprimer : ce qui va disparaître, et si ce téléphone a le droit de le faire."""
    dev = await S.load_device(device_id, request)
    S.check_pin(dev, x_pin)
    return {**S.device_traces(dev), "can_delete": S.may_delete(dev, await S.caller_account_id(authorization), x_pin)}


@router.delete("/devices/{device_id}")
async def delete_device(device_id: str, request: Request = None, x_pin: Optional[str] = Header(default=None),
                        authorization: Optional[str] = Header(default=None)):
    """10.0 : supprime l'écran pour de bon (voir plus haut). On ne peut pas l'annuler."""
    try:
        dev = await S.load_device(device_id, request)
    except HTTPException as e:
        if e.status_code == 410:  # déjà supprimé (par un autre téléphone) : c'est fait
            return {"deleted": True, "device_id": device_id.upper(), "already": True}
        raise
    S.check_pin(dev, x_pin)
    if not S.may_delete(dev, await S.caller_account_id(authorization), x_pin):
        raise HTTPException(401, "Connectez-vous au compte qui a relié cet écran pour le supprimer")
    return {"deleted": True, "device_id": dev.device_id, "erased": await S.erase_device(dev)}


def pin_try(did: str, stored: Optional[str], pin: Optional[str]) -> bool:
    """Code PIN essayé hors de check_pin : les erreurs comptent aussi (10 erreurs → 10 min de pause)."""
    if not stored or not pin:
        return False
    fails = [t for t in S._pin_fails.get(did, []) if t > time.time() - 86400]
    if guard.pin_locked(fails):
        return False
    if hmac.compare_digest(S.pin_hash(did, pin), stored):
        return True
    S._pin_fail(did, fails)
    return False


@router.post("/screens/state")
async def screens_state(body: S.ScreensIn, request: Request = None):
    """10.0 : l'état des écrans de la liste du téléphone en une requête (« à jour », « hors ligne depuis 2 j »), et ceux
    qui ont été supprimés (le téléphone les retire de sa liste). Un écran à code PIN reste muet sans son code."""
    caller = S.CALLER.get()
    out = []
    for did in dict.fromkeys((i or "").strip().upper() for i in body.ids):
        if not re.fullmatch(r"[A-Z0-9]{6}", did):
            continue
        doc = await S.db.devices.find_one({"device_id": did})
        if not doc:
            if await S.device_deleted(did):
                out.append({"id": did, "status": "deleted"})
            else:
                if request is not None:
                    S.note_unknown_code(S.caller_ip(request), did)
                out.append({"id": did, "status": "unknown"})
            continue
        ph = doc.get("pin_hash")
        mine = bool(caller and caller.get("a") and (caller["a"] in doc.get("account_ids", [])
                                                    or (caller.get("ok") and any(sh.get("email") == caller.get("e") for sh in doc.get("shares", [])))))
        if ph and not mine and not S.pin_try(did, ph, body.pins.get(did)):
            out.append({"id": did, "status": "locked"})
            continue
        out.append({"id": did, "status": "ok", "last_seen": doc.get("last_seen"), "battery_level": doc.get("battery_level"),
                    "firmware_version": doc.get("firmware_version"), "paired": doc.get("last_seen") is not None,
                    **S.seen_state(doc.get("last_seen"))})
    return {"screens": out}


def read_backup(raw: Any) -> dict:
    """Le contenu d'un fichier de sauvegarde — texte JSON, ou « data:…;base64,… » tel que le lit le téléphone — vérifié.
    ValueError avec une phrase claire si ce n'en est pas une (ou si elle vient d'une version plus récente)."""
    data = raw
    if isinstance(raw, str):
        s = raw.strip()
        if len(s) > S.BACKUP_MAX_CHARS:
            raise ValueError("Fichier trop gros pour être une sauvegarde OptiGo")
        if s.startswith("data:"):
            try:
                s = base64.b64decode(s.split(",", 1)[1]).decode("utf-8-sig")
            except Exception:  # noqa: BLE001
                raise ValueError("Fichier illisible")
        try:
            data = json.loads(s.lstrip("﻿"))
        except ValueError:
            raise ValueError("Ce fichier n'est pas une sauvegarde OptiGo")
    if not isinstance(data, dict) or data.get("format") != S.BACKUP_FORMAT or not isinstance(data.get("config"), dict):
        raise ValueError("Ce fichier n'est pas une sauvegarde OptiGo")
    v = data.get("version")
    if isinstance(v, bool) or not isinstance(v, int) or v < 1:
        raise ValueError("Sauvegarde sans numéro de version : elle ne peut pas être lue")
    if v > S.BACKUP_VERSION:
        raise ValueError("Sauvegarde faite par une version plus récente de l'appli : mettez l'appli à jour")
    return data


def restore_config(current: dict, cfg: dict) -> dict:
    """Les réglages d'une sauvegarde posés sur l'écran (document Mongo complet, vérifié). ValueError si elle est abîmée."""
    fields = S.backup_fields()
    merged = {**current, **{k: cfg[k] for k in fields if k in cfg}, "screen_override_until": None}
    snd = merged.get("sound")
    if isinstance(snd, dict) and snd.get("ringtone") == "fichier" and not current.get("sound_file"):
        merged["sound"] = {**snd, "ringtone": "bips"}  # le son importé n'est pas dans la sauvegarde
    try:
        dev = S.Device.model_validate(merged)
    except ValidationError as e:
        raise ValueError("Sauvegarde abîmée : certains réglages sont illisibles") from e
    return dev.to_mongo()


def _backup_key() -> bytes:
    return hmac.new(S._SECRET["v"] or b"", b"sauvegarde", hashlib.sha256).digest()  # autre clé que les jetons de compte


def backup_token(device_id: str, name: str, ttl: int = 600) -> str:
    body = S._b64(json.dumps({"d": device_id, "n": name[:40], "x": int(time.time()) + ttl}).encode())
    return f"{body}.{hmac.new(S._backup_key(), body.encode(), hashlib.sha256).hexdigest()}"


def read_backup_token(tok: str) -> Optional[dict]:
    if not tok or "." not in tok or S._SECRET["v"] is None:
        return None
    body, sig = tok.rsplit(".", 1)
    if not hmac.compare_digest(sig, hmac.new(S._backup_key(), body.encode(), hashlib.sha256).hexdigest()):
        return None
    try:
        d = json.loads(base64.urlsafe_b64decode(body + "=" * (-len(body) % 4)))
    except Exception:  # noqa: BLE001
        S._quiet()  # V14 (STAB-01) : comptée, plus avalée sans trace
        return None
    return d if d.get("x", 0) > time.time() else None


def backup_filename(name: str, code: str, day: str) -> str:
    slug = unicodedata.normalize("NFKD", name or "").encode("ascii", "ignore").decode().lower()
    slug = re.sub(r"[^a-z0-9]+", "-", slug).strip("-")[:30]
    return f"optigo-{slug or code.lower()}-{day}.json"


@router.get("/devices/{device_id}/backup")
async def export_backup(device_id: str, name: str = "", request: Request = None, x_pin: Optional[str] = Header(default=None)):
    """La sauvegarde de l'écran (JSON), pour le site ou un téléphone qui l'enregistre lui-même."""
    dev = await S.load_device(device_id, request)
    S.check_pin(dev, x_pin)
    return S.export_config(dev, name)


@router.post("/devices/{device_id}/backup/link")
async def backup_link(device_id: str, body: S.BackupLinkIn, request: Request = None, x_pin: Optional[str] = Header(default=None)):
    """« Exporter dans un fichier » : un lien de téléchargement valable 10 minutes (le navigateur du téléphone enregistre
    le fichier dans Téléchargements, sans autre permission)."""
    dev = await S.load_device(device_id, request)
    S.check_pin(dev, x_pin)
    await S.account_secret()
    return {"url": f"/api/backup/{S.backup_token(dev.device_id, body.name)}", "expires_in": 600}


@router.get("/backup/{token}")
async def backup_download(token: str):
    t = S.read_backup_token(token)
    if not t:
        raise HTTPException(410, "Lien expiré : exportez de nouveau depuis l'appli")
    dev = await S.load_device(t["d"])
    data = S.export_config(dev, t.get("n", ""))
    fname = S.backup_filename(t.get("n", ""), dev.device_id, datetime.now(S.PARIS).strftime("%Y-%m-%d"))
    return Response(content=json.dumps(data, ensure_ascii=False, indent=1), media_type="application/json",
                    headers={"Content-Disposition": f'attachment; filename="{fname}"', "Cache-Control": "no-store"})


@router.get("/devices/{device_id}/backups")
async def list_backups(device_id: str, request: Request = None, x_pin: Optional[str] = Header(default=None)):
    """Les sauvegardes gardées par le serveur pour cet écran (automatiques, et d'avant chaque restauration)."""
    dev = await S.load_device(device_id, request)
    S.check_pin(dev, x_pin)
    docs = [d async for d in S.db.backups.find({"device_id": dev.device_id})]
    docs.sort(key=lambda d: d.get("at", ""), reverse=True)
    return {"backups": [{"id": str(d["_id"]), "kind": d.get("kind", "auto"), "at": d.get("at"),
                         "summary": (d.get("data") or {}).get("summary") or {}} for d in docs[:10]]}


@router.post("/devices/{device_id}/restore")
async def restore_backup(device_id: str, body: S.RestoreIn, request: Request = None, x_pin: Optional[str] = Header(default=None),
                         authorization: Optional[str] = Header(default=None)):
    """Restaurer : d'abord vérifier (apply=false : le résumé, pour demander confirmation), puis appliquer (apply=true).
    Les réglages d'avant sont gardés (« avant_restauration ») : on peut revenir en arrière."""
    dev = await S.load_device(device_id, request)
    S.check_pin(dev, x_pin)
    source = "file"
    raw: Any = body.file if body.file is not None else body.backup
    if body.backup_id:
        try:
            doc = await S.db.backups.find_one({"_id": ObjectId(body.backup_id), "device_id": dev.device_id})
        except Exception:  # noqa: BLE001  identifiant mal formé
            doc = None
        if not doc:
            raise HTTPException(404, "Sauvegarde introuvable")
        raw, source = doc.get("data"), doc.get("kind", "auto")
    if raw is None:
        raise HTTPException(422, "Aucune sauvegarde à restaurer")
    try:
        data = S.read_backup(raw)
        new_doc = S.restore_config(dev.to_mongo(), data["config"])
    except ValueError as e:
        raise HTTPException(422, str(e))
    info = {"ok": True, "source": source, "exported_at": data.get("exported_at"), "version": data.get("version"),
            "name": (data.get("device") or {}).get("name", ""), "code": (data.get("device") or {}).get("code"),
            "summary": S.backup_summary(data["config"]), "current": S.backup_summary(dev.model_dump(by_alias=True))}
    if not body.apply:
        return info
    await S.save_backup(dev, "avant_restauration", await S.caller_account_id(authorization) or "", body.name)
    keys = S.backup_fields() + ["screen_override_until"]
    await S.db.devices.update_one({"_id": ObjectId(dev.id)}, {"$set": {k: new_doc[k] for k in keys if k in new_doc}})
    S.mark_live(dev.device_id)
    restored = S.Device.from_mongo(await S.db.devices.find_one({"device_id": dev.device_id}))
    return {**info, "restored": True, "device": S.device_public(restored)}
