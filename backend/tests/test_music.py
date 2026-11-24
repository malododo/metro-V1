"""V10 · « En écoute » lu chez Spotify et Last.fm (music.py), hors ligne : réponses fabriquées à la main, aucun appel
réseau (les lectures sont remplacées par des fonctions de test)."""
import asyncio

import music


def test_spotify_en_cours():
    j = {"is_playing": True, "item": {"name": "Ma chanson", "artists": [{"name": "A"}, {"name": "B"}]}}
    assert music.parse_spotify(j) == {"title": "Ma chanson", "artist": "A, B", "app": "Spotify"}


def test_spotify_en_pause_ou_rien():
    assert music.parse_spotify({"is_playing": False, "item": {"name": "X", "artists": []}}) == {}
    assert music.parse_spotify({}) == {}


def test_spotify_podcast():
    j = {"is_playing": True, "item": {"name": "Épisode 3", "show": {"name": "Mon émission"}}}
    assert music.parse_spotify(j)["artist"] == "Mon émission"


def test_lastfm_en_cours():
    j = {"recenttracks": {"track": [{"name": "Titre", "artist": {"#text": "Artiste"}, "@attr": {"nowplaying": "true"}}]}}
    assert music.parse_lastfm(j, 1000) == {"title": "Titre", "artist": "Artiste", "app": "Last.fm"}


def test_lastfm_recent_compte_vieux_non():
    j = {"recenttracks": {"track": {"name": "T", "artist": {"#text": "A"}, "date": {"uts": "1000"}}}}
    assert music.parse_lastfm(j, 1000 + 120)["title"] == "T"  # Deezer : envoyé après une partie du morceau
    assert music.parse_lastfm(j, 1000 + music.RECENT + 1) == {}
    assert music.parse_lastfm({"recenttracks": {"track": []}}, 0) == {}


def test_spotify_d_abord_puis_lastfm(monkeypatch):
    monkeypatch.setenv("SPOTIFY_CLIENT_ID", "x")
    monkeypatch.setenv("SPOTIFY_CLIENT_SECRET", "y")
    monkeypatch.setenv("LASTFM_API_KEY", "z")
    calls = []

    async def sp(dev, refresh):
        calls.append("spotify")
        return {}

    async def lf(user, now):
        calls.append("lastfm")
        return {"title": "T", "artist": "A", "app": "Last.fm"}

    monkeypatch.setattr(music, "spotify_now", sp)
    monkeypatch.setattr(music, "lastfm_now", lf)
    music.forget("d1")
    got = asyncio.run(music.current("d1", "r", "moi"))
    assert got["title"] == "T" and calls == ["spotify", "lastfm"]
    # relu trop tôt : rien (au plus toutes les 20 s)
    assert asyncio.run(music.current("d1", "r", "moi")) is None
    assert asyncio.run(music.current("d1", "r", "moi", force=True))["title"] == "T"


def test_sans_cles_rien(monkeypatch):
    for k in ("SPOTIFY_CLIENT_ID", "SPOTIFY_CLIENT_SECRET", "LASTFM_API_KEY"):
        monkeypatch.delenv(k, raising=False)
    music.forget("d2")
    assert asyncio.run(music.current("d2", "r", "moi")) is None


def test_meme_morceau():
    assert music.same({"title": "T", "artist": "A", "at": "x"}, {"title": "T", "artist": "A"})
    assert not music.same(None, {"title": "T"})
    assert not music.same({"title": "T", "artist": "A"}, {"title": "U", "artist": "A"})
