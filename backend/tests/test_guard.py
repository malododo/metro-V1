"""V10, point 3 — les codes d'écran inconnus (guard.py), sans serveur ni base.

Le bug : un téléphone qui redemandait un écran effacé (ou plusieurs téléphones derrière la même adresse en 4G)
dépassait 30 demandes en 10 minutes ; le serveur répondait 429 « Too many attempts », le même message que le code PIN,
et l'appli ouvrait l'écran du code alors qu'aucun code n'avait été posé.

Lancer :  python -m pytest -q backend/tests/test_guard.py
"""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import guard  # noqa: E402

T0 = 1_800_000_000.0


def test_same_code_asked_again_and_again_is_never_blocked():
    g = guard.UnknownCodes()
    assert not any(g.note("1.2.3.4", "ABC123", T0 + i * 60) for i in range(200))  # chaque minute pendant plus de 3 h


def test_thirty_different_codes_pass_the_thirty_first_waits():
    g = guard.UnknownCodes()
    assert not any(g.note("1.2.3.4", f"X{i:05d}", T0 + i) for i in range(30))
    assert g.note("1.2.3.4", "Y00000", T0 + 31)


def test_code_case_does_not_count_twice():
    g = guard.UnknownCodes(limit=1)
    assert not g.note("1.2.3.4", "abc123", T0)
    assert not g.note("1.2.3.4", "ABC123", T0 + 1)


def test_other_addresses_are_not_blocked():
    g = guard.UnknownCodes()
    for i in range(40):
        g.note("1.2.3.4", f"X{i:05d}", T0 + i)
    assert not g.note("5.6.7.8", "ABC123", T0 + 50)


def test_waiting_ends_after_ten_minutes():
    g = guard.UnknownCodes()
    for i in range(31):
        g.note("1.2.3.4", f"X{i:05d}", T0)
    assert g.note("1.2.3.4", "Z00000", T0 + 1)
    assert not g.note("1.2.3.4", "Z00001", T0 + guard.WINDOW + 2)


def test_message_is_not_the_pin_message():
    assert guard.SLOW_DOWN != "Too many attempts" and guard.SLOW_DOWN != "PIN required"


def test_old_addresses_are_forgotten():
    g = guard.UnknownCodes()
    for i in range(100):
        g.note(f"10.0.0.{i}", "ABC123", T0)
    g.prune(T0 + guard.WINDOW + 1)
    assert len(g) == 0
