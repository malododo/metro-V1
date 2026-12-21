from fastapi import FastAPI, APIRouter, HTTPException, Request, Header, Query
from fastapi.responses import FileResponse, HTMLResponse, JSONResponse, PlainTextResponse, Response
from dotenv import load_dotenv
from starlette.middleware.cors import CORSMiddleware
from motor.motor_asyncio import AsyncIOMotorClient
from pydantic import field_validator, model_validator, ValidationError, BaseModel, Field, BeforeValidator, ConfigDict
from typing import Annotated, Any, List, Optional, Literal
from datetime import datetime, timezone, timedelta
from zoneinfo import ZoneInfo
from pathlib import Path
from bson import ObjectId
import sys
import unicodedata
import hashlib
import hmac
import base64
import json
import mimetypes
import secrets
from contextvars import ContextVar
import logging
import math
import time
import re
import os
import httpx

import crashes
import geo
from garename import gare_rank  # V14 (HOR-03) : la gare au nom exact d'abord
import guard
import realtime
import stopsdump
from france import SIRI_BY_REGION, in_cells
import asyncio
import random
from collections import OrderedDict, defaultdict
from contextlib import asynccontextmanager

from fetes import fete_du_jour
from transit import (parse_hhmm, delay_hint_from, delay_sample, fireflies_step, first_snow_day, flap_rows, ghost_departure, season_start, NEW_CLOCK_STYLES, clock_style_for, mine_or_default, MINE_MAX, clean_alert_text, short_alert, tiny_alert, quota_interval, precip_text, sun_times, moon_phase, birthdays_on, birthday_text, next_birthdays, battery_history, upcoming_events, event_label, BATTERY_DISPLAY, CLOCK_STYLES, MAIN_ID, MAX_ALARMS, MODE_META, RER_CODES, append_battery_log,
                     battery_estimate, battery_shown, battery_view, clean_order, line_label, local_day_number,
                     message_left_minutes, mock_headway, next_alarm, next_screen, normalize_days, order_entries, shown_count,
                     pause_remaining_minutes, scheduled_screen, soonest, summarize_departures, traffic_adjusted,
                     velib_view, visible_entries, walk_for_stop, make_groups, group_by_geometry, direction_names, matches_direction,
                     info_bar, disrupted_lines, line_warn, text_step_of)
import music  # V10 : « En écoute » lu chez Spotify / Last.fm par le serveur
import alarms as alarm_logic  # 10.0 : réveils (signature lue par l'objet, réveil « Téléphone », écran au réveil…)
import reliability  # V13 (point 32) : la ponctualité relevée de chaque ligne
import tripplan  # V13 (point 32) : le réveil de trajet
import departs  # V13 (point 32) : le panneau de départ de l'objet, et la maison

ROOT_DIR = Path(__file__).parent
load_dotenv(ROOT_DIR / '.env')

mongo_url = os.environ['MONGO_URL']
client = AsyncIOMotorClient(mongo_url)
db = client[os.environ['DB_NAME']]

PARIS = ZoneInfo("Europe/Paris")
PRIM_BASE = "https://prim.iledefrance-mobilites.fr/marketplace"
PACE_KMH = {"relaxed": 3.5, "normal": 4.8, "fast": 6.0}
CITIES = {
    "Europe/Paris": "Paris", "Europe/London": "Londres", "America/New_York": "New York",
    "America/Toronto": "Montréal", "America/Los_Angeles": "Los Angeles", "America/Sao_Paulo": "São Paulo",
    "Asia/Hong_Kong": "Hong Kong", "Asia/Shanghai": "Shanghai", "Asia/Tokyo": "Tokyo",
    "Asia/Singapore": "Singapour", "Asia/Dubai": "Dubaï", "Australia/Sydney": "Sydney",
}

logging.basicConfig(level=logging.INFO, format='%(asctime)s - %(name)s - %(levelname)s - %(message)s')
logger = logging.getLogger(__name__)

# V14 (STAB-01) : les erreurs rattrapées ne passent plus sans trace. Un compteur par fonction : celles qu'on laisse
# passer exprès (_quiet(), sans message) et tous les avertissements du journal. Visible dans /labo/serveur (« errors »)
# et dans l'appli, Réglages › Développeur › Mesures et erreurs. Remis à zéro à chaque relance du serveur.
_ERRS: "Counter[str]" = __import__("collections").Counter()


def _quiet() -> None:
    try:
        _ERRS[sys._getframe(1).f_code.co_name] += 1
    except Exception:  # noqa: BLE001 — le compteur lui-même ne doit jamais gêner
        pass


class _CountWarnings(logging.Handler):
    def emit(self, record: logging.LogRecord) -> None:
        if record.levelno >= logging.WARNING:
            _ERRS[record.funcName or "?"] += 1


logging.getLogger().addHandler(_CountWarnings())

@asynccontextmanager
async def lifespan(_app):
    await db.devices.create_index("device_id", unique=True)
    await db.shared_layouts.create_index("code", unique=True)
    await db.accounts.create_index("email", unique=True)
    await db.crashes.create_index("created_at", expireAfterSeconds=crashes.KEEP_DAYS * 86400)  # V10 : 30 jours au plus
    await db.perf.create_index("at", expireAfterSeconds=60 * 86400)
    # V13 (point 32) : la ponctualité relevée de chaque ligne, 60 jours
    await db.punctuality.create_index("at", expireAfterSeconds=reliability.KEEP_DAYS * 86400)
    await db.punctuality.create_index([("station", 1), ("line", 1), ("day", 1)])
    await db.home_trips.create_index("until", expireAfterSeconds=0)  # « Prévenir la maison » : effacé après l'arrivée
    await db.home_trips.create_index("device_id")  # V13 : les bancs d'essai de la carte, 60 jours
    await account_secret()
    await db.pin_fails.create_index("at", expireAfterSeconds=86400)  # V14 (point 11) : les erreurs de code PIN, 24 h
    await load_pin_fails()
    # V11 (fluidité du serveur) : pendant les longs calculs faits à part (tracés, stations), la boucle qui répond aux
    # téléphones reprend la main plus souvent (5 ms par défaut : les réponses simples attendaient derrière eux)
    import sys as _sys
    _sys.setswitchinterval(0.0005)
    await mailer_doc(fresh=True)  # V13, point 9 : le compte Gmail expéditeur (pour mail_ready dès le démarrage)
    log_mail_config()  # 10.0 : ce qui est réglé pour les e-mails, sans secret, dans le journal de Render
    task = asyncio.create_task(keep_awake()) if os.environ.get("RENDER_EXTERNAL_URL") and os.environ.get("KEEP_AWAKE", "1") != "0" else None
    # V10 : sur le VPS (pas de RENDER_EXTERNAL_URL), WARM_MAP=1 dans deploy/docker-compose.yml prépare aussi la carte d'avance
    warm_on = os.environ.get("WARM_MAP") == "1" or (os.environ.get("RENDER_EXTERNAL_URL") and os.environ.get("WARM_MAP", "1") != "0")
    warm = asyncio.create_task(warm_map()) if warm_on else None
    rames_task = asyncio.create_task(rames_loop())  # V11 suite (point 15) : ne fait rien tant qu'aucune carte n'est ouverte
    punct_task = asyncio.create_task(punct_loop()) if prim_key() else None  # V13 (point 32)
    sweep_task = asyncio.create_task(trial_sweep_loop()) if os.environ.get("TRIAL_SWEEP", "1") != "0" else None  # V14 (point 12)
    pin_task = asyncio.create_task(gtfs_pin_warm()) if os.environ.get("GTFS_PIN_WARM", "1") != "0" and not os.environ.get("PYTEST_CURRENT_TEST") else None
    yield
    if pin_task:
        pin_task.cancel()
    if sweep_task:
        sweep_task.cancel()
    rames_task.cancel()
    if punct_task:
        punct_task.cancel()
    if task:
        task.cancel()
    if warm:
        warm.cancel()
    client.close()


async def keep_awake():
    """Offre gratuite de Render : le serveur s'endort après 15 min sans visite et met ~50 s à repartir. Il se rend
    visite lui-même toutes les 10 min par son adresse publique : l'appli trouve toujours un serveur éveillé.
    (Une seule instance gratuite tient dans les 750 h offertes par mois. KEEP_AWAKE=0 pour couper.)"""
    url = os.environ["RENDER_EXTERNAL_URL"].rstrip("/") + "/health"
    while True:
        await asyncio.sleep(600)
        try:
            async with httpx.AsyncClient(timeout=30) as c:
                await c.get(url)
        except Exception as e:  # noqa: BLE001
            logger.info("keep_awake: %s", e)


app = FastAPI(lifespan=lifespan)


@app.get("/health", include_in_schema=False)
@app.head("/health", include_in_schema=False)
async def health():
    return {"status": "ok"}


api_router = APIRouter(prefix="/api")


def prim_key() -> Optional[str]:
    k = os.environ.get("PRIM_API_KEY", "").strip()
    return k or None


# ---------------------------------------------------------------- Mongo models
PyObjectId = Annotated[str, BeforeValidator(lambda v: str(v) if isinstance(v, ObjectId) else v)]


class BaseDocument(BaseModel):
    model_config = ConfigDict(populate_by_name=True)
    id: Optional[PyObjectId] = Field(default=None, alias="_id")

    def to_mongo(self) -> dict:
        d = self.model_dump(by_alias=True, exclude={"id"})
        if self.id:
            d["_id"] = ObjectId(self.id)
        return d

    @classmethod
    def from_mongo(cls, doc: dict):
        return cls.model_validate(doc) if doc else None


Mode = Literal["metro", "rer", "train", "bus", "tram"]


class Line(BaseModel):
    id: str
    code: str
    color: str = "#000000"
    text_color: str = "#FFFFFF"
    mode: Mode = "metro"


class GareChoice(BaseModel):
    id: str = Field(max_length=40)
    name: str = Field(max_length=60)
    board: Literal["departs", "arrivees"] = "departs"  # V11 (D17) : l'onglet du tableau, choisi dans l'appli
    # V13 (09/12, Malo) : quels trains — tous, les grandes lignes (TGV, OUIGO, Intercités, TER…) ou les RER et Transilien.
    # Dans une gare comme Paris Gare de Lyon, les RER passent si souvent qu'ils remplissaient tout le tableau.
    trains: Literal["tous", "grandes", "rer"] = "tous"


class Address(BaseModel):
    label: str
    city: str = ""
    lat: float
    lon: float


class Station(BaseModel):
    id: str
    name: str
    lat: float
    lon: float
    distance_m: float = 0
    lines: List[Line] = []


MAX_EXTRAS = 7  # 8 lignes en tout avec le trajet principal

SCREEN_CORNERS = {"none": 0, "soft": 24, "round": 44}  # rayon des coins de l'écran, en pixels (≈ 5 et 9 mm sur le 7,5")


class Toggles(BaseModel):
    screen: bool = True
    time: bool = True
    weather: bool = True
    departures: bool = True
    walking: bool = True
    live: bool = True  # 10.0 : « Direct ou prévu » : sur l'objet, d'où vient la minute (en direct ou horaire prévu)


HHMM_PATTERN = r"^([01]\d|2[0-3]):[0-5]\d$"


class ExtraStop(BaseModel):
    """Un arrêt supplémentaire (métro, RER ou bus) affiché en plus du trajet principal."""
    id: str = Field(min_length=1, max_length=40)
    station: Station
    line: Line
    direction: Optional[str] = None  # terminus, None quand les deux directions
    both_directions: bool = False
    walk_minutes: int = Field(default=0, ge=0, le=90)  # 0 = calculé depuis la distance
    visible: bool = True  # False : gardé en réserve, mais pas affiché sur l'écran
    place_id: Optional[str] = Field(default=None, max_length=20)  # lieu d'où l'on part (Domicile, Travail, Vacances…)
    direction_group: List[str] = Field(default_factory=list, max_length=8)  # tous les terminus de ce sens (« Jules Joffrin »)


class Place(BaseModel):
    """Un lieu d'où l'on part : Domicile, Travail, Maison de vacances… Les départs de tous les lieux vont sur le même écran."""
    id: str = Field(min_length=1, max_length=20)
    name: str = Field(min_length=1, max_length=30)
    icon: str = Field(default="map-pin", max_length=24)  # V12.1 : aussi « emoji:🏖️ » ou « letter » (l'initiale)
    address: Address
    color: Optional[str] = Field(default=None, max_length=9)  # V12.1 : la couleur choisie (« #FF9500 »)


MAX_PLACES = 8


class HouseSettings(BaseModel):
    """V13 (point 32) · Réglages › La maison : ce que l'objet de l'entrée montre pour toute la maison."""
    morning: bool = True                 # les départs du matin de chacun
    start: str = Field(default="07:00", pattern=HHMM_PATTERN)
    end: str = Field(default="09:00", pattern=HHMM_PATTERN)
    days: List[int] = Field(default_factory=lambda: [0, 1, 2, 3, 4])
    incoming: bool = True                # qui rentre (« Prévenir la maison »)
    beep: bool = False                   # l'objet sonne une fois au départ


class TripAlarm(BaseModel):
    """V13 (point 32) : le réveil de trajet. « Arriver à Travail à 9:00, prêt en 45 min » : le serveur règle le réveil
    chaque matin d'après le trajet du jour et sa marge relevée (tripplan.py). L'heure du réveil (`time`) est celle d'un
    jour normal ; elle n'est jamais retardée, et avancée de `max_advance` minutes au plus."""
    from_id: str = Field(min_length=1, max_length=80)
    from_name: str = Field(default="", max_length=80)
    to_id: str = Field(min_length=1, max_length=80)
    to_name: str = Field(default="", max_length=80)
    arrive_by: str = Field(default="09:00", pattern=HHMM_PATTERN)
    prep: int = Field(default=45, ge=5, le=180)
    max_advance: int = Field(default=20, ge=0, le=60)
    on_object: bool = True  # l'objet montre le départ (pourquoi il a sonné, « Partez dans 6 min »)
    who: str = Field(default="", max_length=30)  # V13 : qui part (la maison)
    ring: bool = True  # sonner sur l'objet (non : le trajet du matin de quelqu'un d'autre, pour « Ce matin à la maison »)


class Alarm(BaseModel):
    """Réveil de l'objet. Indépendant de l'écran éteint et des heures calmes (mode pause)."""
    id: str = Field(default="a1", min_length=1, max_length=20)
    label: str = Field(default="", max_length=30)  # « Semaine », « Week-end »…
    enabled: bool = False
    time: str = Field(default="07:00", pattern=HHMM_PATTERN)
    days: List[int] = Field(default_factory=lambda: [0, 1, 2, 3, 4])  # 0 = lundi … 6 = dimanche
    snooze_minutes: int = Field(default=9, ge=1, le=30)
    gentle: bool = True  # réveil progressif : les bips commencent doux et rapprochés, puis s'intensifient
    traffic_advance: int = Field(default=0, ge=0, le=60)  # minutes d'avance si le trafic est perturbé (0 = non)
    held: bool = False  # 5.0 : mis en attente pendant que l'objet suit le réveil du téléphone (rallumé ensuite)
    once: Optional[str] = Field(default=None, pattern=r"^\d{4}-\d{2}-\d{2}$")  # 6.0 : une seule fois, ce jour-là (réveil d'un trajet)
    # 10.0 : « Sur l'objet » (l'écran montré au réveil ; None : ne rien changer) et « Aussi dans l'Horloge du téléphone »
    # (l'appli pose ce réveil dans l'Horloge). L'objet ne lit pas ces champs.
    screen: Optional[Literal["transport", "clock", "home"]] = None
    phone_clock: bool = False
    # V11 (D28) : éteint à la main dans l'appli. Le réveil « Téléphone » reste alors éteint même si le téléphone renvoie
    # son prochain réveil (avant, il se rallumait à chaque ouverture de l'appli). Rallumé à la main : False.
    user_off: bool = False
    trip: Optional[TripAlarm] = None  # V13 (point 32) : réveil de trajet

    @field_validator("days")
    @classmethod
    def _days(cls, v):
        return normalize_days(v)

    @model_validator(mode="after")
    def _held(self):
        if self.enabled and self.held:
            self.held = False  # rallumé à la main : il n'est plus en attente
        return self


WIDGET_TYPES = ("station", "next", "leave", "following", "clock", "weather", "alerts", "text", "transit", "velib", "agenda", "birthday",
                "countdown", "month", "sky", "quote", "air", "holiday", "todo", "mail", "chores", "messages")
TRANSIT_WIDGETS = ("station", "next", "leave", "following", "transit", "alerts")
# Grille de l'écran : 4 colonnes × 4 rangées (une case de l'ancienne grille 2 × 4 = 2 colonnes d'aujourd'hui)
GRID_COLS, GRID_ROWS = 4, 4


def migrate_widgets(data: Any) -> Any:
    """Dispositions enregistrées sur l'ancienne grille à 2 colonnes : x et largeur doublés (même dessin au pixel près)."""
    if not isinstance(data, dict) or data.get("grid_cols") == GRID_COLS:
        return data
    out = dict(data)
    for k in ("widgets", "widgets_weekend", "home_widgets"):
        ws = out.get(k)
        if isinstance(ws, list):
            out[k] = [{**w, "x": int(w.get("x", 0)) * 2, "w": int(w.get("w", 1)) * 2} if isinstance(w, dict) else w for w in ws]
    out["grid_cols"] = GRID_COLS
    return out


class Widget(BaseModel):
    id: str = Field(min_length=1, max_length=40)
    type: Literal["station", "next", "leave", "following", "clock", "weather", "alerts", "text", "transit", "velib", "agenda", "birthday",
                  "countdown", "month", "sky", "quote", "air", "holiday", "todo", "mail", "chores", "messages"]
    x: int = Field(ge=0, le=GRID_COLS - 1)
    y: int = Field(ge=0, le=GRID_ROWS - 1)
    w: int = Field(ge=1, le=GRID_COLS)
    h: int = Field(ge=1, le=GRID_ROWS)  # chaque widget s'adapte à la taille de sa case
    settings: dict[str, Any] = Field(default_factory=dict)


def profile_shown_count(p: "Profile") -> int:
    return shown_count(p.transport_count, [p.main_visible] + [x.visible for x in p.extras])


def default_home_widgets(p: "Profile") -> List[Widget]:
    """Écran Maison par défaut : l'agenda en grand, la météo, les tâches de la maison, le mois, les anniversaires."""
    return [
        Widget(id="agenda", type="agenda", x=0, y=0, w=2, h=4),
        Widget(id="weather", type="weather", x=2, y=0, w=2, h=1, settings={"mode": "day"}),
        Widget(id="chores", type="chores", x=2, y=1, w=2, h=2, settings={"items": []}),
        Widget(id="birthday", type="birthday", x=2, y=3, w=2, h=1),
    ]


def default_widgets(p: "Profile") -> List[Widget]:
    """Mode Transport par défaut : 1, 2 ou 3 transports (mise en page dédiée à chaque nombre) + heure et météo en bas."""
    city = CITIES.get(p.timezone, "Paris")
    return [
        Widget(id="transit", type="transit", x=0, y=0, w=4, h=3, settings={"count": profile_shown_count(p)}),
        Widget(id="clock", type="clock", x=0, y=3, w=2, h=1, settings={"city": city, "timezone": p.timezone}),
        Widget(id="weather", type="weather", x=2, y=3, w=2, h=1, settings={"mode": p.weather_mode}),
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
    e = easter(d.year)
    return d in (e + timedelta(days=1), e + timedelta(days=39), e + timedelta(days=50))


def is_rest_day(d) -> bool:
    return d.weekday() >= 5 or is_french_holiday(d)


def effective_profile(dev: "Device", now: datetime) -> str:
    """Auto switch: show the Travail journey during the chosen evening window on working days."""
    if (dev.auto_switch and dev.profiles.get("work") and dev.profiles["work"].station
            and not is_rest_day(now.date()) and in_quiet(now, dev.work_start, dev.work_end)):
        return "work"
    if dev.auto_switch and dev.profiles.get("home") and dev.profiles["home"].station:
        return "home"
    return dev.active_profile


class Profile(BaseModel):
    address: Optional[Address] = None
    station: Optional[Station] = None
    line: Optional[Line] = None
    direction: Optional[str] = None  # terminus name, None when both
    both_directions: bool = False
    direction_group: List[str] = Field(default_factory=list, max_length=8)  # tous les terminus de ce sens
    place_id: Optional[str] = Field(default="home", max_length=20)  # lieu du trajet principal
    walk_auto: int = 0
    walk_adjust: int = 0
    pace: Literal["relaxed", "normal", "fast"] = "normal"
    margin: int = 1
    toggles: Toggles = Field(default_factory=Toggles)
    quiet_start: str = Field(default="00:00", pattern=r"^([01]\d|2[0-3]):[0-5]\d$")
    quiet_end: str = Field(default="06:00", pattern=r"^([01]\d|2[0-3]):[0-5]\d$")
    timezone: str = "Europe/Paris"
    weather_mode: Literal["now", "day", "halves", "hourly"] = "now"
    departures_count: int = Field(default=2, ge=2, le=3)
    widgets: Optional[List[Widget]] = None
    widgets_weekend: Optional[List[Widget]] = None
    home_widgets: Optional[List[Widget]] = None  # écran Maison (agenda, tâches, mails… et transports si on veut)
    weekend_enabled: bool = False
    night_mode: bool = True
    extras: List[ExtraStop] = Field(default_factory=list, max_length=MAX_EXTRAS)  # plusieurs métros, RER ou bus, sans limite par mode
    rain_alert: bool = True  # « Pluie vers 17h » à côté de la météo
    main_visible: bool = True  # le trajet principal est-il affiché dans le tableau des transports ?
    transport_count: Optional[int] = Field(default=None, ge=1, le=4)  # 1 à 4 transports à l'écran (les premiers de la liste)
    stop_order: List[str] = Field(default_factory=list)  # ordre d'affichage : "main" puis les ids des arrêts
    grid_cols: int = 2  # 4 : disposition déjà sur la grille 4 × 4 (sinon convertie au chargement)

    @model_validator(mode="before")
    @classmethod
    def _grid(cls, data):
        return migrate_widgets(data)

    @field_validator("extras")
    @classmethod
    def _extras(cls, xs):
        ids = [x.id for x in xs]
        if len(set(ids)) != len(ids) or MAIN_ID in ids:
            raise ValueError("Duplicate extra stop id")
        return xs

    @model_validator(mode="after")
    def _clean_stop_order(self):
        self.stop_order = clean_order(self.stop_order, {MAIN_ID, *(x.id for x in self.extras)})
        return self

    @field_validator("timezone")
    @classmethod
    def _tz(cls, v):
        valid_tz(v)
        return v

    @field_validator("widgets", "widgets_weekend", "home_widgets")
    @classmethod
    def _layout(cls, ws):
        if ws is None:
            return ws
        if len(ws) > GRID_COLS * GRID_ROWS:
            raise ValueError("Too many widgets")
        taken = set()
        ids = set()
        for w in ws:
            if w.id in ids:
                raise ValueError("Duplicate widget id")
            ids.add(w.id)
            if w.x + w.w > GRID_COLS or w.y + w.h > GRID_ROWS:
                raise ValueError(f"Widget {w.id} is out of the screen")
            for cx in range(w.x, w.x + w.w):
                for cy in range(w.y, w.y + w.h):
                    if (cx, cy) in taken:
                        raise ValueError(f"Widget {w.id} overlaps another widget")
                    taken.add((cx, cy))
            s = w.settings
            try:
                _check_settings(w.type, s)
            except (TypeError, ValueError, KeyError) as e:
                raise ValueError(f"Invalid settings for {w.id}: {e}")
        return ws


def _check_settings(t: str, s: dict):
    if t == "clock" and s.get("timezone"):
        if not isinstance(s["timezone"], str):
            raise ValueError("Invalid timezone")
        valid_tz(s["timezone"])
    if t == "clock" and "city" in s and s["city"] is not None and not isinstance(s["city"], str):
        raise ValueError("Invalid city")
    if t == "weather" and s.get("mode", "now") not in ("now", "day", "halves", "hourly"):
        raise ValueError("Invalid weather mode")
    if t == "weather" and s.get("lat") is not None:
        if not (-90 <= float(s["lat"]) <= 90 and -180 <= float(s["lon"]) <= 180):
            raise ValueError("Invalid coordinates")
    if t in ("following", "next"):
        c = s.get("count", 2)
        if isinstance(c, bool) or not isinstance(c, (int, float)) or not (1 <= int(c) <= 4):
            raise ValueError("Departures count must be 1-4")
    if t == "transit":
        c = s.get("count", 3)
        if isinstance(c, bool) or not isinstance(c, (int, float)) or not (1 <= int(c) <= 3):
            raise ValueError("Transit count must be 1-3")
    if t in ("station", "next", "leave", "following") and s.get("stop") is not None:
        if not isinstance(s["stop"], str) or not 1 <= len(s["stop"]) <= 40:
            raise ValueError("Invalid stop")  # "main" ou l'id d'un arrêt ajouté (métro, RER, bus)
    if t == "velib" and s.get("station_id") is not None:
        if not isinstance(s["station_id"], str) or len(s["station_id"]) > 40:
            raise ValueError("Invalid Vélib' station")
    for k in ("show_leave", "show_then", "warn"):
        if k in s and not isinstance(s[k], bool):
            raise ValueError(f"{k} must be true or false")
    # 10.0 : style d'une case de transport (fiche d'une case › Style)
    if s.get("style") is not None and s["style"] not in CASE_STYLES:
        raise ValueError("Invalid style")
    if t == "alerts" and s.get("scope", "line") not in ("line", "station"):
        raise ValueError("Invalid alerts scope")
    if t == "text" and (not isinstance(s.get("text", ""), str) or len(s.get("text", "")) > 120):
        raise ValueError("Text too long")
    # 9.0 : une case peut ne venir que certains jours (0 = lundi) et à certaines heures
    if s.get("days") is not None:
        d = s["days"]
        if not isinstance(d, list) or not d or len(d) > 7 or any(isinstance(x, bool) or not isinstance(x, int) or not 0 <= x <= 6 for x in d) or len(set(d)) != len(d):
            raise ValueError("Invalid days")
    if s.get("hours") is not None:
        h = s["hours"]
        if not isinstance(h, list) or len(h) != 2 or any(isinstance(x, bool) or not isinstance(x, int) or not 0 <= x <= 24 for x in h) or h[0] == h[1]:
            raise ValueError("Invalid hours")


def valid_tz(v: str):
    try:
        ZoneInfo(v)
    except Exception:
        raise ValueError("Unsupported timezone")


ClockName = Literal["digital", "classic", "stack", "dots", "flip", "analog", "station", "epure", "sun", "words", "poster", "grid", "calendar",
                    "alarm", "nouveau", "cartouche", "muguet", "plaque", "indicateur",  # V13 : la famille « 1900 » — L'entrée, Le cartouche, À aiguilles, La plaque, L'indicateur
                    # V14 (point 4) : Aiguilles · La ligne, Le temps qui passe ; Mots · Mots croisés, Le ticket ; Journée · La frise, La journée en %
                    "ligne", "temps", "croises", "ticket", "frise", "pourcent"]


class FaceOptions(BaseModel):
    """10.0 : ce qu'un cadran règle pour lui seul (None : comme les autres cadrans)."""
    weight: Optional[Literal["fin", "normal", "gras"]] = None   # épaisseur des chiffres, des mots ou des aiguilles
    sep: Optional[Literal["colon", "dot", "none"]] = None       # entre les heures et les minutes : « : », « · » ou rien
    dark: Optional[bool] = None                                 # blanc sur noir
    show_date: Optional[bool] = None
    bg: Optional[Literal["tiles", "plain"]] = None              # V13 · La plaque : sur le carrelage, ou sur un mur uni
    bulbs: Optional[Literal["fill", "one"]] = None              # V13 · L'indicateur : les ampoules se remplissent, ou une seule
    # V14 (point 4) : les 5 réglages des nouveaux cadrans, en petits nombres (le sens de chaque case : src/clockSettings.ts
    # de l'appli et faces_v14.h de l'objet) ; date_long : la date en entier (« mercredi 9 décembre ») ou courte (« mer. 9 »)
    x: Optional[list[int]] = Field(default=None, max_length=5)
    date_long: Optional[bool] = None

    @field_validator("x")
    @classmethod
    def _x(cls, v):
        if v is None:
            return None
        if any(isinstance(n, bool) or not 0 <= n <= 3 for n in v):
            raise ValueError("Invalid face setting")
        return v


class ClockOptions(BaseModel):
    """Personnalisation du mode Horloge."""
    dark: bool = False                      # fond noir, chiffres blancs
    show_date: bool = True
    show_weather: bool = False              # température du moment (le style « chevet » l'affiche toujours)
    show_alarm: bool = True                 # prochain réveil
    ticks: Literal["all", "hours", "none"] = "hours"     # graduations du cadran à aiguilles
    numerals: Literal["none", "quarters", "all"] = "none"  # chiffres du cadran : aucun, 12·3·6·9, tous
    digits: Literal["segments", "thin"] = "segments"  # chiffres de l'horloge numérique : épais ou fins
    leading_zero: bool = True               # « 07:05 » ou « 7:05 »
    show_sun: bool = False                  # lever et coucher du soleil sous l'heure
    show_moon: bool = True                  # phase de la lune sur le calendrier
    # V14 (point 3 et 4, réglages de famille) : le prochain métro sur l'horloge ; °C ou °F ; la langue des cadrans Mots
    # et des jours de la famille Journée ; changer de cadran tout seul (chaque jour, chaque heure) parmi Mes cadrans
    show_metro: bool = False
    temp_unit: Literal["c", "f"] = "c"
    words_lang: Literal["fr", "en"] = "fr"
    days_lang: Literal["fr", "en"] = "fr"
    auto_face: Literal["off", "day", "hour"] = "off"
    # V14 (famille 1900, « Les textes ») : le nom de ta station sur l'enseigne, et le message du téléphone à la place
    # de la date (ou pas)
    station_1900: bool = False
    msg_1900: bool = True
    faces: dict[ClockName, FaceOptions] = Field(default_factory=dict)  # 10.0 : réglages propres à chaque cadran
    # V13 : « Mes cadrans » — ceux que l'on garde, dans l'ordre (le carrousel de l'appli, l'appui long sur l'objet) ;
    # None : la liste de départ (voir transit.mine_or_default)
    mine: Optional[list[ClockName]] = None

    @field_validator("mine")
    @classmethod
    def _mine(cls, v):
        if v is None:
            return None
        out = list(dict.fromkeys(v))[:MINE_MAX]  # sans doublon, au plus 12
        return out or None


ScreenName = Literal["transport", "clock", "home"]


class ScreenSlot(BaseModel):
    start: str = Field(pattern=HHMM_PATTERN)
    end: str = Field(pattern=HHMM_PATTERN)
    days: List[int] = Field(default_factory=lambda: [0, 1, 2, 3, 4, 5, 6])
    screen: ScreenName = "home"

    @field_validator("days")
    @classmethod
    def _days(cls, v):
        return normalize_days(v)


class ScreenSchedule(BaseModel):
    """Programme des écrans : un écran pendant un moment (et jusqu’à cinq moments de plus), un autre le reste du temps.
    Par défaut (ancien « écran selon l'heure ») : Transports de 7 h à 9 h en semaine, l'horloge le reste du temps."""
    enabled: bool = False
    start: str = Field(default="07:00", pattern=HHMM_PATTERN)
    end: str = Field(default="09:00", pattern=HHMM_PATTERN)
    days: List[int] = Field(default_factory=lambda: [0, 1, 2, 3, 4])
    screen: ScreenName = "transport"   # pendant la plage
    other: ScreenName = "clock"        # le reste du temps
    slots: List[ScreenSlot] = Field(default_factory=list, max_length=5)  # V10 : six moments en tout (Semaine, Week-end)

    @field_validator("days")
    @classmethod
    def _days(cls, v):
        return normalize_days(v)


class MessageItem(BaseModel):
    """6.0 : une conversation non lue sur le téléphone (WhatsApp, Messages, Telegram, Signal…) : qui, le dernier message
    (sauf si l'on a choisi de le masquer), combien, quand. Elle quitte l'écran quand la notification disparaît."""
    key: str = Field(min_length=1, max_length=120)
    who: str = Field(default="", max_length=60)       # la personne, ou le groupe
    sender: str = Field(default="", max_length=60)    # dans un groupe : qui a écrit
    text: str = Field(default="", max_length=120)
    app: str = Field(default="", max_length=40)
    count: int = Field(default=1, ge=1, le=999)
    at: float = 0


class GoogleLink(BaseModel):
    """6.0 : Google Tasks relié (par le serveur : l'écran affiche une liste sans passer par le téléphone).
    Le jeton reste ici, jamais renvoyé à l'appli."""
    refresh_token: str = ""
    email: str = ""
    lists: List[dict] = Field(default_factory=list)  # [{id, title}]
    at: float = 0
    gmail: bool = False  # 7.0 : Gmail relié aussi (lecture seule) — les mails viennent de Google, sans le téléphone


class MailItem(BaseModel):
    """Un mail reçu sur le téléphone (notification) : seulement l'expéditeur et l'objet, jamais le contenu."""
    key: str = Field(min_length=1, max_length=120)
    sender: str = Field(default="", max_length=60)
    subject: str = Field(default="", max_length=120)
    app: str = Field(default="", max_length=40)
    at: float = 0  # secondes (epoch)


class Message(BaseModel):
    """Petit message envoyé depuis le téléphone, affiché sur l'objet jusqu'à `until`."""
    text: str = Field(min_length=1, max_length=80)
    until: str
    sender: str = Field(default="", max_length=30)


class Birthday(BaseModel):
    """Anniversaire ajouté dans l'appli (l'année est facultative : elle sert à afficher l'âge)."""
    id: str = Field(min_length=1, max_length=40)
    name: str = Field(min_length=1, max_length=40)
    day: int = Field(ge=1, le=31)
    month: int = Field(ge=1, le=12)
    year: Optional[int] = Field(default=None, ge=1900, le=2100)


class AgendaEvent(BaseModel):
    """Rendez-vous lu dans l'agenda du téléphone (titre et horaire seulement), pour l'écran de l'objet."""
    title: str = Field(min_length=1, max_length=80)
    start: int                      # secondes depuis 1970
    end: Optional[int] = None
    all_day: bool = False


class Sound(BaseModel):
    """Son de l'objet (buzzer) : sonnerie des réveils, volume, bip des boutons, carillon des heures."""
    ringtone: Literal["bips", "carillon", "oiseaux", "montee", "quai", "pulsation", "elise", "joie", "aube", "valse", "fichier"] = "bips"
    volume: int = Field(default=5, ge=1, le=5)
    button_beep: bool = False
    hourly_chime: bool = False
    chime_start: str = Field(default="08:00", pattern=r"^([01]\d|2[0-3]):[0-5]\d$")
    chime_end: str = Field(default="21:00", pattern=r"^([01]\d|2[0-3]):[0-5]\d$")


class DailyMessage(BaseModel):
    """Message qui revient chaque jour sur une plage horaire (« Bonne journée ! » de 7 h à 9 h en semaine)."""
    enabled: bool = False
    text: str = Field(default="", max_length=80)
    start: str = Field(default="07:00", pattern=r"^([01]\d|2[0-3]):[0-5]\d$")
    end: str = Field(default="09:00", pattern=r"^([01]\d|2[0-3]):[0-5]\d$")
    days: List[int] = Field(default_factory=lambda: [0, 1, 2, 3, 4])


class Member(BaseModel):
    """Téléphone qui partage l'objet (famille, colocation)."""
    name: str = Field(min_length=1, max_length=30)
    joined_at: str = Field(default_factory=lambda: datetime.now(timezone.utc).isoformat())


class Share(BaseModel):
    """Écran partagé avec un compte, par son e-mail : il apparaît dans l'appli de cette personne (sans code PIN)."""
    email: str
    by: str = ""                                     # prénom de qui a partagé
    at: str = Field(default_factory=lambda: datetime.now(timezone.utc).isoformat())


def migrate_places(data: Any) -> Any:
    """4.0 : un seul écran, des départs de plusieurs lieux. Domicile et Travail deviennent des lieux ; les lignes du
    profil Travail rejoignent la liste de l'écran (marquées « Travail ») au lieu d'un second écran qui prenait la place
    du premier aux heures de bureau. Fait une fois (places_v = 1)."""
    if not isinstance(data, dict) or data.get("places_v"):
        return data
    data = dict(data)
    if not isinstance(data.get("profiles"), dict) or "home" not in data["profiles"]:  # nouvel objet : rien à réunir
        data["places_v"] = 1
        return data
    profs = dict(data.get("profiles") or {})
    home = dict(profs.get("home") or {})
    work = dict(profs.get("work") or {})
    places = [p for p in (data.get("places") or []) if isinstance(p, dict)]
    have = {p.get("id") for p in places}
    if home.get("address") and "home" not in have:
        places.append({"id": "home", "name": "Domicile", "icon": "house", "address": home["address"]})
    if work.get("address") and "work" not in have:
        places.append({"id": "work", "name": "Travail", "icon": "briefcase", "address": work["address"]})

    def dump(x):
        return x.model_dump() if hasattr(x, "model_dump") else dict(x)
    extras = [dump(x) for x in (home.get("extras") or [])]
    for x in extras:
        x.setdefault("place_id", "home")
    if work.get("station") and work.get("line"):
        wst = dump(work["station"])
        wline = dump(work["line"])
        if not (home.get("station") and home.get("line")):  # seul le travail était réglé : il devient le trajet principal
            for k in ("address", "station", "line", "direction", "both_directions", "walk_auto", "walk_adjust", "pace", "margin"):
                if k in work:
                    home[k] = work[k]
            home["place_id"] = "work"
        else:
            walk = max(0, min(90, int(work.get("walk_auto") or 0) + int(work.get("walk_adjust") or 0)))
            extras.append({"id": "travail", "station": wst, "line": wline, "direction": work.get("direction"),
                           "both_directions": bool(work.get("both_directions")), "walk_minutes": walk, "visible": True,
                           "place_id": "work"})
        for x in work.get("extras") or []:
            x = dump(x)
            x["place_id"] = "work"
            x["id"] = f"w{x.get('id', '')}"[:40]
            extras.append(x)
    # sans doublon (même arrêt, même ligne, même sens), 7 lignes en plus du trajet principal au plus
    seen, uniq = set(), []
    main_key = (dump(home["station"]).get("id"), dump(home["line"]).get("id"), home.get("direction")) if home.get("station") and home.get("line") else None
    for x in extras:
        try:
            k = (dump(x["station"]).get("id"), dump(x["line"]).get("id"), x.get("direction"))
        except (KeyError, TypeError):
            continue
        if k in seen or k == main_key:
            continue
        seen.add(k)
        uniq.append(x)
    home["extras"] = uniq[:MAX_EXTRAS]
    profs["home"] = home
    data["profiles"] = profs
    data["places"] = places[:MAX_PLACES]
    data["places_v"] = 1
    data["active_profile"] = "home"
    data["auto_switch"] = False
    return data


# V10, point 18 : les styles « Minimal » et « Gros texte » sont retirés ; un objet ou une appli qui les a encore passe à
# « Quai » (à la lecture comme à l'écriture : la base se met à jour toute seule). V11 suite, point 2 : « Magazine » est
# retiré à son tour (six styles) ; il passe à « Épuré », le plus proche.
RETIRED_STYLES = {"minimal": "quai", "gros": "quai", "magazine": "epure"}
TransportStyle = Annotated[Literal["epure", "tableau", "londres", "gare", "quai"],
                           BeforeValidator(lambda v: RETIRED_STYLES.get(v, v))]

# 13.0.1 (12/12, place dans le programme de l'objet) : 4 polices d'écran gardées ; Lucida, Journal, Dactylo, Élégante et
# Pixel sont retirées de l'objet et de l'appli : un écran qui en avait une passe sur Helvetica (anciennes applis comprises)
SCREEN_FONTS_KEPT = ("helvetica", "moderne", "classique", "machine")


def _font_kept(v):
    return v if v is None or v in SCREEN_FONTS_KEPT else "helvetica"


class Device(BaseDocument):
    device_id: str
    active_profile: Literal["home", "work"] = "home"
    profiles: dict[str, Profile] = Field(default_factory=lambda: {"home": Profile(transport_count=1), "work": Profile(transport_count=1)})  # nouvel objet : un seul transport par défaut
    battery_level: Optional[int] = None
    wifi_ok: Optional[bool] = None
    last_seen: Optional[str] = None
    auto_switch: bool = False
    work_start: str = Field(default="17:00", pattern=r"^([01]\d|2[0-3]):[0-5]\d$")
    work_end: str = Field(default="20:00", pattern=r"^([01]\d|2[0-3]):[0-5]\d$")
    display_mode: ScreenName = "transport"
    clock_style: ClockName = "digital"
    battery_display: Literal["always", "low", "never"] = "always"
    clock_options: ClockOptions = Field(default_factory=ClockOptions)
    transport_dark: bool = False  # fond noir en mode Transport
    home_enabled: bool = True  # V11 (D23) : Maison disponible d’origine, comme Transport et Horloge (le champ reste pour les anciens réglages)
    mail_on: bool = False       # mails reliés (accès aux notifications du téléphone)
    mail: List[MailItem] = Field(default_factory=list, max_length=30)  # mails non lus (expéditeur, objet), envoyés par le téléphone
    messages_on: bool = False   # 6.0 : messages reliés (WhatsApp, SMS, Telegram, Signal…)
    messages_text: bool = True  # le texte du dernier message sur l'écran (sinon : qui, et combien)
    messages: List[MessageItem] = Field(default_factory=list, max_length=30)
    google: Optional[GoogleLink] = None  # 6.0 : Google Tasks (case « À faire »)
    screen_corners: Literal["none", "soft", "round"] = "soft"  # coins arrondis dessinés sur l'écran
    refresh_minutes: Literal[1, 2, 5] = 1  # mode Transport : fréquence de mise à jour (batterie)
    paused_until: Optional[str] = None  # pause rapide : l'écran reste éteint jusqu'à cette date (réveil non concerné)
    # V13 (point 12) : « Voir sur l'écran maintenant » la nuit : l'objet montre son écran au lieu de l'horloge de nuit
    # jusqu'à cette date (15 min), puis la nuit reprend
    night_skip_until: Optional[str] = None
    alarm: Alarm = Field(default_factory=Alarm)  # ancien champ : copie du premier réveil, gardé pour compatibilité
    alarms: List[Alarm] = Field(default_factory=lambda: [Alarm()], max_length=MAX_ALARMS)
    trip_plans: dict[str, dict] = Field(default_factory=dict)  # V13 (point 32) : le plan du jour de chaque réveil de trajet
    house: HouseSettings = Field(default_factory=HouseSettings)  # V13 (point 32) : la maison
    screen_schedule: ScreenSchedule = Field(default_factory=ScreenSchedule)
    screen_override_until: Optional[str] = None  # écran choisi à la main : prioritaire sur le planning jusqu'à cette date
    message: Optional[Message] = None
    battery_log: List[List[Any]] = Field(default_factory=list)  # [[iso, %], …] pour estimer l'autonomie
    members: List[Member] = Field(default_factory=list, max_length=10)
    account_ids: List[str] = Field(default_factory=list)          # comptes qui ont relié cet écran (code PIN vérifié)
    shares: List[Share] = Field(default_factory=list, max_length=20)  # partagé par e-mail
    # écran : fond noir automatique, nettoyage anti-traces, bandeau du jour
    auto_dark: Literal["off", "sun"] = "off"          # « sun » : fond noir du coucher au lever du soleil
    clean_minutes: Literal[15, 60, 240] = 60          # rafraîchissement complet (anti-traces) toutes les N minutes
    birthdays: List[Birthday] = Field(default_factory=list, max_length=300)
    birthday_display: Literal["wake", "day", "never"] = "wake"  # au réveil (1 h), toute la journée, jamais
    agenda: List[AgendaEvent] = Field(default_factory=list, max_length=40)
    agenda_on_screen: bool = True                     # prochain rendez-vous posé sur le trait de l'écran
    agenda_updated: Optional[str] = None
    # 10.0 : barre d'info de l'objet (Réglages de l'écran › Écran › Barre d'info). Le rendez-vous y va si
    # « agenda_on_screen » (page Agenda) : un réglage, un seul endroit.
    info_alerts: bool = True                          # perturbation grave sur mes lignes dans la barre
    info_lead: Literal[0, 10, 15, 20, 30, 45, 60] = 20  # minutes pour aller au rendez-vous (« partir à … »)
    away_until: Optional[str] = None                  # mode absence : « 2026-11-10 » (écran éteint jusqu'à ce jour)
    away_alarms: bool = False                         # les réveils sonnent-ils pendant l'absence ?
    show_qr_until: Optional[str] = None               # QR code d'appairage affiché sur l'objet jusqu'à cette date
    firmware_update: bool = False                     # mise à jour du programme demandée depuis l'appli
    firmware_version: Optional[int] = None            # version annoncée par l'objet
    pin_hash: Optional[str] = None                    # code PIN facultatif pour régler l'objet (haché)
    # apparence de l'écran, batterie, son, messages
    # 13.0.1 : l'objet ne garde que 4 polices (place dans le programme) ; les 5 retirées deviennent Helvetica
    screen_font: Annotated[Literal["helvetica", "moderne", "classique", "machine", "lucida", "journal", "dactylo", "elegante", "pixel"], BeforeValidator(_font_kept)] = "helvetica"
    transport_style: TransportStyle = "epure"  # Paris épuré, tableau des départs, matrice londonienne, grande gare
    london_light: bool = False  # style Londres sur fond blanc
    gare: Optional[GareChoice] = None  # style « Gare » : la gare suivie
    clean_request_at: Optional[int] = None  # V11 suite, point 6 : « Rafraîchir » — l'objet redessine tout l'écran (anti-traces)
    battery_style: Literal["barres", "jauge", "chiffres", "anneau"] = "barres"
    battery_percent: bool = False                     # « 58 % » à côté de l'icône
    sound: Sound = Field(default_factory=Sound)
    sound_test_at: Optional[int] = None               # « Écouter sur l'objet » : joué une fois à la prochaine connexion
    message_daily: DailyMessage = Field(default_factory=DailyMessage)
    quote_of_day: bool = False                        # une courte pensée sur le trait, quand rien d'autre n'y est écrit
    message_history: List[str] = Field(default_factory=list, max_length=8)
    # photo de la semaine et dessin envoyé du téléphone (image 1 bit gardée dans la collection « pictures »)
    photo_when: Literal["off", "night", "weekend", "always", "pause", "range"] = "off"
    photo_start: str = Field(default="22:00", pattern=r"^([01]\d|2[0-3]):[0-5]\d$")  # « range » : de … à …
    photo_end: str = Field(default="07:00", pattern=r"^([01]\d|2[0-3]):[0-5]\d$")
    photo_version: Optional[int] = None
    week_photos: int = 0  # 10.0 (Labo, « Le grain de l'encre ») : les photos de la semaine (une par semaine, à tour de rôle)
    week_photos_v: int = 0
    drawing_until: Optional[str] = None
    drawing_version: Optional[int] = None
    screen_text: Literal["normal", "grand"] = "normal"   # taille du texte de l'écran (avant la 10.0 ; suit text_step)
    # 10.0 : page Police — taille du texte à 6 crans (0 : d'après screen_text) et grands chiffres plus gras
    text_step: int = Field(default=0, ge=0, le=6)
    bold_digits: bool = False
    # 10.0 (Labo) : fonctions en test qui se passent sur l'objet (allumées depuis le Labo de l'appli)
    labo_fireflies: bool = False  # « Lucioles » : le fond noir s'éclaircit la demi-heure avant le réveil
    # 10.0 (easter eggs) : le tableau à palettes jusqu'à…, le nombre de passages de l'objet, la première neige
    flap_until: float = 0
    syncs: int = 0
    first_snow: Optional[str] = None
    labo_ink: bool = False  # « Le grain de l'encre » : une photo de la semaine, tramée, l'heure dans un coin
    light_sensor: bool = False                          # fond noir quand la pièce est sombre (capteur de lumière branché)
    # séparation des cases ; 10.0 : « filets » (un trait fin entre deux cases voisines) — le programme n°23 le dessine
    # comme « discret » (sa valeur par défaut), sans rien casser
    card_style: Literal["discret", "noir", "cadre", "pointille", "relief", "aere", "etiquette", "filets"] = "discret"
    home_cards: Literal["discret", "noir", "cadre", "pointille", "relief", "aere", "etiquette", "filets"] = "cadre"  # 6.0 : écran Maison, chaque case dans son cadre
    sound_file: Optional[dict] = None  # son de réveil envoyé du téléphone : {name, v, seconds}  # en-têtes des cases : discrets (trait fin) ou bandeau noir
    music_band: bool = False                            # « En écoute » : bandeau du morceau lancé sur le téléphone
    music_seconds: Literal[30, 60, 120, 240] = 60       # combien de temps le bandeau reste
    now_playing: Optional[dict] = None                  # {title, artist, app, at} : dernier morceau (Spotify / Last.fm, music.py)
    spotify: Optional[dict] = None                      # V10 : {refresh, name} — compte Spotify relié (jamais envoyé à l'appli)
    lastfm_user: str = ""                               # V10 : pseudo Last.fm (Deezer, Apple Music… y envoient ce qu'on écoute)
    places: List[Place] = Field(default_factory=list, max_length=MAX_PLACES)  # lieux d'où l'on part (4.0)
    places_v: int = 0                                   # 1 : lieux et lignes réunis sur un seul écran (migration 4.0)
    follow_phone_alarm: bool = False                    # l'objet suit le prochain réveil de l'appli Horloge du téléphone
    phone_alarm: Optional[dict] = None                  # {at, synced} : dernier réveil du téléphone reçu
    alarm_seen: Optional[dict] = None                   # 10.0 : {sig, at, fw} : réveils lus par l'objet à sa dernière synchro
    alarm_screen_done: Optional[str] = None             # 10.0 : « id|date » : écran du réveil déjà appliqué pour cette sonnerie
    created_at: str = Field(default_factory=lambda: datetime.now(timezone.utc).isoformat())

    @model_validator(mode="before")
    @classmethod
    def _migrate_places(cls, data):
        return migrate_places(data)

    @model_validator(mode="before")
    @classmethod
    def _migrate_alarm(cls, data):
        # Objets enregistrés avant les réveils multiples : leur réveil unique devient le premier de la liste
        if isinstance(data, dict) and not data.get("alarms") and data.get("alarm"):
            data = {**data, "alarms": [data["alarm"]]}
        return data

    @field_validator("alarms")
    @classmethod
    def _alarm_ids(cls, v):
        ids = [a.id for a in v]
        if len(set(ids)) != len(ids):
            raise ValueError("Duplicate alarm id")
        return v


class DeviceUpdate(BaseModel):
    # V14 (point 7) : oublier des messages récents (glissés vers la gauche), ou tous (« Tout effacer »)
    message_forget: Optional[List[str]] = Field(default=None, max_length=8)
    message_forget_all: Optional[bool] = None
    active_profile: Optional[Literal["home", "work"]] = None
    profile_key: Optional[Literal["home", "work"]] = None
    profile: Optional[dict[str, Any]] = None
    auto_switch: Optional[bool] = None
    work_start: Optional[str] = Field(default=None, pattern=r"^([01]\d|2[0-3]):[0-5]\d$")
    work_end: Optional[str] = Field(default=None, pattern=r"^([01]\d|2[0-3]):[0-5]\d$")
    display_mode: Optional[ScreenName] = None
    clock_style: Optional[ClockName] = None
    battery_display: Optional[Literal["always", "low", "never"]] = None
    clock_options: Optional[ClockOptions] = None
    transport_dark: Optional[bool] = None
    home_enabled: Optional[bool] = None
    mail_on: Optional[bool] = None
    messages_on: Optional[bool] = None
    messages_text: Optional[bool] = None
    screen_corners: Optional[Literal["none", "soft", "round"]] = None
    refresh_minutes: Optional[Literal[1, 2, 5]] = None
    auto_dark: Optional[Literal["off", "sun"]] = None
    clean_minutes: Optional[Literal[15, 60, 240]] = None
    birthdays: Optional[List[Birthday]] = Field(default=None, max_length=300)
    birthday_display: Optional[Literal["wake", "day", "never"]] = None
    agenda: Optional[List[AgendaEvent]] = Field(default=None, max_length=40)
    agenda_on_screen: Optional[bool] = None
    info_alerts: Optional[bool] = None
    info_lead: Optional[Literal[0, 10, 15, 20, 30, 45, 60]] = None
    away_until: Optional[str] = Field(default=None, pattern=r"^(\d{4}-\d{2}-\d{2})?$")  # "" : fin de l'absence
    away_alarms: Optional[bool] = None
    show_qr: Optional[bool] = None
    firmware_update: Optional[bool] = None
    new_pin: Optional[str] = Field(default=None, pattern=r"^(\d{4})?$")  # "" : retirer le code
    pause_minutes: Optional[int] = Field(default=None, ge=0, le=2880)  # 0 = reprendre ; n = pause de n minutes
    night_skip_minutes: Optional[int] = Field(default=None, ge=0, le=120)  # V13 : la nuit, montrer l'écran n minutes (0 : fin)
    alarm: Optional[Alarm] = None  # ancien format : remplace le premier réveil
    alarms: Optional[List[Alarm]] = Field(default=None, max_length=MAX_ALARMS)
    house: Optional[HouseSettings] = None  # V13 (point 32) : Réglages › La maison
    screen_schedule: Optional[ScreenSchedule] = None
    message_text: Optional[str] = Field(default=None, max_length=80)  # "" = effacer
    message_minutes: Optional[int] = Field(default=None, ge=1, le=1440)
    message_sender: Optional[str] = Field(default=None, max_length=30)
    message_forever: Optional[bool] = None  # jusqu'à ce qu'on l'efface
    screen_font: Optional[Annotated[Literal["helvetica", "moderne", "classique", "machine", "lucida", "journal", "dactylo", "elegante", "pixel"], BeforeValidator(_font_kept)]] = None
    transport_style: Optional[TransportStyle] = None
    london_light: Optional[bool] = None
    gare: Optional[GareChoice] = None
    clean_now: Optional[bool] = None  # V11 suite, point 6 : le raccourci « Rafraîchir » de Mon écran
    battery_style: Optional[Literal["barres", "jauge", "chiffres", "anneau"]] = None
    battery_percent: Optional[bool] = None
    sound: Optional[Sound] = None
    sound_test: Optional[bool] = None
    message_daily: Optional[DailyMessage] = None
    quote_of_day: Optional[bool] = None
    photo_when: Optional[Literal["off", "night", "weekend", "always", "pause", "range"]] = None
    photo_start: Optional[str] = Field(default=None, pattern=r"^([01]\d|2[0-3]):[0-5]\d$")
    photo_end: Optional[str] = Field(default=None, pattern=r"^([01]\d|2[0-3]):[0-5]\d$")
    places: Optional[List[Place]] = Field(default=None, max_length=MAX_PLACES)
    follow_phone_alarm: Optional[bool] = None
    screen_text: Optional[Literal["normal", "grand"]] = None
    text_step: Optional[int] = Field(default=None, ge=1, le=6)
    bold_digits: Optional[bool] = None
    labo_fireflies: Optional[bool] = None
    labo_ink: Optional[bool] = None
    light_sensor: Optional[bool] = None
    music_band: Optional[bool] = None
    card_style: Optional[Literal["discret", "noir", "cadre", "pointille", "relief", "aere", "etiquette", "filets"]] = None
    home_cards: Optional[Literal["discret", "noir", "cadre", "pointille", "relief", "aere", "etiquette", "filets"]] = None
    music_seconds: Optional[Literal[30, 60, 120, 240]] = None


class SharedLayout(BaseModel):
    widgets: List[Widget]
    grid_cols: int = 2

    @model_validator(mode="before")
    @classmethod
    def _grid(cls, data):
        return migrate_widgets(data)

    @field_validator("widgets")
    @classmethod
    def _v(cls, ws):
        Profile(widgets=ws, grid_cols=GRID_COLS)  # same layout validation
        return ws


class StatusIn(BaseModel):
    battery_level: Optional[int] = Field(default=None, ge=0, le=100)  # None : carte sans mesure de batterie
    wifi_ok: bool = True


class ModeIn(BaseModel):
    display_mode: ScreenName
    clock_style: Optional[ClockName] = None


class MemberIn(BaseModel):
    name: str = Field(min_length=1, max_length=30)


class SyncIn(BaseModel):
    """Une seule requête par cycle pour l'objet : état (batterie, Wi-Fi), changement local d'écran, puis lecture."""
    battery_level: Optional[int] = Field(default=None, ge=0, le=100)
    wifi_ok: bool = True
    display_mode: Optional[ScreenName] = None
    clock_style: Optional[ClockName] = None
    toggle_profile: bool = False                     # double appui sur le bouton : pause d'une heure (ou reprise)
    firmware: Optional[int] = Field(default=None, ge=0, le=100000)  # version du programme de l'objet


# ---------------------------------------------------------------- helpers
_cache: dict[str, tuple[float, Any]] = {}


def cache_get(key, stale: bool = False):
    """Valeur en cache encore valable ; `stale=True` : même périmée (secours quand le quota PRIM est atteint)."""
    v = _cache.get(key)
    if v and (stale or v[0] > time.time()):
        return v[1]
    return None


def cache_set(key, value, ttl):
    _cache[key] = (time.time() + ttl, value)


def haversine_m(lat1, lon1, lat2, lon2) -> float:
    r = 6371000
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp, dl = math.radians(lat2 - lat1), math.radians(lon2 - lon1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * r * math.asin(math.sqrt(a))


def walk_minutes(distance_m: float, pace: str = "normal") -> int:
    speed_m_per_min = PACE_KMH[pace] * 1000 / 60
    return max(1, math.ceil(distance_m * 1.3 / speed_m_per_min))


# 6.0 : au-delà de 2,5 km à vol d'oiseau (une demi-heure de marche), on n'y va pas à pied : pas de « Partir dans … »
WALK_MAX_M = 2500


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
        d = haversine_m(origin.lat, origin.lon, station.lat, station.lon)
    else:
        d = float(getattr(station, "distance_m", 0) or 0)
    if d > WALK_MAX_M:
        return 0, False
    return walk_minutes(d, pace), True


def norm(s: str) -> str:
    s = re.sub(r"\(.*?\)", "", s or "")
    s = unicodedata.normalize("NFKD", s).encode("ascii", "ignore").decode().lower()
    return re.sub(r"[^a-z0-9]", "", s)


DIR_FILLER = re.compile(r"\b(gare|station|paris|de|du|des|la|le|les|l|d|sncf|rer|centre|ville)\b")


def dir_core(s: str) -> str:
    """V11 : le cœur d'un nom de terminus (« Gare Saint-Lazare » et « Paris Saint-Lazare » → « saintlazare »)."""
    s = re.sub(r"\(.*?\)", "", s or "")
    s = unicodedata.normalize("NFKD", s).encode("ascii", "ignore").decode().lower()
    s = re.sub(r"[^a-z0-9]+", " ", s).replace("st ", "saint ").replace("ste ", "sainte ")
    return re.sub(r"[^a-z0-9]", "", DIR_FILLER.sub(" ", s))


def dir_words(s: str) -> set:
    """Les mots d'un nom de terminus, sans les mots de liaison (« Funiculaire de Montmartre - Gare haute » →
    {funiculaire, montmartre, haute})."""
    s = re.sub(r"\(.*?\)", "", s or "")
    s = unicodedata.normalize("NFKD", s).encode("ascii", "ignore").decode().lower()
    s = re.sub(r"[^a-z0-9]+", " ", s).replace("st ", "saint ").replace("ste ", "sainte ")
    return {w for w in DIR_FILLER.sub(" ", s).split() if w}


def same_direction(a: str, b: str) -> bool:
    na, nb = norm(a), norm(b)
    if na and nb and (na in nb or nb in na):
        return True
    ca, cb = dir_core(a), dir_core(b)  # V11 : « Gare Saint-Lazare » choisi, « Paris Saint-Lazare » annoncé
    if len(ca) >= 4 and ca == cb:
        return True
    # V11 : « Funiculaire de Montmartre - Gare haute » choisi, « Funiculaire Gare haute » annoncé par PRIM : tous les mots
    # du nom le plus court sont dans l'autre (au moins un mot de 5 lettres, pour ne pas confondre deux terminus)
    wa, wb = dir_words(a), dir_words(b)
    small, big = (wa, wb) if len(wa) <= len(wb) else (wb, wa)
    return bool(small) and small <= big and any(len(w) >= 5 for w in small)


def hhmm(dt: datetime) -> str:
    return f"{dt.hour}:{dt.minute:02d}"


def in_quiet(now: datetime, start: str, end: str) -> bool:
    def m(s):
        h, mi = s.split(":")
        return int(h) * 60 + int(mi)
    cur, s, e = now.hour * 60 + now.minute, m(start), m(end)
    if s == e:
        return False
    return s <= cur < e if s < e else (cur >= s or cur < e)


def hex_color(c: Optional[str], default: str) -> str:
    if not c:
        return default
    return c if c.startswith("#") else f"#{c}"


# ---------------------------------------------------------------- mock data
MOCK_LINES = {
    "1": ("#FFCD00", "#111111", ["La Défense", "Château de Vincennes"]),
    "2": ("#003CA6", "#FFFFFF", ["Porte Dauphine", "Nation"]),
    "3": ("#837902", "#FFFFFF", ["Pont de Levallois-Bécon", "Gallieni"]),
    "4": ("#CF009E", "#FFFFFF", ["Porte de Clignancourt", "Bagneux-Lucie Aubrac"]),
    "5": ("#FF7E2E", "#111111", ["Bobigny-Pablo Picasso", "Place d'Italie"]),
    "6": ("#6ECA97", "#111111", ["Charles de Gaulle-Étoile", "Nation"]),
    "7": ("#FA9ABA", "#111111", ["La Courneuve-8 Mai 1945", "Villejuif-Louis Aragon", "Mairie d'Ivry"]),
    "8": ("#E19BDF", "#111111", ["Balard", "Pointe du Lac"]),
    "9": ("#B6BD00", "#111111", ["Pont de Sèvres", "Mairie de Montreuil"]),
    "10": ("#C9910D", "#111111", ["Boulogne-Pont de Saint-Cloud", "Gare d'Austerlitz"]),
    "11": ("#704B1C", "#FFFFFF", ["Châtelet", "Rosny-Bois-Perrier"]),
    "12": ("#007852", "#FFFFFF", ["Mairie d'Issy", "Mairie d'Aubervilliers"]),
    "13": ("#6EC4E8", "#111111", ["Saint-Denis-Université", "Les Courtilles", "Châtillon-Montrouge"]),
    "14": ("#62259D", "#FFFFFF", ["Saint-Denis Pleyel", "Aéroport d'Orly"]),
}

MOCK_STATIONS = [
    ("Châtelet", 48.8584, 2.3470, ["1", "4", "7", "11", "14"]),
    ("Les Halles", 48.8625, 2.3462, ["4"]),
    ("Hôtel de Ville", 48.8573, 2.3520, ["1", "11"]),
    ("Louvre-Rivoli", 48.8608, 2.3409, ["1"]),
    ("Palais Royal-Musée du Louvre", 48.8624, 2.3363, ["1", "7"]),
    ("Tuileries", 48.8645, 2.3297, ["1"]),
    ("Concorde", 48.8656, 2.3212, ["1", "8", "12"]),
    ("Franklin D. Roosevelt", 48.8689, 2.3098, ["1", "9"]),
    ("Charles de Gaulle-Étoile", 48.8738, 2.2950, ["1", "2", "6"]),
    ("Saint-Paul", 48.8552, 2.3608, ["1"]),
    ("Bastille", 48.8531, 2.3691, ["1", "5", "8"]),
    ("Gare de Lyon", 48.8443, 2.3730, ["1", "14"]),
    ("Nation", 48.8483, 2.3958, ["1", "2", "6", "9"]),
    ("République", 48.8674, 2.3636, ["3", "5", "8", "9", "11"]),
    ("Gare du Nord", 48.8809, 2.3553, ["4", "5"]),
    ("Gare de l'Est", 48.8761, 2.3582, ["4", "5", "7"]),
    ("Opéra", 48.8710, 2.3315, ["3", "7", "8"]),
    ("Saint-Lazare", 48.8754, 2.3254, ["3", "12", "13", "14"]),
    ("Montparnasse-Bienvenüe", 48.8421, 2.3211, ["4", "6", "12", "13"]),
    ("Odéon", 48.8520, 2.3387, ["4", "10"]),
    ("Saint-Michel", 48.8535, 2.3440, ["4"]),
    ("Cité", 48.8550, 2.3470, ["4"]),
    ("Arts et Métiers", 48.8653, 2.3561, ["3", "11"]),
    ("Rambuteau", 48.8611, 2.3532, ["11"]),
    ("Étienne Marcel", 48.8637, 2.3488, ["4"]),
    ("Sentier", 48.8674, 2.3473, ["3"]),
    ("Pigalle", 48.8821, 2.3373, ["2", "12"]),
    ("Belleville", 48.8723, 2.3767, ["2", "11"]),
    ("La Défense", 48.8919, 2.2380, ["1"]),
    ("Bercy", 48.8401, 2.3794, ["6", "14"]),
    ("Place d'Italie", 48.8310, 2.3555, ["5", "6", "7"]),
    ("Invalides", 48.8610, 2.3146, ["8", "13"]),
]


# RER et bus de démonstration (utilisés sans clé PRIM)
MOCK_LINES.update({
    "A": ("#E2231A", "#FFFFFF", ["Marne-la-Vallée Chessy", "Cergy le Haut", "Poissy", "Boissy-Saint-Léger"]),
    "B": ("#5291CE", "#FFFFFF", ["Aéroport Charles de Gaulle 2", "Saint-Rémy-lès-Chevreuse", "Mitry-Claye", "Robinson"]),
    "C": ("#FFCE00", "#111111", ["Versailles Château Rive Gauche", "Pontoise", "Massy-Palaiseau", "Juvisy"]),
    "D": ("#00814F", "#FFFFFF", ["Creil", "Melun", "Malesherbes", "Villiers-le-Bel"]),
    "E": ("#BD76A1", "#FFFFFF", ["Haussmann Saint-Lazare", "Chelles-Gournay", "Tournan", "Villiers-sur-Marne"]),
    "21": ("#2E7D32", "#FFFFFF", ["Gare Saint-Lazare", "Stade Charléty"]),
    "38": ("#2E7D32", "#FFFFFF", ["Porte d'Orléans", "Gare du Nord"]),
    "69": ("#2E7D32", "#FFFFFF", ["Champ de Mars", "Gambetta"]),
    "72": ("#2E7D32", "#FFFFFF", ["Hôtel de Ville", "Parc de Saint-Cloud"]),
    "91": ("#2E7D32", "#FFFFFF", ["Gare Montparnasse", "Bastille"]),
    "96": ("#2E7D32", "#FFFFFF", ["Gare Montparnasse", "Porte des Lilas"]),
})
MOCK_MODE = {**{c: "rer" for c in "ABCDE"}, **{c: "bus" for c in ("21", "38", "69", "72", "91", "96")}, "J": "train", "L": "train", "H": "train", "N": "train"}
MOCK_LINES.update({
    "J": ("#CDCD00", "#111111", ["Paris Saint-Lazare", "Ermont-Eaubonne"]),
    "L": ("#7584BC", "#FFFFFF", ["Paris Saint-Lazare", "Versailles Rive Droite"]),
    "H": ("#8D5E2A", "#FFFFFF", ["Paris Nord", "Pontoise"]),
    "N": ("#00A092", "#FFFFFF", ["Paris Montparnasse", "Rambouillet"]),
})
MOCK_TRAIN_STATIONS = [
    ("Paris Saint-Lazare", 48.8766, 2.3252, ["J", "L"]),
    ("Paris Nord", 48.8809, 2.3553, ["H"]),
    ("Paris Montparnasse", 48.8410, 2.3203, ["N"]),
    ("Houilles-Carrières-sur-Seine", 48.9255, 2.1840, ["J", "L"]),
]

MOCK_LINES.update({
    "T1": ("#2E67B1", "#FFFFFF", ["Asnières-Quatre Routes", "Noisy-le-Sec"]),
    "T2": ("#C04191", "#FFFFFF", ["Pont de Bezons", "Porte de Versailles"]),
    "T3a": ("#F28E42", "#111111", ["Pont du Garigliano", "Porte de Vincennes"]),
    "T3b": ("#00A754", "#FFFFFF", ["Porte de Vincennes", "Porte Dauphine"]),
    "nice:T1": ("#D2001D", "#FFFFFF", ["Henri Sappia", "Hôpital Pasteur"]),
    "nice:T2": ("#0080C8", "#FFFFFF", ["Port Lympia", "CADAM"]),
    "nice:15": ("#7AB800", "#111111", ["Saint-Roch", "Valrose"]),
    "nancy:T1": ("#E4002B", "#FFFFFF", ["Essey Mouzimpré", "Vandœuvre CHU Brabois"]),
    "nancy:T4": ("#00A0DF", "#FFFFFF", ["Houdemont", "Laxou Champ-le-Bœuf"]),
    "lausanne:M2": ("#E3001B", "#FFFFFF", ["Croisettes", "Lausanne-Ouchy"]),
    "lausanne:M1": ("#00A0E2", "#FFFFFF", ["Lausanne-Flon", "Renens"]),
    "lausanne:9": ("#8A2D8D", "#FFFFFF", ["Prilly-Église", "Lutry-Corniche"]),
    "zest:1": ("#E5007D", "#FFFFFF", ["Menton Garavan", "Roquebrune Cap-Martin"]),
    "lyon:A": ("#E2001A", "#FFFFFF", ["Perrache", "Vaulx-en-Velin La Soie"]),
    "lyon:T1": ("#004494", "#FFFFFF", ["IUT-Feyssine", "Debourg"]),
    "marseille:M1": ("#0F4FA0", "#FFFFFF", ["La Rose", "La Fourragère"]),
    "marseille:T2": ("#E3001B", "#FFFFFF", ["Arenc Le Silo", "La Blancarde"]),
    "milan:M1": ("#E2001A", "#FFFFFF", ["Sesto 1° Maggio FS", "Rho Fiera"]),
    "milan:M3": ("#F9BE00", "#111111", ["Comasina", "San Donato"]),
})
MOCK_MODE.update({"T1": "tram", "T2": "tram", "T3a": "tram", "T3b": "tram", "nice:T1": "tram", "nice:T2": "tram",
                  "nice:15": "bus", "nancy:T1": "tram", "nancy:T4": "bus", "lausanne:M2": "metro", "lausanne:M1": "metro",
                  "lausanne:9": "bus", "zest:1": "bus", "lyon:A": "metro", "lyon:T1": "tram", "marseille:M1": "metro",
                  "marseille:T2": "tram", "milan:M1": "metro", "milan:M3": "metro"})
MOCK_TRAM_STOPS = [
    ("Porte de Versailles", 48.8327, 2.2878, ["T2", "T3a"]),
    ("Porte de Vincennes", 48.8469, 2.4107, ["T3a", "T3b"]),
    ("La Défense", 48.8919, 2.2380, ["T2"]),
    ("Saint-Denis Gare", 48.9357, 2.3436, ["T1"]),
]
MOCK_CITY = {
    "nice": [("Masséna", 43.6977, 7.2700, ["nice:T1"]), ("Jean Médecin", 43.7010, 7.2680, ["nice:T1", "nice:15"]),
             ("Garibaldi", 43.7012, 7.2804, ["nice:T1", "nice:T2"])],
    "nancy": [("Point Central", 48.6921, 6.1803, ["nancy:T1", "nancy:T4"]), ("Gare", 48.6897, 6.1747, ["nancy:T1"]),
              ("Saint-Georges", 48.6940, 6.1880, ["nancy:T1"])],
    "zest": [("Gare de Menton", 43.7745, 7.4930, ["zest:1"]), ("Casino", 43.7755, 7.5040, ["zest:1"])],
    "lyon": [("Bellecour", 45.7578, 4.8320, ["lyon:A"]), ("Hôtel de Ville - Louis Pradel", 45.7676, 4.8363, ["lyon:A"]),
             ("Part-Dieu - Villette", 45.7609, 4.8597, ["lyon:T1"])],
    "marseille": [("Vieux-Port", 43.2951, 5.3744, ["marseille:M1"]), ("Saint-Charles", 43.3025, 5.3807, ["marseille:M1"]),
                  ("Noailles", 43.2964, 5.3812, ["marseille:M1", "marseille:T2"])],
    "milan": [("Duomo", 45.4641, 9.1897, ["milan:M1", "milan:M3"]), ("Cadorna", 45.4683, 9.1757, ["milan:M1"]),
              ("Centrale", 45.4846, 9.2040, ["milan:M3"])],
    "lausanne": [("Lausanne-Flon", 46.5210, 6.6300, ["lausanne:M1", "lausanne:M2"]), ("Lausanne, gare", 46.5167, 6.6293, ["lausanne:M2"]),
                 ("Saint-François", 46.5196, 6.6347, ["lausanne:9"])],
}


def mock_nearby_city(net: str, lat: float, lon: float, mode: str) -> List[Station]:
    out = []
    for name, slat, slon, codes in MOCK_CITY.get(net, []):
        lines = [mock_line(c) for c in codes if MOCK_MODE.get(c, "metro") == mode]
        if lines:
            out.append(Station(id=f"mock:{net}:{norm(name)}", name=name, lat=slat, lon=slon,
                               distance_m=round(haversine_m(lat, lon, slat, slon)), lines=lines))
    return sorted(out, key=lambda s: s.distance_m)[:3]


MOCK_RER_STATIONS = [
    ("Châtelet-Les Halles", 48.8610, 2.3470, ["A", "B", "D"]),
    ("Gare de Lyon", 48.8443, 2.3730, ["A", "D"]),
    ("Gare du Nord", 48.8809, 2.3553, ["B", "D", "E"]),
    ("Auber", 48.8723, 2.3294, ["A"]),
    ("Nation", 48.8483, 2.3958, ["A"]),
    ("Charles de Gaulle-Étoile", 48.8738, 2.2950, ["A"]),
    ("Saint-Michel-Notre-Dame", 48.8535, 2.3440, ["B", "C"]),
    ("Gare d'Austerlitz", 48.8420, 2.3650, ["C"]),
    ("Magenta", 48.8826, 2.3606, ["E"]),
    ("Denfert-Rochereau", 48.8339, 2.3324, ["B"]),
]
MOCK_BUS_STOPS = [
    ("Hôtel de Ville", 48.8566, 2.3522, ["72", "69"]),
    ("Châtelet", 48.8584, 2.3470, ["21", "38", "72"]),
    ("Gare Saint-Lazare", 48.8754, 2.3254, ["21"]),
    ("Gare du Nord", 48.8809, 2.3553, ["38"]),
    ("Gare Montparnasse", 48.8421, 2.3211, ["91", "96"]),
    ("Bastille", 48.8531, 2.3691, ["69", "91"]),
    ("République", 48.8674, 2.3636, ["96"]),
    ("Saint-Michel", 48.8535, 2.3440, ["21", "38"]),
    ("Place d'Italie", 48.8310, 2.3555, ["21", "91"]),
    ("Gambetta", 48.8653, 2.3984, ["69", "96"]),
]


def mock_line(code: str) -> Line:
    c, t, _ = MOCK_LINES[code]
    return Line(id=f"mock:line:{code}", code=code.split(":")[-1], color=c, text_color=t, mode=MOCK_MODE.get(code, "metro"))


def mock_nearby(lat, lon, mode: str = "metro") -> List[Station]:
    source = {"metro": MOCK_STATIONS, "rer": MOCK_RER_STATIONS, "train": MOCK_TRAIN_STATIONS, "bus": MOCK_BUS_STOPS, "tram": MOCK_TRAM_STOPS}[mode]
    prefix = "mock:" if mode == "metro" else f"mock:{mode}:"
    out = []
    for name, slat, slon, lines in source:
        out.append(Station(id=f"{prefix}{norm(name)}", name=name, lat=slat, lon=slon,
                           distance_m=round(haversine_m(lat, lon, slat, slon)),
                           lines=[mock_line(c) for c in dict.fromkeys(lines)]))
    out.sort(key=lambda s: s.distance_m)
    return out[:3]


def mock_all_stations() -> List[Station]:
    """Toutes les stations de démonstration (métro, RER, bus, tram), pour la recherche sans clé PRIM."""
    out: dict[str, Station] = {}
    for mode, source in (("metro", MOCK_STATIONS), ("rer", MOCK_RER_STATIONS), ("train", MOCK_TRAIN_STATIONS), ("bus", MOCK_BUS_STOPS), ("tram", MOCK_TRAM_STOPS)):
        prefix = "mock:" if mode == "metro" else f"mock:{mode}:"
        for name, slat, slon, lines in source:
            sid = f"{prefix}{norm(name)}"
            out.setdefault(sid, Station(id=sid, name=name, lat=slat, lon=slon, lines=[mock_line(c) for c in dict.fromkeys(lines)]))
    return list(out.values())


def mock_departures(station_id: str, line_code: str, direction: Optional[str], now: datetime) -> List[dict]:
    termini = MOCK_LINES.get(line_code, ("", "", ["Terminus"]))[2]
    dirs = [direction] if direction else termini[:2]
    deps = []
    for d in dirs:
        seed = int(hashlib.md5(f"{station_id}{line_code}{d}".encode()).hexdigest(), 16)
        headway = mock_headway(MOCK_MODE.get(line_code, "metro"), seed)
        offset = seed % headway
        base = now.replace(second=0, microsecond=0)
        minute_of_day = base.hour * 60 + base.minute
        first = minute_of_day + ((offset - minute_of_day) % headway)
        for i in range(6):
            t = base + timedelta(minutes=first - minute_of_day + i * headway)
            deps.append({"time": t, "destination": d})
    deps.sort(key=lambda x: x["time"])
    return deps


# ---------------------------------------------------------------- PRIM
# Quotas PRIM par jour. V13 (7/12) : les vrais quotas de la clé sont lus dans les en-têtes des réponses de PRIM
# (x-ratelimit-limit-day, -second) : relevé du 7/12, passages 1 000 000/j et 100/s, Navitia 20 000/j et 10/s, info trafic
# 30 000/j et 5/s, requête globale 1 000/j. Les variables PRIM_QUOTA_* ne servent plus qu'avant la première réponse
# (après un redémarrage) ; on garde 10 % de marge sur le quota lu, et on vise 80 % de la limite par seconde.
PRIM_FAMILIES = ("passages", "navitia", "trafic", "global")
PRIM_QUOTAS = {"passages": int(os.environ.get("PRIM_QUOTA_PASSAGES", "1000")),
               "navitia": int(os.environ.get("PRIM_QUOTA_NAVITIA", "1000")),
               # V13 : l'info trafic (Messages Info Trafic) a son propre quota chez PRIM ; avant, comptée avec Navitia
               "trafic": int(os.environ.get("PRIM_QUOTA_TRAFIC", "1000")),
               # V11 suite (point 15) : la requête globale (toutes les lignes d'un coup), pour les rames en direct
               "global": int(os.environ.get("PRIM_QUOTA_GLOBAL", "1000"))}
PRIM_PER_SECOND = {"passages": 100, "navitia": 10, "trafic": 5, "global": 2}  # avant la première réponse de PRIM
_prim_limits: dict[str, dict] = {f: {} for f in PRIM_FAMILIES}  # lu chez PRIM : {"day", "sec", "left", "at"}
_prim_usage: dict = {"day": None, **{f: 0 for f in PRIM_FAMILIES}}
_prim_active: dict[str, dict[str, float]] = {f: {} for f in PRIM_FAMILIES}
# Dernier appel à PRIM : réussi ou non, et pourquoi (affiché dans l'appli : « Horaires en temps réel »)
_prim_last: dict = {"ok": None, "at": None, "status": None, "error": None}


def prim_quota(fam: str) -> int:
    """Le quota du jour qu'on s'accorde : 90 % de celui que PRIM annonce pour cette clé, sinon la variable."""
    day = _prim_limits[fam].get("day")
    return int(day * 0.9) if day else PRIM_QUOTAS[fam]


def _prim_learn(fam: str, headers) -> None:
    """Les en-têtes de PRIM : quota du jour, limite par seconde et ce qu'il reste ; le compteur du jour suit celui de
    PRIM (qui compte aussi les appels faits ailleurs avec la même clé, et ne se perd pas au redémarrage)."""
    def num(name):
        try:
            return int(headers.get(name))
        except (TypeError, ValueError):
            return None
    day, sec, left = num("x-ratelimit-limit-day"), num("x-ratelimit-limit-second"), num("x-ratelimit-remaining-day")
    lim = _prim_limits[fam]
    if day:
        lim["day"] = day
    if sec:
        lim["sec"] = sec
    if day and left is not None:
        lim.update(left=left, at=time.time())
        _prim_usage[fam] = max(_prim_usage[fam], day - left)


_PRIM_NEXT: dict[str, float] = {}


def _prim_slot(fam: str) -> float:
    """V13 : la cadence par seconde de PRIM (80 % de sa limite) — le moment où cet appel peut partir. Sans attente
    quand c'est calme ; quand beaucoup de monde demande en même temps, les appels s'étalent au lieu de prendre des 429."""
    rate = (_prim_limits[fam].get("sec") or PRIM_PER_SECOND[fam]) * 0.8
    gap = 1.0 / max(0.5, rate)
    now = time.monotonic()
    at = max(now, _PRIM_NEXT.get(fam, 0.0))
    _PRIM_NEXT[fam] = at + gap
    return at - now


def note_prim(ok: bool, status: Optional[int] = None, error: Optional[str] = None) -> None:
    _prim_last.update(ok=ok, at=datetime.now(PARIS).isoformat(), status=status, error=error)


def prim_family(path: str) -> str:
    if path.startswith("/estimated-timetable"):
        return "global"
    if path.startswith("/stop-monitoring"):
        return "passages"
    if path.startswith("/v2/navitia/line_reports"):  # l'API « Messages Info Trafic » (30 000/j) ; vérifié le 7/12
        return "trafic"
    return "navitia"


async def prim_usage_today() -> str:
    """Compteurs du jour, relus dans la base au changement de jour (ils survivent ainsi à un redémarrage du serveur)."""
    day = datetime.now(PARIS).date().isoformat()
    if _prim_usage["day"] != day:
        _prim_usage.update(day=day, **{f: 0 for f in PRIM_FAMILIES})
        try:
            for fam in PRIM_FAMILIES:
                doc = await db.prim_usage.find_one({"_id": f"{day}:{fam}"})
                if doc:
                    _prim_usage[fam] = int(doc.get("n", 0))
        except Exception as e:
            logger.warning("prim usage read failed: %s", e)
    return day


def seconds_left_today() -> float:
    now = datetime.now(PARIS)
    midnight = (now + timedelta(days=1)).replace(hour=0, minute=0, second=0, microsecond=0)
    return max(60.0, (midnight - now).total_seconds())


async def prim_ttl(family: str, key: str, floor: int) -> Optional[int]:
    """Durée de cache de cette donnée, allongée si besoin pour tenir le quota du jour. None = quota épuisé."""
    await prim_usage_today()
    now = time.time()
    active = _prim_active[family]
    active[key] = now
    for k, t in list(active.items()):  # données demandées dans la dernière heure
        if now - t > 3600:
            del active[k]
    return quota_interval(prim_quota(family), _prim_usage[family], seconds_left_today(), len(active), floor=floor)


_prim_client: Optional[httpx.AsyncClient] = None


def _prim_http() -> httpx.AsyncClient:
    """V10 (vitesse) : une seule connexion gardée ouverte avec PRIM (avant : une nouvelle à chaque question, avec sa
    poignée de main TLS)."""
    global _prim_client
    if _prim_client is None or _prim_client.is_closed:
        _prim_client = httpx.AsyncClient(timeout=10, limits=httpx.Limits(max_connections=20, max_keepalive_connections=10))
    return _prim_client


async def _count_prim(day: str, fam: str) -> None:
    try:
        await db.prim_usage.update_one({"_id": f"{day}:{fam}"}, {"$inc": {"n": 1}}, upsert=True)
    except Exception as e:  # noqa: BLE001
        logger.warning("prim usage write failed: %s", e)


# V11 (D05) : les appels à PRIM comptés par fonction (prim_departures, prim_station_lines…), pour savoir ce qui
# consomme le quota et le montrer à PRIM avec une demande de hausse ; et une seule question à la fois pour une même
# donnée : si dix téléphones demandent le même arrêt au même instant, PRIM n'est appelé qu'une fois.
_prim_by_fn: dict = {"day": None, "n": {}}
_prim_inflight: dict[str, asyncio.Future] = {}


def _note_prim_fn(day: str) -> None:
    try:
        fn = sys._getframe(3).f_code.co_name  # _note_prim_fn ← _prim_get ← prim_get ← la fonction qui demande
    except Exception:  # noqa: BLE001
        fn = "?"
    if _prim_by_fn["day"] != day:
        _prim_by_fn.update(day=day, n={})
    _prim_by_fn["n"][fn] = _prim_by_fn["n"].get(fn, 0) + 1


async def prim_get(path: str, params: Optional[dict] = None, timeout: float = 10) -> dict:
    key = path + "?" + "&".join(f"{k}={params[k]}" for k in sorted(params or {}))
    if (fut := _prim_inflight.get(key)) is not None:
        return await asyncio.shield(fut)
    fut = asyncio.get_running_loop().create_future()
    _prim_inflight[key] = fut
    try:
        res = await _prim_get(path, params, timeout)
        fut.set_result(res)
        return res
    except Exception as e:
        fut.set_exception(e)
        fut.exception()  # (lue : pas d'avertissement « exception jamais récupérée » quand personne n'attendait)
        raise
    finally:
        _prim_inflight.pop(key, None)


_PRIM_GATES: dict = {}


def _prim_gate(fam: str) -> asyncio.Semaphore:
    """V12 : au plus 4 appels PRIM en même temps par famille (passages, navitia, global)."""
    g = _PRIM_GATES.get(fam)
    if g is None:
        g = _PRIM_GATES[fam] = asyncio.Semaphore(4)
    return g


async def _prim_get(path: str, params: Optional[dict] = None, timeout: float = 10) -> dict:
    fam = prim_family(path)
    day = await prim_usage_today()
    _note_prim_fn(day)
    _prim_usage[fam] += 1
    if _prim_usage[fam] == int(prim_quota(fam) * 0.9):
        logger.warning("PRIM %s : 90 %% du quota du jour utilisé", fam)
    # V10 (vitesse) : le compteur du quota s'écrit à côté, sans faire attendre la réponse
    asyncio.create_task(_count_prim(day, fam))
    # V12 (bug B1, « Directions indisponibles » à Rome) : PRIM limite aussi le nombre d'appels par seconde (429 au milieu
    # de réponses 200, relevé du 6/12) — la recherche d'une station en lance des dizaines d'un coup (les bus de chaque
    # arrêt voisin), et l'appel des directions qui suit tombait dans le lot. Au plus 4 appels à la fois par famille, et un
    # 429 est réessayé trois fois en s'écartant (0,6 s, 1,2 s, 2,4 s) avant d'être une vraie erreur.
    r = None
    for attempt in range(4):
        if (wait := _prim_slot(fam)) > 0:
            await asyncio.sleep(wait)
        async with _prim_gate(fam):
            try:
                r = await _prim_http().get(f"{PRIM_BASE}{path}", params=params, timeout=timeout,
                                           headers={"apikey": prim_key(), "Accept": "application/json"})
            except Exception as e:
                note_prim(False, None, "PRIM injoignable")
                raise
        _prim_learn(fam, r.headers)
        if r.status_code != 429 or attempt == 3:
            break
        await asyncio.sleep(0.6 * (2 ** attempt) + random.random() * 0.3)
    if r.status_code in (401, 403):
        note_prim(False, r.status_code, "Clé refusée par PRIM")
    elif r.status_code == 429:
        note_prim(False, r.status_code, "Quota PRIM du jour atteint")
    elif r.status_code >= 400:
        note_prim(False, r.status_code, f"Erreur PRIM {r.status_code}")
    else:
        note_prim(True, r.status_code)
    r.raise_for_status()
    if path.startswith("/estimated-timetable"):  # (plusieurs Mo) : lu à côté, sans bloquer les autres requêtes
        return await asyncio.to_thread(json.loads, r.content)
    return r.json()


async def prim_station_lines(stop_area_id: str, mode: str = "metro", loose: bool = False) -> List[Line]:
    """Lignes d'un arrêt pour un mode. `loose` : sans filtre de mode physique (repli RER, on garde A à E)."""
    key = f"lines:{mode}:{int(loose)}:{stop_area_id}"
    if (c := cache_get(key)) is not None:
        return c
    params = {"count": 60, "depth": 1}
    if not loose:
        params["filter"] = MODE_META[mode]["filter"]
    data = await prim_get(f"/v2/navitia/stop_areas/{stop_area_id}/lines", params)
    # chaque ligne garde son vrai mode (mode physique + numéro) : une ligne J ne va pas dans l'onglet RER, un tram
    # qui a aussi des bus de remplacement reste un tram
    lines = [x for x in (navitia_line(l, mode) for l in data.get("lines", [])) if x and x.mode == mode]
    lines.sort(key=lambda l: (len(l.code), l.code))
    cache_set(key, lines, 86400)
    return lines


def idf_index_lines(stop_area_id: str, mode: str) -> List[Line]:
    """V10 (vitesse) : les lignes d'un arrêt d'Île-de-France d'après l'index local d'IDFM (le même que la carte), pour
    ne pas demander à PRIM arrêt par arrêt. « stop_area:IDFM:71264 » → « IDFM:71264 ». Vide si l'index ne le connaît pas."""
    ix = stop_index("idf")
    if not ix or not stop_area_id.startswith("stop_area:"):
        return []
    out = []
    for x in ix.station_lines(stop_area_id.split(":", 1)[1]):
        code = x["code"][1:] if x["mode"] == "metro" and re.fullmatch(r"M\d+b?", x["code"]) else x["code"]
        m = repair_mode(code, x["mode"])
        if m == mode:
            out.append(Line(id=f"line:{x['id']}", code=code[:6], color=hex_color(x.get("color"), "#000000"),
                            text_color=hex_color(x.get("text_color"), "#FFFFFF"), mode=m))
    return sorted(out, key=lambda l: (len(l.code), l.code))


async def _stations_from_places(data: dict, lat, lon, mode: str, loose: bool = False) -> List[Station]:
    out: List[Station] = []
    places = [p for p in data.get("places_nearby", []) if p.get("stop_area")][: 12 if mode in ("bus", "tram") else 8]

    # V10 (vitesse) : avant, une question à PRIM par arrêt, l'une après l'autre (jusqu'à 6 s au premier réglage).
    # D'abord l'index local ; sinon PRIM, pour tous les arrêts en même temps.
    async def lines_of(sa_id: str) -> List[Line]:
        return idf_index_lines(sa_id, mode) or await prim_station_lines(sa_id, mode, loose)

    found = await asyncio.gather(*[lines_of(p["stop_area"]["id"]) for p in places], return_exceptions=True)
    for p, lines in zip(places, found):
        sa = p["stop_area"]
        slat, slon = float(sa["coord"]["lat"]), float(sa["coord"]["lon"])
        if isinstance(lines, Exception) or not lines:
            continue
        out.append(Station(id=sa["id"], name=sa.get("name", p.get("name")), lat=slat, lon=slon,
                           distance_m=round(haversine_m(lat, lon, slat, slon)), lines=lines))
        if len(out) == (5 if mode in ("bus", "tram") else 3):  # tous les bus et trams autour, pas seulement 3 arrêts
            break
    out.sort(key=lambda s: s.distance_m)
    return out


async def prim_nearby(lat, lon, mode: str = "metro") -> List[Station]:
    meta = MODE_META[mode]
    params = {"type[]": "stop_area", "filter": meta["filter"], "distance": meta["radius"],
              "count": 25 if mode in ("bus", "tram") else 10, "depth": 1}
    out = await _stations_from_places(await prim_get(f"/v2/navitia/coord/{lon};{lat}/places_nearby", params), lat, lon, mode)
    if not out and mode == "rer":
        # Repli : l'id du mode physique RER n'est pas reconnu → on cherche tous les arrêts et on garde les lignes A à E
        loose = {k: v for k, v in params.items() if k != "filter"}
        loose["count"] = 25
        out = await _stations_from_places(await prim_get(f"/v2/navitia/coord/{lon};{lat}/places_nearby", loose),
                                          lat, lon, mode, loose=True)
    return out


async def prim_directions(station_id: str, line_id: str) -> List[str]:
    data = await prim_get(f"/v2/navitia/stop_areas/{station_id}/lines/{line_id}/routes", {"depth": 1})
    names = []
    for r in data.get("routes", []):
        d = r.get("direction", {})
        n = (d.get("stop_area") or {}).get("name") or d.get("name") or r.get("name")
        n = re.sub(r"\s*\(.*?\)\s*$", "", n or "").strip()
        if n and not any(norm(n) == norm(x) for x in names):
            names.append(n)
    return names


def parse_iso(s: str) -> datetime:
    return datetime.fromisoformat(s.replace("Z", "+00:00")).astimezone(PARIS)


async def prim_departures(station_id: str, line_id: str) -> List[dict]:
    key = f"deps:{station_id}:{line_id}"
    if (c := cache_get(key)) is not None:
        return c
    ttl = await prim_ttl("passages", key, 30)
    if ttl is None:  # quota du jour atteint : derniers horaires connus (les passages déjà partis sont filtrés ensuite)
        return cache_get(key, stale=True) or []
    deps: List[dict] = []
    errors = 0
    sa_num = station_id.split(":")[-1]
    line_num = line_id.split(":")[-1]
    try:
        try:
            data = await prim_get("/stop-monitoring", {"MonitoringRef": f"STIF:StopArea:SP:{sa_num}:",
                                                       "LineRef": f"STIF:Line::{line_num}:"})
        except httpx.HTTPStatusError as e:
            # V11 suite n°2 : PRIM refuse parfois le couple arrêt + ligne (« 400 Bad Request », vu 11 fois en 48 h, dont le
            # funiculaire) : on redemande l'arrêt seul, la ligne est triée ici (plus bas)
            if e.response is None or e.response.status_code != 400:
                raise
            data = await prim_get("/stop-monitoring", {"MonitoringRef": f"STIF:StopArea:SP:{sa_num}:"})
        deliveries = data.get("Siri", {}).get("ServiceDelivery", {}).get("StopMonitoringDelivery", [])
        for dl in deliveries:
            for v in dl.get("MonitoredStopVisit", []):
                mvj = v.get("MonitoredVehicleJourney", {})
                if line_num not in (mvj.get("LineRef", {}) or {}).get("value", line_num):
                    continue
                call = mvj.get("MonitoredCall", {})
                t = call.get("ExpectedDepartureTime") or call.get("ExpectedArrivalTime") or call.get("AimedDepartureTime")
                if not t:
                    continue
                dest = ""
                for k in ("DestinationName", "DirectionName"):
                    vals = mvj.get(k) or []
                    if vals:
                        dest = vals[0].get("value", "")
                        break
                if not dest and call.get("DestinationDisplay"):
                    dest = call["DestinationDisplay"][0].get("value", "")
                aimed = call.get("AimedDepartureTime") or call.get("AimedArrivalTime")
                deps.append({"time": parse_iso(t), "destination": dest,
                             "realtime": bool(call.get("ExpectedDepartureTime") or call.get("ExpectedArrivalTime")),
                             "aimed": parse_iso(aimed) if aimed else None})  # 10.0 : l'heure prévue (prévision du retard)
    except Exception as e:
        errors += 1
        logger.warning("stop-monitoring failed: %s", e)
    if not deps and await prim_ttl("navitia", key, 30) is not None:
        try:
            data = await prim_get(f"/v2/navitia/stop_areas/{station_id}/lines/{line_id}/departures",
                                  {"count": 12, "data_freshness": "realtime", "depth": 0})
            for d in data.get("departures", []):
                t = d["stop_date_time"]["departure_date_time"]
                dt = datetime.strptime(t, "%Y%m%dT%H%M%S").replace(tzinfo=PARIS)
                deps.append({"time": dt, "destination": d.get("display_informations", {}).get("direction", ""),
                             "realtime": d["stop_date_time"].get("data_freshness") == "realtime"})
        except Exception as e:
            errors += 1
            logger.warning("navitia departures failed: %s", e)
    if not deps and (old := cache_get(key, stale=True)):  # erreur ou quota : on garde les derniers horaires connus
        return old
    if not deps and errors:
        raise RuntimeError("PRIM injoignable ou jeton refusé")  # l'appelant passe en démo, signalé comme tel
    deps.sort(key=lambda x: x["time"])
    cache_set(key, deps, ttl)
    note_punctuality(station_id, line_id, deps)
    return deps


def note_punctuality(station_id: str, line_id: str, deps: List[dict]):
    """V13 (point 32) : ce que cette lecture apprend de la ponctualité de la ligne, noté sans attendre (reliability.py)."""
    try:
        now = datetime.now(PARIS)
        obs = reliability.observe(deps, now)
        if not obs:
            return
        _id, ops = reliability.update_ops(reliability.short_id(station_id), reliability.short_id(line_id), now, obs)

        async def _w():
            try:
                await db.punctuality.update_one({"_id": _id}, ops, upsert=True)
            except Exception as e:  # noqa: BLE001
                logger.debug("punctuality write failed: %s", e)
        asyncio.get_running_loop().create_task(_w())
    except Exception as e:  # noqa: BLE001
        logger.debug("punctuality skipped: %s", e)


# ---------------------------------------------------------------- autres réseaux : Nancy, Nice, Menton, Lyon, Marseille, Milan, Suisse
# Île-de-France : PRIM. Les réseaux de networks.json : données ouvertes GTFS (horaires prévus) + GTFS-RT (temps réel)
# quand le réseau le publie, sans clé. Lausanne (tl) et toute la Suisse : transport.opendata.ch (sans clé).
OPEN_NETWORKS = {k: v for k, v in json.loads((ROOT_DIR / "networks.json").read_text(encoding="utf-8")).items() if not k.startswith("_")}
NETWORKS = {
    "idf": {"label": "Île-de-France", "center": (48.857, 2.352), "radius_km": 70},
    **{k: {**v, "provider": "gtfs", "center": tuple(v["center"])} for k, v in OPEN_NETWORKS.items()},
    "lausanne": {"label": "Lausanne · tl", "center": (46.520, 6.633), "radius_km": 25, "provider": "ch"},
}
# 10.0 : toute la France — les autres réseaux du point d'accès national (backend/networks_auto.json, refait chaque semaine
# par GitHub avec leur centre, leur rayon et leur région : tools/build_france.py). Seulement ceux qui ont leur index.
_AUTO_FILE = ROOT_DIR / "networks_auto.json"
AUTO_NETWORKS = {k: v for k, v in (json.loads(_AUTO_FILE.read_text(encoding="utf-8")) if _AUTO_FILE.exists() else {}).items()
                 if v.get("center") and (ROOT_DIR / "data" / "stops" / f"{k}.json.gz").exists() and k not in NETWORKS}
NETWORKS.update({k: {**{f: x for f, x in v.items() if f != "cells"}, "provider": "gtfs", "center": tuple(v["center"])}
                 for k, v in AUTO_NETWORKS.items()})
_AUTO_CELLS = {k: {tuple(c) for c in v["cells"]} for k, v in AUTO_NETWORKS.items() if v.get("cells")}
# V10, point 21 : les régions qui publient un flux SIRI commun à tous leurs réseaux (sondé par tools/probe_siri.py) ; un
# réseau de toute la France sans flux à lui le lit (arrêts retrouvés par nom et position)
for _k, _v in AUTO_NETWORKS.items():
    if not _v.get("rt") and not _v.get("siri") and (_s := SIRI_BY_REGION.get(str(_v.get("region") or ""))):
        NETWORKS[_k]["siri"] = dict(_s)
# V10 : là où chaque réseau a VRAIMENT des arrêts (data/geo.json, d'après son index : tools/build_geo.py). Le rayon écrit à
# la main oubliait les lignes loin du centre (Zest : la Roya, de Sospel à Tende, à 35 km de Menton ; Nice : l'arrière-pays).
# Le rayon s'élargit jusqu'à l'arrêt le plus loin, et les cases gardent le réseau là où il passe.
_GEO_FILE = ROOT_DIR / "data" / "geo.json"
_GEO = json.loads(_GEO_FILE.read_text(encoding="utf-8")) if _GEO_FILE.exists() else {}
for _k, _g in _GEO.items():
    if _k in NETWORKS and _k != "idf" and _g.get("cells"):
        NETWORKS[_k]["radius_km"] = max(float(NETWORKS[_k].get("radius_km") or 0), float(_g.get("far_km") or 0) + 3)
        _AUTO_CELLS[_k] = {tuple(c) for c in _g["cells"]}
# la page Temps réel suit les réseaux choisis un à un (networks.json) ; ceux du point d'accès sont résumés par région
# sur la page Couverture
LISTED_NETWORKS = {k: v for k, v in NETWORKS.items() if not v.get("auto")}
NAVITIA_BASE = "https://api.navitia.io/v1"
CH_BASE = "https://transport.opendata.ch/v1"


def networks_at(lat: float, lon: float) -> list[str]:
    """Les réseaux qui couvrent un point, du plus proche au plus loin (« idf » si aucun)."""
    # 10.0 : en Île-de-France, PRIM d'abord (il couvre tout), même si un réseau voisin a son centre plus près
    # 10.0 : un réseau du point d'accès national n'est proposé que là où il a des arrêts (ses cases), pas dans tout son
    # rayon : un réseau de ferries Marseille–Ajaccio–Tunis ne s'invite pas à Mende
    # V10 : d'abord les réseaux qui ont des arrêts dans la case même du point (un village de la Roya : Zest avant Nice,
    # dont le centre est plus loin mais dont le rayon déborde), puis du centre le plus proche au plus loin
    here = (int(lat // 0.25), int(lon // 0.25))
    found = sorted((k != "idf", k in _AUTO_CELLS and here not in _AUTO_CELLS[k], haversine_m(lat, lon, *n["center"]) / 1000, k)
                   for k, n in NETWORKS.items()
                   if haversine_m(lat, lon, *n["center"]) / 1000 <= n["radius_km"] and (k not in _AUTO_CELLS or in_cells(lat, lon, _AUTO_CELLS[k])))
    return [k for *_, k in found] or ["idf"]


def network_at(lat: float, lon: float) -> str:
    return networks_at(lat, lon)[0]


# ---------------------------------------------------------------- index des stations (backend/data/stops, fait par GitHub)
# 10.0 : plusieurs centaines de réseaux : on garde en mémoire les 80 index servis le plus récemment
_INDEX: "OrderedDict[str, Any]" = OrderedDict()
INDEX_KEEP = 80


def stop_index(net: str):
    """Les stations du réseau, leurs lignes et leurs sens, sans les horaires (None si l'index n'existe pas encore)."""
    if net in _INDEX:
        _INDEX.move_to_end(net)
    else:
        import gzip
        from gtfs import StopIndex
        f = ROOT_DIR / "data" / "stops" / f"{net}.json.gz"
        try:
            _INDEX[net] = StopIndex(json.loads(gzip.decompress(f.read_bytes()))) if f.exists() else None
        except Exception as e:  # noqa: BLE001
            logger.warning("index %s illisible : %s", net, e)
            _INDEX[net] = None
        while len(_INDEX) > INDEX_KEEP:
            _INDEX.popitem(last=False)
    return _INDEX[net]


async def gtfs_lookup(net: str):
    """Pour chercher, trouver des arrêts proches, les lignes et les sens d'une station : l'index s'il existe, sinon le
    réseau entier (chargé à la demande)."""
    return stop_index(net) or await gtfs_net(net)


# ---------------------------------------------------------------- GTFS : chargé à la demande, gardé un jour
# Les gros réseaux (« subset » : Lyon, Milan) ne gardent que les stations demandées ; une station nouvelle relance la
# lecture (une minute environ) pendant que l'ancienne version continue de servir.
_GTFS: "OrderedDict[str, tuple[float, Any]]" = OrderedDict()
# 10.0 : avec toute la France (plusieurs centaines de réseaux), on ne garde en mémoire que les horaires des réseaux
# servis le plus récemment ; les autres sont relus depuis le disque (GTFS_DIR) à la demande
# V14 (PERF-02, 21/12 : Laval et La Brigue à 2,5 s à chaque fiche, relus du disque faute de place) : 40 réseaux gardés ;
# les gros (Lyon, Marseille…) sont épinglés à part, les autres sont petits (quelques Mo chacun)
GTFS_KEEP = int(os.environ.get("GTFS_KEEP") or 40)


# V14 (lot 1, MAP-03, mesuré sur le serveur le 20/12) : la fiche d'une station de Toulouse ou de Bordeaux disait « en
# chargement » 8 s puis encore une minute après : le réseau de la ville n'était pas en mémoire (oublié pour un autre, ou
# jamais lu depuis le démarrage) et sa lecture prend plus d'une minute. Les grandes villes de province (métro ou tram)
# sont maintenant lues dès le démarrage, une à une, et ne sont plus jamais oubliées.
GTFS_PINNED = [n for n in (os.environ.get("GTFS_PINNED") or "lyon marseille lille toulouse bordeaux nantes strasbourg rennes montpellier").split()]


def _gtfs_keep(net: str, entry: tuple[float, Any]):
    _GTFS[net] = entry
    _GTFS.move_to_end(net)
    while len(_GTFS) > GTFS_KEEP:
        old = next((k for k in _GTFS if k not in GTFS_PINNED and k != sncf_net()), None)  # V14 : les trains restent
        if old is None:
            break
        _GTFS.pop(old)


# V14 (STAB-03 · MAP-05) : les réseaux demandés dans les dernières 24 h sont notés en base (une fois par heure au plus
# et par réseau) ; après une relance du serveur, ils sont relus d'avance comme les réseaux épinglés, l'un après l'autre,
# pour que la première fiche d'une ville déjà servie la veille ne dise plus « en chargement ».
_GTFS_SEEN: dict[str, float] = {}


def gtfs_mark_used(net: str) -> None:
    now = time.time()
    if now - _GTFS_SEEN.get(net, 0) < 3600:
        return
    _GTFS_SEEN[net] = now

    async def save():
        try:
            await db.gtfs_recent.update_one({"_id": net}, {"$set": {"at": now}}, upsert=True)
        except Exception as e:  # noqa: BLE001
            logger.warning("GTFS %s : usage non noté (%s)", net, e)
    try:
        asyncio.get_running_loop().create_task(save())
    except RuntimeError:
        pass


async def gtfs_recent_nets(within_s: float = 86400) -> list[str]:
    """Les réseaux GTFS demandés depuis `within_s` secondes, du plus récent au plus ancien (hors épinglés)."""
    try:
        rows = await db.gtfs_recent.find({"at": {"$gte": time.time() - within_s}}).sort("at", -1).to_list(200)
    except Exception as e:  # noqa: BLE001
        logger.warning("GTFS : liste des réseaux récents illisible (%s)", e)
        return []
    out = [r["_id"] for r in rows if r.get("_id") in NETWORKS and r["_id"] not in GTFS_PINNED and NETWORKS[r["_id"]].get("provider") == "gtfs"]
    return out[: max(0, GTFS_KEEP - len(GTFS_PINNED))]  # jamais plus que ce que la mémoire garde


async def gtfs_pin_warm():
    """Au démarrage : les réseaux épinglés, puis ceux servis dans les dernières 24 h, lus une fois, l'un après l'autre
    (sans gêner les réponses)."""
    await asyncio.sleep(40)
    # V14 (TRAIN-01, 21/12 : « 10 s c'est trop long, 0,5 s max ») : d'abord les trains de toute la France (le fichier
    # SNCF national est petit : 5 Mo), toutes ses gares d'un coup, gardés en mémoire comme les grandes villes ; la fiche
    # d'une gare répond alors tout de suite, sans « en chargement »
    sn = sncf_net()
    ix = stop_index(sn) if sn else None
    if ix:
        try:
            t0 = time.time()
            gares = {k for k in ix.stations if any(x.get("mode") == "train" for x in ix.station_lines(k))}
            await gtfs_net(sn, wait=600, need=gares)
            logger.info("SNCF prêt d'avance : %d gares (%.0f s)", len(gares), time.time() - t0)
        except Exception as e:  # noqa: BLE001
            logger.warning("SNCF d'avance : %s", e)
    for net in GTFS_PINNED + await gtfs_recent_nets():
        if NETWORKS.get(net, {}).get("provider") != "gtfs":
            continue
        try:
            t0 = time.time()
            await gtfs_net(net, wait=600)
            logger.info("GTFS %s prêt d'avance (%.0f s)", net, time.time() - t0)
        except Exception as e:  # noqa: BLE001
            logger.warning("GTFS %s d'avance : %s", net, e)


_GTFS_LOCKS: dict[str, asyncio.Lock] = {}
_GTFS_WANT: dict[str, set] = {}
UA = {"User-Agent": "QuaiDheure/5.0 (github.com/malododo/metro-V1)"}
GTFS_DIR = Path(os.environ.get("GTFS_CACHE_DIR") or "/tmp/quai_gtfs")


class GtfsLoading(RuntimeError):
    pass


_GTFS_TASKS: dict[str, asyncio.Task] = {}
GTFS_WAIT = 20  # secondes d'attente côté appli pendant le premier chargement (sinon « loading », l'appli redemande)


def _gtfs_start(net: str):
    if net not in _GTFS_TASKS or _GTFS_TASKS[net].done():
        _GTFS_TASKS[net] = asyncio.create_task(_gtfs_load(net))
    return _GTFS_TASKS[net]


async def gtfs_net(net: str, wait: float = 30, need: Optional[set] = None):
    """Le réseau en mémoire (téléchargé et lu au premier usage, puis chaque jour). Pendant le premier chargement
    (une trentaine de secondes sur un petit serveur), on attend au plus `wait` secondes, puis GtfsLoading.
    `need` : les stations dont il faut les horaires (gros réseaux)."""
    subset = bool(NETWORKS[net].get("subset"))
    if wait < 600:  # une vraie demande (pas la lecture d'avance du démarrage)
        gtfs_mark_used(net)
    if subset:
        want = await _gtfs_want(net)
        if need and not need <= want and not need <= _gtfs_heavy(net):
            # 16/12 (Malo : « attendre 5 secondes… ») : un arrêt pas encore chargé fait relire tout le réseau ; on prend
            # alors aussi tous les arrêts à moins de 400 m, pour que les voisins répondent ensuite tout de suite
            want |= need | _gtfs_around(net, need)
            await _gtfs_want_save(net)
    hit = _GTFS.get(net)
    if hit is not None:
        _GTFS.move_to_end(net)
    ok = hit is not None and (not subset or not need or need <= (hit[1].keep or set()))
    if ok and time.time() - hit[0] < 86400:
        return hit[1]
    if ok:  # un jour plus tard : rechargé en arrière-plan, l'ancien sert en attendant
        _gtfs_start(net)
        return hit[1]
    task = _gtfs_start(net)
    if wait <= 0:
        raise GtfsLoading(net)
    try:
        g = await asyncio.wait_for(asyncio.shield(task), wait)
    except asyncio.TimeoutError:
        raise GtfsLoading(net)
    if subset and need and not need <= (g.keep or set()):  # chargé avant que la station soit demandée : encore une fois
        _gtfs_start(net)
        raise GtfsLoading(net)
    return g


async def _gtfs_want(net: str) -> set:
    if net not in _GTFS_WANT:
        _GTFS_WANT[net] = set()
        try:
            doc = await db.gtfs_want.find_one({"_id": net})
            _GTFS_WANT[net] = set((doc or {}).get("stations") or [])
        except Exception:  # noqa: BLE001
            _quiet()  # V14 (STAB-01) : comptée, plus avalée sans trace
            pass
    return _GTFS_WANT[net]


def _gtfs_prewarm(lat: float, lon: float) -> None:
    """16/12 : la carte s'ouvre dans une ville de province : ses horaires se chargent déjà en arrière-plan, pour que la
    première station touchée réponde tout de suite."""
    try:
        for k in networks_at(lat, lon)[:1]:  # le réseau de la ville seulement (pas ceux de la région, très gros)
            if NETWORKS.get(k, {}).get("provider") == "gtfs" and k not in _GTFS:
                _gtfs_start(k)
    except Exception as e:  # noqa: BLE001
        logger.info("prewarm : %s", e)


HEAVY_KEEP = ("metro", "tram", "rer", "train")
_GTFS_HEAVY: dict = {}


def _gtfs_heavy(net: str) -> set:
    """16/12 : les stations de métro, tram et train d'un gros réseau (d'après son index) : toujours chargées, pour que la
    fiche d'une station touchée sur la carte réponde tout de suite, comme à Paris (avant : seulement les arrêts déjà
    demandés, et chaque nouvelle station faisait relire tout le réseau, de longues secondes)."""
    if net not in _GTFS_HEAVY:
        ix = stop_index(net)
        if not ix:
            return set()
        _GTFS_HEAVY[net] = {sid for sid in ix.stations if any(r["mode"] in HEAVY_KEEP for r in ix.station_lines(sid))}
    return _GTFS_HEAVY[net]


def _gtfs_around(net: str, sids: set, r_m: float = 400) -> set:
    """Les arrêts de l'index à moins de `r_m` mètres des arrêts donnés."""
    ix = stop_index(net)
    if not ix:
        return set()
    pts = [ix.station(s) for s in sids]
    pts = [p for p in pts if p]
    out = set()
    for k, st in ix.stations.items():
        if any(abs(st["lat"] - p["lat"]) < 0.005 and abs(st["lon"] - p["lon"]) < 0.007 and haversine_m(st["lat"], st["lon"], p["lat"], p["lon"]) <= r_m for p in pts):
            out.add(k)
    return out


async def _gtfs_want_save(net: str):
    try:
        await db.gtfs_want.update_one({"_id": net}, {"$set": {"stations": sorted(_GTFS_WANT[net])[-3000:]}}, upsert=True)
    except Exception:  # noqa: BLE001
        _quiet()  # V14 (STAB-01) : comptée, plus avalée sans trace
        pass


async def _gtfs_zip(net: str) -> Path:
    """Le fichier GTFS du réseau sur le disque (re-téléchargé s'il a plus d'un jour) : premier lien qui répond."""
    GTFS_DIR.mkdir(parents=True, exist_ok=True)
    f = GTFS_DIR / f"{net}.zip"
    if f.exists() and time.time() - f.stat().st_mtime < 86400 and f.stat().st_size > 1000:
        return f
    err: Optional[Exception] = None
    urls = NETWORKS[net]["static"]
    for u in [urls] if isinstance(urls, str) else urls:
        try:
            tmp = f.with_suffix(".part")
            async with httpx.AsyncClient(timeout=180, follow_redirects=True, headers=UA) as c:
                async with c.stream("GET", u) as r:
                    r.raise_for_status()
                    with open(tmp, "wb") as out:
                        async for chunk in r.aiter_bytes(1 << 20):
                            out.write(chunk)
            if tmp.stat().st_size < 1000:
                raise RuntimeError("fichier vide")
            tmp.replace(f)
            return f
        except Exception as e:  # noqa: BLE001
            err = e
            logger.warning("GTFS %s : %s injoignable (%s)", net, u.split("?")[0], e)
    if f.exists():  # l'ancien fichier plutôt que rien
        return f
    raise RuntimeError(f"GTFS {net} injoignable : {err}")


_gtfs_refused: dict[str, dict] = {}


def gtfs_suspect(new, old, subset: bool) -> Optional[str]:
    """V11 (D08) : ce qui cloche dans un nouveau fichier d'horaires, comparé à celui qui sert (None : il est bon)."""
    if not new.stations or not new.routes:
        return "aucune station ou aucune ligne"
    if not subset and old.stations and len(new.stations) < 0.5 * len(old.stations):
        return f"{len(new.stations)} stations au lieu de {len(old.stations)}"
    if old.routes and len(new.routes) < 0.5 * len(old.routes):
        return f"{len(new.routes)} lignes au lieu de {len(old.routes)}"
    today = datetime.now(PARIS).date()
    if not any(new.active(today + timedelta(days=d)) for d in range(8)):
        return "aucun service dans les 7 prochains jours"
    return None


_GTFS_LOAD_S: dict = {}


async def _gtfs_load(net: str):
    from gtfs import Gtfs
    lock = _GTFS_LOCKS.setdefault(net, asyncio.Lock())
    async with lock:
        subset = bool(NETWORKS[net].get("subset"))
        keep = (set(await _gtfs_want(net)) | _gtfs_heavy(net)) if subset else None
        hit = _GTFS.get(net)
        if hit and time.time() - hit[0] < 86400 and (not subset or keep <= (hit[1].keep or set())):
            return hit[1]
        try:
            path = await _gtfs_zip(net)
            t0 = time.time()
            g = await asyncio.to_thread(Gtfs, str(path), keep, NETWORKS[net].get("remap"))
            _GTFS_LOAD_S[net] = round(time.time() - t0, 1)  # V14 (21/12) : la durée de lecture, pour /labo/serveur
            # V11 (D08) : un nouveau fichier est contrôlé avant de remplacer l'ancien — vide, à moitié, ou sans aucun
            # service ni aujourd'hui ni dans la semaine : on garde la version précédente et on le note
            if hit and (why := gtfs_suspect(g, hit[1], subset)):
                logger.warning("GTFS %s : nouveau fichier refusé (%s), l'ancien reste", net, why)
                _gtfs_refused[net] = {"at": datetime.now(PARIS).isoformat(), "why": why}
                _gtfs_keep(net, (time.time() - 86400 + 6 * 3600, hit[1]))  # nouvel essai dans 6 h
                return hit[1]
            _gtfs_keep(net, (time.time(), g))
            logger.info("GTFS %s : %d stations, %d lignes%s, lu en %.1f s", net, len(g.stations), len(g.routes), f" ({len(keep)} demandées)" if subset else "", _GTFS_LOAD_S[net])
            return g
        except Exception as e:  # noqa: BLE001
            if hit:  # on garde l'ancien jusqu'au prochain essai (dans 1 h)
                _gtfs_keep(net, (time.time() - 86400 + 3600, hit[1]))
                return hit[1]
            raise RuntimeError(f"GTFS {net} indisponible : {e}") from e


async def gtfs_rt(net: str) -> dict:
    """Heures réelles du réseau (GTFS-RT, un ou plusieurs flux, à clé ou non), relues toutes les 30 s au plus ; {} si
    aucun flux ne répond (10.0 : voir realtime.py)."""
    try:
        return await realtime.trip_updates(net, NETWORKS[net])
    except Exception as e:  # noqa: BLE001 — jamais d'erreur pour l'appli : les horaires prévus
        logger.warning("GTFS-RT %s : %s", net, e)
        return {}


async def rt_served(net: str, deps: List[dict]):
    """10.0 : la sonde note si les passages servis venaient du temps réel ; un réseau « à l'essai » vu en service est
    enregistré (il compte alors comme temps réel sur la page Couverture, même après un redémarrage)."""
    trial = bool(NETWORKS.get(net, {}).get("rt_trial"))
    if realtime.note_served(net, any(d.get("realtime") for d in deps), trial):
        try:
            await db.rt_probe.update_one({"_id": net}, {"$set": {"live_at": time.time()}}, upsert=True)
        except Exception:  # noqa: BLE001
            _quiet()  # V14 (STAB-01) : comptée, plus avalée sans trace
            pass


_rt_probe_loaded = {"done": False}


async def rt_probe_load():
    """Les preuves de service enregistrées (réseaux à l'essai), relues une fois après chaque démarrage."""
    if _rt_probe_loaded["done"]:
        return
    _rt_probe_loaded["done"] = True
    try:
        async for doc in db.rt_probe.find({}):
            p = realtime.probe_of(str(doc["_id"]))
            if doc.get("live_at") and (p["live_at"] or 0) < doc["live_at"]:
                p["live_at"] = p["saved_live_at"] = float(doc["live_at"])
    except Exception:  # noqa: BLE001
        _rt_probe_loaded["done"] = False


GRANDLYON_URL = "https://data.grandlyon.com/fr/datapusher/ws/rdata/tcl_sytral.tclpassagearret/all.json"


async def grandlyon_feed() -> Optional[dict]:
    """Lyon (TCL) : prochains passages en temps réel de tout le réseau, relus chaque minute au plus. Compte gratuit
    data.grandlyon.com (GRANDLYON_LOGIN / GRANDLYON_PASSWORD) ; sans lui, None (horaires prévus)."""
    login, pw = os.environ.get("GRANDLYON_LOGIN"), os.environ.get("GRANDLYON_PASSWORD")
    if not login or not pw:
        return None
    key = "grandlyon:passages"
    if (c := cache_get(key)) is not None:
        return c
    try:
        async with httpx.AsyncClient(timeout=25, auth=(login, pw), headers=UA) as c:
            r = await c.get(GRANDLYON_URL, params={"maxfeatures": -1})
        r.raise_for_status()
        idx: dict[str, list] = {}
        for v in r.json().get("values") or []:
            idx.setdefault(str(v.get("id")), []).append(v)
        feed = idx
    except Exception as e:  # noqa: BLE001
        logger.warning("Grand Lyon temps réel : %s", e)
        feed = cache_get(key, stale=True) or {}
    cache_set(key, feed, 60)
    return feed


async def grandlyon_live(g, sid: str, rid: str) -> Optional[List[dict]]:
    """Les passages en temps réel d'une station de Lyon pour une ligne, rangés dans les sens connus ; None sinon."""
    feed = await grandlyon_feed()
    st, route = g.station(sid), g.routes.get(rid)
    if not feed or not st or not route:
        return None
    groups = g.direction_groups(sid, rid)
    out = []
    for c in st["children"]:
        for v in feed.get(c, []):
            if norm(str(v.get("ligne") or "")).rstrip("ab") != norm(route["code"]).rstrip("ab"):
                continue
            dest = str(v.get("direction") or "")
            gp = next((x for x in groups if matches_direction(dest, x["names"])), None)
            try:
                t = datetime.strptime(str(v.get("heurepassage")), "%Y-%m-%d %H:%M:%S").replace(tzinfo=PARIS)
            except ValueError:
                continue
            if gp:
                out.append({"time": t, "destination": gp["name"], "direction_id": 0, "realtime": v.get("type") == "E"})
    out.sort(key=lambda d: d["time"])
    return out[:12] or None


def gtfs_line(net: str, r: dict) -> Line:
    return Line(id=f"gtfs:{net}:{r['id']}", code=r["code"] or "?", color=r["color"], text_color=r["text_color"], mode=r["mode"])


def gtfs_ids(station_id: str, line_id: Optional[str] = None) -> tuple[str, str, Optional[str]]:
    """« gtfs:nice:place_101376 » → ("nice", "place_101376", route)."""
    _, net, sid = station_id.split(":", 2)
    rid = line_id.split(":", 2)[2] if line_id else None
    return net, sid, rid


def navitia_key() -> Optional[str]:
    return os.environ.get("NAVITIA_API_KEY") or None


async def navitia_get(cov: str, path: str, params: dict) -> dict:
    async with httpx.AsyncClient(timeout=12) as c:
        r = await c.get(f"{NAVITIA_BASE}/coverage/{cov}{path}", params=params, headers={"Authorization": navitia_key() or ""})
    r.raise_for_status()
    return r.json()


async def ch_get(path: str, params: dict) -> dict:
    async with httpx.AsyncClient(timeout=12) as c:
        r = await c.get(f"{CH_BASE}{path}", params=params)
    r.raise_for_status()
    return r.json()


CH_MODES = {"M": "metro", "T": "tram", "TRAM": "tram", "B": "bus", "BUS": "bus", "NFB": "bus", "S": "rer", "R": "rer",
            "RE": "rer", "IR": "train", "IC": "train", "ICE": "train", "TGV": "train", "EC": "train", "PE": "train"}


def ch_time(t: str) -> datetime:
    """« 2026-11-07T19:30:00+0100 » (transport.opendata.ch) → datetime avec fuseau."""
    try:
        return datetime.strptime(t, "%Y-%m-%dT%H:%M:%S%z")
    except ValueError:
        return datetime.fromisoformat(t)


def ch_line(cat: str, num: str) -> Line:
    mode = CH_MODES.get((cat or "").upper(), "bus")
    code = f"M{num}" if mode == "metro" and num and not num.upper().startswith("M") else (num or cat or "?")
    if mode in ("rer", "train") and cat and num and not num.startswith(cat):
        code = f"{cat}{num}" if len(cat) + len(num) <= 5 else cat
    return Line(id=f"ch:{cat}:{num}", code=code[:6], mode=mode, color="#000000", text_color="#FFFFFF")


async def other_nearby(net: str, lat: float, lon: float, mode: str) -> dict:
    meta = NETWORKS[net]
    key = f"nearby:{net}:{round(lat, 3)}:{round(lon, 3)}:{mode}"
    if (hit := cache_get(key)) is not None:
        return {"demo": False, "mode": mode, "network": net, "network_label": meta["label"], "stations": hit}
    stations: List[Station] = []
    demo = False
    try:
        if meta.get("provider") == "gtfs":
            g = stop_index(net) or await gtfs_net(net, GTFS_WAIT)
            for st in g.nearby(lat, lon, mode, radius=1500 if mode in ("tram", "metro", "rer", "train") else 1000, limit=8 if mode == "bus" else 6):
                stations.append(Station(id=f"gtfs:{net}:{st['id']}", name=st["name"], lat=st["lat"], lon=st["lon"],
                                        distance_m=st["distance_m"], lines=[gtfs_line(net, r) for r in st["lines"]]))
        elif meta.get("provider") == "ch":
            data = await ch_get("/locations", {"x": lat, "y": lon, "type": "station"})
            for st in (data.get("stations") or [])[:12]:
                if not st.get("id") or not st.get("coordinate", {}).get("x"):
                    continue
                board = await ch_get("/stationboard", {"id": st["id"], "limit": 40})
                lines = {}
                for e in board.get("stationboard") or []:
                    ln = ch_line(e.get("category", ""), str(e.get("number") or ""))
                    if ln.mode == mode:
                        lines.setdefault(ln.id, ln)
                if not lines:
                    continue
                slat, slon = float(st["coordinate"]["x"]), float(st["coordinate"]["y"])
                stations.append(Station(id=f"ch:{st['id']}", name=st.get("name", ""), lat=slat, lon=slon,
                                        distance_m=round(haversine_m(lat, lon, slat, slon)),
                                        lines=sorted(lines.values(), key=lambda l: (len(l.code), l.code))))
                if len(stations) == 5:
                    break
        elif navitia_key():
            cov = meta["coverage"]
            pm = {"metro": "Metro", "tram": "Tramway", "bus": "Bus", "rer": "RapidTransit", "train": "Train"}[mode]
            data = await navitia_get(cov, f"/coord/{lon};{lat}/places_nearby",
                                     {"type[]": "stop_area", "distance": 1500, "count": 25, "depth": 1,
                                      "filter": f"physical_mode.id=physical_mode:{pm}"})
            for pl in data.get("places_nearby", []):
                sa = pl.get("stop_area")
                if not sa:
                    continue
                ld = await navitia_get(cov, f"/stop_areas/{sa['id']}/lines", {"count": 40, "depth": 0,
                                                                              "filter": f"physical_mode.id=physical_mode:{pm}"})
                lines = [Line(id=f"nav:{cov}:{l['id']}", code=l.get("code") or l.get("name", "?")[:5],
                              color=hex_color(l.get("color"), "#000000"), text_color=hex_color(l.get("text_color"), "#FFFFFF"),
                              mode=mode) for l in ld.get("lines", [])]
                if not lines:
                    continue
                slat, slon = float(sa["coord"]["lat"]), float(sa["coord"]["lon"])
                stations.append(Station(id=f"nav:{cov}:{sa['id']}", name=sa.get("name", ""), lat=slat, lon=slon,
                                        distance_m=round(haversine_m(lat, lon, slat, slon)),
                                        lines=sorted(lines, key=lambda l: (len(l.code), l.code))))
                if len(stations) == 5:
                    break
        else:
            demo = True
    except GtfsLoading:  # premier chargement des horaires de ce réseau : l'appli redemande dans quelques secondes
        return {"demo": False, "loading": True, "mode": mode, "network": net, "network_label": meta["label"], "stations": []}
    except Exception as e:  # noqa: BLE001
        logger.warning("nearby %s failed: %s", net, e)
        demo = True
    if demo:
        stations = mock_nearby_city(net, lat, lon, mode)
    else:
        stations.sort(key=lambda s: s.distance_m)
        cache_set(key, [s for s in stations], 86400)
    return {"demo": demo, "mode": mode, "network": net, "network_label": meta["label"], "stations": [
        {**s.model_dump(), "walk_minutes": walk_minutes(s.distance_m)} for s in stations]}


def _parse_station(station_id: str) -> tuple[str, str, str]:
    """« nav:fr-se:stop_area:XXX » → ("nav", "fr-se", "stop_area:XXX") ; « ch:8501120 » → ("ch", "", "8501120")."""
    if station_id.startswith("nav:"):
        _, cov, rest = station_id.split(":", 2)
        return "nav", cov, rest
    return "ch", "", station_id.split(":", 1)[1]


async def other_departures(station_id: str, line_id: str) -> List[dict]:
    key = f"deps:{station_id}:{line_id}"
    if (c := cache_get(key)) is not None:
        return c
    if station_id.startswith("gtfs:"):
        net, sid, rid = gtfs_ids(station_id, line_id)
        g = await gtfs_net(net, wait=0, need={sid})  # pendant le chargement : pas d'attente (l'écran réessaie dans 1 min)
        deps = g.departures(sid, rid, datetime.now(PARIS), await gtfs_rt(net))
        if NETWORKS[net].get("live") == "grandlyon" and (live := await grandlyon_live(g, sid, rid)):
            deps = live
        elif NETWORKS[net].get("siri"):  # 10.0 : SIRI (Marseille, Aix, Strasbourg…), horaires prévus au-delà
            try:
                live = await realtime.siri_departures(net, NETWORKS[net], g.station(sid), g.routes.get(rid),
                                                      g.direction_groups(sid, rid), matches_direction)
            except Exception as e:  # noqa: BLE001
                logger.warning("SIRI %s : %s", net, e)
                live = None
            if live:
                deps = realtime.siri_merge(live, deps)
        await rt_served(net, deps)
        # 10.0 : « realtime » dit si la minute vient du temps réel ou des horaires prévus
        deps = [{"time": d["time"], "destination": d["destination"], "realtime": bool(d.get("realtime"))} for d in deps]
        cache_set(key, deps, 30)
        return deps
    kind, cov, sid = _parse_station(station_id)
    deps: List[dict] = []
    if kind == "ch":
        _, cat, num = line_id.split(":", 2)
        data = await ch_get("/stationboard", {"id": sid, "limit": 60})
        for e in data.get("stationboard") or []:
            if (e.get("category") or "") != cat or str(e.get("number") or "") != num:
                continue
            st = e.get("stop") or {}
            t = (st.get("prognosis") or {}).get("departure")
            if t:
                when = ch_time(t)
            elif st.get("departure"):  # pas de prévision : l'heure prévue, plus le retard annoncé s'il y en a un
                when = ch_time(st["departure"]) + timedelta(minutes=int(st.get("delay") or 0))
            else:
                continue
            deps.append({"time": when, "destination": e.get("to", ""), "realtime": bool(t or st.get("delay") is not None)})
    else:
        if not navitia_key():
            raise RuntimeError("NAVITIA_API_KEY manquante")
        lid = line_id.split(":", 2)[2]
        data = await navitia_get(cov, f"/stop_areas/{sid}/lines/{lid}/departures",
                                 {"count": 12, "data_freshness": "realtime", "depth": 0})
        tz = ZoneInfo("Europe/Paris")
        for d in data.get("departures", []):
            t = d["stop_date_time"]["departure_date_time"]
            deps.append({"time": datetime.strptime(t, "%Y%m%dT%H%M%S").replace(tzinfo=tz),
                         "destination": d.get("display_informations", {}).get("direction", ""),
                         "realtime": d["stop_date_time"].get("data_freshness") == "realtime"})
    deps.sort(key=lambda x: x["time"])
    cache_set(key, deps, 30)
    return deps


async def other_directions(station_id: str, line_id: str) -> dict:
    if station_id.startswith("gtfs:"):
        try:
            net, sid, rid = gtfs_ids(station_id, line_id)
            groups = (await gtfs_lookup(net)).direction_groups(sid, rid)
            return {"demo": False, "directions": [g["name"] for g in groups], "groups": groups}
        except Exception as e:  # noqa: BLE001
            logger.warning("directions %s failed: %s", station_id, e)
            return {"demo": True, "directions": [], "groups": []}
    if station_id.startswith("nav:") and not navitia_key():
        return {"demo": True, "directions": []}
    try:
        deps = await other_departures(station_id, line_id)
    except Exception as e:  # noqa: BLE001
        logger.warning("directions %s failed: %s", station_id, e)
        return {"demo": True, "directions": []}
    names = list(dict.fromkeys(d["destination"] for d in deps if d["destination"]))[:6]
    return {"demo": False, "directions": names, "groups": [{"name": n, "names": [n], "partial": []} for n in names]}


# ---------------------------------------------------------------- grandes gares : trains au départ (style « Gare »)
# France : API SNCF (clé gratuite SNCF_API_KEY, numericable.sncf.com). Suisse : transport.opendata.ch (sans clé).
GARES = [
    ("sncf:87686006", "Paris Gare de Lyon"), ("sncf:87391003", "Paris Montparnasse"), ("sncf:87271007", "Paris Nord"),
    ("sncf:87113001", "Paris Est"), ("sncf:87384008", "Paris Saint-Lazare"), ("sncf:87547000", "Paris Austerlitz"),
    ("sncf:87723197", "Lyon Part-Dieu"), ("sncf:87751008", "Marseille Saint-Charles"), ("sncf:87286005", "Lille Flandres"),
    ("sncf:87223263", "Lille Europe"), ("sncf:87581009", "Bordeaux Saint-Jean"), ("sncf:87611004", "Toulouse Matabiau"),
    ("sncf:87481002", "Nantes"), ("sncf:87471003", "Rennes"), ("sncf:87212027", "Strasbourg"),
    ("sncf:87773002", "Montpellier Saint-Roch"), ("sncf:87141002", "Nancy"), ("sncf:87756056", "Nice-Ville"),
    ("ch:8501120", "Lausanne"), ("ch:8501008", "Genève"), ("ch:8503000", "Zürich HB"),
]
DEMO_TRAINS = [("TGV INOUI", "Marseille Saint-Charles"), ("TER", "Dijon Ville"), ("OUIGO", "Lyon Part-Dieu"),
               ("TGV INOUI", "Montpellier Saint-Roch"), ("Intercités", "Clermont-Ferrand"), ("TER", "Montereau"),
               ("TGV Lyria", "Genève"), ("Frecciarossa", "Milano Centrale")]


def sncf_key() -> Optional[str]:
    return os.environ.get("SNCF_API_KEY") or None


# V10, point 20 : la SNCF sans clé. Les horaires de tous les trains de France (fichier national public, lu en « subset » :
# seules les gares demandées) et leur direct public (sncf-gtfs-rt-trip-updates : retards, trains supprimés).
# api.sncf.com ne sert plus qu'en secours, si une clé est posée.
SNCF_FILE = "Export_OpenData_SNCF_GTFS"


def sncf_net() -> Optional[str]:
    for k, n in NETWORKS.items():
        if n.get("provider") == "gtfs" and any(SNCF_FILE in u for u in n.get("static") or []):
            return k
    return None


if (_k := sncf_net()):
    NETWORKS[_k]["label"] = "SNCF"  # et non « TER-SNCF Auvergne Rhône-Alpes » : ce fichier couvre toute la France


def sncf_station(uic: str) -> Optional[str]:
    """« 87686006 » → l'identifiant de la gare dans le fichier SNCF (« StopArea:OCE87686006 »)."""
    net = sncf_net()
    idx = stop_index(net) if net else None
    if not idx:
        return None
    sid = f"StopArea:OCE{uic}"
    if idx.station(sid):
        return sid
    return next((k for k in idx.stations if k.endswith(uic)), None)


TRAIN_BRANDS = {"TGV INOUI": "TGV INOUI", "OUIGO": "OUIGO", "INTERCITÉS": "Intercités", "INTERCITES": "Intercités", "TER": "TER",
                "TRANSILIEN": "Transilien", "RER": "RER", "LYRIA": "TGV Lyria", "EUROSTAR": "Eurostar", "FRECCIAROSSA": "Frecciarossa",
                "ICE": "ICE", "TGV": "TGV"}


def train_kind(ln: dict) -> str:
    """V11 (gares) : le type d'un train (« TGV INOUI », « TER »…), jamais un code interne comme « 631B »."""
    code, name = (ln.get("code") or "").strip(), (ln.get("name") or "").upper()
    if ln.get("mode") != "train":
        return code or "Bus"
    for key, label in TRAIN_BRANDS.items():
        if key in name or key == code.upper():
            return label
    return "Train" if re.search(r"\d", code) else (code or "Train")


async def sncf_open_rows(uic: str, now: datetime, arrivals: bool = False) -> Optional[List[dict]]:
    """Les prochains trains d'une gare d'après les données publiques ; None si la gare n'y est pas."""
    net, sid = sncf_net(), sncf_station(uic)
    if not net or not sid:
        return None
    g = await gtfs_net(net, wait=GTFS_WAIT, need={sid})
    rows = []
    for d in g.board(sid, now, await gtfs_rt(net), limit=8, arrivals=arrivals):
        ln = d["line"]
        kind = train_kind(ln)
        rows.append({"time": hhmm(d["time"]), "type": kind or "Train", "number": d["number"], "dest": d["dest"], "platform": "",
                     "delay": d["delay"], "cancelled": d["cancelled"]})
    await rt_served(net, [{"realtime": True}] if any(d["delay"] or d["cancelled"] for d in rows) else [])
    return rows


def demo_gare_rows(gid: str, now: datetime, arrivals: bool = False) -> List[dict]:
    seed = int(hashlib.md5((gid + (":a" if arrivals else "")).encode()).hexdigest(), 16)
    base = now.astimezone(PARIS).replace(second=0, microsecond=0)
    rows = []
    for i, (kind, dest) in enumerate(DEMO_TRAINS):
        t = base + timedelta(minutes=4 + i * 9 + (seed >> i) % 5)
        delay = 10 if (seed >> (i + 3)) % 7 == 0 else 0
        rows.append({"time": hhmm(t), "type": kind, "number": str(6000 + (seed >> (2 * i)) % 900), "dest": dest,
                     "platform": "" if i > 4 else str(1 + (seed >> i) % 19), "delay": delay, "cancelled": i == 6 and seed % 3 == 0})
    return rows


GC_URL = "https://www.garesetconnexions.sncf/schedule-table"


def gc_local(kind: str) -> bool:
    """Un train de banlieue d'Île-de-France d'après Gares & Connexions : « Transilien », « RER », « Île-de-France (Mobilités) »."""
    k = re.sub(r"[^A-Z]", "", unicodedata.normalize("NFKD", kind or "").encode("ascii", "ignore").decode().upper())
    # « Île-de-France Mobilités » aussi (le tableau de Saint-Lazare, 20/12) : le début suffit
    return k.startswith(("TRANSILIEN", "ILEDEFRANCE", "IDF")) or k == "RER"


async def gc_rows(uic: str, arr: bool) -> Optional[List[dict]]:
    """V11 suite, point 4 : le tableau public de Gares & Connexions (celui des écrans en gare) — départs ou arrivées,
    avec la voie, le retard et les trains supprimés, pour toutes les gares SNCF (TGV, TER, RER, Transilien).
    None si la source ne répond pas (on retombe alors sur les données publiques)."""
    try:
        async with httpx.AsyncClient(timeout=10, headers={"User-Agent": "Mozilla/5.0 (OptiGo)", "Accept": "application/json"}) as c:
            r = await c.get(f"{GC_URL}/{'Arrivals' if arr else 'Departures'}/00{uic}")
        r.raise_for_status()
        data = r.json()
    except Exception as e:  # noqa: BLE001
        logger.info("gares & connexions %s: %s", uic, e)
        return None
    if not isinstance(data, list):
        return None
    rows: List[dict] = []
    for e in data:
        try:
            sched = datetime.fromisoformat(str(e.get("scheduledTime")).replace("Z", "+00:00")).astimezone(PARIS)
            act_s = e.get("actualTime")
            act = datetime.fromisoformat(str(act_s).replace("Z", "+00:00")).astimezone(PARIS) if act_s else sched
        except Exception:  # noqa: BLE001
            _quiet()  # V14 (STAB-01) : comptée, plus avalée sans trace
            continue
        info = e.get("informationStatus") or {}
        status = str(info.get("trainStatus") or "")
        traffic = e.get("traffic") or {}
        # V14 (20/12, captures) : la ligne n'est pas toujours une lettre : Gares & Connexions écrit « Île-de-France » à la
        # place de la ligne L de Saint-Lazare ; seule une vraie lettre (« J », « C ») devient une pastille
        line = str(e.get("trainLine") or "").strip()
        line = line.upper() if re.fullmatch(r"[A-Z][0-9]?", line.upper()) else ""
        kind = str(e.get("trainType") or "")
        local = gc_local(kind) or gc_local(str(e.get("trainLine") or ""))
        if local:
            kind = (("RER " if len(str(line)) == 1 and str(line) in "ABCDE" else "") + str(line)) if line else "Transilien"
        # V13 (09/12) : un train qui finit ici n'est pas un départ (ni un train qui en part, une arrivée) — la source en
        # glisse parfois un, quand la desserte change (« Paris Gare de Lyon » en destination d'un départ de Gare de Lyon)
        here = norm(str(e.get("stationName") or ""))
        other = norm(str((traffic.get("origin") if arr else traffic.get("destination")) or ""))
        if here and other == here:
            continue
        pf = e.get("platform") or {}
        plat = pf.get("track") or ""
        # V13 (09/12) : la voie n'est annoncée qu'une vingtaine de minutes avant le départ (comme sur les écrans en gare).
        # Avant, le tableau montre le hall s'il est connu (« Hall 1 »). Les RER et Transilien n'ont jamais de voie dans
        # cette source : « — » plutôt qu'un « ? » qui ne se remplit jamais.
        hint = ""
        if str(pf.get("trackGroupTitle") or "").lower() == "hall" and pf.get("trackGroupValue"):
            hint = f"Hall {pf.get('trackGroupValue')}"[:8]
        elif local:
            hint = "—"
        rows.append({"time": hhmm(sched), "type": kind, "number": str(e.get("missionCode") or e.get("trainNumber") or ""),
                     "dest": str((traffic.get("origin") if arr else traffic.get("destination")) or ""),
                     "platform": str(plat) if pf.get("isTrackactive", True) else "", "hint": hint, "local": local,
                     "delay": max(0, round((act - sched).total_seconds() / 60)),
                     "cancelled": status.lower() in ("cancelled", "deleted", "supprime", "supprimé")})
    return rows


def is_local_train(r: dict) -> bool:
    """V13 : un RER ou un Transilien (« RER D », « H », « Transilien »…), par opposition aux grandes lignes."""
    if "local" in r:
        return bool(r["local"])
    t = str(r.get("type") or "").strip().upper()
    return t.startswith("RER") or t == "TRANSILIEN" or bool(re.fullmatch(r"[A-Z]", t))


def pick_trains(rows: List[dict], trains: str) -> List[dict]:
    if trains == "grandes":
        return [r for r in rows if not is_local_train(r)]
    if trains == "rer":
        return [r for r in rows if is_local_train(r)]
    return rows


def group_trains(rows: List[dict], trains: str) -> List[dict]:
    """V14 (TRAIN-02, 21/12, capture de Malo à Paris Gare de Lyon : seulement des RER, ils remplissaient les 8 places et
    aucun TGV n'apparaissait) : deux parties, les grandes lignes et TER d'abord, puis les RER et Transilien, six de chaque
    au plus ; une gare qui n'a qu'une sorte de trains, ou un filtre choisi, garde un seul tableau de 8 trains."""
    rows = [{k: v for k, v in r.items() if k != "group"} for r in rows]
    if trains == "tous":
        gl, lo = pick_trains(rows, "grandes")[:6], pick_trains(rows, "rer")[:6]
        if gl and lo:
            return [{**r, "group": "gl"} for r in gl] + [{**r, "group": "local"} for r in lo]
    return pick_trains(rows, trains)[:8]


def merge_boards(boards: List[List[dict]], now: datetime, trains: str) -> List[dict]:
    """Les tableaux de deux parties d'une même gare (Paris Gare de Lyon : la gare des grandes lignes 87686006 et celle
    du RER 87686030), mêlés par heure, sans doublon ; minuit passé, 00:10 vient après 23:50."""
    base = now.hour * 60 + now.minute

    def at(r: dict) -> int:
        h, m = (int(x) for x in r["time"].split(":"))
        return (h * 60 + m - base + 120) % 1440

    seen, out = set(), []
    for r in sorted((r for b in boards for r in b), key=at):
        k = (r["time"], r.get("number"), r["dest"])
        if k not in seen:
            seen.add(k)
            out.append(r)
    return group_trains(out, trains)


async def gare_twins(gid: str) -> List[str]:
    """V14 (21/12) : les autres codes de la même gare — même nom, à moins de 800 m (la gare souterraine du RER)."""
    if not gid.startswith("sncf:"):
        return []
    try:
        import garelist
        allg = await garelist_rows()
        me = next((g for g in allg if g["uic"] == gid[5:]), None)
        if not me:
            return []
        name = garelist._plain(me["name"])
        return [f"sncf:{g['uic']}" for g in allg if g["uic"] != me["uic"] and garelist._plain(g["name"]) == name
                and garelist._dist(me["lat"], me["lon"], g["lat"], g["lon"]) < 800][:2]
    except Exception as e:  # noqa: BLE001
        logger.warning("gare_twins %s : %s", gid, e)
        return []


async def gare_rows(gid: str, now: datetime, board: str = "departs", trains: str = "tous") -> tuple[List[dict], bool]:
    """Les 8 prochains trains au départ (heure, type, numéro, destination, voie, retard, supprimé).
    V11 (D17) : board="arrivees" — les 8 prochains trains à l'arrivée, la gare d'origine à la place de la destination.
    V13 : trains="grandes" ou "rer" — seulement les grandes lignes, ou seulement les RER et Transilien."""
    arr = board == "arrivees"
    key = f"gare:{gid}" + (":arr" if arr else "") + ("" if trains == "tous" else f":{trains}")
    if (c := cache_get(key)) is not None:
        return c, False
    rows: List[dict] = []
    try:
        if gid.startswith("ch:"):
            data = await ch_get("/stationboard", {"id": gid[3:], "limit": 12, "transportations[]": "train",
                                                  **({"type": "arrival"} if arr else {})})
            for e in data.get("stationboard") or []:
                st = e.get("stop") or {}
                when = st.get("arrival") if arr else st.get("departure")
                dep = ch_time(when) if when else None
                if not dep:
                    continue
                pl = e.get("passList") or []
                frm = ((pl[0].get("station") or {}).get("name") if pl else "") or ""
                rows.append({"time": hhmm(dep), "type": e.get("category", ""), "number": str(e.get("number") or ""),
                             "dest": (frm if arr else e.get("to", "")) or e.get("to", ""), "platform": ((st.get("prognosis") or {}).get("platform") or st.get("platform") or ""),
                             "delay": int(st.get("delay") or 0), "cancelled": False})
        # V11 suite, point 4 : d'abord le tableau de Gares & Connexions (voies, retards, arrivées)
        elif gid.startswith("sncf:") and (gc := await gc_rows(gid[5:], arr)):
            rows = gc
        # (les arrivées viennent toujours des données publiques : l'API SNCF n'y donne pas la gare d'origine)
        elif gid.startswith("sncf:") and (not sncf_key() or arr) and (open_rows := await sncf_open_rows(gid[5:], now, arr)) is not None:
            rows = open_rows
        elif sncf_key():
            async with httpx.AsyncClient(timeout=12) as c:
                r = await c.get(f"https://api.sncf.com/v1/coverage/sncf/stop_areas/stop_area:SNCF:{gid[5:]}/{'arrivals' if arr else 'departures'}",
                                params={"count": 12, "data_freshness": "realtime", "depth": 1}, auth=(sncf_key(), ""))
            r.raise_for_status()
            wk = "arrival_date_time" if arr else "departure_date_time"
            for d in r.json().get("arrivals" if arr else "departures", []):
                di, sd = d.get("display_informations", {}), d.get("stop_date_time", {})
                t = datetime.strptime(sd[wk], "%Y%m%dT%H%M%S")
                base = datetime.strptime(sd.get("base_" + wk) or sd[wk], "%Y%m%dT%H%M%S")
                dest = re.sub(r"\s*\(.*\)$", "", di.get("direction", ""))
                rows.append({"time": hhmm(base), "type": di.get("commercial_mode", ""), "number": di.get("headsign", ""),
                             "dest": dest, "platform": "", "delay": max(0, round((t - base).total_seconds() / 60)), "cancelled": False})
        else:
            return pick_trains(demo_gare_rows(gid, now, arr), trains), True
    except Exception as e:  # noqa: BLE001
        logger.warning("gare %s failed: %s", gid, e)
        return pick_trains(demo_gare_rows(gid, now, arr), trains), True
    rows = group_trains(rows, trains) if not gid.startswith("ch:") else rows[:8]
    rows = [{**{k: v for k, v in r.items() if k != "local"}, "dest": r["dest"][:40], "type": r["type"][:14]} for r in rows[:12]]
    cache_set(key, rows, 60)
    return rows, False


def gare_kinds(gid: str) -> str:
    """V11 suite, point 4 : les trains d'une gare, sous son nom (« TGV INOUI · TER · Intercités »), d'après l'index public."""
    if not gid.startswith("sncf:") or not (net := sncf_net()) or not (idx := stop_index(net)) or not (sid := sncf_station(gid[5:])):
        return ""
    kinds: list[str] = []
    for r in idx.station_lines(sid):
        if r.get("mode") != "train":  # les cars des gares routières (« K7 », « E04 ») ne sont pas des trains
            continue
        k = train_kind(r)
        if k and k not in kinds and k != "Train" and not re.match(r"(?i)^(inconn|unknown|autre)", k):
            kinds.append(k)
    return " · ".join(kinds[:4])


# V14 (HOR-03, 20/12) : toutes les gares de voyageurs (code UIC, position), pour les gares du RER et du Transilien qui
# ne sont pas dans le fichier national des trains (garelist.py). Gardée sur le disque, relue chaque semaine ; une source
# qui ne répond pas n'est redemandée qu'au bout de 30 min (la liste d'avant continue de servir).
_GARELIST: dict = {"rows": [], "at": 0.0, "tried": 0.0, "lock": None}
GARELIST_FILE = ROOT_DIR / "data" / "gares-voyageurs.json"


async def garelist_rows() -> List[dict]:
    import garelist
    g = _GARELIST
    now = time.time()
    if not g["rows"] and GARELIST_FILE.exists():
        try:
            saved = json.loads(GARELIST_FILE.read_text())
            g["rows"], g["at"] = saved.get("rows") or [], float(saved.get("at") or 0)
        except Exception as e:  # noqa: BLE001
            logger.warning("liste des gares illisible : %s", e)
    if (g["rows"] and now - g["at"] < 7 * 86400) or now - g["tried"] < 1800:
        return g["rows"]
    g["lock"] = g["lock"] or asyncio.Lock()
    async with g["lock"]:
        if (g["rows"] and time.time() - g["at"] < 7 * 86400) or time.time() - g["tried"] < 1800:
            return g["rows"]
        g["tried"] = time.time()
        try:
            async with httpx.AsyncClient(timeout=25, follow_redirects=True) as c:
                r = await c.get(garelist.URL)
            r.raise_for_status()
            rows = garelist.parse_csv(r.text)
            if len(rows) < 500:  # un fichier tronqué ou d'une autre forme : on garde l'ancien
                raise ValueError(f"{len(rows)} gares seulement")
            g["rows"], g["at"] = rows, time.time()
            GARELIST_FILE.parent.mkdir(parents=True, exist_ok=True)
            GARELIST_FILE.write_text(json.dumps({"at": g["at"], "rows": rows}))
            logger.info("liste des gares : %d gares", len(rows))
        except Exception as e:  # noqa: BLE001
            logger.warning("liste des gares (Gares & Connexions) : %s", e)
    return g["rows"]


@api_router.get("/gares")
async def list_gares(q: str = Query("", max_length=80), lat: Optional[float] = Query(None, ge=-90, le=90), lon: Optional[float] = Query(None, ge=-180, le=180)):
    """Grandes gares proposées (style « Gare ») ; avec une clé SNCF, toutes les gares de France par leur nom.
    V11 suite, point 4 : jusqu'à 30 gares (dès 2 lettres), chacune avec ses trains."""
    qn = norm(q)
    out = [{"id": i, "name": n} for i, n in GARES if not qn or qn in norm(n)]
    if len(qn) >= 2 and not sncf_key() and (net := sncf_net()) and (idx := stop_index(net)):
        # V10 : toutes les gares de France, depuis l'index du fichier SNCF public (sans clé)
        for st in idx.search(q, limit=30):
            m = re.search(r"(\d{8})$", st["id"])
            if m and not any(o["id"] == f"sncf:{m.group(1)}" for o in out):
                out.append({"id": f"sncf:{m.group(1)}", "name": st["name"]})
    if len(qn) >= 2 and sncf_key():
        try:
            async with httpx.AsyncClient(timeout=10) as c:
                r = await c.get("https://api.sncf.com/v1/coverage/sncf/places", params={"q": q, "type[]": "stop_area", "count": 20},
                                auth=(sncf_key(), ""))
            for pl in r.json().get("places", []):
                sid = pl.get("id", "").split(":")[-1]
                if sid.isdigit() and not any(o["id"] == f"sncf:{sid}" for o in out):
                    out.append({"id": f"sncf:{sid}", "name": pl.get("name", "")})
        except Exception as e:  # noqa: BLE001
            logger.info("recherche de gare : %s", e)
    # V14 (HOR-03, 20/12) : les gares du RER et du Transilien (absentes du fichier des trains) : toutes les gares de
    # voyageurs. Avec la position de la station (lat, lon), sa gare à moins de 600 m passe en premier.
    near_id = None
    try:
        import garelist
        allg = await garelist_rows() if (len(qn) >= 2 or (lat is not None and lon is not None)) else []
        if lat is not None and lon is not None and (ng := garelist.nearest(allg, lat, lon)):
            near_id = f"sncf:{ng['uic']}"
            out = [o for o in out if o["id"] != near_id]
            out.insert(0, {"id": near_id, "name": ng["name"]})
        if len(qn) >= 2:
            for ng in garelist.search(allg, q, limit=20):
                if not any(o["id"] == f"sncf:{ng['uic']}" for o in out):
                    out.append({"id": f"sncf:{ng['uic']}", "name": ng["name"]})
    except Exception as e:  # noqa: BLE001
        logger.warning("recherche dans la liste des gares : %s", e)
    # puis la gare au nom exact d'abord : la page d'une gare prend le premier résultat ; « Ermont - Eaubonne » (espaces
    # autour du tiret, nom de la station) doit retrouver « Ermont-Eaubonne » avant une gare qui le contient
    if qn:
        out.sort(key=lambda o: (0 if o["id"] == near_id else 1, gare_rank(qn, str(o.get("name") or ""))))
    out = out[:30]
    for o in out:
        try:
            o["kinds"] = gare_kinds(o["id"]) if o["id"].startswith("sncf:") else ("Grandes lignes · Régional" if o["id"].startswith("ch:") else "")
        except Exception:  # noqa: BLE001
            o["kinds"] = ""
    return {"gares": out, "realtime": bool(sncf_key() or sncf_net())}


@api_router.get("/gares/board")
async def gare_board(id: str = Query(..., max_length=40), board: Literal["departs", "arrivees"] = "departs",
                     trains: Literal["tous", "grandes", "rer"] = "tous"):
    """V11 (D17) : le tableau d'une grande gare pour l'appli (Horaires › une gare) : départs ou arrivées, avec
    l'heure prévue, le train, la destination (ou la provenance), la voie si la gare l'annonce, le retard, supprimé."""
    if not re.fullmatch(r"(sncf:\d{8}|ch:\d{5,9})", id):
        raise HTTPException(status_code=400, detail="gare inconnue")
    now = datetime.now(PARIS)
    twins = await gare_twins(id)
    if twins:
        got = await asyncio.gather(*(gare_rows(g, now, board, trains) for g in [id, *twins]))
        live = [r for r, d in got if not d]
        rows, demo = (merge_boards(live, now, trains), False) if live else got[0]
    else:
        rows, demo = await gare_rows(id, now, board, trains)
    return {"id": id, "board": board, "trains": trains, "rows": rows, "demo": demo, "source": "CFF" if id.startswith("ch:") else "SNCF",
            "updated": now.strftime("%H:%M")}


# ---------------------------------------------------------------- weather
def weather_icon(code: int) -> str:
    if code == 0:
        return "sun"
    if code <= 2:
        return "cloud-sun"
    if code == 3:
        return "cloud"
    if code in (45, 48):
        return "fog"
    if 71 <= code <= 77 or code in (85, 86):
        return "snow"
    if code >= 95:
        return "storm"
    return "rain"


def _wx(temp, code) -> dict:
    return {"temperature": round(temp), "weather_code": int(code), "icon": weather_icon(int(code))}


async def get_weather(lat: float, lon: float) -> Optional[dict]:
    key = f"wx:{round(lat, 2)}:{round(lon, 2)}"
    if (c := cache_get(key)) is not None:
        return c
    try:
        async with httpx.AsyncClient(timeout=8) as hc:
            r = await hc.get("https://api.open-meteo.com/v1/forecast",
                             params={"latitude": lat, "longitude": lon,
                                     "current": "temperature_2m,weather_code",
                                     "hourly": "temperature_2m,weather_code",
                                     "daily": "temperature_2m_max,temperature_2m_min,weather_code",
                                     "forecast_days": 2, "timezone": "auto"})
            r.raise_for_status()
            j = r.json()
            tz = ZoneInfo(j.get("timezone") or "Europe/Paris")
            cur = j["current"]
            w = _wx(cur["temperature_2m"], cur["weather_code"])
            d = j["daily"]
            w["tomorrow"] = {"min": round(d["temperature_2m_min"][1]), "max": round(d["temperature_2m_max"][1]),
                             "weather_code": int(d["weather_code"][1]), "icon": weather_icon(int(d["weather_code"][1]))}
            w["day"] = {"min": round(d["temperature_2m_min"][0]), "max": round(d["temperature_2m_max"][0]),
                        "weather_code": int(d["weather_code"][0]), "icon": weather_icon(int(d["weather_code"][0]))}
            w["_tz"] = str(tz)
            w["_hours"] = [(datetime.fromisoformat(t).replace(tzinfo=tz).isoformat(), temp, code)
                           for t, temp, code in zip(j["hourly"]["time"], j["hourly"]["temperature_2m"], j["hourly"]["weather_code"])]
            cache_set(key, w, 900)
            _wx_last.update(ok=True, at=time.time(), source="open-meteo", error=None)
            return w
    except Exception as e:
        logger.warning("weather (open-meteo) failed: %s", e)
        _wx_last.update(ok=False, at=time.time(), error=str(e)[:120])
    # repli : la météo norvégienne (MET Norway, sans clé), puis la dernière météo connue
    try:
        w = await met_norway(lat, lon)
        if w:
            cache_set(key, w, 900)
            _wx_last.update(ok=True, at=time.time(), source="met.no", error=None)
            return w
    except Exception as e:  # noqa: BLE001
        logger.warning("weather (met.no) failed: %s", e)
    return cache_get(key, stale=True)


_wx_last: dict = {"ok": None, "at": None, "source": None, "error": None}
# symbole MET Norway → code météo OMM (celui d'Open-Meteo, pour les mêmes pictogrammes)
MET_CODES = [("thunder", 95), ("snow", 71), ("sleet", 66), ("heavyrain", 65), ("rainshowers", 80), ("lightrain", 61), ("rain", 63),
             ("fog", 45), ("partlycloudy", 2), ("cloudy", 3), ("fair", 1), ("clearsky", 0)]


def met_code(symbol: str) -> int:
    s = (symbol or "").split("_")[0]
    return next((c for k, c in MET_CODES if k in s), 3)


async def met_norway(lat: float, lon: float) -> Optional[dict]:
    async with httpx.AsyncClient(timeout=10) as hc:
        r = await hc.get("https://api.met.no/weatherapi/locationforecast/2.0/compact",
                         params={"lat": round(lat, 3), "lon": round(lon, 3)},
                         headers={"User-Agent": "QuaiDheure/3.5 github.com/malododo/metro-V1"})
    r.raise_for_status()
    ts = r.json()["properties"]["timeseries"]
    tz = PARIS
    hours = []
    for t in ts[:48]:
        at = datetime.fromisoformat(t["time"].replace("Z", "+00:00")).astimezone(tz)
        det = t["data"]["instant"]["details"]
        sym = ((t["data"].get("next_1_hours") or t["data"].get("next_6_hours") or {}).get("summary") or {}).get("symbol_code", "")
        hours.append((at.replace(tzinfo=None).replace(tzinfo=tz).isoformat(), det.get("air_temperature"), met_code(sym)))
    if not hours:
        return None
    w = _wx(hours[0][1], hours[0][2])
    today = datetime.now(tz).date()

    def day(d):
        hs = [h for h in hours if datetime.fromisoformat(h[0]).date() == d]
        if not hs:
            return None
        code = max(hs, key=lambda h: h[2])[2]
        return {"min": round(min(h[1] for h in hs)), "max": round(max(h[1] for h in hs)), "weather_code": code, "icon": weather_icon(code)}
    w["day"] = day(today) or {"min": round(hours[0][1]), "max": round(hours[0][1]), "weather_code": hours[0][2], "icon": weather_icon(hours[0][2])}
    w["tomorrow"] = day(today + timedelta(days=1)) or w["day"]
    w["_tz"] = str(tz)
    w["_hours"] = hours
    return w


def weather_view(raw: dict) -> dict:
    """Public weather payload; hours/halves are computed in the weather location's local time."""
    tz = ZoneInfo(raw.get("_tz", "Europe/Paris"))
    now = datetime.now(tz)
    hours = [(datetime.fromisoformat(t), temp, code) for t, temp, code in raw["_hours"]]
    target = now.date() + (timedelta(days=1) if now.hour >= 18 else timedelta())  # evening → tomorrow
    out = {k: v for k, v in raw.items() if not k.startswith("_")}
    out["halves"] = [{"label": label, **_wx(temp, code)}
                     for label, hour in (("Matin", 9), ("Après-midi", 15))
                     for (t, temp, code) in hours if t.date() == target and t.hour == hour]
    start = now.replace(minute=0, second=0, microsecond=0)
    out["hourly"] = [{"label": f"{t.hour}h", **_wx(temp, code)} for t, temp, code in hours if t >= start][:8]
    out["precip"] = precip_text([(t, code) for t, temp, code in hours if start <= t < start + timedelta(hours=12)])
    # V14 (Chevet, « Pluie dans l'heure ») : la pluie de l'heure en cours ou de la suivante
    out["rain_hour"] = precip_text([(t, code) for t, temp, code in hours if start <= t < start + timedelta(hours=2)])
    return out




# ---------------------------------------------------------------- traffic alerts
def _strip_html(s: str) -> str:
    return clean_alert_text(s)  # balises et entités (« P&#233;riode » → « Période »)


def alert_level(effect: str, kind: str, upcoming: bool) -> int:
    """Gravité pour l'appli : 0 info ou travaux à venir (rose), 1 perturbation (rouge), 2 très perturbé (rouge foncé),
    3 trafic interrompu (noir)."""
    if upcoming:
        return 0
    if effect == "NO_SERVICE":
        return 3
    if effect == "SIGNIFICANT_DELAYS":
        return 2
    if effect in ("REDUCED_SERVICE", "MODIFIED_SERVICE", "DETOUR") or kind == "perturbation":
        return 1
    return 0


def _alert_from(d: dict) -> Optional[dict]:
    status = d.get("status")
    upcoming = False
    if status == "future":
        # Only keep works/disruptions starting within the next 48 h
        begins = [p.get("begin") for p in d.get("application_periods", []) or [] if p.get("begin")]
        try:
            first = min(datetime.strptime(b, "%Y%m%dT%H%M%S").replace(tzinfo=PARIS) for b in begins)
        except ValueError:
            return None
        if first - datetime.now(PARIS) > timedelta(hours=48):
            return None
        upcoming = True
    elif status != "active":
        return None
    tags = [t.lower() for t in d.get("tags", []) or []]
    if any(t in ("ascenseur", "escalier mécanique", "escalator") for t in tags):
        return None
    msgs = d.get("messages", []) or []
    title = next((m["text"] for m in msgs if "title" in (m.get("channel", {}).get("types") or [])), None)
    sms = next((m["text"] for m in msgs if "sms" in (m.get("channel", {}).get("types") or [])), None)
    web = next((m["text"] for m in msgs if "web" in (m.get("channel", {}).get("types") or [])), None)
    text = _strip_html(sms or web or title or "")
    if not text and not title:
        return None
    cause = (d.get("cause") or "").lower()
    kind = "travaux" if "travaux" in cause or "travaux" in tags else "perturbation"
    effect = (d.get("severity") or {}).get("effect", "")
    lines = [io["pt_object"]["id"] for io in d.get("impacted_objects", []) or []
             if io.get("pt_object", {}).get("embedded_type") == "line"]
    level = alert_level(effect, kind, upcoming)
    return {"id": d.get("id"), "kind": kind, "effect": effect, "severity": (d.get("severity") or {}).get("name", ""),
            "level": level, "title": _strip_html(title) if title else ("Travaux" if kind == "travaux" else "Perturbation"),
            "text": text[:240], "full": text[:2000], "short": short_alert(text), "tiny": tiny_alert(text), "lines": lines, "upcoming": upcoming,
            "begins": int(first.timestamp()) if upcoming else None,
            "priority": (d.get("severity") or {}).get("priority", 100) + (1000 if upcoming else 0)}


async def _line_alerts(line: Line) -> List[dict]:
    key = f"line_alerts:{line.id}"
    if (c := cache_get(key)) is not None:
        return c
    ttl = await prim_ttl("trafic", key, 300)  # l'info trafic change peu : au plus toutes les 5 min
    if ttl is None:
        return cache_get(key, stale=True) or []
    try:
        # V13 : par l'API « Messages Info Trafic » de PRIM (son propre quota, 30 000/j), même réponse que
        # /v2/navitia/lines/…/line_reports (comparé le 7/12 : 1 ligne, 16 perturbations, 45 Ko), qui prenait sur le
        # quota des itinéraires
        data = await prim_get(f"/v2/navitia/line_reports/lines/{line.id}/line_reports", {"depth": 1, "count": 100})
    except Exception:
        if (old := cache_get(key, stale=True)) is not None:
            return old
        raise
    out = []
    for d in data.get("disruptions", []):
        a = _alert_from(d)
        if a:
            a["line_codes"] = [line.code]
            a["line_labels"] = [line_label(line.code, line.mode)]  # « RER A », « Bus 69 », « M14 »
            out.append(a)
    cache_set(key, out, ttl)
    return out


def _dedupe_alerts(out: List[dict]) -> List[dict]:
    out.sort(key=lambda a: a["priority"])
    seen, uniq = set(), []
    for a in out:
        if a["text"] not in seen:
            seen.add(a["text"])
            uniq.append(a)
    return uniq[:5]


async def lines_alerts(lines: List[Line]) -> List[dict]:
    """Alertes de toutes les lignes affichées (trajet principal + métros, RER et bus ajoutés)."""
    lines = [l for l in {l.id: l for l in lines}.values() if not l.id.startswith("mock:")]
    if prim_key() is None or not lines:
        return []
    try:
        res = await asyncio.gather(*[_line_alerts(l) for l in lines], return_exceptions=True)
        return _dedupe_alerts([a for r in res if isinstance(r, list) for a in r])
    except Exception as e:
        logger.warning("alerts failed: %s", e)
        return []


def shown_lines(p: "Profile") -> List[Line]:
    """Lignes affichées sur l'écran (pour les alertes et le réveil selon le trafic)."""
    if p.transport_count and p.line:
        by_id = {MAIN_ID: p.line, **{x.id: x.line for x in p.extras}}
        order = clean_order(p.stop_order, set(by_id)) + [k for k in by_id if k not in p.stop_order]
        return [by_id[k] for k in order[: profile_shown_count(p)]]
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


async def get_alerts(station: Station, line: Line, scope: str) -> List[dict]:
    if prim_key() is None or station.id.startswith("mock:"):
        return []
    try:
        lines = [line] if scope == "line" else ([line] + [l for l in station.lines if l.id != line.id])
        out: List[dict] = []
        for l in lines:
            out.extend(await _line_alerts(l))
        out.sort(key=lambda a: a["priority"])
        seen, uniq = set(), []
        for a in out:
            if a["text"] not in seen:
                seen.add(a["text"])
                uniq.append(a)
        return uniq[:5]
    except Exception as e:
        logger.warning("alerts failed: %s", e)
        return []


# ---------------------------------------------------------------- Vélib' (open data GBFS, sans clé)
VELIB_BASE = os.environ.get("VELIB_GBFS_BASE", "https://velib-metropole-opendata.smovengo.cloud/opendata/Velib_Metropole")
MOCK_VELIB = [
    ("16107", "Benjamin Godard - Victor Hugo", 48.8656, 2.2754), ("11104", "Charonne - Robert et Sonia Delaunay", 48.8554, 2.3926),
    ("12109", "Nation - Fabre d'Églantine", 48.8476, 2.3962), ("4005", "Hôtel de Ville", 48.8567, 2.3518),
    ("1001", "Châtelet - Rivoli", 48.8590, 2.3470), ("11025", "Bastille - Roquette", 48.8540, 2.3712),
    ("12001", "Gare de Lyon - Diderot", 48.8455, 2.3740), ("5110", "Place Monge", 48.8427, 2.3523),
]


async def velib_feed(name: str, ttl: int) -> List[dict]:
    key = f"velib:{name}"
    if (c := cache_get(key)) is not None:
        return c
    async with httpx.AsyncClient(timeout=8) as hc:
        r = await hc.get(f"{VELIB_BASE}/{name}.json")
        r.raise_for_status()
        stations = r.json()["data"]["stations"]
    cache_set(key, stations, ttl)
    return stations


def mock_velib(station_id: str) -> Optional[dict]:
    for sid, name, lat, lon in MOCK_VELIB:
        if sid == station_id:
            seed = int(hashlib.md5(f"{sid}{datetime.now(PARIS):%Y%m%d%H}".encode()).hexdigest(), 16)
            return {"id": sid, "name": name, "lat": lat, "lon": lon, "mechanical": seed % 9, "ebike": (seed // 9) % 5,
                    "docks": 4 + (seed // 45) % 18, "ok": True, "demo": True}
    return None


async def velib_station(station_id: str) -> Optional[dict]:
    try:
        info = {str(x["station_id"]): x for x in await velib_feed("station_information", 3600)}
        status = {str(x["station_id"]): x for x in await velib_feed("station_status", 60)}
        if station_id in info:
            return velib_view(info[station_id], status.get(station_id))
    except Exception as e:
        logger.warning("Vélib' indisponible : %s", e)
    return mock_velib(station_id)


@api_router.get("/velib/nearby")
async def velib_nearby(lat: float, lon: float):
    """Les 3 stations Vélib' les plus proches, avec les vélos disponibles."""
    demo = False
    try:
        info = await velib_feed("station_information", 3600)
        status = {str(x["station_id"]): x for x in await velib_feed("station_status", 60)}
        near = sorted(info, key=lambda x: haversine_m(lat, lon, x["lat"], x["lon"]))[:3]
        out = [velib_view(x, status.get(str(x["station_id"]))) for x in near]
    except Exception as e:
        logger.warning("Vélib' indisponible, données de démonstration : %s", e)
        demo = True
        near = sorted(MOCK_VELIB, key=lambda m: haversine_m(lat, lon, m[2], m[3]))[:3]
        out = [mock_velib(m[0]) for m in near]
    for v in out:
        v["distance_m"] = round(haversine_m(lat, lon, v["lat"], v["lon"]))
        v["walk_minutes"] = walk_minutes(v["distance_m"])
    return {"demo": demo, "stations": out}


# ---------------------------------------------------------------- agenda, anniversaires, soleil, absence
DAYS_SHORT = ["lun.", "mar.", "mer.", "jeu.", "ven.", "sam.", "dim."]


AQI_LEVELS = [(20, "Bon"), (40, "Correct"), (60, "Moyen"), (80, "Médiocre"), (100, "Mauvais"), (10_000, "Très mauvais")]
POLLENS = {"grass_pollen": "Graminées", "birch_pollen": "Bouleau", "alder_pollen": "Aulne", "olive_pollen": "Olivier",
           "ragweed_pollen": "Ambroisie", "mugwort_pollen": "Armoise"}


async def air_view(lat: float, lon: float) -> dict:
    """Qualité de l'air (indice européen, Open-Meteo, sans clé) et pollens présents."""
    key = f"air:{round(lat, 2)}:{round(lon, 2)}"
    if (c := cache_get(key)) is not None:
        return c
    out = {"label": "Qualité de l'air", "g": "w", "empty": "Indisponible pour le moment"}
    try:
        async with httpx.AsyncClient(timeout=8) as hc:
            r = await hc.get("https://air-quality-api.open-meteo.com/v1/air-quality",
                             params={"latitude": lat, "longitude": lon, "timezone": "auto",
                                     "current": "european_aqi,pm2_5,pm10," + ",".join(POLLENS)})
        cur = r.json().get("current") or {}
        aqi = cur.get("european_aqi")
        if aqi is not None:
            word = next(w for lim, w in AQI_LEVELS if aqi <= lim)
            rows = []
            for k, name in POLLENS.items():
                v = cur.get(k)
                if v and v >= 10:  # grains/m³ : au-dessus de 10, ça se sent
                    rows.append({"l": name, "r": "élevé" if v >= 50 else "moyen"})
            pm = cur.get("pm2_5")
            out = {"label": "Qualité de l'air", "g": "w", "right": f"indice {round(aqi)}", "hero": word,
                   "heroSub": f"Indice {round(aqi)}" + (f" · PM2,5 {round(pm)} µg/m³" if pm is not None else ""),
                   "rows": rows or [{"l": "Pollens", "r": "faibles"}], "strip": f"Air : {word.lower()} ({round(aqi)})"
                   + (f" · {rows[0]['l']} {rows[0]['r']}" if rows else "")}
        cache_set(key, out, 1800)
    except Exception as e:  # noqa: BLE001
        logger.info("air quality failed: %s", e)
    return out


HOLIDAY_NAMES = {(1, 1): "Jour de l'an", (5, 1): "Fête du travail", (5, 8): "Victoire 1945", (7, 14): "Fête nationale",
                 (8, 15): "Assomption", (11, 1): "Toussaint", (11, 11): "Armistice", (12, 25): "Noël"}


def french_holidays(year: int) -> list:
    e = easter(year)
    out = [(datetime(year, m, d).date(), n) for (m, d), n in HOLIDAY_NAMES.items()]
    out += [(e + timedelta(days=1), "Lundi de Pâques"), (e + timedelta(days=39), "Ascension"), (e + timedelta(days=50), "Lundi de Pentecôte")]
    return sorted(out)


def _in_days(n: int) -> str:
    return "aujourd'hui" if n == 0 else "demain" if n == 1 else f"dans {n} jours"


async def school_holidays(zone: str, today) -> list:
    """Vacances scolaires (zone A, B ou C) : calendrier officiel de l'Éducation nationale, gardé une journée."""
    key = f"vacances:{zone}:{today.isoformat()}"
    if (c := cache_get(key)) is not None:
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
        cache_set(key, out, 86400)
    except Exception as e:  # noqa: BLE001
        logger.info("vacances scolaires : %s", e)
    return out


async def holiday_view(today, zone: str) -> dict:
    zone = zone if zone in ("A", "B", "C") else "C"
    days = [(d, n) for d, n in french_holidays(today.year) + french_holidays(today.year + 1) if d >= today][:3]
    for d, n in await school_holidays(zone, today):
        if d >= today - timedelta(days=16):
            days.append((d, n))
    days.sort()
    rows = [{"l": n, "r": _in_days((d - today).days) if d >= today else "en cours"} for d, n in days[:5]]
    first = days[0] if days else None
    out = {"label": "Fériés et vacances", "g": "c", "right": f"zone {zone}", "rows": rows[1:] if first else [],
           "empty": "Rien à venir"}
    if first:
        n = (first[0] - today).days
        out["hero"] = first[1]
        out["heroSub"] = f"{DAYS_LONG[first[0].weekday()]} {first[0].day} {MONTHS_FR[first[0].month - 1]} · {_in_days(n)}" if n >= 0 else "en cours"
        out["strip"] = f"{first[1]} {_in_days(n)}" if n >= 0 else f"{first[1]} : en cours"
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
    return {"title": title, "days": days, "date": f"{DAYS_SHORT[target.weekday()]} {target.day} {MONTHS_FR[target.month - 1]}"}


def agenda_view(events: list, now: datetime, tz, limit: int = 4, hours: int = 36) -> list:
    """Prochains rendez-vous, prêts à dessiner : « 14:30 », « Demain » (ou « jeu. 6 »), titre."""
    out = []
    found = upcoming_events(events, int(now.timestamp()), hours * 3600, 60)
    found.sort(key=lambda e: (datetime.fromtimestamp(e["start"], tz).date(), not e.get("all_day", False), e["start"]))
    for e in found[:limit]:
        start = datetime.fromtimestamp(e["start"], tz)
        today = now.astimezone(tz).date()
        day = "" if start.date() == today else ("Demain" if start.date() == today + timedelta(days=1)
                                                 else f"{DAYS_SHORT[start.weekday()]} {start.day}")
        out.append({"time": "" if e.get("all_day") else f"{start.hour}:{start.minute:02d}", "day": day,
                    "title": e["title"], "label": event_label(e, now, tz)})
    return out


def wake_time_today(dev: Device, local: datetime) -> datetime:
    """Heure du réveil d'aujourd'hui (ou 7:00 sans réveil) : début de la fenêtre « au réveil »."""
    best = None
    for a in dev.alarms:
        if a.enabled and local.weekday() in a.days:
            h, m = map(int, a.time.split(":"))
            t = local.replace(hour=h, minute=m, second=0, microsecond=0)
            best = t if best is None or t < best else best
    return best or local.replace(hour=7, minute=0, second=0, microsecond=0)


def day_band(dev: Device, now: datetime, tz, shown: tuple = ()) -> Optional[str]:
    """Petit texte du jour posé sur le trait de l'écran : un anniversaire, sinon le prochain rendez-vous d'aujourd'hui.
    `shown` : cases déjà à l'écran (« agenda », « birthday ») : on ne répète pas ce qu'elles disent."""
    local = now.astimezone(tz)
    if dev.birthday_display != "never" and "birthday" not in shown:
        txt = birthday_text(birthdays_on([b.model_dump() for b in dev.birthdays], local.date()))
        if txt:
            start = wake_time_today(dev, local)
            if dev.birthday_display == "day" or start <= local < start + timedelta(hours=1):
                return txt
    if dev.agenda_on_screen and "agenda" not in shown:
        for e in upcoming_events([x.model_dump() for x in dev.agenda], int(now.timestamp()), 12 * 3600, 3):
            st = datetime.fromtimestamp(e["start"], tz)
            if st.date() == local.date() and (e.get("all_day") or st >= local - timedelta(minutes=10)):
                return event_label(e, now, tz)
    special = SPECIAL_DAYS.get((local.month, local.day))  # petites surprises du calendrier
    if special:
        return special
    if dev.quote_of_day:
        return quote_of_day(local.date())
    return None


def sun_view(p: Profile, now: datetime) -> Optional[dict]:
    src = p.address or p.station
    if not src:
        return None
    tz = ZoneInfo(p.timezone)
    rise, sset = sun_times(src.lat, src.lon, now.astimezone(tz).date(), tz)
    if not rise or not sset:
        return None
    local = now.astimezone(tz)
    return {"rise": f"{rise.hour}:{rise.minute:02d}", "set": f"{sset.hour}:{sset.minute:02d}", "night": not (rise <= local < sset)}


def away_view(dev: Device, now: datetime, tz) -> Optional[dict]:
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


FIRMWARE_DIR = ROOT_DIR.parent / "esp32" / "build"


def firmware_latest() -> Optional[int]:
    """Version du programme compilé par GitHub (esp32/build/version.txt), None s'il n'y en a pas encore."""
    try:
        return int((FIRMWARE_DIR / "version.txt").read_text().strip())
    except (OSError, ValueError):
        return None


PIN_SALT = os.environ.get("PIN_SALT", "quai-d-heure")
_pin_fails: dict[str, list] = {}


def _pin_fail(did: str, fails: list) -> None:
    """V14 (sécurité, point 11) : une erreur de code PIN est aussi écrite en base : avant, la mémoire du serveur
    seule la gardait, et chaque redémarrage (une mise à jour du serveur) remettait le compteur des 30 essais par jour à zéro."""
    now = time.time()
    _pin_fails[did] = fails + [now]
    try:
        asyncio.get_running_loop().create_task(db.pin_fails.update_one(
            {"_id": did}, {"$set": {"t": _pin_fails[did][-40:], "at": datetime.now(timezone.utc)}}, upsert=True))
    except RuntimeError:  # pas de boucle (outils hors serveur) : la mémoire suffit
        pass


async def load_pin_fails() -> None:
    """Au démarrage : les erreurs des dernières 24 h reviennent en mémoire."""
    since = time.time() - 86400
    async for d in db.pin_fails.find({}):
        t = [x for x in d.get("t", []) if isinstance(x, (int, float)) and x > since]
        if t:
            _pin_fails[d["_id"]] = t


def pin_hash(device_id: str, pin: str) -> str:
    return hashlib.sha256(f"{PIN_SALT}:{device_id}:{pin}".encode()).hexdigest()


def check_pin(dev: Device, x_pin: Optional[str]) -> None:
    """Code PIN facultatif : sans lui, on ne peut ni lire ni régler l'objet depuis l'appli. 10 erreurs → 10 min de pause.
    Un compte qui a relié l'écran (ou avec qui il est partagé) n'a pas besoin du code."""
    if not dev.pin_hash:
        return
    acc = CALLER.get()
    # V11 (Q01) : un partage par e-mail ne compte que pour un compte dont l'adresse est confirmée (sinon, créer un compte
    # avec l'adresse de quelqu'un d'autre ouvrait ses écrans partagés)
    if acc and (acc["a"] in dev.account_ids or (acc.get("ok") and any(sh.email == acc["e"] for sh in dev.shares))):
        return
    fails = [t for t in _pin_fails.get(dev.device_id, []) if t > time.time() - 86400]
    if guard.pin_locked(fails):
        raise HTTPException(429, "Too many attempts")
    if not x_pin or not hmac.compare_digest(pin_hash(dev.device_id, x_pin), dev.pin_hash):
        if x_pin:
            _pin_fail(dev.device_id, fails)
        raise HTTPException(403, "PIN required")


_unknown_codes = guard.UnknownCodes()


def note_unknown_code(ip: str, code: str) -> None:
    """Quelqu'un essaie des codes au hasard : au-delà de 30 codes inconnus DIFFÉRENTS en 10 min, on le fait patienter.
    V10 : le même code redemandé ne compte qu'une fois, et le message (« Slow down ») n'est pas celui du code PIN
    (« Too many attempts »), pour que l'appli n'ouvre plus l'écran du code à tort (voir guard.py)."""
    if not guard.local(ip) and _unknown_codes.note(ip, code):
        raise HTTPException(429, guard.SLOW_DOWN)


def caller_ip(request: Optional[Request]) -> str:
    try:
        return guard.client_ip(request.headers.get("x-forwarded-for"), request.client.host if request.client else None)
    except Exception:
        _quiet()  # V14 (STAB-01) : comptée, plus avalée sans trace
        return "?"


# ---------------------------------------------------------------- devices
async def load_device(device_id: str, request: Optional[Request] = None) -> Device:
    doc = await db.devices.find_one({"device_id": device_id.upper()})
    if not doc:
        if await device_deleted(device_id):  # 10.0 : supprimé pour de bon (410), à distinguer d'un code inconnu (404)
            raise HTTPException(410, "Cet écran a été supprimé")
        if request is not None:
            note_unknown_code(caller_ip(request), device_id)
        raise HTTPException(404, "Device not found")
    dev = Device.from_mongo(doc)
    if not doc.get("places_v"):  # lieux 4.0 : migration enregistrée une fois
        upd: dict[str, Any] = {"places": [x.model_dump() for x in dev.places], "places_v": 1}
        if isinstance(doc.get("profiles"), dict) and "home" in doc["profiles"]:
            upd.update({"active_profile": "home", "auto_switch": False, "profiles.home": dev.profiles["home"].model_dump(by_alias=True)})
        await db.devices.update_one({"_id": ObjectId(dev.id)}, {"$set": upd})
    return dev


async def save_diff(dev: Device, before: dict) -> None:
    """Enregistre seulement ce qui a changé (champ par champ, profil par profil). Deux réglages envoyés en même temps
    (l'agenda du téléphone et une ligne ajoutée, par exemple) ne s'effacent plus l'un l'autre."""
    after = dev.to_mongo()
    sets: dict[str, Any] = {}
    for k, v in after.items():
        if k == "_id":
            continue
        old = before.get(k)
        if k == "profiles" and isinstance(v, dict) and isinstance(old, dict):
            for pk, pv in v.items():
                if old.get(pk) != pv:
                    sets[f"profiles.{pk}"] = pv
        elif old != v:
            sets[k] = v
    if sets:
        await db.devices.update_one({"_id": ObjectId(dev.id)}, {"$set": sets})


def device_public(d: Device) -> dict:
    out = d.model_dump(exclude={"id", "battery_log", "pin_hash", "account_ids", "google", "spotify"})
    out["spotify"] = {"linked": True, "name": d.spotify.get("name", "")} if d.spotify and d.spotify.get("refresh") else {"linked": False}
    out["pin_set"] = bool(d.pin_hash)
    out["google"] = {"linked": True, "email": d.google.email, "lists": d.google.lists} if d.google and d.google.refresh_token else {"linked": False}
    out["firmware_latest"] = firmware_latest()
    out["battery_estimate"] = battery_estimate(d.battery_log, datetime.now(PARIS))
    out["battery_history"] = battery_history(d.battery_log, datetime.now(PARIS))
    # 10.0 : l'objet a-t-il lu les réveils tels qu'ils sont maintenant ? (écran « Diagnostic du réveil »)
    out["alarm_sync"] = alarm_logic.alarm_sync_state(alarm_logic.as_dicts(d.alarms), d.alarm_seen, d.last_seen)
    return out


def effective_screen(dev: Device, now: datetime) -> tuple[str, str, Optional[datetime]]:
    """Écran à afficher maintenant : choix manuel, ou planning « écran selon l'heure » (sauf choix manuel récent)."""
    sch = dev.screen_schedule
    if not sch.enabled:
        return dev.display_mode, dev.clock_style, None
    mode, nxt = scheduled_screen(sch.model_dump(), now.astimezone(PARIS))
    if dev.screen_override_until and pause_remaining_minutes(dev.screen_override_until, now) is not None:
        return dev.display_mode, dev.clock_style, nxt
    return mode, dev.clock_style, nxt


def manual_screen_change(dev: Device, mode: str, now: datetime) -> None:
    """Choix à la main (appli ou bouton) : il reste prioritaire jusqu'au prochain changement prévu par le planning."""
    dev.display_mode = mode
    if dev.screen_schedule.enabled:
        _, nxt = scheduled_screen(dev.screen_schedule.model_dump(), now.astimezone(PARIS))
        dev.screen_override_until = nxt.isoformat() if nxt else None


_new_devices = guard.Window(12, 3600)  # V11 (Q01) : au plus 12 nouveaux écrans par heure depuis une même adresse


@api_router.post("/devices/{device_id}")
async def register_device(device_id: str, request: Request = None, x_pin: Optional[str] = Header(default=None)):
    device_id = device_id.upper()
    if not re.fullmatch(r"[A-Z0-9]{6}", device_id):
        raise HTTPException(400, "Invalid pairing code")
    doc = await db.devices.find_one({"device_id": device_id})
    if not doc:
        if await device_deleted(device_id):  # 10.0 : un écran supprimé ne renaît pas d'un téléphone qui l'avait gardé
            raise HTTPException(410, "Cet écran a été supprimé")
        ip = caller_ip(request) if request is not None else "?"
        if not guard.local(ip) and _new_devices.hit(ip):  # sinon on remplissait la base de faux écrans
            raise HTTPException(429, guard.SLOW_DOWN)
        dev = Device(device_id=device_id)
        await db.devices.insert_one(dev.to_mongo())
        doc = await db.devices.find_one({"device_id": device_id})
    dev = Device.from_mongo(doc)
    check_pin(dev, x_pin)
    return device_public(dev)


@api_router.get("/devices/{device_id}")
async def get_device(device_id: str, request: Request = None, x_pin: Optional[str] = Header(default=None)):
    dev = await load_device(device_id, request)
    check_pin(dev, x_pin)
    return device_public(dev)


@api_router.put("/devices/{device_id}")
async def update_device(device_id: str, body: DeviceUpdate, request: Request = None, x_pin: Optional[str] = Header(default=None)):
    dev = await load_device(device_id, request)
    check_pin(dev, x_pin)
    mark_live(dev.device_id)
    before = dev.to_mongo()
    # V11 suite, point 4 : une gare (ou un onglet) qui change → son tableau se prépare tout de suite, pour que l'objet,
    # à son prochain passage, n'attende pas le chargement des horaires
    if body.gare:
        asyncio.create_task(gare_rows(body.gare.id, datetime.now(PARIS), body.gare.board, body.gare.trains))
    if body.active_profile:
        dev.active_profile = body.active_profile
    now = datetime.now(PARIS)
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
        dev.pin_hash = pin_hash(dev.device_id, body.new_pin) if body.new_pin else None
    if body.screen_schedule is not None:
        dev.screen_schedule = body.screen_schedule
        dev.screen_override_until = None
    if body.display_mode is not None:
        manual_screen_change(dev, body.display_mode, now)
    if body.alarms is not None:
        ids = [a.id for a in body.alarms]
        if len(set(ids)) != len(ids):
            raise HTTPException(422, "Duplicate alarm id")
        new_alarms = alarm_logic.mark_user_off(alarm_logic.as_dicts(dev.alarms), alarm_logic.as_dicts(body.alarms))
        new_alarms = [Alarm(**a) for a in new_alarms]
        if dev.follow_phone_alarm:
            # 10.0 : la liste de l'appli a pu être chargée avant que le téléphone change son réveil : l'heure et les jours
            # du réveil « Téléphone » restent ceux reçus du téléphone (avant, l'objet sonnait à l'ancienne heure)
            new_alarms = [Alarm(**a) for a in alarm_logic.merge_phone_alarm(alarm_logic.as_dicts(dev.alarms),
                                                                             alarm_logic.as_dicts(new_alarms))]
        # V13 (point 32) : un réveil de trajet changé (ou retiré) refait son plan du jour
        old_trips = {a.id: (a.trip.model_dump() if a.trip else None) for a in dev.alarms}
        for a in new_alarms:
            if old_trips.get(a.id) != (a.trip.model_dump() if a.trip else None) or a.time != next((x.time for x in dev.alarms if x.id == a.id), a.time):
                dev.trip_plans.pop(a.id, None)
        dev.trip_plans = {k: v for k, v in dev.trip_plans.items() if any(a.id == k and a.trip for a in new_alarms)}
        dev.alarms = new_alarms
        dev.alarm = new_alarms[0] if new_alarms else Alarm()
    if body.clean_now:
        dev.clean_request_at = int(now.timestamp())
    if body.message_text is not None:
        txt = body.message_text.strip()
        minutes = 60 * 24 * 365 if body.message_forever else (body.message_minutes or 180)
        dev.message = (Message(text=txt, sender=(body.message_sender or "").strip(),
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
        dev.night_skip_until = (datetime.now(PARIS) + timedelta(minutes=body.night_skip_minutes)).isoformat() if body.night_skip_minutes else None
    if body.pause_minutes is not None:
        dev.paused_until = (datetime.now(PARIS) + timedelta(minutes=body.pause_minutes)).isoformat() if body.pause_minutes else None
    if body.alarm is not None and body.alarms is None:  # ancien format : un seul réveil (ignoré s'il vient avec la liste)
        dev.alarm = body.alarm
        dev.alarms = [body.alarm.model_copy(update={"id": dev.alarms[0].id if dev.alarms else body.alarm.id})] + dev.alarms[1:]
    if body.profile_key and body.profile is not None:
        current = dev.profiles.get(body.profile_key, Profile(transport_count=1)).model_dump()
        current.update(body.profile)
        try:
            dev.profiles[body.profile_key] = Profile.model_validate(current)
        except ValidationError as e:
            raise HTTPException(422, e.errors(include_url=False, include_context=False))
    if body.places is not None:
        set_places(dev, body.places)
    if body.mail_on is False:  # mails déliés : plus rien n'en reste sur le serveur
        dev.mail = []
    if body.messages_on is False:  # messages déliés : pareil
        dev.messages = []
    await save_diff(dev, before)
    return device_public(dev)


async def record_status(dev: Device, battery_level: Optional[int], wifi_ok: bool, extra: Optional[dict] = None) -> Optional[int]:
    """Enregistre l'état envoyé par l'objet. Renvoie le niveau de batterie arrondi par paliers de 20 %."""
    if battery_level is None:  # carte sans mesure : on garde la dernière valeur connue
        level = dev.battery_level
    else:
        level = int(math.floor(battery_level / 20 + 0.5) * 20)
    update = {"battery_level": level, "wifi_ok": wifi_ok, "last_seen": datetime.now(timezone.utc).isoformat(), **(extra or {})}
    if battery_level is not None:  # valeur brute (non arrondie) pour estimer l'autonomie
        update["battery_log"] = append_battery_log(dev.battery_log, datetime.now(PARIS), battery_level)
    await db.devices.update_one({"_id": ObjectId(dev.id)}, {"$set": update})
    for k, v in update.items():
        setattr(dev, k, v)
    return level


@api_router.post("/device/{device_id}/status")
async def device_status(device_id: str, body: StatusIn, request: Request = None):
    dev = await load_device(device_id, request)
    level = await record_status(dev, body.battery_level, body.wifi_ok)
    return {"ok": True, "battery_level": level, "wifi_ok": body.wifi_ok}


@api_router.post("/device/{device_id}/mode")
async def device_mode(device_id: str, body: ModeIn, request: Request = None):
    """Appelé par le bouton de l'objet pour changer d'affichage (Transports ↔ Horloge)."""
    dev = await load_device(device_id, request)
    manual_screen_change(dev, body.display_mode, datetime.now(PARIS))
    update = {"display_mode": dev.display_mode, "screen_override_until": dev.screen_override_until}
    if body.clock_style:
        update["clock_style"] = body.clock_style
    await db.devices.update_one({"_id": ObjectId(dev.id)}, {"$set": update})
    return {"ok": True, **{k: v for k, v in update.items() if k != "screen_override_until"}}


# ---------------------------------------------------------------- stations
def idf_none_near(lat: float, lon: float, mode: str) -> bool:
    """Aucune station de ce mode (métro, RER, train, tram) dans le rayon de recherche, d'après l'index local d'IDFM
    (avec 25 % de marge) ? Faux si l'index n'est pas là : on demande alors à PRIM comme avant."""
    ix = stop_index("idf")
    if not ix:
        return False
    reach = MODE_META[mode]["radius"] * 1.25
    dlat = reach / 111000
    for k, st in ix.stations.items():
        if abs(st["lat"] - lat) > dlat or haversine_m(lat, lon, st["lat"], st["lon"]) > reach:
            continue
        for x in ix.station_lines(k):
            code = x["code"][1:] if x["mode"] == "metro" and re.fullmatch(r"M\d+b?", x["code"]) else x["code"]
            if repair_mode(code, x["mode"]) == mode:
                return False
    return True


@api_router.get("/stations/nearby")
async def stations_nearby(lat: float, lon: float, mode: Mode = "metro"):
    nets = networks_at(lat, lon)
    if nets[0] != "idf":  # Nancy, Nice, Lausanne… : leur propre source d'horaires ; aux frontières (Monaco, Menton,
        # Nice), les réseaux voisins qui desservent aussi l'endroit sont ajoutés
        first = await other_nearby(nets[0], lat, lon, mode)
        for other in [n for n in nets[1:3] if n != "idf"]:
            try:
                more = await other_nearby(other, lat, lon, mode)
            except Exception:  # noqa: BLE001
                _quiet()  # V14 (STAB-01) : comptée, plus avalée sans trace
                continue
            if more.get("demo") or more.get("loading"):
                continue
            seen = {st["id"] for st in first["stations"]}
            first["stations"] = sorted(first["stations"] + [st for st in more["stations"] if st["id"] not in seen], key=lambda st: st["distance_m"])
        return first
    demo = prim_key() is None
    stations: List[Station] = []
    key = f"nearby:{round(lat, 3)}:{round(lon, 3)}:{mode}"  # les arrêts ne bougent pas : un appel PRIM par jour suffit
    if not demo and (hit := cache_get(key)) is not None:
        stations = hit
    elif not demo and mode != "bus" and idf_none_near(lat, lon, mode):
        # V10 (vitesse) : l'index des stations d'IDFM dit qu'il n'y a aucune gare de ce mode à portée — inutile
        # d'attendre PRIM (jusqu'à 6 s pour le RER : deux questions de suite quand la première revient vide)
        cache_set(key, [], 86400)
    elif not demo:
        try:
            stations = await prim_nearby(lat, lon, mode)
            cache_set(key, stations, 86400)
        except Exception as e:
            logger.warning("PRIM nearby (%s) failed: %s", mode, e)
            demo = True
    if demo:
        stations = mock_nearby(lat, lon, mode)
    return {"demo": demo, "mode": mode, "stations": [
        {**s.model_dump(), "walk_minutes": walk_minutes(s.distance_m)} for s in stations]}


# ---------------------------------------------------------------- carte (8.0)
MAP_RANK = {"metro": 0, "rer": 1, "train": 2, "tram": 3, "bus": 4}


def _map_station(sid: str, name: str, lat: float, lon: float, lines: list, d: float) -> dict:
    lines = sorted(lines, key=lambda l: (MAP_RANK.get(l.get("mode") or "bus", 5), len(l.get("code") or ""), l.get("code") or ""))
    return {"id": sid, "name": name, "lat": lat, "lon": lon, "distance_m": round(d),
            "modes": sorted({l.get("mode") or "bus" for l in lines}, key=lambda m: MAP_RANK.get(m, 5)),
            "lines": [{k: l.get(k) for k in ("id", "code", "color", "text_color", "mode")} for l in lines[:10]]}


async def _map_sncf(net: str, lat: float, lon: float, r: float) -> list:
    """V14 (TRAIN-01) : les gares du fichier SNCF national autour d'un point (seulement celles où passent des trains)."""
    return [st for st in await _map_gtfs(net, lat, lon, r) if "train" in st["modes"]]


def prefer_sncf_gares(stations: list, sn: str) -> list:
    """V14 (TRAIN-01) : un arrêt d'un autre réseau qui n'a que des trains (une « gare » d'un réseau régional, souvent sans
    horaires lisibles) à moins de 300 m d'une gare SNCF : c'est la même gare, on garde celle de la SNCF."""
    gares = [st for st in stations if st["id"].startswith(f"gtfs:{sn}:")]
    if not gares:
        return stations
    out = []
    for st in stations:
        if not st["id"].startswith(f"gtfs:{sn}:") and st["modes"] and all(m == "train" for m in st["modes"]) \
                and any(haversine_m(st["lat"], st["lon"], g["lat"], g["lon"]) <= 300 for g in gares):
            continue
        out.append(st)
    return out


async def _map_gtfs(net: str, lat: float, lon: float, r: float) -> list:
    try:
        g = stop_index(net) or await gtfs_net(net, wait=0)
    except Exception:  # noqa: BLE001  (réseau pas encore chargé : la carte redemandera)
        _quiet()  # V14 (STAB-01) : comptée, plus avalée sans trace
        return []
    out = []
    for k, st in g.stations.items():
        d = haversine_m(lat, lon, st["lat"], st["lon"])
        if d <= r:
            ls = g.station_lines(k)
            if ls:
                out.append(_map_station(f"gtfs:{net}:{k}", st["name"], st["lat"], st["lon"], [gtfs_line(net, x).model_dump() for x in ls], d))
    return out


def _station_net(sid: str) -> str:
    return sid.split(":", 2)[1] if sid.startswith("gtfs:") else "idf"


def _name_key(name: str) -> str:
    import unicodedata
    t = unicodedata.normalize("NFKD", name or "").encode("ascii", "ignore").decode().lower()
    return "".join(ch for ch in t if ch.isalnum())


def drop_cross_network_dupes(stations: list, primary: Optional[set] = None) -> list:
    """V14 (lot 1, MAP-04, 20/12 : trois « Hôtel de Ville » à Bordeaux, venus du réseau de la ville et de celui de la
    région) : une station d'un réseau secondaire (région, car, train) qui porte le même nom qu'une station d'un réseau
    de ville à moins de 150 m est la même station : on ne garde que celle du réseau de la ville."""
    primary = primary if primary is not None else set(HEAVY_NETWORKS)
    main = [st for st in stations if _station_net(st["id"]) in primary]
    if not main:
        return stations
    keys = [(_name_key(st["name"]), st["lat"], st["lon"]) for st in main]
    out = []
    for st in stations:
        if _station_net(st["id"]) not in primary:
            k = _name_key(st["name"])
            if any(k == mk and haversine_m(st["lat"], st["lon"], la, lo) <= 150 for mk, la, lo in keys):
                continue
        out.append(st)
    return out


async def _map_idf(lat: float, lon: float, r: float) -> list:
    """Île-de-France : l'index des stations (fait par GitHub d'après le GTFS d'IDFM, identifiants de PRIM), sinon PRIM
    mode par mode (moins complet, compté dans le quota)."""
    ix = stop_index("idf")
    if ix:
        out = []
        for k, st in ix.stations.items():
            d = haversine_m(lat, lon, st["lat"], st["lon"])
            if d <= r:
                ls = []
                for x in ix.station_lines(k):
                    code = x["code"][1:] if x["mode"] == "metro" and re.fullmatch(r"M\d+b?", x["code"]) else x["code"]  # « M1 » → « 1 »
                    ls.append({"id": f"line:{x['id']}", "code": code, "color": x["color"], "text_color": x["text_color"], "mode": repair_mode(code, x["mode"])})
                if ls:
                    # l'identifiant du fichier d'IDFM ; PRIM le retrouve au moment de choisir (resolve_idfmap)
                    o = _map_station(f"idfmap:{k}", st["name"], st["lat"], st["lon"], ls, d)
                    o["all"] = ls
                    out.append(o)
        # une même station en deux zones d'arrêt (le métro et le bus d'« Abbesses ») : un seul point, toutes ses lignes,
        # sous l'identifiant de celle qui a le plus de lignes lourdes (métro, RER, train, tram)
        out.sort(key=lambda o: (-sum(1 for x in o["lines"] if x["mode"] != "bus"), -len(o["lines"])))
        merged: list = []
        by_name: dict = defaultdict(list)
        for o in out:
            same = by_name[norm(o["name"])]
            twin = next((m for m in same if haversine_m(m["lat"], m["lon"], o["lat"], o["lon"]) < 150), None)
            if twin:
                have = {x["id"] for x in twin["all"]}
                twin["all"] += [x for x in o["all"] if x["id"] not in have]
            else:
                merged.append(o)
                same.append(o)
        return [_map_station(m["id"], m["name"], m["lat"], m["lon"], m["all"], m["distance_m"]) for m in merged]
    res = await asyncio.gather(*[stations_nearby(lat, lon, m) for m in ("metro", "rer", "train", "tram", "bus")], return_exceptions=True)
    byid: dict = {}
    for x in res:
        if isinstance(x, Exception):
            continue
        for st in x.get("stations", []):
            if st["distance_m"] > r:
                continue
            o = byid.setdefault(st["id"], {"id": st["id"], "name": st["name"], "lat": st["lat"], "lon": st["lon"], "d": st["distance_m"], "lines": []})
            o["lines"] += [l for l in st.get("lines", []) if l["id"] not in {y["id"] for y in o["lines"]}]
    return [_map_station(o["id"], o["name"], o["lat"], o["lon"], o["lines"], o["d"]) for o in byid.values()]


async def resolve_idfmap(station_id: str, name: str, lat: Optional[float], lon: Optional[float]) -> str:
    """Une station touchée sur la carte en Île-de-France (« idfmap:IDFM:71673 ») → son identifiant PRIM : d'abord le
    même numéro (les grandes stations), sinon la zone d'arrêt de même nom la plus proche."""
    key = f"idfmap:{station_id}"
    if (hit := cache_get(key)) is not None:
        return hit
    raw = station_id.split(":", 1)[1]
    found = None
    try:
        sa = (await prim_get(f"/v2/navitia/stop_areas/stop_area:{raw}", {"depth": 0})).get("stop_areas") or []
        if sa:
            found = sa[0]["id"]
    except Exception:  # noqa: BLE001
        _quiet()  # V14 (STAB-01) : comptée, plus avalée sans trace
        pass
    if not found and lat is not None:
        data = await prim_get(f"/v2/navitia/coord/{lon};{lat}/places_nearby", {"type[]": "stop_area", "distance": 250, "count": 10, "depth": 0})
        best = None
        for p in data.get("places_nearby", []):
            sa = p.get("stop_area") or {}
            if not sa.get("id"):
                continue
            score = (0 if norm(sa.get("name", "")) == norm(name) else 1, float(p.get("distance") or 9999))
            if best is None or score < best[0]:
                best = (score, sa["id"])
        found = best[1] if best else None
    if not found:
        raise HTTPException(404, "Station introuvable")
    cache_set(key, found, 7 * 86400)
    return found


async def _map_ch(lat: float, lon: float, r: float) -> list:
    data = await ch_get("/locations", {"x": lat, "y": lon, "type": "station"})
    out = []
    for st in data.get("stations") or []:
        co = st.get("coordinate") or {}
        if not st.get("id") or co.get("x") is None:
            continue
        d = haversine_m(lat, lon, float(co["x"]), float(co["y"]))
        if d <= r:
            out.append(_map_station(f"ch:{st['id']}", st.get("name", ""), float(co["x"]), float(co["y"]), [], d))
    return out


# ---------------------------------------------------------------- recherche de lieux (9.0, voir geo.py)
_GEO_CACHE: "OrderedDict[str, tuple]" = OrderedDict()
_GEO_CLIENT: Optional[httpx.AsyncClient] = None


GEO_BUDGET = 2.0  # V14, point 1 : secondes au plus pour une recherche de lieux « rapide »


@api_router.get("/geo/search")
async def geo_search(q: str = Query(min_length=2, max_length=120), lat: Optional[float] = Query(default=None, ge=-90, le=90),
                     lon: Optional[float] = Query(default=None, ge=-180, le=180), lang: str = "fr", limit: int = 8,
                     fast: bool = False):
    """Une adresse, une rue, une ville, un sommet, un monument, une gare, un magasin… le meilleur d'IGN et d'OpenStreetMap,
    classé (geo.py). Gardé une heure (même recherche au même endroit). `sources` dit qui a répondu.
    `fast` (V14, point 1, appli 14 et après) : on répond au bout de 2 s avec ce qui est arrivé, sans attendre la source la
    plus lente. Les anciennes versions de l'appli ne l'envoient pas : pour elles, rien ne change."""
    near = {"lat": lat, "lon": lon} if lat is not None and lon is not None else None
    key = f"{geo.norm(q)}|{round((lat or 0) * 50) / 50}|{round((lon or 0) * 50) / 50}|{lang}|{limit}"
    hit = _GEO_CACHE.get(key)
    if hit and time.time() - hit[0] < 3600:
        return {"results": hit[1], "sources": {"ign": True, "poi": True, "osm": True}}
    out = await geo.search_full(_geo_client(), q.strip(), near, (lang or "fr")[:2], max(1, min(limit, 12)), budget=GEO_BUDGET if fast else None)
    cut = "budget" in (out["sources"].get("why") or {}).values()
    if out["results"] and out["sources"]["osm"] and not cut:  # gardée seulement si complète
        _GEO_CACHE[key] = (time.time(), out["results"])
    while len(_GEO_CACHE) > 600:
        _GEO_CACHE.popitem(last=False)
    return out


def _geo_client():
    global _GEO_CLIENT
    if _GEO_CLIENT is None:
        _GEO_CLIENT = httpx.AsyncClient(headers={"User-Agent": "QuaiDHeure/9.0 (+https://optigoing.fr)"}, follow_redirects=True)
    return _GEO_CLIENT


class GeoSearchIn(BaseModel):
    q: str = Field(min_length=2, max_length=120)
    lat: Optional[float] = Field(default=None, ge=-90, le=90)
    lon: Optional[float] = Field(default=None, ge=-180, le=180)
    lang: str = Field(default="fr", max_length=5)
    limit: int = Field(default=8, ge=1, le=12)
    near: List[dict] = Field(default_factory=list, max_length=12)   # réponses de Photon faites par le téléphone
    known: List[dict] = Field(default_factory=list, max_length=12)
    fast: bool = False  # V14, point 1 : voir geo_search


@api_router.post("/geo/search")
async def geo_search_with(body: GeoSearchIn):
    """La même recherche, avec les réponses d'OpenStreetMap (Photon) que le téléphone a obtenues lui-même, quand Photon
    ne répond pas au serveur : IGN est interrogé ici, et tout est classé ensemble."""
    near = {"lat": body.lat, "lon": body.lon} if body.lat is not None and body.lon is not None else None
    feats = lambda xs: [f for f in xs if isinstance(f, dict) and isinstance(f.get("geometry"), dict) and isinstance(f.get("properties"), dict)]
    return await geo.search_full(_geo_client(), body.q.strip(), near, (body.lang or "fr")[:2], body.limit,
                                 photon={"near": feats(body.near), "known": feats(body.known)}, budget=GEO_BUDGET if body.fast else None)


@api_router.get("/map/stops")
async def map_stops(lat: float = Query(ge=-90, le=90), lon: float = Query(ge=-180, le=180), r: float = 800):
    """Les stations autour d'un point, pour la carte : leur nom, leur position, leurs lignes (pastilles), tous modes.
    Les réseaux voisins sont réunis (Monaco, Menton, Nice). 150 au plus, les plus proches."""
    r = max(150.0, min(3000.0, r))
    key = f"map:{round(lat, 3)}:{round(lon, 3)}:{int(r // 100)}"
    if (hit := cache_get(key)) is not None:
        return hit
    nets = networks_at(lat, lon)
    jobs = []
    for net in nets[:3]:
        if net == "idf":
            jobs.append(_map_idf(lat, lon, r))
        elif NETWORKS[net].get("provider") == "gtfs":
            jobs.append(_map_gtfs(net, lat, lon, r))
        elif NETWORKS[net].get("provider") == "ch":
            jobs.append(_map_ch(lat, lon, r))
    # V14 (TRAIN-01, 21/12, Malo : « Gare de Laval : aucun passage », « pas de passage pour les gares en dehors de
    # Paris ») : la gare SNCF (TER, Intercités, TGV, avec les retards en direct) est toujours sur la carte hors
    # d'Île-de-France, même quand le réseau national n'est pas parmi les trois plus proches ; elle remplace les arrêts
    # « gare » des réseaux de car ou de région à moins de 300 m, qui n'avaient pas les trains
    sn = sncf_net()
    if sn and nets[0] != "idf" and sn not in nets[:3] and stop_index(sn):
        jobs.append(_map_sncf(sn, lat, lon, r))
    res = await asyncio.gather(*[asyncio.wait_for(j, 15) for j in jobs], return_exceptions=True)
    out: list = []
    for x in res:
        if not isinstance(x, Exception):
            out += x
    if sn:
        out = prefer_sncf_gares(out, sn)
    out = drop_cross_network_dupes(out)
    # les grandes stations (métro, tram, train) d'abord, puis les arrêts de bus les plus proches
    out.sort(key=lambda st: (0 if any(m != "bus" for m in st["modes"]) else 1, st["distance_m"]))
    out = out[:150]
    hit = {"stations": out, "networks": [n for n in nets[:3]]}
    cache_set(key, hit, 3600 if out else 120)
    return hit


# ---------------------------------------------------------------- V10 : les arrêts de toute une région (stopsdump.py)
_REGION_STOPS: "OrderedDict[str, tuple]" = OrderedDict()
_REGION_LOCKS: dict[str, asyncio.Lock] = {}


async def _region_stops_payload(lat: float, lon: float) -> tuple:
    """Les arrêts des réseaux présents au point (les mêmes que /map/stops, sur tout le réseau), compressés et gardés
    12 h : (gzip, max_age). Fait depuis les index du dépôt (backend/data/stops) : prêt dès le démarrage du serveur."""
    import gzip
    nets = networks_at(lat, lon)[:3]
    key = ",".join(nets)
    hit = _REGION_STOPS.get(key)
    if hit and hit[0] > time.time():
        _REGION_STOPS.move_to_end(key)
        return hit[1], hit[2]
    # V11 (fluidité) : après un redémarrage, la copie du disque sert tout de suite (4,5 s pour Paris sinon) ; si elle a plus
    # de 12 h, une neuve se prépare en arrière-plan.
    disk = _net_disk_get("region:" + key, stale_ok=True)
    if disk:
        old = _net_disk_age("region:" + key) > 10 * 86400
        _REGION_STOPS[key] = (time.time() + (60 if old else 12 * 3600), disk, 6 * 3600)
        if old and (key not in _REGION_REBUILD or _REGION_REBUILD[key].done()):
            _REGION_REBUILD[key] = asyncio.create_task(_region_stops_build(lat, lon, nets, key, force=True))
        return disk, 6 * 3600
    return await _region_stops_build(lat, lon, nets, key)


_REGION_REBUILD: dict[str, asyncio.Task] = {}


async def _region_stops_build(lat: float, lon: float, nets: list, key: str, force: bool = False) -> tuple:
    async with _HEAVY:
        return await _region_stops_build1(lat, lon, nets, key, force)


async def _region_stops_build1(lat: float, lon: float, nets: list, key: str, force: bool = False) -> tuple:
    import gzip
    async with _REGION_LOCKS.setdefault(key, asyncio.Lock()):
        hit = _REGION_STOPS.get(key)
        if hit and hit[0] > time.time() and not force:
            return hit[1], hit[2]
        parts: list = []
        built = ""
        for net in nets:
            try:
                # V11 : avec l'index du dépôt, ces deux fonctions n'attendent rien ; elles tournent à part (un fil à elles,
                # sa propre boucle) pour que le serveur continue de répondre pendant ce long calcul (4,5 s pour Paris)
                if net == "idf":
                    found = await asyncio.to_thread(lambda: asyncio.run(_map_idf(lat, lon, 1e9))) if stop_index("idf") else None
                elif NETWORKS[net].get("provider") == "gtfs" and stop_index(net):
                    found = await asyncio.to_thread(lambda n=net: asyncio.run(_map_gtfs(n, lat, lon, 1e9)))
                else:
                    found = None  # pas d'index (Suisse, réseau pas encore recensé) : la carte demandera au serveur
                ix = stop_index(net)
                built = max(built, str((ix.meta.get("built") if ix else "") or ""))
            except Exception as e:  # noqa: BLE001
                logger.warning("arrêts de la région %s : %s", net, e)
                found = None
            parts.append((net, found))
        # les mêmes stations venues d'un réseau de région, retirées (comme /map/stops)
        allst = [st for _, f in parts if f for st in f]
        keep_ids = {st["id"] for st in drop_cross_network_dupes(allst)}
        parts = [(n, [st for st in f if st["id"] in keep_ids] if f else f) for n, f in parts]
        gz = await asyncio.to_thread(lambda: gzip.compress(json.dumps(stopsdump.pack(parts, built), ensure_ascii=False, separators=(",", ":")).encode(), 6))
        _REGION_STOPS[key] = (time.time() + 12 * 3600, gz, 6 * 3600)
        await asyncio.to_thread(_net_disk_put, "region:" + key, gz)
        while len(_REGION_STOPS) > 12:
            _REGION_STOPS.popitem(last=False)
        return gz, 6 * 3600


@api_router.get("/map/stops/region")
async def map_stops_region(request: Request, lat: float = Query(ge=-90, le=90), lon: float = Query(ge=-180, le=180)):
    """V10 : tous les arrêts de la région (réseaux présents au point), pour que la carte les garde dans le téléphone et
    trouve elle-même ceux autour de la vue, sans attendre le serveur ni le réseau (voir stopsdump.py)."""
    _gtfs_prewarm(lat, lon)
    gz, max_age = await _region_stops_payload(lat, lon)
    return _gz_json(request, gz, max_age)


# ---------------------------------------------------------------- tracés des lignes (10.0, voir lines.py)
# Île-de-France : « Tracés du réseau de transport ferré d'Île-de-France » d'IDFM (Licence Ouverte 2.0, ~3 Mo), téléchargé
# au premier usage et gardé une semaine sur le disque. Les autres réseaux : shapes.txt de leur GTFS (le zip des horaires).
# La carte (src/map/mapHtml.ts) demande elle-même les tracés autour de sa vue : un GeoJSON compressé, mis en cache ici et
# dans le téléphone (Cache-Control), avec les stations des lignes lourdes (les correspondances marquées « hub »).
IDF_TRACES_URLS = (os.environ.get("IDF_TRACES_URL") or "").split() or [
    "https://data.iledefrance-mobilites.fr/api/explore/v2.1/catalog/datasets/traces-du-reseau-ferre-idf/exports/geojson",
    "https://www.data.gouv.fr/api/1/datasets/r/89de0964-ce4d-4546-9ed9-429b7e9b3008",
]
_TRACES: dict[str, tuple[float, Any]] = {}
_TRACES_TASKS: dict[str, asyncio.Task] = {}
_LINES_CACHE: "OrderedDict[str, tuple]" = OrderedDict()
LINE_LEVELS = ((14.5, "fine"), (12.5, "mid"), (0.0, "coarse"))  # zoom de l'appli (tuiles de 256 px) → finesse


MAP_BUILD = os.environ.get("MAP_BUILD", "1") != "0"  # V11 (1/12) : 0 sur le VPS, les cartes viennent de GitHub
_TRACES_SEEN: dict = {}
TRACES_KEEP = int(os.environ.get("TRACES_KEEP") or "4")


def _traces_trim() -> None:
    """V11 (mémoire du serveur) : au plus TRACES_KEEP réseaux de tracés en mémoire en plus de l'Île-de-France, les moins
    récemment servis partent (relevé du 1/12 : 2,9 Go sur 3 et 3 Go sur le disque d'échange, le serveur ne répondait
    plus). Chaque réseau préparé reste sur le disque (copie de la carte) : on n'en a plus besoin pour le servir."""
    others = sorted((k for k in _TRACES if k != "idf"), key=lambda k: _TRACES_SEEN.get(k, 0))
    while len(others) > TRACES_KEEP:
        k = others.pop(0)
        _TRACES.pop(k, None)
        logger.info("Tracés %s oubliés (mémoire)", k)
    import gc
    gc.collect()


def _traces_ttl(net: str) -> int:
    return 7 * 86400 if net == "idf" else 86400


async def line_traces(net: str, wait: float = 0):
    """Les tracés d'un réseau (lines.Traces), ou None s'ils se préparent encore (au plus `wait` secondes d'attente).
    Rechargés en arrière-plan quand ils ont vieilli ; l'ancienne version sert en attendant."""
    hit = _TRACES.get(net)
    _TRACES_SEEN[net] = time.time()
    if hit and time.time() - hit[0] < _traces_ttl(net):
        return hit[1]
    if net not in _TRACES_TASKS or _TRACES_TASKS[net].done():
        _TRACES_TASKS[net] = asyncio.create_task(_traces_load(net))
    if hit:
        return hit[1]
    if wait <= 0:
        return None
    try:
        return await asyncio.wait_for(asyncio.shield(_TRACES_TASKS[net]), wait)
    except Exception:  # noqa: BLE001  (délai dépassé : « loading », la carte redemandera)
        _quiet()  # V14 (STAB-01) : comptée, plus avalée sans trace
        return None


async def _idf_traces_file() -> Path:
    GTFS_DIR.mkdir(parents=True, exist_ok=True)
    f = GTFS_DIR / "idf_traces.geojson"
    if f.exists() and time.time() - f.stat().st_mtime < 7 * 86400 and f.stat().st_size > 1000:
        return f
    err: Optional[Exception] = None
    for u in IDF_TRACES_URLS:
        try:
            tmp = f.with_suffix(".part")
            async with httpx.AsyncClient(timeout=90, follow_redirects=True, headers=UA) as c:
                async with c.stream("GET", u) as r:
                    r.raise_for_status()
                    with open(tmp, "wb") as out:
                        async for chunk in r.aiter_bytes(1 << 20):
                            out.write(chunk)
            if tmp.stat().st_size < 1000:
                raise RuntimeError("fichier vide")
            tmp.replace(f)
            return f
        except Exception as e:  # noqa: BLE001
            err = e
            logger.warning("Tracés IDFM : %s injoignable (%s)", u.split("?")[0], e)
    if f.exists():
        return f
    raise RuntimeError(f"tracés IDFM injoignables : {err}")


def _idf_routes() -> dict:
    """Les lignes d'Île-de-France telles que l'appli les connaît (index des stations), par référence « C01371 »."""
    ix = stop_index("idf")
    out = {}
    for r in (ix.routes.values() if ix else []):
        code = r["code"][1:] if r["mode"] == "metro" and re.fullmatch(r"M\d+b?", r["code"]) else r["code"]
        out[r["id"].split(":")[-1]] = {"id": f"line:{r['id']}", "code": code, "mode": repair_mode(code, r["mode"]),
                                       "color": r["color"], "text_color": r["text_color"]}
    return out


async def _traces_load(net: str):
    import lines as L
    try:
        if net == "idf":
            path = await _idf_traces_file()
            routes = _idf_routes()
            data = await asyncio.to_thread(lambda: L.from_idfm(json.loads(path.read_bytes()), routes, repair_mode))
        elif NETWORKS.get(net, {}).get("provider") == "gtfs":
            path = await _gtfs_zip(net)
            data = await asyncio.to_thread(L.from_gtfs, str(path), L.MODES, lambda rid: f"gtfs:{net}:{rid}", NETWORKS[net].get("remap"))
        else:  # Lausanne (transport.opendata.ch) : pas de tracés publiés
            data = []
        # 16/12 : les vraies voies d'OpenStreetMap quand elles suivent la ligne (fichier préparé par GitHub, workflow
        # Cartes ; absent sur le serveur, qui sert les cartes déjà faites)
        # V14 (MAP-09, 20/12) : pas en Île-de-France, où les tracés officiels d'IDFM sont plus propres (comparé à Étoile,
        # Nanterre et Bécon : jonctions en Y d'origine, pas de voies de service) ; OSM_IDF=1 pour y revenir
        use_osm = net != "idf" or os.environ.get("OSM_IDF") == "1"
        osm = await asyncio.to_thread(L.load_osm, os.environ.get("OSM_ROUTES")) if use_osm else None
        if osm and data:
            n_osm = await asyncio.to_thread(L.refine_osm, data, osm)
            logger.info("Tracés %s : %d lignes sur les voies d'OpenStreetMap", net, n_osm)
        tr = await asyncio.to_thread(L.Traces, data)
        _TRACES[net] = (time.time(), tr)
        _TRACES_SEEN[net] = time.time()
        logger.info("Tracés %s : %d lignes", net, len(tr))
        _traces_trim()
        return tr
    except Exception as e:  # noqa: BLE001
        logger.warning("Tracés %s indisponibles : %s", net, e)
        hit = _TRACES.get(net)
        tr = hit[1] if hit else L.Traces([])
        _TRACES[net] = (time.time() - _traces_ttl(net) + (3600 if hit else 600), tr)  # nouvel essai dans 1 h (10 min sans rien)
        return tr


def _gz_json(request: Request, gz: bytes, max_age: int) -> Response:
    headers = {"Cache-Control": f"public, max-age={max_age}" if max_age else "no-store", "Vary": "Accept-Encoding"}
    if "gzip" in (request.headers.get("accept-encoding") or ""):
        return Response(content=gz, media_type="application/json", headers={**headers, "Content-Encoding": "gzip"})
    import gzip
    return Response(content=gzip.decompress(gz), media_type="application/json", headers=headers)


async def _stations_apart(net: str, lat: float, lon: float, r: float) -> list:
    """V11 (fluidité du serveur) : les stations d'un réseau autour d'un point. Avec l'index du dépôt, le calcul (des milliers
    de stations pour les réseaux de toute la France) tourne dans un fil à part, avec sa propre boucle : il n'attend rien,
    et le serveur continue de répondre aux téléphones pendant ce temps."""
    if net == "idf":
        if stop_index("idf"):
            return await asyncio.to_thread(lambda: asyncio.run(_map_idf(lat, lon, r)))
        return await _map_idf(lat, lon, r)
    if NETWORKS.get(net, {}).get("provider") == "gtfs":
        if stop_index(net):
            return await asyncio.to_thread(lambda: asyncio.run(_map_gtfs(net, lat, lon, r)))
        return await _map_gtfs(net, lat, lon, r)
    return []


async def _net_stations(nets: list, lat: float, lon: float, r: float, level: str, modes: set) -> list:
    """Les stations des lignes lourdes autour du point (points GeoJSON, voir lines.station_feature) ; de loin, seulement
    les grandes correspondances."""
    import lines as L
    found: list = []
    for net in nets:
        try:
            found += await _stations_apart(net, lat, lon, r)
        except Exception as e:  # noqa: BLE001
            logger.warning("stations %s pour la carte : %s", net, e)
    def shape() -> list:
        feats = []
        for st in found:
            f = L.station_feature(st)
            if not f or not (set(f["properties"]["heavy"].split(",")) & modes):
                continue
            if level == "coarse" and not f["properties"]["hub"]:
                continue
            feats.append(f)
        feats.sort(key=lambda f: -f["properties"]["hub"])
        return feats[:1500]

    return await asyncio.to_thread(shape)


@api_router.get("/map/lines")
async def map_lines(request: Request, lat: float = Query(ge=-90, le=90), lon: float = Query(ge=-180, le=180), r: float = 4000,
                    z: float = 15, modes: str = "metro,rer,train,tram", stations: int = 1):
    """Les tracés des lignes autour d'un point (carré de demi-côté r, en m), simplifiés selon le zoom `z`, à leurs vraies
    couleurs, avec les stations des lignes lourdes (`hub` = grande correspondance). GeoJSON compressé, gardé 6 h.
    `loading` : un réseau se prépare encore (premier téléchargement) ; la carte redemande un peu plus tard."""
    import gzip
    r = max(300.0, min(50000.0, r))
    level = next(name for zmin, name in LINE_LEVELS if z >= zmin)
    want = tuple(sorted({m for m in modes.split(",") if m in ("metro", "rer", "train", "tram", "bus")}))
    key = f"{round(lat, 3)}:{round(lon, 3)}:{int(r)}:{level}:{','.join(want)}:{int(bool(stations))}"
    hit = _LINES_CACHE.get(key)
    if hit and hit[0] > time.time():
        _LINES_CACHE.move_to_end(key)
        return _gz_json(request, hit[1], hit[2])
    nets = networks_at(lat, lon)[:3]
    feats: list = []
    loading = False
    undrawn: set = set()
    for i, net in enumerate(nets):
        tr = await line_traces(net, wait=8 if i == 0 else 0)
        if tr is None:
            loading = True
            continue
        feats += tr.around(lat, lon, r, want, level)
        if i > 0:
            undrawn |= tr.undrawn
    heavy = set(want) - {"bus"}
    if stations and heavy:
        feats += _drop_undrawn_stations(await _net_stations(nets, lat, lon, r, level, heavy), undrawn)
    body = json.dumps({"type": "FeatureCollection", "features": feats, "loading": loading, "networks": nets}, ensure_ascii=False,
                      separators=(",", ":")).encode()
    gz = gzip.compress(body, 6)
    max_age = 0 if loading else 3600
    _LINES_CACHE[key] = (time.time() + (30 if loading else 6 * 3600), gz, max_age)
    while len(_LINES_CACHE) > 300:
        _LINES_CACHE.popitem(last=False)
    return _gz_json(request, gz, max_age)


_NETWORK_CACHE: "OrderedDict[str, tuple]" = OrderedDict()
# V11 (D24) : relevé du serveur netcup (etat/…, 29/11) : 4 Go de mémoire dont 2,4 libres, 42 Go de disque libres. La
# marge sert aux réseaux préparés d'avance, sur le disque, avec un plafond (les plus anciens partent d'abord).
NET_DISK = Path(os.environ.get("MAP_CACHE_DIR") or "/tmp/quai_map")
NET_DISK_MAX = int(os.environ.get("MAP_CACHE_MAX_MB") or "800") * 1024 * 1024


def _net_disk_name(key: str) -> Path:
    return NET_DISK / (hashlib.sha1(key.encode()).hexdigest()[:20] + ".json.gz")


# V11 (1/12) : les cartes préparées chaque semaine par GitHub (backend/build_maps.py, branche « cartes », recopiée par
# deploy/update.sh) : mêmes noms de fichiers ; la plus récente des deux copies (celle de GitHub, celle du serveur) sert
NET_PREBUILT = Path(os.environ.get("MAP_PREBUILT_DIR") or "/cartes-root/current")


def _net_disk_file(key: str) -> Optional[Path]:
    best = None
    for f in (_net_disk_name(key), NET_PREBUILT / _net_disk_name(key).name):
        try:
            if f.exists() and (best is None or f.stat().st_mtime > best.stat().st_mtime):
                best = f
        except OSError:
            pass
    return best


def _net_disk_get(key: str, stale_ok: bool = False) -> Optional[bytes]:
    """Le réseau préparé, gardé sur le disque. `stale_ok` (V11 suite n°2, fluidité) : même vieux de plus de 6 h, il sert
    tout de suite (les tracés changent rarement), et une version neuve se prépare en arrière-plan."""
    try:
        f = _net_disk_file(key)
        if f is not None and (stale_ok or time.time() - f.stat().st_mtime < 6 * 3600):
            return f.read_bytes()
    except OSError:
        pass
    return None


def _net_disk_age(key: str) -> float:
    try:
        f = _net_disk_file(key)
        return time.time() - f.stat().st_mtime if f is not None else 1e9
    except OSError:
        return 1e9


def _net_disk_put(key: str, gz: bytes) -> None:
    try:
        NET_DISK.mkdir(parents=True, exist_ok=True)
        tmp = _net_disk_name(key).with_suffix(".tmp")
        tmp.write_bytes(gz)
        tmp.replace(_net_disk_name(key))
        files = sorted(NET_DISK.glob("*.json.gz"), key=lambda f: f.stat().st_mtime)
        total = sum(f.stat().st_size for f in files)
        while files and total > NET_DISK_MAX:  # le plafond : on oublie les plus anciens
            old = files.pop(0)
            total -= old.stat().st_size
            old.unlink(missing_ok=True)
    except OSError as e:
        logger.info("réseau sur le disque : %s", e)


def _drop_undrawn_stations(feats: list, undrawn: set) -> list:
    """V10 : les gares d'un réseau voisin dont aucune ligne n'est dessinée (SNCF nationale autour de Paris : seulement des
    traits droits) ne s'affichent pas en ronds perdus ; le réseau principal (PRIM à Paris) a déjà les siennes."""
    if not undrawn:
        return feats
    out = []
    for f in feats:
        try:
            ids = {l["id"] for l in json.loads(f["properties"].get("lines") or "[]") if l.get("mode") in ("metro", "rer", "train", "tram")}
        except (ValueError, TypeError):
            ids = set()
        if ids and ids <= undrawn:
            continue
        out.append(f)
    return out


_NET_REBUILD: dict = {}  # V11 suite n°2 : les réseaux qu'on prépare à neuf en arrière-plan (clé → tâche)
_NET_BBOX: dict = {}  # la zone de chaque réseau préparé (pour /map/networks)


async def _network_payload(lat: float, lon: float, modes: str = "metro,rer,train,tram") -> tuple:
    """Le réseau lourd entier au point (lignes entières, stations, zone), compressé et gardé 6 h : (gzip, max_age).
    V11 suite n°2 (fluidité) : une version gardée sur le disque sert TOUJOURS tout de suite, même vieille ; la version neuve
    se prépare en arrière-plan. Ainsi aucune ville déjà vue n'attend la lecture de ses tracés."""
    want = tuple(sorted({m for m in modes.split(",") if m in ("metro", "rer", "train", "tram")})) or ("metro", "rer", "train", "tram")
    nets = networks_at(lat, lon)[:3]
    key = f"v3:{','.join(nets)}:{','.join(want)}"  # v2 (V11 suite) : tracés arrondis, stations jumelles fusionnées ; v3 : tracés repris (point 5)
    hit = _NETWORK_CACHE.get(key)
    if hit and hit[0] > time.time():
        _NETWORK_CACHE.move_to_end(key)
        return hit[1], hit[2]
    # V11 (D24) : le réseau déjà préparé reste aussi sur le disque : après un redémarrage du serveur, la carte l'a tout de
    # suite, sans relire les tracés
    disk = _net_disk_get(key, stale_ok=True)
    if disk is not None:
        if MAP_BUILD and _net_disk_age(key) > 10 * 86400 and (key not in _NET_REBUILD or _NET_REBUILD[key].done()):
            _NET_REBUILD[key] = asyncio.create_task(_network_build(lat, lon, nets, want, key))
        _NETWORK_CACHE[key] = (time.time() + 6 * 3600, disk, 3600)
        return disk, 3600
    # V11 (1/12, mémoire) : sur le VPS, MAP_BUILD=0 : les villes viennent préparées par GitHub (build_maps.py) ; le
    # serveur ne lit plus jamais les horaires des réseaux pour la carte (des centaines de Mo chaque fois)
    if not MAP_BUILD:
        import gzip
        body = json.dumps({"type": "FeatureCollection", "features": [], "loading": True, "networks": nets}, separators=(",", ":")).encode()
        return gzip.compress(body, 6), 0
    # V11 (fluidité du serveur) : jamais vu : il se prépare en arrière-plan (un à la fois) et la réponse part tout de suite,
    # « en préparation » ; la carte redemande d'elle-même quelques secondes plus tard (avant : jusqu'à 60 s d'attente, et
    # plusieurs villes préparées en même temps saturaient le serveur)
    if key not in _NET_REBUILD or _NET_REBUILD[key].done():
        _NET_REBUILD[key] = asyncio.create_task(_network_build(lat, lon, nets, want, key))
    try:
        return await asyncio.wait_for(asyncio.shield(_NET_REBUILD[key]), 2.5)
    except asyncio.TimeoutError:
        import gzip
        body = json.dumps({"type": "FeatureCollection", "features": [], "loading": True, "networks": nets}, separators=(",", ":")).encode()
        return gzip.compress(body, 6), 0


_HEAVY = asyncio.Semaphore(1)  # V11 : un seul long calcul de carte à la fois (réseau ou arrêts d'une région)


async def _network_build(lat: float, lon: float, nets: list, want: tuple, key: str) -> tuple:
    async with _HEAVY:
        hit = _NETWORK_CACHE.get(key)
        if hit and hit[0] > time.time() and _net_disk_age(key) < 10 * 86400:
            return hit[1], hit[2]
        return await _network_build1(lat, lon, nets, want, key)


async def _network_build1(lat: float, lon: float, nets: list, want: tuple, key: str) -> tuple:
    import gzip
    feats: list = []
    loading = False
    undrawn: set = set()
    for i, net in enumerate(nets):
        tr = await line_traces(net, wait=20 if i == 0 else 0)
        if tr is None:
            loading = True
            continue
        feats += await asyncio.to_thread(tr.whole, want, "mid")
        if i > 0:
            undrawn |= tr.undrawn
    st_feats = await _net_stations(nets, lat, lon, 60000, "mid", set(want))
    feats += await asyncio.to_thread(_drop_undrawn_stations, st_feats, undrawn)
    # V11 (D25) : les stations posées sur leurs tracés (la vraie position reste dans lat0/lon0) ; V11 suite (point 15) :
    # les angles des tracés arrondis d'abord, et les stations jumelles (« Gare Saint-Lazare » / « Saint-Lazare ») fusionnées
    import lines as L
    await asyncio.to_thread(L.round_corners, feats)
    await asyncio.to_thread(L.merge_twins, feats)
    await asyncio.to_thread(L.close_gaps, feats)  # V12 (B5) : les trous d'une même ligne refermés, partout
    await asyncio.to_thread(L.fix_hooks, feats)  # V14 : les branches rejoignent leur tronc en Y, sans ergot de travers
    L.fix_colors(feats)  # V14 (CARTE-02) : plus de tracé blanc (les grandes lignes de certaines régions)
    await asyncio.to_thread(L.snap_stations, feats)
    await asyncio.to_thread(L.add_depths, feats)
    # la zone du réseau (ouest, sud, est, nord) : ce que « Précharger ma région » télécharge
    xs = [x for f in feats if f["properties"].get("kind") == "line" for part in f["geometry"]["coordinates"] for x, _ in part]
    ys = [y for f in feats if f["properties"].get("kind") == "line" for part in f["geometry"]["coordinates"] for _, y in part]
    box = [round(min(xs), 4), round(min(ys), 4), round(max(xs), 4), round(max(ys), 4)] if xs else None
    # V11 : la zone de la ville elle-même (métro, RER, tram), sans les trains régionaux qui la faisaient couvrir toute la
    # France : c'est elle qui dit au téléphone quand montrer la ville (/map/networks)
    city = [f for f in feats if f["properties"].get("kind") == "line" and f["properties"].get("mode") in ("metro", "rer", "tram")]
    cx = [x for f in city for part in f["geometry"]["coordinates"] for x, _ in part]
    cy = [y for f in city for part in f["geometry"]["coordinates"] for _, y in part]
    city_box = [round(min(cx), 4), round(min(cy), 4), round(max(cx), 4), round(max(cy), 4)] if cx else box
    if city_box:
        _NET_BBOX[key] = city_box
    body = json.dumps({"type": "FeatureCollection", "features": feats, "loading": loading, "networks": nets, "bbox": box, "city_bbox": city_box}, ensure_ascii=False,
                      separators=(",", ":")).encode()
    gz = await asyncio.to_thread(gzip.compress, body, 6)
    max_age = 0 if loading else 3600
    _NETWORK_CACHE[key] = (time.time() + (30 if loading else 6 * 3600), gz, max_age)
    if not loading:
        _net_disk_put(key, gz)
    while len(_NETWORK_CACHE) > 40:
        _NETWORK_CACHE.popitem(last=False)
    return gz, max_age


_AUDIT: dict = {}


@api_router.get("/map/audit", include_in_schema=False)
async def map_audit(lat: float = Query(ge=-90, le=90), lon: float = Query(ge=-180, le=180), img: int = 0, far: float = 120.0, top: int = 24):
    """V11 suite, point 5 (diagnostic, rien de secret) : toutes les lignes lourdes des réseaux au point, contrôlées avant
    (l'ancienne façon de reconstruire les tracés) et après (la nouvelle) : stations loin de leur tracé, traits qui
    reviennent sur eux-mêmes, bouts libres. `img=1` : la planche des lignes signalées, avant (gris) et après (couleur)."""
    import lines as L
    want = ("metro", "rer", "train", "tram")
    nets = networks_at(lat, lon)[:3]
    ck = f"{','.join(nets)}:{far}"
    hit = _AUDIT.get(ck)
    if not hit or hit[0] < time.time() - 1800:
        stations = await _net_stations(nets, lat, lon, 60000, "mid", set(want))
        built = {}
        for legacy in (True, False):
            feats: list = []
            for net in nets:
                if net == "idf":
                    path = await _idf_traces_file()
                    data = await asyncio.to_thread(lambda: L.from_idfm(json.loads(path.read_bytes()), _idf_routes(), repair_mode))
                elif NETWORKS.get(net, {}).get("provider") == "gtfs":
                    path = await _gtfs_zip(net)
                    data = await asyncio.to_thread(L.from_gtfs, str(path), L.MODES, lambda rid, n=net: f"gtfs:{n}:{rid}", NETWORKS[net].get("remap"))
                else:
                    data = []
                tr = await asyncio.to_thread(L.Traces, data, legacy)
                feats += tr.whole(want, "mid")
            feats += json.loads(json.dumps(stations))
            await asyncio.to_thread(lambda f=feats, lg=legacy: L.round_corners(f, max_turn=181.0 if lg else 100.0))
            built[legacy] = (feats, await asyncio.to_thread(L.audit, feats, far))
        hit = (time.time(), built)
        _AUDIT[ck] = hit
    built = hit[1]
    before, after = built[True][1], built[False][1]
    tot = lambda rep, k: sum(x[k] for x in rep)  # noqa: E731
    if not img:
        b_by = {(x["mode"], x["code"]): x for x in before}
        return {"networks": nets, "far_m": far, "lines": len(after),
                "before": {"far": tot(before, "far_n"), "back": tot(before, "back"), "ends": tot(before, "ends"), "flagged": sum(1 for x in before if x["score"])},
                "after": {"far": tot(after, "far_n"), "back": tot(after, "back"), "ends": tot(after, "ends"), "flagged": sum(1 for x in after if x["score"])},
                "worst": [{**x, "before": {k: b_by.get((x["mode"], x["code"]), {}).get(k) for k in ("far_n", "back", "ends", "score")}} for x in after[:top]]}
    score = {}
    for rep in (before, after):
        for x in rep:
            score[(x["mode"], x["code"])] = score.get((x["mode"], x["code"]), 0) + x["score"]
    pick = [k for k, v in sorted(score.items(), key=lambda kv: -kv[1]) if v][:top]
    a_by = {(x["mode"], x["code"]): x for x in after}

    def geom(feats, k):
        return [[tuple(p) for p in part] for f in feats if f["properties"].get("kind") == "line" and (f["properties"].get("mode"), f["properties"].get("code")) == k
                for part in f["geometry"]["coordinates"]]

    def st_of(feats, k):
        out = []
        for f in feats:
            pr = f["properties"]
            if pr.get("kind") == "st" and any((l.get("mode"), (l.get("code") or "").upper()) == (k[0], (k[1] or "").upper()) for l in json.loads(pr.get("lines") or "[]")):
                out.append((pr.get("name") or "", tuple(f["geometry"]["coordinates"])))
        return out
    pairs = [(a_by.get(k, {"mode": k[0], "code": k[1]}), geom(built[True][0], k), geom(built[False][0], k), st_of(built[False][0], k)) for k in pick]
    png = await asyncio.to_thread(L.planche, pairs)
    return Response(content=png, media_type="image/png")


@api_router.get("/map/network")
async def map_network(request: Request, lat: float = Query(ge=-90, le=90), lon: float = Query(ge=-180, le=180),
                      modes: str = "metro,rer,train,tram"):
    """10.0 : tout le réseau lourd (métro, RER, train, tram) des réseaux présents au point, lignes ENTIÈRES et toutes leurs
    stations, en une seule réponse préparée une fois et gardée 6 h (et 1 h dans le téléphone). La carte le charge une fois
    puis ne redemande plus rien en zoomant : plus de lignes coupées ni de lignes qui apparaissent et disparaissent.
    Les bus, trop nombreux, restent demandés par zone (/map/lines)."""
    for k in networks_at(lat, lon)[:3]:
        _NET_USED[k] = time.time()
    _gtfs_prewarm(lat, lon)
    gz, max_age = await _network_payload(lat, lon, modes)
    return _gz_json(request, gz, max_age)


# ---------------------------------------------------------------- V11 suite, point 15 : les rames en direct
# Une requête globale à PRIM (toutes les lignes) environ une fois par minute, seulement quand une carte est ouverte
# (/map/rames demandé dans les 3 dernières minutes), sous le quota du jour ; les quais de PRIM (« Q:… ») placés grâce
# au référentiel des arrêts d'IDFM (téléchargé une fois par semaine). Le téléphone fait avancer les rames entre deux.
import rames as rames_mod  # noqa: E402

_RAMES: dict = {"list": [], "at": None, "ok": None, "why": None, "n": 0, "quays": 0, "seen": 0.0, "next": 0.0}
_QUAYS: dict = {"map": {}, "at": 0.0}
QUAYS_URL = ("https://data.iledefrance-mobilites.fr/api/explore/v2.1/catalog/datasets/arrets/exports/json"
             "?select=arrid,arrname,arrtype,arrgeopoint&where=arrtype%20in%20(%22metro%22,%22rail%22,%22tram%22,%22funicular%22)")


async def idf_quays() -> dict:
    """Les quais métro, RER, train, tram d'IDFM : {numéro : (lon, lat, nom)} ; gardés une semaine (aussi sur le disque)."""
    if _QUAYS["map"] and time.time() - _QUAYS["at"] < 7 * 86400:
        return _QUAYS["map"]
    f = NET_DISK / "idf_quays.json"
    try:
        if f.exists() and time.time() - f.stat().st_mtime < 7 * 86400:
            _QUAYS.update(map={k: tuple(v) for k, v in json.loads(f.read_text()).items()}, at=f.stat().st_mtime)
            return _QUAYS["map"]
    except (OSError, ValueError):
        pass
    try:
        async with httpx.AsyncClient(timeout=90, follow_redirects=True) as c:
            r = await c.get(QUAYS_URL)
        r.raise_for_status()
        m = rames_mod.load_quays(r.json())
        if m:
            _QUAYS.update(map=m, at=time.time())
            try:
                NET_DISK.mkdir(parents=True, exist_ok=True)
                f.write_text(json.dumps(m))
            except OSError:
                pass
    except Exception as e:  # noqa: BLE001
        logger.warning("quais IDFM : %s", e)
    return _QUAYS["map"]


def _rames_lines(tr) -> dict:
    """référence IDFM (« C01382 ») → la ligne de l'appli, métro, RER, train, tram"""
    out = {}
    for lid, ln in tr.lines.items():
        m = re.search(r"(C\d{5})", lid)
        if m and (ln.get("mode") or "") in ("metro", "rer", "tram", "train"):
            out[m.group(1)] = {"id": lid, "code": ln.get("code"), "mode": ln.get("mode"), "color": ln.get("color"), "text_color": ln.get("text_color")}
    return out


async def _rames_fetch() -> None:
    now = time.time()
    if not prim_key():
        _RAMES.update(ok=False, why="Clé PRIM absente sur le serveur", next=now + 600)
        return
    gap = await prim_ttl("global", "rames", floor=60)
    if gap is None:
        _RAMES.update(ok=False, why="Quota PRIM du jour atteint", next=now + 900)
        return
    _RAMES["next"] = now + gap
    quays = await idf_quays()
    tr = await line_traces("idf", wait=20)
    if not quays or tr is None:
        _RAMES.update(why="Préparation", next=now + 30)
        return
    try:
        data = await prim_get("/estimated-timetable", None, timeout=60)
    except httpx.HTTPStatusError as e:
        code = e.response.status_code
        _RAMES.update(ok=False, why=("Requête globale non autorisée pour cette clé PRIM" if code in (401, 403) else f"Erreur PRIM {code}"),
                      next=now + (3600 if code in (401, 403) else 300))
        return
    except Exception as e:  # noqa: BLE001
        _RAMES.update(ok=False, why="PRIM injoignable", next=now + 300)
        logger.warning("rames : %s", e)
        return
    nj = sum(1 for _ in rames_mod.journeys(data))
    lst = await asyncio.to_thread(rames_mod.parse_et, data, quays, _rames_lines(tr), time.time())
    del data
    if not nj:
        # V13, point 9 : depuis le 7/12 au soir, PRIM répond « rien » pour toutes les lignes d'un coup (ligne par ligne,
        # ça marche) : c'est une panne chez PRIM. Le téléphone le dit, et on ne redemande que dans 10 min (quota du jour)
        h = datetime.now(PARIS).hour
        _RAMES.update(list=[], at=int(time.time()), ok=False, why=("Pas de rames la nuit" if 2 <= h < 5 else "PRIM ne donne pas les rames en ce moment"), n=0,
                      quays=len(quays), next=now + 600, empty_since=_RAMES.get("empty_since") or int(time.time()))
        return
    _RAMES.update(list=lst, at=int(time.time()), ok=True, why=None, n=len(lst), quays=len(quays), empty_since=None)


async def rames_loop():
    await asyncio.sleep(5)
    while True:
        try:
            now = time.time()
            if now - _RAMES["seen"] < 180 and now >= _RAMES["next"]:
                await _rames_fetch()
        except Exception as e:  # noqa: BLE001
            logger.warning("rames_loop : %s", e)
            _RAMES["next"] = time.time() + 120
        await asyncio.sleep(3)


@api_router.get("/map/rames")
async def map_rames(w: float = Query(default=2.0, ge=-180, le=180), s: float = Query(default=48.6, ge=-90, le=90),
                    e: float = Query(default=2.7, ge=-180, le=180), n: float = Query(default=49.1, ge=-90, le=90)):
    """V11 suite (point 15) : les rames en circulation dans la zone (ouest, sud, est, nord). « at » : l'heure des données
    de PRIM ; chaque rame donne l'arrêt d'avant, le prochain et celui d'après avec leurs heures : le téléphone la place
    sur le tracé et la fait avancer. « ok » faux avec « why » : pas de rames en direct (le téléphone le dit)."""
    _RAMES["seen"] = time.time()
    box = (min(w, e), min(s, n), max(w, e), max(s, n))
    lst = [r for r in _RAMES["list"] if rames_mod.in_box(r, box)]
    return {"at": _RAMES["at"], "now": int(time.time()), "ok": _RAMES["ok"], "why": _RAMES["why"], "n": _RAMES["n"],
            "empty_since": _RAMES.get("empty_since"), "rames": lst[:900]}


# V11 suite n°2 (fluidité de la carte) : les réseaux qui ont métro, tram ou RER — préparés d'avance, et proposés au
# téléphone pour qu'il les garde (/map/networks) : changer de ville affiche ses tracés tout de suite
HEAVY_NETWORKS = ["idf", "lyon", "marseille", "lille", "toulouse", "bordeaux", "nantes", "strasbourg", "rennes", "montpellier",
                  "grenoble", "nice", "nancy", "dijon", "brest", "saintetienne", "tours", "angers", "clermont", "reims", "orleans",
                  "caen", "mulhouse", "lemans", "rouen", "besancon", "avignon", "lehavre", "valenciennes", "annemasse", "milan", "lausanne"]


async def warm_map():
    """10.0 : au démarrage (et toutes les 6 h), le réseau d'Île-de-France est préparé d'avance : la première carte ouverte
    après un réveil du serveur n'attend plus la lecture des tracés. V11 suite n°2 : toutes les villes à métro ou tram, une
    à une ; les tracés lus seulement pour ça sont oubliés aussitôt (la mémoire du serveur reste petite)."""
    await asyncio.sleep(15)
    while True:
        for net in HEAVY_NETWORKS:
            n = NETWORKS.get(net)
            if not n:
                continue
            try:
                had = net in _TRACES
                nets0 = networks_at(*n["center"])[:3]
                if _net_disk_age(f"v3:{','.join(nets0)}:metro,rer,train,tram") < 10 * 86400:
                    continue  # déjà sur le disque : rien à refaire au démarrage
                gz, _ = await _network_payload(*n["center"])
                nets = networks_at(*n["center"])[:3]
                key = f"v3:{','.join(nets)}:metro,rer,train,tram"
                if key not in _NET_BBOX:
                    import gzip
                    box = (await asyncio.to_thread(lambda: json.loads(gzip.decompress(gz)))).get("city_bbox")
                    if box:
                        _NET_BBOX[key] = box
                if not had and net != "idf" and net in _TRACES and time.time() - _NET_USED.get(net, 0) > 3600:
                    _TRACES.pop(net, None)
            except Exception as e:  # noqa: BLE001
                logger.info("warm_map %s : %s", net, e)
            await asyncio.sleep(5)  # une ville à la fois, sans presser le serveur
        await asyncio.sleep(6 * 3600 - 120)


_NET_USED: dict = {}


@api_router.get("/map/networks")
async def map_networks():
    """V11 suite n°2 : les villes à métro ou tram, leur centre et leur zone : le téléphone garde leurs tracés d'avance et les
    affiche dès que la vue les touche."""
    out = []
    for net in HEAVY_NETWORKS:
        n = NETWORKS.get(net)
        if not n:
            continue
        lat, lon = n["center"]
        nets = networks_at(lat, lon)[:3]
        key = f"v3:{','.join(nets)}:metro,rer,train,tram"
        r = float(n.get("radius_km") or 25)
        dla, dlo = r / 111, r / (111 * max(0.2, math.cos(math.radians(lat))))
        out.append({"id": net, "city": n.get("city") or n.get("label"), "lat": round(lat, 2), "lon": round(lon, 2),
                    "bbox": _NET_BBOX.get(key) or [round(lon - dlo, 3), round(lat - dla, 3), round(lon + dlo, 3), round(lat + dla, 3)]})
    return {"networks": out}


_HOME_PLAN: "OrderedDict[str, tuple]" = OrderedDict()


@api_router.get("/home/plan")
async def home_plan(lat: float = Query(ge=-90, le=90), lon: float = Query(ge=-180, le=180), net: Optional[str] = None):
    """V14 (accueil, « le plan de métro en fond du bleu ») : le plan du métro (ou du tram) autour de chez soi, en petit,
    pour le fond du bandeau. `net` : la ville choisie dans Réglages › Apparence › Fond de l'accueil (sinon celle du point).
    Une ville choisie loin du point : le plan est centré sur la ville. Vide tant que la carte de la ville se prépare."""
    import gzip
    import homeplan
    pick = homeplan.plan_net(networks_at(lat, lon), HEAVY_NETWORKS, net)
    if not pick or pick not in NETWORKS:
        return {"net": None, "city": None, "mode": None, "lines": [], "stations": [], "loading": False}
    n = NETWORKS[pick]
    clat, clon = (lat, lon) if pick in networks_at(lat, lon) else tuple(n["center"])
    key = f"{pick}:{clat:.2f}:{clon:.2f}"
    hit = _HOME_PLAN.get(key)
    if hit and hit[0] > time.time():
        return hit[1]
    gz, _ = await _network_payload(*n["center"])
    data = await asyncio.to_thread(lambda: json.loads(gzip.decompress(gz)))
    plan = await asyncio.to_thread(homeplan.build_plan, data.get("features") or [], round(clat, 2), round(clon, 2))
    out = {"net": pick, "city": n.get("city") or n.get("label"), "center": [round(clon, 2), round(clat, 2)], **plan, "loading": bool(data.get("loading"))}
    _HOME_PLAN[key] = (time.time() + (60 if out["loading"] else 6 * 3600), out)
    while len(_HOME_PLAN) > 60:
        _HOME_PLAN.popitem(last=False)
    return out


@api_router.get("/map/line/{line_id:path}")
async def map_line(line_id: str, z: float = 13):
    """Le tracé entier d'une ligne (« line:IDFM:C01382 », « gtfs:nice:T1 ») : pour la montrer seule ou y faire avancer une
    rame (Labo)."""
    net = "idf" if line_id.startswith(("line:", "IDFM:", "idf:")) else line_id.split(":")[1] if line_id.startswith("gtfs:") and line_id.count(":") >= 2 else ""
    if net not in NETWORKS:
        raise HTTPException(404, "Ligne inconnue")
    tr = await line_traces(net, wait=25)
    if tr is None:
        return {"type": "FeatureCollection", "features": [], "loading": True}
    level = next(name for zmin, name in LINE_LEVELS if z >= zmin)
    f = tr.feature(f"line:{line_id}" if line_id.startswith("IDFM:") else line_id, level)
    if not f:
        raise HTTPException(404, "Ligne inconnue")
    return {"type": "FeatureCollection", "features": [f], "loading": False}


@api_router.get("/map/velib")
async def map_velib(lat: float = Query(ge=-90, le=90), lon: float = Query(ge=-180, le=180), r: float = 1500):
    """Les stations Vélib' autour d'un point, pour la carte (données ouvertes GBFS, sans clé) : vélos et places libres.
    Hors de la métropole parisienne, ou si le flux ne répond pas : aucune (jamais de stations inventées sur la carte)."""
    r = max(200.0, min(4000.0, r))
    if haversine_m(lat, lon, 48.8566, 2.3522) > 45000:
        return {"type": "FeatureCollection", "features": [], "ok": True}
    try:
        info = await velib_feed("station_information", 3600)
        status = {str(x["station_id"]): x for x in await velib_feed("station_status", 60)}
    except Exception as e:  # noqa: BLE001
        logger.warning("Vélib' indisponible pour la carte : %s", e)
        return {"type": "FeatureCollection", "features": [], "ok": False}
    near = sorted(((haversine_m(lat, lon, x["lat"], x["lon"]), x) for x in info if x.get("lat") is not None), key=lambda d: d[0])
    feats = []
    for d, x in near:
        if d > r or len(feats) >= 400:
            break
        v = velib_view(x, status.get(str(x["station_id"])))
        feats.append({"type": "Feature", "geometry": {"type": "Point", "coordinates": [round(v["lon"], 6), round(v["lat"], 6)]},
                      "properties": {"kind": "velib", "id": v["id"], "name": v["name"], "bikes": v["mechanical"] + v["ebike"],
                                     "ebikes": v["ebike"], "docks": v["docks"], "ok": 1 if v["ok"] else 0}})
    return {"type": "FeatureCollection", "features": feats, "ok": True}


# ---------------------------------------------------------------- autour de moi (7.0)
AROUND_REACH = {"metro": 900, "rer": 1500, "train": 1500, "tram": 700, "bus": 450}  # jusqu'où l'on va à pied, par mode


_HERE_GENERIC = {"gare", "paris", "de", "du", "des", "la", "le", "les", "l", "d", "station", "rer", "sncf", "et"}


def ends_here(dest: str, here: str) -> bool:
    """V13 (09/12, Malo à Saint-Lazare) : ce train finit ici (« Paris Saint-Lazare » vu depuis « Saint-Lazare » ou
    « Haussmann Saint-Lazare ») : il arrive, il ne part pas. Les mots distinctifs de la destination sont tous dans le nom
    de l'arrêt (sans « gare », « Paris », « de »…)."""
    a, b = norm(dest), norm(here)
    if not a or not b:
        return False
    if a == b:
        return True
    def words(x: str) -> set:
        x = unicodedata.normalize("NFKD", re.sub(r"\(.*?\)", "", x or "")).encode("ascii", "ignore").decode().lower()
        return {w for w in re.split(r"[^a-z0-9]+", x) if w and w not in _HERE_GENERIC}
    wa, wb = words(dest), words(here)
    return bool(wa) and wa <= wb


def group_by_destination(deps: List[dict], here: str, now: datetime, keep: int = 2) -> List[dict]:
    """Les deux prochains départs de chaque direction (Autour de moi). V11 suite n°2, bug 5 : les directions sont
    regroupées par leur nom simplifié (« Cergy le Haut » et « Cergy-le-Haut » sont la même), sinon le 2e départ d'une
    direction tombait une heure plus loin (16:20 au lieu du train suivant, rangé sous l'autre orthographe)."""
    by_dest: dict[str, list] = {}
    names: dict[str, str] = {}
    for d in sorted(deps, key=lambda d: d["time"]):
        dest = clean_place(d["destination"]) or "?"
        key = norm(dest)
        if ends_here(dest, here):  # le terminus, c'est ici : ces trains-là arrivent, ils ne repartent pas
            continue
        names.setdefault(key, dest)
        by_dest.setdefault(key, []).append(max(0, round((d["time"] - now).total_seconds() / 60)))
    return [{"destination": names[k], "minutes": v[:keep]} for k, v in sorted(by_dest.items(), key=lambda kv: kv[1][0])][:2]


@api_router.get("/around")
async def around(lat: float, lon: float):
    """Les prochains passages autour du téléphone, là où il est : les arrêts les plus proches (un par mode, à distance de
    marche), leurs lignes et, pour chaque sens, les deux prochains départs. Pour la page Téléphone, sans rien régler."""
    now = datetime.now(PARIS)
    found: list = []
    res = await asyncio.gather(*[stations_nearby(lat, lon, m) for m in ("metro", "rer", "train", "tram", "bus")], return_exceptions=True)
    demo = False
    for m, r in zip(("metro", "rer", "train", "tram", "bus"), res):
        if isinstance(r, Exception) or r.get("loading"):
            continue
        demo = demo or bool(r.get("demo"))
        sts = [x for x in r.get("stations", []) if x["distance_m"] <= AROUND_REACH[m]]
        if sts:
            found.append(sts[0])
    found.sort(key=lambda x: x["distance_m"])
    # une même gare peut sortir pour deux modes (RER et Transilien) : une seule fois
    seen: set = set()
    picked = []
    for st in found:
        if st["id"] in seen:
            continue
        seen.add(st["id"])
        picked.append(st)
    picked = picked[:3]

    async def lines_of(st: dict) -> dict:
        station = Station(**{k: st[k] for k in ("id", "name", "lat", "lon", "distance_m", "lines") if k in st})

        # V11 suite n°2 (fluidité) : les lignes d'un arrêt demandées en même temps (avant : l'une après l'autre, 15 s à froid)
        async def one(ln) -> dict:
            try:
                deps, _ = await fetch_stop_departures(station, ln, None, True, now)
            except Exception:  # noqa: BLE001
                deps = []
            return {"line": ln.model_dump(), "directions": group_by_destination(deps, station.name, now)}

        out = list(await asyncio.gather(*[one(ln) for ln in station.lines[:3]]))
        return {"id": station.id, "name": station.name, "distance_m": station.distance_m, "walk_minutes": walk_minutes(station.distance_m), "lines": out}

    stations = await asyncio.gather(*[lines_of(st) for st in picked])
    merged: list = []  # « Nation » métro et « Nation » RER : un seul bloc
    for st in stations:
        same = next((o for o in merged if norm(o["name"]) == norm(st["name"])), None)
        if same:
            same["lines"] += st["lines"]
        else:
            merged.append(st)
    return {"demo": demo, "stations": merged}


def same_name_stops(station: "Station", room: int) -> list:
    """Les arrêts du même nom à moins de 250 m d'une station d'un réseau GTFS (l'arrêt de bus devant la station de
    métro) et leurs lignes que la station n'a pas : [(Station, Line)], au plus `room`."""
    if room <= 0:
        return []
    try:
        net, sid, _ = gtfs_ids(station.id)
        ix = stop_index(net)
    except Exception:  # noqa: BLE001
        _quiet()  # V14 (STAB-01) : comptée, plus avalée sans trace
        return []
    if not ix:
        return []
    from gtfs import norm as gnorm
    me = ix.resolve(sid)
    n = gnorm(station.name)
    have = {l.id for l in station.lines}
    out = []
    for k, st in ix.stations.items():
        if k == me or not n or ix._norm.get(k) != n:
            continue
        if haversine_m(station.lat, station.lon, st["lat"], st["lon"]) > 250:
            continue
        sib = Station(id=f"gtfs:{net}:{k}", name=st["name"], lat=st["lat"], lon=st["lon"], distance_m=0, lines=[])
        for r in ix.station_lines(k):
            lid = f"gtfs:{net}:{r['id']}"
            if lid in have:
                continue
            have.add(lid)
            mode = r.get("mode") if r.get("mode") in ("metro", "rer", "train", "bus", "tram") else "bus"
            out.append((sib, Line(id=lid, code=r["code"], color=r.get("color") or "#000000", text_color=r.get("text_color") or "#FFFFFF", mode=mode)))
            if len(out) >= room:
                return out
    return out


_LINE_STOP: dict = {}


def line_stop(station: "Station", ln: "Line") -> "Station":
    """L'arrêt où lire une ligne : la station elle-même si la ligne est de son réseau ; sinon l'arrêt le plus proche (moins
    de 500 m) du réseau de la ligne qui la dessert (la gare SNCF à côté de l'arrêt du tram). Gardé en mémoire."""
    if not ln.id.startswith("gtfs:"):
        return station
    parts = ln.id.split(":", 2)
    if len(parts) < 3:
        return station
    lnet, rid = parts[1], parts[2]
    if station.id.startswith(f"gtfs:{lnet}:"):
        return station
    key = (station.id, ln.id)
    if key in _LINE_STOP:
        return _LINE_STOP[key] or station
    found = None
    try:
        ix = stop_index(lnet)
        if ix:
            best = None
            for k, st in ix.stations.items():
                if abs(st["lat"] - station.lat) > 0.006 or abs(st["lon"] - station.lon) > 0.009:
                    continue
                d = haversine_m(station.lat, station.lon, st["lat"], st["lon"])
                if d <= 500 and (best is None or d < best[0]) and any(r.get("id") == rid for r in ix.station_lines(k)):
                    best = (d, k, st)
            if best:
                found = Station(id=f"gtfs:{lnet}:{best[1]}", name=best[2]["name"], lat=best[2]["lat"], lon=best[2]["lon"], distance_m=0, lines=[])
    except Exception as e:  # noqa: BLE001
        logger.info("line_stop %s %s : %s", station.id, ln.id, e)
    if len(_LINE_STOP) > 5000:
        _LINE_STOP.clear()
    _LINE_STOP[key] = found
    return found or station


def dedupe_lines(pairs: list) -> list:
    """La même ligne demandée deux fois au même arrêt : gardée une fois."""
    seen, out = set(), []
    for st, ln in pairs:
        if (st.id, ln.id) not in seen:
            seen.add((st.id, ln.id))
            out.append((st, ln))
    return out


def merge_same_code(lines: list) -> list:
    """« P4 » deux fois dans la fiche (deux itinéraires SNCF du même nom et de la même couleur) : une seule ligne, avec
    les sens des deux, les plus proches d'abord."""
    out: list = []
    at: dict = {}
    for x in lines:
        ln = x["line"]
        k = (ln.get("code"), (ln.get("color") or "").upper(), ln.get("mode"))
        if k in at:
            y = out[at[k]]
            dirs = {d["destination"]: d for d in y["directions"]}
            for d in x["directions"]:
                if d["destination"] in dirs:
                    dirs[d["destination"]]["minutes"] = sorted(set(dirs[d["destination"]]["minutes"]) | set(d["minutes"]))[:5]
                else:
                    y["directions"].append(d)
            y["directions"].sort(key=lambda d: d["minutes"][0] if d.get("minutes") else 9999)
        else:
            at[k] = len(out)
            out.append(x)
    return out


# V14 (21/12) : 8 s → 2 s ; au-delà, la fiche dit « en chargement » et l'appli redemande toutes les 1,5 s
STOP_NEXT_WAIT = float(os.environ.get("STOP_NEXT_WAIT") or "2")  # secondes d'attente d'un réseau qui charge un arrêt


@api_router.get("/stop/warm")
async def stop_warm(lat: float = Query(ge=-90, le=90), lon: float = Query(ge=-180, le=180), r: float = 800):
    """V14 (21/12, Malo : « extrêmement long pour obtenir les horaires sur les stations en général ») : la carte, une
    fois immobile, dit au serveur où elle regarde ; il lit d'avance les horaires des arrêts à l'écran (en arrière-plan,
    réponse immédiate). Le toucher d'une station trouve alors ses horaires déjà prêts."""
    try:
        res = await map_stops(lat, lon, max(150.0, min(1500.0, r)))
    except Exception as e:  # noqa: BLE001
        logger.info("stop/warm : %s", e)
        return {"nets": []}
    if not isinstance(res, dict):
        return {"nets": []}
    need: dict = {}
    for st in (res.get("stations") or [])[:80]:
        if str(st.get("id", "")).startswith("gtfs:"):
            try:
                n, sid, _ = gtfs_ids(st["id"])
            except ValueError:
                continue
            need.setdefault(n, set()).add(sid)
    for n, ids in need.items():
        if n not in NETWORKS:
            continue
        try:
            await gtfs_net(n, wait=0, need=ids)
        except GtfsLoading:
            pass
        except Exception as e:  # noqa: BLE001
            logger.info("stop/warm %s : %s", n, e)
    return {"nets": sorted(need)}


@api_router.post("/stop/next")
async def stop_next(station: Station):
    """V11 (C08 · D30) : la fiche courte d'une station touchée sur la carte — pour chaque ligne (quatre au plus) et chaque
    sens, les deux prochains départs en minutes. Même lecture que « Autour de moi », partagée par le cache des départs."""
    now = datetime.now(PARIS)
    # 16/12 (Malo, Foch à Lyon : fiche vide, « A » en double) : un grand réseau de province ne garde en mémoire que les
    # horaires des arrêts déjà demandés. Au premier toucher d'un nouvel arrêt, on attend son chargement quelques secondes
    # (comme les horaires de Paris, qui arrivent tout de suite), puis on dit « en chargement » : l'appli redemande seule.
    loading = False
    partial = False
    # V14 (21/12, Malo à la gare d'Orléans : « extrêmement long », 8 s mesurées) : le rond de la carte réunit le tram de
    # l'agglomération et les trains SNCF (A, K1, P4, P8) ; les lignes SNCF étaient cherchées à l'arrêt du tram, sans
    # rien trouver, en attendant le réseau d'Orléans. Chaque ligne est maintenant lue à l'arrêt de son propre réseau
    # (le plus proche, à moins de 500 m), et une gare montre jusqu'à six lignes.
    pairs = dedupe_lines([(line_stop(station, ln), ln) for ln in station.lines[:8]])
    if station.id.startswith("gtfs:"):
        # 16/12 (Masséna à Lyon : la station du métro et, à 80 m, l'arrêt de bus « Masséna » : deux ronds) : comme à
        # Paris, la fiche d'une station montre aussi les bus des arrêts du même nom tout à côté (moins de 250 m)
        pairs += same_name_stops(station, 8 - len(pairs))
    by_net: dict = {}
    for st, _ in pairs:
        if st.id.startswith("gtfs:"):
            try:
                n, sid, _ = gtfs_ids(st.id)
            except ValueError:
                continue
            by_net.setdefault(n, set()).add(sid)
    for net, need in by_net.items():
        try:
            if net not in NETWORKS:
                continue
            hit = _GTFS.get(net)
            have = None if hit is None else hit[1].keep
            if hit is not None and have is not None and not need <= have:
                # V14 (PERF-02, 21/12, Malo : « 10 s c'est trop long, 0,5 s max » ; mesuré : 8 s à Valmy, Lyon) : le
                # réseau est déjà là mais pas tous les arrêts demandés : on répond tout de suite avec ce qu'il a, la
                # suite se lit en arrière-plan et l'appli redemande (« partial »)
                try:
                    await gtfs_net(net, wait=0, need=need)
                except GtfsLoading:
                    pass
                keep = [(st, ln) for st, ln in pairs if not st.id.startswith(f"gtfs:{net}:") or gtfs_ids(st.id)[1] in have]
                partial = partial or len(keep) < len(pairs)
                pairs = keep
            else:
                # un réseau pas encore lu : on attend un peu s'il est seul ; à côté d'autres lignes prêtes, on répond
                # sans lui (« partial ») et l'appli redemande
                await gtfs_net(net, wait=STOP_NEXT_WAIT if len(by_net) == 1 else 1.0, need=need)
        except GtfsLoading:
            others = [(st, ln) for st, ln in pairs if not st.id.startswith(f"gtfs:{net}:")]
            partial = partial or bool(others)
            pairs = others
        except Exception as e:  # noqa: BLE001
            logger.info("stop/next %s : %s", station.id, e)
    loading = not pairs and bool(by_net)
    if loading:
        return {"id": station.id, "name": station.name, "lines": [], "traffic": None, "loading": True}

    # V11 suite n°2 (fluidité) : les lignes et l'info trafic demandées en même temps (avant : l'une après l'autre)
    async def one(st, ln) -> dict:
        try:
            deps, _ = await fetch_stop_departures(st, ln, None, True, now)
        except Exception:  # noqa: BLE001
            deps = []
        # 16/12 (Malesherbes à 12 min à pied, trains à 2, 3, 5 et 7 min : pas de « Partez dans… ») : cinq passages par
        # sens, pour trouver le premier qu'on peut attraper en marchant
        return {"line": ln.model_dump(), "directions": group_by_destination(deps, st.name, now, keep=5)}

    async def no_alerts() -> list:
        return []

    # 16/12 : l'info trafic ne vient que de PRIM (Île-de-France) ; ailleurs on ne sait pas, et on ne dit plus « trafic
    # normal » (Lyon l'affichait : la demande à PRIM échouait, et « aucune alerte » passait pour « tout va bien »)
    idf_lines = [l for l in station.lines[:4] if l.id.startswith("line:IDFM:")]
    want_alerts = prim_key() is not None and bool(idf_lines)
    out_t, raw_alerts = await asyncio.gather(asyncio.gather(*[one(st, ln) for st, ln in pairs]), lines_alerts(idf_lines) if want_alerts else no_alerts())
    out = merge_same_code(list(out_t))
    # l'état du trafic des lignes de la station (info trafic gardée 5 min par ligne) : « normal », le texte court de
    # la perturbation en cours, ou rien quand on ne sait pas (sans clé PRIM, ou hors Île-de-France)
    traffic = None
    if want_alerts:
        alerts = [a for a in raw_alerts if not a.get("upcoming") and a.get("level", 0) >= 1]
        traffic = {"normal": True} if not alerts else {"normal": False, "text": f"{alerts[0]['line_labels'][0]} : {alerts[0]['tiny']}" if alerts[0].get("line_labels") else alerts[0]["tiny"]}
    return {"id": station.id, "name": station.name, "lines": out, "traffic": traffic, **({"partial": True} if partial else {})}


async def prim_direction_groups(station_id: str, line_id: str, lat: Optional[float] = None, lon: Optional[float] = None) -> List[dict]:
    """Les deux sens d'une ligne à une station (PRIM). Les terminus partiels (« Jules Joffrin » sur la 12) rejoignent leur sens :
    d'abord par le sens indiqué par les données (direction_type), sinon par quai (un quai = un sens), sinon par la géographie."""
    key = f"dgroups:{station_id}:{line_id}"
    if (hit := cache_get(key)) is not None:
        return hit
    data = await prim_get(f"/v2/navitia/stop_areas/{station_id}/lines/{line_id}/routes", {"depth": 2})
    routes = []
    for r in data.get("routes", []):
        d = r.get("direction", {}) or {}
        sa = d.get("stop_area") or {}
        n = re.sub(r"\s*\(.*?\)\s*$", "", sa.get("name") or d.get("name") or r.get("name") or "").strip()
        co = sa.get("coord") or {}
        try:
            la, lo = float(co["lat"]), float(co["lon"])
        except (KeyError, TypeError, ValueError):
            la = lo = None
        if n:
            routes.append((n, (r.get("direction_type") or "").lower(), la, lo))
    groups: List[dict] = []
    types = {t for _, t, _, _ in routes}
    if len(types) == 2 and "" not in types:
        tlist = sorted(types)
        groups = make_groups([[(n, la, lo) for n, t, la, lo in routes if t == tt] for tt in tlist], lat, lon)
    if not groups and len({n for n, *_ in routes}) > 2:
        try:  # un quai par sens : les destinations qui partent du même quai vont dans le même sens
            sps = (await prim_get(f"/v2/navitia/stop_areas/{station_id}/lines/{line_id}/stop_points", {"depth": 0})).get("stop_points", [])
            if 2 <= len(sps) <= 4:
                buckets = []
                for sp in sps:
                    rr = await prim_get(f"/v2/navitia/stop_points/{sp['id']}/lines/{line_id}/routes", {"depth": 2})
                    names = set()
                    for r in rr.get("routes", []):
                        d = r.get("direction", {}) or {}
                        names.add(re.sub(r"\s*\(.*?\)\s*$", "", (d.get("stop_area") or {}).get("name") or d.get("name") or "").strip())
                    buckets.append({x for x in names if x})
                if all(buckets) and not any(a & b for i, a in enumerate(buckets) for b in buckets[i + 1:]):
                    coords = {n: (la, lo) for n, _, la, lo in routes}
                    groups = make_groups([[(n, *coords.get(n, (None, None))) for n in sorted(b)] for b in buckets], lat, lon)
        except Exception as e:  # noqa: BLE001
            logger.info("direction groups by stop point failed: %s", e)
    if not groups:
        if lat is None:
            try:
                sa = (await prim_get(f"/v2/navitia/stop_areas/{station_id}", {"depth": 0})).get("stop_areas", [{}])[0]
                lat, lon = float(sa["coord"]["lat"]), float(sa["coord"]["lon"])
            except Exception:  # noqa: BLE001
                lat = lon = None
        dirs = [(n, la, lo) for n, _, la, lo in routes]
        groups = group_by_geometry(lat, lon, dirs) if lat is not None else make_groups([[d] for d in dirs])
    cache_set(key, groups, 7 * 86400)
    return groups


BRANCHED_METRO = {"7", "13"}  # lignes à deux branches : un ancien choix de terminus n'est pas élargi


async def departure_names(station: Station, line: Line, direction: Optional[str], group: List[str]) -> List[str]:
    """Terminus acceptés pour un sens. Anciens réglages (sans groupe) d'un métro parisien : on ajoute les terminus
    partiels du même sens (Jules Joffrin avec Mairie d'Aubervilliers), pour ne plus perdre de passages."""
    names = direction_names(direction, group)
    if group or not direction or line.mode != "metro" or line.code in BRANCHED_METRO or prim_key() is None \
            or station.id.startswith(("mock:", "ch:", "nav:", "gtfs:")):
        return names
    try:
        for g in await prim_direction_groups(station.id, line.id, station.lat, station.lon):
            if matches_direction(direction, [g["name"]]):
                return direction_names(direction, g["names"])
    except Exception as e:  # noqa: BLE001
        logger.info("direction group lookup failed: %s", e)
    return names


@api_router.get("/stations/directions")
async def station_directions(station_id: str, line_id: str, lat: Optional[float] = None, lon: Optional[float] = None):
    if station_id.startswith(("ch:", "nav:", "gtfs:")):
        return await other_directions(station_id, line_id)
    if station_id.startswith("mock:") or line_id.startswith("mock:") or prim_key() is None:
        code = line_id.split(":", 2)[2] if line_id.startswith("mock:line:") else line_id.split(":")[-1]
        dirs = MOCK_LINES.get(code, ("", "", []))[2]
        return {"demo": True, "directions": dirs, "groups": [{"name": n, "names": [n], "partial": []} for n in dirs]}
    try:
        # V12 (correction) : depuis V12, « Autour, à pied » (Mes lieux) donne les arrêts du fichier d'IDFM (« idfmap:IDFM:71408 »),
        # que PRIM ne connaît pas (404 → « Les deux directions s'afficheront » pour toutes les lignes) : on passe d'abord par
        # son vrai identifiant, comme pour suivre une ligne
        if station_id.startswith("idfmap:"):
            # V12.0.3 : la zone d'arrêt de cette ligne-là (le numéro de la carte n'est pas toujours celui de PRIM)
            station_id = (await idf_stop_for_line(Station(id=station_id, name="", lat=lat, lon=lon), Line(id=line_id, code=""))
                          if lat is not None and lon is not None else await resolve_idfmap(station_id, "", lat, lon))
        groups = await prim_direction_groups(station_id, line_id, lat, lon)
        return {"demo": False, "directions": [g["name"] for g in groups], "groups": groups}
    except Exception as e:
        logger.warning("PRIM directions failed: %s", e)
        raise HTTPException(502, "Directions unavailable")


# ---------------------------------------------------------------- 4.0 : lieux, lignes de l'écran, recherche, itinéraire
def set_places(dev: Device, places: List[Place]) -> None:
    ids = [p.id for p in places]
    if len(set(ids)) != len(ids):
        raise HTTPException(422, "Duplicate place id")
    dev.places = list(places)[:MAX_PLACES]
    home = dev.profiles.setdefault("home", Profile(transport_count=1))
    if dev.places:
        home.address = dev.places[0].address  # le premier lieu donne la météo et l'heure du soleil
    valid = set(ids)
    for x in home.extras:
        if x.place_id and x.place_id not in valid:
            x.place_id = None
    if home.place_id and home.place_id not in valid:
        home.place_id = None


class PlaceIn(BaseModel):
    name: str = Field(min_length=1, max_length=30)
    icon: str = Field(default="map-pin", max_length=24)
    address: Address


@api_router.put("/devices/{device_id}/places/{place_id}")
async def put_place(device_id: str, place_id: str, body: PlaceIn, request: Request = None, x_pin: Optional[str] = Header(default=None)):
    """Ajoute ou modifie un lieu (Domicile, Travail, Maison de vacances…). Appeler deux fois revient au même."""
    if not re.fullmatch(r"[A-Za-z0-9_-]{1,20}", place_id):
        raise HTTPException(400, "Invalid place id")
    dev = await load_device(device_id, request)
    check_pin(dev, x_pin)
    before = dev.to_mongo()
    pl = Place(id=place_id, **body.model_dump())
    places = list(dev.places)
    i = next((k for k, p in enumerate(places) if p.id == place_id), None)
    if i is None:
        if len(places) >= MAX_PLACES:
            raise HTTPException(409, "Too many places")
        places.append(pl)
    else:
        places[i] = pl
    set_places(dev, places)
    await save_diff(dev, before)
    return device_public(dev)


@api_router.delete("/devices/{device_id}/places/{place_id}")
async def delete_place(device_id: str, place_id: str, request: Request = None, x_pin: Optional[str] = Header(default=None)):
    """Retire un lieu ; ses lignes restent à l'écran (sans lieu)."""
    dev = await load_device(device_id, request)
    check_pin(dev, x_pin)
    before = dev.to_mongo()
    set_places(dev, [p for p in dev.places if p.id != place_id])
    await save_diff(dev, before)
    return device_public(dev)


class LineIn(BaseModel):
    id: str = Field(min_length=1, max_length=40)
    station: Station
    line: Line
    direction: Optional[str] = None
    both_directions: bool = False
    direction_group: List[str] = Field(default_factory=list, max_length=8)
    walk_minutes: int = Field(default=0, ge=0, le=90)  # 0 : calculé depuis la distance au lieu
    place_id: Optional[str] = Field(default=None, max_length=20)
    visible: bool = True


class LinePatch(BaseModel):
    """Champs à changer (absents ou null : inchangés). place_id "" : retirer le lieu."""
    direction: Optional[str] = None
    both_directions: Optional[bool] = None
    direction_group: Optional[List[str]] = Field(default=None, max_length=8)
    walk_minutes: Optional[int] = Field(default=None, ge=0, le=90)
    place_id: Optional[str] = Field(default=None, max_length=20)
    visible: Optional[bool] = None


def _set_main(p: Profile, body: "LineIn", place: Optional[Place]) -> None:
    p.station, p.line = body.station, body.line
    p.direction = None if body.both_directions else body.direction
    p.both_directions = body.both_directions
    p.direction_group = [] if body.both_directions else body.direction_group
    p.place_id = body.place_id
    if p.address is None:
        p.address = place.address if place else Address(label=body.station.name, lat=body.station.lat, lon=body.station.lon)
    p.walk_auto = body.walk_minutes or walk_from(place.address if place else p.address, body.station, p.pace)[0]
    p.walk_adjust = 0
    p.main_visible = body.visible


@api_router.post("/devices/{device_id}/lines")
async def add_line(device_id: str, body: LineIn, request: Request = None, x_pin: Optional[str] = Header(default=None)):
    """Ajoute une ligne à l'écran (ou la remplace si son id existe déjà : renvoyer la même demande ne crée pas de doublon).
    La toute première ligne devient le trajet principal."""
    dev = await load_device(device_id, request)
    check_pin(dev, x_pin)
    # V12 (correction) : un arrêt d'« Autour, à pied » (« idfmap:… ») est rangé sous son vrai identifiant PRIM, pour que
    # les directions, le plan de la ligne et les horaires le retrouvent ensuite
    if body.station.id.startswith("idfmap:") and prim_key() is not None:
        try:
            body.station.id = await idf_stop_for_line(body.station, body.line)
        except Exception as e:  # noqa: BLE001 — sans PRIM, la ligne est gardée telle quelle
            logger.info("idfmap %s : %s", body.station.id, e)
    before = dev.to_mongo()
    p = dev.profiles.setdefault("home", Profile(transport_count=1))
    place = next((x for x in dev.places if x.id == body.place_id), None)
    if body.id == MAIN_ID or not (p.station and p.line):
        _set_main(p, body, place)
    else:
        x = ExtraStop(id=body.id, station=body.station, line=body.line, direction=None if body.both_directions else body.direction,
                      both_directions=body.both_directions, direction_group=[] if body.both_directions else body.direction_group,
                      walk_minutes=body.walk_minutes, place_id=body.place_id, visible=body.visible)
        i = next((k for k, e in enumerate(p.extras) if e.id == body.id), None)
        if i is not None:
            p.extras[i] = x
        elif len(p.extras) >= MAX_EXTRAS:
            raise HTTPException(409, "Too many lines")
        else:
            p.extras.append(x)
    await save_diff(dev, before)
    return device_public(dev)


@api_router.put("/devices/{device_id}/lines/{line_id}")
async def patch_line(device_id: str, line_id: str, body: LinePatch, request: Request = None, x_pin: Optional[str] = Header(default=None)):
    dev = await load_device(device_id, request)
    check_pin(dev, x_pin)
    before = dev.to_mongo()
    p = dev.profiles.setdefault("home", Profile(transport_count=1))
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
                p.walk_auto, p.walk_adjust = walk_from(place.address if place else p.address, p.station, p.pace)[0], 0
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
    await save_diff(dev, before)
    return device_public(dev)


@api_router.delete("/devices/{device_id}/lines/{line_id}")
async def delete_line(device_id: str, line_id: str, request: Request = None, x_pin: Optional[str] = Header(default=None)):
    """Retire une ligne. Retirer le trajet principal : la ligne suivante prend sa place."""
    dev = await load_device(device_id, request)
    check_pin(dev, x_pin)
    before = dev.to_mongo()
    p = dev.profiles.setdefault("home", Profile(transport_count=1))
    if line_id == MAIN_ID:
        if p.extras:
            x = p.extras.pop(0)
            p.station, p.line, p.direction, p.both_directions = x.station, x.line, x.direction, x.both_directions
            p.direction_group, p.place_id, p.main_visible = x.direction_group, x.place_id, x.visible
            p.walk_auto = x.walk_minutes or walk_minutes(x.station.distance_m, p.pace)
            p.walk_adjust = 0
            p.stop_order = [i for i in p.stop_order if i != x.id]
        else:
            p.station = p.line = None
            p.direction, p.both_directions, p.direction_group = None, False, []
    else:
        p.extras = [e for e in p.extras if e.id != line_id]
        p.stop_order = [i for i in p.stop_order if i != line_id]
    await save_diff(dev, before)
    return device_public(dev)


class OrderIn(BaseModel):
    order: List[str] = Field(max_length=MAX_EXTRAS + 1)


@api_router.put("/devices/{device_id}/lines_order")
async def lines_order(device_id: str, body: OrderIn, request: Request = None, x_pin: Optional[str] = Header(default=None)):
    dev = await load_device(device_id, request)
    check_pin(dev, x_pin)
    before = dev.to_mongo()
    p = dev.profiles.setdefault("home", Profile(transport_count=1))
    p.stop_order = clean_order(body.order, {MAIN_ID, *(e.id for e in p.extras)})
    await save_diff(dev, before)
    return device_public(dev)


# ---------------------------------------------------------------- réveil du téléphone (envoyé par l'appli, même fermée)
PHONE_ALARM_ID = "telephone"


class PhoneAlarmIn(BaseModel):
    at: Optional[int] = Field(default=None, ge=0, le=4_102_444_800_000)  # prochain réveil (epoch en ms) ; None : aucun
    follow: Optional[bool] = None  # suivre (ou ne plus suivre) le réveil du téléphone
    app: Optional[str] = Field(default=None, max_length=120)  # 9.0 : l'appli qui a posé ce réveil (com.android.deskclock…)
    skipped: Optional[int] = Field(default=None, ge=0, le=4_102_444_800_000)  # 9.0 : un « réveil » écarté (heure du coucher, hors des heures de réveil), pour l'afficher
    # 10.0 : OptiGo est la source des réveils. L'appli 10.0 envoie keep_others=true : suivre le téléphone vient EN
    # PLUS des réveils de l'appli (avant, ils étaient tous éteints, « mis en attente », dès qu'on reliait l'Horloge).
    keep_others: Optional[bool] = None
    by: Optional[str] = Field(default=None, max_length=12)  # qui envoie : « android » (récepteur), « app », « fond » (tâche de fond)


def phone_alarm_list(alarms: List[Alarm], at: Optional[datetime]) -> Optional[List[Alarm]]:
    """Le réveil « Téléphone » de l'objet, calé sur le prochain réveil du téléphone (None : rien à changer)."""
    i = next((k for k, a in enumerate(alarms) if a.id == PHONE_ALARM_ID), None)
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
    base = cur.model_dump() if cur else Alarm().model_dump()
    a = Alarm(**{**base, "id": PHONE_ALARM_ID, "label": "Téléphone", "enabled": on, "time": t, "days": [day]})
    if i is not None:
        return [a if k == i else x for k, x in enumerate(alarms)]
    if len(alarms) >= MAX_ALARMS:
        return None
    return [a, *alarms]  # en tête : c'est lui que l'accueil et l'horloge annoncent


@api_router.post("/devices/{device_id}/phone_alarm")
async def phone_alarm(device_id: str, body: PhoneAlarmIn, request: Request = None, x_pin: Optional[str] = Header(default=None)):
    """Appelé par le téléphone dès que son prochain réveil change (récepteur Android, même appli fermée), par la tâche
    de fond toutes les 15 min et à l'ouverture de l'appli."""
    dev = await load_device(device_id, request)
    check_pin(dev, x_pin)
    before = dev.to_mongo()
    was_following = dev.follow_phone_alarm
    if body.follow is not None:
        dev.follow_phone_alarm = body.follow
    now = datetime.now(PARIS)
    if body.follow is True and not was_following and not body.keep_others:
        # 5.0 (appli d'avant la 10.0) : l'objet sonne comme le téléphone, et seulement comme lui. Les autres réveils
        # allumés sont mis en attente, puis rallumés si l'on arrête de suivre le téléphone. 10.0 : seulement au moment
        # où l'on relie (avant, chaque envoi les éteignait de nouveau, même rallumés à la main).
        dev.alarms = [a.model_copy(update={"enabled": False, "held": True}) if a.id != PHONE_ALARM_ID and a.enabled else a
                      for a in dev.alarms]
    if not dev.follow_phone_alarm:
        if body.follow is False:
            dev.alarms = [a.model_copy(update={"enabled": True, "held": False}) if a.held else a
                          for a in dev.alarms if a.id != PHONE_ALARM_ID] or [Alarm()]
            dev.alarm = dev.alarms[0]
    else:
        tz = ZoneInfo((dev.profiles.get("home") or Profile()).timezone)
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
        new = None if keep else phone_alarm_list(dev.alarms, None if same else at)
        # 10.0 : quatre réveils déjà sur l'objet : le réveil « Téléphone » n'a pas de place (avant : rien ne le disait)
        full = (not keep and not same and at is not None and new is None
                and not any(a.id == PHONE_ALARM_ID for a in dev.alarms) and len(dev.alarms) >= MAX_ALARMS)
        if new is not None:
            dev.alarms = new
            dev.alarm = new[0]
        dev.phone_alarm = {"at": prev if keep else (at.isoformat() if at else None), "synced": now.isoformat(), "app": (body.app or "")[:120],
                           "skipped": datetime.fromtimestamp(body.skipped / 1000, tz).isoformat() if body.skipped else None,
                           "same": same, "full": full, "by": (body.by or "")[:12] or None}
    await save_diff(dev, before)
    return {"ok": True, "follow": dev.follow_phone_alarm, "phone_alarm": dev.phone_alarm,
            "alarms": [a.model_dump() for a in dev.alarms]}


# ---------------------------------------------------------------- recherche de stations et de lignes (partout)
def navitia_mode(pm: Any) -> Optional[str]:
    """Mode physique Navitia (« physical_mode:Metro », « RapidTransit », « Tramway »…) → mode de l'appli."""
    s = (pm.get("id") or pm.get("name") or "") if isinstance(pm, dict) else str(pm or "")
    s = s.lower()
    if "tram" in s:
        return "tram"
    if "busrapidtransit" in s or "tzen" in s or "noctilien" in s or "shuttle" in s or "navette" in s or "bus" in s or "coach" in s:
        return "bus"
    if "metro" in s or "métro" in s or "funicular" in s or "cable" in s or "câble" in s:
        return "metro"
    if "rapidtransit" in s or s.endswith("rer") or "rer " in s or ":rer" in s:
        return "rer"
    if "train" in s or "transilien" in s or "ter" == s.split(":")[-1] or "longdistance" in s:
        return "train"
    return None


IDF_TRAINS = frozenset("HJKLNPRU")  # Transilien


def repair_mode(code: str, mode: Optional[str]) -> Optional[str]:
    """Île-de-France : le numéro d'une ligne ne ment pas. « T3b » est un tram, « A » à « E » un RER, « J » ou « L » un
    train (Transilien), quoi qu'en dise le mode physique reçu (la ligne J arrivait en RER, des trams en bus)."""
    c = (code or "").strip()
    if re.fullmatch(r"T\d{1,2}[ab]?", c, re.I):
        return "tram"
    rail = mode in (None, "rer", "train", "metro")  # un bus « A » ou « L » d'une ville de banlieue reste un bus
    if rail and c.upper() in RER_CODES:
        return "rer"
    if rail and (c.upper() in IDF_TRAINS or c.upper() in ("TER", "TGV")):
        return "train"
    return mode


MODE_RANK = {"tram": 0, "metro": 1, "rer": 2, "train": 3, "bus": 4}


def navitia_line(l: dict, fallback: Optional[str] = None) -> Optional[Line]:
    modes = [navitia_mode(m) for m in (l.get("physical_modes") or [])] + [navitia_mode(l.get("commercial_mode") or {})]
    code = l.get("code") or (l.get("name") or "?")[:5]
    if code.upper().startswith("RER "):
        code = code[4:]
    # une ligne de tram avec des bus de remplacement a deux modes physiques : le tram l'emporte
    found = sorted({m for m in modes if m}, key=lambda m: MODE_RANK.get(m, 9))
    mode = repair_mode(code, found[0] if found else fallback)
    if not mode or not l.get("id"):
        return None
    return Line(id=l["id"], code=code[:6], color=hex_color(l.get("color"), "#000000"), text_color=hex_color(l.get("text_color"), "#FFFFFF"), mode=mode)


def clean_place(name: str) -> str:
    return re.sub(r"\s*\(.*?\)\s*$", "", name or "").strip()


LINE_QUERY = re.compile(r"^\s*(?:ligne|line|rer|bus|tram|tramway|m[ée]tro|m|t)?\s*([a-z]?\d{1,3}[a-z]?|[a-e])\s*$", re.I)


async def prim_all_lines(stop_area_id: str) -> List[Line]:
    key = f"alllines:{stop_area_id}"
    if (c := cache_get(key)) is not None:
        return c
    data = await prim_get(f"/v2/navitia/stop_areas/{stop_area_id}/lines", {"count": 60, "depth": 1})
    lines = [x for x in (navitia_line(l) for l in data.get("lines", [])) if x]
    order = {"metro": 0, "rer": 1, "train": 2, "tram": 3, "bus": 4}
    lines.sort(key=lambda l: (order.get(l.mode, 9), len(l.code), l.code))
    cache_set(key, lines, 86400)
    return lines


async def _search_idf_local(q: str) -> tuple[list, list]:
    """V12.0.6 : les stations d'Île-de-France trouvées dans l'index fait par GitHub (sur le serveur, sans attendre PRIM,
    qui met 1 à 3 s) ; les identifiants « idfmap: » sont retrouvés chez PRIM au moment des horaires et des directions."""
    ix = stop_index("idf")
    if not ix or prim_key() is None:
        return [], []
    out = []
    for st in ix.search(q, 8):
        ls = []
        for x in st["lines"]:
            code = x["code"][1:] if x["mode"] == "metro" and re.fullmatch(r"M\d+b?", x["code"]) else x["code"]
            ls.append({"id": f"line:{x['id']}", "code": code, "color": x["color"], "text_color": x["text_color"], "mode": repair_mode(code, x["mode"])})
        if ls:
            out.append({"id": f"idfmap:{st['id']}", "name": st["name"], "city": "", "lat": st["lat"], "lon": st["lon"], "network": "idf",
                        "network_label": "Île-de-France", "modes": sorted({x["mode"] for x in ls}), "lines": ls})
    return out, []


async def _search_idf(q: str, places: bool = True) -> tuple[list, list]:
    """`places` faux (V13) : l'index du serveur a déjà trouvé des stations — on ne demande pas les arrêts à Navitia
    (le quota le plus serré), seulement les lignes quand on cherche une ligne (« 12 », « RER B »)."""
    if prim_key() is None:
        n = norm(q)
        hits = [s for s in mock_all_stations() if n in norm(s.name)]
        return [{"id": s.id, "name": s.name, "city": "Paris", "lat": s.lat, "lon": s.lon, "network": "idf",
                 "network_label": "Île-de-France", "modes": sorted({l.mode for l in s.lines}), "lines": [l.model_dump() for l in s.lines]}
                for s in hits[:8]], []
    stations, lines = [], []
    data = await prim_get("/v2/navitia/places", {"q": q, "type[]": "stop_area", "count": 8, "depth": 2}) if places else {}
    for pl in data.get("places", []):
        sa = pl.get("stop_area") or {}
        if not sa.get("id"):
            continue
        city = next((a.get("name") for a in sa.get("administrative_regions") or [] if a.get("name")), "")
        ls = [x for x in (navitia_line(l) for l in sa.get("lines") or []) if x]
        modes = sorted({m for m in (navitia_mode(x) for x in sa.get("physical_modes") or []) if m} | {l.mode for l in ls})
        stations.append({"id": sa["id"], "name": clean_place(sa.get("name", "")), "city": city,
                         "lat": float(sa["coord"]["lat"]), "lon": float(sa["coord"]["lon"]), "network": "idf",
                         "network_label": "Île-de-France", "modes": modes, "lines": [l.model_dump() for l in ls]})
    if LINE_QUERY.match(q):
        data = await prim_get("/v2/navitia/pt_objects", {"q": q, "type[]": "line", "count": 6, "depth": 1})
        for o in data.get("pt_objects", []):
            ln = navitia_line(o.get("line") or {})
            if ln:
                lines.append({**ln.model_dump(), "name": (o.get("line") or {}).get("name", ""), "network": "idf", "network_label": "Île-de-France"})
    return stations, lines


def _near_city(lat: float, lon: float, max_m: float = 20000) -> str:
    """V14 (QA-03) : la grande ville la plus proche d'un arrêt (un réseau de ville, pas régional), à moins de `max_m`."""
    best, city = max_m, ""
    for n, m in NETWORKS.items():
        if m.get("auto") or not m.get("center"):
            continue
        name = "Paris" if n == "idf" else (m.get("city") or "")
        if not name or name == "Suisse":
            continue
        d = haversine_m(lat, lon, *m["center"])
        if d < best:
            best, city = d, name
    return city


async def _search_gtfs(net: str, q: str) -> tuple[list, list]:
    g = await gtfs_lookup(net)
    label = NETWORKS[net]["label"]
    city = NETWORKS[net].get("city") or label.split(" ·")[0]
    from gtfs import query_words
    if norm(q) in (norm(city), norm(label), net):  # « Nancy », « Lyon » : les grandes stations de la ville
        hits = sorted(g.stations.values(), key=lambda st: -len(g.station_lines(st["id"])))[:6]
        found = [{**st, "lines": g.station_lines(st["id"])} for st in hits]
    else:
        # 8.0 : « capitole toulouse », « gare nantes » : le nom de la ville n'est pas dans celui de la station
        words, cw = query_words(q), query_words(city)
        rest = [w for w in words if w not in cw]
        found = g.search(" ".join(rest), 6) if cw and rest and len(rest) < len(words) else g.search(q, 6)
    # deux « Perrache » à 200 m (la station du métro, un arrêt de bus) : le petit disparaît si ses lignes sont déjà au grand
    kept: list = []
    for st in found:
        big = next((o for o in kept if norm(o["name"]) == norm(st["name"]) and haversine_m(o["lat"], o["lon"], st["lat"], st["lon"]) < 400), None)
        if big and {r["id"] for r in st["lines"]} <= {r["id"] for r in big["lines"]}:
            continue
        kept.append(st)
    # V14 (QA-03, 21/12 : « Castellane » à Marseille disait « Cabriès », la gare de Nantes « Chailland ») : un réseau
    # régional (trouvé automatiquement) porte le nom d'une seule de ses villes ; ses arrêts prennent celui de la grande
    # ville la plus proche (moins de 20 km), sinon aucun plutôt qu'un faux
    auto = bool(NETWORKS[net].get("auto"))
    stations = [{"id": f"gtfs:{net}:{s['id']}", "name": s["name"], "city": _near_city(s["lat"], s["lon"]) if auto else city,
                 "lat": s["lat"], "lon": s["lon"],
                 "network": net, "network_label": label, "modes": sorted({r["mode"] for r in s["lines"]}),
                 "lines": [gtfs_line(net, r).model_dump() for r in s["lines"]]} for s in kept]
    lines = []
    m = LINE_QUERY.match(q)
    if m:
        codes = {m.group(1).upper().lstrip("0"), norm(q).upper().lstrip("0")}
        for r in g.routes.values():
            if r["code"].upper().lstrip("0") in codes:
                lines.append({**gtfs_line(net, r).model_dump(), "name": r["name"], "network": net, "network_label": label})
    return stations, lines


async def _search_ch(q: str) -> tuple[list, list]:
    data = await ch_get("/locations", {"query": q, "type": "station"})
    out = []
    for st in (data.get("stations") or [])[:5]:
        co = st.get("coordinate") or {}
        if not st.get("id") or not co.get("x"):
            continue
        out.append({"id": f"ch:{st['id']}", "name": st.get("name", ""), "city": "Suisse", "lat": float(co["x"]), "lon": float(co["y"]),
                    "network": "lausanne", "network_label": "Suisse", "modes": [], "lines": []})
    return out, []


def expand_abbrev(q: str) -> str:
    """« St Lazare » → « Saint Lazare », « Pte Maillot » → « Porte Maillot » (les mots abrégés seuls, le reste intact)."""
    from gtfs import ABBREV

    def one(m: "re.Match") -> str:
        w = m.group(0)
        full = ABBREV.get(norm(w).rstrip("."))
        return full.capitalize() if full and w[:1].isupper() else (full or w)
    return re.sub(r"\b[A-Za-z]{2,3}\b\.?", one, q)


@api_router.get("/stations/search")
async def stations_search(q: str, lat: Optional[float] = None, lon: Optional[float] = None):
    """N'importe quelle station ou ligne, par son nom, son numéro ou sa ville : Île-de-France (PRIM), Nancy et Nice
    (données ouvertes), Suisse. Les stations les plus proches de vous d'abord, à nom égal."""
    q = expand_abbrev(q.strip()[:60])  # V14 (QA-03) : « St Lazare » cherché comme « Saint Lazare » partout
    if len(norm(q)) < 2:
        return {"stations": [], "lines": [], "demo": prim_key() is None}
    near_ch = lat is None or haversine_m(lat, lon, 46.52, 6.63) < 250_000
    key = f"search:{norm(q)}:{int(near_ch)}:{round(lat or 0)}:{round(lon or 0)}"
    hit = cache_get(key)
    if hit is None:
        jobs = []
        local_hits = False
        if lat is None or haversine_m(lat, lon, 48.86, 2.35) < 150_000:
            # V12.0.6 : l'index du serveur, tout de suite. V13 : s'il trouve des stations, Navitia n'est pas redemandé
            # pour les arrêts (il ne l'est plus que pour les lignes, ou quand l'index ne trouve rien)
            try:
                local = await _search_idf_local(q)
                local_hits = bool(local[0])
            except Exception as e:  # noqa: BLE001
                logger.info("search local: %s", e)
                local = None
            if local is not None:
                async def _ready(v=local):
                    return v
                jobs.append(_ready())
        if not local_hits or LINE_QUERY.match(q):
            jobs.insert(0, _search_idf(q, places=not local_hits))
        from gtfs import query_words
        qw = set(query_words(q))
        for net, meta in NETWORKS.items():
            if meta.get("provider") != "gtfs":
                continue
            # 8.0 : 36 réseaux. Près de vous (moins de 150 km), ou nommé dans la recherche (« capitole toulouse ») ;
            # sans position, partout
            named = bool(set(query_words(meta.get("city") or "")) & qw)
            # V14 (TRAIN-01, 21/12) : les gares SNCF (TER, Intercités, TGV) de toute la France, toujours cherchées
            if net == sncf_net() and stop_index(net):
                jobs.append(_search_gtfs(net, q))
                continue
            if lat is not None and not named and haversine_m(lat, lon, *meta["center"]) > 150_000:
                continue
            # 10.0 : sans position, les centaines de réseaux de toute la France seulement si leur ville est nommée
            # (sinon chaque recherche relirait tous leurs index)
            if lat is None and not named and meta.get("auto"):
                continue
            if stop_index(net) or net in _GTFS or (lat is not None and network_at(lat, lon) == net):
                jobs.append(_search_gtfs(net, q))
        if len(norm(q)) >= 3 and (lat is None or haversine_m(lat, lon, 46.52, 6.63) < 250_000):
            jobs.append(_search_ch(q))
        # V11 suite n°2 (fluidité) : on répond avec les sources prêtes en 2,5 s ; les plus lentes finissent en arrière-plan
        # et la recherche complète est gardée pour la fois suivante (avant : la plus lente, jusqu'à 20 s, faisait attendre)
        tasks = [asyncio.ensure_future(asyncio.wait_for(j, 20)) for j in jobs]
        # V12.0.6 : des stations déjà trouvées (l'index du serveur) au bout de 0,6 s : on répond, la suite arrive au
        # second appel de l'appli ; sinon on attend jusqu'à 2,5 s comme avant
        done, pending = await asyncio.wait(tasks, timeout=0.6)
        if pending and not any(t.done() and not t.cancelled() and t.exception() is None and t.result()[0] for t in tasks):
            done, pending = await asyncio.wait(tasks, timeout=1.9)

        def collect(ts):
            st, ln, bad = [], [], False
            for t in ts:
                e = t.exception() if t.done() and not t.cancelled() else None
                if not t.done() or t.cancelled() or e is not None:
                    if e is not None:
                        logger.info("search: %s", e)
                    bad = True
                    continue
                st += t.result()[0]
                ln += t.result()[1]
            return {"stations": st, "lines": ln}, bad

        hit, failed = collect(tasks)
        # 7.0 : une source qui n'a pas répondu (PRIM lent) ne fige plus une recherche vide pendant dix minutes
        if not failed:
            cache_set(key, hit, 86400 if hit["stations"] or hit["lines"] else 600)
        else:
            if pending:
                hit["partial"] = True  # V11 : l'appli redemande dans 2,5 s et reçoit alors la recherche complète
            if hit["stations"] or hit["lines"]:
                cache_set(key, hit, 60)
            if pending:
                async def finish():
                    await asyncio.wait(tasks)
                    full, bad = collect(tasks)
                    if full["stations"] or full["lines"]:
                        cache_set(key, full, 86400 if not bad else 120)
                asyncio.create_task(finish())
    stations = [dict(s) for s in hit["stations"]]
    for s in stations:
        s["distance_m"] = round(haversine_m(lat, lon, s["lat"], s["lon"])) if lat is not None else None
    heavy = lambda x: any(m != "bus" for m in (x.get("modes") or []))  # noqa: E731
    if (sn := sncf_net()):  # V14 (TRAIN-01) : la gare SNCF plutôt que la « gare » d'un réseau de région (sans horaires lisibles)
        stations = prefer_sncf_gares(stations, sn)
    stations.sort(key=lambda s: search_rank(q, s["name"], s["distance_m"], heavy(s)))
    # la même station trouvée deux fois (la gare SNCF et la station du réseau, à 150 m) : on garde la première
    # V14 (lot 1, 20/12 : « Masséna » à Lyon ne trouvait que l'arrêt de bus, 100 m plus près que la station du métro A,
    # qui disparaissait) : entre deux homonymes, la station de métro, tram ou train l'emporte sur l'arrêt de bus
    seen: list = []
    for s in stations:
        i = next((j for j, o in enumerate(seen) if norm(o["name"]) == norm(s["name"]) and haversine_m(o["lat"], o["lon"], s["lat"], s["lon"]) < 250), None)
        if i is not None:
            if heavy(s) and not heavy(seen[i]):
                seen[i] = s
            continue
        seen.append(s)
    return {"stations": seen[:12], "lines": hit["lines"][:8], "demo": prim_key() is None, "partial": bool(hit.get("partial"))}


def search_rank(q: str, name: str, dist: Optional[int], heavy: bool = False) -> tuple:
    """Le classement d'une station trouvée : d'abord ce qui est dans la région (moins de 60 km) ; puis ce dont le nom
    répond à la recherche ; V14 (QA-03, 21/12 : « Hôtel de Ville » depuis Lyon donnait Saint-Étienne, à 50 km, avant
    la station du métro A et C) : parmi eux, ce qui est dans l'agglomération (moins de 40 km) ; puis le nom le plus proche de la
    recherche (le même, qui commence pareil, dont chaque mot commence par un mot cherché) ; à nom égal, une station de
    métro, tram ou train avant un arrêt de bus (« St Lazare » : la gare avant l'arrêt du 29) ; puis la plus proche."""
    from gtfs import query_words
    words = query_words(q)
    n = "".join(words) if words else norm(q)  # « st lazare » → « saintlazare » (comme norm)
    toks = [norm(w) for w in re.split(r"[^0-9A-Za-zÀ-ÿ]+", name) if norm(w)]
    nm = norm(name)
    far = 1 if dist is not None and dist > 60000 else 0
    if nm == n:
        text = 0
    elif nm.startswith(n):
        text = 1
    elif words and all(any(t.startswith(w) for t in toks) for w in words):
        text = 2
    else:
        text = 3
    city = 0 if dist is None or dist <= 40000 else 1  # l'agglomération (Marne-la-Vallée – Chessy est à 32 km de Paris)
    # le même nom ou qui commence pareil : la station avant l'arrêt de bus (« Montparnasse » : le métro, pas le bus)
    return (far, 0 if text <= 2 else 1, city, 0 if text <= 1 else 1, 0 if heavy else 1, text, dist if dist is not None else 0)


@api_router.get("/stations/lines")
async def station_lines(station_id: str, lat: Optional[float] = None, lon: Optional[float] = None, name: str = "",
                        slat: Optional[float] = None, slon: Optional[float] = None):
    """Toutes les lignes d'une station trouvée par la recherche (métro, RER, tram, bus), avec la distance depuis le lieu."""
    lines: List[Line] = []
    demo = False
    try:
        if station_id.startswith("gtfs:"):
            net, sid, _ = gtfs_ids(station_id)
            g = await gtfs_lookup(net)
            st = g.station(sid) or {}
            lines = [gtfs_line(net, r) for r in g.station_lines(sid)]
            name, slat, slon = st.get("name", name), st.get("lat", slat), st.get("lon", slon)
        elif station_id.startswith("ch:"):
            board = await ch_get("/stationboard", {"id": station_id[3:], "limit": 60})
            seen: dict[str, Line] = {}
            for e in board.get("stationboard") or []:
                ln = ch_line(e.get("category", ""), str(e.get("number") or ""))
                seen.setdefault(ln.id, ln)
            lines = sorted(seen.values(), key=lambda l: (l.mode, len(l.code), l.code))
            sta = board.get("station") or {}
            co = sta.get("coordinate") or {}
            name = sta.get("name") or name
            if co.get("x"):
                slat, slon = float(co["x"]), float(co["y"])
        elif station_id.startswith("mock:") or prim_key() is None:
            demo = True
            st = next((s for s in mock_all_stations() if s.id == station_id), None)
            if st:
                lines, name, slat, slon = st.lines, st.name, st.lat, st.lon
        else:
            if station_id.startswith("idfmap:"):  # 8.0 : touchée sur la carte
                station_id = await resolve_idfmap(station_id, name, slat, slon)
            lines = await prim_all_lines(station_id)
            if slat is None:
                sa = (await prim_get(f"/v2/navitia/stop_areas/{station_id}", {"depth": 0})).get("stop_areas", [{}])[0]
                name = clean_place(sa.get("name") or name)
                slat, slon = float(sa["coord"]["lat"]), float(sa["coord"]["lon"])
    except Exception as e:  # noqa: BLE001
        logger.warning("station lines %s failed: %s", station_id, e)
        raise HTTPException(502, "Lines unavailable")
    dist = round(haversine_m(lat, lon, slat, slon)) if lat is not None and slat is not None else 0
    st = Station(id=station_id, name=name or "Station", lat=slat or 0, lon=slon or 0, distance_m=dist, lines=lines)
    return {"demo": demo, "station": {**st.model_dump(), "walk_minutes": walk_minutes(dist) if dist else 0}}


@api_router.get("/lines/stations")
async def line_stations(line_id: str):
    """Les stations d'une ligne (choisie par son numéro dans la recherche)."""
    try:
        if line_id.startswith("gtfs:"):
            net, rid = line_id.split(":", 2)[1:]
            g = await gtfs_lookup(net)
            return {"stations": [{**s, "id": f"gtfs:{net}:{s['id']}"} for s in g.route_stations(rid)]}
        if line_id.startswith(("mock:", "ch:")) or prim_key() is None:
            return {"stations": []}
        key = f"linestops:{line_id}"
        if (c := cache_get(key)) is not None:
            return {"stations": c}
        data = await prim_get(f"/v2/navitia/lines/{line_id}/stop_areas", {"count": 200, "depth": 1})
        out = [{"id": sa["id"], "name": clean_place(sa.get("name", "")), "lat": float(sa["coord"]["lat"]), "lon": float(sa["coord"]["lon"])}
               for sa in data.get("stop_areas", []) if sa.get("coord")]
        out.sort(key=lambda s: norm(s["name"]))
        cache_set(key, out, 7 * 86400)
        return {"stations": out}
    except Exception as e:  # noqa: BLE001
        logger.warning("line stations %s failed: %s", line_id, e)
        raise HTTPException(502, "Stations unavailable")


# ---------------------------------------------------------------- 10.0 : fiche horaire d'une ligne à une station
from transit import device_api_url, line_neighbors, route_tables, shared_trip_page, timetable_day, timetable_view, trip_view  # noqa: E402


async def prim_stop_of(station_id: str, line_id: str) -> str:
    """V14 (bug du 14/12 : « Fiche horaire indisponible » à Rome, ligne 2) : depuis V12.0.6, la recherche donne les stations
    d'Île-de-France sous l'identifiant de l'index du serveur (« idfmap:IDFM:71408 »), que PRIM ne connaît pas. Les
    directions et les lignes le traduisaient, mais pas la fiche horaire, les trains ni les arrêts voisins : PRIM répondait
    « inconnu », d'où la fiche vide. → la zone d'arrêt PRIM de cette ligne (idf_stop_for_line, gardée 7 jours)."""
    if not station_id.startswith("idfmap:"):
        return station_id
    ix = stop_index("idf")
    st = ix.stations.get(station_id.split(":", 1)[1]) if ix is not None else None
    if st:
        return await idf_stop_for_line(Station(id=station_id, name=st.get("name", ""), lat=st["lat"], lon=st["lon"]), Line(id=line_id, code=""))
    return await resolve_idfmap(station_id, "", None, None)


async def _timetable_secs(station_id: str, line_id: str, day) -> tuple[list[tuple[int, str]], str]:
    """Les passages prévus d'une journée : (secondes depuis minuit, terminus), et la source. GtfsLoading pendant la
    première lecture d'un réseau ; une exception si la source ne répond pas."""
    if station_id.startswith("gtfs:"):
        net, sid, rid = gtfs_ids(station_id, line_id)
        g = await gtfs_net(net, wait=8, need={sid})
        return g.timetable(sid, rid or "", day), "gtfs"
    base = datetime(day.year, day.month, day.day, tzinfo=PARIS)
    params = {"from_datetime": day.strftime("%Y%m%dT030000"), "duration": 86400, "items_per_schedule": 400,
              "data_freshness": "base_schedule", "depth": 0, "count": 10}
    if station_id.startswith("nav:"):
        _, cov, sid = _parse_station(station_id)
        data = await navitia_get(cov, f"/stop_areas/{sid}/lines/{line_id.split(':', 2)[2]}/stop_schedules", params)
        src = "navitia"
    else:
        station_id = await prim_stop_of(station_id, line_id)
        data = await prim_get(f"/v2/navitia/stop_areas/{station_id}/lines/{line_id}/stop_schedules", params)
        src = "prim"
    out: list[tuple[int, str]] = []
    for sc in data.get("stop_schedules") or []:
        dest = clean_place((sc.get("display_informations") or {}).get("direction") or "")
        for dt in sc.get("date_times") or []:
            try:
                t = datetime.strptime(dt.get("date_time") or dt.get("base_date_time"), "%Y%m%dT%H%M%S").replace(tzinfo=PARIS)
            except (TypeError, ValueError):
                continue
            out.append((int((t - base).total_seconds()), dest))
    out.sort()
    return out, src


@api_router.get("/lines/trains")
async def line_trains(station_id: str, line_id: str, direction: str = "", group: str = "", at: str = "",
                      day: Literal["today", "week", "sat", "sun"] = "today", count: int = 6):
    """V10, point 17 : RER, Transilien, TER — les prochains trains depuis une station, un par colonne avec son code
    mission, et leurs heures aux arrêts suivants (« — » s'il ne s'arrête pas). Île-de-France (PRIM) seulement pour
    l'instant ; ailleurs « unsupported » et l'appli garde la fiche heure par heure. `at` : « 8:00 » (sinon maintenant)."""
    now = datetime.now(PARIS)
    d = now.date() if day == "today" else timetable_day(day, now.date())
    try:
        hh, mm = (int(x) for x in at.split(":")) if at else (now.hour, now.minute)
    except ValueError:
        hh, mm = now.hour, now.minute
    when = datetime(d.year, d.month, d.day, hh % 24, mm % 60, tzinfo=PARIS)
    names = direction_names(direction, [x for x in group.split("|") if x]) if direction else []
    count = max(2, min(count, 10))
    if station_id.startswith(("gtfs:", "ch:", "nav:")):
        return {"unsupported": True, "tables": []}
    if station_id.startswith("mock:") or prim_key() is None:
        # démonstration : quelques gares de la ligne A, des codes mission, un train sur deux sans arrêt au bout
        stops = ["Nation", "Gare de Lyon", "Châtelet-Les Halles", "Auber", "Charles de Gaulle-Étoile", "La Défense", "Saint-Germain-en-Laye"]
        codes = ["ZEUS", "QIKY", "ZEUS", "NEMO", "QIKY", "ZEUS", "NEMO", "QIKY", "ZEUS", "NEMO"]
        base = hh * 60 + mm + 2
        trains = [{"code": codes[k], "times": [f"{((base + 4 * k + o) // 60) % 24}:{(base + 4 * k + o) % 60:02d}" if (codes[k] != "NEMO" or i < 5) and (codes[k] != "QIKY" or i != 6) else None
                                                for i, o in enumerate((0, 3, 5, 8, 14, 18, 32))]} for k in range(count)]
        return {"demo": True, "date": d.isoformat(), "at": f"{hh}:{mm:02d}", "tables": [{"direction": "Saint-Germain-en-Laye", "stops": stops, "trains": trains}]}
    key = f"rs:{station_id}:{line_id}:{when.strftime('%Y%m%dT%H%M')}:{count}"
    data = cache_get(key)
    try:
        station_id = await prim_stop_of(station_id, line_id)  # V14 : « idfmap: » → la zone d'arrêt PRIM
    except Exception as e:  # noqa: BLE001
        logger.warning("trains idfmap %s: %s", station_id, e)
        raise HTTPException(502, "Trains unavailable")
    if data is None:
        try:
            data = await prim_get(f"/v2/navitia/stop_areas/{station_id}/lines/{line_id}/route_schedules",
                                  {"from_datetime": when.strftime("%Y%m%dT%H%M00"), "items_per_schedule": count, "data_freshness": "base_schedule", "depth": 1})
            cache_set(key, data, 3600)
        except Exception as e:  # noqa: BLE001
            logger.warning("route schedules %s %s failed: %s", station_id, line_id, e)
            raise HTTPException(502, "Trains unavailable")
    name = ""
    for rs in data.get("route_schedules") or []:
        for r in (rs.get("table") or {}).get("rows") or []:
            sa = (r.get("stop_point") or {}).get("stop_area") or {}
            if sa.get("id") == station_id:
                name = sa.get("name") or ""
    return {"demo": False, "date": d.isoformat(), "at": f"{hh}:{mm:02d}", "tables": route_tables(data, station_id, name, names)}


@api_router.get("/lines/neighbors")
async def line_neighbors_api(station_id: str, line_id: str, direction: str = "", group: str = ""):
    """V12.1 (Mes lieux) : la station d'avant, celle d'après et le terminus d'une ligne suivie, dans son sens. Gardé une
    semaine. Hors Île-de-France (ou sans réponse) : {} ; l'appli dessine alors le plan sans les voisines."""
    if station_id.startswith("mock:") or prim_key() is None:
        return {"prev": "Lamarck-Caulaincourt", "next": "Pigalle", "terminus": direction or "Mairie d'Issy", "station": ""}
    if station_id.startswith(("gtfs:", "ch:", "nav:")):
        return {}
    names = direction_names(direction, [x for x in group.split("|") if x]) if direction else []
    key = f"nb:{station_id}:{line_id}:{direction}"
    if (c := cache_get(key)) is not None:
        return c
    now = datetime.now(PARIS)
    try:
        station_id = await prim_stop_of(station_id, line_id)  # V14 : « idfmap: » → la zone d'arrêt PRIM
        data = await prim_get(f"/v2/navitia/stop_areas/{station_id}/lines/{line_id}/route_schedules",
                              {"from_datetime": now.strftime("%Y%m%dT%H%M00"), "items_per_schedule": 1, "data_freshness": "base_schedule", "depth": 1})
    except Exception as e:  # noqa: BLE001
        logger.warning("neighbors %s %s failed: %s", station_id, line_id, e)
        return {}
    name = ""
    for rs in data.get("route_schedules") or []:
        for r in (rs.get("table") or {}).get("rows") or []:
            sa = (r.get("stop_point") or {}).get("stop_area") or {}
            if sa.get("id") == station_id:
                name = sa.get("name") or ""
    out = line_neighbors(data, station_id, name, names) or {}
    if out:
        out = {k: (clean_place(v) if isinstance(v, str) else v) for k, v in out.items()}
        cache_set(key, out, 7 * 86400)
    return out


@api_router.get("/lines/next-passage")
async def line_next_passage(station_id: str, line_id: str, direction: str = "", group: str = ""):
    """V12 (point 29, Mes lieux) : le prochain passage prévu quand il n'y a rien dans les départs à venir — plus tard
    aujourd'hui, demain, ou un autre jour des 7 prochains. {"time": "6:12", "date": "AAAA-MM-JJ", "days": 1} (« days » :
    0 aujourd'hui, 1 demain…), {"none": true} s'il n'y a aucun passage dans les 7 jours, {"unknown": true} sans fiche."""
    if station_id.startswith("ch:") or station_id.startswith("mock:") or (not station_id.startswith(("gtfs:", "nav:")) and prim_key() is None):
        return {"unknown": True}
    now = datetime.now(PARIS)
    names = direction_names(direction, [x for x in group.split("|") if x]) if direction else []
    for k in range(8):
        d = (now + timedelta(days=k)).date()
        key = f"tt:{station_id}:{line_id}:{d.isoformat()}"
        rows = cache_get(key)
        if rows is None:
            try:
                rows, _ = await _timetable_secs(station_id, line_id, d)
                cache_set(key, rows, 86400 if rows else 600)
            except GtfsLoading:
                return {"loading": True}
            except Exception as e:  # noqa: BLE001
                logger.warning("next passage %s %s failed: %s", station_id, line_id, e)
                return {"unknown": True}
        base = datetime(d.year, d.month, d.day, tzinfo=PARIS)
        times = sorted(base + timedelta(seconds=x) for x, dest in rows if not names or matches_direction(dest, names))
        nxt = next((x for x in times if x >= now), None)
        if nxt is not None:
            return {"time": hhmm(nxt), "date": nxt.date().isoformat(), "days": (nxt.date() - now.date()).days,
                    "minutes": int((nxt - now).total_seconds() // 60)}
    return {"none": True}


@api_router.get("/lines/timetable")
async def line_timetable(station_id: str, line_id: str, direction: str = "", group: str = "",
                         day: Literal["week", "sat", "sun"] = "week"):
    """Fiche horaire (10.0) : tous les passages prévus d'une ligne à une station, un jour de semaine, un samedi ou un
    dimanche (le prochain de ce type, aujourd'hui compris), rangés par heure ; le prochain passage si c'est aujourd'hui.
    `direction` (et `group`, les autres terminus du même sens, séparés par « | ») : un seul sens. Gardée un jour."""
    now = datetime.now(PARIS)
    d = timetable_day(day, now.date())
    key = f"tt:{station_id}:{line_id}:{d.isoformat()}"
    rows = cache_get(key)
    src, demo = "cache", False
    if rows is None:
        try:
            if station_id.startswith("ch:"):
                return {"day": day, "date": d.isoformat(), "unsupported": True, "hours": [], "first": None, "last": None, "next": None, "count": 0, "demo": False}
            if station_id.startswith("mock:") or (not station_id.startswith(("gtfs:", "nav:")) and prim_key() is None):
                raise LookupError("demo")
            rows, src = await _timetable_secs(station_id, line_id, d)
            cache_set(key, rows, 86400 if rows else 600)
        except GtfsLoading:
            return {"day": day, "date": d.isoformat(), "loading": True, "hours": [], "first": None, "last": None, "next": None, "count": 0, "demo": False}
        except LookupError:
            # démonstration (pas de clé PRIM) : un passage régulier de 5:30 à 0:40, marqué « démo »
            code = line_id.split(":")[-1]
            hw = mock_headway(MOCK_MODE.get(code, "metro"), int(hashlib.md5(f"{station_id}{line_id}".encode()).hexdigest(), 16))
            rows, src, demo = [(s, direction or "") for s in range(5 * 3600 + 1800, 24 * 3600 + 2400, hw * 60 + (300 if day != "week" else 0))], "demo", True
        except Exception as e:  # noqa: BLE001
            logger.warning("timetable %s %s failed: %s", station_id, line_id, e)
            raise HTTPException(502, "Timetable unavailable")
    names = direction_names(direction, [x for x in group.split("|") if x]) if direction else []
    secs = [s for s, dest in rows if not names or demo or matches_direction(dest, names)]
    now_sec = int((now - now.replace(hour=0, minute=0, second=0, microsecond=0)).total_seconds()) if d == now.date() else None
    return {"day": day, "date": d.isoformat(), "demo": demo, "source": src, **timetable_view(secs, now_sec)}


# ---------------------------------------------------------------- 10.0 : trajet en cours (« Partir » dans l'itinéraire)
# Le téléphone l'envoie quand on touche « Partir » ; il est gardé à part (collection « trips », un par objet) jusqu'à
# l'arrivée. L'objet actuel (n°23) ne le lit pas : il continue d'afficher le message posé en même temps par l'appli.
class TripLegIn(BaseModel):
    code: str = Field(max_length=8)
    color: str = Field(default="#000000", max_length=9)
    text_color: str = Field(default="#FFFFFF", max_length=9)
    mode: str = Field(default="metro", max_length=8)
    from_: str = Field(default="", max_length=60, alias="from")  # 10.0 : l'arrêt où l'on monte (écran « En route »)
    dep: str = Field(default="", max_length=8)  # 10.0 : l'heure où l'on monte, comme l'appli l'a montrée
    to: str = Field(default="", max_length=60)
    direction: str = Field(default="", max_length=60)
    dep_ts: Optional[int] = None
    arr_ts: Optional[int] = None
    car: Optional[str] = Field(default=None, max_length=40)  # « Montez en queue (voiture 4 sur 5) »
    stops: List["TripStopIn"] = Field(default_factory=list, max_length=40)  # V13 : où en est le train (« entre Anvers et Pigalle »)


class TripStopIn(BaseModel):
    name: str = Field(default="", max_length=40)
    ts: int = Field(ge=0, le=4_102_444_800)


TripLegIn.model_rebuild()


class TripIn(BaseModel):
    from_name: str = Field(default="", max_length=80)
    to: str = Field(default="", max_length=80)
    dep: str = Field(default="", max_length=8)
    arr: str = Field(default="", max_length=8)
    dep_ts: int = Field(ge=0, le=4_102_444_800)
    arr_ts: int = Field(ge=0, le=4_102_444_800)
    legs: List[TripLegIn] = Field(default_factory=list, max_length=8)
    safe_by_ts: Optional[int] = Field(default=None, ge=0, le=4_102_444_800)  # V13 (point 32) : l'arrivée sûre
    verdict: Optional[Literal["sur", "juste"]] = None
    panel: bool = False  # V13 : l'objet en fait son panneau de départ (programme 56 et plus)
    next_dep_ts: Optional[int] = Field(default=None, ge=0, le=4_102_444_800)  # le train d'après (« sinon 8:19 »)
    next_arr_ts: Optional[int] = Field(default=None, ge=0, le=4_102_444_800)
    next_ok: bool = False  # le train d'après arrive encore à l'heure sûre
    who: str = Field(default="", max_length=30)  # « Prévenir la maison » : qui rentre
    phone: bool = False  # « Partir » : le téléphone suit le trajet (l'objet le dit)


@api_router.put("/devices/{device_id}/trip")
async def put_trip(device_id: str, body: TripIn, request: Request = None, x_pin: Optional[str] = Header(default=None)):
    dev = await load_device(device_id, request)
    check_pin(dev, x_pin)
    if body.arr_ts < body.dep_ts:
        raise HTTPException(422, "Arrival before departure")
    doc = {**body.model_dump(by_alias=True), "at": datetime.now(timezone.utc).isoformat()}
    # un nouveau trajet n'hérite pas du lien partagé du précédent (le lien d'avant s'éteint)
    await db.trips.update_one({"_id": dev.device_id}, {"$set": doc, "$unset": {"share": ""}}, upsert=True)
    return {"ok": True, "trip": trip_view(doc, int(time.time()))}


class HomeTripIn(TripIn):
    who: str = Field(default="", max_length=30)


@api_router.put("/devices/{device_id}/home_trip")
async def put_home_trip(device_id: str, body: HomeTripIn, request: Request = None, x_pin: Optional[str] = Header(default=None)):
    """V13 (point 32) · « Prévenir la maison » : le trajet vers Maison, montré par l'objet de l'entrée (« Léa arrive à
    17:52 ») jusqu'à l'arrivée. Un par personne ; s'efface tout seul 10 min après l'arrivée."""
    dev = await load_device(device_id, request)
    check_pin(dev, x_pin)
    if body.arr_ts < body.dep_ts:
        raise HTTPException(422, "Arrival before departure")
    who = (body.who or "").strip() or "Quelqu'un"
    doc = {**body.model_dump(by_alias=True), "who": who, "device_id": dev.device_id, "shared_ts": int(time.time()),
           "until": datetime.fromtimestamp(body.arr_ts + 600, timezone.utc)}
    await db.home_trips.update_one({"_id": f"{dev.device_id}|{who}"}, {"$set": doc}, upsert=True)
    return {"ok": True, "view": departs.incoming_view(doc, int(time.time()), PARIS)}


@api_router.delete("/devices/{device_id}/home_trip")
async def delete_home_trip(device_id: str, who: str = "", request: Request = None, x_pin: Optional[str] = Header(default=None)):
    dev = await load_device(device_id, request)
    check_pin(dev, x_pin)
    await db.home_trips.delete_one({"_id": f"{dev.device_id}|{(who or '').strip() or 'Quelqu' + chr(39) + 'un'}"})
    return {"ok": True}


COUNTDOWN_S = departs.COUNTDOWN_MIN * 60


async def depart_panel(dev: "Device", now: datetime, tz: str) -> Optional[dict]:
    """V13 (point 32) : le panneau de départ de l'objet (departs.py) : « Partir » / « Sur l'objet », les réveils de
    trajet du jour, qui rentre, et ce matin à la maison."""
    z = ZoneInfo(tz)
    nts = int(now.timestamp())
    trips = []
    try:
        doc = await db.trips.find_one({"_id": dev.device_id})
        if (p := departs.from_trip(doc)) is not None:
            trips.append(p)
    except Exception as e:  # noqa: BLE001
        logger.debug("depart trip: %s", e)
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
            incoming = await db.home_trips.find({"device_id": dev.device_id}).to_list(10)
        except Exception as e:  # noqa: BLE001
            logger.debug("depart home trips: %s", e)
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


@api_router.get("/devices/{device_id}/trip")
async def get_trip(device_id: str, request: Request = None, x_pin: Optional[str] = Header(default=None)):
    dev = await load_device(device_id, request)
    check_pin(dev, x_pin)
    doc = await db.trips.find_one({"_id": dev.device_id})
    return {"trip": trip_view(doc, int(time.time()))}


@api_router.delete("/devices/{device_id}/trip")
async def delete_trip(device_id: str, request: Request = None, x_pin: Optional[str] = Header(default=None)):
    dev = await load_device(device_id, request)
    check_pin(dev, x_pin)
    await db.trips.delete_one({"_id": dev.device_id})
    return {"ok": True}


# 10.0 (easter egg) : 7 touchers sur la version, dans À propos de l'appli : l'objet montre un tableau de gare à palettes
# pendant une minute (à son prochain passage : tout de suite si l'appli est ouverte, l'objet passe alors plus souvent)
class EasterIn(BaseModel):
    kind: Literal["flap"] = "flap"


@api_router.post("/devices/{device_id}/easter")
async def easter_egg(device_id: str, body: EasterIn, request: Request = None, x_pin: Optional[str] = Header(default=None)):
    dev = await load_device(device_id, request)
    check_pin(dev, x_pin)
    until = time.time() + 60
    await db.devices.update_one({"_id": ObjectId(dev.id)}, {"$set": {"flap_until": until}})
    return {"ok": True, "until": int(until)}


# 10.0 (Labo, « Partager mon trajet ») : un lien que le téléphone envoie à un proche. Il montre le trajet en cours
# (lignes, arrêts, heures) dans un navigateur, sans compte, et s'éteint à l'arrivée ou quand le trajet est arrêté.
class TripShareIn(BaseModel):
    name: str = Field(default="", max_length=30)  # « Malo est en route »


@api_router.post("/devices/{device_id}/trip/share")
async def share_trip(device_id: str, body: TripShareIn, request: Request = None, x_pin: Optional[str] = Header(default=None)):
    dev = await load_device(device_id, request)
    check_pin(dev, x_pin)
    doc = await db.trips.find_one({"_id": dev.device_id})
    view = trip_view(doc, int(time.time()))
    if not view or view["phase"] == "arrived":
        raise HTTPException(404, "No trip in progress")
    old = (doc or {}).get("share") or {}
    token = old.get("token") or secrets.token_urlsafe(9)
    # partager de nouveau le même trajet sans nom (depuis le raccourci) garde le prénom donné la première fois
    name = body.name.strip() or str(old.get("name") or "")
    await db.trips.update_one({"_id": dev.device_id}, {"$set": {"share": {"token": token, "name": name}}})
    await db.trip_shares.update_one({"_id": token}, {"$set": {"device": dev.device_id, "exp": int(doc["arr_ts"]) + 300}}, upsert=True)
    return {"url": f"{public_url(request)}/t/{token}", "until": int(doc["arr_ts"])}


@app.get("/t/{token}", include_in_schema=False)
async def shared_trip(token: str):
    from fastapi.responses import HTMLResponse
    now = int(time.time())
    view, legs, name = None, [], ""
    if re.fullmatch(r"[A-Za-z0-9_-]{8,32}", token):
        sh = await db.trip_shares.find_one({"_id": token})
        if sh and int(sh.get("exp") or 0) < now:
            await db.trip_shares.delete_one({"_id": token})
            sh = None
        doc = await db.trips.find_one({"_id": sh["device"]}) if sh else None
        if doc and (doc.get("share") or {}).get("token") == token:
            view = trip_view(doc, now)
            legs = [x for x in (doc.get("legs") or []) if isinstance(x, dict)]
            name = str((doc.get("share") or {}).get("name") or "")
    updated = _hm(datetime.now(PARIS))
    return HTMLResponse(shared_trip_page(view, legs, name, updated), status_code=200 if view else 410,
                        headers={"Cache-Control": "no-store", "X-Robots-Tag": "noindex", "Referrer-Policy": "no-referrer"})


# ---------------------------------------------------------------- itinéraire entre deux stations (téléphone)
def _hm(dt: datetime) -> str:
    return f"{dt.hour}:{dt.minute:02d}"


def _nav_dt(s: str) -> datetime:
    return datetime.strptime(s, "%Y%m%dT%H%M%S").replace(tzinfo=PARIS)


NAV_KIND = {"best": "Conseillé", "rapid": "Le plus rapide", "fastest": "Le plus rapide", "comfort": "Moins de correspondances",
            "less_fallback_walk": "Moins de marche", "non_pt_walk": "À pied", "car": "Voiture"}


def navitia_disruptions(data: dict) -> dict:
    """Perturbations citées par les trajets : id → texte court (pour signaler l'étape touchée)."""
    out = {}
    for d in data.get("disruptions") or []:
        msg = next((m.get("text") for m in d.get("messages") or [] if m.get("text")), "") or (d.get("severity") or {}).get("name", "")
        out[d.get("id") or d.get("disruption_id") or ""] = short_alert(clean_alert_text(msg)) if msg else "Perturbation"
    return out


# ---------------------------------------------------------------- où se placer dans la rame (9.0)
# Données ouvertes d'Île-de-France Mobilités et de la RATP « Positionnement dans la rame » (Licence Ouverte 2.0), métro
# et RER A/B : pour le quai où l'on descend, la voiture la plus proche de la correspondance ou de la sortie.
# data/rame.json.gz est fait par tools/build_rame.py : { quai : [[quai ou accès, "s"|"a", nom, ligne, voiture, voitures, f|m|b, équipement]] }.
_RAME: Optional[dict] = None


def rame_index() -> dict:
    global _RAME
    if _RAME is None:
        try:
            import gzip
            with gzip.open(ROOT_DIR / "data" / "rame.json.gz", "rt", encoding="utf-8") as f:
                _RAME = json.load(f)
        except Exception:  # noqa: BLE001 — sans le fichier, simplement pas de conseil
            _RAME = {}
    return _RAME


def _sp_num(sp_id: str) -> str:
    m = re.search(r"(\d+)$", sp_id or "")
    return m.group(1) if m else ""


_RAME_STOP = {"rue", "avenue", "boulevard", "place", "quai", "de", "du", "des", "la", "le", "les", "l", "d", "et", "a", "au", "aux", "bd", "av", "pl", "cours", "allee", "passage", "square", "impasse"}


def _rame_words(s: str) -> set:
    w = re.findall(r"[a-z0-9]+", geo.norm(s or ""))
    return {x for x in w if x not in _RAME_STOP and len(x) > 1}


def _rame_pick(rows: list) -> Optional[list]:
    """Plusieurs quais ou sorties possibles : un conseil seulement s'ils disent à peu près la même chose."""
    if not rows:
        return None
    if len(rows) == 1:
        return rows[0]
    cars = sorted(r[4] for r in rows)
    mid = cars[len(cars) // 2]
    near = [r for r in rows if abs(r[4] - mid) <= 1]
    if len(near) / len(rows) < 0.7:
        return None
    return min(near, key=lambda r: abs(r[4] - mid))


def rame_hint(arr_sp: str, next_sp: str = "", next_name: str = "", exit_to: str = "") -> Optional[dict]:
    """Le conseil pour le quai d'arrivée `arr_sp` : vers le quai `next_sp` (correspondance), ou vers la sortie la plus
    proche de `exit_to` (sinon la place que conseillent la plupart des sorties)."""
    rows = rame_index().get(_sp_num(arr_sp))
    if not rows:
        return None
    pick, kind, name = None, "", ""
    if next_sp or next_name:
        kind = "transfer"
        n = _sp_num(next_sp)
        pick = next((r for r in rows if r[1] == "s" and r[0] == n), None)
        if pick is None and next_name:
            key = geo.norm(next_name)
            pick = _rame_pick([r for r in rows if r[1] == "s" and geo.norm(r[2]) == key])
        name = clean_place(next_name) or (pick[2] if pick else "")
    else:
        kind = "exit"
        exits = [r for r in rows if r[1] == "a"]
        want = _rame_words(exit_to)
        if want:
            scored = sorted(((len(want & _rame_words(r[2])), r) for r in exits), key=lambda x: -x[0])
            if scored and scored[0][0] >= 2 or (scored and scored[0][0] == 1 and len(want) == 1):
                pick, name = scored[0][1], scored[0][1][2]
        if pick is None:
            pick = _rame_pick(exits)
            name = ""
    if pick is None:
        return None
    car, of, where = int(pick[4]), int(pick[5]), pick[6] or ("f" if pick[4] * 3 <= pick[5] else "b" if pick[4] * 3 > pick[5] * 2 else "m")
    out = {"kind": kind, "car": car, "of": of, "where": where}
    if name:
        out["to"] = name[:60]
    if pick[7]:
        out["via"] = {"Escalator": "escalator", "Ascenseur": "lift", "Escalier": "stairs"}.get(pick[7], "")
    return out


def add_rame_hints(legs: List[dict], final_to: str = "") -> None:
    """Pose `position` sur chaque trajet en métro/RER dont le quai d'arrivée est connu : vers le quai du trajet suivant,
    ou vers la sortie pour le dernier. Retire ensuite les identifiants de quais, inutiles à l'appli."""
    rides = [l for l in legs if l["kind"] == "ride"]
    for i, l in enumerate(rides):
        arr = l.get("_to_sp", "")
        if not arr or l["line"].get("mode") not in ("metro", "rer"):
            continue
        nxt = rides[i + 1] if i + 1 < len(rides) else None
        if nxt and nxt["line"].get("mode") in ("metro", "rer"):
            h = rame_hint(arr, nxt.get("_from_sp", ""), nxt["from"])
        else:  # dernier trajet, ou correspondance avec un bus, un tram, un train : la bonne sortie
            h = rame_hint(arr, exit_to=nxt["from"] if nxt else final_to)
        if h:
            l["position"] = h
    for l in rides:
        l.pop("_from_sp", None)
        l.pop("_to_sp", None)


def demo_path(a: str, b: str) -> Optional[list]:
    """Démonstration (sans clé PRIM) : un tracé en coude entre deux points « lon;lat », pour voir le trajet sur la carte."""
    try:
        (x0, y0), (x1, y1) = [tuple(float(v) for v in z.split(";")) for z in (a, b)]
    except (ValueError, TypeError):
        return None
    return [[round(x0, 5), round(y0, 5)], [round(x0 + (x1 - x0) * .2, 5), round(y0 + (y1 - y0) * .7, 5)], [round(x1, 5), round(y1, 5)]]


def _nav_coord(obj: Any) -> Optional[list]:
    """[lon, lat] d'un objet Navitia (un lieu, un arrêt) : son « coord », ou celui de l'objet qu'il porte."""
    if not isinstance(obj, dict):
        return None
    for o in (obj, obj.get(obj.get("embedded_type") or ""), obj.get("stop_point"), obj.get("stop_area"), obj.get("address")):
        c = (o or {}).get("coord") if isinstance(o, dict) else None
        if c:
            try:
                lon, lat = float(c.get("lon")), float(c.get("lat"))
            except (TypeError, ValueError):
                continue
            if lon or lat:
                return [lon, lat]
    return None


def leg_path(sec: dict, keep: int = 60) -> Optional[list]:
    """V13 (point 32) : le tracé d'un morceau de trajet pour la carte ([[lon, lat], …], 60 points au plus, 5 décimales).
    Sans tracé dans la réponse : les arrêts desservis, sinon le départ et l'arrivée (des traits droits, mais un trait)."""
    pts = ((sec.get("geojson") or {}).get("coordinates")) or []
    pts = [p for p in pts if isinstance(p, (list, tuple)) and len(p) >= 2]
    if len(pts) < 2:
        pts = [c for c in (_nav_coord(x.get("stop_point")) for x in sec.get("stop_date_times") or []) if c]
    if len(pts) < 2:
        pts = [c for c in (_nav_coord(sec.get("from")), _nav_coord(sec.get("to"))) if c]
    if len(pts) < 2:
        return None
    step = max(1, math.ceil(len(pts) / keep))
    out = pts[::step]
    if out[-1] != pts[-1]:
        out.append(pts[-1])
    return [[round(float(p[0]), 5), round(float(p[1]), 5)] for p in out]


def parse_navitia_journeys(data: dict) -> List[dict]:
    dis = navitia_disruptions(data)
    out = []
    for j in data.get("journeys", [])[:6]:
        legs = []
        for sec in j.get("sections", []):
            t, dur = sec.get("type"), int(sec.get("duration") or 0)
            if t == "public_transport":
                di = sec.get("display_informations") or {}
                mode = repair_mode(di.get("code") or "", navitia_mode(di.get("physical_mode") or "") or navitia_mode(di.get("commercial_mode") or "")) or "bus"
                code = di.get("code") or di.get("label") or "?"
                sdt = sec.get("stop_date_times") or []
                stops = []
                for x in sdt[:60]:
                    when = x.get("departure_date_time") or x.get("arrival_date_time")
                    if when:
                        d = _nav_dt(when)
                        stops.append({"name": clean_place((x.get("stop_point") or {}).get("name", "")), "time": _hm(d), "ts": int(d.timestamp())})
                note = next((dis[l.get("id")] for l in di.get("links") or [] if l.get("type") == "disruption" and l.get("id") in dis), None)
                d0, d1 = _nav_dt(sec["departure_date_time"]), _nav_dt(sec["arrival_date_time"])
                legs.append({"kind": "ride", "minutes": max(1, round(dur / 60)),
                             "line": {"code": code[:6], "color": hex_color(di.get("color"), "#000000"),
                                      "text_color": hex_color(di.get("text_color"), "#FFFFFF"), "mode": mode},
                             "from": clean_place((sec.get("from") or {}).get("name", "")), "to": clean_place((sec.get("to") or {}).get("name", "")),
                             "dep": _hm(d0), "arr": _hm(d1), "dep_ts": int(d0.timestamp()), "arr_ts": int(d1.timestamp()),
                             "direction": clean_place(di.get("direction", "")), "stops": max(0, len(sdt) - 1), "stop_list": stops,
                             "disruption": note,
                             # V13 (point 32) : l'arrêt et la ligne, pour la ponctualité relevée (reliability.py)
                             "rel": {"station": reliability.short_id((((sec.get("from") or {}).get("stop_point") or {}).get("stop_area") or {}).get("id", "")),
                                     "line": reliability.short_id(next((l.get("id", "") for l in di.get("links") or [] if l.get("type") == "line"), ""))},
                             "_from_sp": ((sec.get("from") or {}).get("stop_point") or {}).get("id", ""),
                             "_to_sp": ((sec.get("to") or {}).get("stop_point") or {}).get("id", ""),
                             "path": leg_path(sec)})
            elif t in ("street_network", "transfer", "crow_fly") and dur >= 60:
                legs.append({"kind": "walk", "minutes": round(dur / 60), "to": clean_place((sec.get("to") or {}).get("name", "")),
                             "path": leg_path(sec, 30)})
            elif t == "waiting" and dur >= 60:
                legs.append({"kind": "wait", "minutes": round(dur / 60)})
        if not any(l["kind"] == "ride" for l in legs):
            continue
        last_to = next((clean_place((sec.get("to") or {}).get("name", "")) for sec in reversed(j.get("sections") or []) if sec.get("type") != "waiting"), "")
        add_rame_hints(legs, last_to)
        dep, arr = _nav_dt(j["departure_date_time"]), _nav_dt(j["arrival_date_time"])
        co2 = (j.get("co2_emission") or {}).get("value")
        out.append({"dep": _hm(dep), "arr": _hm(arr), "dep_ts": int(dep.timestamp()), "arr_ts": int(arr.timestamp()),
                    "minutes": round(int(j.get("duration") or 0) / 60), "transfers": int(j.get("nb_transfers") or 0),
                    "walk_minutes": round(int((j.get("durations") or {}).get("walking") or 0) / 60),
                    "co2_g": round(co2) if isinstance(co2, (int, float)) else None,
                    "label": NAV_KIND.get(j.get("type") or ""), "disrupted": any(l.get("disruption") for l in legs), "legs": legs})
    return out


def parse_ch_connections(data: dict) -> List[dict]:
    out = []
    for c in (data.get("connections") or [])[:5]:
        legs = []
        for sec in c.get("sections") or []:
            jr = sec.get("journey")
            if jr:
                ln = ch_line(jr.get("category", ""), str(jr.get("number") or ""))
                d0, d1 = ch_time(sec["departure"]["departure"]), ch_time(sec["arrival"]["arrival"])
                legs.append({"kind": "ride", "minutes": max(1, round((d1 - d0).total_seconds() / 60)),
                             "line": {"code": ln.code, "color": "#000000", "text_color": "#FFFFFF", "mode": ln.mode},
                             "from": (sec["departure"].get("station") or {}).get("name", ""), "to": (sec["arrival"].get("station") or {}).get("name", ""),
                             "dep": _hm(d0), "arr": _hm(d1), "direction": jr.get("to", ""), "stops": max(0, len(jr.get("passList") or []) - 2)})
            elif sec.get("walk"):
                m = round(int((sec["walk"] or {}).get("duration") or 0) / 60)
                if m:
                    legs.append({"kind": "walk", "minutes": m, "to": (sec["arrival"].get("station") or {}).get("name", "")})
        if not legs:
            continue
        d0, d1 = ch_time(c["from"]["departure"]), ch_time(c["to"]["arrival"])
        out.append({"dep": _hm(d0), "arr": _hm(d1), "dep_ts": int(d0.timestamp()), "arr_ts": int(d1.timestamp()),
                    "minutes": round((d1 - d0).total_seconds() / 60), "transfers": int(c.get("transfers") or 0),
                    "walk_minutes": sum(l["minutes"] for l in legs if l["kind"] == "walk"), "co2_g": None, "label": None,
                    "disrupted": False, "legs": legs})
    return out


async def _journey_place(x: str, name: str = "") -> str:
    """V14 : une station de l'index d'Île-de-France (« idfmap:IDFM:71673 ») → sa zone d'arrêt PRIM (gardée 7 jours),
    sinon sa position (« lon;lat », que le calculateur comprend toujours). Les autres identifiants ne changent pas."""
    if not x.startswith("idfmap:"):
        return x
    ix = stop_index("idf")
    st = ix.stations.get(x.split(":", 1)[1]) if ix is not None else None
    lat, lon = (st["lat"], st["lon"]) if st else (None, None)
    try:
        return await resolve_idfmap(x, name or (st or {}).get("name", ""), lat, lon)
    except Exception as e:  # noqa: BLE001
        logger.info("journey idfmap %s : %s", x, e)
        return f"{lon:.5f};{lat:.5f}" if st else x


def _coord_id(x: str) -> Optional[tuple[float, float]]:
    """« 2.33800;48.88450 » (lon;lat, comme navitia) → (lat, lon)."""
    m = re.fullmatch(r"(-?\d+(?:\.\d+)?);(-?\d+(?:\.\d+)?)", x.strip())
    return (float(m.group(2)), float(m.group(1))) if m else None


async def _gtfs_ends(x: str) -> Optional[tuple[str, list[tuple[str, int, str]]]]:
    """Un bout de trajet sur un réseau GTFS : la station elle-même, ou (lieu, adresse) les stations à moins de 900 m,
    avec la marche jusqu'à elles. None si ce n'est pas un réseau GTFS."""
    if x.startswith("gtfs:"):
        net, sid, _ = gtfs_ids(x)
        return net, [(sid, 0, "")]
    c = _coord_id(x)
    if not c:
        return None
    net = network_at(*c)
    if NETWORKS.get(net, {}).get("provider") != "gtfs":
        return None
    ix = await gtfs_lookup(net)
    near = ix.nearby(c[0], c[1], None, radius=900, limit=4)
    return net, [(st["id"], walk_minutes(st["distance_m"]), st["name"]) for st in near]


async def _gtfs_journeys(from_id: str, to_id: str, when: datetime, arrive: bool, count: int) -> Optional[dict]:
    """Trajets directs d'un réseau GTFS (Nancy, Nice, Menton, Lyon, Marseille, Milan), d'une station ou d'un lieu à
    l'autre : les stations proches de chaque bout, la marche avant et après, sans correspondance."""
    if not (from_id.startswith("gtfs:") or to_id.startswith("gtfs:") or (_coord_id(from_id) and _coord_id(to_id))):
        return None
    a, b = await _gtfs_ends(from_id), await _gtfs_ends(to_id)
    if a is None or b is None:
        if from_id.startswith("gtfs:") or to_id.startswith("gtfs:"):
            raise HTTPException(422, "Different networks")
        return None
    if a[0] != b[0]:
        raise HTTPException(422, "Different networks")
    net = a[0]
    if not a[1] or not b[1]:
        return {"journeys": [], "source": "gtfs", "direct_only": True}
    try:
        g = await gtfs_net(net, GTFS_WAIT, need={x[0] for x in a[1] + b[1]})
    except GtfsLoading:
        return {"journeys": [], "source": "gtfs", "direct_only": True, "loading": True}
    found = []
    for s1, w1, _ in a[1]:
        for s2, w2, _ in b[1]:
            if s1 == s2:
                continue
            start = when - timedelta(hours=2) if arrive else when + timedelta(minutes=w1)
            for j in g.journeys(s1, s2, start, limit=12 if arrive else count + 2):
                dep, arr = j["dep"] - timedelta(minutes=w1), j["arr"] + timedelta(minutes=w2)
                if arrive and arr > when:
                    continue
                found.append((dep, arr, j, s1, s2, w1, w2))
    best: dict[tuple, tuple] = {}
    for f in found:  # une même course depuis deux stations proches : la plus rapide
        k = (f[2]["dep"], f[2]["line"]["id"])
        if k not in best or f[1] - f[0] < best[k][1] - best[k][0]:
            best[k] = f
    rows = sorted(best.values(), key=lambda f: f[0] if not arrive else -f[1].timestamp())
    rows = sorted(rows[:count], key=lambda f: f[0])
    out = []
    for dep, arr, j, s1, s2, w1, w2 in rows:
        ride = max(1, round((j["arr"] - j["dep"]).total_seconds() / 60))
        legs: list[dict] = []
        if w1:
            legs.append({"kind": "walk", "minutes": w1, "to": g.station(s1)["name"]})
        legs.append({"kind": "ride", "minutes": ride, "line": {k: j["line"][k] for k in ("code", "color", "text_color", "mode")},
                     "from": g.station(s1)["name"], "to": g.station(s2)["name"], "dep": _hm(j["dep"]), "arr": _hm(j["arr"]),
                     "dep_ts": int(j["dep"].timestamp()), "arr_ts": int(j["arr"].timestamp()),
                     "direction": j["direction"], "stops": 0, "stop_list": [], "disruption": None})
        if w2:
            legs.append({"kind": "walk", "minutes": w2})
        out.append({"dep": _hm(dep), "arr": _hm(arr), "dep_ts": int(dep.timestamp()), "arr_ts": int(arr.timestamp()),
                    "minutes": max(1, round((arr - dep).total_seconds() / 60)), "transfers": 0, "walk_minutes": w1 + w2,
                    "co2_g": None, "label": None, "disrupted": False, "legs": legs})
    return {"journeys": out, "source": "gtfs", "direct_only": True}


JOURNEY_AVOID = {"bus": ["physical_mode:Bus", "physical_mode:Coach"], "rer": ["physical_mode:RapidTransit"], "train": ["physical_mode:LocalTrain", "physical_mode:Train"],
                 "tram": ["physical_mode:Tramway"], "metro": ["physical_mode:Metro"]}


@api_router.get("/journey")
async def journey(from_id: str, to_id: str, from_name: str = "", to_name: str = "", at: str = "", arrive: bool = False,
                  profile: Literal["best", "fast", "less_walk", "less_transfers", "accessible"] = "best", avoid: str = "", count: int = 5):
    """Itinéraire d'un point à l'autre : Île-de-France (calculateur PRIM, correspondances comprises), Suisse, et trajets
    directs des réseaux GTFS. `at` (« 2026-11-08T08:30 », heure de Paris) avec `arrive` : partir à / arriver avant.
    `profile` : plus rapide, moins de marche, moins de correspondances, accessible ; `avoid` : bus,rer,tram,metro."""
    now = datetime.now(PARIS)
    when = now
    if at:
        try:
            when = datetime.fromisoformat(at)
            when = when.replace(tzinfo=PARIS) if when.tzinfo is None else when.astimezone(PARIS)
        except ValueError:
            raise HTTPException(422, "Bad time")
    count = max(1, min(count, 6))
    avoid_l = sorted({a for a in avoid.split(",") if a in JOURNEY_AVOID})
    key = f"journey:{from_id}:{to_id}:{when.strftime('%Y%m%d%H%M') if at else 'now'}:{int(arrive)}:{profile}:{','.join(avoid_l)}"
    if (c := cache_get(key)) is not None:
        return c
    res: dict[str, Any] = {"journeys": [], "demo": False, "source": "", "at": when.isoformat(), "arrive": arrive}
    try:
        if (gj := await _gtfs_journeys(from_id, to_id, when, arrive, count)) is not None:
            res.update(gj)
        elif from_id.startswith("ch:") and to_id.startswith("ch:"):
            local = when.astimezone(ZoneInfo("Europe/Zurich"))
            data = await ch_get("/connections", {"from": from_id[3:], "to": to_id[3:], "limit": count, "date": local.strftime("%Y-%m-%d"),
                                                 "time": local.strftime("%H:%M"), "isArrivalTime": 1 if arrive else 0})
            res.update(journeys=parse_ch_connections(data), source="ch")
        elif from_id.startswith(("ch:", "gtfs:", "nav:")) or to_id.startswith(("ch:", "gtfs:", "nav:")):
            raise HTTPException(422, "Different networks")
        elif prim_key() is None or from_id.startswith("mock:") or to_id.startswith("mock:"):
            m = 18
            base = when - timedelta(minutes=m + 12) if arrive else when
            res.update(demo=True, source="demo", journeys=[{"dep": _hm(base + timedelta(minutes=k)), "arr": _hm(base + timedelta(minutes=k + m)),
                       "dep_ts": int((base + timedelta(minutes=k)).timestamp()), "arr_ts": int((base + timedelta(minutes=k + m)).timestamp()),
                       "minutes": m, "transfers": 0, "walk_minutes": 4, "co2_g": 52, "label": "Conseillé" if k == 3 else None, "disrupted": False,
                       "legs": [{"kind": "walk", "minutes": 3, "to": from_name or "Départ"},
                                {"kind": "ride", "minutes": m - 4, "line": {"code": "1", "color": "#FFCD00", "text_color": "#111111", "mode": "metro"},
                                 "from": from_name or "Départ", "to": to_name or "Arrivée", "dep": _hm(base + timedelta(minutes=k + 3)),
                                 "arr": _hm(base + timedelta(minutes=k + m - 1)), "dep_ts": int((base + timedelta(minutes=k + 3)).timestamp()),
                                 "arr_ts": int((base + timedelta(minutes=k + m - 1)).timestamp()), "direction": "Château de Vincennes", "stops": 7,
                                 "stop_list": [{"name": f"Station {i + 1}", "time": _hm(base + timedelta(minutes=k + 3 + 2 * i)),
                                                "ts": int((base + timedelta(minutes=k + 3 + 2 * i)).timestamp())} for i in range(8)],
                                 "disruption": None, "path": demo_path(from_id, to_id)},
                                {"kind": "walk", "minutes": 1, "to": to_name or "Arrivée"}]}
                      for k in (3, 7, 11)])
        else:
            if await prim_ttl("navitia", key, 60) is None:
                raise HTTPException(429, "Quota")
            # V14 (Malo, 13/12 : « Rue du Bac » trouvée par la recherche → « Itinéraire indisponible ») : depuis V13, la
            # recherche donne les stations de l'index du serveur (« idfmap:IDFM:71673 »), que le calculateur ne connaît pas
            from_id, to_id = await _journey_place(from_id, from_name), await _journey_place(to_id, to_name)
            params: dict[str, Any] = {"from": from_id, "to": to_id, "count": count, "data_freshness": "realtime",
                                      "datetime": when.strftime("%Y%m%dT%H%M%S"), "datetime_represents": "arrival" if arrive else "departure",
                                      "depth": 1}
            if profile == "fast":
                params["walking_speed"] = 1.4
            elif profile == "less_walk":
                params["max_walking_duration_to_pt"] = 420
            elif profile == "less_transfers":
                params["max_nb_transfers"] = 1
            elif profile == "accessible":
                params["wheelchair"] = "true"
            forb = [u for a in avoid_l for u in JOURNEY_AVOID[a]]
            if forb:
                params["forbidden_uris[]"] = forb
            data = await prim_get("/v2/navitia/journeys", params)
            res.update(journeys=parse_navitia_journeys(data), source="idfm")
    except HTTPException:
        raise
    except Exception as e:  # noqa: BLE001
        logger.warning("journey %s → %s failed: %s", from_id, to_id, e)
        raise HTTPException(502, "Journey unavailable")
    try:  # V13 (point 32) : « sûr » ou « juste », d'après la ponctualité relevée
        await add_safety(res.get("journeys") or [], int(when.timestamp()) if arrive else None)
    except Exception as e:  # noqa: BLE001
        logger.debug("safety skipped: %s", e)
    cache_set(key, res, 5 if res.get("loading") else 60)
    return res


async def punctuality_docs(keys: List[tuple]) -> List[dict]:
    """Les relevés des 60 derniers jours pour ces (arrêt, ligne)."""
    keys = [k for k in keys if k]
    if not keys:
        return []
    q = {"station": {"$in": sorted({k[0] for k in keys})}, "line": {"$in": sorted({k[1] for k in keys})},
         "day": {"$gte": reliability.since(datetime.now(PARIS))}}
    return await db.punctuality.find(q, {"_id": 0, "station": 1, "line": 1, "day": 1, "hour": 1, "wk": 1, "max_delay": 1,
                                          "max_gap": 1, "gap_sum": 1, "gap_n": 1}).to_list(5000)


def safety_of(j: dict, docs: List[dict], deadline_ts: Optional[int]) -> dict:
    """Le verdict d'un trajet (reliability.trip_verdict) à partir des relevés déjà lus."""
    stats = []
    for l in j.get("legs", []):
        if l.get("kind") != "ride":
            continue
        r = l.get("rel") or {}
        when = datetime.fromtimestamp(l.get("dep_ts") or j["dep_ts"], PARIS)
        mine = [d for d in docs if d.get("station") == r.get("station") and d.get("line") == r.get("line")] if r.get("station") else []
        stats.append(reliability.summarize(mine, when.hour, when))
    v = reliability.trip_verdict(j, stats, deadline_ts)
    v["series"] = [x for _, x in v["series"]]
    return v


async def add_safety(journeys: List[dict], deadline_ts: Optional[int]):
    docs = await punctuality_docs([k for j in journeys for k in reliability.keys_of(j)])
    for j in journeys:
        j["safe"] = safety_of(j, docs, deadline_ts)


# ---------------------------------------------------------------- dashboard
DAYS_FR = ["lun.", "mar.", "mer.", "jeu.", "ven.", "sam.", "dim."]
MONTHS_FR = ["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."]
DAYS_LONG = ["lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi", "dimanche"]
MONTHS_LONG = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"]


async def idf_stop_for_line(station: Station, line: Line) -> str:
    """V12.0.3 : une station de la carte d'Île-de-France (« idfmap:IDFM:26983 », ou un numéro sans « IDFM: ») → la zone
    d'arrêt PRIM de CETTE ligne. Le numéro du fichier de la carte n'est pas toujours celui que PRIM attend pour les
    passages (Porte de Clignancourt, Porte d'Orléans, Saint-Michel, le funiculaire… : fiche sans aucun départ). On
    cherche autour de la station la zone d'arrêt desservie par la ligne (même nom d'abord), gardée 7 jours."""
    key = f"idfline:{station.id}:{line.id}"
    if (hit := cache_get(key)) is not None:
        return hit
    found = None
    try:
        data = await prim_get(f"/v2/navitia/coord/{station.lon};{station.lat}/places_nearby",
                              {"type[]": "stop_area", "distance": 450, "count": 10, "depth": 0, "filter": f"line.id={line.id}"})
        best = None
        for p in data.get("places_nearby", []):
            sa = p.get("stop_area") or {}
            if not sa.get("id"):
                continue
            score = (0 if norm(sa.get("name", "")) == norm(station.name) else 1, float(p.get("distance") or 9999))
            if best is None or score < best[0]:
                best = (score, sa["id"])
        found = best[1] if best else None
    except Exception as e:  # noqa: BLE001
        logger.info("idf stop for line %s %s : %s", station.id, line.id, e)
    if not found:
        try:
            found = await resolve_idfmap(station.id, station.name, station.lat, station.lon)
        except Exception:  # noqa: BLE001
            found = None
    if found:
        cache_set(key, found, 7 * 86400)
    return found or station.id


async def fetch_stop_departures(station: Station, line: Line, direction: Optional[str], both: bool,
                                now: datetime, group: Optional[List[str]] = None) -> tuple[List[dict], bool]:
    """Départs à venir d'un arrêt (PRIM, repli démo). Renvoie (départs filtrés par direction, démo ?)."""
    demo = prim_key() is None or station.id.startswith("mock:")
    deps: List[dict] = []
    if station.id.startswith(("ch:", "nav:", "gtfs:")):  # autres réseaux
        try:
            deps, demo = await other_departures(station.id, line.id), False
        except Exception as e:  # noqa: BLE001
            # V12.0.6 : jamais les horaires de démonstration (ceux de Paris : « Cergy le Haut » pour le tram A de
            # Strasbourg) quand un réseau n'a pas répondu — la fiche dit « horaires indisponibles »
            logger.warning("departures %s failed: %s", station.id, e)
            deps, demo = [], False
    elif not demo:
        # PRIM en panne un instant : on réessaie une fois, puis on garde les derniers horaires réels connus.
        # Jamais d'horaires inventés quand la clé existe (au pire : « horaires indisponibles »).
        sid = await idf_stop_for_line(station, line) if station.id.startswith("idfmap:") else station.id
        for attempt in range(2):
            try:
                deps = await prim_departures(sid, line.id)
                asyncio.create_task(record_delays(station, line, deps, now))
                break
            except Exception as e:  # noqa: BLE001
                logger.warning("PRIM departures failed (%s): %s", attempt + 1, e)
                deps = cache_get(f"deps:{sid}:{line.id}", stale=True) or []
                if attempt == 0:
                    await asyncio.sleep(0.6)
    if demo:
        key = line.id.split(":", 2)[2] if line.id.startswith("mock:line:") else line.code
        deps = mock_departures(station.id, key, None if both else direction, now)
    if not both and direction:
        names = await departure_names(station, line, direction, group or []) if not demo else [direction]
        deps = [d for d in deps if matches_direction(d["destination"], names)]
    deps = [d for d in deps if d["time"] >= now - timedelta(seconds=30)]
    return deps, demo


_upgrade_tried: dict[str, float] = {}

# 10.0 (Labo, « Prévision du retard ») : les écarts notés (un par passage), et les retards habituels déjà lus
_DELAY_SEEN: dict[str, float] = {}
_DELAY_HINTS: dict[str, tuple] = {}


async def record_delays(station: Station, line: Line, deps: List[dict], now: datetime) -> None:
    local = now.astimezone(PARIS)
    for d in deps:
        m = delay_sample(d, now)
        if m is None:
            continue
        seen = f"{station.id}|{line.id}|{d['aimed'].isoformat()}"
        if seen in _DELAY_SEEN:
            continue
        _DELAY_SEEN[seen] = time.time()
        key = f"{line.id}|{station.id}|{local.weekday()}|{local.hour}"
        try:
            doc = await db.delay_stats.find_one_and_update({"_id": key}, {"$inc": {"n": 1, "sum": m}}, upsert=True, return_document=True)
            if doc and doc.get("n", 0) > 120:  # les dernières semaines comptent plus que les anciennes
                await db.delay_stats.update_one({"_id": key}, {"$mul": {"n": 0.5, "sum": 0.5}})
        except Exception as e:  # noqa: BLE001
            logger.warning("delay stats failed: %s", e)
    if len(_DELAY_SEEN) > 5000:
        old = time.time() - 3600
        for k in [k for k, v in _DELAY_SEEN.items() if v < old]:
            _DELAY_SEEN.pop(k, None)


async def delay_hint(station: Station, line: Line, now: datetime) -> Optional[dict]:
    """Le retard habituel de cette ligne à cet arrêt, pour ce jour et cette heure (lu au plus toutes les 10 minutes)."""
    if not station.id.startswith("IDFM:"):
        return None
    local = now.astimezone(PARIS)
    key = f"{line.id}|{station.id}|{local.weekday()}|{local.hour}"
    hit = _DELAY_HINTS.get(key)
    if hit and hit[0] > time.time():
        return hit[1]
    try:
        hint = delay_hint_from(await db.delay_stats.find_one({"_id": key}), local.weekday(), local.hour)
    except Exception:  # noqa: BLE001
        hint = None
    _DELAY_HINTS[key] = (time.time() + 600, hint)
    return hint


async def _real_stop(station: Station, line: Line, direction: Optional[str], both: bool):
    """Équivalent réel d'un arrêt choisi en démo (PRIM, ou données ouvertes de Nancy et Nice) : même nom, sinon le plus
    proche avec la même ligne."""
    mode = line.mode or "metro"
    net = network_at(station.lat, station.lon)
    if NETWORKS.get(net, {}).get("provider") == "gtfs":
        try:
            g = stop_index(net) or await gtfs_net(net, wait=0)
        except GtfsLoading:
            return None
        for st in g.nearby(station.lat, station.lon, mode, radius=1500):
            r = next((r for r in st["lines"] if r["code"].lstrip("0").upper() == line.code.lstrip("0").upper()), None)
            if r:
                groups = g.direction_groups(st["id"], r["id"])
                match = next((gp["name"] for gp in groups if direction and matches_direction(direction, gp["names"])), None)
                return (Station(id=f"gtfs:{net}:{st['id']}", name=st["name"], lat=st["lat"], lon=st["lon"], distance_m=station.distance_m,
                                lines=[gtfs_line(net, x) for x in st["lines"]]), gtfs_line(net, r), match, both or not match)
        return None
    if prim_key() is None:
        return None
    near = await prim_nearby(station.lat, station.lon, mode)
    cands = [st for st in near if any(l.code == line.code for l in st.lines)]
    if not cands:
        return None
    st = next((c for c in cands if norm(c.name) == norm(station.name)), cands[0])
    ln = next(l for l in st.lines if l.code == line.code)
    new_dir, new_both = direction, both
    if direction and not both:
        try:
            dirs = await prim_directions(st.id, ln.id)
        except Exception:
            dirs = []
        match = next((d for d in dirs if same_direction(d, direction) or norm(d) == norm(direction)), None)
        new_dir, new_both = (match, False) if match else (None, True)
    return st, ln, new_dir, new_both


async def upgrade_demo_stops(dev: Device) -> bool:
    """La clé PRIM vient d'être ajoutée : les arrêts choisis en démo deviennent les vrais arrêts, sans rien refaire.
    Une tentative toutes les 30 min au plus par objet ; True si quelque chose a changé (et a été enregistré)."""
    def upgradable(st: Station) -> bool:  # démo + une vraie source disponible (clé PRIM, ou données ouvertes du réseau)
        if not st.id.startswith("mock:"):
            return False
        return NETWORKS.get(network_at(st.lat, st.lon), {}).get("provider") == "gtfs" or prim_key() is not None
    todo = [(k, p) for k, p in dev.profiles.items()
            if (p.station and upgradable(p.station)) or any(upgradable(x.station) for x in p.extras)]
    if not todo or time.time() - _upgrade_tried.get(dev.device_id, 0) < 300:
        return False
    _upgrade_tried[dev.device_id] = time.time()
    changed = False
    try:
        for _, p in todo:
            if p.station and p.line and p.station.id.startswith("mock:"):
                r = await _real_stop(p.station, p.line, p.direction, p.both_directions)
                if r:
                    p.station, p.line, p.direction, p.both_directions = r
                    changed = True
            for x in p.extras:
                if x.station.id.startswith("mock:"):
                    r = await _real_stop(x.station, x.line, x.direction, x.both_directions)
                    if r:
                        x.station, x.line, x.direction, x.both_directions = r
                        changed = True
    except Exception as e:
        logger.warning("demo upgrade failed: %s", e)
    if changed:
        await db.devices.update_one({"device_id": dev.device_id},
                                    {"$set": {"profiles": {k: p.model_dump(by_alias=True) for k, p in dev.profiles.items()}}})
        logger.info("arrêts de démo remplacés par les vrais pour %s", dev.device_id)
    return changed


def transit_entry(entry_id: str, station: Station, line: Line, direction: Optional[str], both: bool,
                  summ: dict, walk_total: int, demo: bool) -> dict:
    return {"id": entry_id, "mode": line.mode, "line": line.model_dump(), "station": station.name,
            "direction": None if both else direction, "walk_total": walk_total, "demo": demo, **summ}


def clock_view(now: datetime, tz: str) -> dict:
    local = now.astimezone(ZoneInfo(tz))
    return {"epoch": int(now.timestamp()), "utc_offset": int(local.utcoffset().total_seconds()),
            "time": hhmm(local), "date": f"{DAYS_FR[local.weekday()]} {local.day} {MONTHS_FR[local.month - 1]}",
            "city": CITIES.get(tz, tz.split("/")[-1].replace("_", " ")), "timezone": tz,
            # 10.0 : « eu » : le fuseau change d'heure comme l'Europe ; l'objet (programme 24 et plus) change alors
            # d'heure tout seul s'il reste sans Wi-Fi cette nuit-là (les plus anciens ignorent ce champ)
            "dst": "eu" if alarm_logic.eu_dst(tz, local.year) else None}


def alarm_view(a: Alarm, now: datetime, tz: str, reason: Optional[str] = None, plans: Optional[dict] = None) -> dict:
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


def alarms_view(dev: Device, now: datetime, tz: str, reason: Optional[str] = None) -> tuple[list, dict]:
    """Tous les réveils + celui qui sonnera le plus tôt (pour l'écran et le résumé de l'appli)."""
    views = [alarm_view(a, now, tz, reason, dev.trip_plans) for a in dev.alarms]
    first = soonest(views) or (views[0] if views else alarm_view(Alarm(), now, tz))
    return views, first


def _arrive_dt(nxt: datetime, arrive_by: str) -> datetime:
    h, m = parse_hhmm(arrive_by)
    out = nxt.replace(hour=h, minute=m, second=0, microsecond=0)
    return out if out > nxt else out + timedelta(days=1)


async def refresh_trip_plans(dev: Device, now: datetime, tz: str):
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
        arrive = _arrive_dt(nxt, a.trip.arrive_by)
        if not tripplan.due(dev.trip_plans.get(a.id), nxt, local, arrive):
            continue
        try:
            res = await journey(from_id=a.trip.from_id, to_id=a.trip.to_id, from_name=a.trip.from_name, to_name=a.trip.to_name,
                                at=arrive.strftime("%Y-%m-%dT%H:%M"), arrive=True, profile="best", avoid="", count=5)
        except Exception as e:  # noqa: BLE001
            logger.info("trip plan %s: %s", a.id, e)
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
        await db.devices.update_one({"_id": ObjectId(dev.id)}, {"$set": {"trip_plans": keep}})


@api_router.get("/trip_plan")
async def trip_plan_preview(from_id: str, to_id: str, arrive_by: str = Query(..., pattern=HHMM_PATTERN), day: str = Query(..., pattern=r"^\d{4}-\d{2}-\d{2}$"),
                            from_name: str = "", to_name: str = "", prep: int = Query(45, ge=5, le=180), max_advance: int = Query(20, ge=0, le=60)):
    """V13 (point 32) : « Demain matin » — pour arriver à `arrive_by` le jour `day`, prêt en `prep` minutes : le trajet
    choisi, l'heure du réveil d'un jour normal, le départ, l'arrivée et l'arrivée sûre (A1, A2 des maquettes)."""
    h, m = parse_hhmm(arrive_by)
    try:
        d = datetime.strptime(day, "%Y-%m-%d")
    except ValueError:
        raise HTTPException(422, "Bad day")
    arrive = datetime(d.year, d.month, d.day, h, m, tzinfo=PARIS)
    res = await journey(from_id=from_id, to_id=to_id, from_name=from_name, to_name=to_name, at=arrive.strftime("%Y-%m-%dT%H:%M"),
                        arrive=True, profile="best", avoid="", count=5)
    js = res.get("journeys") or []
    j = tripplan.choose(js, int(arrive.timestamp()))
    if not j:
        return {"plan": None, "journey": None, "journeys": js, "demo": res.get("demo", False)}
    trip = {"prep": prep, "max_advance": max_advance, "arrive_by": arrive_by, "to_name": to_name}
    base = tripplan.usual_ring(j, prep, PARIS)
    p = tripplan.plan(trip, j, base, datetime.now(PARIS))
    return {"plan": tripplan.summary(p, PARIS), "journey": j, "journeys": js, "demo": res.get("demo", False)}


async def punct_loop():
    """V13 (point 32) : autour du départ de chaque réveil de trajet (20 min avant à 25 min après), le serveur lit les
    passages du premier arrêt toutes les 2 min : la ponctualité de la ligne s'apprend les jours où l'on part."""
    while True:
        await asyncio.sleep(120)
        try:
            now = datetime.now(PARIS).timestamp()
            seen = set()
            async for d in db.devices.find({"trip_plans": {"$exists": True, "$ne": {}}}, {"trip_plans": 1}).limit(500):
                for pl in (d.get("trip_plans") or {}).values():
                    rel, dep = pl.get("rel") or {}, pl.get("dep_ts") or 0
                    if not rel.get("station") or not rel.get("line") or not (dep - 1200 <= now <= dep + 1500):
                        continue
                    k = (rel["station"], rel["line"])
                    if k in seen:
                        continue
                    seen.add(k)
                    try:
                        await prim_departures(f"stop_area:IDFM:{k[0]}", f"line:IDFM:{k[1]}")
                    except Exception as e:  # noqa: BLE001
                        logger.debug("punct poll %s: %s", k, e)
        except asyncio.CancelledError:
            raise
        except Exception as e:  # noqa: BLE001
            logger.debug("punct loop: %s", e)


def needs_traffic(dev: Device, now: datetime, tz: Optional[str] = None) -> bool:
    """Faut-il regarder le trafic pour avancer un réveil ? (un réveil concerné sonne dans les 12 h)
    10.0 : dans le fuseau de l'objet (avant : toujours Paris)."""
    zone = ZoneInfo(tz) if tz else PARIS
    for a in dev.alarms:
        if a.enabled and a.traffic_advance:
            nxt = next_alarm(a.model_dump(), now.astimezone(zone))
            if nxt and (nxt - now).total_seconds() <= 12 * 3600:
                return True
    return False


def widget_hidden(w: Widget, t: Toggles, custom: bool = False) -> bool:
    """Interrupteurs de l'écran par défaut (heure et météo en bas…). Une case placée à la main reste toujours visible."""
    if custom:
        return False
    return ((w.type == "clock" and not t.time) or (w.type == "weather" and not t.weather)
            or (w.type == "following" and not t.departures) or (w.type == "leave" and not t.walking))


def widget_off_now(w: Widget, now: datetime, tz: ZoneInfo) -> bool:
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


CASE_STYLES = ("compact", "normal", "detail")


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


async def widget_data(w: Widget, p: Profile, view: dict, now: datetime, station_alerts: List[dict]) -> dict:
    d = await _widget_data(w, p, view, now, station_alerts)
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


async def _widget_data(w: Widget, p: Profile, view: dict, now: datetime, station_alerts: List[dict]) -> dict:
    s = w.settings
    e = stop_entry(view, s) if w.type in ("station", "next", "leave", "following") else None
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
        v = await velib_station(sid) if sid else None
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
        return {"time": hhmm(local), "city": s.get("city") or CITIES.get(tz, tz.split("/")[-1].replace("_", " ")),
                "date": f"{DAYS_FR[local.weekday()]} {local.day} {MONTHS_FR[local.month - 1]}",
                "date_long": f"{DAYS_LONG[local.weekday()]} {local.day} {MONTHS_LONG[local.month - 1]}",
                "show_date": bool(s.get("show_date", False))}
    if w.type == "weather":
        mode = s.get("mode", "now")
        if s.get("lat") is not None and s.get("lon") is not None:
            raw = await get_weather(float(s["lat"]), float(s["lon"]))
            wx = weather_view(raw) if raw else None
            city = s.get("city", "")
        else:
            wx = view.get("weather")
            city = (p.address.city.split(" ", 1)[-1] if p.address and p.address.city else "") or "Domicile"
        here = not (s.get("lat") is not None and s.get("lon") is not None)  # météo de chez soi : pas besoin d'écrire la ville
        return {"mode": mode, "city": city, "here": here, "weather": wx,
                "precip": (wx or {}).get("precip") if p.rain_alert else None}
    if w.type == "alerts":
        items = station_alerts if s.get("scope") == "station" else view.get("alerts", [])
        return {"scope": s.get("scope", "line"), "items": items[:3]}
    if w.type == "text":
        return {"text": str(s.get("text", ""))}
    if w.type == "agenda":
        return {"events": agenda_view(view.get("_dev_agenda") or [], now, ZoneInfo(p.timezone), 8, 72),
                "today": f"{DAYS_SHORT[now.astimezone(ZoneInfo(p.timezone)).weekday()]} {now.astimezone(ZoneInfo(p.timezone)).day}"}
    if w.type == "countdown":
        return countdown_view(s, now.astimezone(ZoneInfo(p.timezone)).date())
    if w.type == "quote":
        q = quote_of_day(now.astimezone(ZoneInfo(p.timezone)).date())
        return {"label": "Pensée du jour", "g": "q", "para": q, "strip": q}
    if w.type == "air":
        src = p.address or p.station
        return await air_view(src.lat, src.lon) if src else {"label": "Qualité de l'air", "g": "w", "empty": "Ajoutez votre adresse"}
    if w.type == "holiday":
        return await holiday_view(now.astimezone(ZoneInfo(p.timezone)).date(), str(s.get("zone") or "C"))
    if w.type == "todo" and s.get("source") == "google":
        title = str(s.get("title") or "À faire")[:24]
        got = await google_tasks(view.get("_dev_google"), view.get("_dev_id"), str(s.get("list") or "@default"))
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
            return "en retard" if k < 0 else "auj." if k == 0 else "demain" if k == 1 else DAYS_SHORT[dd.weekday()] if k < 7 else f"{dd.day}/{dd.month}"

        rows = [{"l": screen_text(i["title"])[:40], "c": 0, **({"r": due(i.get("due"))} if due(i.get("due")) else {})} for i in got[:8]]
        return {"label": title, "g": "t", "right": f"{len(got)} restante{'s' if len(got) > 1 else ''}" if got else "",
                "rows": rows, "empty": "Tout est fait",
                "strip": (f"{title} : " + ", ".join(r["l"] for r in rows[:4])) if rows else f"{title} : tout est fait"}
    if w.type == "todo":
        items = [i for i in (s.get("items") or []) if isinstance(i, dict) and str(i.get("t", "")).strip()][:8]
        left = [i for i in items if not i.get("done")]
        title = str(s.get("title") or "À faire")[:24]
        rows = [{"l": str(i["t"])[:40], "c": 1 if i.get("done") else 0} for i in left + [i for i in items if i.get("done")]]
        return {"label": title, "g": "t", "right": f"{len(left)} restant{'s' if len(left) > 1 else ''}" if items else "",
                "rows": rows, "empty": "Ajoutez des choses à faire dans l'appli",
                "strip": (f"{title} : " + ", ".join(str(i["t"]) for i in left[:4])) if left else f"{title} : tout est fait"}
    if w.type == "mail":
        tz = ZoneInfo(p.timezone)
        items = sorted(view.get("_dev_mail") or [], key=lambda m: -m["at"])
        n = len(items)
        rows = [{"l": (m["sender"] or m["app"] or "Mail")[:30], "r": hhmm(datetime.fromtimestamp(m["at"], tz))
                 if datetime.fromtimestamp(m["at"], tz).date() == now.astimezone(tz).date() else DAYS_SHORT[datetime.fromtimestamp(m["at"], tz).weekday()],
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
            return hhmm(d) if d.date() == now.astimezone(tz).date() else DAYS_SHORT[d.weekday()]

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
                    later.append({"t": str(i["t"]), "d": DAYS_SHORT[(wd + k) % 7]})
        left = sum(1 for r in rows if not r["c"])
        return {"label": str(s.get("title") or "Maison")[:24], "g": "k",
                "right": f"{left} aujourd'hui" if rows else "", "rows": rows + [{"l": x["t"][:40], "r": x["d"]} for x in later[:3]],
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
                "days": (nxt - first).days, "label": f"{MONTHS_LONG[local.month - 1]} {local.year}",
                "marks": sorted(marks), "birthdays": sorted(set(bdays))}
    if w.type == "sky":
        sun = sun_view(p, now)
        tz = ZoneInfo(p.timezone)
        moon = moon_phase(now.astimezone(tz))
        out = {"sun": sun, "moon": moon}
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
        entries = allx[: profile_shown_count(p)] if p.transport_count else visible_entries(allx)
        wide = w.w >= 3  # toute la largeur (ou presque)
        cap = (4 if wide else 2) if w.h >= 3 else (2 if w.h == 2 or wide else 1)  # ce que la case peut montrer lisiblement
        n = max(1, min(int(s.get("count", 3)), len(entries) or 1, cap))
        out = []
        for e in entries[:n]:
            e = dict(e)
            if not p.toggles.departures:
                e["following"] = []
            out.append(e)
        return {"entries": out}
    return {}


async def build_view(dev: Device, profile_key: str, layout: Optional[str] = None, screen: Optional[str] = None) -> dict:
    """Tout ce qu'affiche l'écran Transports (ou, avec screen="home", l'écran Maison) pour ce lieu."""
    p = dev.profiles.get(profile_key) or Profile()
    home = screen == "home"
    now = datetime.now(PARIS)
    view: dict[str, Any] = {
        "profile": profile_key, "configured": bool(p.station and p.line),
        "now": now.isoformat(), "time": hhmm(now.astimezone(ZoneInfo(p.timezone))),
        "timezone": p.timezone, "city": CITIES.get(p.timezone, "Paris"),
        "weather_mode": p.weather_mode, "departures_count": p.departures_count,
        "demo": False, "state": "ok", "toggles": p.toggles.model_dump(),
        "quiet_start": p.quiet_start, "quiet_end": p.quiet_end,
        # V13 (point 12) : « Voir sur l'écran maintenant » suspend la nuit un moment
        "quiet_now": in_quiet(now, p.quiet_start, p.quiet_end) and pause_remaining_minutes(dev.night_skip_until, now) is None,
        "night_skip_left": pause_remaining_minutes(dev.night_skip_until, now),
    }
    if not home:  # 10.0 : le trajet en cours (« Partir ») : l'aperçu de l'appli et l'objet montrent l'écran « En route »
        try:
            trip = trip_view(await db.trips.find_one({"_id": dev.device_id}), int(time.time()))
        except Exception:  # noqa: BLE001  (base absente dans les tests)
            trip = None
        if trip:
            view["trip"] = trip
    paused = pause_remaining_minutes(dev.paused_until, now)
    view["pause_minutes_left"] = paused
    view["screen_on"] = p.toggles.screen and not view["quiet_now"] and paused is None
    mode, style, nxt_switch = effective_screen(dev, now)
    view["display_mode"] = mode
    view["clock_style"] = style
    view["clock_options"] = dev.clock_options.model_dump()
    view["transport_dark"] = dev.transport_dark
    view["transport_count"] = profile_shown_count(p) if p.station else 1
    view["screen_schedule"] = {**dev.screen_schedule.model_dump(), "next_switch": nxt_switch.isoformat() if nxt_switch else None,
                               "override": dev.screen_override_until is not None and
                               pause_remaining_minutes(dev.screen_override_until, now) is not None}
    view["battery_display"] = dev.battery_display
    view["battery"] = {**battery_view(dev.battery_level), "estimate": battery_estimate(dev.battery_log, now)}
    view["clock"] = clock_view(now, p.timezone)
    await refresh_trip_plans(dev, now, p.timezone)  # V13 (point 32)
    view["alarms"], view["alarm"] = alarms_view(dev, now, p.timezone)
    view["message"] = effective_message(dev, now, ZoneInfo(p.timezone))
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
        mw, main_on_foot = walk_from(origin_of(p.place_id), p.station, p.pace, (p.walk_auto + p.walk_adjust) if p.walk_adjust else 0, p.walk_auto)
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
    weekend_now = is_rest_day(now.date())
    use_weekend = not home and (layout == "weekend" or (layout is None and p.weekend_enabled and weekend_now))
    view["layout"] = "home" if home else "weekend" if use_weekend else "week"
    view["weekend_enabled"] = p.weekend_enabled
    view["home_enabled"] = True  # V11 (D23)
    if home:
        widgets = p.home_widgets if p.home_widgets is not None else default_home_widgets(p)
    elif use_weekend:
        base = p.widgets if p.widgets is not None else default_widgets(p)
        widgets = p.widgets_weekend if p.widgets_weekend is not None else base
    else:
        widgets = p.widgets if p.widgets is not None else default_widgets(p)
    view["widgets_custom"] = home or p.widgets is not None
    view["cards"] = dev.home_cards if home else dev.card_style  # séparation des cases (cadres, traits, bandeaux)
    # écran Maison sans case de transport : aucun appel aux horaires (quota PRIM, batterie)
    needs_transit = not home or any(w.type in TRANSIT_WIDGETS for w in widgets)
    has_alert_widget = any(w.type == "alerts" for w in widgets)
    wants_station_alerts = any(w.type == "alerts" and w.settings.get("scope") == "station" for w in widgets)
    lat = p.address.lat if p.address else p.station.lat
    lon = p.address.lon if p.address else p.station.lon

    place_names = {pl.id: pl.name for pl in dev.places}

    async def extra_entry(x: ExtraStop) -> dict:
        """Arrêt supplémentaire (RER, bus, autre métro), avec son propre temps de marche."""
        xw, on_foot = walk_from(origin_of(x.place_id), x.station, p.pace, x.walk_minutes, walk_for_stop(x.station.distance_m, PACE_KMH[p.pace], 0))
        wt = xw + p.margin
        xdeps, xdemo = await fetch_stop_departures(x.station, x.line, x.direction, x.both_directions, now, x.direction_group)
        xs = summarize_departures(xdeps, now, wt, use_walk and on_foot, 4)
        return {**transit_entry(x.id, x.station, x.line, x.direction, x.both_directions, xs, wt, xdemo), "visible": x.visible,
                "place_id": x.place_id, "place": place_names.get(x.place_id or ""), "too_far": not on_foot,
                "delay_hint": None if xdemo else await delay_hint(x.station, x.line, now)}

    async def weather_data() -> Optional[dict]:
        # toujours calculée : les cases Météo, l'horloge et « Aujourd'hui » en ont besoin, même sans le pied de page
        raw = await get_weather(lat, lon)
        return weather_view(raw) if raw else None

    async def nothing() -> None:
        return None

    async def no_deps() -> tuple[list, bool]:
        return [], False

    async def no_list() -> list:
        return []

    # … puis tous les appels réseau en parallèle : départs, arrêts supplémentaires, météo, alertes
    (deps, demo), extras, wx, line_alerts, station_alerts = await asyncio.gather(
        fetch_stop_departures(p.station, p.line, p.direction, p.both_directions, now, p.direction_group) if needs_transit else no_deps(),
        asyncio.gather(*[extra_entry(x) for x in p.extras]) if needs_transit else no_list(),
        weather_data(),
        lines_alerts(shown_lines(p)) if needs_transit else no_list(),  # en bandeau quand aucun widget « alertes » n'est placé
        get_alerts(p.station, p.line, "station") if wants_station_alerts else nothing(),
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

    main_entry = {**transit_entry(MAIN_ID, p.station, p.line, p.direction, p.both_directions, summ, walk_total, demo),
                  "visible": p.main_visible, "place_id": p.place_id, "place": place_names.get(p.place_id or ""), "too_far": not main_on_foot,
                  "delay_hint": None if demo or not needs_transit else await delay_hint(p.station, p.line, now)}
    view["transit"] = order_entries([main_entry, *extras], p.stop_order)
    if p.transport_count:  # les N premiers de la liste sont à l'écran
        n = profile_shown_count(p)
        for k, e in enumerate(view["transit"]):
            e["visible"] = k < n
    view["demo"] = demo or any(e["demo"] for e in extras)
    view["weather"] = wx

    # Gentle night mode: clock + tomorrow's weather during quiet hours
    if view["quiet_now"] and p.night_mode and p.toggles.screen:
        local = now.astimezone(ZoneInfo(p.timezone))
        upcoming_today = local.hour < 12  # after midnight, the "next day" is today
        view["night"] = {"time": hhmm(local), "date": f"{DAYS_FR[local.weekday()]} {local.day} {MONTHS_FR[local.month - 1]}",
                         "tomorrow": (wx or {}).get("day" if upcoming_today else "tomorrow"),
                         "label": "Aujourd'hui" if upcoming_today else "Demain", "wake": p.quiet_end}

    view["alerts"] = line_alerts
    view["alert_banner"] = line_alerts[0] if line_alerts and not has_alert_widget and not home else None
    reason = disruption_reason(line_alerts)
    view["disruption"] = reason
    if reason:  # réveils qui avancent quand le trafic est perturbé
        view["alarms"], view["alarm"] = alarms_view(dev, now, p.timezone, reason)

    view["_dev_agenda"] = [e.model_dump() for e in dev.agenda]
    view["_dev_birthdays"] = [b.model_dump() for b in dev.birthdays]
    view["_dev_mail"] = [m.model_dump() for m in dev.mail]
    if dev.google and dev.google.gmail and dev.google.refresh_token and any(w.type == "mail" for w in widgets):
        got = await gmail_unread(dev.device_id, dev.google.refresh_token)
        if got is not None:  # Gmail répond : ses non-lus, plus ceux des autres applis de mail du téléphone
            view["_dev_mail"] = got + [m for m in view["_dev_mail"] if (m.get("app") or "").lower() not in ("gmail",)]
    view["_mail_on"] = dev.mail_on or bool(dev.google and dev.google.gmail)
    view["_dev_messages"] = [m.model_dump() for m in dev.messages]
    view["_dev_google"] = dev.google.refresh_token if dev.google else None
    view["_dev_id"] = dev.device_id
    view["_messages_on"] = dev.messages_on
    view["_messages_text"] = dev.messages_text
    view["widgets"] = []
    for w in widgets:
        view["widgets"].append({**w.model_dump(), "hidden": widget_hidden(w, p.toggles, home or p.widgets is not None) or widget_off_now(w, now, ZoneInfo(p.timezone)),
                                **case_style(w), "data": await widget_data(w, p, view, now, station_alerts or [])})
    view.pop("_dev_agenda", None)
    view.pop("_dev_birthdays", None)
    view.pop("_dev_mail", None)
    view.pop("_mail_on", None)
    for k in ("_dev_messages", "_messages_on", "_messages_text", "_dev_google", "_dev_id"):
        view.pop(k, None)
    tz = ZoneInfo(p.timezone)
    shown = tuple(w["type"] for w in view["widgets"] if not w["hidden"])
    view["day_band"] = day_band(dev, now, tz, shown)
    # 10.0 : la barre d'info (perturbation grave, prochain rendez-vous dans l'heure) ; pas de perturbation si une case
    # « Info trafic » est déjà là, ni de rendez-vous si une case Agenda le montre (comme le mot du jour)
    events = [e.model_dump() for e in dev.agenda] if dev.agenda_on_screen and "agenda" not in shown else []
    bar = info_bar(line_alerts if not has_alert_widget and not home else [], events, now, tz,
                   alerts_on=dev.info_alerts, lead=dev.info_lead)
    bar["band"] = day_band(dev, now, tz, shown + ("agenda",)) if any(i["kind"] == "event" for i in bar["items"]) else view["day_band"]
    for it in bar["items"]:  # les polices de l'objet n'ont ni émoji ni tiret long : « 14–15 » devient « 14-15 »
        for k in ("title", "text", "short", "tiny"):
            if isinstance(it.get(k), str):
                it[k] = screen_text(it[k])
    view["info_bar"] = bar
    view["picture"] = picture_now(dev, p, now, tz)
    await music_refresh(dev)
    view["music"] = music_now(dev, now)
    view["london_light"] = dev.london_light
    if dev.transport_style == "gare" and dev.gare:  # aperçu du style « Gare » dans l'appli
        rows, gdemo = await gare_rows(dev.gare.id, now, dev.gare.board, dev.gare.trains)
        view["gare"] = {"id": dev.gare.id, "name": dev.gare.name, "rows": rows, "demo": gdemo, "board": dev.gare.board, "trains": dev.gare.trains}
    view["agenda_next"] = agenda_view([e.model_dump() for e in dev.agenda], now, tz, 3)
    view["birthdays_today"] = birthdays_on([b.model_dump() for b in dev.birthdays], now.astimezone(tz).date())
    view["sun"] = sun_view(p, now)
    view["moon"] = moon_phase(now.astimezone(tz))
    view["fete"] = fete_du_jour(now.astimezone(tz))  # V14 (Calendrier) : la fête du jour, pour l'aperçu
    view["away"] = away_view(dev, now, tz)

    last_seen = dev.last_seen
    online = None
    if last_seen:
        online = (datetime.now(timezone.utc) - datetime.fromisoformat(last_seen)) < timedelta(minutes=15)
    view["device"] = {"battery_level": dev.battery_level, "wifi_ok": dev.wifi_ok,
                      "last_seen": last_seen, "online": online, "paired": last_seen is not None}
    return view


# 7.0 : « en direct » — tant que l'appli regarde l'écran (ou vient d'y changer quelque chose), l'objet revient voir le
# serveur toutes les 15 s au lieu de chaque minute : un réglage touché arrive sur l'écran presque aussitôt. Gardé en
# mémoire (rien à écrire en base), deux minutes après le dernier signe de l'appli.
LIVE_WINDOW = 120
_live: dict[str, float] = {}


def mark_live(device_id: str) -> None:
    _live[device_id] = time.time() + LIVE_WINDOW


def live_left(device_id: str) -> int:
    return max(0, int(_live.get(device_id, 0) - time.time()))


@api_router.get("/dashboard/{device_id}")
async def dashboard(device_id: str, profile: Optional[Literal["home", "work"]] = None,
                    layout: Optional[Literal["week", "weekend"]] = None, screen: Optional[Literal["home"]] = None,
                    request: Request = None, x_pin: Optional[str] = Header(default=None)):
    dev = await load_device(device_id, request)
    check_pin(dev, x_pin)
    mark_live(dev.device_id)
    await upgrade_demo_stops(dev)
    view = await build_view(dev, profile or dev.active_profile, layout, screen)
    view.setdefault("device", {"battery_level": dev.battery_level, "wifi_ok": dev.wifi_ok,
                               "last_seen": dev.last_seen, "online": None, "paired": dev.last_seen is not None})
    return view


_status_check: dict = {"at": 0.0}


_STARTED_AT = time.time()  # V10, point 24 : depuis quand le serveur tourne sans redémarrer (netcup tient-il ?)


# V12 (1/12) : les lignes et les stations de la carte en tuiles vectorielles (net.mbtiles, fait par GitHub chaque
# lundi : backend/build_tiles.py et tippecanoe, branche « cartes »). Une simple lecture dans le fichier : aucun calcul.
_TILES: dict = {"db": None, "mtime": 0.0}


def _tiles_db():
    import sqlite3
    f = NET_PREBUILT / "net.mbtiles"
    try:
        mt = f.stat().st_mtime
    except OSError:
        return None
    if _TILES["db"] is None or _TILES["mtime"] != mt:
        try:
            if _TILES["db"] is not None:
                _TILES["db"].close()
        except Exception:  # noqa: BLE001
            _quiet()  # V14 (STAB-01) : comptée, plus avalée sans trace
            pass
        _TILES["db"] = sqlite3.connect(f"file:{f}?mode=ro&immutable=1", uri=True, check_same_thread=False)
        _TILES["mtime"] = mt
    return _TILES["db"]


@api_router.get("/map/tiles.json")
async def map_tiles_info():
    db = _tiles_db()
    return {"available": db is not None, "version": int(_TILES["mtime"]) if db is not None else None, "minzoom": 6, "maxzoom": 14, "layer": "net"}


@api_router.get("/map/tiles/{z}/{x}/{y}.pbf")
async def map_tile(z: int, x: int, y: int):
    db = _tiles_db()
    if db is None or not (0 <= z <= 22):
        return Response(status_code=204)
    row = db.execute("SELECT tile_data FROM tiles WHERE zoom_level=? AND tile_column=? AND tile_row=?", (z, x, (1 << z) - 1 - y)).fetchone()
    if not row or not row[0]:
        return Response(status_code=204, headers={"Cache-Control": "public, max-age=21600"})
    data = bytes(row[0])
    headers = {"Cache-Control": "public, max-age=21600"}
    if data[:2] == b"\x1f\x8b":
        headers["Content-Encoding"] = "gzip"
    return Response(content=data, media_type="application/x-protobuf", headers=headers)


# V13 (fluidité) : notre fond de carte pour l'Île-de-France (format OpenMapTiles, fait par GitHub avec Planetiler :
# .github/workflows/fond-carte.yml), posé dans /opt/quai-cartes/basemap. Même lecture simple que les tuiles des lignes.
BASEMAP_FILE = Path(os.environ.get("BASEMAP_FILE") or "/cartes-root/basemap/idf.mbtiles")
BASEMAP_BOUNDS = [1.40, 48.10, 3.60, 49.25]  # ouest, sud, est, nord : l'Île-de-France et un peu autour
_BASE: dict = {"db": None, "mtime": 0.0}


def _base_db():
    import sqlite3
    try:
        mt = BASEMAP_FILE.stat().st_mtime
    except OSError:
        return None
    if _BASE["db"] is None or _BASE["mtime"] != mt:
        try:
            if _BASE["db"] is not None:
                _BASE["db"].close()
        except Exception:  # noqa: BLE001
            _quiet()  # V14 (STAB-01) : comptée, plus avalée sans trace
            pass
        _BASE["db"] = sqlite3.connect(f"file:{BASEMAP_FILE}?mode=ro&immutable=1", uri=True, check_same_thread=False)
        _BASE["mtime"] = mt
    return _BASE["db"]


@api_router.get("/map/base.json")
async def map_base_info():
    db = _base_db()
    return {"available": db is not None, "version": int(_BASE["mtime"]) if db is not None else None, "minzoom": 0, "maxzoom": 14,
            "bounds": BASEMAP_BOUNDS}


@api_router.get("/map/base/{z}/{x}/{y}.pbf")
async def map_base_tile(z: int, x: int, y: int):
    db = _base_db()
    if db is None or not (0 <= z <= 14):
        return Response(status_code=204)
    row = db.execute("SELECT tile_data FROM tiles WHERE zoom_level=? AND tile_column=? AND tile_row=?", (z, x, (1 << z) - 1 - y)).fetchone()
    headers = {"Cache-Control": "public, max-age=86400"}
    if not row or not row[0]:
        return Response(status_code=204, headers=headers)
    data = bytes(row[0])
    if data[:2] == b"\x1f\x8b":
        headers["Content-Encoding"] = "gzip"
    return Response(content=data, media_type="application/x-protobuf", headers=headers)


@api_router.get("/labo/serveur")
async def labo_serveur():
    """V12 (1/12) : Réglages › Labo › État du serveur. La mémoire maintenant (cgroup du conteneur), la dernière mesure de la
    veille (deploy/veille.sh : temps de réponse, alerte), le temps réel, les cartes préparées par GitHub. Rien de privé."""
    def rd(p):
        try:
            return Path(p).read_text().strip()
        except OSError:
            return ""
    cur, mx = rd("/sys/fs/cgroup/memory.current"), rd("/sys/fs/cgroup/memory.max")
    mem = {"used_mb": round(int(cur) / 1e6) if cur.isdigit() else None,
           "max_mb": round(int(mx) / 1e6) if mx.isdigit() else None}
    try:
        veille = json.loads(rd("/veille/etat.json") or "{}")
    except ValueError:
        veille = {}
    veille.pop("usage", None)
    cartes = {"date": None, "ready": 0, "total": 0}
    txt = rd(NET_PREBUILT / "LISEZ-MOI.txt")
    if txt:
        lines = txt.splitlines()
        m = re.search(r"(\d{4}-\d{2}-\d{2} \d{2}:\d{2}) UTC", lines[0])
        cartes = {"date": m.group(1) if m else None, "ready": sum(" PRÊT" in x for x in lines[1:]),
                  "total": sum(" : " in x for x in lines[1:])}
    has_key = prim_key() is not None
    return {"memory": mem, "veille": veille, "cartes": cartes, "uptime_h": round((time.time() - _STARTED_AT) / 3600, 1),
            "live": has_key and _prim_last["ok"] is not False,
            "errors": [{"where": k, "n": v} for k, v in _ERRS.most_common(25)],  # V14 (STAB-01)
            # V14 (21/12) : la dernière durée de lecture de chaque réseau d'horaires, les plus longues d'abord
            "gtfs_load_s": dict(sorted(_GTFS_LOAD_S.items(), key=lambda x: -x[1])[:40]),
            "gtfs_loading": sorted(n for n, t in _GTFS_TASKS.items() if not t.done())}


@api_router.get("/status")
async def server_status(check: bool = False):
    """État du serveur pour l'appli : horaires en temps réel (clé PRIM présente et acceptée) ou démonstration.
    `check=1` : un petit appel à PRIM pour vérifier la clé tout de suite (au plus une fois par minute)."""
    has_key = prim_key() is not None
    if has_key and check and time.time() - _status_check["at"] > 60:
        _status_check["at"] = time.time()
        try:
            await prim_get("/v2/navitia/coord/2.347;48.8584/places_nearby",
                           {"type[]": "stop_area", "distance": 300, "count": 1, "depth": 0})
        except Exception:
            _quiet()  # V14 (STAB-01) : comptée, plus avalée sans trace
            pass  # noté par prim_get
    db_ok = True
    try:
        await db.devices.find_one({"device_id": "______"})
    except Exception:
        db_ok = False
    if check:
        await get_weather(48.857, 2.352)  # vérifie aussi la météo (Open-Meteo, sinon MET Norway)
    await prim_usage_today()
    live = has_key and _prim_last["ok"] is not False
    return {"uptime_h": round((time.time() - _STARTED_AT) / 3600, 1), "live": live, "prim_key": has_key, "prim_ok": _prim_last["ok"], "prim_at": _prim_last["at"],
            "prim_error": None if not has_key else _prim_last["error"],
            "reason": ("Clé PRIM absente sur le serveur" if not has_key else _prim_last["error"]),
            "usage": {f: _prim_usage[f] for f in PRIM_FAMILIES},
            "rames": {k: _RAMES[k] for k in ("ok", "why", "at", "n", "quays")},
            "gtfs_refused": _gtfs_refused,
            "usage_by_function": dict(sorted(_prim_by_fn["n"].items(), key=lambda kv: -kv[1])) if _prim_by_fn["day"] == datetime.now(PARIS).date().isoformat() else {},
            "quota": {f: prim_quota(f) for f in PRIM_FAMILIES},
            "prim_limits": {f: {k: v for k, v in _prim_limits[f].items() if k != "at"} for f in PRIM_FAMILIES}, "db": db_ok, "firmware": firmware_latest(),
            "weather": {k: v for k, v in _wx_last.items()},
            "keys": {"sncf": bool(sncf_key()), "navitia": bool(navitia_key()), "mail": mail_ready(), "google": google_ready()},
            # 7.0 : le lien public de l'appli Android (variable APK_URL dans Render), pour le bouton du site
            "apk_url": (os.environ.get("APK_URL") or "").strip() or None}


@api_router.get("/cities")
async def cities():
    return [{"timezone": k, "city": v} for k, v in CITIES.items()]


_rt_probe_task: dict[str, Any] = {"task": None}


_siri_check_at: dict = {}
_siri_check_last: dict = {}


async def _siri_check_run(net: str, cfg: dict) -> None:
    out: dict = {"at": datetime.now(PARIS).isoformat(timespec="seconds"), "url": cfg["url"]}
    t0 = time.time()
    host = "/".join(cfg["url"].split("/", 3)[:3]) + "/"
    try:  # la page d'accueil du site, avec 20 s pour se connecter (pare-feu ? lenteur ?)
        async with httpx.AsyncClient(timeout=httpx.Timeout(20, connect=20)) as c:
            r = await c.get(host)
        out["home"] = {"status": r.status_code, "ms": int((time.time() - t0) * 1000)}
    except Exception as e:  # noqa: BLE001
        out["home"] = {"error": f"{type(e).__name__}: {e}"[:200], "ms": int((time.time() - t0) * 1000)}
    t0 = time.time()
    try:
        raw = await realtime._siri_call({**cfg}, "StopPointsDiscovery")
        pts = realtime.parse_siri_stop_points(raw)
        out.update(ok=True, points=len(pts), bytes=len(raw), sample=[p.get("name") for p in pts[:5]],
                   head=None if pts else raw[:300].decode("utf-8", "replace"))
    except Exception as e:  # noqa: BLE001
        out.update(ok=False, error=f"{type(e).__name__}: {e}"[:300])
    out["ms"] = int((time.time() - t0) * 1000)
    _siri_check_last[net] = out


@api_router.get("/realtime/siri-check", include_in_schema=False)
async def siri_check(net: str):
    """Diagnostic (rien de secret) : le serveur interroge lui-même un flux SIRI (la liste des arrêts) en arrière-plan ;
    la réponse donne le dernier essai. Un essai par minute et par réseau au plus."""
    meta = NETWORKS.get(net)
    cfg = realtime.siri_config(meta) if meta else None
    if not cfg:
        raise HTTPException(404, "Pas de flux SIRI pour ce réseau")
    now = time.time()
    started = False
    if now - _siri_check_at.get(net, 0) >= 60:
        _siri_check_at[net] = now
        asyncio.create_task(_siri_check_run(net, cfg))
        started = True
    return {"started": started, "last": _siri_check_last.get(net)}


@api_router.get("/realtime/live-check", include_in_schema=False)
async def live_check(net: str):
    """V11 suite, point 1 (diagnostic, rien de secret) : pour un réseau, quelques arrêts près du centre et leurs prochains
    passages ; dit combien viennent du direct. Un réseau « à l'essai » vu en direct ici compte ensuite comme « en direct »
    sur la page Couverture (rt_served)."""
    meta = NETWORKS.get(net)
    if not meta or not meta.get("center"):
        raise HTTPException(404, "Réseau inconnu")
    lat, lon = meta["center"]
    out: dict = {"net": net, "label": meta.get("label"), "trial": bool(meta.get("rt_trial")), "stops": []}
    t0 = time.time()
    seen = 0
    first_st: Optional[dict] = None
    for mode in ("tram", "metro", "bus"):
        try:
            res = await other_nearby(net, lat, lon, mode)
        except Exception as e:  # noqa: BLE001
            out.setdefault("errors", []).append(f"{mode}: {type(e).__name__}: {e}"[:200])
            continue
        if res.get("loading"):
            out["loading"] = True
        for st in (res.get("stations") or [])[:3]:
            st = st if isinstance(st, dict) else st.model_dump()
            if first_st is None and st.get("lines"):
                first_st = {"name": st.get("name") or "", "lat": st.get("lat"), "lon": st.get("lon"), "code": st["lines"][0].get("code") or ""}
            for ln in (st.get("lines") or [])[:2]:
                if seen >= 6:
                    break
                seen += 1
                try:
                    deps = await other_departures(st["id"], ln["id"])
                    out["stops"].append({"stop": st.get("name"), "line": ln.get("code"), "mode": mode, "n": len(deps),
                                         "live": sum(1 for d in deps if d.get("realtime")),
                                         "next": [d.get("time") for d in deps[:3]]})
                except Exception as e:  # noqa: BLE001
                    out["stops"].append({"stop": st.get("name"), "line": ln.get("code"), "error": f"{type(e).__name__}: {e}"[:160], "_sid": st["id"], "_lid": ln["id"]})
                    if str(st["id"]).startswith("gtfs:"):
                        out.setdefault("_ids", []).append({"id": st["id"]})
    # V11 suite, point 1 : pour un flux SIRI (CTS…), le détail du premier arrêt : les arrêts SIRI retenus, le début de la
    # réponse StopMonitoring et les passages lus (rien de secret : la clé n'apparaît jamais)
    cfg = realtime.siri_config(meta)
    if cfg and first_st:
        dbg: dict = {}
        try:
            pts = await realtime.siri_points(net, cfg)
            dbg["points"] = len(pts)
            refs = realtime.pick_refs(pts, first_st["name"], first_st["lat"], first_st["lon"], first_st["code"])
            dbg["refs"] = refs[:4]
            near = sorted(pts, key=lambda p: haversine_m(first_st["lat"], first_st["lon"], p.get("lat") or 0, p.get("lon") or 0))[:3]
            dbg["near_points"] = [{k: p.get(k) for k in ("ref", "name", "lat", "lon", "lines")} for p in near]
            if refs:
                raw = await realtime._siri_call({**cfg}, "StopMonitoring", refs[0])
                dbg["raw_head"] = raw[:700].decode("utf-8", "replace")
                vis = realtime.parse_siri_visits(raw)
                dbg["visits"] = len(vis)
                dbg["sample"] = [{"line": v.get("line"), "line_ref": v.get("line_ref"), "dest": v.get("destination"), "rt": v.get("realtime"),
                                  "matches": realtime.line_matches(first_st["code"], v.get("line") or "", v.get("line_ref") or "")} for v in vis[:6]]
        except Exception as e:  # noqa: BLE001
            dbg["error"] = f"{type(e).__name__}: {e}"[:300]
        out["siri"] = dbg
    if any("GtfsLoading" in (x.get("error") or "") for x in out["stops"]):
        # premier chargement des horaires de ce réseau : on l'attend (2 min au plus), puis on redemande les passages
        sids = {x["id"].split(":", 2)[2] for x in out.pop("_ids", [])}
        try:
            await gtfs_net(net, 120, need=sids or None)
        except Exception as e:  # noqa: BLE001
            out.setdefault("errors", []).append(f"chargement : {type(e).__name__}: {e}"[:200])
        for x in out["stops"]:
            if "GtfsLoading" in (x.get("error") or "") and x.get("_sid"):
                try:
                    deps = await other_departures(x["_sid"], x["_lid"])
                    x.pop("error", None)
                    x.update(n=len(deps), live=sum(1 for d in deps if d.get("realtime")), next=[d.get("time") for d in deps[:3]])
                except Exception as e:  # noqa: BLE001
                    x["error"] = f"{type(e).__name__}: {e}"[:160]
    out.pop("_ids", None)
    for x in out["stops"]:
        x.pop("_sid", None)
        x.pop("_lid", None)
    out["live_total"] = sum(s.get("live", 0) for s in out["stops"])
    out["ms"] = int((time.time() - t0) * 1000)
    return out


# V14, point 12 (100 % des grandes villes) : un flux « à l'essai » ne passait « en direct » que si quelqu'un, dans cette
# ville, avait ouvert des horaires dans l'appli et reçu des minutes en direct. Pour les grandes villes encore à l'essai,
# le serveur fait lui-même ce passage (comme /realtime/live-check) toutes les 6 h, en journée : un flux qui répond passe
# en direct sans attendre un utilisateur ; un flux qui ne répond plus repasse « bientôt » au bout de 14 jours, tout seul.
TRIAL_SWEEP_EVERY = 6 * 3600
_trial_sweep_last: dict[str, dict] = {}


def trial_sweep_nets(small: bool = False) -> List[str]:
    """Les réseaux encore à l'essai : ceux des 30 plus grandes villes (Marseille, Aix, Strasbourg, Grenoble…), ou
    avec small=True ceux des autres villes (Niort, Caen, Perpignan…)."""
    big = list(dict.fromkeys(n for *_x, nets in realtime.TOP30 for n in nets))
    pool = [n for n in LISTED_NETWORKS if n not in big] if small else big
    return [n for n in pool if (LISTED_NETWORKS.get(n) or {}).get("rt_trial") and LISTED_NETWORKS[n].get("center")]


async def trial_sweep(nets: Optional[List[str]] = None) -> dict:
    for net in nets if nets is not None else trial_sweep_nets():
        try:
            r = await asyncio.wait_for(live_check(net), 240)
            _trial_sweep_last[net] = {"at": time.time(), "live": r.get("live_total", 0),
                                      "stops": len(r.get("stops") or []), "errors": (r.get("errors") or [])[:3]}
        except Exception as e:  # noqa: BLE001
            _trial_sweep_last[net] = {"at": time.time(), "live": 0, "error": f"{type(e).__name__}: {e}"[:200]}
    return _trial_sweep_last


async def trial_sweep_loop():
    await asyncio.sleep(300)  # après le démarrage (la carte se prépare d'abord)
    small_at = 0.0
    while True:
        h = datetime.now(PARIS).hour
        if 7 <= h < 21:  # la nuit, pas de bus : un flux sans minutes ne prouverait rien
            try:
                await trial_sweep()
                # les autres villes à l'essai : une fois par jour (en journée), une ville après l'autre
                if time.time() - small_at > 20 * 3600 and 9 <= h < 18:
                    small_at = time.time()
                    await trial_sweep(trial_sweep_nets(small=True))
            except Exception as e:  # noqa: BLE001
                logger.info("trial_sweep: %s", e)
        await asyncio.sleep(TRIAL_SWEEP_EVERY if 7 <= h < 21 else 3600)


@api_router.get("/realtime/trial-sweep", include_in_schema=False)
async def trial_sweep_state():
    """Diagnostic (rien de secret) : le dernier passage de la sonde sur les grandes villes à l'essai."""
    return {"nets": trial_sweep_nets(), "small": trial_sweep_nets(small=True), "last": _trial_sweep_last}


@api_router.get("/realtime/coverage")
async def realtime_coverage():
    """10.0 · Réglages › À propos › Temps réel : les 30 plus grandes villes de France et, pour chacune, des minutes en
    direct (« live »), bientôt (« soon » : clé à créer, flux à l'essai ou en panne) ou des horaires prévus
    (« scheduled »). La sonde relit les flux en arrière-plan (toutes les 15 min au plus) : la page suivante est à jour.
    Ne dit jamais la valeur d'une clé, seulement si elle est présente."""
    await rt_probe_load()
    t = _rt_probe_task["task"]
    if t is None or t.done():
        _rt_probe_task["task"] = asyncio.create_task(realtime.probe_all(LISTED_NETWORKS))
    # la clé PRIM est là, mais PRIM la refuse en ce moment : l'Île-de-France n'est pas comptée en direct
    refused = _prim_last["ok"] is False and _prim_last["status"] in (401, 403)
    return realtime.coverage(LISTED_NETWORKS, down=["idf"] if refused else [])


@api_router.get("/coverage/france")
async def coverage_france():
    """10.0 · Réglages › À propos › Couverture : par région, la part des habitants dont la commune a un arrêt (horaires)
    et un arrêt d'un réseau aux minutes en direct, d'après le calcul de la semaine (tools/build_france.py)."""
    f = ROOT_DIR / "data" / "coverage_france.json"
    if not f.exists():
        raise HTTPException(503, "Couverture pas encore calculée")
    hit = cache_get("coverage:france")
    if hit is None:
        hit = json.loads(f.read_text(encoding="utf-8"))
        for r in hit.get("regions") or []:
            r.pop("served_pop", None)
            r.pop("live_pop", None)
        hit["networks_loaded"] = sum(1 for m in NETWORKS.values() if m.get("provider") == "gtfs") + 1  # + l'Île-de-France
        cache_set("coverage:france", hit, 3600)
    return hit


SKETCH_HEADERS = ("logic.h", "widgets_minimal.h", "clock_alarm.h", "art_1900b.h")  # pour mémoire ; voir sketch_source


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


@api_router.get("/esp32/firmware.bin")
async def esp32_firmware():
    """Programme compilé par GitHub (Actions › Programme de l'objet), téléchargé par l'objet pour se mettre à jour."""
    path = FIRMWARE_DIR / "firmware.bin"
    if not path.exists():
        raise HTTPException(404, "No firmware built yet")
    return FileResponse(str(path), media_type="application/octet-stream")


# ---------------------------------------------------------------- 9/12 : installer le programme depuis le navigateur
# L'appli (L'objet › Installer le programme) envoie le lien de cette page à l'ordinateur. Chrome ou Edge y écrivent le
# programme compilé par GitHub dans l'objet, par le câble (ESP Web Tools, Web Serial). Le code d'appairage se tape
# ensuite dans le portail Wi-Fi « OptiGo » ; l'adresse du serveur est dans le programme (public_api.h).
INSTALL_PARTS = (("bootloader", 0x1000), ("partitions", 0x8000), ("boot_app0", 0xE000), ("firmware", 0x10000))


def install_manifest(version: Optional[int], have: set) -> Optional[dict]:
    """Le manifeste d'ESP Web Tools, ou None si une des quatre parties manque encore (pas encore compilée)."""
    if any(name not in have for name, _ in INSTALL_PARTS):
        return None
    return {"name": "OptiGo", "version": str(version or ""), "new_install_prompt_erase": True,
            "builds": [{"chipFamily": "ESP32", "parts": [{"path": f"/api/esp32/install/{n}.bin", "offset": off} for n, off in INSTALL_PARTS]}]}


@api_router.get("/esp32/install/manifest.json")
async def esp32_install_manifest():
    have = {n for n, _ in INSTALL_PARTS if (FIRMWARE_DIR / f"{n}.bin").is_file()}
    m = install_manifest(firmware_latest(), have)
    if not m:
        raise HTTPException(404, "Not built yet")
    return JSONResponse(m, headers={"Cache-Control": "no-store"})


@api_router.get("/esp32/install/{part}.bin")
async def esp32_install_part(part: str):
    if part not in {n for n, _ in INSTALL_PARTS} or not (FIRMWARE_DIR / f"{part}.bin").is_file():
        raise HTTPException(404, "No such part")
    return FileResponse(str(FIRMWARE_DIR / f"{part}.bin"), media_type="application/octet-stream")


def installer_page(code: str) -> str:
    code = re.sub(r"[^A-Z0-9]", "", (code or "").upper())[:6]
    step_code = (f'Choisis ton Wi‑Fi et tape ton code : <b class=code>{code}</b>' if code
                 else "Choisis ton Wi‑Fi et tape le code affiché dans l’appli (L’objet › Installer le programme).")
    return f"""<!doctype html><html lang=fr><head><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1">
<title>Installer le programme · OptiGo</title>
<script type=module src="https://unpkg.com/esp-web-tools@10/dist/web/install-button.js?module"></script>
<style>body{{font-family:-apple-system,system-ui,"Segoe UI",sans-serif;background:#F2F2F7;color:#1C1C1E;margin:0}}
main{{max-width:560px;margin:0 auto;padding:40px 20px}}h1{{font-size:32px;margin:0 0 6px;letter-spacing:-.5px}}
.sub{{color:#6C6C70;margin:0 0 22px;line-height:1.4}}.card{{background:#fff;border-radius:22px;overflow:hidden}}
.st{{display:flex;gap:14px;padding:16px;border-top:.5px solid #E5E5EA}}.st:first-child{{border-top:none}}
.n{{flex:none;width:28px;height:28px;border-radius:14px;background:#0A84FF;color:#fff;font-weight:700;display:flex;align-items:center;justify-content:center}}
.t{{font-weight:600}}.d{{color:#6C6C70;font-size:15px;margin-top:3px;line-height:1.4}}
button{{margin-top:12px;height:50px;padding:0 26px;border:0;border-radius:25px;background:#0A84FF;color:#fff;font:600 17px -apple-system,system-ui,sans-serif;cursor:pointer}}
.code{{font-family:ui-monospace,Menlo,monospace;letter-spacing:2px;background:#F2F2F7;border-radius:8px;padding:2px 8px}}
.warn{{color:#C46A00;font-size:15px;margin-top:10px}}</style></head><body><main>
<h1>Installer le programme</h1><p class=sub>Branche l’objet à cet ordinateur avec le câble USB‑C, puis suis les étapes.</p>
<div class=card>
<div class=st><span class=n>1</span><div><div class=t>Branche l’objet</div><div class=d>Directement sur l’ordinateur, sans hub.</div></div></div>
<div class=st><span class=n>2</span><div><div class=t>Installe le programme</div><div class=d>Choisis le port de l’objet quand Chrome le demande. Une minute environ.</div>
<esp-web-install-button manifest="/api/esp32/install/manifest.json"><button slot=activate>Installer</button>
<div slot=unsupported class=warn>Ce navigateur ne sait pas parler à l’objet : ouvre cette page dans Chrome ou Edge, sur un ordinateur.</div>
<div slot=not-allowed class=warn>Cette page doit être ouverte en https.</div></esp-web-install-button></div></div>
<div class=st><span class=n>3</span><div><div class=t>Rejoins le Wi‑Fi « OptiGo » avec ton téléphone</div><div class=d>{step_code}</div></div></div>
</div></main></body></html>"""


@api_router.get("/installer")
async def installer(code: str = ""):
    return HTMLResponse(installer_page(code))


# ---------------------------------------------------------------- photo de la semaine, dessin du téléphone
# L'image est convertie ici en 1 bit (noir ou blanc, tramage de Floyd-Steinberg) : 800 × 480 points = 48 000 octets,
# 1 = encre, 8 points par octet, poids fort à gauche (comme drawBitmap de l'objet). Un aperçu PNG pour l'appli.
PIC_W, PIC_H = 800, 480


class PhotoIn(BaseModel):
    image: str = Field(min_length=100, max_length=9_000_000)  # JPEG ou PNG en base64
    when: Optional[Literal["night", "weekend", "always", "pause", "range"]] = None


class WeekPhotosIn(BaseModel):
    images: List[str] = Field(min_length=1, max_length=8)  # JPEG ou PNG en base64, une par semaine
    when: Optional[Literal["night", "weekend", "always", "pause", "range"]] = None

    @field_validator("images")
    @classmethod
    def _sizes(cls, v):
        if any(len(x) < 100 or len(x) > 9_000_000 for x in v):
            raise ValueError("image size")
        return v


class Stroke(BaseModel):
    points: List[int] = Field(min_length=2, max_length=4000)  # x0, y0, x1, y1… de 0 à 1000 (x) et 0 à 600 (y)
    width: int = Field(default=2, ge=1, le=4)


class DrawText(BaseModel):
    t: str = Field(min_length=1, max_length=40)
    x: int = Field(ge=0, le=1000)  # coin haut gauche, mêmes coordonnées que les traits (0–1000 × 0–600)
    y: int = Field(ge=0, le=600)
    size: int = Field(default=2, ge=1, le=4)


class DrawingIn(BaseModel):
    strokes: List[Stroke] = Field(default_factory=list, max_length=300)
    minutes: int = Field(default=120, ge=5, le=1440)
    texts: List[DrawText] = Field(default_factory=list, max_length=12)  # mots écrits au clavier, placés du doigt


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
    img = ImageOps.fit(img, (PIC_W, PIC_H), Image.LANCZOS)
    img = ImageOps.autocontrast(img, cutoff=2)
    img = ImageEnhance.Contrast(img).enhance(1.25)
    noise = Image.effect_noise((PIC_W, PIC_H), 22)  # gaussien, centré sur 128
    img = ImageChops.add(img, noise, scale=1.0, offset=-128)
    return _ink(img)


def photo_bits(data: bytes) -> tuple[bytes, bytes]:
    import io
    from PIL import Image, ImageEnhance, ImageOps
    img = Image.open(io.BytesIO(data))
    img = ImageOps.exif_transpose(img).convert("L")
    img = ImageOps.fit(img, (PIC_W, PIC_H), Image.LANCZOS)
    img = ImageOps.autocontrast(img, cutoff=1)
    img = ImageEnhance.Contrast(img).enhance(1.15)  # l'encre aime le contraste
    return _ink(img)


def _draw_font(px: int):
    from PIL import ImageFont
    for path in ("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", "DejaVuSans-Bold.ttf"):
        try:
            return ImageFont.truetype(path, px)
        except Exception:  # noqa: BLE001
            _quiet()  # V14 (STAB-01) : comptée, plus avalée sans trace
            pass
    try:
        return ImageFont.load_default(size=px)  # Pillow ≥ 10.1 : police vectorielle intégrée
    except TypeError:
        return ImageFont.load_default()


def drawing_bits(strokes: List[Stroke], texts: Optional[List["DrawText"]] = None) -> tuple[bytes, bytes]:
    from PIL import Image, ImageDraw
    img = Image.new("L", (PIC_W, PIC_H), 255)
    d = ImageDraw.Draw(img)
    k = PIC_W / 1000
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
        d.text((tx.x * k, tx.y * k), tx.t, fill=0, font=_draw_font(px))
    return _ink(img)


async def save_picture(dev: Device, kind: str, bits: bytes, png: bytes) -> int:
    v = int(time.time())
    await db.pictures.update_one({"device_id": dev.device_id, "kind": kind},
                                 {"$set": {"device_id": dev.device_id, "kind": kind, "bits": bits, "png": png, "v": v}}, upsert=True)
    return v


def picture_now(dev: Device, p: "Profile", now: datetime, tz) -> Optional[dict]:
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
            or (dev.photo_when == "night" and in_quiet(local, p.quiet_start, p.quiet_end))
            or (dev.photo_when == "range" and in_quiet(local, dev.photo_start, dev.photo_end))
            or (dev.photo_when == "pause" and paused))
    if not show:
        return None
    if ink:  # une photo par semaine, à tour de rôle ; « v » change avec elle (l'objet la retélécharge une fois)
        i = local.isocalendar().week % min(dev.week_photos, 8)
        return {"kind": "photo", "v": dev.week_photos_v + i, "path": f"/esp32/picture/{dev.device_id}/week{i}", "pause": paused, "clock": True}
    # « pause » : l'objet montre la photo pendant la pause (au lieu de l'écran blanc)
    return {"kind": "photo", "v": dev.photo_version, "path": f"/esp32/picture/{dev.device_id}/photo", "pause": paused,
            "clock": bool(dev.labo_ink)}


class NowPlayingIn(BaseModel):
    title: str = Field(min_length=1, max_length=120)
    artist: str = Field(default="", max_length=120)
    app: str = Field(default="", max_length=40)


def music_text(np: dict) -> str:
    """« Titre · Artiste » en Latin-1 (les polices de l'objet), 80 caractères au plus."""
    t = clean_alert_text(f"{np.get('title', '')}{' · ' + np['artist'] if np.get('artist') else ''}")
    t = t.translate({0x2013: "-", 0x2014: "-", 0x2019: "'", 0x2018: "'", 0x201C: '"', 0x201D: '"', 0x2026: "..."})
    return "".join(ch if ord(ch) < 256 else "?" for ch in t)[:80]


def music_now(dev: Device, now: datetime) -> Optional[dict]:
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
    return {"text": music_text(np), "app": np.get("app", ""), "until": int(until.timestamp())}


async def music_refresh(dev: Device, force: bool = False) -> None:
    """V10 : relit le morceau en cours chez Spotify ou Last.fm (au plus toutes les 20 s) ; un nouveau morceau remet le
    bandeau « En écoute » à zéro. Ne renvoie rien (sert aussi dans une expression : « (await …) or music_now(…) »)."""
    if not dev.music_band or not ((dev.spotify or {}).get("refresh") or dev.lastfm_user):
        return None
    try:
        got = await music.current(dev.device_id, (dev.spotify or {}).get("refresh", ""), dev.lastfm_user, force)
    except Exception as e:
        logger.warning("En écoute : %s", e)
        return None
    if got and not music.same(dev.now_playing, got):
        dev.now_playing = {**got, "at": datetime.now(PARIS).isoformat()}
        await db.devices.update_one({"_id": ObjectId(dev.id)}, {"$set": {"now_playing": dev.now_playing}})
    return None


_spotify_states: dict = {}  # état OAuth -> (appareil, expiration)


def back_page(title: str, text: str, ok: bool, back: str) -> Response:
    """Page de retour (Spotify) : même allure que celle de Google, puis retour dans l'appli."""
    return google_page(title, text, ok, back=back + ("?linked=1" if ok else ""))


@api_router.get("/devices/{device_id}/music")
async def music_status(device_id: str, request: Request = None, x_pin: Optional[str] = Header(default=None)):
    """Ce qui est relié pour « En écoute », et le dernier morceau lu."""
    dev = await load_device(device_id, request)
    check_pin(dev, x_pin)
    await music_refresh(dev, force=True)
    return {"spotify": {"ready": music.spotify_ready(), "linked": bool((dev.spotify or {}).get("refresh")), "name": (dev.spotify or {}).get("name", "")},
            "lastfm": {"ready": music.lastfm_ready(), "user": dev.lastfm_user},
            "now_playing": dev.now_playing}


@api_router.post("/devices/{device_id}/spotify/link")
async def spotify_link(device_id: str, request: Request = None, x_pin: Optional[str] = Header(default=None)):
    dev = await load_device(device_id, request)
    check_pin(dev, x_pin)
    if not music.spotify_ready():
        raise HTTPException(503, "Spotify n'est pas encore branché sur le serveur (SPOTIFY_CLIENT_ID et SPOTIFY_CLIENT_SECRET)")
    state = secrets.token_urlsafe(24)
    now = time.time()
    for k in [k for k, v in _spotify_states.items() if v[1] < now]:
        _spotify_states.pop(k, None)
    _spotify_states[state] = (dev.device_id, now + 900)
    from urllib.parse import urlencode
    q = urlencode({"client_id": os.environ["SPOTIFY_CLIENT_ID"], "response_type": "code", "scope": music.SPOTIFY_SCOPE,
                   "redirect_uri": f"{public_url(request)}/api/spotify/callback", "state": state, "show_dialog": "true"})
    return {"url": f"{music.SPOTIFY_AUTH}?{q}"}


@api_router.get("/spotify/callback")
async def spotify_callback(request: Request, code: str = "", state: str = "", error: str = ""):
    back = "frontend://reglages/notifs"
    entry = _spotify_states.pop(state, None)
    if error or not code or not entry or entry[1] < time.time():
        return back_page("Pas relié", "Spotify n'a pas donné son accord, ou le lien a expiré. Recommencez depuis l'appli.", False, back)
    got = await music.spotify_exchange(code, f"{public_url(request)}/api/spotify/callback")
    if not got or not got.get("refresh"):
        # Spotify refuse aussi un compte qui n'est pas dans la liste de l'appli (5 personnes au plus, ajoutées à la main)
        return back_page("Pas relié", "Spotify a refusé. Votre compte doit d'abord être ajouté dans l'appli Spotify d'OptiGo (5 personnes au plus).", False, back)
    dev = await load_device(entry[0])
    music.remember_access(dev.device_id, got["access"], got["expires"])
    await db.devices.update_one({"_id": ObjectId(dev.id)}, {"$set": {"spotify": {"refresh": got["refresh"], "name": got["name"], "at": time.time()}, "music_band": True}})
    return back_page("Spotify est relié", "Le morceau que vous écoutez s'affiche un instant en bas de l'écran.", True, back)


@api_router.delete("/devices/{device_id}/spotify")
async def spotify_unlink(device_id: str, request: Request = None, x_pin: Optional[str] = Header(default=None)):
    dev = await load_device(device_id, request)
    check_pin(dev, x_pin)
    music.forget(dev.device_id)
    await db.devices.update_one({"_id": ObjectId(dev.id)}, {"$set": {"spotify": None}})
    return {"ok": True}


class LastfmIn(BaseModel):
    user: str = Field(default="", max_length=40)


@api_router.put("/devices/{device_id}/lastfm")
async def lastfm_set(device_id: str, body: LastfmIn, request: Request = None, x_pin: Optional[str] = Header(default=None)):
    """Le pseudo Last.fm (vide : délier). Vérifié chez Last.fm."""
    dev = await load_device(device_id, request)
    check_pin(dev, x_pin)
    user = body.user.strip()
    if user:
        if not music.lastfm_ready():
            raise HTTPException(503, "Last.fm n'est pas encore branché sur le serveur (LASTFM_API_KEY)")
        if not re.fullmatch(r"[A-Za-z0-9_.-]{2,40}", user):
            raise HTTPException(400, "Ce pseudo n'existe pas sur Last.fm")
        name = await music.lastfm_check(user)
        if not name:
            raise HTTPException(404, "Ce pseudo n'existe pas sur Last.fm")
        user = name
    music.forget(dev.device_id)
    await db.devices.update_one({"_id": ObjectId(dev.id)}, {"$set": {"lastfm_user": user, **({"music_band": True} if user else {})}})
    return {"ok": True, "user": user}


@api_router.put("/devices/{device_id}/now_playing")
async def now_playing(device_id: str, body: NowPlayingIn, request: Request = None, x_pin: Optional[str] = Header(default=None)):
    """Le téléphone signale un nouveau morceau (Spotify, Deezer, Apple Music… : toute appli de musique d'Android)."""
    dev = await load_device(device_id, request)
    check_pin(dev, x_pin)
    np = {"title": body.title.strip(), "artist": body.artist.strip(), "app": body.app.strip(), "at": datetime.now(PARIS).isoformat()}
    await db.devices.update_one({"_id": ObjectId(dev.id)}, {"$set": {"now_playing": np}})
    return {"ok": True, "shown": dev.music_band}


class MailIn(BaseModel):
    key: str = Field(min_length=1, max_length=120)
    sender: str = Field(default="", max_length=200)
    subject: str = Field(default="", max_length=400)
    app: str = Field(default="", max_length=60)


MAIL_DAYS = 3  # un mail non lu plus vieux que ça ne s'affiche plus
SCREEN_CHARS = {"’": "'", "‘": "'", "“": '"', "”": '"', "–": "-", "—": "-", "→": "->", "⇒": "->", "…": "...", "€": "EUR", "\u00a0": " "}


def screen_text(s: str) -> str:
    """Texte venu d'ailleurs (mails) pour l'écran : les caractères que ses polices n'ont pas sont remplacés ou ôtés
    (émojis, flèches, guillemets courbes)."""
    s = unicodedata.normalize("NFC", s or "")
    out = "".join(SCREEN_CHARS.get(c, c if ord(c) <= 0xFF and (c.isprintable() or c == " ") else "") for c in s)
    return re.sub(r"\s+", " ", out).strip()


def mail_clean(items: List[MailItem], now: float) -> List[MailItem]:
    return [m for m in items if now - m.at < MAIL_DAYS * 86400][-20:]


@api_router.post("/devices/{device_id}/mail")
async def mail_add(device_id: str, body: MailIn, request: Request = None, x_pin: Optional[str] = Header(default=None)):
    """Un mail arrive sur le téléphone (notification de Gmail, Outlook…) : son expéditeur et son objet, pour l'écran."""
    dev = await load_device(device_id, request)
    check_pin(dev, x_pin)
    now = time.time()
    item = MailItem(key=body.key, sender=screen_text(body.sender)[:60], subject=screen_text(body.subject)[:120], app=body.app.strip()[:40], at=now)
    items = mail_clean([m for m in dev.mail if m.key != body.key], now) + [item]
    await db.devices.update_one({"_id": ObjectId(dev.id)}, {"$set": {"mail": [m.model_dump() for m in items], "mail_on": True}})
    return {"ok": True, "unread": len(items)}


@api_router.delete("/devices/{device_id}/mail/{key:path}")
async def mail_read(device_id: str, key: str, request: Request = None, x_pin: Optional[str] = Header(default=None)):
    """Le mail a été lu ou sa notification effacée : il quitte l'écran."""
    dev = await load_device(device_id, request)
    check_pin(dev, x_pin)
    items = mail_clean([m for m in dev.mail if m.key != key], time.time())
    await db.devices.update_one({"_id": ObjectId(dev.id)}, {"$set": {"mail": [m.model_dump() for m in items]}})
    return {"ok": True, "unread": len(items)}


@api_router.delete("/devices/{device_id}/mail")
async def mail_clear(device_id: str, request: Request = None, x_pin: Optional[str] = Header(default=None)):
    dev = await load_device(device_id, request)
    check_pin(dev, x_pin)
    await db.devices.update_one({"_id": ObjectId(dev.id)}, {"$set": {"mail": []}})
    return {"ok": True, "unread": 0}


# ---------------------------------------------------------------- Google Tasks (6.0)
# Le serveur relie le compte Google (OAuth « application Web ») : GOOGLE_CLIENT_ID et GOOGLE_CLIENT_SECRET dans Render,
# adresse de retour autorisée : <PUBLIC_URL>/api/google/callback. L'appli ouvre la page de Google ; au retour, le serveur
# garde le jeton (jamais envoyé à l'appli) et lit la liste choisie pour la case « À faire » (lecture seule).
GOOGLE_SCOPE = "https://www.googleapis.com/auth/tasks.readonly openid email"
GMAIL_SCOPE = "https://www.googleapis.com/auth/gmail.readonly"
GMAIL_API = "https://gmail.googleapis.com/gmail/v1/users/me"
_gmail_cache: dict = {}  # appareil -> (heure, mails)
GOOGLE_AUTH = "https://accounts.google.com/o/oauth2/v2/auth"
GOOGLE_TOKEN = "https://oauth2.googleapis.com/token"
GOOGLE_TASKS = "https://tasks.googleapis.com/tasks/v1"
_google_states: dict = {}   # état OAuth -> (appareil, expiration)
_google_access: dict = {}   # appareil -> (jeton d'accès, expiration)
_google_cache: dict = {}    # (appareil, liste) -> (heure, tâches)


def google_ready() -> bool:
    return bool(os.environ.get("GOOGLE_CLIENT_ID") and os.environ.get("GOOGLE_CLIENT_SECRET"))


def public_url(request: Optional[Request]) -> str:
    env = os.environ.get("PUBLIC_URL", "").rstrip("/")
    if env:
        return env
    if request is not None:
        proto = request.headers.get("x-forwarded-proto") or request.url.scheme
        return f"{proto}://{request.headers.get('host') or request.url.netloc}"
    return "https://optigoing.fr"


async def google_access_token(device_id: str, refresh: str) -> Optional[str]:
    tok = _google_access.get(device_id)
    if tok and tok[1] > time.time() + 60:
        return tok[0]
    try:
        async with httpx.AsyncClient(timeout=10) as c:
            r = await c.post(GOOGLE_TOKEN, data={"client_id": os.environ.get("GOOGLE_CLIENT_ID", ""), "client_secret": os.environ.get("GOOGLE_CLIENT_SECRET", ""),
                                                 "refresh_token": refresh, "grant_type": "refresh_token"})
        if r.status_code != 200:
            logger.warning("Google : jeton refusé (%s)", r.status_code)
            return None
        j = r.json()
        _google_access[device_id] = (j["access_token"], time.time() + int(j.get("expires_in", 3600)))
        return j["access_token"]
    except Exception as e:
        logger.warning("Google : jeton injoignable (%s)", e)
        return None


async def google_get(device_id: str, refresh: str, path: str, params: Optional[dict] = None) -> Optional[dict]:
    tok = await google_access_token(device_id, refresh)
    if not tok:
        return None
    try:
        async with httpx.AsyncClient(timeout=10) as c:
            r = await c.get(f"{GOOGLE_TASKS}{path}", params=params or {}, headers={"Authorization": f"Bearer {tok}"})
        return r.json() if r.status_code == 200 else None
    except Exception:
        _quiet()  # V14 (STAB-01) : comptée, plus avalée sans trace
        return None


async def google_tasks(refresh: Optional[str], device_id: Optional[str], list_id: str) -> Optional[List[dict]]:
    """Les tâches à faire d'une liste Google (5 min de cache) ; None si non relié ou injoignable."""
    if not refresh or not device_id:
        return None
    key = (device_id, list_id)
    hit = _google_cache.get(key)
    if hit and time.time() - hit[0] < 300:
        return hit[1]
    j = await google_get(device_id, refresh, f"/lists/{list_id}/tasks", {"showCompleted": "false", "showHidden": "false", "maxResults": "40"})
    if j is None:
        return hit[1] if hit else None
    items = [{"title": t.get("title", "").strip(), "due": t.get("due")} for t in j.get("items", []) if t.get("title", "").strip() and not t.get("parent")]
    # d'abord ce qui a une date (la plus proche), puis le reste dans l'ordre de la liste
    items.sort(key=lambda t: (t["due"] is None, t["due"] or ""))
    _google_cache[key] = (time.time(), items)
    return items


async def gmail_unread(device_id: str, refresh: str) -> Optional[List[dict]]:
    """Les mails non lus de la boîte principale (Gmail, lecture seule) : expéditeur, objet, heure. Deux minutes de cache."""
    hit = _gmail_cache.get(device_id)
    if hit and time.time() - hit[0] < 120:
        return hit[1]
    tok = await google_access_token(device_id, refresh)
    if not tok:
        return hit[1] if hit else None
    H = {"Authorization": f"Bearer {tok}"}
    try:
        async with httpx.AsyncClient(timeout=10) as c:
            r = await c.get(f"{GMAIL_API}/messages", params={"q": "is:unread in:inbox category:primary", "maxResults": "8"}, headers=H)
            if r.status_code != 200:
                return hit[1] if hit else None
            ids = [m["id"] for m in r.json().get("messages", [])]
            metas = await asyncio.gather(*[c.get(f"{GMAIL_API}/messages/{i}", params=[("format", "metadata"), ("metadataHeaders", "From"), ("metadataHeaders", "Subject")], headers=H) for i in ids])
    except Exception:
        _quiet()  # V14 (STAB-01) : comptée, plus avalée sans trace
        return hit[1] if hit else None
    out = []
    for m in metas:
        if m.status_code != 200:
            continue
        j = m.json()
        hd = {h["name"].lower(): h["value"] for h in (j.get("payload") or {}).get("headers", [])}
        sender = re.sub(r"\s*<[^>]*>\s*$", "", hd.get("from", "")).strip().strip('"') or hd.get("from", "")
        out.append({"key": j.get("id", ""), "sender": screen_text(sender)[:60], "subject": screen_text(hd.get("subject", ""))[:120], "app": "Gmail",
                    "at": int(j.get("internalDate", "0")) / 1000})
    _gmail_cache[device_id] = (time.time(), out)
    return out


@api_router.post("/devices/{device_id}/google/link")
async def google_link(device_id: str, what: str = "tasks", request: Request = None, x_pin: Optional[str] = Header(default=None)):
    """Ouvre le lien avec Google Tasks : l'adresse de la page de Google, à ouvrir dans le navigateur du téléphone."""
    dev = await load_device(device_id, request)
    check_pin(dev, x_pin)
    if not google_ready():
        raise HTTPException(503, "Google Tasks n'est pas configuré sur le serveur (GOOGLE_CLIENT_ID et GOOGLE_CLIENT_SECRET dans Render)")
    state = secrets.token_urlsafe(24)
    now = time.time()
    for k in [k for k, v in _google_states.items() if v[1] < now]:
        _google_states.pop(k, None)
    _google_states[state] = (dev.device_id, now + 900, "gmail" if what == "gmail" else "tasks")
    from urllib.parse import urlencode
    q = urlencode({"client_id": os.environ["GOOGLE_CLIENT_ID"], "redirect_uri": f"{public_url(request)}/api/google/callback", "response_type": "code",
                   "scope": GOOGLE_SCOPE + (" " + GMAIL_SCOPE if what == "gmail" or (dev.google and dev.google.gmail) else ""),
                   "access_type": "offline", "prompt": "consent", "include_granted_scopes": "true", "state": state})
    return {"url": f"{GOOGLE_AUTH}?{q}"}


def google_page(title: str, text: str, ok: bool, what: str = "tasks", back: str = "") -> Response:
    back = back or ("frontend://reglages/mails" if what == "gmail" else "frontend://reglages/taches") + ("?linked=1" if ok else "")
    html = f"""<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>OptiGo</title><style>body{{font-family:-apple-system,system-ui,sans-serif;background:#F2F2F7;margin:0;display:flex;min-height:100vh;align-items:center;justify-content:center}}
.c{{background:#fff;border-radius:22px;padding:32px 24px;max-width:340px;text-align:center;margin:16px}}h1{{font-size:24px;margin:12px 0 8px}}p{{color:#6b6b70;line-height:1.45}}
a{{display:block;margin-top:22px;background:#0A84FF;color:#fff;text-decoration:none;font-weight:600;padding:14px;border-radius:26px}}</style></head>
<body><div class="c"><div style="font-size:44px">{'✓' if ok else '!'}</div><h1>{title}</h1><p>{text}</p><a href="{back}">Revenir dans l'appli</a></div>
<script>setTimeout(function(){{location.href="{back}"}},600)</script></body></html>"""
    return Response(content=html, media_type="text/html; charset=utf-8")


@api_router.get("/google/callback")
async def google_callback(request: Request, code: str = "", state: str = "", error: str = ""):
    """Retour de Google : on échange le code contre un jeton, on lit les listes, puis on renvoie vers l'appli."""
    entry = _google_states.pop(state, None)
    if error or not code or not entry or entry[1] < time.time():
        return google_page("Pas relié", "Google n'a pas donné son accord, ou le lien a expiré. Recommencez depuis l'appli.", False)
    device_id = entry[0]
    what = entry[2] if len(entry) > 2 else "tasks"
    if what == "mailer":
        return await mailer_callback(request, code)
    try:
        async with httpx.AsyncClient(timeout=12) as c:
            r = await c.post(GOOGLE_TOKEN, data={"code": code, "client_id": os.environ.get("GOOGLE_CLIENT_ID", ""), "client_secret": os.environ.get("GOOGLE_CLIENT_SECRET", ""),
                                                 "redirect_uri": f"{public_url(request)}/api/google/callback", "grant_type": "authorization_code"})
        j = r.json()
    except Exception:
        _quiet()  # V14 (STAB-01) : comptée, plus avalée sans trace
        return google_page("Pas relié", "Google ne répond pas. Réessayez dans un instant.", False)
    refresh = j.get("refresh_token")
    if r.status_code != 200 or not refresh:
        return google_page("Pas relié", "Google a refusé le lien. Réessayez depuis l'appli.", False)
    _google_access[device_id] = (j.get("access_token", ""), time.time() + int(j.get("expires_in", 3600)))
    email = ""
    try:  # l'adresse du compte, pour l'afficher (dans le jeton d'identité, sans autre appel)
        payload = j.get("id_token", "").split(".")[1]
        email = json.loads(base64.urlsafe_b64decode(payload + "=" * (-len(payload) % 4))).get("email", "")
    except Exception:
        _quiet()  # V14 (STAB-01) : comptée, plus avalée sans trace
        pass
    lists = await google_get(device_id, refresh, "/users/@me/lists", {"maxResults": "50"})
    ls = [{"id": x["id"], "title": x.get("title", "")} for x in (lists or {}).get("items", [])]
    dev = await load_device(device_id)
    before = dev.model_dump()
    gmail = GMAIL_SCOPE in (j.get("scope") or "")
    dev.google = GoogleLink(refresh_token=refresh, email=email[:120], lists=ls[:50], at=time.time(), gmail=gmail)
    if gmail:
        dev.mail_on = True
    await save_diff(dev, before)
    _gmail_cache.pop(device_id, None)
    if what == "gmail":
        if not gmail:
            return google_page("Gmail pas relié", "Cochez « Lire vos e-mails » sur la page de Google pour que l'écran les voie.", False, what)
        return google_page("Gmail est relié", "Vos mails non lus s'affichent sur l'écran, dans la case Mails.", True, what)
    return google_page("Google Tasks est relié", "Choisissez la liste à afficher dans la case « À faire ».", True)


@api_router.get("/devices/{device_id}/google")
async def google_status(device_id: str, request: Request = None, x_pin: Optional[str] = Header(default=None)):
    """État du lien, et les listes (relues à chaque fois : une liste créée depuis apparaît)."""
    dev = await load_device(device_id, request)
    check_pin(dev, x_pin)
    if not dev.google or not dev.google.refresh_token:
        return {"linked": False, "ready": google_ready()}
    lists = await google_get(dev.device_id, dev.google.refresh_token, "/users/@me/lists", {"maxResults": "50"})
    if lists is not None:
        ls = [{"id": x["id"], "title": x.get("title", "")} for x in lists.get("items", [])]
        if ls != dev.google.lists:
            await db.devices.update_one({"_id": ObjectId(dev.id)}, {"$set": {"google.lists": ls}})
            dev.google.lists = ls
    return {"linked": True, "ready": google_ready(), "email": dev.google.email, "lists": dev.google.lists, "reachable": lists is not None, "gmail": dev.google.gmail}


@api_router.get("/devices/{device_id}/google/tasks")
async def google_tasks_list(device_id: str, list: str = "@default", request: Request = None, x_pin: Optional[str] = Header(default=None)):
    dev = await load_device(device_id, request)
    check_pin(dev, x_pin)
    got = await google_tasks(dev.google.refresh_token if dev.google else None, dev.device_id, list)
    return {"tasks": got or [], "ok": got is not None}


@api_router.get("/devices/{device_id}/google/gmail")
async def gmail_list(device_id: str, request: Request = None, x_pin: Optional[str] = Header(default=None)):
    """Les mails non lus de Gmail, pour la page Mails de l'appli."""
    dev = await load_device(device_id, request)
    check_pin(dev, x_pin)
    if not dev.google or not dev.google.gmail:
        return {"mails": [], "ok": False}
    got = await gmail_unread(dev.device_id, dev.google.refresh_token)
    return {"mails": got or [], "ok": got is not None}


@api_router.delete("/devices/{device_id}/google/gmail")
async def gmail_unlink(device_id: str, request: Request = None, x_pin: Optional[str] = Header(default=None)):
    """Ne plus lire Gmail (Google Tasks reste relié)."""
    dev = await load_device(device_id, request)
    check_pin(dev, x_pin)
    _gmail_cache.pop(dev.device_id, None)
    if dev.google:
        await db.devices.update_one({"_id": ObjectId(dev.id)}, {"$set": {"google.gmail": False}})
    return {"ok": True}


@api_router.delete("/devices/{device_id}/google")
async def google_unlink(device_id: str, request: Request = None, x_pin: Optional[str] = Header(default=None)):
    dev = await load_device(device_id, request)
    check_pin(dev, x_pin)
    if dev.google and dev.google.refresh_token:
        try:  # on rend aussi l'accès chez Google
            async with httpx.AsyncClient(timeout=8) as c:
                await c.post("https://oauth2.googleapis.com/revoke", params={"token": dev.google.refresh_token})
        except Exception:
            _quiet()  # V14 (STAB-01) : comptée, plus avalée sans trace
            pass
    _google_access.pop(dev.device_id, None)
    for k in [k for k in _google_cache if k[0] == dev.device_id]:
        _google_cache.pop(k, None)
    await db.devices.update_one({"_id": ObjectId(dev.id)}, {"$set": {"google": None}})
    return {"ok": True}


class MessageIn(BaseModel):
    key: str = Field(min_length=1, max_length=120)
    who: str = Field(default="", max_length=200)
    sender: str = Field(default="", max_length=200)
    text: str = Field(default="", max_length=600)
    app: str = Field(default="", max_length=60)
    count: int = Field(default=1, ge=1, le=999)


MESSAGE_DAYS = 2  # une conversation non lue plus vieille que ça ne s'affiche plus


def messages_clean(items: List[MessageItem], now: float) -> List[MessageItem]:
    return [m for m in items if now - m.at < MESSAGE_DAYS * 86400][-20:]


@api_router.post("/devices/{device_id}/messages")
async def message_add(device_id: str, body: MessageIn, request: Request = None, x_pin: Optional[str] = Header(default=None)):
    """Un message arrive sur le téléphone (WhatsApp, Messages, Telegram…) : sa conversation remonte en haut de la case.
    Le texte n'est gardé que si l'on a choisi de l'afficher."""
    dev = await load_device(device_id, request)
    check_pin(dev, x_pin)
    now = time.time()
    item = MessageItem(key=body.key, who=screen_text(body.who)[:60], sender=screen_text(body.sender)[:60],
                       text=screen_text(body.text)[:120] if dev.messages_text else "", app=body.app.strip()[:40], count=body.count, at=now)
    if not item.who and not item.text:
        return {"ok": False}
    items = messages_clean([m for m in dev.messages if m.key != body.key], now) + [item]
    await db.devices.update_one({"_id": ObjectId(dev.id)}, {"$set": {"messages": [m.model_dump() for m in items], "messages_on": True}})
    return {"ok": True, "unread": sum(m.count for m in items)}


@api_router.delete("/devices/{device_id}/messages/{key:path}")
async def message_read(device_id: str, key: str, request: Request = None, x_pin: Optional[str] = Header(default=None)):
    """La conversation a été lue (sa notification a disparu) : elle quitte l'écran."""
    dev = await load_device(device_id, request)
    check_pin(dev, x_pin)
    items = messages_clean([m for m in dev.messages if m.key != key], time.time())
    await db.devices.update_one({"_id": ObjectId(dev.id)}, {"$set": {"messages": [m.model_dump() for m in items]}})
    return {"ok": True, "unread": sum(m.count for m in items)}


@api_router.delete("/devices/{device_id}/messages")
async def messages_clear(device_id: str, request: Request = None, x_pin: Optional[str] = Header(default=None)):
    dev = await load_device(device_id, request)
    check_pin(dev, x_pin)
    await db.devices.update_one({"_id": ObjectId(dev.id)}, {"$set": {"messages": []}})
    return {"ok": True, "unread": 0}


@api_router.put("/devices/{device_id}/photo")
async def put_photo(device_id: str, body: PhotoIn, request: Request = None, x_pin: Optional[str] = Header(default=None)):
    import base64
    dev = await load_device(device_id, request)
    check_pin(dev, x_pin)
    try:
        bits, png = photo_bits(base64.b64decode(body.image.split(",")[-1]))
    except Exception:
        raise HTTPException(422, "Image illisible")
    v = await save_picture(dev, "photo", bits, png)
    upd = {"photo_version": v, "photo_when": body.when or (dev.photo_when if dev.photo_when != "off" else "night")}
    await db.devices.update_one({"_id": ObjectId(dev.id)}, {"$set": upd})
    for k, val in upd.items():
        setattr(dev, k, val)
    return device_public(dev)


@api_router.delete("/devices/{device_id}/photo")
async def delete_photo(device_id: str, request: Request = None, x_pin: Optional[str] = Header(default=None)):
    dev = await load_device(device_id, request)
    check_pin(dev, x_pin)
    await db.devices.update_one({"_id": ObjectId(dev.id)}, {"$set": {"photo_version": None, "photo_when": "off"}})
    dev.photo_version, dev.photo_when = None, "off"
    return device_public(dev)


@api_router.put("/devices/{device_id}/photos/week")
async def put_week_photos(device_id: str, body: WeekPhotosIn, request: Request = None, x_pin: Optional[str] = Header(default=None)):
    """10.0 (Labo, « Le grain de l'encre ») : jusqu'à 8 photos, une par semaine, tramées avec du grain."""
    import base64
    dev = await load_device(device_id, request)
    check_pin(dev, x_pin)
    out = []
    for raw in body.images:
        try:
            out.append(grain_bits(base64.b64decode(raw.split(",")[-1])))
        except Exception:
            raise HTTPException(422, "Image illisible")
    v = int(time.time())
    for i, (bits, png) in enumerate(out):
        await save_picture(dev, f"week{i}", bits, png)
    upd = {"week_photos": len(out), "week_photos_v": v, "photo_when": body.when or (dev.photo_when if dev.photo_when != "off" else "night")}
    await db.devices.update_one({"_id": ObjectId(dev.id)}, {"$set": upd})
    for k, val in upd.items():
        setattr(dev, k, val)
    return device_public(dev)


@api_router.delete("/devices/{device_id}/photos/week")
async def delete_week_photos(device_id: str, request: Request = None, x_pin: Optional[str] = Header(default=None)):
    dev = await load_device(device_id, request)
    check_pin(dev, x_pin)
    await db.devices.update_one({"_id": ObjectId(dev.id)}, {"$set": {"week_photos": 0}})
    await db.pictures.delete_many({"device_id": dev.device_id, "kind": {"$regex": "^week"}})
    dev.week_photos = 0
    return device_public(dev)


@api_router.put("/devices/{device_id}/drawing")
async def put_drawing(device_id: str, body: DrawingIn, request: Request = None, x_pin: Optional[str] = Header(default=None)):
    dev = await load_device(device_id, request)
    check_pin(dev, x_pin)
    if not body.strokes and not body.texts:
        raise HTTPException(422, "Dessin vide")
    bits, png = drawing_bits(body.strokes, body.texts)
    v = await save_picture(dev, "drawing", bits, png)
    until = (datetime.now(PARIS) + timedelta(minutes=body.minutes)).isoformat()
    await db.devices.update_one({"_id": ObjectId(dev.id)}, {"$set": {"drawing_version": v, "drawing_until": until}})
    dev.drawing_version, dev.drawing_until = v, until
    return device_public(dev)


@api_router.delete("/devices/{device_id}/drawing")
async def delete_drawing(device_id: str, request: Request = None, x_pin: Optional[str] = Header(default=None)):
    dev = await load_device(device_id, request)
    check_pin(dev, x_pin)
    await db.devices.update_one({"_id": ObjectId(dev.id)}, {"$set": {"drawing_until": None}})
    dev.drawing_until = None
    return device_public(dev)


@api_router.get("/devices/{device_id}/picture/{kind}.png")
async def picture_png(device_id: str, kind: Literal["photo", "drawing", "week0", "week1", "week2", "week3", "week4", "week5", "week6", "week7"], request: Request = None, x_pin: Optional[str] = Header(default=None)):
    """Aperçu (tel que l'objet le dessinera) pour l'appli."""
    dev = await load_device(device_id, request)
    check_pin(dev, x_pin)
    doc = await db.pictures.find_one({"device_id": dev.device_id, "kind": kind})
    if not doc:
        raise HTTPException(404, "No picture")
    return Response(content=bytes(doc["png"]), media_type="image/png", headers={"Cache-Control": "no-cache"})


@api_router.get("/esp32/picture/{device_id}/{kind}")
async def esp32_picture(device_id: str, kind: Literal["photo", "drawing", "week0", "week1", "week2", "week3", "week4", "week5", "week6", "week7"]):
    """Image 1 bit pour l'objet (48 000 octets)."""
    doc = await db.pictures.find_one({"device_id": device_id.upper(), "kind": kind})
    if not doc:
        raise HTTPException(404, "No picture")
    return Response(content=bytes(doc["bits"]), media_type="application/octet-stream")


class SoundFileIn(BaseModel):
    name: str = Field(min_length=1, max_length=30)
    audio: str = Field(max_length=12_000_000)  # fichier audio en base64 (MP3, WAV, FLAC, OGG)


SND_RATE, SND_MAX_S = 8000, 12


def _resample(x: list, rate: int, out_rate: int = SND_RATE) -> list:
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
            frames = w.readframes(min(w.getnframes(), rate * (SND_MAX_S + 5)))
        if sw == 1:
            data = [(b - 128) * 256 for b in frames]
        elif sw == 2:
            data = array.array("h", frames).tolist()
        else:
            raise ValueError("format WAV non pris en charge")
        mono = [sum(data[i:i + ch]) // ch for i in range(0, len(data) - ch + 1, ch)]
        samples = _resample(mono, rate)
    else:
        import miniaudio
        dec = miniaudio.decode(raw, output_format=miniaudio.SampleFormat.SIGNED16, nchannels=1, sample_rate=SND_RATE)
        samples = dec.samples.tolist()
    peak0 = max((abs(v) for v in samples), default=0)
    start = next((i for i, v in enumerate(samples) if abs(v) > peak0 * 0.05), 0)
    samples = samples[start:start + SND_RATE * SND_MAX_S]
    if len(samples) < SND_RATE // 4:
        raise ValueError("son trop court")
    peak = max(abs(v) for v in samples) or 1
    return bytes(max(0, min(255, 128 + int(v * 120 / peak))) for v in samples)


@api_router.put("/devices/{device_id}/sound_file")
async def put_sound_file(device_id: str, body: SoundFileIn, x_pin: Optional[str] = Header(default=None)):
    """Son de réveil choisi sur le téléphone : converti pour le buzzer de l'objet, qui le télécharge une fois."""
    dev = await load_device(device_id)
    check_pin(dev, x_pin)
    try:
        pcm = sound_pcm(base64.b64decode(body.audio.split(",")[-1]))
    except Exception as e:  # noqa: BLE001
        logger.info("son illisible : %s", e)
        raise HTTPException(422, "Fichier audio illisible : essayez un MP3 ou un WAV")
    v = int(time.time())
    await db.sounds.update_one({"device_id": dev.device_id}, {"$set": {"pcm": pcm, "v": v}}, upsert=True)
    dev.sound_file = {"name": body.name.strip()[:30], "v": v, "seconds": round(len(pcm) / SND_RATE, 1)}
    dev.sound.ringtone = "fichier"
    await db.devices.update_one({"device_id": dev.device_id}, {"$set": {"sound_file": dev.sound_file, "sound": dev.sound.model_dump()}})
    return device_public(dev)


@api_router.delete("/devices/{device_id}/sound_file")
async def delete_sound_file(device_id: str, x_pin: Optional[str] = Header(default=None)):
    dev = await load_device(device_id)
    check_pin(dev, x_pin)
    await db.sounds.delete_one({"device_id": dev.device_id})
    if dev.sound.ringtone == "fichier":
        dev.sound.ringtone = "bips"
    upd = {"sound_file": None, "sound": dev.sound.model_dump()}
    dev.sound_file = None
    await db.devices.update_one({"device_id": dev.device_id}, {"$set": upd})
    return device_public(dev)


@api_router.get("/esp32/sound/{device_id}")
async def esp32_sound(device_id: str):
    doc = await db.sounds.find_one({"device_id": device_id.upper()})
    if not doc:
        raise HTTPException(404, "No sound")
    return Response(content=bytes(doc["pcm"]), media_type="application/octet-stream")


@api_router.get("/esp32/sketch/{device_id}")
async def esp32_sketch(device_id: str, request: Request):
    dev = await load_device(device_id)
    proto = request.headers.get("x-forwarded-proto", request.url.scheme).split(",")[0]
    host = request.headers.get("x-forwarded-host") or request.headers.get("host")
    src = sketch_source(ROOT_DIR.parent / "esp32" / "metro_display", dev.device_id, f"{proto}://{host}/api")
    return PlainTextResponse(src, headers={"Content-Disposition": 'attachment; filename="metro_display.ino"'})


@api_router.post("/layouts")
async def share_layout(body: SharedLayout):
    alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
    import secrets as _s
    for _ in range(5):
        code = "".join(_s.choice(alphabet) for _ in range(6))
        if not await db.shared_layouts.find_one({"code": code}):
            break
    await db.shared_layouts.insert_one({"code": code, "widgets": [w.model_dump() for w in body.widgets], "grid_cols": GRID_COLS,
                                        "created_at": datetime.now(timezone.utc).isoformat()})
    return {"code": code}


@api_router.get("/layouts/{code}")
async def get_layout(code: str):
    doc = await db.shared_layouts.find_one({"code": code.upper()}, {"_id": 0})
    if not doc:
        raise HTTPException(404, "Layout not found")
    return {"code": doc["code"], "widgets": migrate_widgets(doc)["widgets"], "grid_cols": GRID_COLS}


def battery_payload(dev: Device) -> dict:
    """Ce que l'objet dessine pour la batterie (forme choisie) et si l'appli doit avertir."""
    return {**battery_view(dev.battery_level), "show": battery_shown(dev.battery_display, dev.battery_level),
            "display": dev.battery_display, "style": dev.battery_style, "percent": dev.battery_percent}


# Pensées du jour (une par jour, la même pour tout le monde) et petites surprises du calendrier
QUOTES = [
    "Rien ne sert de courir, il faut partir à point.", "Le voyage est la récompense.", "Un pas après l'autre.",
    "Petit à petit, l'oiseau fait son nid.", "Aujourd'hui est un bon jour.", "Prends le temps de respirer.",
    "Chaque jour est une page blanche.", "Souris, c'est contagieux.", "Fais de ton mieux, c'est assez.",
    "Le meilleur est à venir.", "La patience est une gare où l'on attend le bonheur.", "Il n'est jamais trop tard.",
    "Une tasse de café et c'est reparti.", "Doucement, mais sûrement.", "Qui va lentement va sûrement.",
    "Ose, tout simplement.", "Le soleil revient toujours.", "Un sourire coûte moins cher que l'électricité.",
    "Ce qui compte, c'est le chemin.", "Merci d'être là.", "Bonne humeur à bord.", "Le quai est à toi.",
]
SPECIAL_DAYS = {(1, 1): "Bonne année !", (2, 14): "Joyeuse Saint-Valentin", (4, 1): "Attention aux poissons...",
                (6, 21): "Fête de la musique", (7, 14): "Bon 14 juillet !", (10, 31): "Joyeux Halloween",
                (12, 24): "Joyeux réveillon", (12, 25): "Joyeux Noël", (12, 31): "Bon réveillon !"}


def quote_of_day(day) -> str:
    return QUOTES[(day.toordinal() * 7) % len(QUOTES)]


def daily_message_now(dev: Device, now: datetime, tz) -> Optional[str]:
    m = dev.message_daily
    if not m.enabled or not m.text.strip():
        return None
    local = now.astimezone(tz)
    if local.weekday() not in m.days:
        return None
    return m.text.strip() if in_quiet(local, m.start, m.end) else None


def effective_message(dev: Device, now: datetime, tz) -> Optional[dict]:
    """Le message du téléphone, sinon le message de chaque jour s'il est l'heure."""
    left = message_left_minutes(dev.message.model_dump() if dev.message else None, now)
    if left is not None:
        return {"text": dev.message.text, "sender": dev.message.sender, "until": dev.message.until,
                "minutes_left": min(left, 1440), "forever": left > 60 * 24 * 7}
    daily = daily_message_now(dev, now, tz)
    if not daily:
        return None
    local = now.astimezone(tz)
    eh, em = map(int, dev.message_daily.end.split(":"))
    end = local.replace(hour=eh, minute=em, second=0, microsecond=0)
    if end <= local:
        end += timedelta(days=1)
    return {"text": daily, "sender": "", "daily": True, "minutes_left": max(1, int((end - local).total_seconds() // 60))}


HOME_FIRMWARE = 18  # premier programme de l'objet qui connaît l'écran Maison, les mails et les nouveaux cadrans
MESSAGES_FIRMWARE = 21  # 6.0 : la case Messages (et les cadres de l'écran Maison)
TRAIN_FIRMWARE = 22  # 7.0 : les trains (Transilien, TER) ont leur pastille ; avant, ils sont dessinés comme un RER
FACES10_FIRMWARE = 29  # 10.0 : cadrans « Épuré » et « Affiche », réglages propres à chaque cadran ; thèmes de l'écran Transport
FACES13_FIRMWARE = 44  # V13 : la famille « 1900 » (L'entrée, Le cartouche, À aiguilles) et « Mes cadrans » sur le bouton
FACES13B_FIRMWARE = 54  # 9/12 : « La plaque » et « L'indicateur »
FACES14_FIRMWARE = 61  # V14 (point 4) : les 6 nouveaux cadrans, le prochain métro sur l'horloge, °F, l'anglais
# 10.0 : thèmes de l'écran Transport ; un programme plus ancien montre le style le plus proche
THEMES10_FALLBACK = {"quai": "tableau", "magazine": "epure"}


def theme_for(style: str, firmware: int) -> str:
    """Le style de l'écran Transport que le programme de l'objet sait dessiner."""
    return THEMES10_FALLBACK.get(style, style) if firmware < FACES10_FIRMWARE else style


def legacy_modes(obj):
    """Pour un programme de l'objet d'avant la 7.0 : « train » devient « rer » partout dans ce qu'on lui envoie."""
    if isinstance(obj, dict):
        return {k: ("rer" if k == "mode" and v == "train" else legacy_modes(v)) for k, v in obj.items()}
    if isinstance(obj, list):
        return [legacy_modes(x) for x in obj]
    return obj


async def display_payload(dev: Device) -> dict:
    out = await _display_payload(dev)
    if out.get("away"):  # mode absence : l'écran montre seulement la date du retour
        out["screen_on"] = False
        if not dev.away_alarms:  # 10.0 : les réveils se taisent aussi sur l'écran Transports et Maison (avant : l'horloge seulement)
            out["alarms"] = [{**a, "enabled": False} for a in out.get("alarms") or []]
            if out.get("alarm"):
                out["alarm"] = {**out["alarm"], "enabled": False}
    if (dev.firmware_version or 0) < TRAIN_FIRMWARE:
        out = legacy_modes(out)
    if live_left(dev.device_id):
        out["live"] = live_left(dev.device_id)
    try:
        await add_easter(dev, out)
    except Exception as e:  # noqa: BLE001 — un petit secret ne doit jamais empêcher l'écran de s'afficher
        logger.warning("easter eggs: %s", e)
    return out


async def add_easter(dev: Device, out: dict) -> None:
    """10.0 : les easter eggs de l'objet (programme 29 et plus ; les autres ignorent ces champs). Le tableau à palettes
    une minute après 7 touchers sur la version ; le départ fantôme du 1er avril ; le liseré de la première neige.
    (11:11, « Midi », le Nouvel An et le cadran « 1900 » sont dessinés par l'objet lui-même.)"""
    if (dev.firmware_version or 0) < FACES10_FIRMWARE:
        return
    p = dev.profiles.get("home") or Profile()
    local = datetime.now(ZoneInfo(p.timezone))
    transit = next((w for w in out.get("widgets") or [] if w.get("type") == "transit" and isinstance(w.get("data"), dict)), None)
    if dev.flap_until and dev.flap_until > time.time():
        entries = (transit or {}).get("data", {}).get("entries") or []
        if not entries:  # horloge, écran Maison sans case de transport : les départs de la page Transports
            entries = (await build_view(dev, effective_profile(dev, datetime.now(PARIS)))).get("transit") or []
        out["easter"] = {"kind": "flap", "rows": flap_rows(entries)}
    if local.month == 4 and local.day == 1 and transit:
        transit["data"] = {**transit["data"], "entries": ghost_departure(transit["data"].get("entries") or [])}
    src = p.address or p.station
    raw = await get_weather(src.lat, src.lon) if src else None
    code = (weather_view(raw) or {}).get("weather_code") if raw else None
    today = local.date().isoformat()
    first = first_snow_day(code, today, dev.first_snow, season_start(today))
    if first and first != dev.first_snow:
        dev.first_snow = first
        await db.devices.update_one({"_id": ObjectId(dev.id)}, {"$set": {"first_snow": first}})
    if first == today:
        out["snow"] = True


def auto_face_for(dev: Device, now: datetime) -> Optional[str]:
    """V14 : le cadran du moment quand l'horloge change toute seule (le jour ou l'heure, dans l'ordre de Mes cadrans)."""
    mine = mine_or_default(dev.clock_options.mine, dev.clock_style)
    if len(mine) < 2:
        return None
    p = dev.profiles.get("home") or Profile()
    local = now.astimezone(ZoneInfo(p.timezone))
    n = local.toordinal() if dev.clock_options.auto_face == "day" else local.toordinal() * 24 + local.hour
    return mine[n % len(mine)]


def day_events_view(dev: Device, now: datetime, tz) -> list:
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


async def next_metro_view(dev: Device, key: str) -> Optional[dict]:
    """V14 : « Prochain métro » sur l'horloge — la première ligne de la page Transports et ses prochains passages
    (« 22:54 », …) ; l'objet en déduit lui-même les minutes, chaque minute, jusqu'à sa prochaine visite."""
    try:
        v = await build_view(dev, key)
    except Exception:
        _quiet()  # V14 (STAB-01) : comptée, plus avalée sans trace
        return None
    for e in v.get("transit") or []:
        if e.get("state") != "ok" or not e.get("time") or not e.get("line"):
            continue
        times = [e["time"], *[x for x in (e.get("following") or []) if isinstance(x, str)]][:6]
        return {"code": str(e["line"].get("code") or "")[:4], "times": times}
    return None


async def _display_payload(dev: Device) -> dict:
    now = datetime.now(PARIS)
    key = effective_profile(dev, now)
    p = dev.profiles.get(key) or Profile()
    paused = pause_remaining_minutes(dev.paused_until, now)
    mode, style, nxt_switch = effective_screen(dev, now)
    # V14 (point 3, Mes cadrans) : « Changer de cadran tout seul » — chaque jour ou chaque heure, le cadran suivant de Mes
    # cadrans (le même pour tout le jour ou toute l'heure, retrouvé par le calcul ; gardé pour que l'appli le montre)
    if mode == "clock" and dev.clock_options.auto_face != "off":
        auto = auto_face_for(dev, now)
        if auto and auto != style:
            style = auto
            if dev.clock_style != auto:
                dev.clock_style = auto
                await db.devices.update_one({"_id": ObjectId(dev.id)}, {"$set": {"clock_style": auto}})
    left = message_left_minutes(dev.message.model_dump() if dev.message else None, now)
    await refresh_trip_plans(dev, now, p.timezone)  # V13 (point 32) : le réveil de trajet du jour
    alarms, first = alarms_view(dev, now, p.timezone)
    tz = ZoneInfo(p.timezone)
    away = away_view(dev, now, tz)
    if away and not dev.away_alarms:  # absence : les réveils se taisent (sauf si l'on a choisi de les garder)
        alarms = [{**a, "enabled": False} for a in alarms]
        first = {**first, "enabled": False}
    sun = sun_view(p, now)
    night = bool(sun and sun["night"] and dev.auto_dark == "sun")  # fond noir du coucher au lever du soleil
    # 10.0 : l'objet revient voir le serveur juste avant un réveil qui peut avancer (ligne perturbée) et juste après un
    # réveil qui change son écran — sinon il ne se connecte que toutes les 15 min en mode horloge
    wake = None if (away and not dev.away_alarms) else alarm_logic.wake_points(alarm_logic.as_dicts(dev.alarms), now.astimezone(tz))
    # 10.0 (Labo, « Lucioles ») : l'étape de trame avant le réveil, et un passage toutes les 5 minutes pendant ce temps
    ff_level, ff_wake = (0, None) if (away and not dev.away_alarms) or not dev.labo_fireflies else fireflies_step(alarms, now)
    nxt_sync = min([x for x in (nxt_switch, wake, ff_wake) if x is not None], default=None)
    latest = firmware_latest()
    want_update = dev.firmware_update and latest is not None and (dev.firmware_version or 0) < latest
    fw = dev.firmware_version or 0
    style = clock_style_for(style, fw, FACES10_FIRMWARE, HOME_FIRMWARE, FACES13_FIRMWARE, FACES13B_FIRMWARE, FACES14_FIRMWARE)  # cadran inconnu d'un ancien programme
    # 9/12 : la liste de l'appui long aussi (un programme d'avant prendrait « plaque » pour l'affiche)
    mine = list(dict.fromkeys(clock_style_for(x, fw, FACES10_FIRMWARE, HOME_FIRMWARE, FACES13_FIRMWARE, FACES13B_FIRMWARE, FACES14_FIRMWARE)
                              for x in mine_or_default(dev.clock_options.mine, dev.clock_style)))
    common = {"profile": key, "clock_style": style, "battery": battery_payload(dev),
              "screen": {"corners": SCREEN_CORNERS[dev.screen_corners], "refresh": dev.refresh_minutes * 60,
                         "clean": dev.clean_minutes, "font": dev.screen_font,
                         # V11 suite, point 6 : « Rafraîchir » ; l'objet redessine tout l'écran si la demande est nouvelle
                         "clean_at": dev.clean_request_at or 0,
                         "size": dev.screen_text, "light_sensor": dev.light_sensor, "cards": dev.card_style,
                         # 10.0 (programme 24 et plus) : taille à 6 crans, grands chiffres plus gras
                         "text_step": text_step_of(dev.text_step, dev.screen_text), "bold_digits": dev.bold_digits},
              "picture": picture_now(dev, p, now, tz),
              "music": (await music_refresh(dev)) or music_now(dev, now),
              "transport_style": theme_for(dev.transport_style, dev.firmware_version or 0), "london_light": dev.london_light,
              "sound": {**dev.sound.model_dump(), **({"file": f"/esp32/sound/{dev.device_id}", "file_v": dev.sound_file["v"]}
                                                       if dev.sound.ringtone == "fichier" and dev.sound_file else {})},
              # « Écouter sur l'objet » : rejouée une fois (l'objet garde la date de la dernière écoute)
              "sound_test": dev.sound_test_at if dev.sound_test_at and now.timestamp() - dev.sound_test_at < 300 else None,
              # V13 : « Mes cadrans » toujours envoyé en entier (la liste de départ si l'on n'a rien choisi)
              "clock_options": {**dev.clock_options.model_dump(), "mine": mine},
              "dark": ((dev.clock_options.dark if mode == "clock" else dev.transport_dark) or night) and ff_level < 6,
              "fireflies": ff_level,
              "sun": sun, "moon": moon_phase(now.astimezone(tz)),
              "day_band": day_band(dev, now, tz),
              "away": away,
              "qr": f"QUAIDHEURE:{dev.device_id}" if dev.show_qr_until and pause_remaining_minutes(dev.show_qr_until, now) is not None else None,
              "update": {"version": latest, "path": "/esp32/firmware.bin"} if want_update else None,
              "paused": paused is not None, "pause_minutes_left": paused,
              "clock": clock_view(now, p.timezone), "alarm": first, "alarms": alarms,
              # prochain changement d'écran prévu (ou moment utile pour un réveil) : l'objet se synchronise à ce moment-là
              "next_switch": int(nxt_sync.timestamp()) if nxt_sync else None,
              "message": effective_message(dev, now, tz),
              # V13 (point 32) : le panneau de départ (programme 56 et plus ; les autres l'ignorent)
              "depart": await depart_panel(dev, now, p.timezone)}
    if common["depart"]:
        dd = common["depart"]
        soon = [x for x in (dd.get("dep_ts"),) if x]
        # l'objet revient pour le compte à rebours (il le fait avancer lui-même chaque minute), pour « C'est l'heure » et
        # toutes les 5 min pendant qu'une personne rentre
        pts = [datetime.fromtimestamp(x + o, PARIS) for x in soon for o in (-COUNTDOWN_S, -60, 200)]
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
            out["next_metro"] = await next_metro_view(dev, key)
        if style in ("frise", "calendar") or "frise" in mine or "calendar" in mine:
            out["day_events"] = day_events_view(dev, now, tz)
        if (style == "alarm" or dev.clock_options.show_weather) and (p.address or p.station):
            src = p.address or p.station
            raw = await get_weather(src.lat, src.lon)
            wx = weather_view(raw) if raw else None
            out["weather"] = {k: wx.get(k) for k in ("temperature", "icon", "day", "rain_hour")} if wx else None
        # la nuit aussi : un réveil peut avancer si une ligne de l'écran est perturbée (10.0 : n'importe quelle ligne
        # affichée, et dans le fuseau de l'objet)
        if needs_traffic(dev, now, p.timezone) and shown_lines(p):
            reason = disruption_reason(await lines_alerts(shown_lines(p)))
            if reason:
                out["alarms"], out["alarm"] = alarms_view(dev, now, p.timezone, reason)
                out["disruption"] = reason
        return out

    home = mode == "home"
    if home:  # l'écran Maison a sa propre séparation des cases (des cadres, d'origine)
        common["screen"] = {**common["screen"], "cards": dev.home_cards}
    v = await build_view(dev, key, screen="home" if home else None)
    t = v["toggles"]
    wx = v.get("weather") or {}
    fw = dev.firmware_version or 0
    board = dev.transport_style in ("tableau", "londres") and not v.get("widgets_custom")  # tableaux fixes : sans bandeau
    if dev.transport_style == "gare":  # grande gare : les trains au départ
        if dev.gare:
            rows, gdemo = await gare_rows(dev.gare.id, now, dev.gare.board, dev.gare.trains)
            common["gare"] = {"id": dev.gare.id, "name": dev.gare.name, "rows": rows, "demo": gdemo, "board": dev.gare.board}
        else:
            common["gare"] = None
    # (10.0 : avec le style d'une case de transport quand il en a un, voir case_style)
    widgets = [{**{k: w[k] for k in ("type", "x", "y", "w", "h", "data")}, **({"style": w["style"]} if w.get("style") else {})}
               for w in v.get("widgets", []) if not w["hidden"]]
    # « Direct ou prévu » éteint : l'objet ne dessine pas la marque ; la prévision du retard reste dans l'appli
    widgets = [without_live(w, ("realtime", "delay_hint") if not t.get("live", True) else ("delay_hint",)) for w in widgets]
    if fw < MESSAGES_FIRMWARE:  # programme d'avant la 6.0 : les messages dessinés comme la liste des mails
        widgets = [{**w, "type": "mail"} if w["type"] == "messages" else w for w in widgets]
    if fw < HOME_FIRMWARE:  # programme d'avant la 5.0 : mails et tâches dessinés comme une liste « À faire »
        widgets = [{**w, "type": "todo"} if w["type"] in ("mail", "chores") else w for w in widgets]
    # 10.0 : le trajet lancé par « Partir » remplace l'écran Transport jusqu'à l'arrivée (« En route », drawTrip)
    trip = v.get("trip") if not home and fw >= FACES10_FIRMWARE else None
    return {
        "display_mode": "home" if home and fw >= HOME_FIRMWARE else "transport",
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
        "grid": {"cols": GRID_COLS, "rows": GRID_ROWS},
        "day_band": v.get("day_band"),  # sans répéter une case Agenda ou Anniversaire déjà à l'écran
        "custom_layout": bool(v.get("widgets_custom")),  # disposition « Sur mesure » : le style de tableau ne s'applique pas
        "widgets": widgets,
        # 10.0 : la barre d'info (programme 24 et plus) ; les plus anciens lisent toujours « alert_banner » et « day_band »
        "info_bar": v.get("info_bar") if not board else None,
        "alert_banner": ({**{k: v["alert_banner"].get(k) for k in ("kind", "title", "text", "line_codes")},
                          "short": v["alert_banner"].get("short") or short_alert(v["alert_banner"].get("text", "")),
                          "tiny": v["alert_banner"].get("tiny") or tiny_alert(v["alert_banner"].get("text", ""))}
                         if v.get("alert_banner") and not board else None),
        "demo": v["demo"],
    }


@api_router.get("/display/{device_id}")
async def display(device_id: str, request: Request = None):
    try:
        dev = await load_device(device_id, request)  # V11 (Q01) : les codes inconnus essayés ici comptent aussi
    except HTTPException as e:
        if e.status_code == 410:  # 10.0 : écran supprimé → l'objet revient à l'écran d'association
            return pairing_payload(device_id.upper(), datetime.now(PARIS))
        raise
    return await display_payload(dev)


@api_router.post("/device/{device_id}/sync")
async def device_sync(device_id: str, body: SyncIn, request: Request = None):
    """Un seul aller-retour par cycle pour l'objet (au lieu de status + mode + display) : moins de Wi-Fi, moins de batterie."""
    try:
        dev = await load_device(device_id, request)
    except HTTPException as e:
        if e.status_code == 410:  # 10.0 : écran supprimé → l'objet revient à l'écran d'association
            return pairing_payload(device_id.upper(), datetime.now(PARIS))
        raise
    extra = {}
    if body.toggle_profile:  # double appui : pause d'une heure, ou reprise (un seul écran pour tous les lieux depuis la 4.0)
        now_p = datetime.now(PARIS)
        paused = pause_remaining_minutes(dev.paused_until, now_p) is not None
        dev.paused_until = None if paused else (now_p + timedelta(minutes=60)).isoformat()
        extra["paused_until"] = dev.paused_until
    if body.firmware is not None:
        extra["firmware_version"] = body.firmware
        latest = firmware_latest()
        if dev.firmware_update and latest is not None and body.firmware >= latest:
            extra["firmware_update"] = False  # mise à jour faite
    if body.display_mode:  # écran changé avec le bouton de l'objet : prioritaire sur le planning jusqu'au prochain changement
        manual_screen_change(dev, body.display_mode, datetime.now(PARIS))
        extra.update({"display_mode": dev.display_mode, "screen_override_until": dev.screen_override_until})
        if body.clock_style:
            extra["clock_style"] = body.clock_style
    # 10.0 : « Sur l'objet » — un réveil vient de sonner : l'objet montre l'écran choisi pour ce réveil, une seule fois
    # (un appui sur le bouton reprend ensuite la main, et l'emporte s'il arrive dans la même synchro)
    now_l = datetime.now(ZoneInfo((dev.profiles.get("home") or Profile()).timezone))
    ws = alarm_logic.wake_screen(alarm_logic.as_dicts(dev.alarms), now_l, dev.alarm_screen_done)
    if ws and not (dev.away_until and away_view(dev, now_l, now_l.tzinfo)):
        screen, key = ws
        extra["alarm_screen_done"] = key
        if not body.display_mode:  # V11 (D23) : Maison toujours disponible
            manual_screen_change(dev, screen, now_l)
            extra.update({"display_mode": dev.display_mode, "screen_override_until": dev.screen_override_until})
    # 10.0 : les réveils que l'objet vient de lire (« Reçu par l'objet » dans l'appli)
    extra["alarm_seen"] = {"sig": alarm_logic.alarms_signature(alarm_logic.as_dicts(dev.alarms)),
                           "at": datetime.now(timezone.utc).isoformat(), "fw": body.firmware}
    # 10.0 (easter egg) : le 1000e passage de l'objet, un petit mot pendant une heure (s'il n'y a pas déjà un message)
    syncs = (dev.syncs or 0) + 1
    extra["syncs"] = syncs
    await record_status(dev, body.battery_level, body.wifi_ok, extra)
    if syncs == 1000 and not message_left_minutes(dev.message.model_dump() if dev.message else None, datetime.now(PARIS)):
        dev.message = Message(text="Mille passages à l'heure. Merci !", sender="OptiGo",
                              until=(datetime.now(PARIS) + timedelta(hours=1)).isoformat())
        await db.devices.update_one({"_id": ObjectId(dev.id)}, {"$set": {"message": dev.message.model_dump()}})
    await upgrade_demo_stops(dev)
    out = await display_payload(dev)
    # 10.0 (V10, point A) : la bascule vers un autre serveur. Réglée sur l'ancien serveur seulement (variable
    # DEVICE_API_URL dans Render) ; l'objet (programme 35 et plus) teste l'adresse avant de la garder.
    if api := device_api_url(os.environ.get("DEVICE_API_URL")):
        out["api"] = api
    return out


# ---------------------------------------------------------------- partage de l'objet (famille)
@api_router.post("/devices/{device_id}/members")
async def add_member(device_id: str, body: MemberIn, request: Request = None, x_pin: Optional[str] = Header(default=None)):
    """Un téléphone rejoint l'objet avec son code : il pourra le régler lui aussi.
    10.0 : le code d'un écran supprimé (affiché par l'objet revenu à l'écran d'association) le réassocie, tout neuf."""
    try:
        dev = await load_device(device_id, request)
    except HTTPException as e:
        if e.status_code != 410:
            raise
        dev = await reclaim_device(device_id)
    check_pin(dev, x_pin)
    name = body.name.strip()
    if not any(m.name == name for m in dev.members):
        if len(dev.members) >= 10:
            raise HTTPException(422, "Too many members")
        dev.members.append(Member(name=name))
        await db.devices.update_one({"_id": ObjectId(dev.id)}, {"$set": {"members": [m.model_dump() for m in dev.members]}})
    return device_public(dev)


@api_router.delete("/devices/{device_id}/members/{name}")
async def remove_member(device_id: str, name: str, x_pin: Optional[str] = Header(default=None)):
    dev = await load_device(device_id)
    check_pin(dev, x_pin)
    dev.members = [m for m in dev.members if m.name != name]
    await db.devices.update_one({"_id": ObjectId(dev.id)}, {"$set": {"members": [m.model_dump() for m in dev.members]}})
    return device_public(dev)


# ---------------------------------------------------------------- comptes (e-mail + mot de passe)
# Un compte garde la liste de vos écrans (pour les retrouver sur un autre téléphone) et permet de les partager par e-mail.
# Mots de passe : scrypt salé. Jeton : signé (HMAC) avec un secret tiré au hasard et gardé dans la base.
CALLER: ContextVar[Optional[dict]] = ContextVar("caller", default=None)  # compte de la requête en cours
_SECRET: dict = {"v": None}
_login_fails: dict[str, list] = {}
_login_ip = guard.Window(40, 600)        # V11 (Q01) : 40 mots de passe faux en 10 min depuis une adresse, tous comptes confondus
_mail_codes_mail = guard.Window(6, 3600)  # … au plus 6 codes par heure vers une même adresse e-mail (pas de bombardement)
_mail_codes_ip = guard.Window(20, 3600)   # … et 20 par heure depuis une même adresse internet
_code_fails_mail = guard.Window(20, 86400)  # … et 20 codes faux par jour pour une adresse e-mail
EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
TOKEN_DAYS = 365


async def account_secret() -> bytes:
    if _SECRET["v"] is None:
        doc = await db.settings.find_one({"_id": "account_secret"})
        if not doc:
            await db.settings.update_one({"_id": "account_secret"}, {"$set": {"v": secrets.token_hex(32)}}, upsert=True)
            doc = await db.settings.find_one({"_id": "account_secret"})
        _SECRET["v"] = bytes.fromhex(doc["v"])
    return _SECRET["v"]


def _b64(b: bytes) -> str:
    return base64.urlsafe_b64encode(b).decode().rstrip("=")


def make_token(aid: str, email: str, ver: int) -> str:
    body = _b64(json.dumps({"a": aid, "e": email, "v": ver, "x": int(time.time()) + TOKEN_DAYS * 86400}).encode())
    return f"{body}.{hmac.new(_SECRET['v'], body.encode(), hashlib.sha256).hexdigest()}"


def read_token(tok: Optional[str]) -> Optional[dict]:
    """Contenu du jeton s'il est authentique et pas expiré, sinon None (sans accès à la base)."""
    if not tok or _SECRET["v"] is None or "." not in tok:
        return None
    body, sig = tok.rsplit(".", 1)
    if not hmac.compare_digest(sig, hmac.new(_SECRET["v"], body.encode(), hashlib.sha256).hexdigest()):
        return None
    try:
        d = json.loads(base64.urlsafe_b64decode(body + "=" * (-len(body) % 4)))
    except Exception:
        _quiet()  # V14 (STAB-01) : comptée, plus avalée sans trace
        return None
    return d if d.get("x", 0) > time.time() else None


def hash_password(pw: str) -> str:
    salt = secrets.token_bytes(16)
    return "scrypt$" + salt.hex() + "$" + hashlib.scrypt(pw.encode(), salt=salt, n=2 ** 14, r=8, p=1, dklen=32).hex()


def password_ok(pw: str, stored: str) -> bool:
    try:
        _, salt, h = stored.split("$")
        return hmac.compare_digest(hashlib.scrypt(pw.encode(), salt=bytes.fromhex(salt), n=2 ** 14, r=8, p=1, dklen=32).hex(), h)
    except Exception:
        _quiet()  # V14 (STAB-01) : comptée, plus avalée sans trace
        return False


def clean_email(e: str) -> str:
    e = (e or "").strip().lower()
    if len(e) > 120 or not EMAIL_RE.match(e):
        raise HTTPException(422, "Adresse e-mail invalide")
    return e


# ---------------------------------------------------------------- e-mails (10.0)
# Pourquoi le mail de confirmation ne partait pas : l'offre gratuite de Render bloque depuis septembre 2025 les ports
# SMTP (25, 465 et 587) ; la connexion à Gmail attendait 20 s puis échouait, et l'erreur n'était qu'une ligne du journal.
# Resend, lui, passait par une adresse d'expéditeur Gmail (prise dans SMTP_USER), qu'il refuse toujours.
# Maintenant : SMTP d'abord s'il est réglé, puis l'API HTTP de Resend en secours (RESEND_API_KEY, RESEND_FROM) ;
# SMTP injoignable → 30 min sans réessayer (on passe tout de suite à Resend) ; chaque échec est expliqué en clair dans
# le journal et dans /api/mail/status (sans mot de passe, sans clé, sans adresse complète).
# Les réglages sont lus dans os.environ (variables de Render) ; rien n'est écrit nulle part. Voir frontend/docs/mail-10.0.md.
FREE_MAIL_DOMAINS = {"gmail.com", "googlemail.com", "outlook.com", "outlook.fr", "hotmail.com", "hotmail.fr", "live.com", "live.fr",
                     "msn.com", "yahoo.com", "yahoo.fr", "icloud.com", "me.com", "mac.com", "orange.fr", "wanadoo.fr", "free.fr",
                     "sfr.fr", "laposte.net", "gmx.fr", "gmx.com", "gmx.de", "proton.me", "protonmail.com", "aol.com"}
RESEND_TEST_FROM = "OptiGo <onboarding@resend.dev>"  # expéditeur d'essai de Resend : n'écrit qu'au titulaire du compte Resend
SMTP_TIMEOUT = 10
SMTP_PAUSE = 1800
MAIL_STATE: dict = {"last_ok": None, "last_fail": None, "smtp_skip_until": 0.0, "loaded": False}


def _env(k: str) -> str:
    return (os.environ.get(k) or "").strip()


def _addr_domain(a: str) -> str:
    m = re.search(r"@([A-Za-z0-9.-]+)", a or "")
    return m.group(1).lower().rstrip(".") if m else ""


def smtp_settings() -> dict:
    """Réglages SMTP de l'environnement, nettoyés : espaces et retours à la ligne collés avec le copier-coller ; pour
    Gmail, le « mot de passe d'application » s'affiche en 4 groupes de 4 lettres : les espaces sont retirés."""
    host = _env("SMTP_HOST") or "smtp.gmail.com"
    problems = []
    try:
        port = int(_env("SMTP_PORT") or "465")
    except ValueError:
        port = 465
        problems.append("SMTP_PORT n'est pas un nombre : 465 est utilisé")
    user = _env("SMTP_USER")
    pw = _env("SMTP_PASS")
    gmail = "gmail" in host or "google" in host
    if gmail:
        pw = pw.replace(" ", "")
        if user and "@" not in user:
            problems.append("SMTP_USER doit être l'adresse Gmail complète")
        if pw and len(pw) != 16:
            problems.append("SMTP_PASS : pour Gmail, un « mot de passe d'application » de 16 lettres (pas le mot de passe du compte)")
    if bool(user) != bool(pw):
        problems.append("SMTP_USER et SMTP_PASS vont ensemble : il en manque un")
    if port not in (465, 587, 25, 2525, 2587, 2465):
        problems.append(f"SMTP_PORT {port} inhabituel (465 = SSL, 587 = STARTTLS)")
    return {"host": host, "port": port, "user": user, "password": pw, "ready": bool(user and pw), "problems": problems}


def smtp_from() -> str:
    user = _env("SMTP_USER")
    return _env("MAIL_FROM") or (f"OptiGo <{user}>" if "@" in user else "OptiGo <noreply@quaidheure.app>")


def resend_settings() -> dict:
    """Resend : la clé (RESEND_API_KEY) et l'expéditeur (RESEND_FROM, sinon MAIL_FROM), sur un domaine vérifié chez Resend.
    Une adresse Gmail, Outlook… n'y est jamais acceptée : on prend alors l'expéditeur d'essai de Resend."""
    frm = _env("RESEND_FROM") or _env("MAIL_FROM")
    problems = []
    if frm and _addr_domain(frm) in FREE_MAIL_DOMAINS:
        problems.append(f"RESEND_FROM : une adresse @{_addr_domain(frm)} ne peut pas être l'expéditeur chez Resend (il faut un domaine à vous, vérifié chez Resend)")
        frm = ""
    if frm and "@" not in frm:
        problems.append("RESEND_FROM doit contenir une adresse, par exemple OptiGo <bonjour@votre-domaine.fr>")
        frm = ""
    return {"key": _env("RESEND_API_KEY"), "from": frm or RESEND_TEST_FROM, "ready": bool(_env("RESEND_API_KEY")),
            "test_sender": not frm, "problems": problems}


def mail_ready() -> bool:
    return bool((_MAILER["doc"] or {}).get("refresh")) or smtp_settings()["ready"] or resend_settings()["ready"]


def mask_email(text: str) -> str:
    """« malo.durand@gmail.com » → « m•••@gmail.com » (dans un texte quelconque)."""
    return re.sub(r"([A-Za-z0-9])[A-Za-z0-9._%+-]*@([A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+)", r"\1•••@\2", text or "")


def redact(text: Any) -> str:
    """Message d'erreur montrable : sans mot de passe, sans clé, sans adresse complète."""
    s = str(text or "")
    secrets_now = {_env("SMTP_PASS"), _env("SMTP_PASS").replace(" ", ""), _env("RESEND_API_KEY"), _env("SMTP_USER")}
    for v in sorted((x for x in secrets_now if len(x) >= 4), key=len, reverse=True):
        s = s.replace(v, "•••")
    s = re.sub(r"\bre_[A-Za-z0-9_]{6,}", "re_•••", s)  # clés Resend
    return mask_email(s)[:300]


SMTP_NET_ERRNOS = {101, 110, 111, 113}  # réseau inaccessible, délai dépassé, refusé, hôte injoignable


def smtp_unreachable(e: BaseException) -> bool:
    """Le serveur SMTP n'a pas pu être joint du tout (port bloqué par l'hébergeur, délai dépassé) ?"""
    import socket
    if isinstance(e, (TimeoutError, socket.timeout, ConnectionRefusedError)):
        return True
    return isinstance(e, OSError) and getattr(e, "errno", None) in SMTP_NET_ERRNOS


def explain_smtp_error(e: BaseException, host: str = "", port: int = 0) -> str:
    """Une phrase claire en français pour l'erreur SMTP (journal et diagnostic)."""
    import smtplib
    import socket
    import ssl
    if isinstance(e, smtplib.SMTPAuthenticationError):
        return "SMTP : identifiant ou mot de passe refusé (Gmail : il faut un « mot de passe d'application », pas le mot de passe du compte)"
    if isinstance(e, socket.gaierror):
        return f"SMTP : serveur {host} introuvable (SMTP_HOST)"
    if smtp_unreachable(e):
        return (f"SMTP : {host}:{port} injoignable depuis le serveur (l'offre gratuite de Render bloque les ports 25, 465 et 587) : "
                "l'envoi passe par Resend (RESEND_API_KEY)")
    if isinstance(e, ssl.SSLError) or isinstance(e, smtplib.SMTPServerDisconnected):
        return f"SMTP : la connexion chiffrée a échoué sur le port {port} (465 = SSL direct, 587 = STARTTLS)"
    if isinstance(e, smtplib.SMTPSenderRefused):
        return "SMTP : adresse d'expéditeur refusée (MAIL_FROM ou SMTP_USER)"
    if isinstance(e, smtplib.SMTPRecipientsRefused):
        return "SMTP : adresse du destinataire refusée"
    return f"SMTP : {type(e).__name__} : {e}"


def explain_resend_error(status: int, body: str) -> str:
    low = (body or "").lower()
    if "testing emails" in low or "own email address" in low:
        return ("Resend : sans domaine vérifié, Resend n'écrit qu'à l'adresse de votre compte Resend. Vérifiez un domaine chez "
                "Resend et mettez une adresse de ce domaine dans RESEND_FROM")
    if "not verified" in low or "verify a domain" in low:
        return "Resend : le domaine de RESEND_FROM n'est pas (encore) vérifié chez Resend"
    if status == 401 or "api key is invalid" in low:
        return "Resend : clé RESEND_API_KEY refusée (recopiez-la dans Render)"
    if status == 422:
        return f"Resend : demande refusée ({body[:120]})"
    if status == 429:
        return "Resend : trop d'envois d'un coup, réessayez dans un instant"
    return f"Resend : erreur {status} ({body[:120]})"


def _smtp_send(to: str, subject: str, text: str, html: str) -> None:
    import smtplib
    from email.message import EmailMessage
    cfg = smtp_settings()
    m = EmailMessage()
    m["From"], m["To"], m["Subject"] = smtp_from(), to, subject
    m.set_content(re.sub(r"</?b>", "", text))
    m.add_alternative(html, subtype="html")
    host, port = cfg["host"], cfg["port"]
    if port in (465, 2465):
        with smtplib.SMTP_SSL(host, port, timeout=SMTP_TIMEOUT) as sm:
            sm.login(cfg["user"], cfg["password"])
            sm.send_message(m)
    else:
        with smtplib.SMTP(host, port, timeout=SMTP_TIMEOUT) as sm:
            sm.starttls()
            sm.login(cfg["user"], cfg["password"])
            sm.send_message(m)


async def load_mail_state() -> None:
    if MAIL_STATE["loaded"]:
        return
    MAIL_STATE["loaded"] = True
    try:
        doc = await db.settings.find_one({"_id": "mail_status"}) or {}
        MAIL_STATE["last_ok"] = MAIL_STATE["last_ok"] or doc.get("last_ok")
        MAIL_STATE["last_fail"] = MAIL_STATE["last_fail"] or doc.get("last_fail")
    except Exception:  # noqa: BLE001
        _quiet()  # V14 (STAB-01) : comptée, plus avalée sans trace
        pass


async def note_mail(ok: bool, via: str, error: str = "") -> None:
    """Retient le dernier envoi réussi et le dernier raté (en mémoire et dans la base, pour le diagnostic)."""
    at = datetime.now(timezone.utc).isoformat()
    if ok:
        MAIL_STATE["last_ok"] = {"at": at, "via": via}
        logger.info("e-mail envoyé par %s", via)
    else:
        MAIL_STATE["last_fail"] = {"at": at, "via": via, "error": redact(error)}
        logger.warning("e-mail NON envoyé par %s : %s", via, redact(error))
    try:
        await db.settings.update_one({"_id": "mail_status"}, {"$set": {"last_ok": MAIL_STATE["last_ok"], "last_fail": MAIL_STATE["last_fail"]}},
                                     upsert=True)
    except Exception:  # noqa: BLE001
        _quiet()  # V14 (STAB-01) : comptée, plus avalée sans trace
        pass


# V13, point 9 : netcup bloque l'envoi vers Gmail par les ports SMTP habituels. Les e-mails partent maintenant par l'API
# Gmail (HTTPS) : l'organisateur de la bêta relie UNE fois le compte Gmail expéditeur depuis l'appli (Réglages › Bêta ›
# E-mails de l'appli), avec le seul droit « envoyer » (gmail.send). Le jeton est gardé dans la base (settings, mail_gmail),
# jamais affiché ni écrit dans un fichier ; GOOGLE_CLIENT_ID et GOOGLE_CLIENT_SECRET restent ceux déjà dans deploy/.env.
GMAIL_SEND_SCOPE = "https://www.googleapis.com/auth/gmail.send"
_MAILER: dict = {"doc": None, "at": 0.0, "token": None, "exp": 0.0}


async def mailer_doc(fresh: bool = False) -> dict:
    if fresh or _MAILER["doc"] is None or time.time() - _MAILER["at"] > 300:
        try:
            _MAILER["doc"] = await db.settings.find_one({"_id": "mail_gmail"}) or {}
        except Exception:  # noqa: BLE001
            _MAILER["doc"] = _MAILER["doc"] or {}
        _MAILER["at"] = time.time()
    return _MAILER["doc"] or {}


def gmail_mime(frm: str, to: str, subject: str, text: str, html: str) -> str:
    """Le message, encodé comme le veut l'API Gmail (« raw » en base64 URL)."""
    from email.message import EmailMessage
    m = EmailMessage()
    m["From"], m["To"], m["Subject"] = frm, to, subject
    m.set_content(re.sub(r"</?b>", "", text))
    m.add_alternative(html, subtype="html")
    return base64.urlsafe_b64encode(m.as_bytes()).decode().rstrip("=")


async def _gmail_send(to: str, subject: str, text: str, html: str) -> Optional[str]:
    """Envoie par l'API Gmail. Réponse : None si c'est parti, sinon l'erreur en clair (sans secret)."""
    doc = await mailer_doc()
    refresh = doc.get("refresh")
    if not refresh:
        return "Gmail : aucun compte expéditeur relié"
    try:
        async with httpx.AsyncClient(timeout=15) as c:
            if not _MAILER["token"] or _MAILER["exp"] < time.time() + 60:
                r = await c.post(GOOGLE_TOKEN, data={"client_id": os.environ.get("GOOGLE_CLIENT_ID", ""),
                                                     "client_secret": os.environ.get("GOOGLE_CLIENT_SECRET", ""),
                                                     "refresh_token": refresh, "grant_type": "refresh_token"})
                if r.status_code != 200:
                    _MAILER["token"] = None
                    why = (r.json() if r.headers.get("content-type", "").startswith("application/json") else {}).get("error", r.status_code)
                    return ("Gmail : le lien avec le compte expéditeur a expiré ou a été retiré, reliez-le de nouveau"
                            if why == "invalid_grant" else f"Gmail : jeton refusé ({why})")
                j = r.json()
                _MAILER.update(token=j["access_token"], exp=time.time() + int(j.get("expires_in", 3600)))
            frm = f"OptiGo <{doc.get('email')}>" if doc.get("email") else smtp_from()
            r = await c.post(f"{GMAIL_API}/messages/send", headers={"Authorization": f"Bearer {_MAILER['token']}"},
                             json={"raw": gmail_mime(frm, to, subject, text, html)})
        if r.status_code < 300:
            return None
        if r.status_code == 401:
            _MAILER["token"] = None
        return f"Gmail : erreur {r.status_code} ({r.text[:120]})"
    except Exception as e:  # noqa: BLE001
        _quiet()  # V14 (STAB-01) : comptée, plus avalée sans trace
        return f"Gmail injoignable : {type(e).__name__}"


async def send_mail_info(to: str, subject: str, text: str) -> dict:
    """Envoie un e-mail : SMTP d'abord (s'il est réglé et joignable), puis Resend en secours.
    Réponse : {ok, via ("smtp", "resend" ou None), error (phrase claire, sans secret, ou None)}."""
    html = "<div style=\"font-family:-apple-system,Segoe UI,Roboto,sans-serif;font-size:16px;line-height:1.5;color:#111\">" + \
        "".join(f"<p>{p}</p>" for p in text.split("\n\n")) + "<p style=\"color:#888;font-size:13px\">OptiGo</p></div>"
    sm, rs = smtp_settings(), resend_settings()
    error = None
    # V13, point 9 : l'API Gmail d'abord (le compte expéditeur relié depuis l'appli)
    if (await mailer_doc()).get("refresh") and google_ready():
        error = await _gmail_send(to, subject, text, html)
        if error is None:
            await note_mail(True, "gmail")
            return {"ok": True, "via": "gmail", "error": None}
        await note_mail(False, "gmail", error)
    if sm["ready"] and time.time() >= MAIL_STATE["smtp_skip_until"]:
        try:
            await asyncio.to_thread(_smtp_send, to, subject, text, html)
            await note_mail(True, "smtp")
            return {"ok": True, "via": "smtp", "error": None}
        except Exception as e:  # noqa: BLE001
            error = explain_smtp_error(e, sm["host"], sm["port"])
            if smtp_unreachable(e):  # inutile de réessayer à chaque mail : Resend directement pendant 30 min
                MAIL_STATE["smtp_skip_until"] = time.time() + SMTP_PAUSE
            await note_mail(False, "smtp", error)
    if not rs["ready"]:
        if not sm["ready"] and not error:
            error = "Aucun envoi d'e-mails réglé : reliez le compte Gmail expéditeur (Réglages › Bêta › E-mails de l'appli)"
            await note_mail(False, "aucun", error)
        elif not error:  # SMTP en pause après un blocage, et pas de Resend
            error = "SMTP injoignable depuis le serveur, et Resend n'est pas réglé (RESEND_API_KEY)"
            await note_mail(False, "smtp", error)
        return {"ok": False, "via": None, "error": redact(error)}
    try:
        async with httpx.AsyncClient(timeout=15) as c:
            r = await c.post("https://api.resend.com/emails", headers={"Authorization": f"Bearer {rs['key']}"},
                             json={"from": rs["from"], "to": [to], "subject": subject, "text": re.sub(r"</?b>", "", text), "html": html})
        if r.status_code < 300:
            await note_mail(True, "resend")
            return {"ok": True, "via": "resend", "error": None}
        error = explain_resend_error(r.status_code, r.text)
    except Exception as e:  # noqa: BLE001
        error = f"Resend injoignable : {type(e).__name__}"
    await note_mail(False, "resend", error)
    return {"ok": False, "via": None, "error": redact(error)}


async def send_mail(to: str, subject: str, text: str) -> bool:
    """Comme avant la 10.0 : vrai si l'e-mail est parti (par SMTP ou par Resend)."""
    return (await send_mail_info(to, subject, text))["ok"]


def mail_hint(sm: dict, rs: dict, last_fail: Optional[dict]) -> Optional[str]:
    """Ce qu'il reste à faire dans Render, en une phrase (ou None si tout va bien)."""
    if not sm["ready"] and not rs["ready"]:
        return "Aucun envoi réglé : ajoutez RESEND_API_KEY et RESEND_FROM dans Render (ou SMTP_USER et SMTP_PASS sur un serveur payant)."
    if sm["ready"] and not rs["ready"] and last_fail and last_fail.get("via") == "smtp" and "injoignable" in (last_fail.get("error") or ""):
        return "SMTP est bloqué par Render : ajoutez RESEND_API_KEY et RESEND_FROM."
    if rs["ready"] and rs["test_sender"]:
        return "Sans RESEND_FROM sur un domaine vérifié, Resend n'écrit qu'à l'adresse de votre compte Resend."
    if sm["problems"] or rs["problems"]:
        return (sm["problems"] + rs["problems"])[0]
    return None


def log_mail_config() -> None:
    """Au démarrage, une ligne dans le journal de Render : ce qui est réglé pour les e-mails (sans secret)."""
    sm, rs = smtp_settings(), resend_settings()
    logger.info("E-mails : SMTP %s, Resend %s%s", f"réglé ({sm['host']}:{sm['port']})" if sm["ready"] else "non réglé",
                ("réglé" + (" (expéditeur d'essai)" if rs["test_sender"] else "")) if rs["ready"] else "non réglé",
                "" if not (sm["problems"] or rs["problems"]) else " — " + " ; ".join(sm["problems"] + rs["problems"]))


# ---------------------------------------------------------------- V13 : le banc d'essai de la fluidité de la carte
# Labo › « Mesurer la fluidité de la carte » : la carte se déplace seule sur un parcours, une fois par réglage, et le
# téléphone envoie les images par seconde de chacun. Gardé 60 jours, lu avec GET /api/perf (rien de personnel : le modèle
# du téléphone et des nombres).
_perf_ip = guard.Window(20, 3600)


class PerfRow(BaseModel):
    key: str = Field(max_length=24)
    label: str = Field(default="", max_length=60)
    fps: float = 0
    med: float = 0
    p95: float = 0
    worst: float = 0
    slow: float = 0
    frames: int = 0
    js: float = 0
    hz: float = 0
    src: str = Field(default="", max_length=8)


class PerfReport(BaseModel):
    device: str = Field(default="", max_length=40)
    model: str = Field(default="", max_length=80)
    os: str = Field(default="", max_length=40)
    version: str = Field(default="", max_length=20)
    diag: str = Field(default="", max_length=1500)
    results: List[PerfRow] = Field(default_factory=list, max_length=12)


@api_router.post("/perf")
async def perf_report(body: PerfReport, request: Request):
    ip = caller_ip(request) if request is not None else "?"
    if _perf_ip.hit(ip):
        raise HTTPException(429, guard.SLOW_DOWN)
    doc = body.model_dump()
    doc["at"] = datetime.now(timezone.utc)
    await db.perf.insert_one(doc)
    return {"ok": True}


@api_router.get("/perf")
async def perf_list(n: int = 10):
    """Les derniers bancs d'essai (les plus récents d'abord)."""
    out = []
    async for d in db.perf.find({}, {"_id": 0}).sort("at", -1).limit(max(1, min(n, 50))):
        d["at"] = d["at"].isoformat() if isinstance(d.get("at"), datetime) else d.get("at")
        d["device"] = (d.get("device") or "")[:3] + "…"
        out.append(d)
    return {"runs": out}


@api_router.get("/ping")
async def ping():
    """V13, point 7 : la plus petite réponse possible — le téléphone vérifie qu'il joint le serveur (hors ligne ou pas)."""
    return {"ok": True}


@api_router.get("/mail/status")
async def mail_status():
    """10.0 : diagnostic des e-mails, sans aucun secret — ce qui est réglé dans Render et le dernier envoi réussi ou raté."""
    await load_mail_state()
    sm, rs = smtp_settings(), resend_settings()
    gm = await mailer_doc()
    pause = max(0, int(MAIL_STATE["smtp_skip_until"] - time.time()))
    return {"ready": bool(gm.get("refresh")) or sm["ready"] or rs["ready"],
            "gmail": {"linked": bool(gm.get("refresh")), "from": mask_email(gm.get("email") or "") or None},
            "smtp": {"configured": sm["ready"], "user_set": bool(sm["user"]), "password_set": bool(sm["password"]),
                     "host": sm["host"], "port": sm["port"], "from": mask_email(smtp_from()) if sm["ready"] else None,
                     "paused_seconds": pause, "problems": sm["problems"]},
            "resend": {"configured": rs["ready"], "from": mask_email(rs["from"]) if rs["ready"] else None,
                       "test_sender": rs["test_sender"], "problems": rs["problems"]},
            "last_ok": MAIL_STATE["last_ok"], "last_fail": MAIL_STATE["last_fail"],
            "hint": mail_hint(sm, rs, MAIL_STATE["last_fail"])}


def new_code() -> dict:
    """Code à 6 chiffres, valable 30 min, gardé haché."""
    code = f"{secrets.randbelow(1_000_000):06d}"
    return {"h": hashlib.sha256(code.encode()).hexdigest(), "x": time.time() + 1800, "n": 0, "code": code}


def code_ok(stored: Optional[dict], code: str) -> bool:
    return bool(stored and stored.get("x", 0) > time.time() and stored.get("n", 0) < 5
                and hmac.compare_digest(stored.get("h", ""), hashlib.sha256((code or "").strip().encode()).hexdigest()))


VERIFY_GAP = 60      # 10.0 : un mail de confirmation par minute au plus…
VERIFY_HOURLY = 5    # … et cinq par heure


def resend_wait(sent: List[float], now: float) -> int:
    """Secondes à attendre avant de pouvoir renvoyer le code de confirmation (0 : tout de suite)."""
    recent = sorted(t for t in (sent or []) if t > now - 3600)
    if recent and now - recent[-1] < VERIFY_GAP:
        return int(VERIFY_GAP - (now - recent[-1])) + 1
    if len(recent) >= VERIFY_HOURLY:
        return int(recent[0] + 3600 - now) + 1
    return 0


async def send_verify_code(acc: dict) -> dict:
    """Envoie un nouveau code de confirmation. Le code précédent reste bon (le mail d'avant arrive parfois en retard).
    Retient l'heure et le résultat de l'envoi (« Le mail est parti à 9:40 » dans l'appli)."""
    c = new_code()
    now = time.time()
    res = await send_mail_info(acc["email"], f"{c['code']} : votre code OptiGo",
                               f"Bonjour {acc.get('name', '')},\n\nVoici le code pour confirmer votre adresse : <b>{c['code']}</b>\n\n"
                               "Il est valable 30 minutes. Si vous n'avez pas créé de compte, ignorez ce message.")
    mail = {"at": datetime.now(timezone.utc).isoformat(), "ok": res["ok"], "via": res["via"]}
    sends = [t for t in acc.get("verify_sends", []) if t > now - 3600][-9:] + [now]
    upd = {"verify": {k: v for k, v in c.items() if k != "code"}, "verify_mail": mail, "verify_sends": sends}
    if acc.get("verify") and acc["verify"].get("x", 0) > now:
        upd["verify_old"] = acc["verify"]
    await db.accounts.update_one({"_id": acc["_id"]}, {"$set": upd})
    acc.update(upd)
    return {**res, "sent_at": mail["at"]}


class CodeIn(BaseModel):
    code: str = Field(min_length=4, max_length=12)


class ResetRequestIn(BaseModel):
    email: str


class ResetConfirmIn(BaseModel):
    email: str
    code: str = Field(min_length=4, max_length=12)
    password: str = Field(min_length=8, max_length=200)


class SignupIn(BaseModel):
    email: str
    password: str = Field(min_length=8, max_length=200)
    name: str = Field(min_length=1, max_length=40)


class LoginIn(BaseModel):
    email: str
    password: str = Field(max_length=200)


class BirthdayIn(BaseModel):
    day: int = Field(ge=1, le=31)
    month: int = Field(ge=1, le=12)
    year: Optional[int] = Field(default=None, ge=1900, le=2100)


class AccountUpdate(BaseModel):
    name: Optional[str] = Field(default=None, min_length=1, max_length=40)
    prefs: Optional[dict] = None                     # apparence, notifications… (petit dictionnaire libre)
    avatar: Optional[str] = Field(default=None, max_length=6_000_000)  # photo (base64) ; "" : la retirer
    birthday: Optional[BirthdayIn] = None            # son anniversaire : il s'ajoute aux écrans du compte et partagés
    clear_birthday: bool = False
    city: Optional[str] = Field(default=None, max_length=40)
    bio: Optional[str] = Field(default=None, max_length=80)  # un petit mot sur soi
    color: Optional[str] = Field(default=None, pattern=r"^#[0-9A-Fa-f]{6}$")
    auto_backup: Optional[bool] = None  # 10.0 : une copie des réglages de ses écrans, chaque jour, sur le serveur
    last_device: Optional[str] = Field(default=None, pattern=r"^[A-Z0-9]{6}$")  # V11 suite : le dernier écran ouvert


class PasswordIn(BaseModel):
    old: str = Field(max_length=200)
    new: str = Field(min_length=8, max_length=200)


class AccountDeviceIn(BaseModel):
    device_id: str
    name: str = Field(default="", max_length=40)


class ShareIn(BaseModel):
    email: str


async def current_account(authorization: Optional[str]) -> dict:
    await account_secret()
    tok = authorization[7:] if authorization and authorization.lower().startswith("bearer ") else None
    t = read_token(tok)
    if not t:
        raise HTTPException(401, "Connexion nécessaire")
    acc = await db.accounts.find_one({"_id": ObjectId(t["a"])})
    if not acc or acc.get("ver", 0) != t.get("v", 0):
        raise HTTPException(401, "Connexion nécessaire")
    return acc


async def account_public(acc: dict) -> dict:
    owned = acc.get("devices", [])
    shared = []
    # V11 (Q01) : les écrans partagés à cette adresse seulement une fois l'adresse confirmée
    async for doc in db.devices.find({"shares.email": acc["email"] if acc.get("verified") else "\x00"}, {"device_id": 1, "shares": 1}):
        if any(d["id"] == doc["device_id"] for d in owned):
            continue
        by = next((sh.get("by", "") for sh in doc.get("shares", []) if sh.get("email") == acc["email"]), "")
        shared.append({"id": doc["device_id"], "name": f"Écran de {by}" if by else "Écran partagé", "by": by})
    return {"email": acc["email"], "name": acc.get("name", ""), "created_at": acc.get("created_at"),
            "devices": [{"id": d["id"], "name": d.get("name") or "Mon écran"} for d in owned],
            "shared": shared, "prefs": acc.get("prefs", {}),
            "avatar": acc.get("avatar"), "birthday": acc.get("birthday"), "city": acc.get("city", ""),
            "bio": acc.get("bio", ""), "color": acc.get("color"),
            "email_verified": bool(acc.get("verified")), "mail_ready": mail_ready(),
            # 10.0 : le dernier mail de confirmation (parti ou non, et quand), l'attente avant « Renvoyer », la sauvegarde
            "verify_mail": None if acc.get("verified") else acc.get("verify_mail"),
            "verify_wait": 0 if acc.get("verified") else resend_wait(acc.get("verify_sends", []), time.time()),
            "auto_backup": acc.get("auto_backup", True), "backup_at": acc.get("backup_at"),
            # V11 suite (point 11) : en se connectant sur un autre téléphone, on rouvre ce dernier écran
            "last_device": acc.get("last_device")}


def avatar_jpeg(b64: str) -> str:
    """Photo de profil : carrée, 256 px, en JPEG (une vingtaine de Ko), prête à afficher (data URL)."""
    import base64
    import io
    from PIL import Image, ImageOps
    img = Image.open(io.BytesIO(base64.b64decode(b64.split(",")[-1])))
    img = ImageOps.fit(ImageOps.exif_transpose(img).convert("RGB"), (256, 256), Image.LANCZOS)
    out = io.BytesIO()
    img.save(out, "JPEG", quality=82)
    return "data:image/jpeg;base64," + base64.b64encode(out.getvalue()).decode()


async def spread_birthday(acc: dict) -> None:
    """Son anniversaire sur tous ses écrans (et ceux qu'on lui a partagés) : une ligne « acc-… » par écran, tenue à jour."""
    aid = f"acc-{acc['_id']}"[:40]
    b = acc.get("birthday")
    ids = [d["id"] for d in acc.get("devices", [])]
    async for doc in db.devices.find({"shares.email": acc["email"] if acc.get("verified") else "\x00"}, {"device_id": 1}):
        ids.append(doc["device_id"])
    for did in dict.fromkeys(ids):
        doc = await db.devices.find_one({"device_id": did})
        if not doc:
            continue
        lst = [x for x in doc.get("birthdays", []) if x.get("id") != aid]
        if b and acc.get("name"):
            lst.append({"id": aid, "name": acc["name"][:40], "day": b["day"], "month": b["month"], "year": b.get("year")})
        await db.devices.update_one({"device_id": did}, {"$set": {"birthdays": lst[-300:]}})


def _auth_out(acc: dict) -> dict:
    return {"token": make_token(str(acc["_id"]), acc["email"], acc.get("ver", 0))}


@api_router.post("/account/signup")
async def signup(body: SignupIn):
    await account_secret()
    email = clean_email(body.email)
    if await db.accounts.find_one({"email": email}):
        raise HTTPException(409, "Un compte existe déjà avec cette adresse")
    doc = {"email": email, "name": body.name.strip(), "pw": hash_password(body.password), "ver": 0,
           "created_at": datetime.now(timezone.utc).isoformat(), "devices": [], "prefs": {}}
    res = await db.accounts.insert_one(doc)
    acc = await db.accounts.find_one({"_id": res.inserted_id})
    await send_verify_code(acc)
    return {**_auth_out(acc), "account": await account_public(acc)}


@api_router.post("/account/login")
async def login(body: LoginIn, request: Request = None):
    await account_secret()
    email = clean_email(body.email)
    ip = caller_ip(request) if request is not None else "?"
    fails = [t for t in _login_fails.get(email, []) if t > time.time() - 600]
    if len(fails) >= 10 or (not guard.local(ip) and _login_ip.blocked(ip)):
        raise HTTPException(429, "Trop d'essais : réessayez dans 10 minutes")
    acc = await db.accounts.find_one({"email": email})
    if not acc or not password_ok(body.password, acc.get("pw", "")):
        _login_fails[email] = fails + [time.time()]
        _login_ip.hit(ip)
        raise HTTPException(401, "E-mail ou mot de passe incorrect")
    _login_fails.pop(email, None)
    if acc.get("verified"):  # prévenir d'une connexion (on la voit si ce n'est pas nous)
        asyncio.create_task(send_mail(email, "Nouvelle connexion à votre compte OptiGo",
                                      f"Bonjour {acc.get('name', '')},\n\nUn téléphone vient de se connecter à votre compte "
                                      f"(le {datetime.now(PARIS).strftime('%d/%m à %H:%M')}).\n\nSi ce n'est pas vous : "
                                      "changez votre mot de passe dans l'appli (Compte), puis « Déconnecter les autres appareils »."))
    return {**_auth_out(acc), "account": await account_public(acc)}


@api_router.post("/account/verify")
async def verify_email(body: CodeIn, authorization: Optional[str] = Header(default=None)):
    acc = await current_account(authorization)
    v = acc.get("verify")
    if not code_ok(v, body.code) and not code_ok(acc.get("verify_old"), body.code):  # 10.0 : le code du mail d'avant marche aussi
        if v:
            await db.accounts.update_one({"_id": acc["_id"]}, {"$set": {"verify.n": v.get("n", 0) + 1}})
        raise HTTPException(400, "Code incorrect ou expiré")
    await db.accounts.update_one({"_id": acc["_id"]}, {"$set": {"verified": True}, "$unset": {"verify": "", "verify_old": "", "verify_mail": ""}})
    acc["verified"] = True
    return await account_public(acc)
    _acc_state.pop(str(acc["_id"]), None)  # V11 (Q01) : pris en compte tout de suite


@api_router.post("/account/verify/send")
@api_router.post("/account/verify/resend")
async def verify_resend(authorization: Optional[str] = Header(default=None)):
    """Renvoyer le mail de confirmation (10.0 : /account/verify/resend ; l'ancienne adresse reste). Au plus un envoi par
    minute et cinq par heure : au-delà, rien ne part et la réponse dit combien de secondes attendre."""
    acc = await current_account(authorization)
    if acc.get("verified"):
        return {"sent": False, "verified": True}
    wait = resend_wait(acc.get("verify_sends", []), time.time())
    if wait:
        return {"sent": False, "retry_after": wait, "mail_ready": mail_ready(), "error": f"Patientez {wait} s avant de renvoyer le code"}
    r = await send_verify_code(acc)
    return {"sent": r["ok"], "via": r["via"], "sent_at": r["sent_at"], "error": r["error"], "mail_ready": mail_ready(),
            "retry_after": resend_wait(acc.get("verify_sends", []), time.time())}


@api_router.post("/account/reset/request")
async def reset_request(body: ResetRequestIn):
    """Mot de passe oublié : un code par e-mail. La réponse est la même que le compte existe ou non."""
    email = clean_email(body.email)
    acc = await db.accounts.find_one({"email": email})
    if acc and (acc.get("reset") or {}).get("t", 0) < time.time() - 60:  # au plus un e-mail par minute
        c = new_code()
        await db.accounts.update_one({"_id": acc["_id"]}, {"$set": {"reset": {**{k: v for k, v in c.items() if k != "code"}, "t": time.time()}}})
        await send_mail(email, f"{c['code']} : réinitialiser votre mot de passe",
                        f"Bonjour {acc.get('name', '')},\n\nVoici votre code pour choisir un nouveau mot de passe : <b>{c['code']}</b>\n\n"
                        "Il est valable 30 minutes. Si vous n'avez rien demandé, ignorez ce message : votre mot de passe ne change pas.")
    return {"ok": True, "mail_ready": mail_ready()}


@api_router.post("/account/reset/confirm")
async def reset_confirm(body: ResetConfirmIn):
    email = clean_email(body.email)
    acc = await db.accounts.find_one({"email": email})
    r = (acc or {}).get("reset")
    if not acc or not code_ok(r, body.code):
        if acc and r:
            await db.accounts.update_one({"_id": acc["_id"]}, {"$inc": {"reset.n": 1}})
        raise HTTPException(400, "Code incorrect ou expiré")
    ver = acc.get("ver", 0) + 1  # tous les téléphones connectés doivent se reconnecter
    await db.accounts.update_one({"_id": acc["_id"]}, {"$set": {"pw": hash_password(body.password), "ver": ver, "verified": True},
                                                       "$unset": {"reset": ""}})
    acc.update(ver=ver, verified=True)
    return {**_auth_out(acc), "account": await account_public(acc)}
    _acc_state.pop(str(acc["_id"]), None)  # V11 (Q01) : pris en compte tout de suite


class MailCodeIn(BaseModel):
    email: str


class MailCodeConfirmIn(BaseModel):
    email: str
    code: str = Field(min_length=4, max_length=12)
    name: str = Field(default="", max_length=40)


@api_router.post("/account/code")
async def mail_code_request(body: MailCodeIn, request: Request = None):
    """8.0 : se connecter (ou créer son compte) avec un code reçu par e-mail, sans mot de passe à retenir."""
    await account_secret()
    email = clean_email(body.email)
    if not mail_ready():
        raise HTTPException(503, "L'envoi d'e-mails n'est pas activé sur le serveur")
    rec = await db.mail_codes.find_one({"_id": email}) or {}
    if rec.get("t", 0) > time.time() - 45:  # un e-mail toutes les 45 s au plus
        raise HTTPException(429, "Un code vient d'être envoyé : patientez un instant")
    ip = caller_ip(request) if request is not None else "?"
    if _mail_codes_mail.blocked(email) or (not guard.local(ip) and _mail_codes_ip.blocked(ip)) or _code_fails_mail.blocked(email):
        raise HTTPException(429, "Trop de codes demandés : réessayez dans une heure")
    _mail_codes_mail.hit(email)
    _mail_codes_ip.hit(ip)
    c = new_code()
    await db.mail_codes.update_one({"_id": email}, {"$set": {**{k: v for k, v in c.items() if k != "code"}, "t": time.time()}}, upsert=True)
    acc = await db.accounts.find_one({"email": email})
    hello = f"Bonjour {acc.get('name', '')}," if acc else "Bonjour,"
    ok = await send_mail(email, f"{c['code']} : votre code OptiGo",
                         f"{hello}\n\nVoici votre code pour {'vous connecter' if acc else 'créer votre compte'} : <b>{c['code']}</b>\n\n"
                         "Il est valable 30 minutes. Si vous n'avez rien demandé, ignorez ce message.")
    if not ok:
        raise HTTPException(502, "L'e-mail n'est pas parti : réessayez dans un instant")
    return {"sent": True, "exists": bool(acc)}


@api_router.post("/account/code/confirm")
async def mail_code_confirm(body: MailCodeConfirmIn):
    await account_secret()
    email = clean_email(body.email)
    rec = await db.mail_codes.find_one({"_id": email})
    if _code_fails_mail.blocked(email) or not code_ok(rec, body.code):
        if rec:
            await db.mail_codes.update_one({"_id": email}, {"$inc": {"n": 1}})
            _code_fails_mail.hit(email)
        raise HTTPException(400, "Code incorrect ou expiré")
    await db.mail_codes.delete_one({"_id": email})
    acc = await db.accounts.find_one({"email": email})
    if not acc:  # premier passage : le compte est créé (l'e-mail est confirmé, puisque le code y est arrivé)
        doc = {"email": email, "name": (body.name or email.split("@")[0]).strip()[:40], "pw": hash_password(secrets.token_urlsafe(24)),
               "ver": 0, "verified": True, "created_at": datetime.now(timezone.utc).isoformat(), "devices": [], "prefs": {}}
        res = await db.accounts.insert_one(doc)
        acc = await db.accounts.find_one({"_id": res.inserted_id})
    elif not acc.get("verified"):
        # V11 (Q01) : la vraie propriétaire de l'adresse arrive. Un compte jamais confirmé a pu être créé par quelqu'un
        # d'autre avec son adresse : ses sessions sont fermées et son mot de passe ne sert plus
        ver = acc.get("ver", 0) + 1
        await db.accounts.update_one({"_id": acc["_id"]}, {"$set": {"verified": True, "ver": ver, "pw": hash_password(secrets.token_urlsafe(24))}})
        acc.update(verified=True, ver=ver)
        _acc_state.pop(str(acc["_id"]), None)
    return {**_auth_out(acc), "account": await account_public(acc)}


@api_router.post("/account/logout_others")
async def logout_others(authorization: Optional[str] = Header(default=None)):
    """Déconnecte tous les autres téléphones (et le site) ; celui-ci reçoit un nouveau jeton."""
    acc = await current_account(authorization)
    ver = acc.get("ver", 0) + 1
    await db.accounts.update_one({"_id": acc["_id"]}, {"$set": {"ver": ver}})
    acc["ver"] = ver
    _acc_state.pop(str(acc["_id"]), None)  # V11 (Q01) : pris en compte tout de suite
    return _auth_out(acc)


@api_router.get("/account")
async def get_account(authorization: Optional[str] = Header(default=None)):
    acc = await current_account(authorization)
    await auto_backup(acc)  # 10.0 : une fois par jour au plus, la copie des réglages de ses écrans
    return await account_public(acc)


@api_router.put("/account")
async def update_account(body: AccountUpdate, authorization: Optional[str] = Header(default=None)):
    acc = await current_account(authorization)
    upd = {}
    if body.name is not None:
        upd["name"] = body.name.strip()
    if body.prefs is not None:
        if len(json.dumps(body.prefs)) > 4000:
            raise HTTPException(422, "Préférences trop longues")
        upd["prefs"] = body.prefs
    if body.avatar is not None:
        try:
            upd["avatar"] = avatar_jpeg(body.avatar) if body.avatar else None
        except Exception:
            raise HTTPException(422, "Image illisible")
    if body.birthday is not None:
        upd["birthday"] = body.birthday.model_dump()
    if body.clear_birthday:
        upd["birthday"] = None
    for k in ("city", "bio", "color"):
        if getattr(body, k) is not None:
            upd[k] = getattr(body, k).strip()
    if body.auto_backup is not None:
        upd["auto_backup"] = body.auto_backup
    if body.last_device is not None:
        upd["last_device"] = body.last_device
    if upd:
        await db.accounts.update_one({"_id": acc["_id"]}, {"$set": upd})
        acc.update(upd)
    if "birthday" in upd or "name" in upd:
        await spread_birthday(acc)
    return await account_public(acc)


@api_router.post("/account/password")
async def change_password(body: PasswordIn, authorization: Optional[str] = Header(default=None)):
    acc = await current_account(authorization)
    if not password_ok(body.old, acc.get("pw", "")):
        raise HTTPException(401, "Mot de passe actuel incorrect")
    ver = acc.get("ver", 0) + 1  # les autres téléphones devront se reconnecter
    await db.accounts.update_one({"_id": acc["_id"]}, {"$set": {"pw": hash_password(body.new), "ver": ver}})
    acc["ver"] = ver
    _acc_state.pop(str(acc["_id"]), None)  # V11 (Q01) : pris en compte tout de suite
    return _auth_out(acc)


class DeleteAccountIn(BaseModel):
    email: str
    password: str = Field(default="", max_length=200)
    # V14 (sécurité, point 11) : un compte créé avec un code par e-mail (8.0) n'a pas de mot de passe connu de son
    # propriétaire ; il prouve que c'est lui avec un code reçu à son adresse (POST /account/code)
    code: str = Field(default="", max_length=12)


@api_router.post("/account/delete")
async def delete_account(body: DeleteAccountIn, authorization: Optional[str] = Header(default=None)):
    acc = await current_account(authorization)
    if clean_email(body.email) != acc["email"]:
        raise HTTPException(401, "Mot de passe incorrect")
    if body.code:
        rec = await db.mail_codes.find_one({"_id": acc["email"]})
        if _code_fails_mail.blocked(acc["email"]) or not code_ok(rec, body.code):
            if rec:
                await db.mail_codes.update_one({"_id": acc["email"]}, {"$inc": {"n": 1}})
                _code_fails_mail.hit(acc["email"])
            raise HTTPException(401, "Code incorrect ou expiré")
        await db.mail_codes.delete_one({"_id": acc["email"]})
    elif not password_ok(body.password, acc.get("pw", "")):
        raise HTTPException(401, "Mot de passe incorrect")
    aid = str(acc["_id"])
    # V14 (point 11) : son anniversaire quitte aussi les écrans où il avait été recopié (le sien et ceux qu'on lui partage)
    acc["birthday"] = None
    await spread_birthday(acc)
    async for doc in db.devices.find({"account_ids": aid}, {"device_id": 1, "account_ids": 1}):
        await db.devices.update_one({"_id": doc["_id"]}, {"$set": {"account_ids": [x for x in doc.get("account_ids", []) if x != aid]}})
    await db.backups.delete_many({"account_id": aid})  # 10.0 : ses sauvegardes automatiques partent avec lui
    await db.accounts.delete_one({"_id": acc["_id"]})
    _acc_state.pop(str(acc["_id"]), None)  # V11 (Q01) : pris en compte tout de suite
    return {"deleted": True}


@api_router.post("/account/devices")
async def link_device(body: AccountDeviceIn, request: Request = None, authorization: Optional[str] = Header(default=None),
                      x_pin: Optional[str] = Header(default=None)):
    """Relie un écran au compte (avec son code PIN s'il en a un) : on le retrouvera sur tous ses téléphones."""
    acc = await current_account(authorization)
    dev = await load_device(body.device_id, request)
    check_pin(dev, x_pin)
    aid = str(acc["_id"])
    if aid not in dev.account_ids:
        dev.account_ids.append(aid)
        await db.devices.update_one({"_id": ObjectId(dev.id)}, {"$set": {"account_ids": dev.account_ids[-20:]}})
    devices = [d for d in acc.get("devices", []) if d["id"] != dev.device_id]
    old = next((d for d in acc.get("devices", []) if d["id"] == dev.device_id), None)
    devices.append({"id": dev.device_id, "name": body.name.strip() or (old or {}).get("name") or "Mon écran"})
    acc["devices"] = devices[-20:]
    await db.accounts.update_one({"_id": acc["_id"]}, {"$set": {"devices": acc["devices"]}})
    if acc.get("birthday"):
        await spread_birthday(acc)
    return await account_public(acc)


@api_router.delete("/account/devices/{device_id}")
async def unlink_device(device_id: str, authorization: Optional[str] = Header(default=None)):
    """Retire un écran du compte ; si on l'avait reçu en partage, le partage s'arrête."""
    acc = await current_account(authorization)
    device_id = device_id.upper()
    aid = str(acc["_id"])
    acc["devices"] = [d for d in acc.get("devices", []) if d["id"] != device_id]
    await db.accounts.update_one({"_id": acc["_id"]}, {"$set": {"devices": acc["devices"]}})
    doc = await db.devices.find_one({"device_id": device_id})
    if doc:
        await db.devices.update_one({"device_id": device_id}, {"$set": {
            "account_ids": [x for x in doc.get("account_ids", []) if x != aid],
            "shares": [sh for sh in doc.get("shares", []) if sh.get("email") != acc["email"]]}})
    return await account_public(acc)


@api_router.post("/devices/{device_id}/share")
async def share_device(device_id: str, body: ShareIn, request: Request = None, x_pin: Optional[str] = Header(default=None),
                       authorization: Optional[str] = Header(default=None)):
    """Partage l'écran avec quelqu'un, par son e-mail : il apparaît dans son appli dès qu'il se connecte."""
    dev = await load_device(device_id, request)
    check_pin(dev, x_pin)
    email = clean_email(body.email)
    by = ""
    t = read_token(authorization[7:]) if authorization and authorization.lower().startswith("bearer ") else None
    if t:
        me = await db.accounts.find_one({"_id": ObjectId(t["a"])})
        by = (me or {}).get("name", "")
        if me and me["email"] == email:
            raise HTTPException(422, "C'est votre propre adresse")
    if not any(sh.email == email for sh in dev.shares):
        if len(dev.shares) >= 20:
            raise HTTPException(422, "Trop de partages")
        dev.shares.append(Share(email=email, by=by))
        await db.devices.update_one({"_id": ObjectId(dev.id)}, {"$set": {"shares": [sh.model_dump() for sh in dev.shares]}})
    return device_public(dev)


@api_router.delete("/devices/{device_id}/share/{email}")
async def unshare_device(device_id: str, email: str, request: Request = None, x_pin: Optional[str] = Header(default=None)):
    dev = await load_device(device_id, request)
    check_pin(dev, x_pin)
    email = email.strip().lower()
    dev.shares = [sh for sh in dev.shares if sh.email != email]
    await db.devices.update_one({"_id": ObjectId(dev.id)}, {"$set": {"shares": [sh.model_dump() for sh in dev.shares]}})
    return device_public(dev)


# ---------------------------------------------------------------- 10.0 : supprimer un écran, vraiment
# Avant : « supprimer » retirait l'écran de la liste du téléphone, mais tout restait sur le serveur (réglages, photo,
# dessin, son, partages, place dans les comptes), et le premier téléphone qui l'avait gardé le recréait aussitôt
# (POST /devices/{code}). Maintenant tout est effacé et le code est noté « supprimé » (collection deleted_devices) :
#  - les téléphones reçoivent 410 et le retirent de leur liste (et en choisissent un autre) ;
#  - l'objet reçoit l'état d'un écran jamais réglé (state « not_configured ») : tous ses programmes, le n°23 compris,
#    le dessinent comme l'écran d'association (QR code et code) ; ses réveils sont vidés ;
#  - scanner ce QR code, ou taper ce code (« Rejoindre un écran »), réassocie l'objet, tout neuf.
ONLINE_MINUTES = 20  # « à jour » : vu depuis moins de 20 min (une horloge ne se connecte que toutes les 15 min)


async def device_deleted(device_id: str) -> bool:
    return bool(await db.deleted_devices.find_one({"_id": (device_id or "").upper()}))


async def reclaim_device(device_id: str) -> Device:
    """Un écran supprimé, réassocié : il repart de zéro, sous le même code."""
    did = device_id.upper()
    if not await db.devices.find_one({"device_id": did}):
        try:
            await db.devices.insert_one(Device(device_id=did).to_mongo())
        except Exception:  # noqa: BLE001  deux téléphones en même temps : l'autre l'a déjà recréé
            _quiet()  # V14 (STAB-01) : comptée, plus avalée sans trace
            pass
    await db.deleted_devices.delete_one({"_id": did})
    return Device.from_mongo(await db.devices.find_one({"device_id": did}))


def pairing_payload(device_id: str, now: datetime) -> dict:
    """Ce que reçoit l'objet d'un écran supprimé : l'état d'un écran jamais réglé. Le programme de l'objet (n°23 et
    avant) dessine alors l'écran d'association (drawPairing : QR code « QUAIDHEURE:code » et le code en grand).
    Pas de réveil, ni photo, ni son, ni batterie ; une visite toutes les 2 minutes pour voir s'il est réassocié."""
    tz = "Europe/Paris"
    return {
        "display_mode": "transport", "state": "not_configured", "screen_on": True, "deleted": True,
        "profile": "home", "clock_style": "digital", "home_on": False,
        "battery": {**battery_view(None), "show": False, "display": "never", "style": "barres", "percent": False},
        "screen": {"corners": SCREEN_CORNERS["soft"], "refresh": 120, "clean": 60, "font": "helvetica", "size": "normal",
                   "light_sensor": False, "cards": "discret"},
        "picture": None, "music": None, "transport_style": "epure", "london_light": False, "sound_test": None,
        "clock_options": ClockOptions().model_dump(), "dark": False, "sun": None, "moon": None, "day_band": None,
        "away": None, "qr": None, "update": None, "paused": False, "pause_minutes_left": None,
        "clock": clock_view(now, tz), "alarm": {**Alarm().model_dump(), "enabled": False}, "alarms": [],
        "next_switch": None, "message": None, "disruption": None, "night": None, "time": hhmm(now.astimezone(ZoneInfo(tz))),
        "quiet_end": None, "station": None, "line": None, "line_color": None, "direction": None, "next_minutes": None,
        "next_time": None, "leave_in_minutes": None, "next_departures": [], "city": "Paris", "timezone": tz,
        "temperature": None, "weather_code": None, "weather_icon": None, "weather_mode": "now", "weather_day": None,
        "weather_halves": [], "weather_hourly": [],
        "show": {"time": True, "weather": False, "departures": False, "walking": False},
        "grid": {"cols": GRID_COLS, "rows": GRID_ROWS}, "custom_layout": False, "widgets": [], "alert_banner": None,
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
    return {"online": ago < ONLINE_MINUTES, "minutes_ago": ago}


def may_delete(dev: Device, account_id: Optional[str], pin: Optional[str]) -> bool:
    """Qui peut supprimer un écran : s'il est relié à des comptes, l'un d'eux (ou qui a son code PIN) ; sinon, comme pour
    le régler, qui a son code (le code PIN, s'il y en a un, est vérifié avant par check_pin)."""
    if not dev.account_ids:
        return True
    if account_id and account_id in dev.account_ids:
        return True
    return bool(dev.pin_hash and pin and pin_hash(dev.device_id, pin) == dev.pin_hash)


async def caller_account_id(authorization: Optional[str]) -> Optional[str]:
    if not authorization:
        return None
    try:
        return str((await current_account(authorization))["_id"])
    except HTTPException:
        return None


def device_traces(dev: Device) -> dict:
    """Ce qui disparaîtra avec l'écran (la feuille « Supprimer… » de l'appli le dit exactement)."""
    return {**backup_summary(dev.model_dump(by_alias=True)),
            "photo": bool(dev.photo_version), "drawing": bool(dev.drawing_version), "sound": bool(dev.sound_file),
            "members": len(dev.members), "shares": len(dev.shares), "accounts": len(dev.account_ids),
            "google": bool(dev.google and dev.google.refresh_token), "paired": dev.last_seen is not None,
            "firmware": dev.firmware_version, **seen_state(dev.last_seen)}


def forget_device_caches(did: str) -> None:
    """Les traces gardées en mémoire par le serveur (en direct, Google, Gmail, essais de code PIN…)."""
    for d in (_live, _pin_fails, _upgrade_tried, _gmail_cache, _google_access):
        d.pop(did, None)
    for k in [k for k in _google_cache if k[0] == did]:
        _google_cache.pop(k, None)
    for k in [k for k, v in _google_states.items() if v and v[0] == did]:
        _google_states.pop(k, None)


async def _delete_many(coll, q: dict) -> int:
    r = await coll.delete_many(q)
    return int(getattr(r, "deleted_count", 0) or 0)


async def erase_device(dev: Device) -> dict:
    """Efface tout ce qui touche à l'écran : ses réglages (lieux, lignes, cases, réveils…), sa photo, son dessin, son
    son, ses sauvegardes, ses partages, sa place dans chaque compte ; rend l'accès à Google. Le code est noté supprimé."""
    did = dev.device_id
    if dev.google and dev.google.refresh_token:
        try:
            async with httpx.AsyncClient(timeout=8) as c:
                await c.post("https://oauth2.googleapis.com/revoke", params={"token": dev.google.refresh_token})
        except Exception:  # noqa: BLE001
            _quiet()  # V14 (STAB-01) : comptée, plus avalée sans trace
            pass
    # le code est noté supprimé AVANT d'effacer : l'objet ne voit jamais « Code inconnu » entre les deux
    await db.deleted_devices.update_one({"_id": did}, {"$set": {"at": datetime.now(timezone.utc).isoformat()}}, upsert=True)
    out = {"pictures": await _delete_many(db.pictures, {"device_id": did}),
           "sounds": await _delete_many(db.sounds, {"device_id": did}),
           "backups": await _delete_many(db.backups, {"device_id": did}),
           "shares": len(dev.shares), "members": len(dev.members), "accounts": 0}
    async for acc in db.accounts.find({"devices.id": did}, {"devices": 1}):
        await db.accounts.update_one({"_id": acc["_id"]}, {"$set": {"devices": [d for d in acc.get("devices", []) if d.get("id") != did]}})
        out["accounts"] += 1
    await db.devices.delete_one({"device_id": did})
    forget_device_caches(did)
    logger.info("écran supprimé : %s", out)
    return out


@api_router.get("/devices/{device_id}/traces")
async def device_traces_route(device_id: str, request: Request = None, x_pin: Optional[str] = Header(default=None),
                              authorization: Optional[str] = Header(default=None)):
    """Avant de supprimer : ce qui va disparaître, et si ce téléphone a le droit de le faire."""
    dev = await load_device(device_id, request)
    check_pin(dev, x_pin)
    return {**device_traces(dev), "can_delete": may_delete(dev, await caller_account_id(authorization), x_pin)}


@api_router.delete("/devices/{device_id}")
async def delete_device(device_id: str, request: Request = None, x_pin: Optional[str] = Header(default=None),
                        authorization: Optional[str] = Header(default=None)):
    """10.0 : supprime l'écran pour de bon (voir plus haut). On ne peut pas l'annuler."""
    try:
        dev = await load_device(device_id, request)
    except HTTPException as e:
        if e.status_code == 410:  # déjà supprimé (par un autre téléphone) : c'est fait
            return {"deleted": True, "device_id": device_id.upper(), "already": True}
        raise
    check_pin(dev, x_pin)
    if not may_delete(dev, await caller_account_id(authorization), x_pin):
        raise HTTPException(401, "Connectez-vous au compte qui a relié cet écran pour le supprimer")
    return {"deleted": True, "device_id": dev.device_id, "erased": await erase_device(dev)}


class ScreensIn(BaseModel):
    ids: List[str] = Field(default_factory=list, max_length=30)
    pins: dict[str, str] = Field(default_factory=dict)


def pin_try(did: str, stored: Optional[str], pin: Optional[str]) -> bool:
    """Code PIN essayé hors de check_pin : les erreurs comptent aussi (10 erreurs → 10 min de pause)."""
    if not stored or not pin:
        return False
    fails = [t for t in _pin_fails.get(did, []) if t > time.time() - 86400]
    if guard.pin_locked(fails):
        return False
    if hmac.compare_digest(pin_hash(did, pin), stored):
        return True
    _pin_fail(did, fails)
    return False


@api_router.post("/screens/state")
async def screens_state(body: ScreensIn, request: Request = None):
    """10.0 : l'état des écrans de la liste du téléphone en une requête (« à jour », « hors ligne depuis 2 j »), et ceux
    qui ont été supprimés (le téléphone les retire de sa liste). Un écran à code PIN reste muet sans son code."""
    caller = CALLER.get()
    out = []
    for did in dict.fromkeys((i or "").strip().upper() for i in body.ids):
        if not re.fullmatch(r"[A-Z0-9]{6}", did):
            continue
        doc = await db.devices.find_one({"device_id": did})
        if not doc:
            if await device_deleted(did):
                out.append({"id": did, "status": "deleted"})
            else:
                if request is not None:
                    note_unknown_code(caller_ip(request), did)
                out.append({"id": did, "status": "unknown"})
            continue
        ph = doc.get("pin_hash")
        mine = bool(caller and caller.get("a") and (caller["a"] in doc.get("account_ids", [])
                                                    or (caller.get("ok") and any(sh.get("email") == caller.get("e") for sh in doc.get("shares", [])))))
        if ph and not mine and not pin_try(did, ph, body.pins.get(did)):
            out.append({"id": did, "status": "locked"})
            continue
        out.append({"id": did, "status": "ok", "last_seen": doc.get("last_seen"), "battery_level": doc.get("battery_level"),
                    "firmware_version": doc.get("firmware_version"), "paired": doc.get("last_seen") is not None,
                    **seen_state(doc.get("last_seen"))})
    return {"screens": out}


# ---------------------------------------------------------------- V10 : rapports de plantage de l'appli (crashes.py)
class CrashIn(BaseModel):
    model_config = ConfigDict(extra="ignore")
    kind: str = Field("global", max_length=10)
    msg: str = Field("", max_length=400)
    stack: str = Field("", max_length=2500)
    where: str = Field("", max_length=200)
    version: str = Field("", max_length=40)
    os: str = Field("", max_length=40)
    count: int = Field(1, ge=1, le=99999)


class CrashesIn(BaseModel):
    crashes: List[CrashIn] = Field(default_factory=list, max_length=20)


_crash_budget = crashes.Budget()


@api_router.post("/crash")
async def crash_report(body: CrashesIn, request: Request):
    """Les plantages gardés par l'appli, envoyés au lancement suivant (frontend/src/crash.ts). Rien de personnel n'est
    reçu ni gardé (ni adresse internet, ni code d'écran) ; 30 jours au plus. Au-delà de 60 par heure et par adresse, les
    suivants sont ignorés (réponse « ok » quand même : l'appli les efface)."""
    n = _crash_budget.take(caller_ip(request), len(body.crashes))
    docs = [c for c in (crashes.clean(x.model_dump()) for x in body.crashes[:n]) if c]
    now = datetime.now(timezone.utc)
    for d in docs:
        d["created_at"] = now
    if docs:
        await db.crashes.insert_many(docs)
    return {"ok": True, "kept": len(docs)}


@api_router.get("/crash/summary")
async def crash_summary(days: int = Query(7, ge=1, le=30)):
    """Les plantages les plus fréquents des derniers jours, regroupés (pour le workflow « Diagnostic serveur »)."""
    since = datetime.now(timezone.utc) - timedelta(days=days)
    docs = await db.crashes.find({"created_at": {"$gte": since}}, {"_id": 0}).sort("created_at", -1).to_list(5000)
    return {"days": days, **crashes.summarize(docs)}


# ---------------------------------------------------------------- 10.0 : sauvegarde, export et restauration
# Un fichier JSON versionné : {format: "quaidheure-ecran", version: 1, exported_at, device: {code, name}, summary, config}.
# « config » : tout ce qui se règle sur l'écran (lieux, lignes, cases, réveils, horloge, apparence, son…). Restent
# toujours ceux de l'écran : son code, son code PIN, ses comptes, ses partages, sa famille, Google, la batterie, la
# photo, le dessin, le son importé, ce que le téléphone relaie (mails, messages, agenda, musique).
# Sauvegarde automatique (réglage du compte, active d'origine) : une copie par jour de chaque écran du compte, prise
# quand l'appli ouvre le compte ; les 3 dernières sont gardées, plus les 3 dernières « avant restauration ».
BACKUP_FORMAT = "quaidheure-ecran"
BACKUP_VERSION = 1
BACKUP_MAX_CHARS = 4_000_000
BACKUP_EVERY = 20 * 3600
BACKUP_KEEP = 3
BACKUP_SKIP = {"id", "device_id", "battery_level", "wifi_ok", "last_seen", "battery_log", "members", "account_ids", "shares",
               "google", "spotify", "pin_hash", "firmware_version", "firmware_update", "mail", "messages", "now_playing", "agenda",
               "agenda_updated", "sound_test_at", "show_qr_until", "paused_until", "night_skip_until", "screen_override_until", "photo_version",
               "drawing_until", "drawing_version", "sound_file", "phone_alarm", "created_at", "places_v", "message",
               "message_history"}


def backup_fields() -> List[str]:
    return [k for k in Device.model_fields if k not in BACKUP_SKIP]


def backup_summary(cfg: dict) -> dict:
    """Combien de lieux, de lignes, de cases, de réveils et d'anniversaires dans des réglages (dictionnaire)."""
    profs = cfg.get("profiles") if isinstance(cfg.get("profiles"), dict) else {}
    home = profs.get("home") if isinstance(profs.get("home"), dict) else {}
    lines = (1 if home.get("station") and home.get("line") else 0) + len(home.get("extras") or [])
    widgets = sum(len(p.get(k) or []) for p in profs.values() if isinstance(p, dict)
                  for k in ("widgets", "widgets_weekend", "home_widgets"))
    alarms = [a for a in (cfg.get("alarms") or []) if isinstance(a, dict) and a.get("enabled")]
    return {"places": len(cfg.get("places") or []), "lines": lines, "widgets": widgets, "alarms": len(alarms),
            "birthdays": len([b for b in (cfg.get("birthdays") or []) if isinstance(b, dict) and not str(b.get("id", "")).startswith("acc-")])}


def export_config(dev: Device, name: str = "") -> dict:
    cfg = dev.model_dump(by_alias=True, include=set(backup_fields()))
    return {"format": BACKUP_FORMAT, "version": BACKUP_VERSION, "app": "OptiGo",
            "exported_at": datetime.now(PARIS).isoformat(timespec="seconds"),
            "device": {"code": dev.device_id, "name": (name or "").strip()[:40]},
            "summary": backup_summary(cfg), "config": cfg}


def read_backup(raw: Any) -> dict:
    """Le contenu d'un fichier de sauvegarde — texte JSON, ou « data:…;base64,… » tel que le lit le téléphone — vérifié.
    ValueError avec une phrase claire si ce n'en est pas une (ou si elle vient d'une version plus récente)."""
    data = raw
    if isinstance(raw, str):
        s = raw.strip()
        if len(s) > BACKUP_MAX_CHARS:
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
    if not isinstance(data, dict) or data.get("format") != BACKUP_FORMAT or not isinstance(data.get("config"), dict):
        raise ValueError("Ce fichier n'est pas une sauvegarde OptiGo")
    v = data.get("version")
    if isinstance(v, bool) or not isinstance(v, int) or v < 1:
        raise ValueError("Sauvegarde sans numéro de version : elle ne peut pas être lue")
    if v > BACKUP_VERSION:
        raise ValueError("Sauvegarde faite par une version plus récente de l'appli : mettez l'appli à jour")
    return data


def restore_config(current: dict, cfg: dict) -> dict:
    """Les réglages d'une sauvegarde posés sur l'écran (document Mongo complet, vérifié). ValueError si elle est abîmée."""
    fields = backup_fields()
    merged = {**current, **{k: cfg[k] for k in fields if k in cfg}, "screen_override_until": None}
    snd = merged.get("sound")
    if isinstance(snd, dict) and snd.get("ringtone") == "fichier" and not current.get("sound_file"):
        merged["sound"] = {**snd, "ringtone": "bips"}  # le son importé n'est pas dans la sauvegarde
    try:
        dev = Device.model_validate(merged)
    except ValidationError as e:
        raise ValueError("Sauvegarde abîmée : certains réglages sont illisibles") from e
    return dev.to_mongo()


async def save_backup(dev: Device, kind: str, account_id: str = "", name: str = "") -> None:
    """Garde une copie des réglages de l'écran (« auto » ou « avant_restauration ») ; les 3 dernières de chaque sorte."""
    await db.backups.insert_one({"device_id": dev.device_id, "account_id": account_id, "kind": kind,
                                 "at": datetime.now(timezone.utc).isoformat(), "data": export_config(dev, name)})
    docs = [d async for d in db.backups.find({"device_id": dev.device_id, "kind": kind}, {"at": 1})]
    for d in sorted(docs, key=lambda d: d.get("at", ""), reverse=True)[BACKUP_KEEP:]:
        await db.backups.delete_one({"_id": d["_id"]})


async def auto_backup(acc: dict) -> None:
    """Sauvegarde automatique : au plus une fois toutes les 20 h, à l'ouverture du compte dans l'appli."""
    if not acc.get("auto_backup", True) or time.time() - acc.get("backup_ts", 0) < BACKUP_EVERY:
        return
    n = 0
    try:
        for d in acc.get("devices", []):
            doc = await db.devices.find_one({"device_id": d["id"]})
            if doc:
                await save_backup(Device.from_mongo(doc), "auto", str(acc["_id"]), d.get("name", ""))
                n += 1
        upd = {"backup_ts": time.time(), "backup_at": datetime.now(timezone.utc).isoformat() if n else acc.get("backup_at")}
        await db.accounts.update_one({"_id": acc["_id"]}, {"$set": upd})
        acc.update(upd)
    except Exception as e:  # noqa: BLE001
        logger.warning("sauvegarde automatique impossible : %s", e)


def _backup_key() -> bytes:
    return hmac.new(_SECRET["v"] or b"", b"sauvegarde", hashlib.sha256).digest()  # autre clé que les jetons de compte


def backup_token(device_id: str, name: str, ttl: int = 600) -> str:
    body = _b64(json.dumps({"d": device_id, "n": name[:40], "x": int(time.time()) + ttl}).encode())
    return f"{body}.{hmac.new(_backup_key(), body.encode(), hashlib.sha256).hexdigest()}"


def read_backup_token(tok: str) -> Optional[dict]:
    if not tok or "." not in tok or _SECRET["v"] is None:
        return None
    body, sig = tok.rsplit(".", 1)
    if not hmac.compare_digest(sig, hmac.new(_backup_key(), body.encode(), hashlib.sha256).hexdigest()):
        return None
    try:
        d = json.loads(base64.urlsafe_b64decode(body + "=" * (-len(body) % 4)))
    except Exception:  # noqa: BLE001
        _quiet()  # V14 (STAB-01) : comptée, plus avalée sans trace
        return None
    return d if d.get("x", 0) > time.time() else None


def backup_filename(name: str, code: str, day: str) -> str:
    slug = unicodedata.normalize("NFKD", name or "").encode("ascii", "ignore").decode().lower()
    slug = re.sub(r"[^a-z0-9]+", "-", slug).strip("-")[:30]
    return f"quaidheure-{slug or code.lower()}-{day}.json"


class BackupLinkIn(BaseModel):
    name: str = Field(default="", max_length=40)


class RestoreIn(BaseModel):
    file: Optional[str] = Field(default=None, max_length=BACKUP_MAX_CHARS)  # le fichier, en texte ou en « data:…;base64,… »
    backup: Optional[dict] = None                                         # ou son contenu déjà lu
    backup_id: Optional[str] = Field(default=None, max_length=40)        # ou une sauvegarde automatique du serveur
    apply: bool = False                                                   # False : seulement vérifier et résumer
    name: str = Field(default="", max_length=40)


@api_router.get("/devices/{device_id}/backup")
async def export_backup(device_id: str, name: str = "", request: Request = None, x_pin: Optional[str] = Header(default=None)):
    """La sauvegarde de l'écran (JSON), pour le site ou un téléphone qui l'enregistre lui-même."""
    dev = await load_device(device_id, request)
    check_pin(dev, x_pin)
    return export_config(dev, name)


@api_router.post("/devices/{device_id}/backup/link")
async def backup_link(device_id: str, body: BackupLinkIn, request: Request = None, x_pin: Optional[str] = Header(default=None)):
    """« Exporter dans un fichier » : un lien de téléchargement valable 10 minutes (le navigateur du téléphone enregistre
    le fichier dans Téléchargements, sans autre permission)."""
    dev = await load_device(device_id, request)
    check_pin(dev, x_pin)
    await account_secret()
    return {"url": f"/api/backup/{backup_token(dev.device_id, body.name)}", "expires_in": 600}


@api_router.get("/backup/{token}")
async def backup_download(token: str):
    t = read_backup_token(token)
    if not t:
        raise HTTPException(410, "Lien expiré : exportez de nouveau depuis l'appli")
    dev = await load_device(t["d"])
    data = export_config(dev, t.get("n", ""))
    fname = backup_filename(t.get("n", ""), dev.device_id, datetime.now(PARIS).strftime("%Y-%m-%d"))
    return Response(content=json.dumps(data, ensure_ascii=False, indent=1), media_type="application/json",
                    headers={"Content-Disposition": f'attachment; filename="{fname}"', "Cache-Control": "no-store"})


@api_router.get("/devices/{device_id}/backups")
async def list_backups(device_id: str, request: Request = None, x_pin: Optional[str] = Header(default=None)):
    """Les sauvegardes gardées par le serveur pour cet écran (automatiques, et d'avant chaque restauration)."""
    dev = await load_device(device_id, request)
    check_pin(dev, x_pin)
    docs = [d async for d in db.backups.find({"device_id": dev.device_id})]
    docs.sort(key=lambda d: d.get("at", ""), reverse=True)
    return {"backups": [{"id": str(d["_id"]), "kind": d.get("kind", "auto"), "at": d.get("at"),
                         "summary": (d.get("data") or {}).get("summary") or {}} for d in docs[:10]]}


@api_router.post("/devices/{device_id}/restore")
async def restore_backup(device_id: str, body: RestoreIn, request: Request = None, x_pin: Optional[str] = Header(default=None),
                         authorization: Optional[str] = Header(default=None)):
    """Restaurer : d'abord vérifier (apply=false : le résumé, pour demander confirmation), puis appliquer (apply=true).
    Les réglages d'avant sont gardés (« avant_restauration ») : on peut revenir en arrière."""
    dev = await load_device(device_id, request)
    check_pin(dev, x_pin)
    source = "file"
    raw: Any = body.file if body.file is not None else body.backup
    if body.backup_id:
        try:
            doc = await db.backups.find_one({"_id": ObjectId(body.backup_id), "device_id": dev.device_id})
        except Exception:  # noqa: BLE001  identifiant mal formé
            doc = None
        if not doc:
            raise HTTPException(404, "Sauvegarde introuvable")
        raw, source = doc.get("data"), doc.get("kind", "auto")
    if raw is None:
        raise HTTPException(422, "Aucune sauvegarde à restaurer")
    try:
        data = read_backup(raw)
        new_doc = restore_config(dev.to_mongo(), data["config"])
    except ValueError as e:
        raise HTTPException(422, str(e))
    info = {"ok": True, "source": source, "exported_at": data.get("exported_at"), "version": data.get("version"),
            "name": (data.get("device") or {}).get("name", ""), "code": (data.get("device") or {}).get("code"),
            "summary": backup_summary(data["config"]), "current": backup_summary(dev.model_dump(by_alias=True))}
    if not body.apply:
        return info
    await save_backup(dev, "avant_restauration", await caller_account_id(authorization) or "", body.name)
    keys = backup_fields() + ["screen_override_until"]
    await db.devices.update_one({"_id": ObjectId(dev.id)}, {"$set": {k: new_doc[k] for k in keys if k in new_doc}})
    mark_live(dev.device_id)
    restored = Device.from_mongo(await db.devices.find_one({"device_id": dev.device_id}))
    return {**info, "restored": True, "device": device_public(restored)}


# ---------------------------------------------------------------- V10, point 8 bis : mises à jour de l'appli (Expo Updates)
# Les fichiers viennent de la branche « ota » (deploy/update.sh), la clé qui signe reste sur le serveur (deploy/ota-keys).
import ota  # noqa: E402

OTA_KEYS = Path(os.environ.get("OTA_KEYS_DIR") or "/ota-keys")


def _ota_key() -> Optional[bytes]:
    try:
        return (OTA_KEYS / "private-key.pem").read_bytes()
    except OSError:
        return None


@api_router.get("/updates/certificate.pem", include_in_schema=False)
async def ota_certificate():
    """Le certificat public (pas de secret) : GitHub le met dans l'APK pour vérifier chaque mise à jour."""
    try:
        return PlainTextResponse((OTA_KEYS / "certificate.pem").read_text(), media_type="application/x-pem-file")
    except OSError:
        raise HTTPException(404, "Pas encore de certificat : lancer deploy/ota-keys.sh sur le serveur")


@api_router.get("/updates/manifest", include_in_schema=False)
async def ota_manifest(request: Request, platform: Optional[str] = None, runtime: Optional[str] = Query(default=None, alias="runtime-version")):
    h = request.headers
    plat = h.get("expo-platform") or platform or ""
    rt = h.get("expo-runtime-version") or runtime or ""
    if plat not in ota.PLATFORMS or not ota.RUNTIME_RE.match(rt):
        raise HTTPException(400, "expo-platform et expo-runtime-version attendus")
    key = _ota_key()
    want_sig = "expo-expect-signature" in h
    if want_sig and not key:
        raise HTTPException(503, "Clé de signature absente sur le serveur")
    headers = {"expo-protocol-version": "1", "expo-sfv-version": "0", "cache-control": "private, max-age=0"}
    # V12 : un testeur de la bêta se reconnaît à son jeton (Updates.setExtraParamAsync → en-tête Expo-Extra-Params)
    m_tok = re.search(r'beta="([^"]{8,80})"', h.get("expo-extra-params") or "")
    beta = bool(m_tok) and await beta_token_ok(m_tok.group(1))
    promoted = await beta_promoted()
    ups = ota.updates_for(rt, plat, beta=beta, promoted=promoted)
    current = (h.get("expo-current-update-id") or "").lower()
    if ups:
        m, _ = ota.manifest_for(ups[0], rt, plat, public_url(request))
        if m["id"] != current:
            body = json.dumps(m, ensure_ascii=False, separators=(",", ":"))
            parts = [("manifest", body, ota.signature_header(body, key) if want_sig else None), ("extensions", json.dumps({"assetRequestHeaders": {}}), None)]
            data, ctype = ota.multipart(parts)
            return Response(content=data, media_type=ctype, headers=headers)
    # V12 : quelqu'un qui a quitté la bêta tourne encore sur une bêta (plus récente que tout le reste) : on le ramène à la
    # version de son APK, qui reprend ensuite la dernière mise à jour pour tous
    if current and not beta:
        for u in ota.updates_for(rt, plat, beta=True, promoted=promoted):
            if ota.is_beta(u, promoted) and ota.manifest_for(u, rt, plat, public_url(request))[0]["id"] == current:
                body = json.dumps({"type": "rollBackToEmbedded", "parameters": {"commitTime": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.000Z")}})
                data, ctype = ota.multipart([("directive", body, ota.signature_header(body, key) if want_sig else None)])
                return Response(content=data, media_type=ctype, headers=headers)
    # rien de plus récent que ce que l'appli fait déjà tourner
    body = json.dumps({"type": "noUpdateAvailable"})
    data, ctype = ota.multipart([("directive", body, ota.signature_header(body, key) if want_sig else None)])
    return Response(content=data, media_type=ctype, headers=headers)


@api_router.get("/updates/asset", include_in_schema=False)
async def ota_asset(runtime: str, update: str, path: str):
    p = ota.asset_path(runtime, update, path)
    if not p:
        raise HTTPException(404, "Fichier inconnu")
    ctype = "application/javascript" if p.suffix in (".hbc", ".bundle", ".js") else (mimetypes.guess_type(p.name)[0] or "application/octet-stream")
    return FileResponse(str(p), media_type=ctype, headers={"cache-control": "public, max-age=31536000, immutable"})


@api_router.get("/updates/where", include_in_schema=False)
async def ota_where():
    """Diagnostic (rien de secret) : ce que le serveur voit des mises à jour de l'appli recopiées par update.sh."""
    import ota as _ota
    base = _ota.root().parent
    rev = base / ".rev"
    out = {"dir": str(base), "exists": base.is_dir(), "rev": rev.read_text().strip()[:12] if rev.exists() else None,
           "runtimes": {}, "parent": []}
    try:
        out["parent"] = sorted(p.name for p in base.parent.iterdir())[:20]
    except OSError as e:
        out["parent_error"] = str(e)
    try:
        out["current"] = sorted(p.name for p in base.iterdir())[:20]
        out["updates_is_dir"] = _ota.root().is_dir()
        for r in sorted(_ota.root().iterdir()):
            out["runtimes"][r.name] = sorted(p.name for p in r.iterdir() if p.is_dir())
    except OSError as e:
        out["error"] = f"{type(e).__name__}: {e}"
    out["uid"] = os.getuid()
    out["key"] = (OTA_KEYS / "private-key.pem").exists()
    return out


@api_router.get("/updates/latest")
async def ota_latest(request: Request, platform: str = "android", runtime: str = "", beta: str = "", current: str = Query("", max_length=80)):
    """Pour la page « Mise à jour de l'appli » : la dernière version publiée pour cet APK (nom, nouveautés, poids).
    V12 : `beta` = le jeton d'un testeur (la dernière bêta passe alors avant).
    V14 : `current` = la mise à jour qu'a le téléphone ; le poids est alors ce qu'il télécharge vraiment."""
    ok = bool(beta) and await beta_token_ok(beta)
    return {"update": ota.latest_info(runtime, platform, public_url(request), beta=ok, promoted=await beta_promoted(), current=current or None)}


# ---------------------------------------------------------------- V12 : les bêta-testeurs
# Malo devient l'organisateur (le premier téléphone qui le demande, depuis le Labo), crée un code d'invitation et le
# donne ; un testeur entre le code (Réglages › À propos › Programme bêta) et reçoit un jeton : l'appli l'envoie avec ses
# demandes de mise à jour, le serveur lui sert alors les mises à jour publiées « en bêta ». « Donner à tout le monde »
# rend une bêta publique (sans rien republier). Rien de secret n'est stocké ici.
_BETA = {"tok": {}, "promo": (0.0, frozenset())}


def _beta_code() -> str:
    import secrets as _s
    return "QUAI-" + "".join(_s.choice("ABCDEFGHJKLMNPQRSTUVWXYZ23456789") for _ in range(4))


async def beta_token_ok(token: str) -> bool:
    if not token or len(token) > 64:
        return False
    hit = _BETA["tok"].get(token)
    if hit and time.time() - hit[0] < 60:
        return hit[1]
    ok = await db.beta_testers.find_one({"token": token}, {"_id": 1}) is not None
    if len(_BETA["tok"]) > 5000:  # des jetons inventés ne font pas grossir la mémoire
        _BETA["tok"].clear()
    _BETA["tok"][token] = (time.time(), ok)
    return ok


async def beta_promoted() -> frozenset:
    at, val = _BETA["promo"]
    if time.time() - at < 30:
        return val
    doc = await db.beta.find_one({"_id": "config"}) or {}
    val = frozenset(doc.get("promoted") or [])
    _BETA["promo"] = (time.time(), val)
    return val


# V12.0.2 (sécurité) : l'identifiant d'un téléphone (6 lettres, aussi celui de l'objet, qu'on partage avec sa famille)
# ne suffit plus pour être l'organisateur. Le téléphone de Malo reçoit une clé secrète (gardée sur lui, jamais dans une
# adresse ni dans le journal : en-tête X-Beta-Key) ; le serveur n'en garde que l'empreinte. De même, le jeton d'un
# testeur n'est plus rendu à qui donne seulement son identifiant.
_beta_join_ip = guard.Window(12, 3600)  # 12 codes essayés par heure depuis une même adresse
_beta_join_dev = guard.Window(8, 3600)


def _key_hash(key: str) -> str:
    return hashlib.sha256(("optigo-beta:" + key).encode()).hexdigest()


def _hs(v) -> Optional[str]:
    """Un en-tête lu tel quel (appelé sans FastAPI, la valeur par défaut n'est pas une chaîne)."""
    return v if isinstance(v, str) and v else None


def _beta_key_ok(cfg: dict, device: str, key: Optional[str]) -> bool:
    key = _hs(key)
    h = cfg.get("admin_key")
    return bool(device) and cfg.get("admin") == device and bool(h) and bool(key) and hmac.compare_digest(h, _key_hash(key))


async def _beta_account(authorization: Optional[str]) -> Optional[dict]:
    """V13 : le compte connecté (en-tête Authorization), s'il y en a un et que son adresse est confirmée ; sinon None."""
    authorization = _hs(authorization)
    if not authorization:
        return None
    try:
        acc = await current_account(authorization)
    except HTTPException:
        return None
    return acc if acc.get("verified") else None


def _beta_acc_ok(cfg: dict, acc: Optional[dict]) -> bool:
    """V13 : l'organisateur est rattaché à son compte mail (et plus seulement au téléphone) : réinstaller l'appli ou
    changer de téléphone ne lui fait plus perdre la bêta, il lui suffit de se reconnecter avec son adresse."""
    return bool(acc) and bool(cfg.get("admin_account")) and hmac.compare_digest(str(cfg["admin_account"]), str(acc["_id"]))


async def _beta_is_admin(cfg: dict, device: str, key: Optional[str], authorization: Optional[str]) -> bool:
    # V14 (sécurité, Malo 13/12 : « un nouveau compte sur mon téléphone voit la Vue admin ») : dès que l'organisateur a
    # son compte, c'est LE COMPTE qui compte — un autre compte (ou personne) connecté sur son téléphone n'est pas admin.
    # La clé du téléphone seule ne sert plus qu'à l'organisateur d'avant V13 (pas encore de compte rattaché).
    if cfg.get("admin_account"):
        return bool(device) and _beta_acc_ok(cfg, await _beta_account(authorization))
    return _beta_key_ok(cfg, device, key)


class BetaJoin(BaseModel):
    device: str = Field(min_length=1, max_length=40)
    code: str = Field(min_length=4, max_length=20)
    name: str = Field(default="", max_length=40)


class BetaDevice(BaseModel):
    device: str = Field(min_length=1, max_length=40)


class BetaLeave(BetaDevice):
    token: str = Field(default="", max_length=64)


@api_router.get("/beta/state")
async def beta_state(request: Request, device: str = "", version: str = "", runtime: str = "",
                     x_beta_key: Optional[str] = Header(default=None), x_beta_token: Optional[str] = Header(default=None),
                     authorization: Optional[str] = Header(default=None)):
    x_beta_token = _hs(x_beta_token)
    cfg = await db.beta.find_one({"_id": "config"}) or {}
    me = await db.beta_testers.find_one({"device": device}) if device else None
    acc = await _beta_account(authorization)
    admin = _beta_key_ok(cfg, device, x_beta_key)
    if cfg.get("admin_account") and not _beta_acc_ok(cfg, acc):
        # V14 (sécurité) : le téléphone de l'organisateur, mais un autre compte (ou aucun) : pas d'outils d'admin
        admin = False
    if admin and acc and not cfg.get("admin_account"):
        # l'organisateur d'avant V13, connecté : son compte devient celui de l'organisateur
        await db.beta.update_one({"_id": "config"}, {"$set": {"admin_account": str(acc["_id"])}})
        cfg["admin_account"] = str(acc["_id"])
    if not admin and device and _beta_acc_ok(cfg, acc):
        # V13 : l'organisateur sur un téléphone neuf (ou après réinstallation) : reconnu par son compte, ce téléphone
        # devient le sien et il est testeur d'office
        admin = True
        if cfg.get("admin") != device:
            await db.beta.update_one({"_id": "config"}, {"$set": {"admin": device}})
        if not me:
            import secrets as _s
            await db.beta_testers.insert_one({"device": device, "name": acc.get("name") or "Organisateur", "token": _s.token_urlsafe(18),
                                             "joined": datetime.now(timezone.utc)})
            me = await db.beta_testers.find_one({"device": device})
    if me:
        await db.beta_testers.update_one({"_id": me["_id"]}, {"$set": {"version": version[:20], "seen": datetime.now(timezone.utc)}})
    # le jeton n'est rendu qu'à celui qui l'a déjà (ou à l'organisateur, pour son propre téléphone)
    mine = bool(me) and (admin or (bool(x_beta_token) and hmac.compare_digest(me["token"], x_beta_token)))
    out = {"member": bool(me), "token": me["token"] if mine else None, "admin": admin, "claimable": not cfg.get("admin"),
           # le téléphone de l'organisateur d'avant la clé : il la reçoit une fois (/beta/claim)
           "admin_setup": bool(device) and cfg.get("admin") == device and not cfg.get("admin_key")}
    promoted = await beta_promoted()
    if runtime:
        info = ota.latest_info(runtime, "android", public_url(request), beta=True, promoted=promoted)
        out["latest"] = info if info and info.get("beta") else None
    if admin:
        out["code"] = cfg.get("code")
        out["testers"] = [{"name": t.get("name") or "", "device": t["device"], "version": t.get("version") or "",
                           "seen": t["seen"].isoformat() if t.get("seen") else None}
                          async for t in db.beta_testers.find({}).sort("joined", 1).limit(200)]
    return out


@api_router.post("/beta/join")
async def beta_join(body: BetaJoin, request: Request = None):
    ip = caller_ip(request) if request is not None else "?"
    if (not guard.local(ip) and _beta_join_ip.blocked(ip)) or _beta_join_dev.blocked(body.device):
        raise HTTPException(429, "Trop d’essais : réessayez dans une heure.")
    cfg = await db.beta.find_one({"_id": "config"}) or {}
    if not cfg.get("code") or not hmac.compare_digest(body.code.strip().upper(), cfg["code"]):
        _beta_join_ip.hit(ip)
        _beta_join_dev.hit(body.device)
        raise HTTPException(400, "Ce code ne marche pas.")
    me = await db.beta_testers.find_one({"device": body.device})
    if me:
        return {"token": me["token"]}
    import secrets as _s
    token = _s.token_urlsafe(18)
    await db.beta_testers.insert_one({"device": body.device, "name": body.name.strip(), "token": token, "joined": datetime.now(timezone.utc)})
    _BETA["tok"].pop(token, None)
    return {"token": token}


@api_router.post("/beta/leave")
async def beta_leave(body: BetaLeave):
    """Quitter la bêta : seulement avec son jeton (on ne fait plus partir un autre téléphone avec son identifiant)."""
    me = await db.beta_testers.find_one({"device": body.device})
    if me and body.token and hmac.compare_digest(me["token"], body.token):
        await db.beta_testers.delete_one({"_id": me["_id"]})
        _BETA["tok"].pop(me["token"], None)
    return {"ok": True}


@api_router.post("/beta/claim")
async def beta_claim(body: BetaDevice, x_beta_key: Optional[str] = Header(default=None), x_beta_token: Optional[str] = Header(default=None),
                     authorization: Optional[str] = Header(default=None)):
    """Le premier téléphone qui le demande devient l'organisateur de la bêta (celui de Malo) et reçoit la clé secrète.
    Le téléphone déjà organisateur avant la clé la reçoit une seule fois ; ensuite, plus personne ne peut la redemander."""
    x_beta_key, x_beta_token = _hs(x_beta_key), _hs(x_beta_token)
    cfg = await db.beta.find_one({"_id": "config"}) or {}
    if cfg.get("admin") and cfg["admin"] != body.device:
        raise HTTPException(403, "La bêta a déjà un organisateur.")
    if cfg.get("admin_key") and not _beta_key_ok(cfg, body.device, x_beta_key):
        raise HTTPException(403, "La bêta a déjà un organisateur.")
    if cfg.get("admin") and not cfg.get("admin_key"):
        # l'organisateur d'avant la clé : il prouve que c'est bien son téléphone avec son jeton de testeur (que seul son
        # téléphone a), pas seulement avec l'identifiant
        me0 = await db.beta_testers.find_one({"device": body.device})
        if not me0 or not x_beta_token or not hmac.compare_digest(me0["token"], x_beta_token):
            raise HTTPException(403, "La bêta a déjà un organisateur.")
    import secrets as _s
    key = x_beta_key if cfg.get("admin_key") else _s.token_urlsafe(32)
    sets = {"admin": body.device, "admin_key": _key_hash(key), "code": cfg.get("code") or _beta_code()}
    acc = await _beta_account(authorization)
    if acc:
        sets["admin_account"] = str(acc["_id"])  # V13 : rattaché au compte mail de l'organisateur
    await db.beta.update_one({"_id": "config"}, {"$set": sets}, upsert=True)
    # V12.1 : l'organisateur est aussi testeur (sans se donner un code à lui-même)
    me = await db.beta_testers.find_one({"device": body.device})
    if not me:
        token = _s.token_urlsafe(18)
        await db.beta_testers.insert_one({"device": body.device, "name": "Malo", "token": token, "joined": datetime.now(timezone.utc)})
        _BETA["tok"].pop(token, None)
        return {"ok": True, "token": token, "key": key}
    return {"ok": True, "token": me["token"], "key": key}


async def _beta_admin(device: str, key: Optional[str], authorization: Optional[str] = None) -> dict:
    cfg = await db.beta.find_one({"_id": "config"}) or {}
    if not await _beta_is_admin(cfg, device, key, authorization):
        raise HTTPException(403, "Réservé à l’organisateur de la bêta.")
    return cfg


@api_router.post("/beta/code")
async def beta_new_code(body: BetaDevice, x_beta_key: Optional[str] = Header(default=None), authorization: Optional[str] = Header(default=None)):
    await _beta_admin(body.device, x_beta_key, authorization)
    code = _beta_code()
    await db.beta.update_one({"_id": "config"}, {"$set": {"code": code}})
    return {"code": code}


class BetaPromote(BetaDevice):
    name: str = Field(min_length=1, max_length=12)


@api_router.post("/beta/promote")
async def beta_promote(body: BetaPromote, x_beta_key: Optional[str] = Header(default=None), authorization: Optional[str] = Header(default=None)):
    """« Donner à tout le monde » : la bêta (son dossier, ex. « 0007 ») devient la mise à jour de tous."""
    await _beta_admin(body.device, x_beta_key, authorization)
    if not re.fullmatch(r"[0-9]{1,8}", body.name):
        raise HTTPException(400, "Mise à jour inconnue")
    await db.beta.update_one({"_id": "config"}, {"$addToSet": {"promoted": body.name}})
    _BETA["promo"] = (0.0, frozenset())
    return {"ok": True}


@api_router.post("/beta/remove")
async def beta_remove(body: BetaJoin, x_beta_key: Optional[str] = Header(default=None), authorization: Optional[str] = Header(default=None)):
    """L'organisateur retire un testeur (code = l'identifiant de son appareil)."""
    await _beta_admin(body.device, x_beta_key, authorization)
    me = await db.beta_testers.find_one({"device": body.code})
    if me:
        await db.beta_testers.delete_one({"_id": me["_id"]})
        _BETA["tok"].pop(me["token"], None)
    return {"ok": True}


# V13, point 9 : le compte Gmail qui envoie les e-mails de l'appli (codes de confirmation, mot de passe oublié, alertes de
# la veille). Relié une fois par l'organisateur de la bêta, avec le seul droit d'envoyer.
@api_router.post("/beta/mailer/link")
async def beta_mailer_link(body: BetaDevice, request: Request, x_beta_key: Optional[str] = Header(default=None),
                           authorization: Optional[str] = Header(default=None)):
    await _beta_admin(body.device, x_beta_key, authorization)
    if not google_ready():
        raise HTTPException(503, "GOOGLE_CLIENT_ID et GOOGLE_CLIENT_SECRET manquent sur le serveur")
    state = secrets.token_urlsafe(24)
    now = time.time()
    for k in [k for k, v in _google_states.items() if v[1] < now]:
        _google_states.pop(k, None)
    _google_states[state] = (body.device, now + 900, "mailer")
    from urllib.parse import urlencode
    q = urlencode({"client_id": os.environ["GOOGLE_CLIENT_ID"], "redirect_uri": f"{public_url(request)}/api/google/callback",
                   "response_type": "code", "scope": "openid email " + GMAIL_SEND_SCOPE, "access_type": "offline",
                   "prompt": "consent", "state": state})
    return {"url": f"{GOOGLE_AUTH}?{q}"}


async def mailer_callback(request: Request, code: str) -> Response:
    back = "frontend://reglages/beta-testeurs"
    try:
        async with httpx.AsyncClient(timeout=12) as c:
            r = await c.post(GOOGLE_TOKEN, data={"code": code, "client_id": os.environ.get("GOOGLE_CLIENT_ID", ""),
                                                 "client_secret": os.environ.get("GOOGLE_CLIENT_SECRET", ""),
                                                 "redirect_uri": f"{public_url(request)}/api/google/callback", "grant_type": "authorization_code"})
        j = r.json()
    except Exception:  # noqa: BLE001
        _quiet()  # V14 (STAB-01) : comptée, plus avalée sans trace
        return google_page("Pas relié", "Google ne répond pas. Réessayez dans un instant.", False, back=back)
    if r.status_code != 200 or not j.get("refresh_token") or GMAIL_SEND_SCOPE not in (j.get("scope") or ""):
        return google_page("Pas relié", "Google n'a pas donné le droit d'envoyer des e-mails. Recommencez et cochez la case.", False, back=back)
    email = ""
    try:
        payload = j.get("id_token", "").split(".")[1]
        email = json.loads(base64.urlsafe_b64decode(payload + "=" * (-len(payload) % 4))).get("email", "")
    except Exception:  # noqa: BLE001
        _quiet()  # V14 (STAB-01) : comptée, plus avalée sans trace
        pass
    await db.settings.update_one({"_id": "mail_gmail"}, {"$set": {"refresh": j["refresh_token"], "email": email[:120], "at": time.time()}}, upsert=True)
    _MAILER.update(doc=None, token=j.get("access_token"), exp=time.time() + int(j.get("expires_in", 3600)))
    await mailer_doc(fresh=True)
    res = await send_mail_info(email, "OptiGo : les e-mails partent par Gmail",
                               "C'est fait : les e-mails de l'appli partent maintenant de ce compte, par l'API Gmail.") if email else {"ok": False}
    return google_page("Gmail relié", "Les e-mails de l'appli partent maintenant de ce compte." + (" Un e-mail d'essai vient de partir." if res.get("ok") else ""),
                       True, back=back)


@api_router.get("/beta/mailer")
async def beta_mailer_state(device: str = "", x_beta_key: Optional[str] = Header(default=None), authorization: Optional[str] = Header(default=None)):
    await _beta_admin(device, x_beta_key, authorization)
    await load_mail_state()
    gm = await mailer_doc(fresh=True)
    return {"linked": bool(gm.get("refresh")), "email": gm.get("email") or None, "ready": google_ready(),
            "last_ok": MAIL_STATE["last_ok"], "last_fail": MAIL_STATE["last_fail"]}


@api_router.post("/beta/mailer/test")
async def beta_mailer_test(body: BetaDevice, x_beta_key: Optional[str] = Header(default=None), authorization: Optional[str] = Header(default=None)):
    await _beta_admin(body.device, x_beta_key, authorization)
    gm = await mailer_doc(fresh=True)
    if not gm.get("email"):
        raise HTTPException(409, "Aucun compte Gmail relié")
    res = await send_mail_info(gm["email"], "OptiGo : e-mail d'essai", "Cet e-mail d'essai est bien parti du serveur.")
    return {"ok": res["ok"], "via": res["via"], "error": res["error"]}


@api_router.post("/beta/mailer/unlink")
async def beta_mailer_unlink(body: BetaDevice, x_beta_key: Optional[str] = Header(default=None), authorization: Optional[str] = Header(default=None)):
    await _beta_admin(body.device, x_beta_key, authorization)
    gm = await mailer_doc(fresh=True)
    if gm.get("refresh"):
        try:
            async with httpx.AsyncClient(timeout=8) as c:
                await c.post("https://oauth2.googleapis.com/revoke", params={"token": gm["refresh"]})
        except Exception:  # noqa: BLE001
            _quiet()  # V14 (STAB-01) : comptée, plus avalée sans trace
            pass
    await db.settings.delete_one({"_id": "mail_gmail"})
    _MAILER.update(doc={}, at=time.time(), token=None, exp=0.0)
    return {"ok": True}


try:  # les routes du site (/api/site/…) : si elles cassaient, l'appli et l'objet continuent de marcher
    import site_routes  # noqa: E402,F401
except Exception as _e:  # noqa: BLE001
    logger.error("routes du site non chargées : %s", _e)

app.include_router(api_router)


_acc_state: dict[str, tuple] = {}  # compte → (version du jeton, adresse confirmée, lu à)


async def live_caller(t: Optional[dict]) -> Optional[dict]:
    """V11 (Q01) : un jeton signé ne suffit plus pour passer le code PIN. Le compte doit exister encore, le jeton ne doit
    pas avoir été fermé (« Déconnecter les autres appareils », mot de passe changé), et « ok » dit si l'adresse est
    confirmée. Lu dans la base au plus une fois par minute et par compte."""
    if not t:
        return None
    hit = _acc_state.get(t.get("a", ""))
    if not hit or hit[2] < time.time() - 60:
        try:
            acc = await db.accounts.find_one({"_id": ObjectId(t["a"])}, {"ver": 1, "verified": 1})
        except Exception:
            acc = None
        hit = (acc.get("ver", 0), bool(acc.get("verified")), time.time()) if acc else (None, False, time.time())
        if len(_acc_state) > 50000:
            _acc_state.clear()
        _acc_state[t["a"]] = hit
    if hit[0] is None or hit[0] != t.get("v", 0):
        return None
    return {**t, "ok": hit[1]}


@app.middleware("http")
async def account_context(request: Request, call_next):
    """Le jeton du compte (en-tête Authorization), lu une fois par requête : check_pin s'en sert."""
    auth = request.headers.get("authorization") or ""
    CALLER.set(await live_caller(read_token(auth[7:])) if auth.lower().startswith("bearer ") else None)
    return await call_next(request)

app.add_middleware(
    CORSMiddleware,
    allow_credentials=False,  # V11 (Q01) : aucun cookie ; le compte passe par l'en-tête Authorization
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)


