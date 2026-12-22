"""V14 (SITE-04) : les alertes dans le navigateur — le chiffrement (l'exemple de la norme), la signature, les bornes."""
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from cryptography.hazmat.primitives import hashes  # noqa: E402
from cryptography.hazmat.primitives.asymmetric import ec  # noqa: E402
from cryptography.hazmat.primitives.asymmetric.utils import encode_dss_signature  # noqa: E402

import push  # noqa: E402


def test_exemple_de_la_norme():
    """RFC 8291, annexe A : mêmes clés, même message chiffré, à l'octet près."""
    once = ec.derive_private_key(int.from_bytes(push.unb64("yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw"), "big"), ec.SECP256R1())
    out = push.encrypt("BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4", "BTBZMqHH6r4Tts7J_aSIgg",
                       b"When I grow up, I want to be a watermelon", push.unb64("DGv6ra1nlYgDCS1FRnbzlw"), once)
    assert push.b64(out) == ("DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuw"
                             "XPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN")


def test_signature():
    pem = push.new_key()
    head = push.vapid(pem, "https://web.push.apple.com/abc", now=1000)
    t, k = head.removeprefix("vapid t=").split(", k=")
    a, b, c = t.split(".")
    sig = push.unb64(c)
    pub = ec.EllipticCurvePublicKey.from_encoded_point(ec.SECP256R1(), push.unb64(k))
    pub.verify(encode_dss_signature(int.from_bytes(sig[:32], "big"), int.from_bytes(sig[32:], "big")), f"{a}.{b}".encode(), ec.ECDSA(hashes.SHA256()))
    assert json.loads(push.unb64(b)) == {"aud": "https://web.push.apple.com", "exp": 1000 + 43200, "sub": push.SUBJECT}
    assert k == push.public(pem)


def test_seulement_les_vrais_services():
    for ok in ("https://web.push.apple.com/Q", "https://fcm.googleapis.com/fcm/send/x", "https://updates.push.services.mozilla.com/wpush/v2/x", "https://db5p.notify.windows.com/w/?t"):
        assert push.good_endpoint(ok)
    for no in ("http://web.push.apple.com/Q", "https://127.0.0.1/x", "https://push.apple.com.ailleurs.example/x", "https://web.push.apple.com:8000/x", "https://a@fcm.googleapis.com/x", "https://[x", "x" * 2000):
        assert not push.good_endpoint(no)
    assert not push.good_keys("AAAA", "BBBB")


def test_bornes():
    now = 1_800_000_000
    good = {"id": "passage-1", "title": "C’est l’heure de partir", "body": "Métro 12", "at": (now + 60) * 1000, "url": "/carte"}
    out = push.clean_items("passage-", [
        good, {**good, "at": (now - 3600) * 1000}, {**good, "at": (now + 30 * 86400) * 1000}, {**good, "id": "autre-1"}, {**good, "title": ""}, {**good, "at": "x"},
        {**good, "url": "//ailleurs.example"}, {**good, "url": "https://ailleurs.example"}], now)
    assert [x["url"] for x in out] == ["/carte", "/dashboard", "/dashboard"]
    assert len(push.clean_items("passage-", [good] * 90, now)) == push.MAX_ITEMS
