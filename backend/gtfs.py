"""Réseaux publiés en GTFS + GTFS-RT, sans clé (Nancy, Nice, Menton, Lyon, Marseille, Milan…).

Les horaires prévus viennent du fichier GTFS (zip, rechargé chaque jour) ; les heures réelles du flux GTFS-RT
« TripUpdates » (quelques ko, relu toutes les 30 s). Tout est gardé en mémoire de façon compacte : pour chaque arrêt,
deux tableaux (heure de départ en secondes, numéro de course), triés par heure. Pour les gros réseaux (Lyon, Milan :
300 Mo une fois décompressés), seuls les arrêts demandés sont gardés (`keep`).

Un index léger de toutes les stations (nom, position, lignes, terminus de chaque sens) est préparé à part
(`build_index`, chaque semaine par GitHub) : la recherche et les arrêts proches marchent sans charger le réseau.

Fonctions pures (sans réseau) : faciles à tester avec un petit GTFS fabriqué à la main.
"""
from __future__ import annotations

import csv
import io
import math
import os
import pickle
import re
import sqlite3
import sys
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
ROUTE_MODES = {"0": "tram", "1": "metro", "2": "train", "3": "bus", "5": "tram", "6": "metro", "7": "metro", "11": "bus", "12": "metro",
               "100": "train", "106": "train", "109": "rer", "400": "metro", "401": "metro", "700": "bus", "702": "bus", "704": "bus",
               "715": "bus", "900": "tram"}


def norm(s: str) -> str:
    s = unicodedata.normalize("NFKD", s or "").encode("ascii", "ignore").decode().lower()
    return re.sub(r"[^a-z0-9]", "", s)


ABBREV = {"st": "saint", "ste": "sainte", "pte": "porte", "gde": "grande", "av": "avenue", "bd": "boulevard", "pl": "place",
          "ch": "chemin", "rte": "route", "fg": "faubourg", "mal": "marechal", "gal": "general", "pdt": "president"}


def query_words(q: str) -> list[str]:
    """Les mots d'une recherche, abréviations dépliées : « st charles » → saint, charles ; « pte maillot » → porte, maillot."""
    return [ABBREV.get(w, w) for w in (norm(x) for x in re.split(r"[^0-9A-Za-zÀ-ÿ]+", q or "")) if w]


def hex_color(c: str, default: str) -> str:
    c = (c or "").strip().lstrip("#")
    return f"#{c.upper()}" if re.fullmatch(r"[0-9A-Fa-f]{6}", c) else default


_SMALL = {"a", "al", "alla", "au", "aux", "d", "de", "dei", "del", "della", "delle", "des", "di", "du", "e", "en", "et", "il",
          "in", "l", "la", "le", "les", "lo", "sur", "sous"}
_UPPER = {"fs", "fnm", "sncf", "rer", "zi", "za", "zac", "cc", "chu", "iut", "ufr", "mjc", "rn", "rd", "sp", "ss", "tgv", "ter"}


def tidy_name(name: str) -> str:
    """Noms écrits tout en minuscules ou tout en capitales (« duomo m1 m3 », « GARE ROUTIERE ») → « Duomo M1 M3 »,
    « Gare Routiere » ; mots collés (« BraboisHopitaux ») séparés. Les noms déjà soignés ne bougent pas."""
    s = re.sub(r"\s+", " ", (name or "").strip())
    # « MacDonnell », « McDonald », « AsiaWorld » (Hong Kong) s'écrivent ainsi : pas des mots collés
    s = re.sub(r"(?<!\bMac)(?<!\bMc)(?<!\bAsia)(?<=[a-zàâäéèêëïîôöùûüç])(?=[A-Z][a-zàâäéèêëïîôöùûüç])", " ", s)
    letters = [c for c in s if c.isalpha()]
    if not letters or not (all(c.islower() for c in letters) or all(c.isupper() for c in letters)):
        return s
    out = []
    for i, w in enumerate(re.split(r"([ \-/(])", s.lower())):
        if not w or w in " -/(":
            out.append(w)
        elif re.fullmatch(r"[a-z]\d+[a-z]?", w) or w in _UPPER:
            out.append(w.upper())
        elif i and w in _SMALL:
            out.append(w)
        else:
            el = re.match(r"(l|d|dell|all|nell|sull|dall)(['’])(.+)", w)
            if el:  # « l'est » → « l'Est » (« L'Est » en début de nom)
                pre = el.group(1) if i else el.group(1).capitalize()
                out.append(pre + el.group(2) + el.group(3)[0].upper() + el.group(3)[1:])
            else:
                out.append(w[0].upper() + w[1:])
    return "".join(out)


_NETEX_ID = re.compile(r"^[^:]+:[A-Za-z]+:[^:]*:([^:]+):[^:]*$")


def id_core(x: str) -> str:
    """Forme courte d'un identifiant de flux temps réel (10.0) : « NAVINEO:StopPoint:BP:1003:LOC » → « 1003 »,
    « TCAR:1 » → « 1 », « 4521 » → « 4521 ». Sert à retrouver une course ou un arrêt écrits autrement dans le GTFS."""
    x = x or ""
    m = _NETEX_ID.match(x)
    if m:
        return m.group(1)
    return x.rsplit(":", 1)[1] if ":" in x and not x.endswith(":") else x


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


NUMERIC_HEAD = re.compile(r"\d{2,6}[A-Z]?")  # « 6127 », « 891 » : un numéro de train, pas un terminus


def _has_headsigns(z: zipfile.ZipFile) -> bool:
    it = _rows(z, "trips.txt")
    head = next(it, [])
    if "trip_headsign" not in head:
        return False
    i = head.index("trip_headsign")
    n = filled = 0
    for r in it:
        n += 1
        v = r[i].strip() if i < len(r) else ""
        filled += bool(v) and not NUMERIC_HEAD.fullmatch(v)  # V11 : SNCF met le numéro du train à la place du terminus
        if n >= 300:
            break
    return filled * 2 >= n


class Gtfs:
    """Un réseau chargé en mémoire (tout, ou seulement les stations de `keep`)."""

    tz = PARIS  # V14 (VILLE-03) : le fuseau des horaires du réseau (networks.json, « tz ») : posé par le serveur après la lecture

    def __init__(self, data, keep: Optional[Iterable[str]] = None, remap: Optional[dict] = None):
        z = zipfile.ZipFile(io.BytesIO(data) if isinstance(data, (bytes, bytearray)) else data)
        self.keep: Optional[set[str]] = None if keep is None else set(keep)
        self._read_places(z, remap)
        kept = None if self.keep is None else self._kept(self.keep)
        self._read_times(z, kept)

    def _read_places(self, z: zipfile.ZipFile, remap: Optional[dict]) -> None:
        """Les lignes et les stations (quais regroupés), sans les horaires."""
        # lignes
        self.routes: dict[str, dict] = {}
        it = _rows(z, "routes.txt")
        head = next(it, [])
        ix = {h: i for i, h in enumerate(head)}
        for r in it:
            g = lambda k, d="": r[ix[k]] if k in ix and ix[k] < len(r) else d  # noqa: E731
            rid = g("route_id")
            code = (g("route_short_name") or g("route_long_name")[:6] or rid).strip()
            mode = ROUTE_MODES.get(g("route_type", "3"), "bus")
            mode = (remap or {}).get(mode, mode)  # un tram publié comme métro (Reims, Rouen…)
            if mode == "metro" and code.isdigit():  # Milan : « 1 » → « M1 »
                code = f"M{code}"
            self.routes[rid] = {"id": rid, "code": code[:6], "name": tidy_name(g("route_long_name")),
                                "mode": mode,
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
                parents[g("stop_id")] = (tidy_name(g("stop_name")), lat, lon)
            elif lt == "0":
                self.stops[g("stop_id")] = (tidy_name(g("stop_name")), lat, lon, g("parent_station"))
        # stations : la station parente si elle existe, sinon l'arrêt lui-même
        self.stations: dict[str, dict] = {}
        for sid, (name, lat, lon, par) in self.stops.items():
            key = par if par and par in parents else sid
            if key not in self.stations:
                pn, plat, plon = parents.get(key, (name, lat, lon))
                self.stations[key] = {"id": key, "name": pn or name, "lat": plat, "lon": plon, "children": []}
            self.stations[key]["children"].append(sid)
        # arrêts sans station parente, de même nom, à moins de 350 m (les quais d'un même arrêt) : une seule station,
        # nommée d'après son plus petit identifiant (stable d'une version du fichier à l'autre)
        self.alias: dict[str, str] = {}
        lone: dict[str, list[str]] = defaultdict(list)
        for k, st in self.stations.items():
            if k not in parents and len(st["children"]) == 1:
                lone[norm(st["name"])].append(k)
        for ks in lone.values():
            if len(ks) < 2:
                continue
            groups: list[list[str]] = []
            for k in sorted(ks):
                st = self.stations[k]
                for gr in groups:
                    h = self.stations[gr[0]]
                    if haversine_m(st["lat"], st["lon"], h["lat"], h["lon"]) <= 350:
                        gr.append(k)
                        break
                else:
                    groups.append([k])
            for gr in groups:
                if len(gr) < 2:
                    continue
                head = self.stations[gr[0]]
                for k in gr[1:]:
                    head["children"] += self.stations.pop(k)["children"]
                    self.alias[k] = gr[0]
                head["lat"] = sum(self.stops[c][1] for c in head["children"]) / len(head["children"])
                head["lon"] = sum(self.stops[c][2] for c in head["children"]) / len(head["children"])

    def _kept(self, keep: Iterable[str], stations: Optional[dict] = None) -> set[str]:
        """Gros réseau : seulement les quais des stations demandées (un premier passage sur les horaires)."""
        want = set(keep)
        want |= {self.alias[x] for x in want if x in self.alias}
        kept: set[str] = set()
        for k, st in (self.stations if stations is None else stations).items():
            if k in want or any(c in want for c in st["children"]):
                kept.update(st["children"])
        return kept

    def _read_times(self, z: zipfile.ZipFile, kept: Optional[set[str]]) -> None:
        heads = _has_headsigns(z)
        last_stop: dict[str, tuple[int, str]] = {}  # course → (heure, quai) du dernier arrêt, si les terminus manquent
        pre: Optional[list[tuple[str, int, str]]] = [] if kept is not None else None
        # V11 (gares, onglet Arrivées) : pour les réseaux chargés en partie (les trains SNCF), la gare d'origine de
        # chaque course gardée et l'arrêt (arrivée → départ) à chaque quai gardé. Les lignes d'une course se suivent
        # dans stop_times.txt : on garde la plus petite stop_sequence de chaque groupe, sans lire les heures des autres.
        origin_stop: dict[str, str] = {}
        dwell_at: dict[tuple[str, str], int] = {}
        if kept is not None or not heads:
            it = _rows(z, "stop_times.txt")
            head = next(it, [])
            ix = {h: i for i, h in enumerate(head)}
            i_trip, i_dep, i_arr, i_stop = ix.get("trip_id"), ix.get("departure_time"), ix.get("arrival_time"), ix.get("stop_id")
            i_seq = ix.get("stop_sequence")
            g_tid: Optional[str] = None
            g_first: tuple[int, str] = (1 << 30, "")
            g_kept = False
            for r in it:
                try:
                    s = r[i_stop]
                    if pre is not None:
                        tid = r[i_trip]
                        if tid != g_tid:
                            if g_kept and g_first[1]:
                                origin_stop[g_tid] = g_first[1]
                            g_tid, g_first, g_kept = tid, (1 << 30, ""), False
                        q = int(r[i_seq]) if i_seq is not None and r[i_seq] else (0 if not g_first[1] else 1 << 31)
                        if q < g_first[0]:
                            g_first = (q, s)
                    if kept is not None and s not in kept and heads:
                        continue
                    t = r[i_dep] or r[i_arr]
                    if not t:
                        continue
                    sec, tid = secs(t), r[i_trip]
                    if not heads:
                        lt = last_stop.get(tid)
                        if lt is None or sec >= lt[0]:
                            last_stop[tid] = (sec, s)
                    if pre is not None and s in kept:
                        pre.append((tid, sec, s))
                        g_kept = True
                        if r[i_dep] and r[i_arr] and (dw := sec - secs(r[i_arr])) > 0:
                            dwell_at[(tid, s)] = min(dw, 3600)
                except (IndexError, ValueError, TypeError):
                    continue
            if pre is not None and g_kept and g_first[1]:
                origin_stop[g_tid] = g_first[1]
        need = {x[0] for x in pre} if pre is not None else None
        # courses
        self.trip_ids: list[str] = []
        self.trip_index: dict[str, int] = {}
        self.trip_route = array("i")
        self.trip_dir = array("b")
        self.trip_head: list[str] = []
        self.trip_num: list[str] = []  # V10 : numéro commercial (trains : « 6611 »), pour le tableau d'une gare
        self.trip_orig: list[str] = []  # V11 : la gare d'origine (onglet Arrivées) ; vide hors réseaux chargés en partie
        self.trip_service: list[str] = []
        route_ix = {rid: k for k, rid in enumerate(self.routes)}
        self.route_list = list(self.routes)
        it = _rows(z, "trips.txt")
        head = next(it, [])
        ix = {h: i for i, h in enumerate(head)}
        for r in it:
            g = lambda k, d="": r[ix[k]] if k in ix and ix[k] < len(r) else d  # noqa: E731
            rid = g("route_id")
            if rid not in route_ix or (need is not None and g("trip_id") not in need):
                continue
            self.trip_index[g("trip_id")] = len(self.trip_ids)
            self.trip_ids.append(g("trip_id"))
            self.trip_route.append(route_ix[rid])
            d = g("direction_id", "0")
            self.trip_dir.append(int(d) if d in ("0", "1") else 0)
            hs = tidy_name(g("trip_headsign"))
            num = g("trip_short_name")
            if NUMERIC_HEAD.fullmatch(hs or ""):  # V11 (gares) : le « terminus » est le numéro du train
                num, hs = num or hs, ""
            if not hs and g("trip_id") in last_stop:  # pas de terminus écrit : le nom du dernier arrêt de la course
                hs = self.stops.get(last_stop[g("trip_id")][1], ("",))[0]
            self.trip_head.append(hs)
            self.trip_num.append(num[:8])
            self.trip_orig.append(self.stops.get(origin_stop[g("trip_id")], ("",))[0] if g("trip_id") in origin_stop else "")
            self.trip_service.append(g("service_id"))
        self._read_calendar(z)
        # horaires : pour chaque quai, (départ, course) triés par heure
        st_secs: dict[str, array] = defaultdict(lambda: array("i"))
        st_trip: dict[str, array] = defaultdict(lambda: array("i"))
        st_dwell: dict[str, array] = defaultdict(lambda: array("i"))
        subset = pre is not None
        for tid, sec, s in pre or ():
            k = self.trip_index.get(tid)
            if k is not None:
                st_secs[s].append(sec)
                st_trip[s].append(k)
                st_dwell[s].append(dwell_at.get((tid, s), 0))
        pre = None
        dwell_at = {}
        origin_stop = {}
        it = iter(()) if subset else _rows(z, "stop_times.txt")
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
        self.st_dwell: dict[str, array] = {}  # V11 : secondes d'arrêt à quai (réseaux chargés en partie seulement)
        self.stop_routes: dict[str, set[int]] = {}
        for s, a in st_secs.items():
            order = sorted(range(len(a)), key=a.__getitem__)
            tr = st_trip[s]
            self.st_secs[s] = array("i", (a[j] for j in order))
            self.st_trip[s] = array("i", (tr[j] for j in order))
            if s in st_dwell:
                dw = st_dwell[s]
                self.st_dwell[s] = array("i", (dw[j] for j in order))
            self.stop_routes[s] = {self.trip_route[k] for k in self.st_trip[s]}
        # lignes dont les courses ont bien deux sens (direction_id 0 et 1)
        seen_dir: dict[int, set] = defaultdict(set)
        for k, rk in enumerate(self.trip_route):
            seen_dir[rk].add(self.trip_dir[k])
        self._two_way = {rk for rk, ds in seen_dir.items() if len(ds) > 1}
        # stations sans aucun passage : inutiles
        self.stations = {k: v for k, v in self.stations.items() if any(c in self.st_secs for c in v["children"])}
        self._norm = {k: norm(v["name"]) for k, v in self.stations.items()}

    def _read_calendar(self, z: zipfile.ZipFile) -> None:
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

    # ------------------------------------------------------------------ V14 (PERF-03) : le fichier découpé (voir cut)
    @classmethod
    def from_cut(cls, path: str, keep: Iterable[str]) -> "Gtfs":
        """Les stations de `keep`, lues dans le fichier découpé : le même objet que Gtfs(zip, keep), sans relire le zip."""
        self = cls.__new__(cls)
        self.keep = set()
        db = _cut_open(path)
        try:
            base = pickle.loads(db.execute("SELECT v FROM meta WHERE k='base'").fetchone()[0])
        finally:
            db.close()
        for k, v in base.items():
            setattr(self, k, v)
        self._cut = path
        self._all = self.stations  # toutes les stations du fichier ; `stations` : celles dont les horaires sont lus
        self.trip_ids, self.trip_index, self.trip_head, self.trip_num, self.trip_orig, self.trip_service = [], {}, [], [], [], []
        self.trip_route, self.trip_dir = array("i"), array("b")
        self._global: dict[int, int] = {}  # numéro de la course dans le fichier → ici
        self.st_secs, self.st_trip, self.st_dwell, self.stop_routes = {}, {}, {}, {}
        self.stations, self._norm, self._two_way = {}, {}, set()
        self.add(keep)
        return self

    def add(self, keep: Iterable[str]) -> None:
        """Les horaires de quelques stations de plus (quelques millièmes de seconde). Les tables sont remplacées d'un
        coup : une réponse en cours continue de lire les anciennes."""
        keep = set(keep)
        quays = [q for q in self._kept(keep, self._all) if q not in self.st_secs]
        db = _cut_open(self._cut)
        try:
            got = {}
            for i in range(0, len(quays), 500):
                part = quays[i:i + 500]
                for q, *blobs in db.execute(f"SELECT q, secs, trips, dwell FROM st WHERE q IN ({','.join('?' * len(part))})", part):
                    arr = []
                    for b in blobs:
                        x = array("i")
                        x.frombytes(b)
                        arr.append(x)
                    got[q] = arr
            new = sorted({g for v in got.values() for g in v[1]} - self._global.keys())
            for i in range(0, len(new), 500):
                part = new[i:i + 500]
                for g, tid, rk, d, head, num, orig, service in db.execute(f"SELECT * FROM trip WHERE g IN ({','.join('?' * len(part))}) ORDER BY g", part):
                    self._global[g] = self.trip_index[tid] = len(self.trip_ids)
                    self.trip_ids.append(tid)
                    self.trip_route.append(rk)
                    self.trip_dir.append(d)
                    self.trip_head.append(head)
                    self.trip_num.append(num)
                    self.trip_orig.append(orig)
                    self.trip_service.append(service)
        finally:
            db.close()
        at = self._global
        self.st_trip = {**self.st_trip, **{q: array("i", (at[g] for g in v[1])) for q, v in got.items()}}
        self.st_dwell = {**self.st_dwell, **{q: v[2] for q, v in got.items()}}
        self.stop_routes = {**self.stop_routes, **{q: {self.trip_route[k] for k in self.st_trip[q]} for q in got}}
        self.st_secs = {**self.st_secs, **{q: v[0] for q, v in got.items()}}
        seen_dir: dict[int, set] = defaultdict(set)
        for k, rk in enumerate(self.trip_route):
            seen_dir[rk].add(self.trip_dir[k])
        self._two_way = {rk for rk, ds in seen_dir.items() if len(ds) > 1}
        self.stations = {k: v for k, v in self._all.items() if any(c in self.st_secs for c in v["children"])}
        self._norm = {k: norm(v["name"]) for k, v in self.stations.items()}
        self._words_cache = None
        self.keep = self.keep | keep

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
    def resolve(self, station_id: str) -> str:
        """Un ancien identifiant (quai regroupé avec ses voisins, ou quai d'une station) → celui de sa station."""
        if station_id in self.stations:
            return station_id
        if station_id in self.alias:
            return self.alias[station_id]
        par = self.stops.get(station_id, (None, 0, 0, ""))[3] if hasattr(self, "stops") else ""
        return par if par in self.stations else station_id

    def station(self, station_id: str) -> Optional[dict]:
        return self.stations.get(self.resolve(station_id))

    def station_lines(self, station_id: str, mode: Optional[str] = None) -> list[dict]:
        station_id = self.resolve(station_id)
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
        """Par mots : « gare part dieu » trouve « Gare Part-Dieu Villette », « st charles » trouve « Saint-Charles » (et
        « Gare St Charles »). D'abord le nom exact, puis les noms où la recherche commence un mot, puis ceux qui ont tous
        les mots ; à rang égal, les stations de métro, tram ou train avant les arrêts de bus, et les grandes avant les
        petites."""
        words = query_words(q)
        nq = "".join(words)
        if len(nq) < 2:
            return []
        wordsof = getattr(self, "_words_cache", None)
        if wordsof is None:
            wordsof = {k: query_words(v["name"]) for k, v in self.stations.items()}
            self._words_cache = wordsof
        hits = []
        for k in self.stations:
            toks = wordsof.get(k) or []
            joined = "".join(toks)
            if joined == nq:
                score = 0
            elif any("".join(toks[i:]).startswith(nq) for i in range(len(toks))):
                score = 1
            elif all(any(t.startswith(w) for t in toks) or (len(w) >= 4 and w in joined) for w in words):
                score = 2 if toks and toks[0].startswith(words[0]) else 3
            else:
                continue
            lines = self.station_lines(k)
            heavy = 0 if any(r["mode"] != "bus" for r in lines) else 1
            hits.append((score, heavy, -len(lines), len(joined), k))
        out = []
        for *_, k in sorted(hits)[:limit]:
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
        local = now.astimezone(self.tz)
        out = []
        for back in (1, 0):  # les courses de la veille après minuit (heures ≥ 24:00), puis celles du jour
            day = local.date() - timedelta(days=back)
            act = self.active(day)
            if not act:
                continue
            base = datetime(day.year, day.month, day.day, tzinfo=self.tz)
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
        st = self.station(station_id)
        if not st or route_id not in self.routes:
            return []
        rk = self.route_list.index(route_id)
        seen = set()
        out = []
        for when, k, s in self._scheduled(st["children"], rk, now):
            if (k, s) in seen:
                continue
            seen.add((k, s))
            # 10.0 : l'identifiant exact, sinon sa forme courte (flux qui écrit « TCAR:1 » quand le GTFS dit « 1 »)
            tid = self.trip_ids[k]
            tu = (rt or {}).get(tid) or (rt or {}).get(id_core(tid)) or {}
            if tu.get("~x") or tu.get(f"~s:{s}") or tu.get(f"~s:{id_core(s)}"):
                continue  # V10 : course supprimée, ou qui ne s'arrête plus ici
            real = tu.get(s) or tu.get(id_core(s))
            if not real and (d := tu.get(f"~d:{s}", tu.get(f"~d:{id_core(s)}", tu.get("~d")))) is not None and abs(d) < 4 * 3600:
                real = int(when.timestamp()) + d  # le flux ne donne que le retard
            t = datetime.fromtimestamp(real, self.tz) if real else when
            out.append({"time": t, "destination": self.trip_head[k] or self.routes[route_id]["name"], "direction_id": self.trip_dir[k],
                        "realtime": bool(real), "_same": (when, s, self.trip_head[k], self.trip_dir[k])})
        out = [d for d in out if d["time"] >= now - timedelta(seconds=30)]
        # V14 lot 10 (Naples : « 4:38, 4:38 ») : la même course publiée deux fois, dans deux calendriers. Même heure prévue, même
        # destination, même quai : une seule reste, celle qui est en direct.
        once: dict = {}
        for d in out:
            k = d.pop("_same")
            if k not in once or (d["realtime"] and not once[k]["realtime"]):
                once[k] = d
        return sorted(once.values(), key=lambda d: d["time"])[:limit]

    def _dwell(self, s: str, when: datetime, k: int) -> int:
        """Secondes d'arrêt à quai de la course k (0 si on ne sait pas)."""
        dw = self.st_dwell.get(s)
        if not dw:
            return 0
        a, tr = self.st_secs[s], self.st_trip[s]
        base = datetime(when.year, when.month, when.day, tzinfo=when.tzinfo)
        sec = int((when - base).total_seconds())
        for x in (sec, sec + 86400):  # une course d'après minuit est rangée à « 24:xx » de la veille
            i = bisect_left(a, x)
            while i < len(a) and a[i] == x:
                if tr[i] == k:
                    return dw[i]
                i += 1
        return 0

    def board(self, station_id: str, now: datetime, rt: Optional[dict] = None, limit: int = 8, arrivals: bool = False) -> list[dict]:
        """V10 : le tableau des départs d'une gare, toutes lignes : heure prévue, retard (min), ligne, numéro, terminus,
        supprimé. Pour le style « Gare » sans clé SNCF (horaires et direct publics).
        V11 : `arrivals` — les trains qui arrivent : heure d'arrivée, et la gare d'origine dans « dest »."""
        st = self.station(station_id)
        if not st:
            return []
        seen = set()
        out = []
        here = norm(st["name"])
        for when, k, s in sorted(self._scheduled(st["children"], None, now), key=lambda x: x[0]):
            if k in seen:
                continue
            seen.add(k)
            if arrivals:
                orig = self.trip_orig[k] if k < len(self.trip_orig) else ""
                if not orig or norm(orig) == here:  # la course part d'ici : pas une arrivée
                    continue
                when = when - timedelta(seconds=self._dwell(s, when, k))
            tid = self.trip_ids[k]
            tu = (rt or {}).get(tid) or (rt or {}).get(id_core(tid)) or {}
            real = tu.get(s) or tu.get(id_core(s))
            if not real and (d := tu.get(f"~d:{s}", tu.get(f"~d:{id_core(s)}", tu.get("~d")))) is not None and abs(d) < 4 * 3600:
                real = int(when.timestamp()) + d
            delay = max(0, round((real - when.timestamp()) / 60)) if real else 0
            if when + timedelta(minutes=delay) < now - timedelta(seconds=30):
                continue
            r = self.routes[self.route_list[self.trip_route[k]]]
            nums = getattr(self, "trip_num", None)
            out.append({"time": when, "delay": delay, "line": r, "number": nums[k] if nums else "",
                        "dest": self.trip_head[k] or r["name"], "realtime": bool(real),
                        "cancelled": bool(tu.get("~x") or tu.get(f"~s:{s}") or tu.get(f"~s:{id_core(s)}"))})
            if arrivals:
                out[-1]["dest"] = orig
            # le terminus d'une course qui arrive ici (pas de départ) : la gare est son dernier arrêt
            elif out[-1]["dest"] and norm(out[-1]["dest"]) == here:
                out.pop()
            if len(out) >= limit:
                break
        if arrivals:
            out.sort(key=lambda d: d["time"])
        return out

    def timetable(self, station_id: str, route_id: str, day: date) -> list[tuple[int, str]]:
        """Fiche horaire (10.0) : tous les passages prévus d'une ligne à une station pour une journée de service,
        (secondes depuis minuit — au-delà de 24 h pour les courses d'après minuit —, terminus), dans l'ordre."""
        st = self.station(station_id)
        if not st or route_id not in self.routes:
            return []
        rk = self.route_list.index(route_id)
        act = self.active(day)
        if not act:
            return []
        seen: set[int] = set()
        out = []
        for c in st["children"]:
            a = self.st_secs.get(c)
            if not a:
                continue
            tr = self.st_trip[c]
            for i in range(len(a)):
                k = tr[i]
                if k in seen or self.trip_route[k] != rk or self.trip_service[k] not in act:
                    continue
                seen.add(k)
                out.append((a[i], self.trip_head[k] or self.routes[route_id]["name"]))
        return sorted(set(out))  # (la même course publiée dans deux calendriers : une fois)

    def direction_groups(self, station_id: str, route_id: str) -> list[dict]:
        """Les deux sens d'une ligne à une station : le terminus le plus fréquent, puis les autres (services partiels)."""
        st = self.station(station_id)
        if not st or route_id not in self.routes:
            return []
        rk = self.route_list.index(route_id)
        by_dir: dict[int, Counter] = defaultdict(Counter)
        for c in st["children"]:
            for k in self.st_trip.get(c, ()):
                if self.trip_route[k] == rk and self.trip_head[k]:
                    by_dir[self.trip_dir[k]][self.trip_head[k]] += 1
        if len(by_dir) == 1 and rk not in self._two_way:  # sens non renseignés (Milan) : un choix par terminus
            return [{"name": n, "names": [n], "partial": []} for n, _ in next(iter(by_dir.values())).most_common()]
        groups = []
        for d in sorted(by_dir):
            names = [n for n, _ in by_dir[d].most_common()]
            groups.append({"name": names[0], "names": names, "partial": names[1:]})
        return groups

    def journeys(self, from_id: str, to_id: str, now: datetime, limit: int = 4) -> list[dict]:
        """Trajets directs (sans correspondance) d'une station à l'autre : mêmes courses, dans le bon ordre."""
        a, b = self.station(from_id), self.station(to_id)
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


# ---------------------------------------------------------------------- index léger des stations
def build_index(g: Gtfs) -> dict:
    """Ce qu'il faut pour chercher une station, trouver les arrêts proches et choisir un sens, sans les horaires :
    routes [id, numéro, nom, mode, couleur, texte] ; stations [id, nom, lat, lon, [[route, [terminus sens 0], [sens 1]]…]]."""
    rix = {rid: i for i, rid in enumerate(g.route_list)}
    used: set[int] = set()
    stations = []
    for sid, st in g.stations.items():
        lines = []
        for r in g.station_lines(sid):
            lines.append([rix[r["id"]], *[gp["names"][:4] for gp in g.direction_groups(sid, r["id"])]])
            used.add(rix[r["id"]])
        if lines:
            stations.append([sid, st["name"], round(st["lat"], 5), round(st["lon"], 5), lines])
    routes = [[r["id"], r["code"], r["name"], r["mode"], r["color"], r["text_color"]] for r in (g.routes[x] for x in g.route_list)]
    return {"routes": routes, "stations": stations, "alias": g.alias}


class StopIndex:
    """L'index d'un réseau (voir build_index) : mêmes réponses que Gtfs pour la recherche, les arrêts proches, les lignes
    d'une station et ses sens — sans rien charger d'autre."""

    def __init__(self, data: dict):
        self.meta = {k: v for k, v in data.items() if k not in ("routes", "stations", "alias")}
        self.alias: dict[str, str] = data.get("alias") or {}
        self.route_list = [r[0] for r in data["routes"]]
        self.routes = {r[0]: {"id": r[0], "code": r[1], "name": r[2], "mode": r[3], "color": r[4], "text_color": r[5]} for r in data["routes"]}
        self.stations: dict[str, dict] = {}
        self.lines: dict[str, list] = {}
        for sid, name, lat, lon, lines in data["stations"]:
            self.stations[sid] = {"id": sid, "name": name, "lat": lat, "lon": lon}
            self.lines[sid] = lines
        self._norm = {k: norm(v["name"]) for k, v in self.stations.items()}

    def resolve(self, station_id: str) -> str:
        return station_id if station_id in self.stations else self.alias.get(station_id, station_id)

    def station(self, station_id: str) -> Optional[dict]:
        return self.stations.get(self.resolve(station_id))

    def station_lines(self, station_id: str, mode: Optional[str] = None) -> list[dict]:
        out = [self.routes[self.route_list[x[0]]] for x in self.lines.get(self.resolve(station_id), [])]
        if mode:
            out = [r for r in out if r["mode"] == mode]
        return sorted(out, key=lambda r: (len(r["code"]), r["code"]))

    def direction_groups(self, station_id: str, route_id: str) -> list[dict]:
        for x in self.lines.get(self.resolve(station_id), []):
            if self.route_list[x[0]] == route_id:
                return [{"name": names[0], "names": names, "partial": names[1:]} for names in x[1:] if names]
        return []

    def route_stations(self, route_id: str) -> list[dict]:
        if route_id not in self.routes:
            return []
        k = self.route_list.index(route_id)
        out = [{"id": sid, "name": st["name"], "lat": st["lat"], "lon": st["lon"]}
               for sid, st in self.stations.items() if any(x[0] == k for x in self.lines[sid])]
        return sorted(out, key=lambda s: norm(s["name"]))

    nearby = Gtfs.nearby
    search = Gtfs.search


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


def _int64(v: int) -> int:
    return v - (1 << 64) if v >= 1 << 63 else v


def parse_trip_updates(data: bytes) -> dict[str, dict[str, int]]:
    """FeedMessage GTFS-RT → {trip_id: {stop_id: heure (epoch)}} (départ, sinon arrivée). Quand le flux ne donne qu'un
    retard (en secondes), il est rangé sous « ~d:<stop_id> » ; le retard de toute la course sous « ~d »."""
    out: dict[str, dict[str, int]] = {}
    for f, wt, ent in _fields(data):
        if f != 2 or wt != 2:  # entity
            continue
        for f2, wt2, tu in _fields(ent):
            if f2 != 3 or wt2 != 2:  # trip_update
                continue
            trip_id, stops = None, {}
            last_delay = None
            for f3, wt3, v in _fields(tu):
                if f3 == 1 and wt3 == 2:  # trip
                    for f4, wt4, v4 in _fields(v):
                        if f4 == 1 and wt4 == 2:
                            trip_id = v4.decode("utf-8", "replace")
                        elif f4 == 4 and wt4 == 0 and v4 == 3:  # V10 : course supprimée (CANCELED)
                            stops["~x"] = 1
                elif f3 == 5 and wt3 == 0:  # delay de toute la course
                    stops["~d"] = _int64(v)
                elif f3 == 2 and wt3 == 2:  # stop_time_update
                    sid, arr, dep, skipped, delay = None, None, None, False, None
                    for f4, wt4, v4 in _fields(v):
                        if f4 == 4 and wt4 == 2:
                            sid = v4.decode("utf-8", "replace")
                        elif f4 in (2, 3) and wt4 == 2:
                            t = None
                            for f5, wt5, v5 in _fields(v4):
                                if f5 == 2 and wt5 == 0:
                                    t = v5
                                elif f5 == 1 and wt5 == 0 and (delay is None or f4 == 3):
                                    delay = _int64(v5)
                            if f4 == 2:
                                arr = t
                            else:
                                dep = t
                        elif f4 == 5 and wt4 == 0 and v4 == 1:  # SKIPPED
                            skipped = True
                    t = dep or arr
                    if sid and skipped:  # V10 : l'arrêt est sauté (le train ne s'arrête plus ici)
                        stops[f"~s:{sid}"] = 1
                    if sid and t and not skipped:
                        stops[sid] = t
                    elif sid and delay is not None and not skipped:
                        stops[f"~d:{sid}"] = delay
                        last_delay = delay
            if last_delay is not None and "~d" not in stops:
                stops["~d"] = last_delay
            if trip_id and stops:
                out.setdefault(trip_id, {}).update(stops)
    return out


# V12.0.6 : la recherche par mots de l'horaire complet, aussi pour l'index des stations (Île-de-France : réponse tout de
# suite, sans attendre PRIM)
StopIndex.search = Gtfs.search


# ---------------------------------------------------------------- V14 (PERF-03) : le fichier d'un gros réseau, découpé
# Avant : chaque nouvel arrêt demandé faisait relire tout le fichier (Nantes 25 s, Lyon 16 s, mesuré le 21/12). Une fois
# par fichier (donc une fois par jour), ses horaires sont rangés par quai dans une petite base sur le disque ; un nouvel
# arrêt ne lit que ses quais. Fait dans un processus à part (« python gtfs.py --cut zip sortie remap ») : la mémoire est
# rendue ensuite, et le serveur répond pendant ce temps.
CUT_VERSION = 1


def _cut_open(path: str) -> sqlite3.Connection:
    return sqlite3.connect(f"file:{path}?mode=ro&immutable=1", uri=True)


def cut_mark(zip_path: str, remap: Optional[dict]) -> str:
    st = os.stat(zip_path)
    return f"{CUT_VERSION}|{st.st_size}|{int(st.st_mtime)}|{sorted((remap or {}).items())}"


def cut_ok(path: str, zip_path: str, remap: Optional[dict] = None) -> bool:
    """Le découpage existe et vient bien de ce fichier."""
    if not os.path.exists(path):
        return False
    try:
        db = _cut_open(path)
        try:
            return db.execute("SELECT v FROM meta WHERE k='mark'").fetchone()[0] == cut_mark(zip_path, remap)
        finally:
            db.close()
    except (sqlite3.Error, TypeError):
        return False


def cut(zip_path: str, out: str, remap: Optional[dict] = None) -> None:
    """Range les horaires du fichier par quai (mêmes règles que Gtfs(zip, keep)) ; `out` n'apparaît qu'une fois complet."""
    mark = cut_mark(zip_path, remap)
    z = zipfile.ZipFile(zip_path)
    g = Gtfs.__new__(Gtfs)
    g._read_places(z, remap)
    g._read_calendar(z)
    heads = _has_headsigns(z)
    route_ix = {rid: k for k, rid in enumerate(g.routes)}
    # courses : numéro d'ordre dans trips.txt
    trips: list[list] = []
    index: dict[str, int] = {}
    it = _rows(z, "trips.txt")
    ix = {h: i for i, h in enumerate(next(it, []))}
    for r in it:
        f = lambda k, d="": r[ix[k]] if k in ix and ix[k] < len(r) else d  # noqa: E731
        if f("route_id") not in route_ix:
            continue
        hs, num, d = tidy_name(f("trip_headsign")), f("trip_short_name"), f("direction_id", "0")
        if NUMERIC_HEAD.fullmatch(hs or ""):
            num, hs = num or hs, ""
        index[f("trip_id")] = len(trips)
        trips.append([f("trip_id"), route_ix[f("route_id")], int(d) if d in ("0", "1") else 0, hs, num[:8], "", sys.intern(f("service_id"))])
    # horaires : par quai, dans l'ordre du fichier ; et par course, son premier et son dernier arrêt
    quay_ix = {q: k for k, q in enumerate(g.stops)}
    names = list(g.stops)
    secs_of: dict[int, array] = defaultdict(lambda: array("i"))
    trip_of: dict[int, array] = defaultdict(lambda: array("i"))
    dwell_of: dict[int, array] = defaultdict(lambda: array("i"))
    first_seq, first_at = array("q", [1 << 40]) * len(trips), array("i", [-1]) * len(trips)
    last_sec, last_at = array("i", [-1]) * len(trips), array("i", [-1]) * len(trips)
    it = _rows(z, "stop_times.txt")
    ix = {h: i for i, h in enumerate(next(it, []))}
    i_trip, i_dep, i_arr, i_stop, i_seq = (ix.get(k) for k in ("trip_id", "departure_time", "arrival_time", "stop_id", "stop_sequence"))
    memo: dict[str, int] = {}  # « 08:12:00 » → secondes : les mêmes heures reviennent sans cesse

    def at(t: str) -> int:
        v = memo.get(t)
        if v is None:
            v = memo[t] = secs(t)
        return v
    for r in it:
        try:
            k = index.get(r[i_trip])
            if k is None:
                continue
            q = quay_ix.get(r[i_stop], -1)
            seq = int(r[i_seq]) if i_seq is not None and r[i_seq] else (0 if first_at[k] < 0 else 1 << 31)
            if seq < first_seq[k]:
                first_seq[k], first_at[k] = seq, q
            dep, arr = r[i_dep], r[i_arr]
            t = dep or arr
            if not t:
                continue
            sec = at(t)
            if sec >= last_sec[k]:
                last_sec[k], last_at[k] = sec, q
            if q < 0:
                continue
            dw = min(3600, max(0, sec - at(arr))) if dep and arr and dep != arr else 0
            secs_of[q].append(sec)
            trip_of[q].append(k)
            dwell_of[q].append(dw)
        except (IndexError, ValueError, TypeError):
            continue
    for k, tr in enumerate(trips):
        if first_at[k] >= 0:
            tr[5] = g.stops[names[first_at[k]]][0]
        if not heads and not tr[3] and last_at[k] >= 0:
            tr[3] = g.stops[names[last_at[k]]][0]
    tmp = f"{out}.part"
    if os.path.exists(tmp):
        os.remove(tmp)
    db = sqlite3.connect(tmp)
    try:
        db.executescript("PRAGMA journal_mode=OFF; PRAGMA synchronous=OFF; CREATE TABLE meta(k TEXT PRIMARY KEY, v);"
                         "CREATE TABLE trip(g INTEGER PRIMARY KEY, id TEXT, r INT, d INT, head TEXT, num TEXT, orig TEXT, svc TEXT);"
                         "CREATE TABLE st(q TEXT PRIMARY KEY, secs BLOB, trips BLOB, dwell BLOB) WITHOUT ROWID;")
        db.executemany("INSERT INTO trip VALUES(?,?,?,?,?,?,?,?)", ((k, *tr) for k, tr in enumerate(trips)))
        for q, a in secs_of.items():
            tr, dw = trip_of[q], dwell_of[q]
            order = sorted(range(len(a)), key=a.__getitem__)
            db.execute("INSERT INTO st VALUES(?,?,?,?)", (names[q], *(array("i", (x[j] for j in order)).tobytes() for x in (a, tr, dw))))
        quays = {names[q] for q in secs_of}
        base = {"routes": g.routes, "route_list": list(g.routes), "alias": g.alias, "calendar": g.calendar, "exceptions": g.exceptions,
                "stops": g.stops, "stations": {k: v for k, v in g.stations.items() if any(c in quays for c in v["children"])}}
        db.execute("INSERT INTO meta VALUES('base', ?)", (pickle.dumps(base, protocol=5),))
        db.execute("INSERT INTO meta VALUES('mark', ?)", (mark,))
        db.commit()
    finally:
        db.close()
    os.replace(tmp, out)


if __name__ == "__main__" and len(sys.argv) >= 4 and sys.argv[1] == "--cut":
    import json
    cut(sys.argv[2], sys.argv[3], json.loads(sys.argv[4]) if len(sys.argv) > 4 else None)
