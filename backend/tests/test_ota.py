"""V10, point 8 bis — mises à jour de l'appli : le manifeste Expo Updates, sa signature, les fichiers (tests hors ligne,
sans serveur ni base). Lancer :  python -m unittest tests.test_ota   (depuis backend/)"""
import base64
import hashlib
import json
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import ota  # noqa: E402
from cryptography.hazmat.primitives import hashes, serialization  # noqa: E402
from cryptography.hazmat.primitives.asymmetric import padding, rsa  # noqa: E402


def make_update(base: Path, runtime: str, name: str, label: str, bundle: bytes = b"var a=1;", platforms=("android",)) -> Path:
    u = base / "current" / "updates" / runtime / name
    (u / "_expo/static/js/android").mkdir(parents=True)
    (u / "assets").mkdir()
    (u / "_expo/static/js/android/entry-abc.hbc").write_bytes(bundle)
    (u / "assets/f00d").write_bytes(b"\x89PNG fake")
    meta = {"version": 0, "bundler": "metro", "fileMetadata": {p: {"bundle": "_expo/static/js/android/entry-abc.hbc",
                                                                   "assets": [{"path": "assets/f00d", "ext": "png"}]} for p in platforms}}
    (u / "metadata.json").write_text(json.dumps(meta))
    (u / "expoConfig.json").write_text(json.dumps({"name": "OptiGo", "version": label}))
    (u / "info.json").write_text(json.dumps({"label": label, "notes": ["Mes lieux"], "created_at": f"2026-11-2{name[-1]}T10:00:00.000Z"}))
    return u


class Ota(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.base = Path(self.tmp.name)
        ota._cache.clear()

    def tearDown(self):
        self.tmp.cleanup()

    def test_latest_first_and_per_platform(self):
        make_update(self.base, "apk-20", "0001", "11.1")
        make_update(self.base, "apk-20", "0002", "11.2")
        make_update(self.base, "apk-20", "0003", "11.3", platforms=("ios",))  # rien pour Android dans celle-ci
        ups = ota.updates_for("apk-20", "android", str(self.base))
        self.assertEqual([u.name for u in ups], ["0002", "0001"])
        self.assertEqual(ota.updates_for("apk-19", "android", str(self.base)), [])
        self.assertEqual(ota.updates_for("../etc", "android", str(self.base)), [])
        self.assertEqual(ota.updates_for("apk-20", "web", str(self.base)), [])

    def test_manifest_fields(self):
        u = make_update(self.base, "apk-20", "0001", "11.1", bundle=b"console.log(1)")
        m, size = ota.manifest_for(u, "apk-20", "android", "https://srv.example")
        raw = (u / "metadata.json").read_bytes()
        self.assertEqual(m["id"], ota.update_id(raw))
        self.assertEqual(len(m["id"]), 36)
        self.assertEqual(m["runtimeVersion"], "apk-20")
        self.assertEqual(m["createdAt"], "2026-11-21T10:00:00.000Z")
        la = m["launchAsset"]
        self.assertEqual(la["contentType"], "application/javascript")
        self.assertNotIn("fileExtension", la)
        expect = base64.urlsafe_b64encode(hashlib.sha256(b"console.log(1)").digest()).decode().rstrip("=")
        self.assertEqual(la["hash"], expect)
        self.assertEqual(la["key"], hashlib.md5(b"console.log(1)").hexdigest())  # noqa: S324
        self.assertTrue(la["url"].startswith("https://srv.example/api/updates/asset?runtime=apk-20&update=0001&path=_expo/static/js/android/"))
        self.assertEqual(m["assets"][0]["fileExtension"], ".png")
        self.assertEqual(m["assets"][0]["contentType"], "image/png")
        self.assertEqual(m["extra"]["expoClient"]["version"], "11.1")
        self.assertEqual(size, len(b"console.log(1)") + len(b"\x89PNG fake"))

    def test_signature_verifies(self):
        key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
        pem = key.private_bytes(serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8, serialization.NoEncryption())
        body = json.dumps({"type": "noUpdateAvailable"})
        h = ota.signature_header(body, pem)
        self.assertTrue(h.startswith('sig="') and h.endswith('", keyid="main"'))
        sig = base64.b64decode(h[5:h.index('"', 5)])
        key.public_key().verify(sig, body.encode(), padding.PKCS1v15(), hashes.SHA256())  # lève une erreur si faux

    def test_multipart_parts(self):
        data, ctype = ota.multipart([("manifest", '{"a":1}', 'sig="x", keyid="main"'), ("extensions", "{}", None)])
        boundary = ctype.split("boundary=")[1]
        text = data.decode()
        self.assertTrue(ctype.startswith("multipart/mixed; boundary="))
        self.assertIn(f"--{boundary}\r\ncontent-disposition: form-data; name=\"manifest\"", text)
        self.assertIn('expo-signature: sig="x", keyid="main"\r\n\r\n{"a":1}\r\n', text)
        self.assertTrue(text.endswith(f"--{boundary}--\r\n"))

    def test_asset_path_stays_inside(self):
        make_update(self.base, "apk-20", "0001", "11.1")
        self.assertIsNotNone(ota.asset_path("apk-20", "0001", "assets/f00d", str(self.base)))
        self.assertIsNone(ota.asset_path("apk-20", "0001", "../0001/../../x", str(self.base)))
        self.assertIsNone(ota.asset_path("apk-20", "0001", "/etc/passwd", str(self.base)))
        self.assertIsNone(ota.asset_path("apk-20", "..", "metadata.json", str(self.base)))

    def test_latest_info(self):
        make_update(self.base, "apk-20", "0001", "11.1")
        info = ota.latest_info("apk-20", "android", "https://srv.example", str(self.base))
        self.assertEqual(info["label"], "11.1")
        self.assertEqual(info["notes"], ["Mes lieux"])
        self.assertGreater(info["size"], 0)
        self.assertIsNone(ota.latest_info("apk-99", "android", "https://srv.example", str(self.base)))

    def test_beta_channel(self):
        """V12 : une mise à jour « bêta » ne va qu'aux testeurs, jusqu'à ce qu'elle soit donnée à tout le monde."""
        make_update(self.base, "apk-20", "0001", "11.1")
        u = make_update(self.base, "apk-20", "0002", "12.0 bêta")
        info = json.loads((u / "info.json").read_text()); info["channel"] = "beta"; (u / "info.json").write_text(json.dumps(info))
        names = lambda **k: [x.name for x in ota.updates_for("apk-20", "android", str(self.base), **k)]
        self.assertEqual(names(), ["0001"])
        self.assertEqual(names(beta=True), ["0002", "0001"])
        self.assertEqual(names(promoted=frozenset({"0002"})), ["0002", "0001"])
        self.assertTrue(ota.latest_info("apk-20", "android", "https://srv.example", str(self.base), beta=True)["beta"])
        self.assertEqual(ota.latest_info("apk-20", "android", "https://srv.example", str(self.base))["label"], "11.1")

    def test_poids_a_telecharger(self):
        """V14 (20/12) : le poids montré est ce que le téléphone télécharge (le code + les fichiers nouveaux), pas le total."""
        make_update(self.base, "apk-20", "0001", "13.5.6", bundle=b"var a=1;")
        u2 = make_update(self.base, "apk-20", "0002", "13.6.0", bundle=b"var a=2;var b=3;")
        (u2 / "assets/beef").write_bytes(b"nouvelle image")
        meta = json.loads((u2 / "metadata.json").read_text())
        meta["fileMetadata"]["android"]["assets"].append({"path": "assets/beef", "ext": "png"})
        (u2 / "metadata.json").write_text(json.dumps(meta))
        info = ota.latest_info("apk-20", "android", "https://srv.example", str(self.base))
        self.assertEqual(info["label"], "13.6.0")
        self.assertEqual(info["size"], len(b"var a=2;var b=3;") + len(b"nouvelle image"))  # l'image d'avant n'est pas recomptée
        self.assertEqual(info["total"], len(b"var a=2;var b=3;") + len(b"nouvelle image") + len(b"\x89PNG fake"))
        # le téléphone a déjà la dernière : seulement le code (rien de nouveau ensuite)
        same = ota.latest_info("apk-20", "android", "https://srv.example", str(self.base), current=info["id"])
        self.assertEqual(same["size"], len(b"var a=2;var b=3;"))
        # une seule mise à jour publiée : le total
        ota._cache.clear()
        one = ota.latest_info("apk-21", "android", "https://srv.example", str(self.base))
        self.assertIsNone(one)


if __name__ == "__main__":
    unittest.main()
