"""Tests unitaires hors ligne (aucun serveur ni base nécessaire).

Lancer :  python -m unittest backend/tests/test_transit_unit.py   (depuis la racine du projet)
"""
import sys
import unittest
from datetime import datetime, timedelta
from pathlib import Path
from zoneinfo import ZoneInfo

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import transit as t  # noqa: E402

PARIS = ZoneInfo("Europe/Paris")
NOW = datetime(2026, 11, 2, 7, 0, 0, tzinfo=PARIS)  # un lundi


def deps(*minutes, dest="X"):
    return [{"time": NOW + timedelta(minutes=m), "destination": dest} for m in minutes]


class SummarizeDepartures(unittest.TestCase):
    def test_no_departures(self):
        r = t.summarize_departures([], NOW, 5, True)
        self.assertEqual(r["state"], "no_service")
        self.assertIsNone(r["minutes"])
        self.assertEqual(r["following"], [])

    def test_without_walking_takes_first(self):
        r = t.summarize_departures(deps(2, 6, 10), NOW, 5, False)
        self.assertEqual((r["minutes"], r["time"], r["leave"], r["skipped"]), (2, "7:02", None, None))
        self.assertEqual(r["following"], ["7:06", "7:10"])

    def test_walking_skips_unreachable(self):
        r = t.summarize_departures(deps(2, 6, 10, 14), NOW, 5, True)
        self.assertEqual((r["minutes"], r["leave"], r["skipped"]), (6, 1, "7:02"))
        self.assertEqual(r["following"], ["7:10", "7:14"])

    def test_walking_keeps_last_when_none_reachable(self):
        r = t.summarize_departures(deps(1, 2, 3), NOW, 10, True)
        self.assertEqual((r["minutes"], r["leave"]), (3, 0))

    def test_following_limit(self):
        r = t.summarize_departures(deps(5, 6, 7, 8, 9, 10, 11), NOW, 5, True, following=2)
        self.assertEqual(len(r["following"]), 2)

    def test_past_departure_clamped_to_zero(self):
        d = [{"time": NOW - timedelta(seconds=20), "destination": "X"}]
        self.assertEqual(t.summarize_departures(d, NOW, 1, False)["minutes"], 0)


class NextAlarm(unittest.TestCase):
    base = {"enabled": True, "time": "07:00", "days": [0, 1, 2, 3, 4]}

    def test_disabled(self):
        self.assertIsNone(t.next_alarm({**self.base, "enabled": False}, NOW))

    def test_no_days(self):
        self.assertIsNone(t.next_alarm({**self.base, "days": []}, NOW))

    def test_same_time_rings_tomorrow_not_now(self):
        n = t.next_alarm(self.base, NOW)  # lundi 7:00 pile → déjà passé, donc mardi
        self.assertEqual((n.weekday(), n.hour, n.minute), (1, 7, 0))

    def test_later_today(self):
        n = t.next_alarm({**self.base, "time": "07:30"}, NOW)
        self.assertEqual((n.day, n.hour, n.minute), (2, 7, 30))

    def test_skips_weekend(self):
        friday_evening = datetime(2026, 11, 6, 20, 0, tzinfo=PARIS)
        n = t.next_alarm(self.base, friday_evening)
        self.assertEqual((n.weekday(), n.day), (0, 9))  # lundi 9

    def test_single_day_next_week(self):
        n = t.next_alarm({**self.base, "days": [0]}, NOW)
        self.assertEqual(n.day, 9)

    def test_dst_change_keeps_wall_clock(self):
        # nuit du changement d'heure d'octobre 2026 (dimanche 25) : 7:00 reste 7:00 locale
        sat = datetime(2026, 10, 24, 22, 0, tzinfo=PARIS)
        n = t.next_alarm({"enabled": True, "time": "07:00", "days": [6]}, sat)
        self.assertEqual((n.day, n.hour, n.utcoffset()), (25, 7, timedelta(hours=1)))


class Misc(unittest.TestCase):
    def test_parse_hhmm(self):
        self.assertEqual(t.parse_hhmm("06:05"), (6, 5))
        for bad in ("6:05", "24:00", "12:60", "", "ab:cd"):
            with self.assertRaises(ValueError):
                t.parse_hhmm(bad)

    def test_normalize_days(self):
        self.assertEqual(t.normalize_days([4, 0, 0, 2]), [0, 2, 4])
        for bad in ([7], [-1], ["1"], [True], "0123"):
            with self.assertRaises(ValueError):
                t.normalize_days(bad)

    def test_walk_for_stop(self):
        self.assertEqual(t.walk_for_stop(400, 4.8), 7)   # ceil(400*1.3 / 80)
        self.assertEqual(t.walk_for_stop(10, 4.8), 1)
        self.assertEqual(t.walk_for_stop(400, 4.8, 12), 12)

    def test_mock_headway_ranges(self):
        for seed in range(50):
            self.assertIn(t.mock_headway("metro", seed), (3, 4, 5))
            self.assertIn(t.mock_headway("rer", seed), (6, 7, 8))
            self.assertIn(t.mock_headway("bus", seed), (5, 6, 7, 8))


class StopSelection(unittest.TestCase):
    ents = [{"id": "main"}, {"id": "x1"}, {"id": "x2"}]

    def test_order_follows_list_and_keeps_unknown_last(self):
        self.assertEqual([e["id"] for e in t.order_entries(self.ents, ["x2", "main"])], ["x2", "main", "x1"])
        self.assertEqual([e["id"] for e in t.order_entries(self.ents, None)], ["main", "x1", "x2"])
        self.assertEqual([e["id"] for e in t.order_entries(self.ents, ["zzz"])], ["main", "x1", "x2"])

    def test_visible_filters_and_never_empty(self):
        e = [{"id": "a", "visible": False}, {"id": "b", "visible": True}, {"id": "c"}]
        self.assertEqual([x["id"] for x in t.visible_entries(e)], ["b", "c"])
        allhidden = [{"id": "a", "visible": False}, {"id": "b", "visible": False}]
        self.assertEqual([x["id"] for x in t.visible_entries(allhidden)], ["a"])
        self.assertEqual(t.visible_entries([]), [])

    def test_clean_order(self):
        self.assertEqual(t.clean_order(["x1", "x1", "nope", "main"], {"main", "x1"}), ["x1", "main"])
        for bad in ("main", [1], None):
            with self.assertRaises(ValueError):
                t.clean_order(bad, {"main"})


class Screens(unittest.TestCase):
    def test_button_toggles_mode_and_keeps_style(self):
        self.assertEqual(t.next_screen("transport", "words"), ("clock", "words"))
        self.assertEqual(t.next_screen("clock", "analog"), ("transport", "analog"))

    def test_long_press_cycles_clock_styles(self):
        seen, st = [], "digital"
        for _ in range(14):
            st = t.next_clock_style(st)
            seen.append(st)
        self.assertEqual(seen, ["classic", "stack", "dots", "flip", "analog", "station", "epure", "sun", "words", "poster", "grid", "calendar",
                                "alarm", "digital"])
        self.assertEqual(t.next_clock_style("???"), "digital")

    def test_new_faces_fall_back_on_old_firmware(self):
        self.assertEqual(t.clock_style_for("poster", 26, 29, 18), "words")
        self.assertEqual(t.clock_style_for("epure", 26, 29, 18), "analog")
        self.assertEqual(t.clock_style_for("epure", 29, 29, 18), "epure")
        self.assertEqual(t.clock_style_for("sun", 17, 29, 18), "digital")
        self.assertEqual(t.clock_style_for("classic", 0, 29, 18), "classic")

    def test_v14_faces_fall_back_before_firmware_61(self):
        # V14 (point 4) : un programme d'avant le 61 montre le cadran le plus proche de la même famille
        for new, old in (("ligne", "analog"), ("temps", "epure"), ("croises", "words"), ("ticket", "poster"), ("frise", "calendar"), ("pourcent", "calendar")):
            self.assertEqual(t.clock_style_for(new, 60, 29, 18, 44, 54, 61), old)
            self.assertEqual(t.clock_style_for(new, 61, 29, 18, 44, 54, 61), new)
        # V13 : la famille « 1900 » sur un programme d'avant
        self.assertEqual(t.clock_style_for("cartouche", 43, 29, 18, 44), "nouveau")
        self.assertEqual(t.clock_style_for("muguet", 43, 29, 18, 44), "analog")
        self.assertEqual(t.clock_style_for("cartouche", 20, 29, 18, 44), "classic")
        self.assertEqual(t.clock_style_for("muguet", 44, 29, 18, 44), "muguet")
        # 9/12 : la plaque et l'indicateur sur un programme d'avant (puis en cascade sur un très ancien)
        self.assertEqual(t.clock_style_for("plaque", 53, 29, 18, 44, 54), "cartouche")
        self.assertEqual(t.clock_style_for("indicateur", 53, 29, 18, 44, 54), "nouveau")
        self.assertEqual(t.clock_style_for("plaque", 43, 29, 18, 44, 54), "nouveau")
        self.assertEqual(t.clock_style_for("indicateur", 54, 29, 18, 44, 54), "indicateur")

    def test_mine_or_default(self):
        # V13 : « Mes cadrans »
        self.assertEqual(t.mine_or_default(None, "analog"), ["stack", "analog", "nouveau", "calendar"])
        self.assertEqual(t.mine_or_default(None, "flip"), ["flip", "stack", "analog", "nouveau"])
        self.assertEqual(t.mine_or_default(["muguet", "muguet", "classic"], "flip"), ["muguet", "classic"])
        self.assertEqual(len(t.mine_or_default(list(t.CLOCK_STYLES) + list(t.FAMILY_1900), "digital")), t.MINE_MAX)

    def test_shown_count(self):
        self.assertEqual(t.shown_count(None, [True]), 1)
        self.assertEqual(t.shown_count(2, [True, False, True]), 2)
        self.assertEqual(t.shown_count(3, [True]), 1)          # pas plus que d'arrêts
        self.assertEqual(t.shown_count(None, [True, True, True]), 3)
        self.assertEqual(t.shown_count(None, [False, False]), 1)


class Battery(unittest.TestCase):
    def test_bars(self):
        self.assertEqual([t.battery_view(v)["bars"] for v in (0, 9, 10, 20, 40, 60, 80, 100)], [0, 0, 1, 1, 2, 3, 4, 5])
        self.assertEqual(t.battery_view(None), {"level": None, "bars": None, "low": False})
        self.assertEqual(t.battery_view(150)["level"], 100)

    def test_low(self):
        self.assertTrue(t.battery_view(20)["low"])
        self.assertFalse(t.battery_view(40)["low"])

    def test_shown_rules(self):
        self.assertTrue(t.battery_shown("always", 80))
        self.assertFalse(t.battery_shown("low", 80))
        self.assertTrue(t.battery_shown("low", 20))
        self.assertFalse(t.battery_shown("never", 0))
        self.assertFalse(t.battery_shown("always", None))


class Pause(unittest.TestCase):
    def test_remaining(self):
        end = (NOW + timedelta(minutes=59, seconds=10)).isoformat()
        self.assertEqual(t.pause_remaining_minutes(end, NOW), 60)
        self.assertIsNone(t.pause_remaining_minutes((NOW - timedelta(seconds=1)).isoformat(), NOW))
        self.assertIsNone(t.pause_remaining_minutes(None, NOW))
        self.assertIsNone(t.pause_remaining_minutes("pas une date", NOW))

    def test_naive_date_is_read_in_local_time(self):
        self.assertEqual(t.pause_remaining_minutes("2026-11-02T08:00:00", NOW), 60)


class TrafficAlarm(unittest.TestCase):
    def test_advance_when_disrupted(self):
        nxt = NOW + timedelta(hours=8)  # 15:00
        a = t.traffic_adjusted(nxt, 15, "Trafic perturbé", NOW)
        self.assertEqual((a["time"], a["minute"], a["reason"]), ("14:45", 14 * 60 + 45, "Trafic perturbé"))
        self.assertEqual(a["day"], t.local_day_number(nxt))

    def test_no_advance_cases(self):
        nxt = NOW + timedelta(hours=8)
        self.assertIsNone(t.traffic_adjusted(nxt, 15, None, NOW))         # pas de perturbation
        self.assertIsNone(t.traffic_adjusted(nxt, 0, "x", NOW))           # option coupée
        self.assertIsNone(t.traffic_adjusted(NOW + timedelta(hours=13), 15, "x", NOW))  # trop loin
        self.assertIsNone(t.traffic_adjusted(NOW + timedelta(minutes=10), 15, "x", NOW))  # trop tard
        self.assertIsNone(t.traffic_adjusted(None, 15, "x", NOW))

    def test_local_day_number_matches_firmware(self):
        # 2 nov. 2026 00:30 Paris = 1 nov. 23:30 UTC : le jour local est bien le 2
        d = datetime(2026, 11, 2, 0, 30, tzinfo=PARIS)
        self.assertEqual(t.local_day_number(d), (datetime(2026, 11, 2).toordinal() - datetime(1970, 1, 1).toordinal()))

    def test_soonest(self):
        a = {"next": (NOW + timedelta(hours=9)).isoformat(), "adjusted": None}
        b = {"next": (NOW + timedelta(hours=10)).isoformat(), "adjusted": {"ring": (NOW + timedelta(hours=8)).isoformat()}}
        c = {"next": None}
        self.assertIs(t.soonest([a, b, c]), b)
        self.assertIsNone(t.soonest([c]))


class Schedule(unittest.TestCase):
    sched = {"start": "07:00", "end": "09:00", "days": [0, 1, 2, 3, 4]}

    def test_window(self):
        self.assertTrue(t.in_window(datetime(2026, 11, 2, 7, 0, tzinfo=PARIS), "07:00", "09:00", [0]))
        self.assertFalse(t.in_window(datetime(2026, 11, 2, 9, 0, tzinfo=PARIS), "07:00", "09:00", [0]))
        self.assertFalse(t.in_window(datetime(2026, 11, 7, 8, 0, tzinfo=PARIS), "07:00", "09:00", [0, 1, 2, 3, 4]))  # samedi
        # plage qui passe minuit (vendredi 22:00 → 02:00)
        self.assertTrue(t.in_window(datetime(2026, 11, 7, 1, 0, tzinfo=PARIS), "22:00", "02:00", [4]))
        self.assertFalse(t.in_window(datetime(2026, 11, 8, 1, 0, tzinfo=PARIS), "22:00", "02:00", [4]))
        self.assertFalse(t.in_window(datetime(2026, 11, 2, 8, 0, tzinfo=PARIS), "08:00", "08:00", [0]))

    def test_scheduled_screen_and_next_switch(self):
        self.assertEqual(t.scheduled_screen(self.sched, datetime(2026, 11, 2, 6, 10, tzinfo=PARIS)),
                         ("clock", datetime(2026, 11, 2, 7, 0, tzinfo=PARIS)))
        self.assertEqual(t.scheduled_screen(self.sched, datetime(2026, 11, 2, 8, 59, tzinfo=PARIS)),
                         ("transport", datetime(2026, 11, 2, 9, 0, tzinfo=PARIS)))
        # vendredi soir : prochain changement lundi 7:00
        self.assertEqual(t.scheduled_screen(self.sched, datetime(2026, 11, 6, 20, 0, tzinfo=PARIS))[1],
                         datetime(2026, 11, 9, 7, 0, tzinfo=PARIS))
        self.assertEqual(t.scheduled_screen({**self.sched, "days": []}, NOW), ("clock", None))
        # plage presque toute la journée : le court passage à l'horloge (23:59 → 00:00) est bien trouvé
        allday = {"start": "00:00", "end": "23:59", "days": list(range(7))}
        self.assertEqual(t.scheduled_screen(allday, datetime(2026, 11, 2, 23, 30, tzinfo=PARIS)),
                         ("transport", datetime(2026, 11, 2, 23, 59, tzinfo=PARIS)))

    def test_schedule_three_screens(self):
        # 5.0 : Transports 7–9 h en semaine, Maison 18–22 h tous les jours, l'horloge le reste du temps
        sch = {**self.sched, "screen": "transport", "other": "clock",
               "slots": [{"start": "18:00", "end": "22:00", "days": list(range(7)), "screen": "home"}]}
        self.assertEqual(t.scheduled_screen(sch, datetime(2026, 11, 2, 8, 0, tzinfo=PARIS)),
                         ("transport", datetime(2026, 11, 2, 9, 0, tzinfo=PARIS)))
        self.assertEqual(t.scheduled_screen(sch, datetime(2026, 11, 2, 12, 0, tzinfo=PARIS)),
                         ("clock", datetime(2026, 11, 2, 18, 0, tzinfo=PARIS)))
        self.assertEqual(t.scheduled_screen(sch, datetime(2026, 11, 7, 19, 0, tzinfo=PARIS)),  # samedi soir
                         ("home", datetime(2026, 11, 7, 22, 0, tzinfo=PARIS)))
        # en dehors des plages : la Maison au lieu de l'horloge
        self.assertEqual(t.scheduled_screen({**self.sched, "other": "home"}, datetime(2026, 11, 2, 12, 0, tzinfo=PARIS))[0], "home")


class BatteryEstimate(unittest.TestCase):
    def log(self, *pairs):
        return [[(NOW + timedelta(hours=h)).isoformat(), lv] for h, lv in pairs]

    def test_linear_discharge(self):
        e = t.battery_estimate(self.log((0, 80), (12, 74), (24, 68), (36, 62)), NOW)
        self.assertEqual(e["per_day"], 12.0)
        self.assertAlmostEqual(e["days_left"], 62 / 12, places=1)
        self.assertFalse(e["charging"])

    def test_only_current_discharge_counts(self):
        # décharge rapide, recharge à 100, puis décharge lente : seule la dernière compte
        e = t.battery_estimate(self.log((0, 60), (6, 30), (8, 100), (20, 97), (32, 94), (44, 91)), NOW)
        self.assertEqual(e["per_day"], 6.0)

    def test_not_enough_data_or_charging(self):
        self.assertIsNone(t.battery_estimate(self.log((0, 80), (1, 79), (2, 78)), NOW)["days_left"])  # trop court
        self.assertIsNone(t.battery_estimate([], NOW)["days_left"])
        self.assertTrue(t.battery_estimate(self.log((0, 50), (12, 45), (13, 60)), NOW)["charging"])
        self.assertIsNone(t.battery_estimate([["pas une date", 3], ["x", None]], NOW)["days_left"])

    def test_append_throttled(self):
        log = t.append_battery_log([], NOW, 80)
        log = t.append_battery_log(log, NOW + timedelta(minutes=10), 79)   # trop tôt, peu de variation
        log = t.append_battery_log(log, NOW + timedelta(minutes=12), 70)   # gros changement : gardé
        log = t.append_battery_log(log, NOW + timedelta(minutes=50), 70)
        self.assertEqual([lv for _, lv in log], [80, 70, 70])
        big = []
        for i in range(t.BATTERY_LOG_MAX + 100):
            big = t.append_battery_log(big, NOW + timedelta(hours=i), 50)
        self.assertEqual(len(big), t.BATTERY_LOG_MAX)

    def test_history_hourly_two_cycles(self):
        log, lv = [], 100
        for h in range(24 * 10):  # 10 jours, une recharge tous les 3 jours
            log.append([(NOW + timedelta(hours=h)).isoformat(), lv])
            log.append([(NOW + timedelta(hours=h, minutes=30)).isoformat(), lv])
            lv = 100 if h % 72 == 71 else lv - 1
        hist = t.battery_history(log, NOW + timedelta(hours=24 * 10))
        ups = [i for i in range(1, len(hist)) if hist[i][1] >= hist[i - 1][1] + 10]
        self.assertLessEqual(len(ups), 2)
        self.assertTrue(all(b[0] - a[0] >= 3600 for a, b in zip(hist, hist[1:])))


class NextBirthdays(unittest.TestCase):
    def test_order_and_age(self):
        from datetime import date
        bs = [{"name": "A", "day": 5, "month": 1}, {"name": "B", "day": 3, "month": 11, "year": 1990}, {"name": "C", "day": 2, "month": 11}]
        out = t.next_birthdays(bs, date(2026, 11, 3))
        self.assertEqual([b["name"] for b in out], ["B", "A", "C"])
        self.assertEqual((out[0]["days"], out[0]["age"]), (0, 36))
        self.assertEqual(out[2]["days"], 364)


class MessageAndVelib(unittest.TestCase):
    def test_message(self):
        self.assertEqual(t.message_left_minutes({"text": "Coucou", "until": (NOW + timedelta(minutes=30)).isoformat()}, NOW), 30)
        self.assertIsNone(t.message_left_minutes({"text": "", "until": (NOW + timedelta(minutes=30)).isoformat()}, NOW))
        self.assertIsNone(t.message_left_minutes({"text": "x", "until": (NOW - timedelta(minutes=1)).isoformat()}, NOW))
        self.assertIsNone(t.message_left_minutes(None, NOW))

    def test_velib_view(self):
        info = {"station_id": 213688169, "name": "Bastille - Rue de la Roquette", "lat": 48.85, "lon": 2.37}
        status = {"num_bikes_available_types": [{"mechanical": 4}, {"ebike": 2}], "num_docks_available": 17,
                  "is_renting": 1, "is_installed": 1}
        v = t.velib_view(info, status)
        self.assertEqual((v["id"], v["mechanical"], v["ebike"], v["docks"], v["ok"]), ("213688169", 4, 2, 17, True))
        self.assertFalse(t.velib_view(info, None)["ok"])
        self.assertFalse(t.velib_view(info, {**status, "is_renting": 0})["ok"])

    def test_line_label(self):
        self.assertEqual([t.line_label("A", "rer"), t.line_label("69", "bus"), t.line_label("14", "metro")], ["RER A", "Bus 69", "M14"])


if __name__ == "__main__":
    unittest.main()


class TestPrecip(unittest.TestCase):
    def test_first_shower_in_the_next_hours(self):
        h0 = datetime(2026, 11, 3, 14)
        hours = [(h0 + timedelta(hours=i), c) for i, c in enumerate([2, 3, 61, 63, 3])]
        self.assertEqual(t.precip_text(hours), "Pluie vers 16h")
        self.assertEqual(t.precip_text([(h0, 80)]), "Pluie en ce moment")
        self.assertEqual(t.precip_text([(h0, 1), (h0 + timedelta(hours=1), 73)]), "Neige vers 15h")
        self.assertIsNone(t.precip_text([(h0, 0), (h0, 3)]))


class TestSunMoonBirthdays(unittest.TestCase):
    def test_sun_times_paris(self):
        from datetime import date
        rise, sset = t.sun_times(48.8566, 2.3522, date(2026, 6, 21), ZoneInfo("Europe/Paris"))
        self.assertEqual((rise.hour, sset.hour), (5, 21))  # ~5:47 et ~21:58
        rise, sset = t.sun_times(48.8566, 2.3522, date(2026, 12, 21), ZoneInfo("Europe/Paris"))
        self.assertEqual((rise.hour, sset.hour), (8, 16))  # ~8:42 et ~16:56

    def test_moon_phase_full_and_new(self):
        P = ZoneInfo("Europe/Paris")
        self.assertEqual(t.moon_phase(datetime(2024, 1, 25, 18, tzinfo=P))["name"], "Pleine lune")
        self.assertEqual(t.moon_phase(datetime(2024, 1, 11, 12, tzinfo=P))["name"], "Nouvelle lune")

    def test_birthdays(self):
        from datetime import date
        bs = [{"name": "Léa", "day": 3, "month": 11, "year": 1996}, {"name": "Tom", "day": 29, "month": 2}]
        self.assertEqual(t.birthday_text(t.birthdays_on(bs, date(2026, 11, 3))), "Anniversaire de Léa · 30 ans")
        self.assertEqual(t.birthday_text(t.birthdays_on(bs, date(2027, 2, 28))), "Anniversaire de Tom")  # année non bissextile
        self.assertIsNone(t.birthday_text(t.birthdays_on(bs, date(2026, 11, 4))))

    def test_upcoming_events(self):
        now = 1_800_000_000
        ev = [{"title": "Passé", "start": now - 7200, "end": now - 3600}, {"title": "B", "start": now + 7200},
              {"title": "A", "start": now + 600}, {"title": "Loin", "start": now + 3 * 86400}]
        self.assertEqual([e["title"] for e in t.upcoming_events(ev, now)], ["A", "B"])


class TestAlertText:
    LONG = ("P&#233;riode : les mardi, mercredi, jeudi, vendredi, samedi de 04h30 à 06h00, le trafic est interrompu "
            "entre les stations Auber et Nanterre-Préfecture en raison de travaux de modernisation. "
            "Des bus de remplacement sont mis en place. Pour plus d'informations, consultez le site.")

    def test_entities_and_tags(self):
        assert t.clean_alert_text("P&amp;#233;riode <b>travaux</b>") == "Période travaux"

    def test_short(self):
        s = t.short_alert(self.LONG)
        assert s.startswith("Mar.-sam. 4h30-6h, trafic interrompu entre Auber et Nanterre-Préfecture")
        assert "&#" not in s and "informations" not in s and len(s) <= 110

    def test_tiny_one_line(self):
        tiny = t.tiny_alert(self.LONG)
        assert tiny == "Mar.-sam. 4h30-6h, trafic interrompu entre Auber et Nanterre-Préfecture"

    def test_months_and_no_dangling_word(self):
        assert t.short_alert("Du 3 novembre 2026 au 28 novembre 2026, à partir de 21h00, fermeture.") == "3-28 nov., dès 21h, fermeture."
        assert not t.short_alert("Trafic perturbé. Bus de remplacement entre Saint-Lazare et Gare du Nord.", 60).endswith(" et")

    def test_numeric_dates(self):
        assert t.short_alert("Du 03/11/2026 au 07/11/2026, de 22h00 à 06h00, travaux.") == "3-7 nov., 22h-6h, travaux."
        assert "1/2" in t.short_alert("Ligne 1/2 : trafic")

    def test_latin1_only(self):  # les polices de l'objet n'ont que le Latin-1
        assert all(ord(ch) < 256 for ch in t.short_alert(self.LONG) + t.tiny_alert(self.LONG))


# ---------------------------------------------------------------- 4.0 : deux sens par ligne
from transit import direction_names, group_by_geometry, make_groups, matches_direction  # noqa: E402


def test_line12_partial_terminus_joins_its_direction():
    # Abbesses, ligne 12 : Mairie d'Aubervilliers (nord-est), Jules Joffrin (terminus partiel, nord-est), Mairie d'Issy (sud-ouest)
    groups = group_by_geometry(48.8844, 2.3384, [("Mairie d'Aubervilliers", 48.9135, 2.3820), ("Jules Joffrin", 48.8925, 2.3445),
                                                 ("Mairie d'Issy", 48.8245, 2.2735)])
    assert [g["name"] for g in groups] == ["Mairie d'Aubervilliers", "Mairie d'Issy"]
    assert groups[0]["partial"] == ["Jules Joffrin"] and groups[1]["partial"] == []


def test_rer_a_branches_stay_in_their_direction():
    # Auber, RER A : trois branches à l'ouest, deux à l'est
    groups = group_by_geometry(48.8728, 2.3292, [("Cergy le Haut", 49.0485, 2.0115), ("Poissy", 48.9330, 2.0457),
                                                 ("Saint-Germain-en-Laye", 48.8985, 2.0938), ("Boissy-Saint-Léger", 48.7520, 2.5110),
                                                 ("Marne-la-Vallée Chessy", 48.8698, 2.7831)])
    names = {g["name"]: set(g["names"]) for g in groups}
    assert set(names) == {"Cergy le Haut", "Marne-la-Vallée Chessy"}
    assert names["Cergy le Haut"] == {"Cergy le Haut", "Poissy", "Saint-Germain-en-Laye"}
    assert names["Marne-la-Vallée Chessy"] == {"Marne-la-Vallée Chessy", "Boissy-Saint-Léger"}


def test_two_directions_untouched_and_missing_coords():
    g = group_by_geometry(48.85, 2.35, [("Nation", 48.848, 2.396), ("Porte Dauphine", 48.871, 2.276)])
    assert [x["name"] for x in g] == ["Nation", "Porte Dauphine"]
    g = make_groups([[("A", None, None), ("a", None, None), ("B", None, None)]])
    assert g == [{"name": "A", "names": ["A", "B"], "partial": ["B"]}]


def test_matches_direction_group():
    names = direction_names("Mairie d'Aubervilliers", ["Mairie d'Aubervilliers", "Jules Joffrin"])
    assert names == ["Mairie d'Aubervilliers", "Jules Joffrin"]
    assert matches_direction("Jules Joffrin", names)
    assert matches_direction("Mairie d'Aubervilliers (Aubervilliers)", names)
    assert not matches_direction("Mairie d'Issy", names)
    assert not matches_direction("", names)


# ---- 10.0 Labo, « Prévision du retard »
def test_delay_sample_and_hint():
    from datetime import datetime as _dt, timedelta as _td
    from zoneinfo import ZoneInfo as _Z
    import transit as _t
    now = _dt(2026, 11, 26, 8, 10, tzinfo=_Z("Europe/Paris"))
    d = {"time": now + _td(minutes=2), "aimed": now - _td(minutes=2), "realtime": True}
    assert _t.delay_sample(d, now) == 4
    assert _t.delay_sample({**d, "time": now + _td(minutes=9)}, now) is None  # trop loin : une prévision, pas un constat
    assert _t.delay_sample({**d, "realtime": False}, now) is None
    assert _t.delay_sample({**d, "aimed": None}, now) is None
    assert _t.delay_sample({**d, "aimed": now - _td(hours=3)}, now) == 60  # borné
    assert _t.delay_hint_from({"n": 10, "sum": 41}, 3, 8) == {"minutes": 4, "day": "jeudi", "part": "matin", "n": 10}
    assert _t.delay_hint_from({"n": 4, "sum": 40}, 3, 8) is None  # pas assez de passages
    assert _t.delay_hint_from({"n": 20, "sum": 20}, 3, 8) is None  # une minute en moyenne : rien à signaler
    assert _t.delay_hint_from(None, 3, 8) is None
    assert _t.delay_hint_from({"n": 8, "sum": 24}, 4, 19)["part"] == "soir"


# ---- 10.0 easter eggs de l'objet
def test_flap_rows_ascii_caps():
    import transit as _t
    e = [{"state": "ok", "line": {"code": "12"}, "destination": "Mairie d'Issy", "minutes": 4},
         {"state": "no_service", "line": {"code": "2"}},
         {"state": "ok", "line": {"code": "RER A"}, "direction": "Château de Vincennes", "minutes": 120},
         {"state": "ok", "line": {"code": "T2"}, "destination": "Pont de Bezons", "minutes": None}]
    assert _t.flap_rows(e) == [["12", "MAIRIE D'ISSY", "4"], ["RER", "CHATEAU DE VI", "99"], ["T2", "PONT DE BEZON", "--"]]
    assert _t.flap_rows([]) == [["", "QUAI D HEURE", ""]]


def test_first_snow_and_ghost():
    import transit as _t
    assert _t.season_start("2026-12-03") == "2026-09-01" and _t.season_start("2027-02-10") == "2026-09-01"
    assert _t.first_snow_day(73, "2026-12-03", None, "2026-09-01") == "2026-12-03"  # il neige : c'est la première
    assert _t.first_snow_day(73, "2026-12-09", "2026-12-03", "2026-09-01") == "2026-12-03"  # déjà vue cet hiver
    assert _t.first_snow_day(3, "2026-12-09", "2025-12-20", "2026-09-01") is None  # celle de l'an dernier ne compte plus
    assert _t.first_snow_day(73, "2026-07-01", None, "2025-09-01") is None  # pas en été (grêle de montagne…)
    e = [{"id": "a", "state": "ok", "minutes": 2}, {"id": "b", "state": "ok", "minutes": 6}]
    g = _t.ghost_departure(e)
    assert len(g) == 2 and g[0]["line"]["code"] == "0" and g[0]["direction"] == "La Lune" and g[0]["minutes"] == 3 and g[1]["id"] == "a"
    assert _t.ghost_departure([]) == []
