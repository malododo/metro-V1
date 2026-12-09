"""V13 (09/12) : « Programme à téléverser » : un seul fichier, tous les fichiers du programme dedans, quels que soient
leurs noms (art_1900.h devenu art_1900b.h le 8/12 cassait le téléchargement)."""
import os
import re
import sys
from pathlib import Path

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
os.environ.setdefault("MONGO_URL", "mongodb://localhost:27017")
os.environ.setdefault("DB_NAME", "test")
import server as S  # noqa: E402

FOLDER = Path(__file__).resolve().parents[2] / "esp32" / "metro_display"


def test_programme_en_un_fichier():
    src = S.sketch_source(FOLDER, "ABC123", "https://exemple/api")
    left = re.findall(r'#include "([^"]+)"', src)
    assert all(not (FOLDER / f).exists() for f in left), left  # seuls ceux d'Arduino restent
    assert "{{PAIRING_CODE}}" not in src and "ABC123" in src and "https://exemple/api" in src
    assert src.count("#include \"") == len(left)
