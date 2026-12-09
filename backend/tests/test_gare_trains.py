"""V13 (09/12) : dans une grande gare, choisir les grandes lignes ou les RER et Transilien."""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
os.environ.setdefault("MONGO_URL", "mongodb://localhost:27017")
os.environ.setdefault("DB_NAME", "test")
import server as S  # noqa: E402

ROWS = [{"type": "RER D", "local": True}, {"type": "TGV INOUI", "local": False}, {"type": "OUIGO", "local": False},
        {"type": "R"}, {"type": "Transilien"}, {"type": "TER"}, {"type": "Intercités"}]


def test_choix_des_trains():
    assert [r["type"] for r in S.pick_trains(ROWS, "grandes")] == ["TGV INOUI", "OUIGO", "TER", "Intercités"]
    assert [r["type"] for r in S.pick_trains(ROWS, "rer")] == ["RER D", "R", "Transilien"]
    assert S.pick_trains(ROWS, "tous") == ROWS


def test_choix_garde():
    assert S.GareChoice(id="sncf:87686006", name="Paris Gare de Lyon").trains == "tous"
    assert S.GareChoice(id="sncf:87686006", name="x", trains="grandes").trains == "grandes"


def test_autour_de_moi_pas_les_trains_qui_arrivent():
    """V13 (09/12, Malo à Saint-Lazare) : un train qui finit ici n'est pas un départ."""
    assert S.ends_here("Paris Saint-Lazare", "Saint-Lazare")
    assert S.ends_here("Paris Saint-Lazare", "Haussmann Saint-Lazare")
    assert not S.ends_here("Saint-Denis", "Saint-Lazare")
    assert not S.ends_here("Nanterre-La-Folie", "Haussmann Saint-Lazare")
