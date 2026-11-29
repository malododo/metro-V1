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


class Window:
    """V11 (Q01) : au plus `limit` événements par clé (une adresse, un e-mail…) sur `window` secondes. Sans dépendance."""

    def __init__(self, limit: int, window: float, max_keys: int = 20000):
        self.limit, self.window, self.max_keys = limit, window, max_keys
        self._hits: dict[str, list] = {}

    def count(self, key: str, now: Optional[float] = None) -> int:
        now = time.time() if now is None else now
        return len([t for t in self._hits.get(key, []) if t > now - self.window])

    def blocked(self, key: str, now: Optional[float] = None) -> bool:
        """Vrai si la clé a déjà atteint la limite (sans compter un nouvel événement)."""
        return self.count(key, now) >= self.limit

    def hit(self, key: str, now: Optional[float] = None) -> bool:
        """Compte un événement ; vrai s'il dépasse la limite (il est compté quand même)."""
        now = time.time() if now is None else now
        lst = [t for t in self._hits.get(key, []) if t > now - self.window] + [now]
        self._hits[key] = lst[-(self.limit * 4):]
        if len(self._hits) > self.max_keys:
            for k in [k for k, v in self._hits.items() if not v or v[-1] <= now - self.window]:
                del self._hits[k]
        return len(lst) > self.limit


def client_ip(xff: Optional[str], peer: Optional[str]) -> str:
    """V11 (Q01) : l'adresse du téléphone. Caddy ajoute l'adresse qu'il voit à la FIN de X-Forwarded-For : c'est la seule
    sûre ; le début de l'en-tête est écrit par le client et peut être inventé (il servait à contourner les limites)."""
    parts = [p.strip() for p in (xff or "").split(",") if p.strip()]
    return parts[-1] if parts else (peer or "?")


def pin_locked(fails: list, now: Optional[float] = None) -> bool:
    """V11 (Q01) : code PIN — 10 erreurs en 10 min : 10 min de pause ; 30 erreurs en 24 h : pause jusqu'au lendemain
    (un code à 4 chiffres ne se devine plus en quelques jours)."""
    now = time.time() if now is None else now
    return len([t for t in fails if t > now - 600]) >= 10 or len([t for t in fails if t > now - 86400]) >= 30


def local(ip: str) -> bool:
    """La machine elle-même (tests, outils du serveur) : jamais limitée par adresse. Les téléphones passent par Caddy et
    arrivent avec leur vraie adresse (client_ip)."""
    return ip in ("127.0.0.1", "::1", "localhost", "testclient")
