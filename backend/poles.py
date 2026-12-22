"""V14 (MAP-10 et MAP-11, 22/12) : les stations reliées entre elles.

- Un pôle d'Île-de-France : « Châtelet - Les Halles » (RER A, B, D) n'avait pas ses métros, parce que « Châtelet » (1, 4, 7,
  11, 14) et « Les Halles » (4) sont d'autres stations dans les données. Les correspondances viennent des données
  officielles d'Île-de-France Mobilités (« où monter dans la rame », data/rame.json.gz : le quai d'arrivée → le quai de la
  correspondance) ; rien n'est relié sur la seule distance.
- Ailleurs, le métro et le tram d'une même station (« Jean Macé » à Lyon : B et T2) sont parfois deux arrêts du même nom.

Chaque station garde son point sur la carte ; seule la liste de ses lignes grandit. Calcul pur, testé dans
tests/test_v14_poles.py."""
import math
import re
import unicodedata
from typing import Callable, Dict, Iterable, List, Set, Tuple

HEAVY = ("metro", "rer", "train", "tram")
MAX_SAME_M = 60    # la gare et le métro au même endroit
MAX_POLE_M = 460.0   # deux stations d’un pôle (Châtelet et les Halles : 298 m ; Montparnasse, du quai de la ligne N au métro : 449 m)
MAX_TWIN_M = 160.0   # le métro et le tram d'une même station
# une correspondance officielle absente du fichier des rames (la ligne N n'y est pas)
# (la gare du Transilien de Saint-Lazare a son propre point dans les données, sans correspondance officielle avec son métro)
EXTRA = [("Gare Montparnasse", "Montparnasse - Bienvenüe"), ("Gare Saint-Lazare", "Saint-Lazare"), ("Gare Saint-Lazare", "Haussmann Saint-Lazare")]


def key(name: str) -> str:
    t = unicodedata.normalize("NFKD", name or "").encode("ascii", "ignore").decode().lower()
    return re.sub(r"[^a-z0-9]", "", t)


def dist(a: dict, b: dict) -> float:
    return math.hypot((a["lon"] - b["lon"]) * math.cos(math.radians(a["lat"])) * 111320, (a["lat"] - b["lat"]) * 110540)


def official_pairs(rame: Dict[str, list]) -> Dict[str, Set[str]]:
    """Les noms (simplifiés) des stations reliées par une correspondance officielle. Le fichier donne, pour un quai, le nom
    des stations où l'on change (« s ») ; le nom du quai lui-même se lit dans l'autre sens."""
    names: Dict[str, Set[str]] = {}
    for rows in rame.values():
        for r in rows:
            if r[1] == "s" and r[2]:
                names.setdefault(str(r[0]), set()).add(r[2])
    out: Dict[str, Set[str]] = {}

    def add(a: str, b: str) -> None:
        a, b = key(a), key(b)
        if a and b and a != b:
            out.setdefault(a, set()).add(b)
            out.setdefault(b, set()).add(a)
    for quay, rows in rame.items():
        for r in rows:
            if r[1] == "s" and r[2]:
                for mine in names.get(str(quay), ()):
                    add(mine, r[2])
    for a, b in EXTRA:
        add(a, b)
    return out


def _heavy(lines: Iterable[dict]) -> List[dict]:
    return [l for l in lines if (l.get("mode") or "") in HEAVY]


def _lk(l: dict) -> Tuple[str, str]:
    return (l.get("mode") or "", (l.get("code") or "").upper())


def _missing(mine: List[dict], more: Iterable[dict]) -> List[dict]:
    have = {_lk(l) for l in mine}
    out = []
    for l in more:
        if _lk(l) not in have:
            have.add(_lk(l))
            out.append(l)
    return out


def pole_lines(st: dict, others: Iterable[dict], pairs: Dict[str, Set[str]]) -> List[dict]:
    """Les lignes à ajouter à une station de RER ou de train : celles des stations reliées par une correspondance
    officielle, à moins de 460 m. Une station de métro seule garde ses lignes à elle, sauf quand la gare est au même
    endroit (Saint-Lazare et ses trains J et L, à 17 m)."""
    reach = MAX_POLE_M if any((l.get("mode") or "") in ("rer", "train") for l in st["lines"]) else MAX_SAME_M
    linked = pairs.get(key(st["name"]))
    if not linked:
        return []
    more: List[dict] = []
    for o in sorted((o for o in others if o is not st and key(o["name"]) in linked), key=lambda o: dist(st, o)):
        if dist(st, o) <= reach and (reach == MAX_POLE_M or any((l.get("mode") or "") in ("rer", "train") for l in o["lines"])):
            more += _heavy(o["lines"])
    return _missing(st["lines"], more)


def twin_lines(st: dict, others: Iterable[dict], norm: Callable[[str], str] = key) -> List[dict]:
    """Les lignes à ajouter à une station : celles de l'arrêt du même nom, tout à côté, d'une autre sorte (le métro et le
    tram de Jean Macé)."""
    mine = {l.get("mode") for l in _heavy(st["lines"])}
    n = norm(st["name"])
    if not mine or not n:
        return []
    more: List[dict] = []
    for o in others:
        if o is st or norm(o["name"]) != n or dist(st, o) > MAX_TWIN_M:
            continue
        hv = _heavy(o["lines"])
        if hv and {l.get("mode") for l in hv} != mine:
            more += hv
    return _missing(st["lines"], more)


# ------------------------------------------------------------------ l'anneau d'un pôle (le même calcul que stationKind.ts)
RING_RANK = {"metro": 0, "rer": 1, "tram": 3}


def _family(l: dict) -> str:
    m = l.get("mode") or "metro"
    if m == "train":
        return "rer" if "IDFM" in str(l.get("id") or "") else "train"
    return m if m in ("metro", "rer", "tram") else ""


def ring(lines: List[dict]) -> List[str]:
    """Les couleurs de l'anneau (six au plus) si la station est un pôle, sinon []."""
    fam = {_family(l) for l in lines} - {""}
    if len(fam) < 2 or not fam & {"rer", "train"}:
        return []
    out: List[str] = []

    def rank(l: dict) -> float:
        m = l.get("mode") or "metro"
        return RING_RANK.get(m, 2 if _family(l) == "rer" else 4)
    for l in sorted((l for l in lines if _family(l)), key=rank):
        c = (l.get("color") or "").upper()
        if re.fullmatch(r"#[0-9A-F]{6}", c) and c not in out:
            out.append(c)
    return out[:6]
