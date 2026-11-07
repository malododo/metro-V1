"""Réseaux publiés en GTFS + GTFS-RT, sans clé (Nancy · Stan, Nice · Lignes d'Azur).

Les horaires prévus viennent du fichier GTFS (zip, ~7 Mo, rechargé chaque jour) ; les heures réelles du flux GTFS-RT
« TripUpdates » (quelques ko, relu toutes les 30 s). Tout est gardé en mémoire de façon compacte : pour chaque arrêt,
deux tableaux (heure de départ en secondes, numéro de course), triés par heure.

Fonctions pures (sans réseau) : faciles à tester avec un petit GTFS fabriqué à la main.
"""
from __future__ import annotations

import csv
import io
import math
import re
import unicodedata
import zipfile
from array import array
from bisect import bisect_left
from collections import Counter, defaultdict
from datetime import date, datetime, timedelta
from typing import Iterable, Optional
from zoneinfo import ZoneInfo

PARIS = ZoneInfo("Europe/Paris")

# route_type GTFS → mode de l'appli
ROUTE_MODES = {"0": "tram", "1": "metro", "2": "rer", "3": "bus", "5": "tram", "6": "metro", "7": "metro", "11": "bus", "12": "metro",
               "100": "rer", "106": "rer", "109": "rer", "400": "metro", "401": "metro", "700": "bus", "702": "bus", "704": "bus",
               "715": "bus", "900": "tram"}


def norm(s: str) -> str:
    s = unicodedata.normalize("NFKD", s or "").encode("ascii", "ignore").decode().lower()
    return re.sub(r"[^a-z0-9]", "", s)


def hex_color(c: str, default: str) -> str:
    c = (c or "").strip().lstrip("#")
    return f"#{c.upper()}" if re.fullmatch(r"[0-9A-Fa-f]{6}", c) else default


def secs(t: str) -> int:
    """« 7:57:00 », « 25:10:00 » → secondes depuis minuit du jour de service."""
    h, m, s = t.strip().split(":")
    return int(h) * 3600 + int(m) * 60 + int(s)


def haversine_m(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    r = 6371000
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp, dl = p2 - p1, math.radians(lon2 - lon1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * r * math.asin(math.sqrt(a))


def _rows(z: zipfile.ZipFile, name: str) -> Iterable[list[str]]:
    if name not in z.namelist():
        return
    with z.open(name) as f:
        r = csv.reader(io.TextIOWrapper(f, "utf-8-sig", newline=""))
        head = next(r, None)
        if head is None:
            return
        yield [h.strip() for h in head]
        yield from r


class Gtfs:
    """Un réseau chargé en mémoire."""

    def __init__(self, data: bytes):
        z = zipfile.ZipFile(io.BytesIO(data))
        # lignes
        self.routes: dict[str, dict] = {}
        it = _rows(z, "routes.txt")
        head = next(it, [])
        ix = {h: i for i, h in enumerate(head)}
        for r in it:
            g = lambda k, d="": r[ix[k]] if k in ix and ix[k] < len(r) else d  # noqa: E731
            rid = g("route_id")
            code = g("route_short_name") or g("route_long_name")[:6] or rid
            self.routes[rid] = {"id": rid, "code": code.strip()[:6], "name": g("route_long_name"),
                                "mode": ROUTE_MODES.get(g("route_type", "3"), "bus"),
                                "color": hex_color(g("route_color"), "#000000"), "text_color": hex_color(g("route_text_color"), "#FFFFFF")}
        # arrêts : quais (location_type 0) regroupés par station (parent_station)
        self.stops: dict[str, tuple[str, float, float, str]] = {}  # id → (nom, lat, lon, station)
        parents: dict[str, tuple[str, float, float]] = {}
        it = _rows(z, "stops.txt")
        head = next(it, [])
        ix = {h: i for i, h in enumerate(head)}
        for r in it:
            g = lambda k, d="": r[ix[k]] if k in ix and ix[k] < len(r) else d  # noqa: E731
            try:
                lat, lon = float(g("stop_lat")), float(g("stop_lon"))
            except ValueError:
                continue
            lt = g("location_type", "0") or "0"
            if lt == "1":
                parents[g("stop_id")] = (g("stop_name"), lat, lon)
            elif lt == "0":
                self.stops[g("stop_id")] = (g("stop_name"), lat, lon, g("parent_station"))
        # stations : la station parente si elle existe, sinon l'arrêt lui-même
        self.stations: dict[str, dict] = {}
        for sid, (name, lat, lon, par) in self.stops.items():
            key = par if par and par in parents else sid
            if key not in self.stations:
                pn, plat, plon = parents.get(key, (name, lat, lon))
                self.stations[key] = {"id": key, "name": pn or name, "lat": plat, "lon": plon, "children": []}
            self.stations[key]["children"].append(sid)
        # courses
        self.trip_ids: list[str] = []
        self.trip_index: dict[str, int] = {}
        self.trip_route = array("i")
        self.trip_dir = array("b")
        self.trip_head: list[str] = []
        self.trip_service: list[str] = []
        route_ix = {rid: k for k, rid in enumerate(self.routes)}
        self.route_list = list(self.routes)
        it = _rows(z, "trips.txt")
        head = next(it, [])
        ix = {h: i for i, h in enumerate(head)}
        for r in it:
            g = lambda k, d="": r[ix[k]] if k in ix and ix[k] < len(r) else d  # noqa: E731
            rid = g("route_id")
            if rid not in route_ix:
                continue
            self.trip_index[g("trip_id")] = len(self.trip_ids)
            self.trip_ids.append(g("trip_id"))
            self.trip_route.append(route_ix[rid])
            d = g("direction_id", "0")
            self.trip_dir.append(int(d) if d in ("0", "1") else 0)
            self.trip_head.append(g("trip_headsign"))
            self.trip_service.append(g("service_id"))
        # calendrier
        self.calendar: dict[str, tuple[str, int, int]] = {}  # service → (jours "1111100", début, fin)
        it = _rows(z, "calendar.txt")
        head = next(it, [])
        ix = {h: i for i, h in enumerate(head)}
        days = ("monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday")
        for r in it:
            try:
                mask = "".join(r[ix[d]] for d in days)
                self.calendar[r[ix["service_id"]]] = (mask, int(r[ix["start_date"]]), int(r[ix["end_date"]]))
            except (KeyError, ValueError, IndexError):
                continue
        self.exceptions: dict[int, dict[str, int]] = defaultdict(dict)  # date → {service: 1 ajouté / 2 retiré}
        it = _rows(z, "calendar_dates.txt")
        head = next(it, [])
        ix = {h: i for i, h in enumerate(head)}
        for r in it:
            try:
                self.exceptions[int(r[ix["date"]])][r[ix["service_id"]]] = int(r[ix["exception_type"]])
            except (KeyError, ValueError, IndexError):
                continue
        # horaires : pour chaque quai, (départ, course) triés par heure
        st_secs: dict[str, array] = defaultdict(lambda: array("i"))
        st_trip: dict[str, array] = defaultdict(lambda: array("i"))
        it = _rows(z, "stop_times.txt")
        head = next(it, [])
        ix = {h: i for i, h in enumerate(head)}
        i_trip, i_dep, i_arr, i_stop = ix.get("trip_id"), ix.get("departure_time"), ix.get("arrival_time"), ix.get("stop_id")
        ti = self.trip_index
        for r in it:
            try:
                k = ti.get(r[i_trip])
                if k is None:
                    continue
                t = r[i_dep] or r[i_arr]
                if not t:
                    continue
                s = r[i_stop]
                st_secs[s].append(secs(t))
                st_trip[s].append(k)
            except (IndexError, ValueError, TypeError):
                continue
        self.st_secs: dict[str, array] = {}
        self.st_trip: dict[str, array] = {}
        self.stop_routes: dict[str, set[int]] = {}
        for s, a in st_secs.items():
            order = sorted(range(len(a)), key=a.__getitem__)
            tr = st_trip[s]
            self.st_secs[s] = array("i", (a[j] for j in order))
            self.st_trip[s] = array("i", (tr[j] for j in order))
            self.stop_routes[s] = {self.trip_route[k] for k in self.st_trip[s]}
        # stations sans aucun passage : inutiles
        self.stations = {k: v for k, v in self.stations.items() if any(c in self.st_secs for c in v["children"])}
        self._norm = {k: norm(v["name"]) for k, v in self.stations.items()}

    # ------------------------------------------------------------------ calendrier
    def active(self, day: date) -> set[str]:
        n = int(day.strftime("%Y%m%d"))
        wd = day.weekday()
        out = {s for s, (mask, a, b) in self.calendar.items() if a <= n <= b and mask[wd] == "1"}
        for s, kind in self.exceptions.get(n, {}).items():
            if kind == 1:
                out.add(s)
            elif kind == 2:
                out.discard(s)
        return out

    # ------------------------------------------------------------------ lignes d'une station
    def station_lines(self, station_id: str, mode: Optional[str] = None) -> list[dict]:
        st = self.stations.get(station_id)
        if not st:
            return []
        rix: set[int] = set()
        for c in st["children"]:
            rix |= self.stop_routes.get(c, set())
        out = [self.routes[self.route_list[k]] for k in rix]
        if mode:
            out = [r for r in out if r["mode"] == mode]
        return sorted(out, key=lambda r: (len(r["code"]), r["code"]))

    def nearby(self, lat: float, lon: float, mode: Optional[str] = None, radius: float = 900, limit: int = 6) -> list[dict]:
        cands = []
        for k, st in self.stations.items():
            d = haversine_m(lat, lon, st["lat"], st["lon"])
            if d <= radius:
                cands.append((d, k))
        out = []
        for d, k in sorted(cands):
            lines = self.station_lines(k, mode)
            if lines:
                st = self.stations[k]
                out.append({"id": k, "name": st["name"], "lat": st["lat"], "lon": st["lon"], "distance_m": round(d), "lines": lines})
            if len(out) >= limit:
                break
        return out

    def search(self, q: str, limit: int = 8) -> list[dict]:
        n = norm(q)
        if len(n) < 2:
            return []
        hits = []
        for k, nm in self._norm.items():
            if n in nm:
                hits.append((0 if nm.startswith(n) else 1, len(nm), k))
        out = []
        for _, _, k in sorted(hits)[:limit]:
            st = self.stations[k]
            out.append({"id": k, "name": st["name"], "lat": st["lat"], "lon": st["lon"], "lines": self.station_lines(k)})
        return out

    def route_stations(self, route_id: str) -> list[dict]:
        if route_id not in self.routes:
            return []
        k = self.route_list.index(route_id)
        out = []
        for sid, st in self.stations.items():
            if any(k in self.stop_routes.get(c, set()) for c in st["children"]):
                out.append({"id": sid, "name": st["name"], "lat": st["lat"], "lon": st["lon"]})
        return sorted(out, key=lambda s: norm(s["name"]))

    # ------------------------------------------------------------------ passages
    def _scheduled(self, stops: list[str], route_k: Optional[int], now: datetime, horizon_s: int = 3 * 3600):
        """(heure locale, course, quai) des passages prévus entre maintenant (‑2 min) et l'horizon."""
        local = now.astimezone(PARIS)
        out = []
        for back in (1, 0):  # les courses de la veille après minuit (heures ≥ 24:00), puis celles du jour
            day = local.date() - timedelta(days=back)
            act = self.active(day)
            if not act:
                continue
            base = datetime(day.year, day.month, day.day, tzinfo=PARIS)
            lo = int((local - base).total_seconds()) - 120
            hi = lo + horizon_s + 120
            for s in stops:
                a = self.st_secs.get(s)
                if not a:
                    continue
                tr = self.st_trip[s]
                i = bisect_left(a, lo)
                while i < len(a) and a[i] <= hi:
                    k = tr[i]
                    if (route_k is None or self.trip_route[k] == route_k) and self.trip_service[k] in act:
                        out.append((base + timedelta(seconds=a[i]), k, s))
                    i += 1
        return out

    def departures(self, station_id: str, route_id: str, now: datetime, rt: Optional[dict] = None, limit: int = 12) -> list[dict]:
        st = self.stations.get(station_id)
        if not st or route_id not in self.routes:
            return []
        rk = self.route_list.index(route_id)
        seen = set()
        out = []
        for when, k, s in self._scheduled(st["children"], rk, now):
            if (k, s) in seen:
                continue
            seen.add((k, s))
            real = (rt or {}).get(self.trip_ids[k], {}).get(s)
            t = datetime.fromtimestamp(real, PARIS) if real else when
            out.append({"time": t, "destination": self.trip_head[k] or self.routes[route_id]["name"], "direction_id": self.trip_dir[k],
                        "realtime": bool(real)})
        out = [d for d in out if d["time"] >= now - timedelta(seconds=30)]
        out.sort(key=lambda d: d["time"])
        return out[:limit]

    def direction_groups(self, station_id: str, route_id: str) -> list[dict]:
        """Les deux sens d'une ligne à une station : le terminus le plus fréquent, puis les autres (services partiels)."""
        st = self.stations.get(station_id)
        if not st or route_id not in self.routes:
            return []
        rk = self.route_list.index(route_id)
        by_dir: dict[int, Counter] = defaultdict(Counter)
        for c in st["children"]:
            for k in self.st_trip.get(c, ()):
                if self.trip_route[k] == rk and self.trip_head[k]:
                    by_dir[self.trip_dir[k]][self.trip_head[k]] += 1
        groups = []
        for d in sorted(by_dir):
            names = [n for n, _ in by_dir[d].most_common()]
            groups.append({"name": names[0], "names": names, "partial": names[1:]})
        return groups

    def journeys(self, from_id: str, to_id: str, now: datetime, limit: int = 4) -> list[dict]:
        """Trajets directs (sans correspondance) d'une station à l'autre : mêmes courses, dans le bon ordre."""
        a, b = self.stations.get(from_id), self.stations.get(to_id)
        if not a or not b:
            return []
        arr: dict[int, datetime] = {}
        for when, k, _ in self._scheduled(b["children"], None, now, horizon_s=5 * 3600):
            if k not in arr or when < arr[k]:
                arr[k] = when
        out = []
        for when, k, _ in sorted(self._scheduled(a["children"], None, now), key=lambda x: x[0]):
            t2 = arr.get(k)
            if t2 and t2 > when and when >= now - timedelta(seconds=30):
                r = self.routes[self.route_list[self.trip_route[k]]]
                out.append({"dep": when, "arr": t2, "line": r, "direction": self.trip_head[k]})
            if len(out) >= limit:
                break
        return out


# ---------------------------------------------------------------------- GTFS-RT (protobuf, décodé à la main)
def _varint(b: bytes, i: int) -> tuple[int, int]:
    x = shift = 0
    while True:
        c = b[i]
        i += 1
        x |= (c & 0x7F) << shift
        if c < 0x80:
            return x, i
        shift += 7


def _fields(b: bytes):
    """(numéro de champ, type, valeur) d'un message protobuf : entier pour les varints, octets pour le reste."""
    i, n = 0, len(b)
    while i < n:
        key, i = _varint(b, i)
        f, wt = key >> 3, key & 7
        if wt == 0:
            v, i = _varint(b, i)
        elif wt == 2:
            ln, i = _varint(b, i)
            v = b[i:i + ln]
            i += ln
        elif wt == 1:
            v = b[i:i + 8]
            i += 8
        elif wt == 5:
            v = b[i:i + 4]
            i += 4
        else:
            raise ValueError("protobuf: type inconnu")
        yield f, wt, v


def parse_trip_updates(data: bytes) -> dict[str, dict[str, int]]:
    """FeedMessage GTFS-RT → {trip_id: {stop_id: heure (epoch)}} (départ, sinon arrivée ; heure absolue seulement)."""
    out: dict[str, dict[str, int]] = {}
    for f, wt, ent in _fields(data):
        if f != 2 or wt != 2:  # entity
            continue
        for f2, wt2, tu in _fields(ent):
            if f2 != 3 or wt2 != 2:  # trip_update
                continue
            trip_id, stops = None, {}
            for f3, wt3, v in _fields(tu):
                if f3 == 1 and wt3 == 2:  # trip
                    for f4, wt4, v4 in _fields(v):
                        if f4 == 1 and wt4 == 2:
                            trip_id = v4.decode("utf-8", "replace")
                elif f3 == 2 and wt3 == 2:  # stop_time_update
                    sid, arr, dep, skipped = None, None, None, False
                    for f4, wt4, v4 in _fields(v):
                        if f4 == 4 and wt4 == 2:
                            sid = v4.decode("utf-8", "replace")
                        elif f4 in (2, 3) and wt4 == 2:
                            t = None
                            for f5, wt5, v5 in _fields(v4):
                                if f5 == 2 and wt5 == 0:
                                    t = v5
                            if f4 == 2:
                                arr = t
                            else:
                                dep = t
                        elif f4 == 5 and wt4 == 0 and v4 == 1:  # SKIPPED
                            skipped = True
                    t = dep or arr
                    if sid and t and not skipped:
                        stops[sid] = t
            if trip_id and stops:
                out.setdefault(trip_id, {}).update(stops)
    return out
