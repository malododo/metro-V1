"""9.0 : une case pour certains jours ou certaines heures (« mon trajet du mardi », « le bus le matin »)."""
import os
import sys
from datetime import datetime, timezone
from zoneinfo import ZoneInfo

import pytest

os.environ.setdefault("MONGO_URL", "mongodb://localhost:27017")
os.environ.setdefault("DB_NAME", "test")
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import server  # noqa: E402

PARIS = ZoneInfo("Europe/Paris")
TUE_8 = datetime(2026, 11, 10, 7, 0, tzinfo=timezone.utc)  # mardi 8 h à Paris
WED_20 = datetime(2026, 11, 11, 19, 0, tzinfo=timezone.utc)  # mercredi 20 h


def w(**settings):
    return server.Widget(id="a", type="transit", x=0, y=0, w=2, h=2, settings=settings)


def test_days_and_hours():
    assert not server.widget_off_now(w(), TUE_8, PARIS)
    assert not server.widget_off_now(w(days=[1]), TUE_8, PARIS)
    assert server.widget_off_now(w(days=[1]), WED_20, PARIS)
    assert not server.widget_off_now(w(hours=[5, 12]), TUE_8, PARIS)
    assert server.widget_off_now(w(hours=[5, 12]), WED_20, PARIS)
    assert not server.widget_off_now(w(hours=[17, 2]), WED_20, PARIS)  # passe minuit
    assert server.widget_off_now(w(days=[0, 1, 2, 3, 4], hours=[17, 23]), TUE_8, PARIS)


def test_validation():
    server._check_settings("transit", {"days": [1, 3], "hours": [5, 12]})
    for bad in ({"days": []}, {"days": [7]}, {"days": [1, 1]}, {"days": [True]}, {"days": "mardi"},
                {"hours": [5]}, {"hours": [5, 5]}, {"hours": [5, 25]}, {"hours": ["5", 12]}):
        with pytest.raises(ValueError):
            server._check_settings("transit", bad)
