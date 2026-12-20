"""Rapports de plantage de l'appli (V10, point 4).

L'appli garde ses plantages puis les envoie au lancement suivant (POST /api/crash) : le message d'erreur et le haut de la
pile d'appels, déjà nettoyés dans le téléphone (frontend/src/scrub.ts), la page, la version et le système. Ici on les
nettoie encore (longueurs, caractères), on limite le nombre par adresse, et on les résume pour le diagnostic
(GET /api/crash/summary, lancé par .github/workflows/diagnostic.yml). Gardés 30 jours (index TTL dans server.py).
Aucune adresse internet n'est enregistrée.

Sans dépendance : testé seul dans tests/test_crashes.py.
"""
import re
import time
from collections import Counter
from typing import Iterable, Optional

KEEP_DAYS = 30
PER_HOUR = 60        # rapports acceptés par adresse et par heure
KINDS = {"render", "global", "fatal", "quiet"}  # V14 (STAB-01) : « quiet », les erreurs comptées par endroit
_CTRL = re.compile(r"[\x00-\x08\x0b-\x1f\x7f]")
_EMAIL = re.compile(r"[\w.+-]+@[\w-]+\.[\w.-]+")
_KEY = re.compile(r"\b(?=[A-Za-z0-9_-]*\d)(?=[A-Za-z0-9_-]*[A-Za-z])[A-Za-z0-9_-]{20,}\b")


def _txt(v, n: int) -> str:
    s = v if isinstance(v, str) else ""
    s = _KEY.sub("[clé retirée]", _EMAIL.sub("[adresse retirée]", _CTRL.sub(" ", s)))
    return s[:n]


def clean(c: dict) -> Optional[dict]:
    """Un rapport reçu, gardé seulement s'il a un message ; tout le reste est borné."""
    msg = _txt(c.get("msg"), 300).strip()
    if not msg:
        return None
    kind = c.get("kind") if c.get("kind") in KINDS else "global"
    try:
        count = max(1, min(9999, int(c.get("count") or 1)))
    except (TypeError, ValueError):
        count = 1
    return {"kind": kind, "msg": msg, "stack": _txt(c.get("stack"), 2000), "where": _txt(c.get("where"), 80).split("?")[0],
            "version": _txt(c.get("version"), 20), "os": _txt(c.get("os"), 20), "count": count}


class Budget:
    """Au plus PER_HOUR rapports par adresse et par heure (la base ne se remplit pas si un téléphone s'emballe)."""

    def __init__(self, per_hour: int = PER_HOUR):
        self.per_hour = per_hour
        self._used: dict[str, list] = {}

    def take(self, ip: str, n: int, now: Optional[float] = None) -> int:
        now = time.time() if now is None else now
        used = [(t, k) for t, k in self._used.get(ip, []) if t > now - 3600]
        left = max(0, self.per_hour - sum(k for _, k in used))
        got = min(n, left)
        if got:
            used.append((now, got))
        self._used[ip] = used
        if len(self._used) > 5000:
            self._used = {i: u for i, u in self._used.items() if any(t > now - 3600 for t, _ in u)}
        return got


def summarize(docs: Iterable[dict], top: int = 15) -> dict:
    """Les plantages les plus fréquents : même message, même page, regroupés ; le haut de la pile du plus récent."""
    groups: dict[tuple, dict] = {}
    total = 0
    for d in docs:
        n = int(d.get("count") or 1)
        total += n
        key = (d.get("msg", ""), d.get("where", ""))
        g = groups.setdefault(key, {"msg": key[0], "where": key[1], "count": 0, "kinds": Counter(), "versions": Counter(),
                                    "last": None, "stack": ""})
        g["count"] += n
        g["kinds"][d.get("kind", "global")] += n
        g["versions"][d.get("version", "?")] += n
        at = d.get("created_at")
        if g["last"] is None or (at is not None and at > g["last"]):
            g["last"] = at
            g["stack"] = "\n".join((d.get("stack") or "").split("\n")[:6])
    out = sorted(groups.values(), key=lambda g: (-g["count"], g["msg"]))[:top]
    for g in out:
        g["kinds"] = dict(g["kinds"])
        g["versions"] = dict(g["versions"])
        g["last"] = g["last"].isoformat() if hasattr(g["last"], "isoformat") else g["last"]
    return {"total": total, "groups": out}
