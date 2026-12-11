"""Kare okuyucu ve kamera durumu testleri (kamera gerekmez; geçici bir video dosyası üretilir)."""

import time

import cv2
import numpy as np
import pytest

from aeroclass_vision.capture import FrameSource
from aeroclass_vision.counting import CAMERA_CONNECTING, CAMERA_NO_SIGNAL, CAMERA_OK
from aeroclass_vision.service import camera_state


@pytest.fixture(scope="module")
def video(tmp_path_factory):
    path = tmp_path_factory.mktemp("v") / "kisa.avi"
    w = cv2.VideoWriter(str(path), cv2.VideoWriter_fourcc(*"MJPG"), 20, (320, 240))
    for i in range(40):
        w.write(np.full((240, 320, 3), i * 5 % 255, dtype=np.uint8))
    w.release()
    return str(path)


def test_frames_are_new_and_ordered(video):
    src = FrameSource(video).start()
    try:
        f1 = src.wait_newer(0, timeout=5)
        assert f1 is not None
        f2 = src.wait_newer(f1.seq, timeout=5)
        assert f2 is not None and f2.seq > f1.seq  # H3: aynı kare iki kez verilmez
        assert src.resolution == (320, 240)
        assert src.state == CAMERA_OK
    finally:
        src.stop()


def test_wait_newer_times_out_without_new_frame(video):
    src = FrameSource(video).start()
    try:
        f = src.wait_newer(0, timeout=5)
        t0 = time.monotonic()
        assert src.wait_newer(10**9, timeout=0.3) is None
        assert time.monotonic() - t0 >= 0.25
        assert f is not None
    finally:
        src.stop()


def test_missing_source_reports_no_signal():
    src = FrameSource("/yok/boyle/bir/dosya.mp4", retry_delay_s=0.2).start()
    try:
        deadline = time.monotonic() + 5
        while src.state != CAMERA_NO_SIGNAL and time.monotonic() < deadline:
            time.sleep(0.05)
        assert src.state == CAMERA_NO_SIGNAL
        assert src.wait_newer(0, timeout=0.2) is None
    finally:
        src.stop()


class FakeSource:
    def __init__(self, state, age):
        self.state, self._age = state, age

    def age(self):
        return self._age


@pytest.mark.parametrize(
    ("state", "age", "expected"),
    [
        (CAMERA_CONNECTING, None, CAMERA_CONNECTING),  # açılış: henüz kare yok
        (CAMERA_NO_SIGNAL, None, CAMERA_NO_SIGNAL),  # hiç bağlanamadı
        (CAMERA_OK, 0.2, CAMERA_OK),
        (CAMERA_OK, 6.0, CAMERA_NO_SIGNAL),  # H1: okuyucu "açık" diyor ama akış donmuş → bayat
        (CAMERA_NO_SIGNAL, 0.5, CAMERA_NO_SIGNAL),  # okuma koptu, son kare taze olsa da sayılmaz
    ],
)
def test_camera_state(state, age, expected):
    assert camera_state(FakeSource(state, age), stale_after_s=5.0) == expected  # type: ignore[arg-type]


@pytest.mark.parametrize(
    ("size", "expected"),
    [((1920, 1080), 1280 / 1920), ((1280, 720), 1.0), ((640, 360), 1.0), ((1080, 1920), 720 / 1920)],
)
def test_preview_fits_screen(size, expected):
    from aeroclass_vision.service import Preview

    k = Preview.scale_for(*size)
    assert k == pytest.approx(expected)
    assert size[0] * k <= Preview.MAX_W + 0.5 and size[1] * k <= Preview.MAX_H + 0.5
