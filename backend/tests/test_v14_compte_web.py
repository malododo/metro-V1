"""V14 (SITE-02) : les réglages dans le compte, et créer un compte depuis un navigateur. Avec une vraie base (MongoDB)."""
import asyncio
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
os.environ.setdefault("MONGO_URL", "mongodb://localhost:27017")
os.environ.setdefault("DB_NAME", "essai_push")
import pytest  # noqa: E402
from fastapi import HTTPException  # noqa: E402

import server as S  # noqa: E402
import comptes_routes as C  # noqa: E402


class Req:
    client = None

    def __init__(self, **h):
        self.headers = {k.replace("_", "-"): v for k, v in h.items()}


def test_reglages_et_creation():
    async def go():
        await S.db.accounts.delete_many({})
        await S.db.beta_testers.delete_many({})
        await S.db.beta_testers.insert_one({"device": "X", "token": "invite"})
        new = lambda e: S.SignupIn(email=e, password="motdepasse", name="Essai")  # noqa: E731
        web = Req(origin="https://optigoing.fr")
        for tok in (None, "faux"):
            with pytest.raises(HTTPException) as x:
                await C.signup(new("a@essai.fr"), web, tok)
            assert x.value.status_code == 403
        assert (await C.signup(new("a@essai.fr"), web, "invite"))["token"]  # iPhone, avec le code
        r = await C.signup(new("b@essai.fr"), Req(), None)  # l'appli Android, comme avant
        with pytest.raises(HTTPException) as x:
            await C.mail_code_confirm(C.MailCodeConfirmIn(email="c@essai.fr", code="000000"), web, None)
        assert await S.db.accounts.find_one({"email": "c@essai.fr"}) is None

        auth = "Bearer " + r["token"]
        put = lambda items, first=False, source="app": C.account_prefs(C.PrefsIn(items=items, first=first, source=source), auth)  # noqa: E731
        assert await put({"theme_pref": '"dark"', "pas_a_nous": "1"}, True, "web") == {"prefs": {"theme_pref": '"dark"'}}
        assert (await put({"theme_pref": '"light"'}, True, "web"))["prefs"]["theme_pref"] == '"dark"'  # un 2e navigateur n'écrase rien
        assert (await put({"theme_pref": '"auto"'}, True, "app"))["prefs"]["theme_pref"] == '"auto"'  # le téléphone passe devant
        assert (await put({"theme_pref": '"light"'}, True, "app"))["prefs"]["theme_pref"] == '"auto"'  # un 2e téléphone, non
        got = await put({"theme_pref": '"light"', "map_look": "x" * 30000}, False, "web")  # changé exprès : le dernier gagne
        assert got == {"prefs": {"theme_pref": '"light"'}}
        with pytest.raises(HTTPException):
            await C.account_prefs(C.PrefsIn(), None)
    asyncio.run(go())
