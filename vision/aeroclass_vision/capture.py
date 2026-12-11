"""Kamera akışını ayrı bir iş parçacığında okur ve yalnızca en son kareyi tutar.

Her kare bir sıra numarası ve alınma zamanıyla saklanır. Böylece:
- Ana döngü aynı kareyi iki kez işlemez (H3).
- Kamera koptuğunda veya akış donduğunda bayat kare "canlı" diye sayılmaz (H1).
- Bağlantı ve okuma zaman aşımları akış donduğunda iş parçacığının sonsuza dek beklemesini önler (H4).

Görüntüler yalnızca bellekte tutulur; diske yazılmaz.
"""

from __future__ import annotations

import logging
import os
import threading
import time
from dataclasses import dataclass

import cv2
import numpy as np

from .counting import CAMERA_CONNECTING, CAMERA_NO_SIGNAL, CAMERA_OK, mask_url

log = logging.getLogger("aeroclass.vision.capture")

NETWORK_SCHEMES = ("rtsp://", "rtsps://", "http://", "https://", "tcp://", "udp://")


@dataclass(frozen=True)
class Frame:
    image: np.ndarray
    seq: int
    captured_at: float  # time.monotonic()


def configure_ffmpeg(read_timeout_s: float) -> None:
    """OpenCV'nin FFmpeg arka ucu için RTSP seçenekleri.

    - TCP: Wi-Fi'da UDP paket kaybı bozuk (gri/lekeli) karelere yol açar.
    - timeout: soket zaman aşımı (mikrosaniye). Akış donarsa okuma hata verir ve yeniden bağlanılır.
    Kullanıcı ortam değişkenini kendisi tanımladıysa ona dokunulmaz.
    """
    us = int(read_timeout_s * 1_000_000)
    os.environ.setdefault("OPENCV_FFMPEG_CAPTURE_OPTIONS", f"rtsp_transport;tcp|timeout;{us}")
    # FFmpeg/OpenCV'nin her yeniden denemede yazdığı İngilizce iç uyarıları gizle; durumu servis kendisi bildirir.
    os.environ.setdefault("OPENCV_FFMPEG_LOGLEVEL", "-8")
    os.environ.setdefault("OPENCV_LOG_LEVEL", "ERROR")


class FrameSource:
    def __init__(self, source: str, open_timeout_s: float = 8.0, read_timeout_s: float = 5.0, retry_delay_s: float = 3.0):
        self.source: str | int = int(source) if source.isdigit() else source
        self.is_network = isinstance(self.source, str) and self.source.lower().startswith(NETWORK_SCHEMES)
        self.is_file = isinstance(self.source, str) and not self.is_network
        self.open_timeout_s = open_timeout_s
        self.read_timeout_s = read_timeout_s
        self.retry_delay_s = retry_delay_s

        self._frame: Frame | None = None
        self._seq = 0
        self._lock = threading.Lock()
        self._new = threading.Condition(self._lock)
        self._stop = threading.Event()
        self._thread = threading.Thread(target=self._run, name="frame-reader", daemon=True)
        self._state = CAMERA_CONNECTING
        self.resolution: tuple[int, int] | None = None
        self.reconnects = 0

    @property
    def label(self) -> str:
        return mask_url(self.source) if isinstance(self.source, str) else f"kamera #{self.source}"

    @property
    def state(self) -> str:
        return self._state

    def start(self) -> FrameSource:
        configure_ffmpeg(self.read_timeout_s)
        self._thread.start()
        return self

    def stop(self) -> None:
        self._stop.set()
        with self._new:
            self._new.notify_all()

    # ------------------------------------------------------------------ okuma iş parçacığı

    def _open(self) -> cv2.VideoCapture:
        if isinstance(self.source, int):
            return cv2.VideoCapture(self.source)
        params = [
            cv2.CAP_PROP_OPEN_TIMEOUT_MSEC, int(self.open_timeout_s * 1000),
            cv2.CAP_PROP_READ_TIMEOUT_MSEC, int(self.read_timeout_s * 1000),
        ]  # fmt: skip
        return cv2.VideoCapture(self.source, cv2.CAP_FFMPEG, params)

    def _run(self) -> None:
        first = True
        failures = 0
        while not self._stop.is_set():
            if not first:
                self.reconnects += 1
            first = False
            self._state = CAMERA_CONNECTING if self._frame is None else CAMERA_NO_SIGNAL
            cap = self._open()
            if not cap.isOpened():
                self._state = CAMERA_NO_SIGNAL
                failures += 1
                # İlk hatada ve sonra yarım dakikada bir yaz (günlük dolmasın).
                if failures == 1 or failures % max(1, int(30 / self.retry_delay_s)) == 0:
                    log.warning(
                        "Görüntü kaynağı açılamadı (%s), %.0f sn arayla tekrar deneniyor (%d. deneme)",
                        self.label, self.retry_delay_s, failures,
                    )  # fmt: skip
                cap.release()
                self._stop.wait(self.retry_delay_s)
                continue

            failures = 0
            w, h = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH)), int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT))
            self.resolution = (w, h)
            src_fps = cap.get(cv2.CAP_PROP_FPS) or 0
            log.info("Görüntü akışı açıldı: %s, %dx%d, %.1f kare/sn", self.label, w, h, src_fps)
            # Video dosyası gerçek zamanlı oynatılır (kamerayı taklit etmek için).
            delay = 1 / (src_fps if 0 < src_fps < 120 else 25) if self.is_file else 0

            while not self._stop.is_set():
                ok, image = cap.read()
                if not ok or image is None:
                    if self.is_file:
                        cap.set(cv2.CAP_PROP_POS_FRAMES, 0)  # Video dosyası başa sarılır
                        continue
                    log.warning("Kare okunamadı, yeniden bağlanılıyor (%s)", self.label)
                    break
                with self._new:
                    self._seq += 1
                    self._frame = Frame(image, self._seq, time.monotonic())
                    self._state = CAMERA_OK
                    self._new.notify_all()
                if delay:
                    time.sleep(delay)

            self._state = CAMERA_NO_SIGNAL
            cap.release()
            if not self._stop.is_set() and not self.is_file:
                self._stop.wait(1.0)

    # ------------------------------------------------------------------ ana döngü tarafı

    def wait_newer(self, after_seq: int, timeout: float) -> Frame | None:
        """`after_seq`'ten daha yeni bir kare gelene kadar en fazla `timeout` sn bekler."""
        deadline = time.monotonic() + timeout
        with self._new:
            while not self._stop.is_set():
                f = self._frame
                if f is not None and f.seq > after_seq:
                    return f
                remaining = deadline - time.monotonic()
                if remaining <= 0:
                    return None
                self._new.wait(remaining)
        return None

    def age(self) -> float | None:
        """Son karenin yaşı (sn). Hiç kare yoksa None."""
        f = self._frame
        return None if f is None else time.monotonic() - f.captured_at
