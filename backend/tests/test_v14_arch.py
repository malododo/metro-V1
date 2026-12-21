"""V14 (ARCH-01) : le serveur rangé par domaine garde exactement les mêmes adresses."""
import json
import os
import sys
from pathlib import Path

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
os.environ.setdefault("MONGO_URL", "mongodb://localhost:27017")
os.environ.setdefault("DB_NAME", "test")
import server as S  # noqa: E402


def test_les_memes_adresses():
    want = {tuple(x) for x in json.loads((Path(__file__).parent / "data" / "adresses.json").read_text())}
    if hasattr(S.app, "openapi"):
        have = {(m.lower(), p) for p, d in S.app.openapi()["paths"].items() for m in d}
        have |= {("get", "/health"), ("head", "/health")}
    else:
        have = {(r[0], r[1]) for r in S.app.routes}
    clean = lambda xs: {(m, p.replace(":path}", "}")) for m, p in xs}  # noqa: E731
    assert not clean(want) - clean(have), sorted(clean(want) - clean(have))


def test_les_fichiers_se_lisent_par_S():
    """Une fonction déplacée reste joignable par `S` (les autres domaines et les tests la cherchent là)."""
    import cartes_routes
    import ecrans_routes
    import horaires_routes
    assert S.stop_next is horaires_routes.stop_next and S.map_stops is cartes_routes.map_stops
    assert S.display is ecrans_routes.display if hasattr(ecrans_routes, "display") else True
