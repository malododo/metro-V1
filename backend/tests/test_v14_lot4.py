"""V14, lot 4 (21/12) : STAB-03 · MAP-05, les horaires de province relus d'avance après une relance du serveur."""
import asyncio
import os
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
os.environ.setdefault("MONGO_URL", "mongodb://localhost:27017")
os.environ.setdefault("DB_NAME", "test")
import server as S  # noqa: E402


class _Cur:
    def __init__(self, rows):
        self.rows = rows

    def sort(self, key, way):
        self.rows = sorted(self.rows, key=lambda r: r[key], reverse=way < 0)
        return self

    async def to_list(self, n):
        return self.rows[:n]


class _Coll:
    def __init__(self, rows):
        self.rows = rows

    def find(self, q):
        lo = q["at"]["$gte"]
        return _Cur([r for r in self.rows if r["at"] >= lo])


class _Db:
    def __init__(self, rows):
        self.gtfs_recent = _Coll(rows)


def test_reseaux_recents_relus_au_demarrage():
    gtfs = [n for n, c in S.NETWORKS.items() if c.get("provider") == "gtfs" and n not in S.GTFS_PINNED][:3]
    assert len(gtfs) == 3
    now = time.time()
    rows = [
        {"_id": gtfs[0], "at": now - 3600},        # hier soir : relu
        {"_id": gtfs[1], "at": now - 60},          # il y a une minute : relu en premier
        {"_id": gtfs[2], "at": now - 3 * 86400},   # il y a 3 jours : non
        {"_id": S.GTFS_PINNED[0], "at": now},      # déjà épinglé : pas deux fois
        {"_id": "inconnu", "at": now},             # réseau disparu : ignoré
    ]
    saved = S.db
    try:
        S.db = _Db(rows)
        out = asyncio.run(S.gtfs_recent_nets())
    finally:
        S.db = saved
    assert out == [gtfs[1], gtfs[0]]


def test_usage_note_une_fois_par_heure():
    S._GTFS_SEEN.clear()
    S.gtfs_mark_used("lyon")  # hors boucle : noté en mémoire sans erreur
    first = S._GTFS_SEEN["lyon"]
    S.gtfs_mark_used("lyon")
    assert S._GTFS_SEEN["lyon"] == first
