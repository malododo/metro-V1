"""10.0 — chantier « objet » : ce que le serveur prépare pour l'écran de l'objet (tests hors ligne, sans serveur ni base).

Barre d'info avec priorités, repère ⚠ des lignes perturbées, style et contenu d'une case, police (taille à 6 crans),
cadrans (épaisseur, séparateur), thèmes, trajet en cours.

Lancer :  python -m pytest -q backend/tests/test_objet_10.py -n 0   (ou python -m unittest depuis backend/)
"""
import sys
import unittest
from datetime import datetime, timedelta
from pathlib import Path
from zoneinfo import ZoneInfo

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import transit as t  # noqa: E402

PARIS = ZoneInfo("Europe/Paris")
NOW = datetime(2026, 11, 12, 19, 20, 0, tzinfo=PARIS)  # jeudi 12 novembre, 19:20


def alert(level, lines=("line:IDFM:C01382",), codes=("T2",), upcoming=False, kind="perturbation", text="Trafic interrompu"):
    return {"id": f"a{level}", "kind": kind, "title": "T2", "text": text, "short": text, "tiny": text, "level": level,
            "lines": list(lines), "line_codes": list(codes), "upcoming": upcoming}


def event(minutes, title="Cours de chimie", all_day=False):
    return {"title": title, "start": int((NOW + timedelta(minutes=minutes)).timestamp()), "all_day": all_day}


class InfoBar(unittest.TestCase):
    def test_nothing(self):
        bar = t.info_bar([], [], NOW, PARIS)
        self.assertEqual(bar["items"], [])
        self.assertEqual(bar["period"], 300)

    def test_grave_first_then_event(self):
        bar = t.info_bar([alert(1), alert(3)], [event(40)], NOW, PARIS)
        self.assertEqual([i["kind"] for i in bar["items"]], ["alert", "event"])
        self.assertEqual(bar["items"][0]["level"], 3)
        ev = bar["items"][1]
        self.assertEqual(ev["time"], "20:00")
        self.assertEqual(ev["leave"], "19:40")  # 20 min pour y aller (réglage par défaut)
        self.assertEqual(ev["leave_ts"], ev["start"] - 20 * 60)

    def test_light_disruption_never_in_bar(self):
        bar = t.info_bar([alert(1), alert(0)], [], NOW, PARIS)
        self.assertEqual(bar["items"], [])

    def test_upcoming_works_not_in_bar(self):
        bar = t.info_bar([alert(3, upcoming=True, kind="travaux")], [], NOW, PARIS)
        self.assertEqual(bar["items"], [])

    def test_alerts_switched_off(self):
        bar = t.info_bar([alert(3)], [], NOW, PARIS, alerts_on=False)
        self.assertEqual(bar["items"], [])

    def test_event_within_the_hour_only(self):
        self.assertEqual(t.info_bar([], [event(61)], NOW, PARIS)["items"], [])
        self.assertEqual(t.info_bar([], [event(-5)], NOW, PARIS)["items"], [])       # déjà commencé
        self.assertEqual(t.info_bar([], [event(30, all_day=True)], NOW, PARIS)["items"], [])
        got = t.info_bar([], [event(55, "Plus tard"), event(10, "Bientôt")], NOW, PARIS)["items"]
        self.assertEqual(len(got), 1)
        self.assertEqual(got[0]["title"], "Bientôt")  # le plus proche

    def test_no_lead(self):
        ev = t.info_bar([], [event(30)], NOW, PARIS, lead=0)["items"][0]
        self.assertIsNone(ev["leave"])
        self.assertIsNone(ev["leave_ts"])

    def test_works_cause_kept(self):
        it = t.info_bar([alert(3, kind="travaux", text="Travaux 14–15 nov. inclus")], [], NOW, PARIS)["items"][0]
        self.assertEqual(it["cause"], "travaux")
        self.assertEqual(it["kind"], "alert")

    def test_band_passed_through(self):
        self.assertEqual(t.info_bar([], [], NOW, PARIS, band="Bon anniversaire Léa")["band"], "Bon anniversaire Léa")


class Warn(unittest.TestCase):
    def test_by_line_id(self):
        keys = t.disrupted_lines([alert(1)])
        self.assertTrue(t.line_warn({"id": "line:IDFM:C01382", "code": "T2"}, keys))
        self.assertFalse(t.line_warn({"id": "line:IDFM:C01371", "code": "12"}, keys))

    def test_same_code_other_network_not_marked(self):
        # le bus 12 n'est pas le métro 12 : on compare les identifiants quand l'alerte les donne
        keys = t.disrupted_lines([alert(2, lines=("line:IDFM:C01371",), codes=("12",))])
        self.assertFalse(t.line_warn({"id": "line:IDFM:C01000", "code": "12"}, keys))

    def test_code_fallback(self):
        keys = t.disrupted_lines([alert(1, lines=(), codes=("A",))])
        self.assertTrue(t.line_warn({"id": "x", "code": "A"}, keys))

    def test_upcoming_and_info_ignored(self):
        keys = t.disrupted_lines([alert(2, upcoming=True), alert(0)])
        self.assertFalse(t.line_warn({"id": "line:IDFM:C01382", "code": "T2"}, keys))
        self.assertFalse(t.line_warn(None, keys))


class TextStep(unittest.TestCase):
    def test_step_or_old_setting(self):
        self.assertEqual(t.text_step_of(0, "normal"), 3)   # rien de choisi : la taille d'origine
        self.assertEqual(t.text_step_of(0, "grand"), 5)    # l'ancien « Grand »
        self.assertEqual(t.text_step_of(2, "grand"), 2)    # le cran de la page Police l'emporte
        self.assertEqual(t.text_step_of(6, "normal"), 6)
        self.assertEqual(t.text_step_of(9, "normal"), 3)   # hors bornes : d'origine


if __name__ == "__main__":
    unittest.main()


# ---- 10.0 Labo, « Lucioles » : la trame qui s'éclaircit avant le réveil
def test_fireflies_steps_before_alarm():
    from datetime import datetime as _dt, timedelta as _td
    from zoneinfo import ZoneInfo as _Z
    import transit as _t
    now = _dt(2026, 11, 23, 6, 0, tzinfo=_Z("Europe/Paris"))
    al = lambda m, on=True: {"enabled": on, "next": (now + _td(minutes=m)).isoformat(), "adjusted": None}  # noqa: E731
    assert _t.fireflies_step([al(120)], now) == (0, now + _td(minutes=90))  # le passage au début de la demi-heure
    assert _t.fireflies_step([al(600)], now) == (0, None)  # trop loin : rien à prévoir
    assert _t.fireflies_step([al(29)], now) == (1, now + _td(minutes=4))
    assert _t.fireflies_step([al(12)], now) == (4, now + _td(minutes=2))
    assert _t.fireflies_step([al(4)], now) == (6, None)  # les 5 dernières minutes : fond blanc
    assert _t.fireflies_step([al(10, on=False), al(25)], now)[0] == 2  # un réveil éteint ne compte pas
    adj = {"enabled": True, "next": (now + _td(minutes=40)).isoformat(), "adjusted": {"ring": (now + _td(minutes=20)).isoformat()}}
    assert _t.fireflies_step([adj], now)[0] == 3  # avancé (ligne perturbée) : c'est l'heure avancée qui compte


class DeviceApiUrl(unittest.TestCase):
    """V10, point A : l'adresse donnée à l'objet pour changer de serveur (variable DEVICE_API_URL)."""

    def test_forms(self):
        self.assertEqual(t.device_api_url("https://62.83.133.222.sslip.io"), "https://62.83.133.222.sslip.io/api")
        self.assertEqual(t.device_api_url(" https://62.83.133.222.sslip.io/api/ "), "https://62.83.133.222.sslip.io/api")
        self.assertEqual(t.device_api_url("https://api.quaidheure.fr:8443/api"), "https://api.quaidheure.fr:8443/api")

    def test_refused(self):
        for bad in (None, "", "  ", "http://62.83.133.222.sslip.io", "https://a b.io", 'https://a"b.io', "62.83.133.222.sslip.io",
                    "https://" + "a" * 130 + ".io"):
            self.assertIsNone(t.device_api_url(bad), bad)

