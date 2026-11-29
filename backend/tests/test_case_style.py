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


def test_themes_fall_back_on_old_firmware():
    assert S.theme_for("quai", 26) == "tableau" and S.theme_for("magazine", 28) == "epure"
    assert S.theme_for("quai", S.FACES10_FIRMWARE) == "quai" and S.theme_for("londres", 0) == "londres"


def test_removed_styles_become_quai():
    # V10, point 18 : « Minimal » et « Gros texte » retirés ; enregistrés « quai »
    assert S.DeviceUpdate(transport_style="gros").transport_style == "quai"
    assert S.DeviceUpdate(transport_style="minimal").transport_style == "quai"
    # V11 suite, point 2 : « Magazine » retiré ; enregistré « epure »
    assert S.DeviceUpdate(transport_style="magazine").transport_style == "epure"


def test_live_mark_can_be_turned_off():
    w = {"type": "transit", "data": {"entries": [{"minutes": 3, "realtime": True}, {"minutes": 9, "realtime": False}]}}
    out = S.without_live(w)
    assert [e.get("realtime") for e in out["data"]["entries"]] == [None, None] and out["data"]["entries"][0]["minutes"] == 3
    assert w["data"]["entries"][0]["realtime"] is True  # l'original n'est pas touché
    assert S.without_live({"type": "next", "data": {"minutes": 2, "realtime": False}})["data"] == {"minutes": 2}
    assert S.without_live({"type": "weather", "data": None}) == {"type": "weather", "data": None}
    assert S.Toggles().live is True
