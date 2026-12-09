"""9/12 : installer le programme depuis le navigateur (manifeste d'ESP Web Tools, page d'installation)."""
import os
import sys
import unittest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
os.environ.setdefault("MONGO_URL", "mongodb://localhost:27017")
os.environ.setdefault("DB_NAME", "test")

import server  # noqa: E402


class InstallerTest(unittest.TestCase):
    def test_manifest_needs_all_parts(self):
        self.assertIsNone(server.install_manifest(54, {"firmware"}))
        m = server.install_manifest(54, {"bootloader", "partitions", "boot_app0", "firmware"})
        parts = m["builds"][0]["parts"]
        self.assertEqual([p["offset"] for p in parts], [0x1000, 0x8000, 0xE000, 0x10000])
        self.assertEqual(parts[-1]["path"], "/api/esp32/install/firmware.bin")
        self.assertEqual(m["version"], "54")

    def test_page_shows_the_code_only_when_clean(self):
        self.assertIn("4K7P2Q", server.installer_page("4k7p2q"))
        page = server.installer_page("<script>")
        self.assertNotIn("<script>alert", page)
        self.assertIn("SCRIPT", page)  # nettoyé : lettres et chiffres seulement
        self.assertIn("esp-web-install-button", server.installer_page(""))


if __name__ == "__main__":
    unittest.main()
