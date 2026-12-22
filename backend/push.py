"""Les alertes dans le navigateur (V14, SITE-04) : iPhone (iOS 16.4 et après, OptiGo sur l'écran d'accueil) et ordinateur.

Un navigateur ne sait pas sonner tout seul à une heure donnée : c'est le serveur qui envoie, à l'heure, par le service du
navigateur (Apple, Google, Mozilla, Microsoft). Ici, sans base ni réseau, testé seul dans tests/test_v14_push.py :
- encrypt : le message chiffré pour ce navigateur seulement (RFC 8291, aes128gcm) — le service qui le porte ne le lit pas ;
- vapid : la signature du serveur (RFC 8292) ;
- good_endpoint : on n'envoie qu'aux services connus (jamais à une adresse choisie par un inconnu) ;
- clean_items : ce qu'on accepte de garder (court, borné, dans les 8 jours).
"""
import base64
import hashlib
import json
import os
import re
import time
from typing import Optional
from urllib.parse import urlsplit

from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.hazmat.primitives.asymmetric.utils import decode_dss_signature
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives.kdf.hkdf import HKDF

HOSTS = ("push.apple.com", "fcm.googleapis.com", "push.services.mozilla.com", "notify.windows.com")
MAX_ITEMS = 20
AHEAD_S = 8 * 86400      # au plus 8 jours d'avance (« Plus tard » va jusqu'à demain)
LATE_S = 600             # plus de 10 min de retard (serveur arrêté) : l'alerte n'a plus de sens
SUBJECT = "mailto:optigoassist@gmail.com"


def b64(b: bytes) -> str:
    return base64.urlsafe_b64encode(b).rstrip(b"=").decode()


def unb64(s: str) -> bytes:
    return base64.urlsafe_b64decode(s + "=" * (-len(s) % 4))


def new_key() -> str:
    """La clé du serveur, créée une fois et gardée dans la base."""
    return ec.generate_private_key(ec.SECP256R1()).private_bytes(
        serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8, serialization.NoEncryption()).decode()


def load_key(pem: str) -> ec.EllipticCurvePrivateKey:
    return serialization.load_pem_private_key(pem.encode(), None)


def point(pub: ec.EllipticCurvePublicKey) -> bytes:
    return pub.public_bytes(serialization.Encoding.X962, serialization.PublicFormat.UncompressedPoint)


def public(pem: str) -> str:
    """Ce que le navigateur demande pour s'abonner."""
    return b64(point(load_key(pem).public_key()))


def good_endpoint(url: str) -> bool:
    try:
        u = urlsplit(url)
        host, port = u.hostname or "", u.port
    except ValueError:
        return False
    return (len(url) < 1000 and u.scheme == "https" and port in (None, 443) and not u.username
            and any(host == h or host.endswith("." + h) for h in HOSTS))


def good_keys(p256dh: str, auth: str) -> bool:
    try:
        ec.EllipticCurvePublicKey.from_encoded_point(ec.SECP256R1(), unb64(p256dh))
        return len(unb64(auth)) == 16
    except (ValueError, TypeError):
        return False


def owner(endpoint: str) -> str:
    return hashlib.sha256(endpoint.encode()).hexdigest()[:32]


def vapid(pem: str, endpoint: str, now: Optional[float] = None) -> str:
    u = urlsplit(endpoint)
    head = b64(json.dumps({"typ": "JWT", "alg": "ES256"}, separators=(",", ":")).encode())
    body = b64(json.dumps({"aud": f"{u.scheme}://{u.netloc}", "exp": int((now or time.time()) + 12 * 3600), "sub": SUBJECT}, separators=(",", ":")).encode())
    k = load_key(pem)
    r, s = decode_dss_signature(k.sign(f"{head}.{body}".encode(), ec.ECDSA(hashes.SHA256())))
    return f"vapid t={head}.{body}.{b64(r.to_bytes(32, 'big') + s.to_bytes(32, 'big'))}, k={b64(point(k.public_key()))}"


def _hkdf(salt: bytes, ikm: bytes, info: bytes, n: int) -> bytes:
    return HKDF(algorithm=hashes.SHA256(), length=n, salt=salt, info=info).derive(ikm)


def encrypt(p256dh: str, auth: str, text: bytes, salt: Optional[bytes] = None, once: Optional[ec.EllipticCurvePrivateKey] = None) -> bytes:
    """`salt` et `once` : seulement pour l'exemple de la norme, dans les tests ; sinon neufs à chaque message."""
    salt = salt or os.urandom(16)
    once = once or ec.generate_private_key(ec.SECP256R1())
    raw = unb64(p256dh)
    peer = ec.EllipticCurvePublicKey.from_encoded_point(ec.SECP256R1(), raw)
    mine = point(once.public_key())
    ikm = _hkdf(unb64(auth), once.exchange(ec.ECDH(), peer), b"WebPush: info\x00" + raw + mine, 32)
    key = _hkdf(salt, ikm, b"Content-Encoding: aes128gcm\x00", 16)
    nonce = _hkdf(salt, ikm, b"Content-Encoding: nonce\x00", 12)
    return salt + (4096).to_bytes(4, "big") + bytes([len(mine)]) + mine + AESGCM(key).encrypt(nonce, text + b"\x02", None)


_CTRL = re.compile(r"[\x00-\x1f\x7f]")


def _txt(v, n: int) -> str:
    return _CTRL.sub(" ", v if isinstance(v, str) else "").strip()[:n]


def clean_items(prefix: str, items: list, now: float) -> list:
    """Les alertes d'une famille (« passage- », « leave- »…), bornées ; celles déjà passées ne sont pas gardées."""
    out = []
    for x in items[:MAX_ITEMS]:
        iid, title = _txt(x.get("id"), 60), _txt(x.get("title"), 80)
        try:
            at = float(x.get("at")) / 1000
        except (TypeError, ValueError):
            continue
        if not title or not iid.startswith(prefix) or not (now - 30 <= at <= now + AHEAD_S):
            continue
        url = _txt(x.get("url"), 200)
        out.append({"id": iid, "title": title, "body": _txt(x.get("body"), 200), "at": at,
                    "url": url if re.fullmatch(r"/(?!/)[^\\]*", url) else "/dashboard"})
    return out
