"""V11 suite n°2, bug 5 : Autour de moi — une même direction écrite de deux façons reste une seule direction."""
import os
import sys
from datetime import datetime, timedelta

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
os.environ.setdefault("MONGO_URL", "mongodb://localhost:27017")
os.environ.setdefault("DB_NAME", "test")
import server as S  # noqa: E402


def test_same_destination_two_spellings():
    now = datetime(2026, 11, 30, 15, 17, tzinfo=S.PARIS)
    deps = [
        {"destination": "Cergy le Haut", "time": now + timedelta(minutes=3)},
        {"destination": "Cergy-le-Haut", "time": now + timedelta(minutes=18)},
        {"destination": "Cergy le Haut", "time": now + timedelta(minutes=63)},
        {"destination": "Paris Saint-Lazare", "time": now + timedelta(minutes=4)},
    ]
    dirs = S.group_by_destination(deps, "Gare Saint-Lazare", now)
    cergy = next(d for d in dirs if d["destination"] == "Cergy le Haut")
    assert cergy["minutes"] == [3, 18]


def test_terminus_here_is_skipped():
    now = datetime(2026, 11, 30, 15, 17, tzinfo=S.PARIS)
    deps = [{"destination": "Gare Saint-Lazare", "time": now + timedelta(minutes=2)}, {"destination": "Mantes-la-Jolie", "time": now + timedelta(minutes=10)}]
    assert [d["destination"] for d in S.group_by_destination(deps, "Gare Saint-Lazare", now)] == ["Mantes-la-Jolie"]
