"""10.0 (chantier compte) : e-mails (réglages nettoyés, Resend en secours, erreurs claires et sans secret), renvoi du code
limité, écran supprimé (ce que reçoit l'objet), sauvegarde (format versionné, restauration). Hors ligne : sans base."""
import base64
import json
import os
import sys
import time
from datetime import datetime, timedelta, timezone

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
os.environ.setdefault("MONGO_URL", "mongodb://localhost:27017")
os.environ.setdefault("DB_NAME", "test")

import pytest  # noqa: E402

import server as S  # noqa: E402

MAIL_VARS = ("SMTP_USER", "SMTP_PASS", "SMTP_HOST", "SMTP_PORT", "MAIL_FROM", "RESEND_API_KEY", "RESEND_FROM")


@pytest.fixture
def env(monkeypatch):
    for k in MAIL_VARS:
        monkeypatch.delenv(k, raising=False)
    return monkeypatch


# ---------------------------------------------------------------- e-mails
def test_gmail_app_password_is_cleaned(env):
    env.setenv("SMTP_USER", " malo@gmail.com\n")
    env.setenv("SMTP_PASS", "abcd efgh ijkl mnop \n")
    sm = S.smtp_settings()
    assert sm["user"] == "malo@gmail.com" and sm["password"] == "abcdefghijklmnop"
    assert sm["ready"] and sm["port"] == 465 and not sm["problems"]


def test_smtp_problems_are_named(env):
    env.setenv("SMTP_USER", "malo")
    env.setenv("SMTP_PORT", "quatre")
    sm = S.smtp_settings()
    assert not sm["ready"] and sm["port"] == 465
    text = " ".join(sm["problems"])
    assert "SMTP_PORT" in text and "SMTP_USER" in text and "il en manque un" in text


def test_resend_never_sends_from_a_webmail(env):
    env.setenv("RESEND_API_KEY", "re_test_123456789")
    env.setenv("SMTP_USER", "malo@gmail.com")
    rs = S.resend_settings()
    assert rs["ready"] and rs["from"] == S.RESEND_TEST_FROM and rs["test_sender"]  # plus l'adresse Gmail de SMTP_USER
    env.setenv("RESEND_FROM", "Quai d'heure <malo@gmail.com>")
    rs = S.resend_settings()
    assert rs["from"] == S.RESEND_TEST_FROM and rs["problems"]
    env.setenv("RESEND_FROM", "Quai d'heure <bonjour@quaidheure.fr>")
    rs = S.resend_settings()
    assert rs["from"] == "Quai d'heure <bonjour@quaidheure.fr>" and not rs["test_sender"] and not rs["problems"]


def test_mail_ready(env):
    assert not S.mail_ready()
    env.setenv("RESEND_API_KEY", "re_x_123456")
    assert S.mail_ready()


def test_redact_hides_secrets_and_addresses(env):
    env.setenv("SMTP_USER", "malo.durand@gmail.com")
    env.setenv("SMTP_PASS", "abcd efgh ijkl mnop")
    env.setenv("RESEND_API_KEY", "re_AbCdEf_123456789")
    out = S.redact("535 malo.durand@gmail.com abcdefghijklmnop abcd efgh ijkl mnop re_AbCdEf_123456789 lea@exemple.fr")
    for secret in ("malo.durand@gmail.com", "abcdefghijklmnop", "abcd efgh", "re_AbCdEf_123456789", "lea@exemple.fr"):
        assert secret not in out
    assert "l•••@exemple.fr" in out


def test_smtp_errors_explained():
    import smtplib
    msg = S.explain_smtp_error(smtplib.SMTPAuthenticationError(535, b"Username and Password not accepted"), "smtp.gmail.com", 465)
    assert "mot de passe d'application" in msg
    blocked = OSError(101, "Network is unreachable")
    assert S.smtp_unreachable(blocked) and S.smtp_unreachable(TimeoutError("timed out"))
    assert "Render" in S.explain_smtp_error(blocked, "smtp.gmail.com", 587)
    assert not S.smtp_unreachable(smtplib.SMTPAuthenticationError(535, b"no"))


def test_resend_errors_explained():
    msg = S.explain_resend_error(403, '{"message":"You can only send testing emails to your own email address (a@b.fr)."}')
    assert "domaine" in msg and "RESEND_FROM" in msg
    assert "RESEND_API_KEY" in S.explain_resend_error(401, '{"message":"API key is invalid"}')
    assert "pas (encore) vérifié" in S.explain_resend_error(403, '{"message":"The quaidheure.fr domain is not verified."}')


def test_mail_hint(env):
    sm, rs = S.smtp_settings(), S.resend_settings()
    assert "RESEND_API_KEY" in S.mail_hint(sm, rs, None)
    env.setenv("SMTP_USER", "malo@gmail.com")
    env.setenv("SMTP_PASS", "abcdefghijklmnop")
    hint = S.mail_hint(S.smtp_settings(), S.resend_settings(), {"via": "smtp", "error": "SMTP : smtp.gmail.com:465 injoignable"})
    assert "bloqué" in hint


def test_resend_wait():
    assert S.resend_wait([], 1000) == 0
    assert S.resend_wait([1000.0], 1030.0) == 31          # une minute entre deux envois
    assert S.resend_wait([1000.0], 1061.0) == 0
    five = [0.0, 600.0, 1200.0, 1800.0, 2400.0]
    assert S.resend_wait(five, 2500.0) > 0                # cinq dans l'heure : on attend
    assert S.resend_wait(five, 3700.0) == 0               # le premier a plus d'une heure


# ---------------------------------------------------------------- écran supprimé
def test_pairing_payload_is_understood_by_firmware_23():
    p = S.pairing_payload("ABC123", datetime(2026, 11, 14, 9, 40, tzinfo=S.PARIS))
    # metro_display.ino : drawDisplay() dessine drawPairing() quand state == "not_configured" (mode Transports)
    assert p["state"] == "not_configured" and p["display_mode"] == "transport" and p["screen_on"] is True
    assert p["alarms"] == [] and p["alarm"]["enabled"] is False          # applyAlarms([]) : plus de réveil
    assert p["picture"] is None and p["update"] is None and p["away"] is None and p["qr"] is None
    assert p["clock"]["epoch"] > 0 and 60 <= p["screen"]["refresh"] <= 600
    assert p["widgets"] == [] and p["battery"]["display"] == "never"
    json.dumps(p)


def test_seen_state():
    now = datetime(2026, 11, 14, 12, 0, tzinfo=timezone.utc)
    assert S.seen_state(None, now) == {"online": None, "minutes_ago": None}
    assert S.seen_state((now - timedelta(minutes=5)).isoformat(), now) == {"online": True, "minutes_ago": 5}
    assert S.seen_state((now - timedelta(days=2)).isoformat(), now)["online"] is False


def test_who_may_delete():
    free = S.Device(device_id="ABC123")
    assert S.may_delete(free, None, None)                              # ni compte ni PIN : qui a le code
    linked = S.Device(device_id="ABC123", account_ids=["a1"])
    assert S.may_delete(linked, "a1", None) and not S.may_delete(linked, "a2", None) and not S.may_delete(linked, None, None)
    locked = S.Device(device_id="ABC123", account_ids=["a1"], pin_hash=S.pin_hash("ABC123", "1234"))
    assert S.may_delete(locked, None, "1234") and not S.may_delete(locked, None, "0000")


# ---------------------------------------------------------------- sauvegarde
def _device():
    return S.Device(device_id="ABC123", pin_hash=S.pin_hash("ABC123", "1234"), account_ids=["a1"],
                    shares=[S.Share(email="lea@exemple.fr", by="Malo")], alarms=[S.Alarm(id="a1", enabled=True, time="06:30")],
                    transport_style="tableau", screen_font="journal")


def test_export_format():
    out = S.export_config(_device(), "Cuisine")
    assert out["format"] == "quaidheure-ecran" and out["version"] == S.BACKUP_VERSION
    assert out["device"] == {"code": "ABC123", "name": "Cuisine"}
    cfg = out["config"]
    for private in ("pin_hash", "account_ids", "shares", "google", "battery_log", "device_id", "_id", "members"):
        assert private not in cfg
    assert cfg["transport_style"] == "tableau" and out["summary"]["alarms"] == 1
    json.dumps(out)


def test_read_backup_checks_the_format():
    good = S.export_config(_device())
    assert S.read_backup(json.dumps(good))["config"]["screen_font"] == "journal"
    data_url = "data:application/json;base64," + base64.b64encode(("﻿" + json.dumps(good)).encode()).decode()
    assert S.read_backup(data_url)["version"] == 1
    for bad in ("bonjour", json.dumps([1, 2]), json.dumps({"format": "autre", "config": {}}),
                json.dumps({**good, "version": 0}), json.dumps({**good, "version": True}), json.dumps({**good, "config": "x"})):
        with pytest.raises(ValueError):
            S.read_backup(bad)
    with pytest.raises(ValueError, match="plus récente"):
        S.read_backup(json.dumps({**good, "version": S.BACKUP_VERSION + 1}))


def test_restore_keeps_what_belongs_to_the_screen():
    src = S.export_config(_device())["config"]
    target = S.Device(device_id="XYZ789", pin_hash=S.pin_hash("XYZ789", "9999"), account_ids=["b2"], last_seen="2026-11-14T10:00:00+00:00")
    out = S.restore_config(target.to_mongo(), src)
    dev = S.Device.from_mongo(out)
    assert dev.device_id == "XYZ789" and dev.pin_hash == target.pin_hash and dev.account_ids == ["b2"] and not dev.shares
    assert dev.last_seen == target.last_seen
    assert dev.transport_style == "tableau" and dev.screen_font == "journal" and dev.alarms[0].time == "06:30"


def test_restore_refuses_a_damaged_backup():
    src = S.export_config(_device())["config"]
    with pytest.raises(ValueError):
        S.restore_config(S.Device(device_id="XYZ789").to_mongo(), {**src, "refresh_minutes": 7})


def test_restore_without_the_imported_sound():
    src = S.export_config(_device())["config"]
    src["sound"] = {**src["sound"], "ringtone": "fichier"}
    out = S.restore_config(S.Device(device_id="XYZ789").to_mongo(), src)
    assert out["sound"]["ringtone"] == "bips"


def test_backup_filename_and_link_token():
    assert S.backup_filename("Cuisine d'été", "ABC123", "2026-11-14") == "quaidheure-cuisine-d-ete-2026-11-14.json"
    assert S.backup_filename("", "ABC123", "2026-11-14") == "quaidheure-abc123-2026-11-14.json"
    S._SECRET["v"] = S._SECRET["v"] or b"k" * 32
    tok = S.backup_token("ABC123", "Cuisine")
    assert S.read_backup_token(tok)["d"] == "ABC123"
    assert S.read_backup_token(tok[:-2] + "00") is None
    assert S.read_backup_token(S.make_token("a1", "a@b.fr", 0)) is None  # un jeton de compte n'ouvre pas un lien de sauvegarde
    assert S.read_token(tok) is None                                     # et inversement
    old = S.backup_token("ABC123", "Cuisine", ttl=-1)
    assert S.read_backup_token(old) is None
    assert time.time() > 0
