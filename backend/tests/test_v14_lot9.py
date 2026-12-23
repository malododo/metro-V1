"""V14, lot 9 : l'info du moment sur l'objet (OBJ-03), l'alerte rangée (ALERTE-02), les cases gardées (EDIT-03)."""
import os
import sys
from datetime import datetime
from zoneinfo import ZoneInfo

sys.path.insert(0, os.path.dirname(os.path.dirname(__file__)))
import transit as T  # noqa: E402

TZ = ZoneInfo("Europe/Paris")
NOW = datetime(2026, 12, 22, 16, 39, tzinfo=TZ)  # un mardi


def at(*a):
    return int(datetime(*a, tzinfo=TZ).timestamp())


def test_ou():
    assert T.alert_where({"text": "Trafic perturbé entre Pigalle et Jules Joffrin jusqu'à 15h30."}) == "Pigalle - Jules Joffrin"
    assert T.alert_where({"text": "Interrompu après Porte de Versailles."}) == "après Porte de Versailles"
    assert T.alert_where({"text": "Le trafic est perturbé."}) == ""


def test_etat_et_titre():
    a = {"level": 1, "line_labels": ["M12"]}
    assert T.alert_state(a) == "Perturbé" and T.alert_head(a) == "Ligne 12 perturbée"
    assert T.alert_head({"level": 3, "line_labels": ["RER A"]}) == "RER A interrompu"
    assert T.alert_state({"level": 0, "kind": "travaux"}) == "Travaux"
    assert T.alert_title({"level": 2, "periods": [[at(2026, 12, 23, 4), at(2026, 12, 24, 2)]]}, NOW) == "Très perturbé demain"
    assert T.alert_title({"level": 0, "kind": "travaux", "periods": [[at(2026, 12, 22, 22, 30), at(2026, 12, 23, 1)]]}, NOW) == "Travaux ce soir"
    assert T.alert_title({"level": 3}, NOW) == "Interrompu"


def test_quand():
    w = lambda *p: T.alert_when([list(x) for x in p], NOW)
    assert w((at(2026, 12, 23, 4), at(2026, 12, 24, 2))) == "demain, toute la journée"
    assert w((at(2026, 12, 22, 14), at(2026, 12, 22, 18, 30))) == "aujourd’hui, jusqu’à 18 h 30"
    assert w((at(2026, 12, 22, 22, 30), at(2026, 12, 23, 1))) == "aujourd’hui, de 22 h 30 à 1 h"
    assert w((at(2026, 12, 21, 4), at(2026, 12, 26, 3))) == "jusqu’au vendredi 25 décembre"
    assert w((at(2026, 12, 24, 5), at(2026, 12, 27, 2))).startswith("du jeudi 24 au samedi 26")
    assert w() == ""
    # plusieurs nuits de travaux : la prochaine
    assert w((at(2026, 12, 20, 22), at(2026, 12, 21, 1)), (at(2026, 12, 25, 22), at(2026, 12, 26, 1))) == "vendredi 25, de 22 h à 1 h"
