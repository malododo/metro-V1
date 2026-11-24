"""« En écoute » (V10) : le morceau en cours, lu par le serveur chez Spotify ou Last.fm.

Avant, le téléphone lisait ses notifications pour le savoir. Google Play Protect bloque maintenant l'installation des
applis qui demandent cet accès (hors Play Store), donc le serveur le demande directement :

- Spotify : le compte est relié une fois (OAuth, droit « user-read-currently-playing ») ; SPOTIFY_CLIENT_ID et
  SPOTIFY_CLIENT_SECRET dans deploy/.env, adresse de retour <PUBLIC_URL>/api/spotify/callback. Instantané.
- Last.fm : seulement le pseudo (public), LASTFM_API_KEY dans deploy/.env. Deezer, Spotify, Apple Music… y envoient ce
  qu'on écoute ; Deezer seulement après une partie du morceau, d'où un peu de retard.

Le serveur relit au plus toutes les 20 secondes par objet, et seulement quand l'objet ou l'appli demande l'écran.
"""
import logging
import os
import time
from datetime import datetime, timezone
from typing import Optional

import httpx

logger = logging.getLogger(__name__)

SPOTIFY_AUTH = "https://accounts.spotify.com/authorize"
SPOTIFY_TOKEN = "https://accounts.spotify.com/api/token"
SPOTIFY_NOW = "https://api.spotify.com/v1/me/player/currently-playing"
SPOTIFY_ME = "https://api.spotify.com/v1/me"
SPOTIFY_SCOPE = "user-read-currently-playing"
LASTFM_API = "https://ws.audioscrobbler.com/2.0/"
EVERY = 20          # secondes entre deux lectures pour un même objet
RECENT = 10 * 60    # Last.fm sans « en cours » : un morceau écouté il y a moins de 10 min compte encore (Deezer)

_last: dict = {}     # appareil -> heure de la dernière lecture
_access: dict = {}   # appareil -> (jeton Spotify, expiration)


def spotify_ready() -> bool:
    return bool(os.environ.get("SPOTIFY_CLIENT_ID") and os.environ.get("SPOTIFY_CLIENT_SECRET"))


def lastfm_ready() -> bool:
    return bool(os.environ.get("LASTFM_API_KEY"))


def _auth() -> tuple:
    return (os.environ.get("SPOTIFY_CLIENT_ID", ""), os.environ.get("SPOTIFY_CLIENT_SECRET", ""))


async def spotify_exchange(code: str, redirect: str) -> Optional[dict]:
    """Le code du retour de Spotify contre les jetons ; ajoute le nom du compte."""
    try:
        async with httpx.AsyncClient(timeout=12) as c:
            r = await c.post(SPOTIFY_TOKEN, auth=_auth(), data={"grant_type": "authorization_code", "code": code, "redirect_uri": redirect})
            if r.status_code != 200:
                logger.warning("Spotify : lien refusé (%s)", r.status_code)
                return None
            j = r.json()
            name = ""
            me = await c.get(SPOTIFY_ME, headers={"Authorization": f"Bearer {j['access_token']}"})
            if me.status_code == 200:
                name = (me.json().get("display_name") or me.json().get("id") or "")[:60]
        return {"refresh": j.get("refresh_token", ""), "access": j["access_token"], "expires": time.time() + int(j.get("expires_in", 3600)), "name": name}
    except Exception as e:
        logger.warning("Spotify : injoignable (%s)", e)
        return None


async def _spotify_token(device_id: str, refresh: str) -> Optional[str]:
    tok = _access.get(device_id)
    if tok and tok[1] > time.time() + 60:
        return tok[0]
    try:
        async with httpx.AsyncClient(timeout=8) as c:
            r = await c.post(SPOTIFY_TOKEN, auth=_auth(), data={"grant_type": "refresh_token", "refresh_token": refresh})
        if r.status_code != 200:
            return None
        j = r.json()
        _access[device_id] = (j["access_token"], time.time() + int(j.get("expires_in", 3600)))
        return j["access_token"]
    except Exception:
        return None


def remember_access(device_id: str, access: str, expires: float) -> None:
    _access[device_id] = (access, expires)


def forget(device_id: str) -> None:
    _access.pop(device_id, None)
    _last.pop(device_id, None)


async def spotify_now(device_id: str, refresh: str) -> Optional[dict]:
    """{title, artist, app} si un morceau joue maintenant ; {} si rien ; None si Spotify ne répond pas."""
    tok = await _spotify_token(device_id, refresh)
    if not tok:
        return None
    try:
        async with httpx.AsyncClient(timeout=6) as c:
            r = await c.get(SPOTIFY_NOW, headers={"Authorization": f"Bearer {tok}"})
    except Exception:
        return None
    if r.status_code == 204:
        return {}
    if r.status_code != 200:
        return None
    return parse_spotify(r.json())


def parse_spotify(j: dict) -> dict:
    it = j.get("item") or {}
    if not j.get("is_playing") or not it.get("name"):
        return {}
    artists = ", ".join(a.get("name", "") for a in it.get("artists") or [] if a.get("name"))
    if not artists and it.get("show"):  # un podcast : le nom de l'émission
        artists = it["show"].get("name", "")
    return {"title": it["name"][:120], "artist": artists[:120], "app": "Spotify"}


async def lastfm_check(user: str) -> Optional[str]:
    """Le pseudo tel que Last.fm l'écrit, ou None s'il n'existe pas."""
    try:
        async with httpx.AsyncClient(timeout=8) as c:
            r = await c.get(LASTFM_API, params={"method": "user.getinfo", "user": user, "api_key": os.environ.get("LASTFM_API_KEY", ""), "format": "json"})
        if r.status_code != 200:
            return None
        return (r.json().get("user") or {}).get("name") or None
    except Exception:
        return None


async def lastfm_now(user: str, now: float) -> Optional[dict]:
    try:
        async with httpx.AsyncClient(timeout=6) as c:
            r = await c.get(LASTFM_API, params={"method": "user.getrecenttracks", "user": user, "limit": "1",
                                                "api_key": os.environ.get("LASTFM_API_KEY", ""), "format": "json"})
        if r.status_code != 200:
            return None
        return parse_lastfm(r.json(), now)
    except Exception:
        return None


def parse_lastfm(j: dict, now: float) -> dict:
    tracks = (j.get("recenttracks") or {}).get("track") or []
    if isinstance(tracks, dict):
        tracks = [tracks]
    if not tracks:
        return {}
    t = tracks[0]
    playing = (t.get("@attr") or {}).get("nowplaying") == "true"
    if not playing:
        try:
            when = int((t.get("date") or {}).get("uts", 0))
        except (TypeError, ValueError):
            when = 0
        if now - when > RECENT:
            return {}
    title = (t.get("name") or "").strip()
    artist = t.get("artist") or {}
    artist = (artist.get("#text") or artist.get("name") or "") if isinstance(artist, dict) else str(artist)
    if not title:
        return {}
    return {"title": title[:120], "artist": artist.strip()[:120], "app": "Last.fm"}


def same(a: Optional[dict], b: dict) -> bool:
    return bool(a) and a.get("title") == b.get("title") and a.get("artist") == b.get("artist")


async def current(device_id: str, spotify_refresh: str, lastfm_user: str, force: bool = False) -> Optional[dict]:
    """Le morceau en cours (Spotify d'abord, puis Last.fm) ; None : pas relu (trop tôt) ou rien trouvé."""
    now = time.time()
    if not force and now - _last.get(device_id, 0) < EVERY:
        return None
    _last[device_id] = now
    if spotify_refresh and spotify_ready():
        got = await spotify_now(device_id, spotify_refresh)
        if got:
            return got
    if lastfm_user and lastfm_ready():
        got = await lastfm_now(lastfm_user, now)
        if got:
            return got
    return None


def now_iso(tz) -> str:
    return datetime.now(timezone.utc).astimezone(tz).isoformat()
