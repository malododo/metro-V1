"""Codes d'écran essayés au hasard (V10, point 3).

Quelqu'un qui essaie des codes inconnus les uns après les autres doit patienter. Mais un téléphone qui redemande le
même code (un écran effacé, un code de démonstration redemandé chaque minute), ou plusieurs téléphones derrière la
même adresse internet en 4G, ne doivent pas être bloqués : on compte les codes DIFFÉRENTS par adresse, pas les
demandes. Le blocage répond 429 « Slow down », un message distinct du « Too many attempts » du code PIN, pour que
l'appli n'ouvre pas l'écran du code par erreur.

Sans dépendance (ni FastAPI ni MongoDB) : testé seul dans tests/test_guard.py.
"""
import time
from typing import Optional

WINDOW = 600        # 10 minutes
LIMIT = 30          # au-delà de 30 codes inconnus différents en 10 minutes, la même adresse patiente
SLOW_DOWN = "Slow down"
_MAX_IPS = 5000     # au-delà, on oublie les adresses qui n'ont rien demandé depuis 10 minutes


class UnknownCodes:
    def __init__(self, window: float = WINDOW, limit: int = LIMIT):
        self.window = window
        self.limit = limit
        self._seen: dict[str, dict[str, float]] = {}  # adresse → {code inconnu: dernière demande}

    def note(self, ip: str, code: str, now: Optional[float] = None) -> bool:
        """Retient qu'`ip` a demandé le code inconnu `code`. Vrai si l'adresse doit patienter."""
        now = time.time() if now is None else now
        old = now - self.window
        seen = {c: t for c, t in self._seen.get(ip, {}).items() if t > old}
        seen[(code or "").upper()] = now
        self._seen[ip] = seen
        if len(self._seen) > _MAX_IPS:
            self.prune(now)
        return len(seen) > self.limit

    def prune(self, now: Optional[float] = None) -> None:
        old = (time.time() if now is None else now) - self.window
        for ip in [ip for ip, s in self._seen.items() if not any(t > old for t in s.values())]:
            del self._seen[ip]

    def __len__(self) -> int:
        return len(self._seen)
