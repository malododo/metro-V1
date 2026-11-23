"""V10, point 4 — les rapports de plantage (crashes.py), sans serveur ni base.

Lancer :  python -m pytest -q backend/tests/test_crashes.py
"""
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import crashes  # noqa: E402

T0 = 1_800_000_000.0


def test_clean_keeps_only_bounded_text():
    c = crashes.clean({"kind": "fatal", "msg": "TypeError: x is undefined" + "!" * 900, "stack": "a\nb", "where": "/carte?lat=48.8",
                       "version": "10.0.3", "os": "android 35", "count": 3, "ip": "1.2.3.4", "email": "malo@exemple.fr"})
    assert c["kind"] == "fatal" and len(c["msg"]) == 300 and c["where"] == "/carte" and c["count"] == 3
    assert set(c) == {"kind", "msg", "stack", "where", "version", "os", "count"}  # rien d'autre n'est gardé


def test_clean_removes_what_looks_personal_or_secret():
    c = crashes.clean({"msg": "échec pour malo@exemple.fr avec le jeton abcdef0123456789ABCDEF42", "kind": "render"})
    assert "malo@" not in c["msg"] and "abcdef0123456789ABCDEF42" not in c["msg"]


def test_clean_drops_empty_and_odd_values():
    assert crashes.clean({"msg": "  "}) is None
    c = crashes.clean({"msg": "x\x00y", "kind": "boom", "count": "beaucoup"})
    assert c["msg"] == "x y" and c["kind"] == "global" and c["count"] == 1


def test_budget_per_address_per_hour():
    b = crashes.Budget(per_hour=60)
    assert b.take("1.2.3.4", 20, T0) == 20
    assert b.take("1.2.3.4", 50, T0 + 10) == 40
    assert b.take("1.2.3.4", 5, T0 + 20) == 0
    assert b.take("5.6.7.8", 5, T0 + 20) == 5  # une autre adresse n'est pas touchée
    assert b.take("1.2.3.4", 5, T0 + 3601) == 5  # une heure plus tard


def test_summary_groups_the_same_crash():
    now = datetime(2026, 11, 22, 21, 0, tzinfo=timezone.utc)
    docs = [
        {"msg": "TypeError: a", "where": "/carte", "kind": "render", "version": "10.0.3", "count": 2, "created_at": now - timedelta(hours=2), "stack": "old"},
        {"msg": "TypeError: a", "where": "/carte", "kind": "fatal", "version": "10.0.4", "count": 1, "created_at": now, "stack": "l1\nl2"},
        {"msg": "RangeError: b", "where": "/dashboard", "kind": "global", "version": "10.0.4", "count": 1, "created_at": now},
    ]
    s = crashes.summarize(docs)
    assert s["total"] == 4 and len(s["groups"]) == 2
    first = s["groups"][0]
    assert first["msg"] == "TypeError: a" and first["count"] == 3 and first["kinds"] == {"render": 2, "fatal": 1}
    assert first["stack"] == "l1\nl2" and first["last"] == now.isoformat()
