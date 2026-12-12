"""Uygulamadan sayımı duraklatma (cmd/vision) — broker ve model olmadan."""

import threading
import time
from types import SimpleNamespace

import numpy as np
import pytest

from aeroclass_vision.capture import Frame
from aeroclass_vision.config import Config
from aeroclass_vision.counting import CAMERA_OK, parse_vision_command, status_payload
from aeroclass_vision.mqtt_link import MqttLink
from aeroclass_vision.service import count_loop


@pytest.mark.parametrize(
    ("raw", "expected"),
    [
        (b'{"v":1,"paused":true}', True),
        (b'{"v":1,"paused":false}', False),
        ('{"paused": true}', True),
        (b'{"paused":"evet"}', None),
        (b'{"v":1}', None),
        (b"[true]", None),
        (b"bozuk", None),
        (b"", None),
    ],
)
def test_parse_vision_command(raw, expected):
    assert parse_vision_command(raw) is expected


def test_status_payload_paused_and_roi():
    assert status_payload(True, "ok", "yolo11s-960", paused=True, roi=False) == {
        "online": True,
        "fw": "yolo11s-960",
        "camera": "ok",
        "paused": True,
        "roi": False,
    }
    # LWT / kapanış mesajı yalın kalır
    assert status_payload(False, paused=True, roi=True) == {"online": False}


def test_link_applies_command_and_confirms_with_status(monkeypatch):
    link = MqttLink(Config(source="x", roi=[(0, 0), (1, 0), (1, 1)]))
    sent = []
    monkeypatch.setattr(link.client, "publish", lambda topic, payload, **kw: sent.append((topic, payload, kw)))
    link.connected = True
    assert link.command_topic == "aeroclass/sinif-101/cmd/vision"

    link._on_message(None, None, SimpleNamespace(topic=link.command_topic, payload=b'{"v":1,"paused":true}'))
    assert link.paused
    topic, payload, kw = sent[-1]
    assert topic == "aeroclass/sinif-101/status/vision" and kw["retain"]
    assert '"paused": true' in payload and '"roi": true' in payload

    link._on_message(None, None, SimpleNamespace(topic=link.command_topic, payload=b"bozuk"))
    assert link.paused  # geçersiz komut durumu değiştirmez
    link._on_message(None, None, SimpleNamespace(topic=link.command_topic, payload=b'{"paused":false}'))
    assert not link.paused


class FakeSource:
    state = CAMERA_OK

    def __init__(self):
        self.seq = 0

    def wait_newer(self, after_seq, timeout):
        time.sleep(0.01)
        self.seq += 1
        return Frame(np.full((72, 128, 3), 128, np.uint8), self.seq, time.monotonic())

    def age(self):
        return 0.0


class FakeDetector:
    last_ms = 1.0

    def __init__(self):
        self.calls = 0

    def detect(self, image, roi):
        self.calls += 1
        return [((10, 10, 40, 70), 0.9)]


class FakeLink:
    def __init__(self, paused):
        self.paused = paused
        self.published = []
        self.doluluk = []
        self.camera = None

    def set_camera_state(self, state):
        self.camera = state

    def publish_occupancy(self, payload):
        self.published.append(payload)

    def publish_doluluk(self, payload):
        self.doluluk.append(payload)


def _run_loop(link, seconds=1.2):
    cfg = Config(source="x", target_fps=20, interval=0.2)
    det, stop, snaps = FakeDetector(), threading.Event(), []
    t = threading.Thread(target=count_loop, args=(cfg, FakeSource(), det, link, stop, snaps.append))
    t.start()
    time.sleep(seconds)
    stop.set()
    t.join(3)
    return det, snaps


def test_paused_service_does_not_process_or_publish():
    link = FakeLink(paused=True)
    det, snaps = _run_loop(link)
    assert det.calls == 0
    assert link.published == []
    assert link.camera == CAMERA_OK  # kamera durumu bildirilmeye devam eder
    assert snaps and all(s.paused for s in snaps)
    # Düğümlere "bilinmiyor" gider: duraklatılmış sayım "boş sınıf" sanılmasın.
    assert [d["durum"] for d in link.doluluk] == ["bilinmiyor"]


def test_resume_starts_counting_again():
    link = FakeLink(paused=False)
    det, _ = _run_loop(link)
    assert det.calls > 5
    assert link.published and link.published[-1]["count"] == 1
    assert link.doluluk[-1]["durum"] == "ders"
    assert link.doluluk[-1]["kisi_sayisi"] == 1
