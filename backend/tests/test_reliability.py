"""V13 (point 32) — la ponctualité relevée : backend/reliability.py, hors ligne (aucune base ni réseau).

Vérifié : ce qu'une lecture des passages apprend (retard des trains qui partent, écarts entre trains), l'écriture Mongo,
le retard d'un jour, le résumé des 20 derniers jours de même sorte, et le verdict d'un trajet (marge, « sûr », « juste »,
correspondance serrée, pas de verdict avant 5 jours).
"""
import sys
import unittest
from datetime import datetime, timedelta
from pathlib import Path
from zoneinfo import ZoneInfo

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import reliability as r  # noqa: E402

PARIS = ZoneInfo("Europe/Paris")
NOW = datetime(2026, 12, 10, 8, 14, 0, tzinfo=PARIS)  # un jeudi


def dep(m, aimed=None, rt=True):
    t = NOW + timedelta(minutes=m)
    return {"time": t, "realtime": rt, "aimed": (t - timedelta(minutes=aimed)) if aimed is not None else None}


def doc(day, hour=8, delay=None, gaps=None, wk=None):
    d = datetime.fromisoformat(day)
    out = {"day": day, "hour": hour, "wk": d.weekday() if wk is None else wk, "max_delay": delay}
    if gaps:
        out.update(max_gap=max(gaps), gap_sum=sum(gaps), gap_n=len(gaps))
    return out


def weekdays_before(n, start=NOW):
    out, d = [], start - timedelta(days=1)
    while len(out) < n:
        if d.weekday() < 5:
            out.append(d.strftime("%Y-%m-%d"))
        d -= timedelta(days=1)
    return out


class Observe(unittest.TestCase):
    def test_delay_of_train_leaving_now(self):
        o = r.observe([dep(0.5, aimed=3), dep(6, aimed=1), dep(12)], NOW)
        self.assertEqual(o["delay"], 3.0)  # seul le train qui part maintenant compte

    def test_gaps_without_aimed(self):
        o = r.observe([dep(1), dep(4), dep(13), dep(16)], NOW)
        self.assertIsNone(o["delay"])
        self.assertEqual(o["max_gap"], 9.0)
        self.assertEqual(o["gap_n"], 3)

    def test_nothing_live(self):
        self.assertIsNone(r.observe([dep(2, rt=False)], NOW))
        self.assertIsNone(r.observe([], NOW))

    def test_update_ops(self):
        _id, ops = r.update_ops("71370", "C01382", NOW, {"delay": 2.0, "max_gap": 5.0, "gap_sum": 9, "gap_n": 2})
        self.assertEqual(_id, "71370|C01382|2026-12-10|08")
        self.assertEqual(ops["$max"], {"max_delay": 2.0, "max_gap": 5.0})
        self.assertEqual(ops["$inc"]["n"], 1)
        self.assertEqual(ops["$setOnInsert"]["wk"], 3)

    def test_short_id(self):
        self.assertEqual(r.short_id("stop_area:IDFM:71370"), "71370")
        self.assertEqual(r.short_id("line:IDFM:C01382"), "C01382")


class Summary(unittest.TestCase):
    def test_day_late(self):
        self.assertEqual(r.day_late({"max_delay": 4}), 4.0)
        self.assertAlmostEqual(r.day_late({"max_delay": None, "max_gap": 9, "gap_sum": 15, "gap_n": 3}), 4.0)
        self.assertIsNone(r.day_late({}))

    def test_not_enough_days(self):
        s = r.summarize([doc(d, delay=1) for d in weekdays_before(4)], 8, NOW)
        self.assertEqual(s["days"], 4)
        self.assertIsNone(s["p90"])

    def test_p90_and_window(self):
        days = weekdays_before(25)
        lates = [0, 1, 0, 2, 9, 1, 0, 3, 0, 1, 0, 0, 14, 1, 0, 2, 0, 1, 0, 6] + [30] * 5  # les 5 plus anciens : hors fenêtre
        s = r.summarize([doc(d, delay=x) for d, x in zip(days, lates)], 8, NOW)
        self.assertEqual(s["days"], 20)
        self.assertEqual(s["p90"], 6.0)  # 18e valeur triée sur 20
        self.assertNotIn(30.0, [x for _, x in s["series"]])

    def test_weekend_apart_and_today_ignored(self):
        docs = [doc(d, delay=1) for d in weekdays_before(6)] + [doc("2026-12-06", delay=50), doc("2026-12-10", delay=50)]
        s = r.summarize(docs, 8, NOW)
        self.assertEqual(s["days"], 6)
        self.assertEqual(s["p90"], 1.0)

    def test_nearby_hour_when_missing(self):
        s = r.summarize([doc(d, hour=9, delay=2) for d in weekdays_before(5)], 8, NOW)
        self.assertEqual(s["days"], 5)


def journey(rides, arr_offset=26):
    legs, t = [], NOW
    for i, (code, mins, wait) in enumerate(rides):
        if i:
            legs.append({"kind": "walk", "minutes": 1})
            t += timedelta(minutes=1 + wait)
        a = t + timedelta(minutes=mins)
        legs.append({"kind": "ride", "line": {"code": code}, "from": f"Station {i}", "dep_ts": int(t.timestamp()), "arr_ts": int(a.timestamp()),
                     "rel": {"station": f"s{i}", "line": code}})
        t = a
    return {"dep_ts": int(NOW.timestamp()), "arr_ts": int(t.timestamp()), "legs": legs}


def stats_of(lates):
    days = weekdays_before(len(lates))
    return r.summarize([doc(d, delay=x) for d, x in zip(days, lates)], 8, NOW)


class Verdict(unittest.TestCase):
    def test_sure_with_deadline(self):
        j = journey([("12", 26, 0)])
        v = r.trip_verdict(j, [stats_of([0, 1, 0, 2, 9, 1, 0, 3, 0, 1, 0, 0, 14, 1, 0, 2, 0, 1, 0, 6])], j["arr_ts"] + 13 * 60)
        self.assertEqual(v["margin"], 6)
        self.assertEqual(v["verdict"], "sur")
        self.assertEqual(v["safe_by_ts"], j["arr_ts"] + 360)

    def test_tight_with_deadline(self):
        j = journey([("12", 26, 0)])
        v = r.trip_verdict(j, [stats_of([5] * 10)], j["arr_ts"] + 3 * 60)
        self.assertEqual(v["verdict"], "juste")

    def test_missed_transfer(self):
        j = journey([("2", 6, 2), ("13", 9, 0)])  # 2 min d'attente au changement
        v = r.trip_verdict(j, [stats_of([0, 3, 0, 0, 3, 0, 0, 3, 0, 0, 0, 0]), stats_of([0] * 12)])
        self.assertEqual(v["verdict"], "juste")
        self.assertEqual((v["transfer"]["k"], v["transfer"]["n"]), (1, 4))
        self.assertEqual(v["transfer"]["at"], "Station 1")

    def test_no_verdict_while_learning(self):
        j = journey([("12", 26, 0)])
        v = r.trip_verdict(j, [stats_of([1, 2])])
        self.assertIsNone(v["verdict"])
        self.assertEqual(v["days"], 2)

    def test_keys_and_moment(self):
        self.assertEqual(r.keys_of(journey([("12", 26, 0)])), [("s0", "12")])
        self.assertEqual(r.moment(8), "matin")
        self.assertEqual(r.moment(21), "soir")


if __name__ == "__main__":
    unittest.main()
