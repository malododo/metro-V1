"""V14 (SEC-02) : seuls le site et l'appli lisent le serveur depuis une page web."""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
os.environ.setdefault("MONGO_URL", "mongodb://localhost:27017")
os.environ.setdefault("DB_NAME", "test")
import pytest  # noqa: E402
import server as S  # noqa: E402
from starlette.applications import Starlette  # noqa: E402
from starlette.middleware.cors import CORSMiddleware  # noqa: E402
from starlette.responses import PlainTextResponse  # noqa: E402
from starlette.routing import Route  # noqa: E402
from starlette.testclient import TestClient  # noqa: E402


def client():
    async def ok(_):
        return PlainTextResponse("ok")
    app = Starlette(routes=[Route("/x", ok)])
    app.add_middleware(CORSMiddleware, allow_credentials=False, allow_origins=S.allowed_origins(), allow_methods=["*"], allow_headers=["*"])
    return TestClient(app)


def test_site_oui_autres_non(monkeypatch):
    monkeypatch.delenv("CORS_ORIGINS", raising=False)
    c = client()
    for o in ("https://optigoing.fr", "https://www.optigoing.fr", "https://quaidheure.local"):
        assert c.get("/x", headers={"Origin": o}).headers["access-control-allow-origin"] == o
    for o in ("https://ailleurs.example", "https://optigoing.fr.ailleurs.example", "http://optigoing.fr", "null"):
        assert "access-control-allow-origin" not in c.get("/x", headers={"Origin": o}).headers
    # l'appli du téléphone et l'objet : pas d'origine, une réponse normale
    assert c.get("/x").text == "ok"


def test_etoile_jamais(monkeypatch):
    monkeypatch.setenv("CORS_ORIGINS", "*, http://localhost:8080/")
    assert "*" not in S.allowed_origins() and "http://localhost:8080" in S.allowed_origins()


@pytest.mark.skipif(not hasattr(S.app, "user_middleware"), reason="FastAPI remplacé ici")
def test_le_serveur_l_utilise():
    m = [x for x in S.app.user_middleware if x.cls is CORSMiddleware]
    assert len(m) == 1 and m[0].kwargs["allow_origins"] == S.allowed_origins()


class Req:
    def __init__(self, url, host):
        from starlette.datastructures import URL
        self.url, self.headers = URL(url), {"host": host, "x-forwarded-proto": "https"}


def test_adresse_jamais_prise_dans_la_demande(monkeypatch):
    """SEC-01 : un « Host » inventé ne se retrouve pas dans les liens de partage ni les retours de Google."""
    monkeypatch.delenv("PUBLIC_URL", raising=False)
    assert S.public_url(Req("http://piege.example/api/x", "piege.example")) == "https://optigoing.fr"
    assert S.public_url(Req("http://localhost:8001/api/x", "localhost:8001")) == "http://localhost:8001"
    assert S.public_url(None) == "https://optigoing.fr"
    monkeypatch.setenv("PUBLIC_URL", "https://optigoing.fr/")
    assert S.public_url(None) == "https://optigoing.fr"
