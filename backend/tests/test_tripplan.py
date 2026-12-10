"""V13 (point 32) — le réveil de trajet : backend/tripplan.py, hors ligne.

Vérifié : le choix du trajet (le plus tardif qui est sûr, sinon juste à l'heure), l'heure du réveil (jamais plus tard
que l'heure réglée, plus tôt de max_advance au plus), « réveil avancé » et sa raison, quand recalculer, ce que lit l'objet.
"""
import sys
import unittest
from datetime import datetime, timedelta
from pathlib import Path
from zoneinfo import ZoneInfo

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import tripplan as tp  # noqa: E402

PARIS = ZoneInfo("Europe/Paris")
DAY = datetime(2026, 12, 11, 0, 0, tzinfo=PARIS)  # un vendredi
at = lambda h, m: DAY.replace(hour=h, minute=m)  # noqa: E731
TRIP = {"prep": 45, "max_advance": 20, "arrive_by": "09:00", "to_name": "Travail"}


def j(dep, arr, safe=None, code="12", disruption=None, mode="metro"):
    return {"dep_ts": int(dep.timestamp()), "arr_ts": int(arr.timestamp()), "minutes": int((arr - dep).total_seconds() // 60),
            "safe": {"safe_by_ts": int(safe.timestamp()), "verdict": "sur", "days": 20} if safe else None,
            "legs": [{"kind": "walk", "minutes": 4}, {"kind": "ride", "from": "Abbesses", "line": {"code": code, "mode": mode, "color": "#007852", "text_color": "#FFF"},
                      "disruption": disruption}]}


class Choose(unittest.TestCase):
    def test_latest_sure(self):
        js = [j(at(8, 4), at(8, 42), at(8, 50)), j(at(8, 9), at(8, 47), at(8, 55)), j(at(8, 14), at(8, 52), at(9, 0) + timedelta(minutes=1))]
        self.assertEqual(tp.choose(js, int(at(9, 0).timestamp()))["dep_ts"], int(at(8, 9).timestamp()))

    def test_default_margin_when_learning(self):
        js = [j(at(8, 9), at(8, 47)), j(at(8, 14), at(8, 57))]  # 8:57 + 5 min > 9:00
        self.assertEqual(tp.choose(js, int(at(9, 0).timestamp()))["dep_ts"], int(at(8, 9).timestamp()))

    def test_only_late_ones(self):
        js = [j(at(8, 30), at(9, 5)), j(at(8, 40), at(9, 15))]
        self.assertEqual(tp.choose(js, int(at(9, 0).timestamp()))["arr_ts"], int(at(9, 5).timestamp()))
        self.assertIsNone(tp.choose([], 0))


class Plan(unittest.TestCase):
    def test_normal_day(self):
        p = tp.plan(TRIP, j(at(8, 9), at(8, 47), at(8, 55)), at(7, 24), at(5, 0))
        self.assertEqual(p["ring_hm"], "7:24")
        self.assertEqual(p["advance"], 0)
        self.assertIsNone(tp.adjusted_of(p, at(7, 24)))
        self.assertEqual(p["lines_text"], "la 12")

    def test_never_later(self):
        p = tp.plan(TRIP, j(at(8, 20), at(8, 50)), at(7, 24), at(5, 0))
        self.assertEqual(p["ring_hm"], "7:24")

    def test_advanced_with_reason(self):
        usual = j(at(8, 9), at(8, 47), disruption="Coupée entre Pigalle et Concorde")
        today = j(at(7, 54), at(8, 40), code="2")
        today["legs"].append({"kind": "ride", "line": {"code": "6", "mode": "metro"}})
        p = tp.plan(TRIP, today, at(7, 24), at(5, 0), usual)
        self.assertEqual(p["ring_hm"], "7:09")
        self.assertEqual(p["advance"], 15)
        self.assertEqual(p["reason"], {"line": "12", "text": "Coupée entre Pigalle et Concorde"})
        self.assertEqual(p["lines_text"], "la 2 puis la 6")
        adj = tp.adjusted_of(p, at(7, 24))
        self.assertEqual(adj["time"], "7:09")
        self.assertEqual(adj["minute"], 7 * 60 + 9)
        self.assertEqual(adj["reason"], "12 : Coupée entre Pigalle et Concorde")

    def test_capped_advance(self):
        p = tp.plan(TRIP, j(at(7, 30), at(8, 40)), at(7, 24), at(5, 0))
        self.assertEqual(p["ring_hm"], "7:04")  # 20 min au plus
        self.assertTrue(p["tight"])
        self.assertEqual(p["reason"]["text"], "Trajet plus long ce matin")

    def test_rer_text(self):
        self.assertEqual(tp.lines_text(j(at(8, 0), at(8, 30), code="B", mode="rer")), "le RER B")


class Due(unittest.TestCase):
    def test_window(self):
        ring, arrive = at(7, 24), at(9, 0)
        self.assertFalse(tp.due(None, ring, at(4, 0), arrive))
        self.assertTrue(tp.due(None, ring, at(4, 40), arrive))
        p = {"day": "2026-12-11", "computed_at": int(at(5, 0).timestamp()), "dep_ts": int(at(8, 9).timestamp())}
        self.assertFalse(tp.due(p, ring, at(5, 10), arrive))
        self.assertTrue(tp.due(p, ring, at(5, 16), arrive))
        self.assertFalse(tp.due(p, ring, at(8, 20), arrive))  # parti
        self.assertFalse(tp.due(None, ring, at(9, 30), arrive))

    def test_summary(self):
        p = tp.summary(tp.plan(TRIP, j(at(8, 9), at(8, 47), at(8, 55)), at(7, 24), at(5, 0)), PARIS)
        self.assertEqual((p["dep"], p["arr"], p["safe_by"]), ("8:09", "8:47", "8:55"))


if __name__ == "__main__":
    unittest.main()
