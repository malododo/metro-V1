"""Réveils (10.0) : calculs purs, sans FastAPI ni Mongo, testés hors ligne (tests/test_alarms.py).

OptiGo devient la source des réveils : on les crée dans l'appli, le serveur les garde et l'objet les reçoit à
chaque synchronisation (il les enregistre et sonne même sans Wi-Fi). Ce module rassemble ce que le serveur calcule
autour d'eux :
  • la « version » des réveils (signature) : l'objet dit au serveur laquelle il a lue → « Reçu par l'objet » ;
  • le réveil « Téléphone » (suivre le réveil du téléphone) : ses champs que seul le téléphone règle, et le doublon
    écarté quand le téléphone sonne déjà à l'heure d'un réveil de OptiGo (posé « aussi dans l'Horloge ») ;
  • « Sur l'objet » : l'écran que l'objet montre au réveil, appliqué une seule fois par sonnerie ;
  • les moments où l'objet doit venir voir le serveur (juste avant un réveil avancé si la ligne est perturbée, et juste
    après une sonnerie qui change l'écran) ;
  • l'heure d'été européenne, pour que l'objet change d'heure tout seul s'il reste hors ligne cette nuit-là.
Les réveils sont des dict (Alarm.model_dump()) : jours 0 = lundi … 6 = dimanche, heure « HH:MM ».
"""
from __future__ import annotations

import hashlib
import json
from datetime import datetime, timedelta, timezone
from functools import lru_cache
from typing import Any, Optional
from zoneinfo import ZoneInfo

from transit import TRAFFIC_LOOKAHEAD_H, next_alarm, parse_hhmm

PHONE_ALARM_ID = "telephone"
SCREENS = ("transport", "clock", "home")
SCREEN_WINDOW_MIN = 90  # « Sur l'objet » : appliqué à la première synchro dans l'heure et demie qui suit la sonnerie
# Champs du réveil « Téléphone » que seul le téléphone règle (l'appli, avec une liste ancienne, ne doit pas les écraser)
PHONE_OWNED = ("time", "days", "once")


# ------------------------------------------------------------------ « Reçu par l'objet »
def alarms_signature(alarms: list[dict]) -> str:
    """Empreinte courte de ce que l'objet enregistre (heures, jours, répétition…) : même liste → même signature."""
    keep = [[a.get("id"), bool(a.get("enabled")), a.get("time"), sorted(a.get("days") or []), a.get("once"),
             a.get("snooze_minutes"), a.get("gentle", True)] for a in alarms]
    return hashlib.sha1(json.dumps(keep, separators=(",", ":")).encode()).hexdigest()[:12]


def alarm_sync_state(alarms: list[dict], seen: Optional[dict], last_seen: Optional[str]) -> dict:
    """Ce que l'appli montre : l'objet a-t-il lu les réveils tels qu'ils sont maintenant, et quand ?"""
    sig = alarms_signature(alarms)
    seen = seen or {}
    return {"sig": sig, "received": bool(seen.get("sig")) and seen.get("sig") == sig, "seen_at": seen.get("at"),
            "seen_sig": seen.get("sig"), "last_seen": last_seen, "firmware": seen.get("fw")}


# ------------------------------------------------------------------ réveil « Téléphone »
def same_alarm(alarms: list[dict], at: Optional[datetime]) -> Optional[str]:
    """Un réveil de OptiGo sonne-t-il déjà à cette minute-là ? (son id) — c'est alors le même réveil, posé aussi
    dans l'Horloge : l'objet ne doit pas sonner deux fois ni afficher deux réveils."""
    if at is None:
        return None
    minute = at.replace(second=0, microsecond=0)
    for a in alarms:
        if a.get("id") == PHONE_ALARM_ID:
            continue
        if not a.get("enabled"):
            # V11 (D28) : éteint dans l'appli mais encore posé dans l'Horloge du téléphone : c'est toujours le même
            # réveil, il ne doit pas revenir sous la forme d'un réveil « Téléphone » allumé
            if not a.get("phone_clock"):
                continue
            a = {**a, "enabled": True}
        n = next_alarm(a, minute - timedelta(seconds=30))
        if n is not None and n.replace(second=0, microsecond=0) == minute:
            return a.get("id")
    return None


def mark_user_off(old: list[dict], new: list[dict]) -> list[dict]:
    """V11 (D28) : un réveil que l'appli éteint est noté « éteint à la main » (user_off) ; rallumé, la note s'efface.
    Le serveur ne le rallume plus jamais tout seul (réveil « Téléphone » renvoyé par le téléphone, Horloge…)."""
    prev = {a.get("id"): a for a in old}
    out = []
    for a in new:
        p = prev.get(a.get("id"))
        if not a.get("enabled") and (p is None or p.get("enabled") or p.get("user_off")):
            a = {**a, "user_off": True}
        elif a.get("enabled"):
            a = {**a, "user_off": False}
        out.append(a)
    return out


def merge_phone_alarm(old: list[dict], new: list[dict]) -> list[dict]:
    """Liste envoyée par l'appli pendant que l'objet suit le téléphone : l'heure et les jours du réveil « Téléphone »
    restent ceux du serveur (le téléphone a pu les changer depuis que l'appli a chargé la liste)."""
    cur = next((a for a in old if a.get("id") == PHONE_ALARM_ID), None)
    if cur is None:
        return new
    return [{**a, **{k: cur.get(k) for k in PHONE_OWNED}} if a.get("id") == PHONE_ALARM_ID else a for a in new]


# ------------------------------------------------------------------ « Sur l'objet » au réveil
def last_ring(alarm: dict, now: datetime) -> Optional[datetime]:
    """Dernière sonnerie prévue (à l'heure normale) avant `now`, au plus deux jours avant ; None si aucune."""
    if not alarm.get("enabled"):
        return None
    try:
        h, m = parse_hhmm(alarm.get("time", "07:00"))
    except ValueError:
        return None
    days = {int(d) for d in (alarm.get("days") or [])}
    for back in range(0, 3):
        day = (now - timedelta(days=back)).date()
        cand = datetime(day.year, day.month, day.day, h, m, tzinfo=now.tzinfo)
        if cand > now:
            continue
        if alarm.get("once"):
            if str(alarm["once"]) == day.isoformat():
                return cand
            continue
        if cand.weekday() in days:
            return cand
    return None


def wake_screen(alarms: list[dict], now: datetime, done: Optional[str]) -> Optional[tuple[str, str]]:
    """Écran à montrer parce qu'un réveil vient de sonner (« Sur l'objet »), et la clé de cette sonnerie (pour ne
    l'appliquer qu'une fois : l'appui sur le bouton reprend ensuite la main)."""
    best: Optional[tuple[datetime, str, str]] = None
    for a in alarms:
        screen = a.get("screen")
        if screen not in SCREENS:
            continue
        ring = last_ring(a, now)
        if ring is None or now - ring > timedelta(minutes=SCREEN_WINDOW_MIN):
            continue
        key = f"{a.get('id')}|{ring.date().isoformat()}"
        if key == done:
            continue
        if best is None or ring > best[0]:
            best = (ring, screen, key)
    return (best[1], best[2]) if best else None


def wake_points(alarms: list[dict], now: datetime) -> Optional[datetime]:
    """Prochain moment où l'objet doit venir voir le serveur pour ses réveils (sinon il attend jusqu'à 15 min) :
    20 min et 3 min avant un réveil qui peut avancer si la ligne est perturbée (le serveur décide alors de l'heure),
    et 1 min après un réveil qui change l'écran de l'objet."""
    points: list[datetime] = []
    for a in alarms:
        nxt = next_alarm(a, now)
        if nxt is None or (nxt - now).total_seconds() > TRAFFIC_LOOKAHEAD_H * 3600:
            continue
        adv = int(a.get("traffic_advance") or 0)
        if adv > 0:
            points += [nxt - timedelta(minutes=adv + 20), nxt - timedelta(minutes=adv + 3)]
        if a.get("screen") in SCREENS:
            points.append(nxt + timedelta(minutes=1))
    future = [p for p in points if (p - now).total_seconds() >= 20]
    return min(future) if future else None


# ------------------------------------------------------------------ heure d'été
def _last_sunday_utc(year: int, month: int) -> datetime:
    d = datetime(year, month + 1, 1, 1, tzinfo=timezone.utc) - timedelta(days=1)  # dernier jour du mois, 1 h UTC
    return d - timedelta(days=(d.weekday() + 1) % 7)


@lru_cache(maxsize=256)
def eu_dst(tz: str, year: int) -> bool:
    """Le fuseau change-t-il d'heure comme l'Europe (dernier dimanche de mars et d'octobre, à 1 h UTC) ?
    L'objet sait alors changer d'heure tout seul, même sans Wi-Fi cette nuit-là."""
    try:
        z = ZoneInfo(tz)
    except Exception:
        return False
    for month in (3, 10):
        t = _last_sunday_utc(year, month)
        before = (t - timedelta(minutes=1)).astimezone(z).utcoffset()
        after = (t + timedelta(minutes=1)).astimezone(z).utcoffset()
        if before == after:
            return False
    return True


def public_alarm_extras(a: dict, adjusted: Optional[dict]) -> dict:
    """Champs ajoutés à la vue d'un réveil (l'ancien programme de l'objet les ignore) : l'heure où il sonnera
    vraiment (« effective », avancée si la ligne est perturbée)."""
    return {"effective": adjusted["time"] if adjusted else _short(a.get("time", "07:00"))}


def _short(hm: str) -> str:
    try:
        h, m = parse_hhmm(hm)
    except ValueError:
        return hm
    return f"{h}:{m:02d}"


def as_dicts(alarms: list[Any]) -> list[dict]:
    return [a.model_dump() if hasattr(a, "model_dump") else dict(a) for a in alarms]
