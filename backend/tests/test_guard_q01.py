"""V11 (Q01) : limites d'essais, adresse du client, code PIN."""
from guard import Window, client_ip, pin_locked


def test_window_limits_per_key():
    w = Window(3, 60)
    assert [w.hit("a", now=t) for t in (0, 1, 2, 3)] == [False, False, False, True]
    assert w.blocked("a", now=4) and not w.blocked("b", now=4)
    assert not w.blocked("a", now=200)  # la fenêtre est passée


def test_client_ip_takes_what_caddy_saw():
    assert client_ip("1.2.3.4, 9.9.9.9", "10.0.0.2") == "9.9.9.9"  # « 1.2.3.4 » écrit par le client : ignoré
    assert client_ip("9.9.9.9", None) == "9.9.9.9"
    assert client_ip("", "10.0.0.2") == "10.0.0.2"


def test_pin_lock_short_and_daily():
    now = 100000.0
    assert not pin_locked([now - 1] * 9, now)
    assert pin_locked([now - 1] * 10, now)
    spread = [now - 700 - i * 2000 for i in range(30)]  # 30 erreurs étalées sur la journée, jamais 10 en 10 min
    assert pin_locked(spread, now)
    assert not pin_locked(spread[:29], now)
