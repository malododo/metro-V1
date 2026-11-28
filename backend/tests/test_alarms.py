"""Réveils 10.0 — tests hors ligne (aucun serveur ni base nécessaire) : backend/alarms.py.

Lancer :  python -m pytest -q backend/tests/test_alarms.py   (ou python -m unittest, depuis backend/)
Ce qui est vérifié : la signature « reçu par l'objet », le réveil « Téléphone » (doublon d'un réveil de OptiGo,
champs que seul le téléphone règle), « Sur l'objet » (écran au réveil, une seule fois), les moments où l'objet doit
venir voir le serveur, « si la ligne est perturbée : 10 min plus tôt » (heure effective envoyée à l'objet, que
l'ancien programme comprend déjà), et l'heure d'été européenne.
"""
import sys
import unittest
from datetime import datetime, timedelta
from pathlib import Path
from zoneinfo import ZoneInfo

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import alarms as al  # noqa: E402
import transit as t  # noqa: E402

PARIS = ZoneInfo("Europe/Paris")
MON = datetime(2026, 11, 2, 7, 0, 0, tzinfo=PARIS)  # un lundi, 7 h


def alarm(**kw):
    base = {"id": "a1", "label": "", "enabled": True, "time": "07:00", "days": [0, 1, 2, 3, 4], "snooze_minutes": 9,
            "gentle": True, "traffic_advance": 0, "held": False, "once": None, "screen": None, "phone_clock": False}
    return {**base, **kw}


class Signature(unittest.TestCase):
    def test_same_list_same_signature(self):
        self.assertEqual(al.alarms_signature([alarm()]), al.alarms_signature([alarm()]))

    def test_time_days_enabled_change_it(self):
        s = al.alarms_signature([alarm()])
        self.assertNotEqual(s, al.alarms_signature([alarm(time="07:05")]))
        self.assertNotEqual(s, al.alarms_signature([alarm(days=[0])]))
        self.assertNotEqual(s, al.alarms_signature([alarm(enabled=False)]))
        self.assertNotEqual(s, al.alarms_signature([alarm(snooze_minutes=5)]))

    def test_app_only_fields_do_not(self):
        # le nom, l'écran au réveil, « aussi dans l'Horloge » : l'objet ne les enregistre pas
        s = al.alarms_signature([alarm()])
        self.assertEqual(s, al.alarms_signature([alarm(label="Travail", screen="transport", phone_clock=True)]))

    def test_sync_state(self):
        sig = al.alarms_signature([alarm()])
        ok = al.alarm_sync_state([alarm()], {"sig": sig, "at": "2026-11-02T06:00:00+00:00", "fw": 23}, "2026-11-02T06:00:00+00:00")
        self.assertTrue(ok["received"])
        self.assertEqual(ok["firmware"], 23)
        late = al.alarm_sync_state([alarm(time="06:30")], {"sig": sig, "at": "x"}, None)
        self.assertFalse(late["received"])
        self.assertFalse(al.alarm_sync_state([alarm()], None, None)["received"])


class PhoneAlarm(unittest.TestCase):
    def test_same_alarm_found(self):
        tue7 = MON + timedelta(days=1)
        self.assertEqual(al.same_alarm([alarm()], tue7), "a1")
        self.assertEqual(al.same_alarm([alarm()], tue7 + timedelta(seconds=40)), "a1")  # à la minute près

    def test_same_alarm_not_found(self):
        sat7 = MON + timedelta(days=5)
        self.assertIsNone(al.same_alarm([alarm()], sat7))                        # pas un jour du réveil
        self.assertIsNone(al.same_alarm([alarm()], MON + timedelta(days=1, minutes=1)))  # une autre minute
        self.assertIsNone(al.same_alarm([alarm(enabled=False)], MON + timedelta(days=1)))
        self.assertIsNone(al.same_alarm([alarm(id="telephone")], MON + timedelta(days=1)))  # le réveil « Téléphone » lui-même
        self.assertIsNone(al.same_alarm([alarm()], None))

    def test_same_alarm_once(self):
        a = alarm(once="2026-11-04", days=[2])
        self.assertEqual(al.same_alarm([a], MON + timedelta(days=2)), "a1")
        self.assertIsNone(al.same_alarm([a], MON + timedelta(days=9)))

    def test_merge_keeps_phone_time(self):
        old = [alarm(id="telephone", time="06:40", days=[1]), alarm()]
        new = [alarm(id="telephone", time="07:30", days=[0], snooze_minutes=5), alarm(enabled=False)]
        out = al.merge_phone_alarm(old, new)
        self.assertEqual(out[0]["time"], "06:40")
        self.assertEqual(out[0]["days"], [1])
        self.assertEqual(out[0]["snooze_minutes"], 5)     # réglage de l'appli : gardé
        self.assertFalse(out[1]["enabled"])               # les autres réveils : ceux de l'appli

    def test_merge_without_phone_alarm(self):
        new = [alarm(time="08:00")]
        self.assertEqual(al.merge_phone_alarm([alarm()], new), new)


class WakeScreen(unittest.TestCase):
    def test_after_ring(self):
        a = alarm(screen="transport")
        self.assertEqual(al.wake_screen([a], MON + timedelta(minutes=5), None), ("transport", "a1|2026-11-02"))

    def test_only_once(self):
        a = alarm(screen="transport")
        self.assertIsNone(al.wake_screen([a], MON + timedelta(minutes=5), "a1|2026-11-02"))

    def test_window(self):
        a = alarm(screen="clock")
        self.assertIsNone(al.wake_screen([a], MON + timedelta(minutes=95), None))   # trop tard
        self.assertIsNone(al.wake_screen([a], MON - timedelta(minutes=1), None))    # pas encore sonné (dimanche : non)
        self.assertIsNone(al.wake_screen([alarm()], MON + timedelta(minutes=5), None))  # « ne rien changer »
        self.assertIsNone(al.wake_screen([alarm(screen="clock", enabled=False)], MON + timedelta(minutes=5), None))

    def test_last_ring(self):
        self.assertEqual(al.last_ring(alarm(), MON + timedelta(hours=2)), MON)
        self.assertEqual(al.last_ring(alarm(), MON + timedelta(days=1, minutes=-1)), MON)  # mardi 6:59 → lundi 7:00
        self.assertIsNone(al.last_ring(alarm(), MON - timedelta(minutes=1)))  # vendredi : trop loin (on regarde 2 jours)
        self.assertEqual(al.last_ring(alarm(once="2026-11-02", days=[0]), MON + timedelta(minutes=1)), MON)


class WakePoints(unittest.TestCase):
    def test_before_traffic_alarm(self):
        a = alarm(traffic_advance=10)
        self.assertEqual(al.wake_points([a], MON - timedelta(hours=1)), MON - timedelta(minutes=30))
        self.assertEqual(al.wake_points([a], MON - timedelta(minutes=20)), MON - timedelta(minutes=13))
        self.assertIsNone(al.wake_points([a], MON - timedelta(minutes=12)))

    def test_after_screen_alarm(self):
        self.assertEqual(al.wake_points([alarm(screen="transport")], MON - timedelta(minutes=5)), MON + timedelta(minutes=1))

    def test_nothing_to_do(self):
        self.assertIsNone(al.wake_points([alarm()], MON - timedelta(hours=1)))
        self.assertIsNone(al.wake_points([alarm(traffic_advance=10)], MON - timedelta(hours=13)))  # trop loin


class LateIfDisrupted(unittest.TestCase):
    """« Si la ligne est perturbée : sonner 10 min plus tôt » — l'heure effective envoyée à l'objet."""

    def test_effective_time(self):
        nxt = MON + timedelta(days=1)
        now = nxt - timedelta(hours=2)
        adj = t.traffic_adjusted(nxt, 10, "Trafic perturbé · M12", now)
        self.assertEqual(adj["time"], "6:50")
        self.assertEqual(adj["minute"], 6 * 60 + 50)
        # même numéro de jour que dayNumber() du programme de l'objet : il ne vaut que pour ce jour-là
        self.assertEqual(adj["day"], t.local_day_number(nxt))
        self.assertEqual(al.public_alarm_extras(alarm(), adj), {"effective": "6:50"})

    def test_normal_time_otherwise(self):
        self.assertEqual(al.public_alarm_extras(alarm(time="07:05"), None), {"effective": "7:05"})
        self.assertIsNone(t.traffic_adjusted(MON + timedelta(days=1), 10, None, MON + timedelta(hours=22)))


class SummerTime(unittest.TestCase):
    def test_europe(self):
        for tz in ("Europe/Paris", "Europe/London", "Europe/Madrid", "Europe/Lisbon"):
            self.assertTrue(al.eu_dst(tz, 2026), tz)

    def test_elsewhere(self):
        for tz in ("America/New_York", "Asia/Tokyo", "Europe/Moscow", "Europe/Istanbul", "UTC", "Pas/UnFuseau"):
            self.assertFalse(al.eu_dst(tz, 2026), tz)

    def test_switch_dates(self):
        # 2026 : heure d'été le 29 mars, heure d'hiver le 25 octobre, à 1 h UTC (le programme de l'objet fait le même calcul)
        self.assertEqual(al._last_sunday_utc(2026, 3).isoformat(), "2026-03-29T01:00:00+00:00")
        self.assertEqual(al._last_sunday_utc(2026, 10).isoformat(), "2026-10-25T01:00:00+00:00")


if __name__ == "__main__":
    unittest.main()


class UserOff(unittest.TestCase):
    """V11 (D28) : un réveil éteint dans l'appli ne se rallume plus tout seul."""

    def test_eteint_a_la_main(self):
        old = [alarm(id="telephone", enabled=True)]
        new = al.mark_user_off(old, [alarm(id="telephone", enabled=False)])
        self.assertTrue(new[0]["user_off"])
        again = al.mark_user_off(new, [alarm(id="telephone", enabled=True)])
        self.assertFalse(again[0]["user_off"])

    def test_reste_note_tant_quil_est_eteint(self):
        old = [alarm(id="telephone", enabled=False, user_off=True)]
        self.assertTrue(al.mark_user_off(old, [alarm(id="telephone", enabled=False)])[0]["user_off"])

    def test_eteint_mais_dans_lhorloge_reste_le_meme(self):
        a = alarm(id="a1", enabled=False, phone_clock=True)
        self.assertEqual(al.same_alarm([a], MON + timedelta(days=1)), "a1")
        self.assertIsNone(al.same_alarm([alarm(id="a1", enabled=False)], MON + timedelta(days=1)))
