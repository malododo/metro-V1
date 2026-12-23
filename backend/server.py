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
import gtfs_prep
import hongkong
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
                     velib_view, visible_entries, walk_for_stop, make_groups, group_by_geometry, direction_names, matches_direction, line_tree, stations_ahead,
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
    await db.rt_match.create_index("at", expireAfterSeconds=30 * 86400)  # V14 (VILLE-01) : la part du direct retrouvée, 30 jours
    await db.hk_trains.create_index([("line", 1), ("station", 1)])  # V14 (VILLE-05) : les premiers et derniers trains relevés à Hong Kong
    await db.home_trips.create_index("until", expireAfterSeconds=0)  # « Prévenir la maison » : effacé après l'arrivée
    await db.home_trips.create_index("device_id")  # V13 : les bancs d'essai de la carte, 60 jours
    await account_secret()
    await db.pin_fails.create_index("at", expireAfterSeconds=86400)  # V14 (point 11) : les erreurs de code PIN, 24 h
    await load_pin_fails()
    await db.push_jobs.create_index("at", expireAfterSeconds=86400)  # V14 (SITE-04) : les alertes du navigateur
    await db.push_jobs.create_index("own")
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
    import horaires_routes as _hr
    far_task = asyncio.create_task(asyncio.to_thread(_hr.far_names)) if not os.environ.get("PYTEST_CURRENT_TEST") else None  # noqa: F841  V14 : « Bellecour » depuis Paris
    rames_task = asyncio.create_task(rames_loop())  # V11 suite (point 15) : ne fait rien tant qu'aucune carte n'est ouverte
    punct_task = asyncio.create_task(punct_loop()) if prim_key() else None  # V13 (point 32)
    sweep_task = asyncio.create_task(trial_sweep_loop()) if os.environ.get("TRIAL_SWEEP", "1") != "0" else None  # V14 (point 12)
    match_task = asyncio.create_task(rt_match_loop()) if not os.environ.get("PYTEST_CURRENT_TEST") else None  # V14 (VILLE-01)
    hk_task = asyncio.create_task(hk_record_loop()) if os.environ.get("HK_RECORD", "1") != "0" and not os.environ.get("PYTEST_CURRENT_TEST") else None  # V14 (VILLE-05)
    pin_task = asyncio.create_task(gtfs_pin_warm()) if os.environ.get("GTFS_PIN_WARM", "1") != "0" and not os.environ.get("PYTEST_CURRENT_TEST") else None
    import push_routes as _pr
    push_task = asyncio.create_task(_pr.push_loop()) if not os.environ.get("PYTEST_CURRENT_TEST") else None  # V14 (SITE-04)
    yield
    if push_task:
        push_task.cancel()
    if pin_task:
        pin_task.cancel()
    if sweep_task:
        sweep_task.cancel()
    rames_task.cancel()
    for x in (match_task, hk_task):
        if x:
            x.cancel()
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
    for k in ("widgets", "widgets_weekend", "home_widgets", "my_widgets"):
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
    # V14 (EDIT-03) : « Sur mesure » est un choix en soi (sur_mesure), et ses cases sont gardées (my_widgets) quand on passe à un autre style
    my_widgets: Optional[List[Widget]] = None
    sur_mesure: Optional[bool] = None  # None : jamais choisi depuis la V14, l'appli le devine d'après les cases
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

    @field_validator("widgets", "widgets_weekend", "home_widgets", "my_widgets")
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


def norm(s: str) -> str:
    s = re.sub(r"\(.*?\)", "", s or "")
    s = unicodedata.normalize("NFKD", s).encode("ascii", "ignore").decode().lower()
    return re.sub(r"[^a-z0-9]", "", s)


DIR_FILLER = re.compile(r"\b(gare|station|paris|de|du|des|la|le|les|l|d|sncf|rer|centre|ville)\b")


def hhmm(dt: datetime) -> str:
    return f"{dt.hour}:{dt.minute:02d}"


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


PRIM_ALERT_AT = 0.8
PRIM_NAMES = {"passages": "prochains passages", "navitia": "itinéraires et recherche", "trafic": "info trafic", "global": "rames en direct"}
_prim_alerted: set[str] = set()


def prim_near(fam: str) -> bool:
    """V14 (STAB-05) : 80 % du vrai quota du jour de cette famille sont utilisés."""
    return _prim_usage[fam] >= PRIM_ALERT_AT * (_prim_limits[fam].get("day") or PRIM_QUOTAS[fam])


async def prim_alert(day: str, fam: str) -> bool:
    """V14 (STAB-05) : un e-mail quand 80 % du quota sont passés, un seul par jour et par famille (noté en base : un
    redémarrage du serveur n'en renvoie pas un second)."""
    key = f"{day}:{fam}"
    if key in _prim_alerted:
        return False
    _prim_alerted.add(key)
    try:
        doc = await db.prim_usage.find_one({"_id": key})
        if (doc or {}).get("alerted"):
            return False
        await db.prim_usage.update_one({"_id": key}, {"$set": {"alerted": datetime.now(PARIS).isoformat()}}, upsert=True)
        total = _prim_limits[fam].get("day") or PRIM_QUOTAS[fam]
        logger.warning("PRIM %s : 80 %% du quota du jour utilisé (%d sur %d)", fam, _prim_usage[fam], total)
        now = datetime.now(PARIS)
        return await send_mail(os.environ.get("VEILLE_TO") or "OptiGoassist@gmail.com",
                               f"OptiGo · quota PRIM à 80 % ({PRIM_NAMES[fam]})",
                               f"À {now:%H:%M}, {_prim_usage[fam]} appels sur {total} pour aujourd'hui ({PRIM_NAMES[fam]}).\n\n"
                               "L'appli espace déjà ses demandes. Si le quota s'épuise, elle montre les horaires théoriques jusqu'à minuit.")
    except Exception as e:  # noqa: BLE001
        logger.warning("alerte PRIM %s non envoyée : %s", fam, e)
        return False


async def _prim_get(path: str, params: Optional[dict] = None, timeout: float = 10) -> dict:
    fam = prim_family(path)
    day = await prim_usage_today()
    _note_prim_fn(day)
    _prim_usage[fam] += 1
    if prim_near(fam):
        asyncio.create_task(prim_alert(day, fam))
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


def parse_iso(s: str) -> datetime:
    return datetime.fromisoformat(s.replace("Z", "+00:00")).astimezone(PARIS)


async def prim_planned(station_id: str, line_id: str) -> List[dict]:
    """V14 (STAB-05) : les horaires théoriques d'une ligne à un arrêt ([] si ce quota-là est épuisé aussi)."""
    if await prim_ttl("navitia", f"plan:{station_id}:{line_id}", 300) is None:
        return []
    try:
        data = await prim_get(f"/v2/navitia/stop_areas/{station_id}/lines/{line_id}/departures",
                              {"count": 20, "data_freshness": "base_schedule", "depth": 0})
    except Exception as e:  # noqa: BLE001
        logger.warning("horaires théoriques : %s", e)
        return []
    out = [{"time": datetime.strptime(d["stop_date_time"]["departure_date_time"], "%Y%m%dT%H%M%S").replace(tzinfo=PARIS),
            "destination": d.get("display_informations", {}).get("direction", ""), "realtime": False} for d in data.get("departures", [])]
    return sorted(out, key=lambda d: d["time"])


def siri_visits(visits: list) -> List[dict]:
    """Les passages d'une réponse SIRI (heure, terminus, en direct ou prévu)."""
    out: List[dict] = []
    for v in visits:
        mvj = v.get("MonitoredVehicleJourney", {})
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
        out.append({"time": parse_iso(t), "destination": dest,
                    "realtime": bool(call.get("ExpectedDepartureTime") or call.get("ExpectedArrivalTime")),
                    "aimed": parse_iso(aimed) if aimed else None})  # 10.0 : l'heure prévue (prévision du retard)
    out.sort(key=lambda x: x["time"])
    return out


async def prim_departures(station_id: str, line_id: str) -> List[dict]:
    key = f"deps:{station_id}:{line_id}"
    if (c := cache_get(key)) is not None:
        return c
    ttl = await prim_ttl("passages", key, 30)
    if ttl is None:  # quota du jour atteint : derniers horaires connus (les passages déjà partis sont filtrés ensuite)
        # V14 (STAB-05) : les derniers connus tant qu'il en reste à venir, sinon les horaires théoriques (Navitia, qui a
        # son propre quota), relus au plus toutes les 5 min
        now = datetime.now(PARIS)
        old = [d for d in cache_get(key, stale=True) or [] if d["time"] >= now]
        if old:
            return old
        plan = await prim_planned(station_id, line_id)
        cache_set(key, plan, 300 if plan else 60)
        return plan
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
        deps = siri_visits([v for dl in deliveries for v in dl.get("MonitoredStopVisit", [])
                            if line_num in ((v.get("MonitoredVehicleJourney", {}).get("LineRef", {}) or {}).get("value", line_num))])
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
    # V14 (HOR-08) : rien avant une demi-heure (un bus du matin, vu le soir) : inutile de redemander toutes les 30 s
    quiet = not deps or deps[0]["time"] > datetime.now(PARIS) + timedelta(minutes=30)
    cache_set(key, deps, max(ttl, 240) if quiet else ttl)
    note_punctuality(station_id, line_id, deps)
    return deps


async def prim_stop_all(pairs: list) -> None:
    """V14 (HOR-08) : remplit le cache des passages de toutes les lignes d'un arrêt d'Île-de-France avec une seule demande.
    Une ligne sans aucun passage dans la réponse reste à lire seule (ses premiers passages du matin viennent d'ailleurs)."""
    if prim_key() is None:
        return
    todo: dict = defaultdict(list)
    ids = await asyncio.gather(*[idf_stop_for_line(line_stop(st, ln), ln) if st.id.startswith("idfmap:") else _same(st.id)
                                 for st, ln in pairs if ln.id.startswith("line:")], return_exceptions=True)
    for (st, ln), sid in zip([p for p in pairs if p[1].id.startswith("line:")], ids):
        if isinstance(sid, str) and cache_get(f"deps:{sid}:{ln.id}") is None:
            todo[sid].append(ln.id)
    for sid, lids in todo.items():
        if len(lids) < 3:
            continue
        ttl = await prim_ttl("passages", f"deps:{sid}:*", 30)
        if ttl is None:
            return
        try:
            data = await prim_get("/stop-monitoring", {"MonitoringRef": f"STIF:StopArea:SP:{sid.split(':')[-1]}:"})
        except Exception as e:  # noqa: BLE001
            logger.info("passages de tout l'arrêt %s : %s", sid, e)
            continue
        by: dict = defaultdict(list)
        for dl in data.get("Siri", {}).get("ServiceDelivery", {}).get("StopMonitoringDelivery", []):
            for v in dl.get("MonitoredStopVisit", []):
                num = ((v.get("MonitoredVehicleJourney", {}).get("LineRef") or {}).get("value") or "")
                by[num].append(v)
        for lid in lids:
            mine = [v for num, vs in by.items() if lid.split(":")[-1] in num for v in vs]
            deps = siri_visits(mine)
            if deps:
                cache_set(f"deps:{sid}:{lid}", deps, max(ttl, 45))
                note_punctuality(sid, lid, deps)


async def _same(x: str) -> str:
    return x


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


# V14 (VILLE-03, « Chaque ville à son heure ») : le fuseau d'un réseau (« tz » de networks.json), d'une station, d'un écran.
# En France et en Italie : Europe/Paris, comme avant. Un départ suit l'heure de sa station ; le réveil, la nuit et l'horloge
# suivent celle de l'objet (le fuseau de son lieu Maison, réglé tout seul quand on y choisit une station d'une autre ville).
def net_tz(net: str) -> ZoneInfo:
    return ZoneInfo((NETWORKS.get(net) or {}).get("tz") or "Europe/Paris")


def station_tz(station_id: str) -> ZoneInfo:
    parts = (station_id or "").split(":", 2)
    return net_tz(parts[1]) if len(parts) == 3 and parts[0] == "gtfs" else PARIS


def dev_tz(dev) -> ZoneInfo:
    return ZoneInfo((dev.profiles.get("home") or Profile()).timezone)


def dev_now(dev) -> datetime:
    return datetime.now(dev_tz(dev))


def follow_station_tz(profile: dict, patch: dict, before: Optional[str]) -> None:
    """Une nouvelle station pour ce lieu : son écran passe à l'heure de la ville (sauf si l'appli vient de choisir le
    fuseau elle-même). La même station gardée : rien ne bouge."""
    st = patch.get("station")
    sid = (st or {}).get("id") if isinstance(st, dict) else None
    if sid and sid != before and "timezone" not in patch:
        tz = str(station_tz(sid))
        if tz != "Europe/Paris" or profile.get("timezone") in {v.get("tz") for v in NETWORKS.values() if v.get("tz")}:
            profile["timezone"] = tz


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
GTFS_PINNED = [n for n in (os.environ.get("GTFS_PINNED") or "lyon marseille lille toulouse bordeaux nantes strasbourg rennes montpellier "
                                 "milan roma napoli torino venezia bologna bari padova trieste hongkong").split()]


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
UA = {"User-Agent": "OptiGo/14 (+https://optigoing.fr)"}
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
    if hit is not None and subset and need and getattr(hit[1], "_cut", None):
        # V14 (PERF-03) : le fichier est découpé : un nouvel arrêt ne lit que ses quais, sans relire tout le réseau
        if await _gtfs_add(net, hit[1], need | _gtfs_around(net, need)):
            if time.time() - hit[0] >= 86400:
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
    prep = NETWORKS[net].get("prep")

    async def tidy(p: Path) -> Path:  # V14 lot 10 : les corrections de networks.json, écrites dans le fichier
        if prep:
            from gtfs import ROUTE_MODES
            if not await asyncio.to_thread(gtfs_prep.is_ready, str(p), prep):
                # dans un processus à part, sans presser la machine : jusqu'à une minute de calcul sur le serveur, pendant laquelle
                # les réponses attendaient (mesuré le 23/12)
                q = await asyncio.create_subprocess_exec("nice", "-n", "10", sys.executable, str(ROOT_DIR / "gtfs_prep.py"), str(p), stdin=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.PIPE)
                _, bad = await q.communicate(json.dumps(prep).encode())
                if q.returncode:
                    logger.warning("GTFS %s, mise au propre à part : %s", net, bad.decode()[-300:])
                    await asyncio.to_thread(gtfs_prep.prepare, str(p), prep, ROUTE_MODES)
        return p
    if f.exists() and time.time() - f.stat().st_mtime < 86400 and f.stat().st_size > 1000:
        return await tidy(f)
    err: Optional[Exception] = None
    urls = NETWORKS[net]["static"]
    for u in [urls] if isinstance(urls, str) else urls:
        try:
            tmp = f.with_suffix(".part")
            async with httpx.AsyncClient(timeout=180, follow_redirects=True, headers={**UA, **gtfs_prep.headers_for(u)}) as c:
                async with c.stream("GET", u) as r:
                    r.raise_for_status()
                    with open(tmp, "wb") as out:
                        async for chunk in r.aiter_bytes(1 << 20):
                            out.write(chunk)
            if tmp.stat().st_size < 1000:
                raise RuntimeError("fichier vide")
            await tidy(tmp)
            tmp.replace(f)
            return f
        except Exception as e:  # noqa: BLE001
            err = e
            logger.warning("GTFS %s : %s injoignable (%s)", net, u.split("?")[0], e)
    if f.exists():  # l'ancien fichier plutôt que rien
        return f
    raise RuntimeError(f"GTFS {net} injoignable : {err}")


_gtfs_refused: dict[str, dict] = {}


def gtfs_suspect(new, old, subset: bool, no_times: bool = False) -> Optional[str]:
    """V11 (D08) : ce qui cloche dans un nouveau fichier d'horaires, comparé à celui qui sert (None : il est bon)."""
    if not new.stations or not new.routes:
        return "aucune station ou aucune ligne"
    if not subset and old.stations and len(new.stations) < 0.5 * len(old.stations):
        return f"{len(new.stations)} stations au lieu de {len(old.stations)}"
    if old.routes and len(new.routes) < 0.5 * len(old.routes):
        return f"{len(new.routes)} lignes au lieu de {len(old.routes)}"
    if no_times:  # V14 (VILLE-02) : Hong Kong n'a pas d'horaires : aucun service, c'est normal
        return None
    today = datetime.now(PARIS).date()
    if not any(new.active(today + timedelta(days=d)) for d in range(8)):
        return "aucun service dans les 7 prochains jours"
    return None


_GTFS_LOAD_S: dict = {}


_GTFS_ADD_LOCKS: dict[str, asyncio.Lock] = {}


async def _gtfs_add(net: str, g, need: set) -> bool:
    """Les horaires de quelques stations de plus, lus dans le fichier découpé."""
    async with _GTFS_ADD_LOCKS.setdefault(net, asyncio.Lock()):
        if need <= g.keep:
            return True
        try:
            await asyncio.to_thread(g.add, need - g.keep)
            return True
        except Exception as e:  # noqa: BLE001 — le découpage vient d'être refait ou effacé : lecture normale
            logger.warning("GTFS %s : morceau illisible (%s)", net, e)
            return False


_GTFS_CUT_GATE = asyncio.Semaphore(1)  # un seul découpage à la fois : il prend un cœur et de la mémoire
_GTFS_CUT_S: dict = {}


async def _gtfs_cut(net: str, zip_path: Path) -> Optional[Path]:
    """V14 (PERF-03) : le fichier du réseau, découpé par quai (fait une fois par fichier, dans un processus à part).
    None : pas possible, on lit le zip comme avant."""
    from gtfs import cut_ok
    remap, out = NETWORKS[net].get("remap"), zip_path.with_suffix(".cut")
    if await asyncio.to_thread(cut_ok, str(out), str(zip_path), remap):
        return out
    try:
        async with _GTFS_CUT_GATE:
            t0 = time.time()
            p = await asyncio.create_subprocess_exec(sys.executable, str(ROOT_DIR / "gtfs.py"), "--cut", str(zip_path), str(out), json.dumps(remap),
                                                     stderr=asyncio.subprocess.PIPE)
            try:
                _, err = await asyncio.wait_for(p.communicate(), 600)
            except asyncio.TimeoutError:
                p.kill()
                raise RuntimeError("plus de 10 min")
            if p.returncode:
                raise RuntimeError((err or b"").decode(errors="replace")[-300:])
            _GTFS_CUT_S[net] = round(time.time() - t0, 1)
            logger.info("GTFS %s découpé en %.1f s (%.0f Mo)", net, _GTFS_CUT_S[net], out.stat().st_size / 1e6)
        return out
    except Exception as e:  # noqa: BLE001
        logger.warning("GTFS %s : découpage impossible (%s)", net, e)
        return None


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
            cut = await _gtfs_cut(net, path) if subset else None
            t0 = time.time()
            if cut:
                try:
                    g = await asyncio.to_thread(Gtfs.from_cut, str(cut), keep)
                except Exception as e:  # noqa: BLE001
                    logger.warning("GTFS %s : découpage illisible (%s)", net, e)
                    cut.unlink(missing_ok=True)
                    cut = None
            if not cut:
                g = await asyncio.to_thread(Gtfs, str(path), keep, NETWORKS[net].get("remap"))
            g.tz = net_tz(net)
            _GTFS_LOAD_S[net] = round(time.time() - t0, 1)  # V14 (21/12) : la durée de lecture, pour /labo/serveur
            # V11 (D08) : un nouveau fichier est contrôlé avant de remplacer l'ancien — vide, à moitié, ou sans aucun
            # service ni aujourd'hui ni dans la semaine : on garde la version précédente et on le note
            if hit and (why := gtfs_suspect(g, hit[1], subset, bool(NETWORKS[net].get("no_times")))):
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


# V14 (PERF-03, 22/12) : ce flux donne toute la ville d'un coup (plusieurs Mo). Chaque fiche ouverte plus d'une minute après
# la précédente le retéléchargeait en entier, une fois par ligne et en même temps : 2 à 3,6 s à Lyon. Maintenant : un seul
# téléchargement à la fois ; une lecture de moins de 5 min sert tout de suite pendant qu'elle se refait derrière ; la toute
# première fois, 0,4 s d'attente au plus (les horaires prévus d'abord, le direct à la demande suivante de l'appli).
_GRANDLYON: dict = {"at": 0.0, "feed": {}, "task": None}
GRANDLYON_TTL, GRANDLYON_STALE, GRANDLYON_WAIT = 60, 300, 0.4


def _grandlyon_index(raw: bytes) -> dict:
    idx: dict[str, list] = {}
    for v in json.loads(raw).get("values") or []:
        idx.setdefault(str(v.get("id")), []).append(v)
    return idx


async def _grandlyon_read() -> dict:
    try:
        async with httpx.AsyncClient(timeout=25, auth=(os.environ["GRANDLYON_LOGIN"], os.environ["GRANDLYON_PASSWORD"]), headers=UA) as c:
            r = await c.get(GRANDLYON_URL, params={"maxfeatures": -1})
        r.raise_for_status()
        feed = await asyncio.to_thread(_grandlyon_index, r.content)  # la lecture ne bloque plus les autres demandes
        _GRANDLYON.update(at=time.time(), feed=feed)
    except Exception as e:  # noqa: BLE001
        logger.warning("Grand Lyon temps réel : %s", e)
        # en panne : on réessaie dans une minute, l'ancienne lecture sert encore (moins de 5 min)
        _GRANDLYON["retry"] = time.time() + GRANDLYON_TTL
    return _GRANDLYON["feed"]


async def grandlyon_feed() -> Optional[dict]:
    """Lyon (TCL) : prochains passages en temps réel de tout le réseau, relus chaque minute au plus. Compte gratuit
    data.grandlyon.com (GRANDLYON_LOGIN / GRANDLYON_PASSWORD) ; sans lui, None (horaires prévus)."""
    if not os.environ.get("GRANDLYON_LOGIN") or not os.environ.get("GRANDLYON_PASSWORD"):
        return None
    age = time.time() - _GRANDLYON["at"]
    if age < GRANDLYON_TTL:
        return _GRANDLYON["feed"]
    task = _GRANDLYON["task"]
    if (task is None or task.done()) and time.time() >= _GRANDLYON.get("retry", 0):
        task = _GRANDLYON["task"] = asyncio.ensure_future(_grandlyon_read())
    if age < GRANDLYON_STALE:
        return _GRANDLYON["feed"]
    if task is None or task.done():
        return None
    try:
        return await asyncio.wait_for(asyncio.shield(task), GRANDLYON_WAIT)
    except asyncio.TimeoutError:
        return None


def grandlyon_pending() -> bool:
    """Le direct de Lyon est en route et rien d'assez récent ne le remplace."""
    t = _GRANDLYON["task"]
    return t is not None and not t.done() and time.time() - _GRANDLYON["at"] >= GRANDLYON_STALE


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


# V14 lot 10 (VILLE-02) : Hong Kong n'a que du direct (hongkong.py). L'état de chaque ligne à chaque station : « ok », « wait »
# (la réponse arrive), « off » (pas de réponse : l'appli dit « pas de direct », jamais une heure inventée).
_HK_STATE: "OrderedDict[tuple, dict]" = OrderedDict()
_HK_META: dict = {"mtime": None, "lines": {}, "flip": frozenset()}


def hk_meta() -> dict:
    """Les fréquences des bus et les sens inversés, rangés dans le fichier de Hong Kong."""
    f = GTFS_DIR / "hongkong.zip"
    try:
        mt = f.stat().st_mtime
        if mt != _HK_META["mtime"]:
            import zipfile
            with zipfile.ZipFile(f) as z:
                d = json.loads(z.read("hk_horaires.json"))
            _HK_META.update(mtime=mt, lines=d["lines"], flip=frozenset(d["flip"]))
    except (OSError, KeyError, ValueError) as e:
        logger.warning("Hong Kong, fréquences : %s", e)
    return _HK_META


async def hk_departures(sid: str, rid: str, key: str) -> List[dict]:
    g = await gtfs_net("hongkong", wait=STOP_NEXT_WAIT)
    st, route = g.station(sid), g.routes.get(rid)
    if not st or not route:
        return []
    k = g.route_list.index(rid)
    now = datetime.now(hongkong.HK)
    meta = await asyncio.to_thread(hk_meta) if _HK_META["mtime"] is None else hk_meta()
    out = await hongkong.live(st, route, g.direction_groups(sid, rid), lambda q: k in g.stop_routes.get(q, ()),
                              lambda code: (g.stops.get(f"MTR:{code}") or ("",))[0], now, meta["flip"])
    state = "ok" if out["deps"] is not None else "wait" if out["pending"] else "off"
    _HK_STATE[(sid, rid)] = {"state": state, "delay": out["delay"], "alert": out["alert"], "at": time.time()}
    _HK_STATE.move_to_end((sid, rid))
    while len(_HK_STATE) > 3000:
        _HK_STATE.popitem(last=False)
    deps = [{f: d[f] for f in ("time", "destination", "realtime")} for d in out["deps"] or []]
    if state != "wait":
        realtime._note_fetch("hongkong", state == "ok", trips=len(deps), error=hongkong.STATS["error"])
        await rt_served("hongkong", deps)
        cache_set(key, deps, 8 if state == "ok" else 4)
    return deps


def hk_warm(sids: list, most: int = 6) -> None:
    """Les stations à l'écran (les plus proches du centre) : leur direct est demandé d'avance, pour que la fiche réponde tout
    de suite quand on en touche une. Le métro d'abord, puis les arrêts de bus ; six demandes au plus (la source n'aime pas les rafales)."""
    hit = _GTFS.get("hongkong")
    if not hit:
        return
    g, urls = hit[1], []
    for heavy in (True, False):
        for sid in sids:
            st = g.station(sid)
            for r in g.station_lines(sid) if st else []:
                if (r["mode"] == "metro") == heavy:
                    k = g.route_list.index(r["id"])
                    urls += [u for _, u, _ in hongkong.urls_of([q for q in st["children"] if k in g.stop_routes.get(q, ())], r["id"]) if u not in urls]
            if len(urls) >= most:
                break
    for u in urls[:most]:
        asyncio.create_task(hongkong.ask(u, wait=6))


def hk_state(station_id: str, line_id: str) -> Optional[dict]:
    """L'état du direct d'une ligne de Hong Kong à une station (lu dans les deux dernières minutes) ; None ailleurs."""
    if not station_id.startswith("gtfs:hongkong:"):
        return None
    _, sid, rid = gtfs_ids(station_id, line_id)
    x = _HK_STATE.get((sid, rid))
    return x if x and time.time() - x["at"] < 120 else None


def hk_traffic(pairs: list) -> Optional[dict]:
    """L'info trafic des lignes MTR d'une station, d'après leurs prochains trains : une phrase de la MTR (service modifié), des
    retards annoncés, ou « normal ». None s'il n'y a pas de métro ici, ou pas de réponse."""
    rows = [(ln, hk_state(st.id, ln.id)) for st, ln in pairs if ln.id.startswith("gtfs:hongkong:MTR:")]
    rows = [(ln, x) for ln, x in rows if x and x["state"] == "ok"]
    if not rows:
        return None
    bad = [(ln, x) for ln, x in rows if x["alert"] or x["delay"]]
    if not bad:
        return {"normal": True}
    ln, x = next(((ln, x) for ln, x in bad if x["alert"]), bad[0])
    text = x["alert"] or "Trains retardés"
    return {"normal": False, "text": f"{ln.code} : {text}", "short": "Service modifié" if x["alert"] else "Trains retardés", "level": 2 if x["alert"] else 1,
            "line": ln.id, "n": len(bad)}


async def hk_record_loop():
    """VILLE-05 : le relevé des premiers et derniers trains et des fréquences du métro et du tram (voir hongkong.py)."""
    await asyncio.sleep(120)
    while True:
        now = datetime.now(hongkong.HK)
        busy = now.hour in (0, 1, 5, 6) or (now.hour == 23 and now.minute >= 30)
        asleep = 2 <= now.hour < 5
        t0 = time.time()
        if not asleep:
            try:
                await hk_record_once()
            except Exception as e:  # noqa: BLE001
                logger.warning("Hong Kong, relevé : %s", e)
        await asyncio.sleep(max(30, (300 if busy else 600 if asleep else 1200) - (time.time() - t0)))


async def hk_record_once() -> int:
    """Une tournée : chaque station de chaque ligne de métro et de tram, une demande à la fois, sans presser la source."""
    g = await gtfs_net("hongkong", wait=60)
    n = 0
    # le tram station par station (toutes ses lignes viennent d'une seule demande), et doucement : sa source refuse au-delà
    # d'une demande par seconde environ (« Too Many Requests », vu le 23/12)
    turns = [(rid, s) for rid, r in g.routes.items() if r["mode"] == "metro" for s in g.route_stations(rid)]
    turns += sorted(((rid, s) for rid, r in g.routes.items() if r["mode"] == "tram" for s in g.route_stations(rid)), key=lambda x: (x[1]["id"], x[0]))
    last = None
    for rid, s in turns:
        route = g.routes[rid]
        if route["mode"] == "tram" and s["id"] != last:
            await asyncio.sleep(3)
        last = s["id"]
        now = datetime.now(hongkong.HK)
        k = g.route_list.index(rid)
        out = await hongkong.live(g.stations[s["id"]], route, g.direction_groups(s["id"], rid), lambda q, k=k: k in g.stop_routes.get(q, ()),
                                  lambda code: (g.stops.get(f"MTR:{code}") or ("",))[0], now)
        for (day, dest), obs in hongkong.observe(out["deps"] or [], now).items():
            at = int((now - datetime.fromisoformat(day).replace(tzinfo=hongkong.HK)).total_seconds() // 60)
            await db.hk_trains.update_one({"_id": f"{day}|{rid}|{s['id']}|{dest}"},
                                          {**hongkong.ops_of(obs, at), "$setOnInsert": {"day": day, "line": rid, "station": s["id"], "dest": dest}}, upsert=True)
            n += 1
        await asyncio.sleep(1.2 if route["mode"] == "metro" else 0)
    old = (datetime.now(hongkong.HK) - timedelta(days=hongkong.KEEP_DAYS + 1)).date().isoformat()
    await db.hk_trains.delete_many({"day": {"$lt": old}})
    return n


async def hk_card(sid: str, rid: str, names: List[str], day: str) -> dict:
    """La fiche d'une ligne de Hong Kong dans un sens. Bus : départs du terminus publiés. Métro et tram : nos relevés."""
    if rid.split(":", 1)[0] in ("MTR", "LR"):
        docs = await db.hk_trains.find({"line": rid, "station": sid}, {"_id": 0}).to_list(600)
        docs = [d for d in docs if not names or matches_direction(d["dest"], names)]
        return {"kind": "rail", **hongkong.rail_card(docs, day)}
    c = hongkong.bus_card(hk_meta()["lines"], rid, names, day)
    return {"kind": "bus", **(c or {"unknown": True})}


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
        if NETWORKS[net].get("live") == "hongkong":
            return await hk_departures(sid, rid or "", key)
        g = await gtfs_net(net, wait=0, need={sid})  # pendant le chargement : pas d'attente (l'écran réessaie dans 1 min)
        deps = g.departures(sid, rid, datetime.now(net_tz(net)), await gtfs_rt(net))
        keep = 30
        if NETWORKS[net].get("live") == "grandlyon":
            if live := await grandlyon_live(g, sid, rid):
                deps = live
            elif grandlyon_pending():
                keep = 3  # le direct arrive : les horaires prévus ne se gardent pas 30 s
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
        cache_set(key, deps, keep)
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


# V14 (HOR-07, 22/12, photo de Malo : Marseille, Genève et Milan « à l'arrivée » d'Ermont - Eaubonne) : la démonstration
# prenait la place des vrais trains quand aucune source ne répondait. Plus jamais : « la gare ne répond pas ». Elle ne sert
# plus qu'aux essais sans aucune clé, si on le demande (GARE_DEMO=1).
GARE_DEMO = os.environ.get("GARE_DEMO") == "1"
_GARE_AT: dict = {}


class GareDown(Exception):
    """Aucune source n'a répondu pour cette gare."""


async def gare_rows_safe(gid: str, now: datetime, board: str = "departs", trains: str = "tous") -> tuple[List[dict], bool]:
    """Pour l'objet : une gare qui ne répond pas donne un tableau vide, jamais une erreur."""
    try:
        return await gare_rows(gid, now, board, trains)
    except GareDown:
        return [], False


async def idf_arrivals(uic: str, now: datetime) -> Optional[List[dict]]:
    """Les prochaines arrivées d'une gare de banlieue (RER, Transilien) d'après Île-de-France Mobilités, avec la gare de
    départ de chaque train ; None si on ne la trouve pas. Gares & Connexions ne donne pas toujours ces arrivées."""
    if prim_key() is None:
        return None
    try:
        import garelist
        me = next((g for g in await garelist_rows() if g["uic"] == uic), None)
        if not me or networks_at(me["lat"], me["lon"])[0] != "idf" or await prim_ttl("navitia", f"arr:{uic}", 60) is None:
            return None
        near = await prim_get(f"/v2/navitia/coord/{me['lon']};{me['lat']}/places_nearby",
                              {"type[]": "stop_area", "distance": 400, "count": 5, "depth": 0,
                               "filter": "commercial_mode.id=commercial_mode:RapidTransit or commercial_mode.id=commercial_mode:LocalTrain"})
        areas = [p["stop_area"]["id"] for p in near.get("places_nearby", []) if (p.get("stop_area") or {}).get("id")]
        if not areas:
            return None
        data = await prim_get(f"/v2/navitia/stop_areas/{areas[0]}/arrivals", {"count": 16, "data_freshness": "realtime", "depth": 1})
        rows = []
        for a in data.get("arrivals", []):
            di = a.get("display_informations") or {}
            ln = navitia_line(a.get("route", {}).get("line") or {}) if isinstance(a.get("route"), dict) else None
            mode = ln.mode if ln else ""
            if mode not in ("rer", "train"):
                continue
            sd = a.get("stop_date_time") or {}
            when = datetime.strptime(sd["arrival_date_time"], "%Y%m%dT%H%M%S")
            base = datetime.strptime(sd.get("base_arrival_date_time") or sd["arrival_date_time"], "%Y%m%dT%H%M%S")
            vj = next((x["id"] for x in a.get("links", []) if x.get("type") == "vehicle_journey"), None)
            frm = await _vj_origin(vj) if vj else ""
            if not frm or ends_here(frm, me["name"]):  # il part d'ici : ce n'est pas une arrivée
                continue
            code = di.get("code") or (ln.code if ln else "")
            rows.append({"time": hhmm(base), "type": f"RER {code}" if mode == "rer" else code or "Transilien", "number": di.get("headsign") or "",
                         "dest": frm, "platform": "", "local": True, "delay": max(0, round((when - base).total_seconds() / 60)), "cancelled": False})
            if len(rows) >= 8:
                break
        return rows
    except Exception as e:  # noqa: BLE001
        logger.info("arrivées %s : %s", uic, e)
        return None


async def _vj_origin(vj: str) -> str:
    """La première gare d'un train (gardée un jour)."""
    key = f"vjo:{vj}"
    if (hit := cache_get(key)) is not None:
        return hit
    d = await prim_get(f"/v2/navitia/vehicle_journeys/{vj}", {"depth": 1})
    sts = ((d.get("vehicle_journeys") or [{}])[0].get("stop_times")) or []
    name = clean_place(((sts[0].get("stop_point") or {}).get("name") if sts else "") or "")
    cache_set(key, name, 86400)
    return name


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


async def gare_rows(gid: str, now: datetime, board: str = "departs", trains: str = "tous") -> tuple[List[dict], bool]:
    """Les 8 prochains trains au départ (heure, type, numéro, destination, voie, retard, supprimé).
    V11 (D17) : board="arrivees" — les 8 prochains trains à l'arrivée, la gare d'origine à la place de la destination.
    V13 : trains="grandes" ou "rer" — seulement les grandes lignes, ou seulement les RER et Transilien."""
    arr = board == "arrivees"
    key = f"gare:{gid}" + (":arr" if arr else "") + ("" if trains == "tous" else f":{trains}")
    if (c := cache_get(key)) is not None:
        return c, False
    rows: List[dict] = []
    gc = None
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
        elif gid.startswith("sncf:") and (gc := await gc_rows(gid[5:], arr)):  # noqa: E501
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
        elif arr and (more := await idf_arrivals(gid[5:], now)) is not None:
            rows = more
        elif gc is not None:  # la gare a répondu : aucun train annoncé
            rows = []
        elif GARE_DEMO:
            return pick_trains(demo_gare_rows(gid, now, arr), trains), True
        else:
            raise GareDown("aucune source")
    except Exception as e:  # noqa: BLE001
        logger.warning("gare %s failed: %s", gid, e)
        if (old := cache_get(key, stale=True)) and time.time() - _GARE_AT.get(key, 0) < 900:
            return old, False  # le tableau d'il y a moins d'un quart d'heure
        raise GareDown(str(e)) from e
    if arr and not rows and gid.startswith("sncf:"):  # V14 (HOR-07) : la source répond, mais sans aucune arrivée
        rows = await idf_arrivals(gid[5:], now) or []
    rows = group_trains(rows, trains) if not gid.startswith("ch:") else rows[:8]
    rows = [{**{k: v for k, v in r.items() if k != "local"}, "dest": r["dest"][:40], "type": r["type"][:14]} for r in rows[:12]]
    cache_set(key, rows, 60)
    _GARE_AT[key] = time.time()
    return rows, False


# V14 (HOR-03, 20/12) : toutes les gares de voyageurs (code UIC, position), pour les gares du RER et du Transilien qui
# ne sont pas dans le fichier national des trains (garelist.py). Gardée sur le disque, relue chaque semaine ; une source
# qui ne répond pas n'est redemandée qu'au bout de 30 min (la liste d'avant continue de servir).
_GARELIST: dict = {"rows": [], "at": 0.0, "tried": 0.0, "lock": None}
GARELIST_FILE = ROOT_DIR / "data" / "gares-voyageurs.json"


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
                         headers={"User-Agent": "OptiGo/14 (+https://optigoing.fr)"})
    r.raise_for_status()
    ts = r.json()["properties"]["timeseries"]
    tz = net_tz(network_at(lat, lon))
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


def _periods(d: dict) -> list:
    """Les périodes d'une perturbation, en secondes : [[début, fin], …] (les douze prochaines au plus)."""
    out = []
    for p in d.get("application_periods", []) or []:
        try:
            b, e = (datetime.strptime(p[k], "%Y%m%dT%H%M%S").replace(tzinfo=PARIS).timestamp() for k in ("begin", "end"))
        except (KeyError, TypeError, ValueError):
            continue
        if e > time.time():
            out.append([int(b), int(e)])
    return sorted(out)[:12]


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
            "begins": int(first.timestamp()) if upcoming else None, "periods": _periods(d),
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


# ---------------------------------------------------------------- agenda, anniversaires, soleil, absence
DAYS_SHORT = ["lun.", "mar.", "mer.", "jeu.", "ven.", "sam.", "dim."]


AQI_LEVELS = [(20, "Bon"), (40, "Correct"), (60, "Moyen"), (80, "Médiocre"), (100, "Mauvais"), (10_000, "Très mauvais")]
POLLENS = {"grass_pollen": "Graminées", "birch_pollen": "Bouleau", "alder_pollen": "Aulne", "olive_pollen": "Olivier",
           "ragweed_pollen": "Ambroisie", "mugwort_pollen": "Armoise"}


HOLIDAY_NAMES = {(1, 1): "Jour de l'an", (5, 1): "Fête du travail", (5, 8): "Victoire 1945", (7, 14): "Fête nationale",
                 (8, 15): "Assomption", (11, 1): "Toussaint", (11, 11): "Armistice", (12, 25): "Noël"}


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
    out["battery_estimate"] = battery_estimate(d.battery_log, dev_now(d))
    out["battery_history"] = battery_history(d.battery_log, dev_now(d))
    # 10.0 : l'objet a-t-il lu les réveils tels qu'ils sont maintenant ? (écran « Diagnostic du réveil »)
    out["alarm_sync"] = alarm_logic.alarm_sync_state(alarm_logic.as_dicts(d.alarms), d.alarm_seen, d.last_seen)
    return out


_new_devices = guard.Window(12, 3600)  # V11 (Q01) : au plus 12 nouveaux écrans par heure depuis une même adresse


# ---------------------------------------------------------------- stations


# ---------------------------------------------------------------- carte (8.0)
MAP_RANK = {"metro": 0, "rer": 1, "train": 2, "tram": 3, "bus": 4}


# V14 (HOR-08, 22/12 : « 13 bus » annoncés, 2 montrés) : une gare a jusqu'à une trentaine de lignes (10 avant)
MAP_LINES = 30


def official_links() -> dict:
    """V14 (MAP-10) : les correspondances officielles d'Île-de-France (poles.py), lues une fois."""
    global _LINKS
    if _LINKS is None:
        import poles
        _LINKS = poles.official_pairs(rame_index())
    return _LINKS


_LINKS: Optional[dict] = None
_LINK_STATIONS: dict = {}  # réseau → ses stations qui peuvent se relier (nom simplifié → [station avec ses lignes])


def _link_stations(net: str) -> dict:
    """Les stations du réseau qui comptent pour relier (poles.py) : en Île-de-France celles d'une correspondance officielle,
    ailleurs celles qui ont un métro, un tram ou un train. Depuis l'index du dépôt, une fois."""
    import poles
    if net in _LINK_STATIONS:
        return _LINK_STATIONS[net]
    out: dict = defaultdict(list)
    ix = stop_index(net)
    want = official_links() if net == "idf" else None
    for k, st in (ix.stations.items() if ix else ()):
        n = poles.key(st["name"])
        if want is not None and n not in want:
            continue
        rows = [x for x in ix.station_lines(k) if x["mode"] != "bus"]
        if not rows:
            continue
        if net == "idf":
            ls = []
            for x in rows:
                code = x["code"][1:] if x["mode"] == "metro" and re.fullmatch(r"M\d+b?", x["code"]) else x["code"]
                ls.append({"id": f"line:{x['id']}", "code": code, "color": x["color"], "text_color": x["text_color"], "mode": repair_mode(code, x["mode"])})
        else:
            ls = [gtfs_line(net, x).model_dump() for x in rows]
        out[n].append({"id": f"idfmap:{k}" if net == "idf" else f"gtfs:{net}:{k}", "name": st["name"], "lat": st["lat"], "lon": st["lon"], "lines": ls})
    if len(_LINK_STATIONS) > 60:
        _LINK_STATIONS.clear()
    _LINK_STATIONS[net] = out
    return out


def linked_lines(net: str, st: dict) -> list:
    """Les lignes des stations reliées à celle-ci, à ajouter aux siennes ([] le plus souvent). `st` : nom, position, lignes."""
    import poles
    try:
        if not any((l.get("mode") or "bus") != "bus" for l in st["lines"]):
            return []
        by = _link_stations(net)
        if net == "idf":
            pairs = official_links()
            return poles.pole_lines(st, [o for n in pairs.get(poles.key(st["name"]), ()) for o in by.get(n, ())], pairs)
        return poles.twin_lines(st, [o for o in by.get(poles.key(st["name"]), ()) if o["id"] != st.get("id")])
    except Exception as e:  # noqa: BLE001
        logger.info("stations reliées %s %s : %s", net, st.get("name"), e)
        return []


def _map_station(sid: str, name: str, lat: float, lon: float, lines: list, d: float) -> dict:
    lines = sorted(lines, key=lambda l: (MAP_RANK.get(l.get("mode") or "bus", 5), len(l.get("code") or ""), l.get("code") or ""))
    return {"id": sid, "name": name, "lat": lat, "lon": lon, "distance_m": round(d),
            "modes": sorted({l.get("mode") or "bus" for l in lines}, key=lambda m: MAP_RANK.get(m, 5)),
            "lines": [{k: l.get(k) for k in ("id", "code", "color", "text_color", "mode")} for l in lines[:MAP_LINES]]}


def prefer_sncf_gares(stations: list, sn: str) -> list:
    """V14 (TRAIN-01) : un arrêt d'un autre réseau qui n'a que des trains (une « gare » d'un réseau régional, souvent sans
    horaires lisibles) à moins de 300 m d'une gare SNCF : c'est la même gare, on garde celle de la SNCF."""
    gares = [st for st in stations if st["id"].startswith(f"gtfs:{sn}:")]
    if not gares:
        return stations
    # V14 (GARE-01, 22/12 : « Paris Gare de Lyon » ouvrait « Hall 1 - 2 », sans RER ni métro) : à côté d'un pôle qui a les
    # trains et le RER, le métro ou le tram, la gare seule n'apporte rien : le pôle la remplace
    poles = [st for st in stations if not st["id"].startswith(f"gtfs:{sn}:") and "train" in st["modes"] and set(st["modes"]) & {"rer", "metro", "tram"}]
    stations = [st for st in stations if not (st["id"].startswith(f"gtfs:{sn}:") and any(haversine_m(st["lat"], st["lon"], q["lat"], q["lon"]) <= 350 for q in poles))]
    gares = [st for st in stations if st["id"].startswith(f"gtfs:{sn}:")]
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
            ls = [gtfs_line(net, x).model_dump() for x in g.station_lines(k)]
            if ls:
                sid = f"gtfs:{net}:{k}"
                ls += linked_lines(net, {"id": sid, "name": st["name"], "lat": st["lat"], "lon": st["lon"], "lines": ls})  # V14 (MAP-11)
                out.append(_map_station(sid, st["name"], st["lat"], st["lon"], ls, d))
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


async def _map_idf(lat: float, lon: float, r: float, split: bool = False) -> list:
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
        # V14 (UX-31, 21/12, Malo : « les bus et les métros, ce ne sont pas les mêmes stations ») : avec `split`, l'arrêt de
        # bus garde son propre point, à sa vraie place ; seules deux zones de la même sorte sont encore réunies
        out.sort(key=lambda o: (-sum(1 for x in o["lines"] if x["mode"] != "bus"), -len(o["lines"])))
        bus_only = lambda o: all(x["mode"] == "bus" for x in o["all"])  # noqa: E731
        merged: list = []
        by_name: dict = defaultdict(list)
        # V14 (UX-31) : le métro « Saint-Lazare » et les trains de « Gare Saint-Lazare » sont la même gare : un seul pôle
        key_of = lambda o: norm(o["name"]) if bus_only(o) else norm(re.sub(r"(?i)^gare\s+(?=\S)", "", o["name"]))  # noqa: E731
        for o in out:
            same = by_name[key_of(o)]
            twin = next((m for m in same if haversine_m(m["lat"], m["lon"], o["lat"], o["lon"]) < 150
                         and not (split and bus_only(m) != bus_only(o))), None)
            if twin:
                have = {x["id"] for x in twin["all"]}
                twin["all"] += [x for x in o["all"] if x["id"] not in have]
            else:
                merged.append(o)
                same.append(o)
        for m in merged:  # V14 (MAP-10) : les métros de Châtelet et des Halles dans « Châtelet - Les Halles »
            m["all"] = m["all"] + linked_lines("idf", {"name": m["name"], "lat": m["lat"], "lon": m["lon"], "lines": m["all"]})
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
        _GEO_CLIENT = httpx.AsyncClient(headers={"User-Agent": "OptiGo/14 (+https://optigoing.fr)"}, follow_redirects=True)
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


# ---------------------------------------------------------------- V10 : les arrêts de toute une région (stopsdump.py)
_REGION_STOPS: "OrderedDict[str, tuple]" = OrderedDict()
_REGION_LOCKS: dict[str, asyncio.Lock] = {}


_REGION_REBUILD: dict[str, asyncio.Task] = {}


async def _region_stops_build1(lat: float, lon: float, nets: list, key: str, force: bool = False, split: bool = False) -> tuple:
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
                    found = await asyncio.to_thread(lambda: asyncio.run(_map_idf(lat, lon, 1e9, split))) if stop_index("idf") else None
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
        await asyncio.to_thread(_net_disk_put, "region3:" + key, gz)
        while len(_REGION_STOPS) > 12:
            _REGION_STOPS.popitem(last=False)
        return gz, 6 * 3600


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


def _line_stops(net: str) -> dict:
    """V14 (MAP-02) : les stations de chaque ligne de métro et de tram d'un réseau, d'après l'index des arrêts."""
    ix = stop_index(net)
    out: dict = {}
    for sid, st in (ix.stations if ix else {}).items():
        for r in ix.station_lines(sid):
            if r["mode"] in ("metro", "tram"):
                out.setdefault(f"gtfs:{net}:{r['id']}", []).append((st["lon"], st["lat"]))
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
        if osm and data and NETWORKS.get(net, {}).get("country") in ("IT", "HK") and (ix := stop_index(net)):
            # V14 lot 10 : une ligne de métro ou de tram sans tracé dans le fichier (les trams 1, 16 et 19 de Milan) : ses voies
            # d'OpenStreetMap suffisent, si elles passent par toutes ses stations
            have = {x["id"] for x in data}
            data += [{"id": f"gtfs:{net}:{r['id']}", "code": r["code"], "mode": r["mode"], "color": L.MODE_COLOR[r["mode"]] if r["color"] in ("#000000", "#FFFFFF") else r["color"], "text_color": r["text_color"], "parts": []}
                     for r in ix.routes.values() if r["mode"] in ("metro", "tram") and f"gtfs:{net}:{r['id']}" not in have]
        if osm and data:
            n_osm = await asyncio.to_thread(L.refine_osm, data, osm, stops=_line_stops(net), keep_rest=NETWORKS.get(net, {}).get("country") in ("IT", "HK"))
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


# V11 suite n°2 (fluidité de la carte) : les réseaux qui ont métro, tram ou RER — préparés d'avance, et proposés au
# téléphone pour qu'il les garde (/map/networks) : changer de ville affiche ses tracés tout de suite
HEAVY_NETWORKS = ["idf", "lyon", "marseille", "lille", "toulouse", "bordeaux", "nantes", "strasbourg", "rennes", "montpellier",
                  "grenoble", "nice", "nancy", "dijon", "brest", "saintetienne", "tours", "angers", "clermont", "reims", "orleans",
                  "caen", "mulhouse", "lemans", "rouen", "besancon", "avignon", "lehavre", "valenciennes", "annemasse", "milan", "lausanne",
                  "roma", "torino", "napoli", "venezia", "padova", "trieste", "hongkong"]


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


_HOME_PLAN: "OrderedDict[str, tuple]" = OrderedDict()


# ---------------------------------------------------------------- autour de moi (7.0)
AROUND_REACH = {"metro": 900, "rer": 1500, "train": 1500, "tram": 700, "bus": 450}  # jusqu'où l'on va à pied, par mode


_HERE_GENERIC = {"gare", "paris", "de", "du", "des", "la", "le", "les", "l", "d", "station", "rer", "sncf", "et"}


_LINE_STOP: dict = {}


_CITY_TWIN: dict[tuple, Optional[tuple]] = {}


def city_twin(station: "Station", ln: "Line") -> tuple:
    """V14 (PERF-03, 21/12) : à Nantes, le tram de la carte vient du fichier de toute la région (Pays de la Loire), dont
    le site ne répond plus : aucun horaire. La même ligne, au même endroit, est dans le réseau de la ville (Naolib), plus
    petit et avec le temps réel : on la lit là. Même numéro, même mode, arrêt à moins de 250 m ; sinon rien ne change."""
    parts = ln.id.split(":", 2)
    if len(parts) < 3 or parts[0] != "gtfs" or not NETWORKS.get(parts[1], {}).get("auto") or not station.id.startswith(f"gtfs:{parts[1]}:"):
        return station, ln
    key = (station.id, ln.id)
    if key not in _CITY_TWIN:
        found = None
        try:
            for net in networks_at(station.lat, station.lon):
                if net not in LISTED_NETWORKS or NETWORKS[net].get("provider") != "gtfs" or not (ix := stop_index(net)):
                    continue
                for st in ix.nearby(station.lat, station.lon, ln.mode, 250, 6):
                    same = next((x for x in st["lines"] if x["code"] == ln.code and x["mode"] == ln.mode), None)
                    if same:
                        found = (Station(id=f"gtfs:{net}:{st['id']}", name=st["name"], lat=st["lat"], lon=st["lon"], distance_m=0, lines=[]),
                                 ln.model_copy(update={"id": f"gtfs:{net}:{same['id']}"}))
                        break
                if found:
                    break
        except Exception as e:  # noqa: BLE001
            logger.info("city_twin %s %s : %s", station.id, ln.id, e)
        if len(_CITY_TWIN) > 5000:
            _CITY_TWIN.clear()
        _CITY_TWIN[key] = found
    return _CITY_TWIN[key] or (station, ln)


# V14 (21/12) : 8 s → 2 s ; au-delà, la fiche dit « en chargement » et l'appli redemande toutes les 1,5 s
STOP_NEXT_WAIT = float(os.environ.get("STOP_NEXT_WAIT") or "2")  # secondes d'attente d'un réseau qui charge un arrêt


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


# ---------------------------------------------------------------- 4.0 : lieux, lignes de l'écran, recherche, itinéraire


class PlaceIn(BaseModel):
    name: str = Field(min_length=1, max_length=30)
    icon: str = Field(default="map-pin", max_length=24)
    address: Address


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


class OrderIn(BaseModel):
    order: List[str] = Field(max_length=MAX_EXTRAS + 1)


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


# ---------------------------------------------------------------- 10.0 : fiche horaire d'une ligne à une station
from transit import device_api_url, line_neighbors, route_tables, shared_trip_page, timetable_day, timetable_view, trip_view  # noqa: E402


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


class HomeTripIn(TripIn):
    who: str = Field(default="", max_length=30)


COUNTDOWN_S = departs.COUNTDOWN_MIN * 60


# 10.0 (easter egg) : 7 touchers sur la version, dans À propos de l'appli : l'objet montre un tableau de gare à palettes
# pendant une minute (à son prochain passage : tout de suite si l'appli est ouverte, l'objet passe alors plus souvent)
class EasterIn(BaseModel):
    kind: Literal["flap"] = "flap"


# 10.0 (Labo, « Partager mon trajet ») : un lien que le téléphone envoie à un proche. Il montre le trajet en cours
# (lignes, arrêts, heures) dans un navigateur, sans compte, et s'éteint à l'arrivée ou quand le trajet est arrêté.
class TripShareIn(BaseModel):
    name: str = Field(default="", max_length=30)  # « Malo est en route »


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


NAV_KIND = {"best": "Conseillé", "rapid": "Le plus rapide", "fastest": "Le plus rapide", "comfort": "Moins de correspondances",
            "less_fallback_walk": "Moins de marche", "non_pt_walk": "À pied", "car": "Voiture"}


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


_RAME_STOP = {"rue", "avenue", "boulevard", "place", "quai", "de", "du", "des", "la", "le", "les", "l", "d", "et", "a", "au", "aux", "bd", "av", "pl", "cours", "allee", "passage", "square", "impasse"}


JOURNEY_AVOID = {"bus": ["physical_mode:Bus", "physical_mode:Coach"], "rer": ["physical_mode:RapidTransit"], "train": ["physical_mode:LocalTrain", "physical_mode:Train"],
                 "tram": ["physical_mode:Tramway"], "metro": ["physical_mode:Metro"]}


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


_LINE_TREE: dict = {}  # (réseau, ligne) → (stations, liens) : voir stations_ahead


def partial_ends(station: Station, line: Line, names: List[str]) -> List[str]:
    """Les stations de la ligne entre ici et ce terminus, d'après l'index du serveur ([] si on ne sait pas)."""
    try:
        if line.id.startswith("gtfs:"):
            _, net, rid = line.id.split(":", 2)
        else:
            net, rid = "idf", line.id.split("line:", 1)[-1]
        if (net, rid) not in _LINE_TREE:
            ix = stop_index(net)
            if ix is None:
                return []
            pts = []
            if rid in ix.route_list:
                r = ix.route_list.index(rid)
                pts = [(st["name"], st["lat"], st["lon"]) for sid, st in ix.stations.items() if any(x[0] == r for x in ix.lines.get(sid, ()))]
            if len(pts) > 150:  # une ligne de cars de toute une région : l'arbre ne dirait rien de sûr
                pts = []
            if len(_LINE_TREE) > 400:
                _LINE_TREE.clear()
            _LINE_TREE[(net, rid)] = (pts, line_tree(pts))
        pts, links = _LINE_TREE[(net, rid)]
        return stations_ahead(pts, links, station.lat, station.lon, names)
    except Exception as e:  # noqa: BLE001
        logger.info("terminus partiels %s : %s", line.id, e)
        return []


async def shown_direction(station: Station, line: Line, direction: Optional[str], both: bool, group: Optional[List[str]],
                          deps: list[dict], demo: bool = False) -> Optional[str]:
    """V14 (22/12, demande de Malo : la 12 coupée après Porte de Versailles) : le terminus à écrire. Tant qu'un seul passage
    va au terminus choisi, c'est lui ; quand tous s'arrêtent avant, c'est le leur. Le réglage, lui, ne change pas : dès que
    la ligne repart en entier, « Mairie d'Issy » revient tout seul."""
    if both or not direction or demo or not deps:
        return None if both else direction
    ends = [direction]  # pas le groupe : il peut déjà contenir les terminus partiels
    if any(matches_direction(d["destination"], ends) for d in deps):
        return direction
    ahead = [a for a in partial_ends(station, line, ends) if not matches_direction(a, ends)]
    dest = deps[0].get("destination") or ""
    n = norm(dest)
    return dest if n and any(n == norm(a) or (len(n) > 6 and norm(a).startswith(n)) for a in ahead) else direction


async def fetch_stop_departures(station: Station, line: Line, direction: Optional[str], both: bool,
                                now: datetime, group: Optional[List[str]] = None) -> tuple[List[dict], bool]:
    """Départs à venir d'un arrêt (PRIM, repli démo). Renvoie (départs filtrés par direction, démo ?)."""
    demo = prim_key() is None or station.id.startswith("mock:")
    station = line_stop(station, line)  # V14 (MAP-10, MAP-11) : la ligne d'une station reliée se lit à sa station
    deps: List[dict] = []
    if station.id.startswith(("ch:", "nav:", "gtfs:")):  # autres réseaux
        try:
            src, src_line = city_twin(station, line)  # V14 (PERF-03) : le réseau de la ville plutôt que celui de la région
            deps, demo = await other_departures(src.id, src_line.id), False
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
        kept = [d for d in deps if matches_direction(d["destination"], names)]
        # les métros et trams qui s'arrêtent avant le terminus vont aussi dans ce sens ; pour un RER, un train ou un bus,
        # seulement s'il n'y a rien d'autre (on a choisi une branche précise)
        if not demo and len(kept) < len(deps) and (line.mode in ("metro", "tram") or not any(d["time"] >= now - timedelta(seconds=30) for d in kept)):
            ahead = {norm(x) for x in partial_ends(station, line, names)}
            kept = [d for d in deps if d in kept or (ahead and any(norm(d["destination"]) == a or (len(norm(d["destination"])) > 6 and a.startswith(norm(d["destination"]))) for a in ahead))]
        deps = kept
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


CASE_STYLES = ("compact", "normal", "detail")


# 7.0 : « en direct » — tant que l'appli regarde l'écran (ou vient d'y changer quelque chose), l'objet revient voir le
# serveur toutes les 15 s au lieu de chaque minute : un réglage touché arrive sur l'écran presque aussitôt. Gardé en
# mémoire (rien à écrire en base), deux minutes après le dernier signe de l'appli.
LIVE_WINDOW = 120
_live: dict[str, float] = {}


_status_check: dict = {"at": 0.0}


_STARTED_AT = time.time()  # V10, point 24 : depuis quand le serveur tourne sans redémarrer (netcup tient-il ?)


# V12 (1/12) : les lignes et les stations de la carte en tuiles vectorielles (net.mbtiles, fait par GitHub chaque
# lundi : backend/build_tiles.py et tippecanoe, branche « cartes »). Une simple lecture dans le fichier : aucun calcul.
_TILES: dict = {"db": None, "mtime": 0.0}


# V13 (fluidité) : notre fond de carte pour l'Île-de-France (format OpenMapTiles, fait par GitHub avec Planetiler :
# .github/workflows/fond-carte.yml), posé dans /opt/quai-cartes/basemap. Même lecture simple que les tuiles des lignes.
BASEMAP_FILE = Path(os.environ.get("BASEMAP_FILE") or "/cartes-root/basemap/idf.mbtiles")
BASEMAP_BOUNDS = [1.40, 48.10, 3.60, 49.25]  # ouest, sud, est, nord : l'Île-de-France et un peu autour
_BASE: dict = {"db": None, "mtime": 0.0}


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
    try:  # V14 (STAB-04) : la dernière restauration d'essai de la base (deploy/db-backup.sh --mensuel)
        restore = json.loads(rd("/veille/restauration.json") or "null")
    except ValueError:
        restore = None
    has_key = prim_key() is not None
    await prim_usage_today()
    # V14 (STAB-05) : la part du quota du jour déjà utilisée, par famille (en %)
    quota = {f: round(100 * _prim_usage[f] / max(1, _prim_limits[f].get("day") or PRIM_QUOTAS[f]), 1) for f in PRIM_FAMILIES}
    return {"memory": mem, "veille": veille, "restauration": restore, "prim_pct": quota, "prim_alert_at": round(PRIM_ALERT_AT * 100), "cartes": cartes, "uptime_h": round((time.time() - _STARTED_AT) / 3600, 1),
            "live": has_key and _prim_last["ok"] is not False,
            "errors": [{"where": k, "n": v} for k, v in _ERRS.most_common(25)],  # V14 (STAB-01)
            # V14 (21/12) : la dernière durée de lecture de chaque réseau d'horaires, les plus longues d'abord
            "gtfs_load_s": dict(sorted(_GTFS_LOAD_S.items(), key=lambda x: -x[1])[:40]),
            "gtfs_cut_s": dict(sorted(_GTFS_CUT_S.items(), key=lambda x: -x[1])),
            "hongkong": {**{k: v for k, v in hongkong.STATS.items() if k != "ms"}, "ms": sorted(hongkong.STATS["ms"])[len(hongkong.STATS["ms"]) // 2] if hongkong.STATS["ms"] else None},
            "italie": await rt_match_view(),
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


# V14 lot 10 (VILLE-01) : « au moins 80 % des courses en direct retrouvées dans les horaires, trois jours de suite ». Le serveur
# le mesure lui-même, une fois par heure de 7 h à 21 h, et le garde 30 jours : /labo/serveur le montre ville par ville.
RT_MATCH_GOAL = 0.8


async def rt_match_once() -> dict:
    import sqlite3
    out: dict = {}
    for net, meta in LISTED_NETWORKS.items():
        if meta.get("country") != "IT" or not meta.get("rt"):
            continue
        rt = await gtfs_rt(net)
        cut = GTFS_DIR / f"{net}.cut"
        trips = [t for t in rt if not t.startswith("~")]
        if not trips or not cut.exists():
            continue

        def count(path=str(cut), ids=tuple(trips)) -> int:
            db_ = sqlite3.connect(f"file:{path}?mode=ro&immutable=1", uri=True)
            try:
                want = set(ids)
                return sum(1 for (tid,) in db_.execute("SELECT id FROM trip") if tid in want)
            finally:
                db_.close()
        n = await asyncio.to_thread(count)
        out[net] = (n, len(trips))
        await db.rt_match.update_one({"_id": f"{datetime.now(PARIS).date().isoformat()}|{net}"},
                                     {"$inc": {"found": n, "total": len(trips), "reads": 1}, "$set": {"net": net, "at": datetime.now(timezone.utc)}}, upsert=True)
    return out


async def rt_match_view() -> dict:
    """Par ville : la part retrouvée chaque jour (les plus récents d'abord) et combien de jours de suite au-dessus de l'objectif."""
    out: dict = {}
    try:
        docs = await db.rt_match.find({}).sort("_id", -1).to_list(400)
    except Exception:  # noqa: BLE001
        _quiet()
        return out
    for d in docs:
        x = out.setdefault(d["net"], {"days": [], "row": 0, "ok": False})
        x["days"].append([d["_id"].split("|")[0], round(d["found"] / max(1, d["total"]), 3), d["total"]])
    for x in out.values():
        for _, share, _n in x["days"]:
            if share < RT_MATCH_GOAL:
                break
            x["row"] += 1
        x["ok"] = x["row"] >= 3
        x["days"] = x["days"][:7]
    return out


async def rt_match_loop():
    await asyncio.sleep(420)
    while True:
        if 7 <= datetime.now(PARIS).hour < 21:
            try:
                logger.info("Italie, direct retrouvé : %s", await rt_match_once())
            except Exception as e:  # noqa: BLE001
                logger.warning("Italie, direct retrouvé : %s", e)
        await asyncio.sleep(3600)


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


class NowPlayingIn(BaseModel):
    title: str = Field(min_length=1, max_length=120)
    artist: str = Field(default="", max_length=120)
    app: str = Field(default="", max_length=40)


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
    """L'adresse du serveur dans les liens qu'il donne (partage, Google, mises à jour). V14 (SEC-01) : jamais lue dans la
    demande elle-même (« Host » s'invente) : PUBLIC_URL, sinon optigoing.fr. Seuls les essais en local gardent la leur."""
    env = os.environ.get("PUBLIC_URL", "").rstrip("/")
    if env:
        return env
    if request is not None and (request.url.hostname or "") in ("localhost", "127.0.0.1", "testserver"):
        return f"{request.url.scheme}://{request.url.netloc}"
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
    back = back or ("frontend://reglages/notifs" if what == "gmail" else "frontend://reglages/taches") + ("?linked=1" if ok else "")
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


class SoundFileIn(BaseModel):
    name: str = Field(min_length=1, max_length=30)
    audio: str = Field(max_length=12_000_000)  # fichier audio en base64 (MP3, WAV, FLAC, OGG)


SND_RATE, SND_MAX_S = 8000, 12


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


def quote_of_day(day, limit: int = 0) -> str:
    """La pensée du jour ; avec `limit`, la même si elle est assez courte, sinon une courte du même jour (petites cases)."""
    q = QUOTES[(day.toordinal() * 7) % len(QUOTES)]
    if not limit or len(q) <= limit:
        return q
    short = [x for x in QUOTES if len(x) <= limit]
    return short[(day.toordinal() * 7) % len(short)]


BOARDS_FIRMWARE = 68  # V14 (OBJ-03) : la perturbation et le rendez-vous sur les styles Tableau et Londres
HOME_FIRMWARE = 18  # premier programme de l'objet qui connaît l'écran Maison, les mails et les nouveaux cadrans
MESSAGES_FIRMWARE = 21  # 6.0 : la case Messages (et les cadres de l'écran Maison)
TRAIN_FIRMWARE = 22  # 7.0 : les trains (Transilien, TER) ont leur pastille ; avant, ils sont dessinés comme un RER
FACES10_FIRMWARE = 29  # 10.0 : cadrans « Épuré » et « Affiche », réglages propres à chaque cadran ; thèmes de l'écran Transport
FACES13_FIRMWARE = 44  # V13 : la famille « 1900 » (L'entrée, Le cartouche, À aiguilles) et « Mes cadrans » sur le bouton
FACES13B_FIRMWARE = 54  # 9/12 : « La plaque » et « L'indicateur »
FACES14_FIRMWARE = 61  # V14 (point 4) : les 6 nouveaux cadrans, le prochain métro sur l'horloge, °F, l'anglais
# 10.0 : thèmes de l'écran Transport ; un programme plus ancien montre le style le plus proche
THEMES10_FALLBACK = {"quai": "tableau", "magazine": "epure"}


# ---------------------------------------------------------------- partage de l'objet (famille)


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
    return _env("MAIL_FROM") or (f"OptiGo <{user}>" if "@" in user else "OptiGo <noreply@optigoing.fr>")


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


class ScreensIn(BaseModel):
    ids: List[str] = Field(default_factory=list, max_length=30)
    pins: dict[str, str] = Field(default_factory=dict)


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
                  for k in ("widgets", "widgets_weekend", "home_widgets", "my_widgets"))
    alarms = [a for a in (cfg.get("alarms") or []) if isinstance(a, dict) and a.get("enabled")]
    return {"places": len(cfg.get("places") or []), "lines": lines, "widgets": widgets, "alarms": len(alarms),
            "birthdays": len([b for b in (cfg.get("birthdays") or []) if isinstance(b, dict) and not str(b.get("id", "")).startswith("acc-")])}


def export_config(dev: Device, name: str = "") -> dict:
    cfg = dev.model_dump(by_alias=True, include=set(backup_fields()))
    return {"format": BACKUP_FORMAT, "version": BACKUP_VERSION, "app": "OptiGo",
            "exported_at": datetime.now(PARIS).isoformat(timespec="seconds"),
            "device": {"code": dev.device_id, "name": (name or "").strip()[:40]},
            "summary": backup_summary(cfg), "config": cfg}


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


class BackupLinkIn(BaseModel):
    name: str = Field(default="", max_length=40)


class RestoreIn(BaseModel):
    file: Optional[str] = Field(default=None, max_length=BACKUP_MAX_CHARS)  # le fichier, en texte ou en « data:…;base64,… »
    backup: Optional[dict] = None                                         # ou son contenu déjà lu
    backup_id: Optional[str] = Field(default=None, max_length=40)        # ou une sauvegarde automatique du serveur
    apply: bool = False                                                   # False : seulement vérifier et résumer
    name: str = Field(default="", max_length=40)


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
    if not me and device and x_beta_token:
        # V14 (22/12) : l'écran suivi a changé (un compte relié, un autre écran) : le jeton suffit à reconnaître le testeur
        me = await db.beta_testers.find_one({"token": x_beta_token})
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
    if body.token and (not me or me["token"] != body.token):
        me = await db.beta_testers.find_one({"token": body.token})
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


# V14 (ARCH-01) : server.py se découpe par domaine, un par version. Ici, sans filet : sans les comptes, le serveur ne
# doit pas démarrer (la mise à jour serait refusée), contrairement au site.
import comptes_routes  # noqa: E402
api_router.include_router(comptes_routes.router)
from comptes_routes import DeleteAccountIn, delete_account  # noqa: E402,F401 (appelés ici par les tests)
import ecrans_routes  # noqa: E402
api_router.include_router(ecrans_routes.router)
from ecrans_routes import (  # noqa: E402,F401 (lus par `S` : les autres domaines et les tests)
    _arrive_dt, _backup_key, _delete_many, _display_payload, _draw_font, _in_days, _ink, _real_stop, _resample,
    _set_main, _widget_data, add_easter, add_line, add_member, agenda_view, air_view, alarm_view, alarms_view,
    auto_face_for, away_view, backup_download, backup_filename, backup_link, backup_token, battery_payload,
    build_view, caller_account_id, case_style, clock_view, countdown_view, daily_message_now, dashboard,
    day_band, day_events_view, default_home_widgets, default_widgets, delay_hint, delete_device,
    delete_drawing, delete_home_trip, delete_line, delete_photo, delete_place, delete_sound_file, delete_trip,
    delete_week_photos, depart_panel, device_mode, device_status, device_sync, device_traces,
    device_traces_route, dir_core, dir_words, display, display_payload, disruption_reason, drawing_bits,
    easter, easter_egg, effective_message, effective_profile, effective_screen, erase_device, esp32_picture,
    esp32_sketch, esp32_sound, export_backup, forget_device_caches, french_holidays, get_alerts, get_device,
    get_layout, get_trip, grain_bits, holiday_view, in_quiet, is_french_holiday, is_rest_day, legacy_modes,
    lines_order, list_backups, live_left, manual_screen_change, mark_live, may_delete, music_now, music_text,
    needs_traffic, next_metro_view, pairing_payload, patch_line, phone_alarm, phone_alarm_list, photo_bits,
    picture_now, picture_png, pin_try, prim_directions, profile_shown_count, put_drawing, put_home_trip,
    put_photo, put_place, put_sound_file, put_trip, put_week_photos, read_backup, read_backup_token,
    reclaim_device, record_status, refresh_trip_plans, register_device, remove_member, restore_backup,
    restore_config, same_direction, save_picture, school_holidays, screens_state, seen_state, set_places,
    share_layout, share_trip, shown_lines, sketch_source, sound_pcm, stop_entry, sun_view, theme_for,
    transit_entry, update_device, upgrade_demo_stops, velib_station, wake_time_today, walk_from, weather_view,
    widget_data, widget_hidden, widget_off_now, without_live,
)
import cartes_routes  # noqa: E402
api_router.include_router(cartes_routes.router)
from cartes_routes import (  # noqa: E402,F401 (lus par `S` : les autres domaines et les tests)
    _base_db, _gtfs_prewarm, _gz_json, _map_ch, _map_sncf, _region_stops_build, _region_stops_payload,
    _tiles_db, home_plan, map_audit, map_base_info, map_base_tile, map_line, map_lines, map_network,
    map_networks, map_rames, map_stops, map_stops_region, map_tile, map_tiles_info, map_velib, velib_nearby,
)
import horaires_routes  # noqa: E402
api_router.include_router(horaires_routes.router)
from horaires_routes import (  # noqa: E402,F401 (lus par `S` : les autres domaines et les tests)
    _coord_id, _gtfs_ends, _gtfs_journeys, _journey_place, _nav_coord, _nav_dt, _near_city, _rame_pick,
    _rame_words, _search_ch, _search_gtfs, _search_idf, _search_idf_local, _sp_num, _timetable_secs,
    add_rame_hints, add_safety, around, dedupe_lines, demo_path, ends_here, expand_abbrev, gare_board,
    gare_kinds, gare_twins, garelist_rows, group_by_destination, gtfs_lookup, idf_none_near, journey, leg_path,
    drop_here, line_neighbors_api, line_next_passage, line_stations, line_stop, traffic_line, line_timetable, line_trains, list_gares,
    merge_boards, merge_same_code, mock_all_stations, mock_nearby, navitia_disruptions, other_directions,
    parse_ch_connections, parse_navitia_journeys, prim_all_lines, prim_stop_of, punctuality_docs, rame_hint,
    safety_of, same_name_stops, search_rank, station_directions, station_lines, stations_nearby,
    stations_search, stop_next, stop_warm, trip_plan_preview,
)

import push_routes  # noqa: E402  V14 (SITE-04)
api_router.include_router(push_routes.router)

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


def allowed_origins() -> List[str]:
    """V14 (SEC-02) : les pages web qui ont le droit de lire le serveur : le site et son appli web, et la page cachée de
    l'appli qui garde la carte (téléphones sans la carte native). L'appli elle-même et l'objet n'envoient pas d'origine :
    ils ne sont pas concernés. CORS_ORIGINS (séparées par des virgules) en ajoute pour les essais sur GitHub."""
    out = ["https://optigoing.fr", "https://www.optigoing.fr", "https://quaidheure.local"]
    extra = [os.environ.get("PUBLIC_URL", ""), *os.environ.get("CORS_ORIGINS", "").split(",")]
    return out + [x for x in (e.strip().rstrip("/") for e in extra) if x and x != "*" and x not in out]


app.add_middleware(
    CORSMiddleware,
    allow_credentials=False,  # V11 (Q01) : aucun cookie ; le compte passe par l'en-tête Authorization
    allow_origins=allowed_origins(),
    allow_methods=["*"],
    allow_headers=["*"],
)


