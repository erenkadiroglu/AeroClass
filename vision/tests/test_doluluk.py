"""Düğüm yazılımı için sınıf durumu (`sinif/doluluk`): karar, yayın sıklığı ve ayar."""

import json
import time

import pytest

from aeroclass_vision.config import Config, load_mqtt_config, normalize_sensor_root
from aeroclass_vision.counting import DolulukTracker, doluluk_payload, is_foreign_doluluk
from aeroclass_vision.mqtt_link import MqttLink

TS = 1797013000.4


def test_payload_matches_firmware_schema():
    assert doluluk_payload(TS, "ders", 23) == {
        "ts": 1797013000,
        "durum": "ders",
        "oylar": {"kamera": "dolu"},
        "kisi_sayisi": 23,
        "kaynak": "kamera-servisi",
    }
    assert doluluk_payload(TS, "bos", 0)["oylar"] == {"kamera": "bos"}
    # Bilinmiyorken sayı da oy da gönderilmez.
    assert doluluk_payload(TS, "bilinmiyor", None) == {"ts": 1797013000, "durum": "bilinmiyor", "kaynak": "kamera-servisi"}


def test_people_mean_lesson_immediately():
    t = DolulukTracker()
    msg = t.update(0.0, 3, TS)
    assert msg["durum"] == "ders" and msg["kisi_sayisi"] == 3


def test_empty_only_after_quiet_period():
    t = DolulukTracker(bos_after_s=30)
    assert t.update(0.0, 2, TS)["durum"] == "ders"
    # Sayı 0'a düştü: 30 sn dolmadan "boş" denmez; durum "ders" kalır, sayı (sıklık sınırıyla) güncellenir.
    assert t.update(1.0, 0, TS) is None  # 10 sn'lik sıklık sınırı
    msg = t.update(11.0, 0, TS)
    assert (msg["durum"], msg["oylar"], msg["kisi_sayisi"]) == ("ders", {"kamera": "dolu"}, 0)
    assert t.update(30.0, 0, TS) is None
    msg = t.update(31.0, 0, TS)
    assert msg["durum"] == "bos" and msg["oylar"] == {"kamera": "bos"}


def test_brief_zero_does_not_make_room_empty():
    t = DolulukTracker(bos_after_s=30)
    t.update(0.0, 1, TS)
    t.update(1.0, 0, TS)
    t.update(25.0, 1, TS)  # biri tekrar göründü: sayaç sıfırlanır
    t.update(26.0, 0, TS)
    assert t.update(50.0, 0, TS) is None
    assert t.durum == "ders"  # 0 kişi henüz 24 sn sürdü
    assert t.update(56.0, 0, TS)["durum"] == "bos"


def test_no_decision_at_startup_until_quiet_period():
    t = DolulukTracker(bos_after_s=30)
    assert t.update(0.0, 0, TS) is None
    assert t.update(20.0, 0, TS) is None
    assert t.update(30.0, 0, TS)["durum"] == "bos"


def test_unknown_is_sent_at_once_and_resets_empty_timer():
    t = DolulukTracker(bos_after_s=30)
    t.update(0.0, 0, TS)
    assert t.update(31.0, 0, TS)["durum"] == "bos"
    assert t.update(32.0, None, TS) == doluluk_payload(TS, "bilinmiyor", None)
    assert t.update(33.0, None, TS) is None  # değişmedi
    # Görüntü geri geldi: boşluk yeniden 30 sn gözlenmeli.
    assert t.update(40.0, 0, TS) is None
    assert t.update(70.0, 0, TS)["durum"] == "bos"


def test_heartbeat_and_rate_limit():
    t = DolulukTracker(heartbeat_s=60, min_gap_s=10)
    assert t.update(0.0, 5, TS) is not None
    assert t.update(5.0, 5, TS) is None
    assert t.update(6.0, 6, TS) is None  # sayı değişti ama 10 sn dolmadı
    assert t.update(10.0, 6, TS)["kisi_sayisi"] == 6
    assert t.update(69.0, 6, TS) is None
    assert t.update(70.0, 6, TS)["kisi_sayisi"] == 6  # dakikada bir "hâlâ geçerli"


@pytest.mark.parametrize(
    ("raw", "root"),
    [
        ("aeroforge/aeroclass/d101", "aeroforge/aeroclass/d101"),
        ("aeroforge/aeroclass/d101/", "aeroforge/aeroclass/d101"),
        ("aeroforge/aeroclass/d101/#", "aeroforge/aeroclass/d101"),
        (" okul/d102 ", "okul/d102"),
        ("0", ""),
        ("-", ""),
    ],
)
def test_sensor_root_is_normalized(raw, root):
    assert normalize_sensor_root(raw) == root


def test_sensor_root_rejects_wildcards():
    with pytest.raises(SystemExit, match="SENSOR_ROOT"):
        normalize_sensor_root("aeroforge/+/d101")


def test_sensor_root_from_env(monkeypatch, tmp_path):
    monkeypatch.chdir(tmp_path)
    monkeypatch.delenv("SENSOR_ROOT", raising=False)
    assert load_mqtt_config().sensor_root == "aeroforge/aeroclass/d101"
    monkeypatch.setenv("SENSOR_ROOT", "okul/d102/#")
    assert load_mqtt_config().sensor_root == "okul/d102"


def _capture(link, monkeypatch):
    sent = []
    monkeypatch.setattr(link.client, "publish", lambda topic, payload, qos=0, retain=False: sent.append((topic, payload, qos, retain)))
    return sent


def test_link_publishes_retained_on_firmware_topic(monkeypatch):
    link = MqttLink(Config(source="x"))
    sent = _capture(link, monkeypatch)
    link.publish_doluluk(doluluk_payload(TS, "bos", 0))
    topic, payload, qos, retain = sent[0]
    assert topic == "aeroforge/aeroclass/d101/sinif/doluluk"
    assert json.loads(payload)["durum"] == "bos"
    assert (qos, retain) == (1, True)


def test_link_skips_when_disabled(monkeypatch):
    link = MqttLink(Config(source="x", sensor_root=""))
    sent = _capture(link, monkeypatch)
    link.publish_doluluk(doluluk_payload(TS, "ders", 1))
    assert link.doluluk_topic is None and sent == []


def test_close_replaces_last_decision_with_unknown(monkeypatch):
    link = MqttLink(Config(source="x"))
    sent = []

    class Info:
        def wait_for_publish(self, _t):
            pass

    def fake_publish(topic, payload, qos=0, retain=False):
        sent.append((topic, json.loads(payload)))
        return Info()

    monkeypatch.setattr(link.client, "publish", fake_publish)
    monkeypatch.setattr(link.client, "loop_stop", lambda: None)
    monkeypatch.setattr(link.client, "disconnect", lambda: None)
    link.connected = True
    link.publish_doluluk(doluluk_payload(TS, "bos", 0))
    link.close()
    doluluk = [p for t, p in sent if t.endswith("/sinif/doluluk")]
    assert [p["durum"] for p in doluluk] == ["bos", "bilinmiyor"]


PC_MSG = {"ts": int(TS), "durum": "ders", "oylar": {"kamera": None, "ses": "dolu", "co2": "dolu"}, "kisi_sayisi": None}


def test_foreign_publisher_is_recognized():
    assert is_foreign_doluluk(json.dumps(PC_MSG), TS)
    # Kendi mesajımız, eski retained mesaj ve bozuk mesaj sayılmaz.
    assert not is_foreign_doluluk(json.dumps(doluluk_payload(TS, "bos", 0)), TS)
    assert not is_foreign_doluluk(json.dumps(PC_MSG), TS + 3600)
    assert not is_foreign_doluluk(b"{bozuk", TS)
    assert not is_foreign_doluluk(json.dumps({"durum": "bos"}), TS)
    assert not is_foreign_doluluk(json.dumps({"ts": True, "durum": "bos"}), TS)


def _msg(topic, payload):
    return type("Msg", (), {"topic": topic, "payload": json.dumps(payload).encode()})()


def test_link_yields_when_class_pc_publishes(monkeypatch):
    link = MqttLink(Config(source="x"))
    sent = _capture(link, monkeypatch)
    link._on_message(None, None, _msg(link.doluluk_topic, {**PC_MSG, "ts": int(time.time())}))
    assert link.doluluk_yielding
    link.publish_doluluk(doluluk_payload(TS, "bos", 0))
    assert sent == []
    assert not link.paused  # sayım komutu sanılmaz


def test_link_ignores_its_own_echo(monkeypatch):
    link = MqttLink(Config(source="x"))
    link._on_message(None, None, _msg(link.doluluk_topic, doluluk_payload(time.time(), "bos", 0)))
    assert not link.doluluk_yielding
