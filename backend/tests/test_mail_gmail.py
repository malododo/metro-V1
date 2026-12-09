"""V13, point 9 : les e-mails par l'API Gmail (netcup bloque les ports SMTP vers Gmail). Le message est bien formé, et
sans compte relié rien ne part par Gmail (pas d'appel, pas d'erreur)."""
import asyncio
import base64
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
os.environ.setdefault("MONGO_URL", "mongodb://localhost:27017")
os.environ.setdefault("DB_NAME", "test")
import server as S  # noqa: E402


def test_message_gmail():
    raw = S.gmail_mime("OptiGo <a@b.fr>", "c@d.fr", "123456 : votre code", "Le code : <b>123456</b>", "<p>Le code</p>")
    txt = base64.urlsafe_b64decode(raw + "=" * (-len(raw) % 4)).decode()
    assert "To: c@d.fr" in txt and "From: OptiGo <a@b.fr>" in txt
    assert "<b>" not in txt.split("Content-Type: text/html")[0]  # le texte simple n'a pas les balises
    assert "=" not in raw  # base64 « URL » sans remplissage, comme le veut l'API


def test_sans_compte_relie():
    S._MAILER.update(doc={}, at=10**12)
    assert asyncio.run(S._gmail_send("c@d.fr", "s", "t", "<p>t</p>")) == "Gmail : aucun compte expéditeur relié"
