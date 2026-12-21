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


# ── V14 (QA-03, 21/12) : ce que les 50 vraies recherches ont montré ──────────────────────────────────────────────

def test_hotel_de_ville_depuis_lyon():
    # avant : « Hotel de Ville » de Saint-Étienne (50 km, nom exact) passait devant la station du métro A et C de Lyon
    got = sorted([("Hotel de Ville", 50000, True), ("Hôtel de Ville", 60500, False), ("Hôtel de Ville L. Pradel", 1000, True),
                  ("Bron Hôtel de Ville", 6000, True)], key=lambda x: S.search_rank("Hôtel de Ville", x[0], x[1], x[2]))
    assert got[0][0] == "Hôtel de Ville L. Pradel"


def test_st_lazare_gare_avant_bus():
    q = S.expand_abbrev("St Lazare")
    assert q == "Saint Lazare"
    got = sorted([("Grenier Saint-Lazare - Quartier de l'Horloge", 800, False), ("Gare Saint-Lazare", 2900, True),
                  ("Saint-Lazare", 3000, True), ("Gare Saint-Lazare - Havre", 2800, False)],
                 key=lambda x: S.search_rank(q, x[0], x[1], x[2]))
    assert [g[0] for g in got[:2]] == ["Saint-Lazare", "Gare Saint-Lazare"]


def test_abreviations():
    assert S.expand_abbrev("pte maillot") == "porte maillot"
    assert S.expand_abbrev("Gare de Lyon") == "Gare de Lyon"  # « de » n'est pas une abréviation
    assert S.expand_abbrev("Ste. Anne") == "Sainte Anne"


def test_ville_d_un_reseau_regional():
    # Castellane (Marseille) trouvée par le réseau régional : « Marseille », plus « Cabriès »
    assert S._near_city(43.2857, 5.38432) == "Marseille"
    assert S._near_city(47.21749, -1.54208) == "Nantes"
    assert S._near_city(45.0, 0.0) == ""  # loin de toute grande ville : rien plutôt qu'un faux nom


def test_station_avant_bus_et_agglomeration():
    got = sorted([("Montparnasse", 3000, False), ("Montparnasse - Bienvenüe", 3100, True)],
                 key=lambda x: S.search_rank("Montparnasse", x[0], x[1], x[2]))
    assert got[0][0] == "Montparnasse - Bienvenüe"
    got = sorted([("Hôpital Privé de Marne-la-Vallée", 20000, False), ("Marne-la-Vallée - Chessy", 32000, True)],
                 key=lambda x: S.search_rank("Marne la Vallée", x[0], x[1], x[2]))
    assert got[0][0] == "Marne-la-Vallée - Chessy"


# ── V14 (TRAIN-01, 21/12) : les gares SNCF partout en France ─────────────────────────────────────────────────────

def test_gare_sncf_remplace_la_gare_d_un_reseau_de_region():
    sn = "fr81f6adfdf7"
    st = [
        {"id": f"gtfs:{sn}:StopArea:OCE87478107", "name": "Laval", "lat": 48.07620, "lon": -0.76240, "modes": ["train"]},
        {"id": "gtfs:fr36bed4f8df:XX:1", "name": "Gare de Laval", "lat": 48.07650, "lon": -0.76200, "modes": ["train"]},
        {"id": "gtfs:fr36bed4f8df:XX:2", "name": "Gare de Laval", "lat": 48.07660, "lon": -0.76210, "modes": ["bus", "train"]},
        {"id": "gtfs:laval:lavgare", "name": "Gare", "lat": 48.0763, "lon": -0.7622, "modes": ["bus"]},
    ]
    out = [x["id"] for x in S.prefer_sncf_gares(st, sn)]
    assert out == [f"gtfs:{sn}:StopArea:OCE87478107", "gtfs:fr36bed4f8df:XX:2", "gtfs:laval:lavgare"]
