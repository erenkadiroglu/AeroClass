"""MQTT ayarları: şifreli bağlantı (EMQX Cloud) ve hata açıklamaları."""

import pytest

from aeroclass_vision.config import Config, load_mqtt_config
from aeroclass_vision.mqtt_link import configure_client, explain_refusal

KEYS = ("MQTT_HOST", "MQTT_PORT", "MQTT_USER", "MQTT_PASS", "MQTT_TLS", "MQTT_CA_FILE")


@pytest.fixture
def env(monkeypatch, tmp_path):
    monkeypatch.chdir(tmp_path)  # Geliştiricinin kendi .env dosyası testleri etkilemesin
    for k in KEYS:
        monkeypatch.delenv(k, raising=False)
    return monkeypatch


def test_defaults_are_local_and_plain(env):
    cfg = load_mqtt_config()
    assert (cfg.mqtt_host, cfg.mqtt_port, cfg.mqtt_tls) == ("localhost", 1883, False)


def test_port_8883_turns_tls_on_automatically(env):
    env.setenv("MQTT_HOST", "k1.ala.eu-central-1.emqxsl.com")
    env.setenv("MQTT_PORT", "8883")
    assert load_mqtt_config().mqtt_tls


def test_tls_can_be_forced(env):
    env.setenv("MQTT_TLS", "0")
    env.setenv("MQTT_PORT", "8883")
    assert not load_mqtt_config().mqtt_tls
    env.setenv("MQTT_TLS", "1")
    env.setenv("MQTT_PORT", "1883")
    assert load_mqtt_config().mqtt_tls


def test_invalid_tls_value_stops_with_message(env):
    env.setenv("MQTT_TLS", "evet")
    with pytest.raises(SystemExit, match="MQTT_TLS"):
        load_mqtt_config()


def test_missing_ca_file_is_reported(env):
    env.setenv("MQTT_CA_FILE", "certs/yok.crt")
    with pytest.raises(SystemExit, match="bulunamadı"):
        load_mqtt_config()


def test_ca_file_is_used(env, tmp_path):
    ca = tmp_path / "ca.crt"
    ca.write_text("x")
    env.setenv("MQTT_CA_FILE", str(ca))
    assert load_mqtt_config().mqtt_ca_file == str(ca)


class FakeClient:
    def __init__(self):
        self.auth = None
        self.tls = "yok"

    def username_pw_set(self, user, pw):
        self.auth = (user, pw)

    def tls_set(self, ca_certs=None):
        self.tls = ca_certs


def test_configure_client_sets_auth_and_verified_tls():
    c = FakeClient()
    configure_client(c, Config(source="-", mqtt_user="vision", mqtt_pass="s", mqtt_tls=True, mqtt_ca_file="ca.crt"))
    assert c.auth == ("vision", "s") and c.tls == "ca.crt"
    c2 = FakeClient()
    configure_client(c2, Config(source="-", mqtt_tls=True))
    assert c2.tls is None  # işletim sisteminin güvenilir sertifikaları
    c3 = FakeClient()
    configure_client(c3, Config(source="-"))
    assert c3.auth is None and c3.tls == "yok"


@pytest.mark.parametrize(("code", "text"), [(4, "şifre"), (134, "şifre"), (5, "yetkisiz"), (135, "yetkisiz")])
def test_refusal_is_explained_in_turkish(code, text):
    assert text in explain_refusal(code)
