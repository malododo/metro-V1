"""10.0 : la fiche d'une case — « Style » (compacte, normale, détaillée) des cases de transport."""
import os
import sys

import pytest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
os.environ.setdefault("MONGO_URL", "mongodb://localhost:27017")
os.environ.setdefault("DB_NAME", "test")

import server as S  # noqa: E402


def W(t, **st):
    return S.Widget(id="a", type=t, x=0, y=0, w=2, h=1, settings=st)


def test_style_is_sent_only_when_it_changes_something():
    assert S.case_style(W("transit", style="compact")) == {"style": "compact"}
    assert S.case_style(W("next", style="detail")) == {"style": "detail"}
    assert S.case_style(W("next", style="normal")) == {}
    assert S.case_style(W("next")) == {}
    assert S.case_style(W("weather", style="compact")) == {}  # le style ne vaut que pour les transports


def test_style_and_warn_are_checked():
    S._check_settings("next", {"style": "detail", "warn": False})
    with pytest.raises(ValueError):
        S._check_settings("next", {"style": "grand"})
    with pytest.raises(ValueError):
        S._check_settings("transit", {"warn": "non"})
