"""V14 (HOR-03, 20/12) : retrouver une gare par son nom, quelle que soit son écriture.

La page d'une gare cherche la gare SNCF par le nom de la station (« Ermont - Eaubonne », espaces autour du tiret) puis
prend le premier résultat : les gares au même nom passent donc devant celles qui le contiennent seulement.
"""
import re
import unicodedata


def norm(s: str) -> str:
    """Comme server.norm : sans parenthèses, sans accents, en minuscules, lettres et chiffres seulement."""
    s = re.sub(r"\(.*?\)", "", s or "")
    s = unicodedata.normalize("NFKD", s).encode("ascii", "ignore").decode().lower()
    return re.sub(r"[^a-z0-9]", "", s)


def gare_names(n: str) -> set:
    """Un nom réduit (norm) et ses formes sans « Gare de », « Gare d' »… devant (« garedermonteaubonne » → « ermonteaubonne »)."""
    out = {n}
    for head in ("gare", "station"):
        if n.startswith(head):
            rest = n[len(head):]
            out.add(rest)
            for p in ("des", "du", "de", "d"):
                if rest.startswith(p) and len(rest) > len(p) + 2:
                    out.add(rest[len(p):])
    return {x for x in out if x}


def gare_rank(qn: str, name: str) -> int:
    """0 : même nom (tirets, espaces, accents et « Gare de » mis de côté) ; 1 : le nom finit par la recherche (« Paris
    Saint-Lazare » pour « Saint-Lazare ») ; 2 : il commence par elle ; 3 : il la contient ; 4 : le reste."""
    qs, ns = gare_names(qn), gare_names(norm(name))
    if qs & ns:
        return 0
    if any(n.endswith(q) for n in ns for q in qs):
        return 1
    if any(n.startswith(q) for n in ns for q in qs):
        return 2
    return 3 if any(q in n for n in ns for q in qs) else 4
