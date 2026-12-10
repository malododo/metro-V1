"""V13 (point 32) — le panneau de départ de l'objet et la maison : backend/departs.py, hors ligne.

Vérifié : C'est l'heure, Partez dans N min, le réveil avancé (pourquoi), qui rentre (entre deux arrêts, effacé à
l'arrivée), ce matin à la maison, et l'ordre de priorité.
"""
import sys
import unittest
from datetime import datetime
from pathlib import Path
from zoneinfo import ZoneInfo

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import departs as d  # noqa: E402

PARIS = ZoneInfo("Europe/Paris")
T = lambda h, m: int(datetime(2026, 12, 11, h, m, tzinfo=PARIS).timestamp())  # noqa: E731
LEG = {"code": "12", "mode": "metro", "from": "Abbesses", "dep_ts": T(8, 14), "arr_ts": T(8, 40)}
TRIP = {"panel": True, "to": "Travail", "dep_ts": T(8, 9), "arr_ts": T(8, 47), "safe_by_ts": T(8, 55), "legs": [LEG],
        "next_dep_ts": T(8, 14), "next_arr_ts": T(8, 52), "next_ok": True}
PLAN = {"dep_ts": T(7, 54), "arr_ts": T(8, 40), "safe_by_ts": T(8, 55), "advance": 15, "ring": datetime(2026, 12, 11, 7, 9, tzinfo=PARIS).isoformat(),
        "reason": {"line": "12", "text": "coupée Pigalle – Concorde"}, "lines": [{"code": "2", "mode": "metro"}, {"code": "6", "mode": "metro"}],
        "lines_text": "la 2 puis la 6", "to_name": "Travail", "from": "Pigalle", "verdict": "sur"}
TA = {"to_name": "Travail", "arrive_by": "09:00", "prep": 45, "who": "Malo"}


class Panel(unittest.TestCase):
    def test_trip_needs_panel_flag(self):
        self.assertIsNone(d.from_trip({**TRIP, "panel": False}))

    def test_countdown(self):
        v = d.panel([d.from_trip(TRIP)], [], T(8, 3), PARIS)
        self.assertEqual((v["kind"], v["left"], v["dep"], v["safe_by"]), ("countdown", 6, "8:09", "8:55"))
        self.assertEqual(v["lines"][0]["code"], "12")

    def test_go_with_next(self):
        v = d.panel([d.from_trip(TRIP)], [], T(8, 9), PARIS)
        self.assertEqual(v["kind"], "go")
        self.assertEqual((v["next"], v["next_arr"], v["next_ok"]), ("8:14", "8:52", True))
        self.assertEqual(v["walk"], 5)

    def test_nothing_after_departure(self):
        self.assertIsNone(d.panel([d.from_trip(TRIP)], [], T(8, 20), PARIS))

    def test_wake_then_countdown(self):
        p = d.from_plan(PLAN, TA)
        v = d.panel([p], [], T(7, 10), PARIS)
        self.assertEqual((v["kind"], v["advance"], v["reason_line"], v["dep"]), ("wake", 15, "12", "7:54"))
        self.assertEqual(d.panel([p], [], T(7, 40), PARIS)["kind"], "countdown")

    def test_incoming(self):
        doc = {"who": "Léa", "dep_ts": T(17, 31), "arr_ts": T(17, 52), "shared_ts": T(17, 31),
               "legs": [{"code": "2", "mode": "metro", "dep_ts": T(17, 34), "arr_ts": T(17, 47),
                         "stops": [{"name": "Barbès", "ts": T(17, 40)}, {"name": "Anvers", "ts": T(17, 43)}, {"name": "Pigalle", "ts": T(17, 45)}]}]}
        v = d.panel([], [doc], T(17, 44), PARIS)
        self.assertEqual((v["kind"], v["who"], v["arr"], v["between"]), ("incoming", "Léa", "17:52", ["Anvers", "Pigalle"]))
        self.assertEqual(v["walk_end"], 5)
        self.assertIsNone(d.panel([], [doc], T(17, 53), PARIS))

    def test_house(self):
        a = d.from_plan({**PLAN, "advance": 0, "dep_ts": T(8, 9), "arr_ts": T(8, 47)}, TA)
        b = d.from_plan({**PLAN, "advance": 5, "dep_ts": T(8, 21), "reason": {"line": "2", "text": "5 min de retard"}}, {**TA, "who": "Léa", "to_name": "Lycée"})
        h = d.house_view([b, a], T(8, 2), PARIS)
        self.assertEqual([r["who"] for r in h["rows"]], ["Malo", "Léa"])
        self.assertEqual(h["rows"][0]["note"], "Travail · sûr")
        self.assertEqual(h["rows"][1]["note"], "la 2 : 5 min de retard")
        self.assertEqual(d.panel([], [], T(8, 2), PARIS, h)["kind"], "house")

    def test_go_beats_incoming(self):
        doc = {"who": "Léa", "dep_ts": T(8, 0), "arr_ts": T(8, 30), "legs": []}
        self.assertEqual(d.panel([d.from_trip(TRIP)], [doc], T(8, 9), PARIS)["kind"], "go")


if __name__ == "__main__":
    unittest.main()
