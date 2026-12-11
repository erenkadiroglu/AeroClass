"""Kişi sayım servisinin ana döngüsü."""

from __future__ import annotations

import logging
import signal
import threading
import time
from dataclasses import dataclass, field

from .capture import FrameSource
from .config import Config, load_config
from .counting import (
    CAMERA_CONNECTING,
    CAMERA_NO_SIGNAL,
    CAMERA_OK,
    LightInfo,
    RateMeter,
    Sample,
    TimeWindow,
    analyze_light,
    occupancy_payload,
)
from .detector import PersonDetector
from .mqtt_link import MqttLink

log = logging.getLogger("aeroclass.vision")

CAMERA_TEXT = {CAMERA_OK: "görüntü geliyor", CAMERA_CONNECTING: "bağlanıyor", CAMERA_NO_SIGNAL: "GÖRÜNTÜ YOK"}


def camera_state(source: FrameSource, stale_after_s: float) -> str:
    """Kamera durumu, son karenin tazeliğine göre belirlenir.

    Okuma iş parçacığı "açık" dese bile 5 sn'dir yeni kare gelmiyorsa görüntü yok sayılır (H1).
    """
    age = source.age()
    if age is None:
        return CAMERA_CONNECTING if source.state == CAMERA_CONNECTING else CAMERA_NO_SIGNAL
    if age > stale_after_s:
        return CAMERA_NO_SIGNAL
    return source.state if source.state != CAMERA_CONNECTING else CAMERA_OK


class Preview:
    """Kurulum için önizleme penceresi. Kareler yalnızca ekranda gösterilir, kaydedilmez.

    Kamera 1920×1080 verir; dizüstü ekranları da çoğunlukla bu boyuttadır. Görüntü birebir gösterilirse
    başlık ve görev çubuğu yüzünden alt/sağ kenarlar ekran dışına taşar. Bu yüzden kare, oranı korunarak
    en fazla MAX_W×MAX_H boyutuna küçültülür. Sayım her zaman tam çözünürlükte yapılır; küçültme yalnızca
    gösterim içindir.
    """

    MAX_W, MAX_H = 1280, 720
    GREEN = (120, 220, 170)
    ROI_COLOR = (110, 200, 230)

    def __init__(self, cfg: Config):
        import cv2

        self.cv2 = cv2
        self.cfg = cfg
        self.title = "AeroClass - kisi sayimi (cikmak icin q)"
        cv2.namedWindow(self.title, cv2.WINDOW_AUTOSIZE)

    @classmethod
    def scale_for(cls, w: int, h: int) -> float:
        return min(1.0, cls.MAX_W / w, cls.MAX_H / h)

    def show(self, image, people, count: int | None, light: LightInfo | None, fps: float, state: str) -> bool:
        cv2 = self.cv2
        h, w = image.shape[:2]
        k = self.scale_for(w, h)
        img = cv2.resize(image, (round(w * k), round(h * k)), interpolation=cv2.INTER_AREA) if k < 1 else image.copy()
        h, w = img.shape[:2]

        for (x1, y1, x2, y2), conf in people:
            x1, y1, x2, y2 = (int(v * k) for v in (x1, y1, x2, y2))
            cv2.rectangle(img, (x1, y1), (x2, y2), self.GREEN, 2)
            cv2.circle(img, ((x1 + x2) // 2, y2), 4, self.GREEN, -1)  # sayım noktası (ayak)
            cv2.putText(img, f"{conf:.2f}", (x1, max(14, y1 - 6)), cv2.FONT_HERSHEY_SIMPLEX, 0.5, self.GREEN, 1)
        if self.cfg.roi:
            import numpy as np

            poly = np.array([[x * w, y * h] for x, y in self.cfg.roi], dtype=np.int32)
            cv2.polylines(img, [poly], True, self.ROI_COLOR, 2)

        lines = [
            f"Bu karede: {len(people)} kisi   Yayinlanan: {'-' if count is None else count}",
            f"{fps:.1f} kare/sn   kamera: {state}",
        ]
        if light:
            mode = "  KIZILOTESI" if light.grayscale else ("  AZ ISIK" if light.low_light else "")
            lines.append(f"isik {light.brightness:.0f}/255{mode}")
        # Yazılar sağ altta, koyu bir kutunun içinde: Tapo'nun sol üstteki tarih damgası ve sol alttaki
        # logosuyla çakışmaz.
        font, scale, thick, step = cv2.FONT_HERSHEY_SIMPLEX, 0.6, 1, 24
        box_w = max(cv2.getTextSize(t, font, scale, thick)[0][0] for t in lines) + 20
        box_h = step * len(lines) + 12
        top, left = h - box_h - 10, w - box_w - 10
        overlay = img.copy()
        cv2.rectangle(overlay, (left, top), (w - 10, h - 10), (0, 0, 0), -1)
        cv2.addWeighted(overlay, 0.55, img, 0.45, 0, img)
        for i, text in enumerate(lines):
            cv2.putText(img, text, (left + 10, top + 24 + i * step), font, scale, (255, 255, 255), thick, cv2.LINE_AA)

        cv2.imshow(self.title, img)
        key = cv2.waitKey(1) & 0xFF
        # Pencere X ile kapatıldıysa da çık (aksi halde bir sonraki karede yeniden açılır).
        closed = cv2.getWindowProperty(self.title, cv2.WND_PROP_VISIBLE) < 1
        return key != ord("q") and not closed

    def show_paused(self, shape) -> bool:
        """Sayım duraklatıldığında görüntü yerine boş ekran ve açıklama gösterilir."""
        import numpy as np

        cv2 = self.cv2
        h, w = shape[:2]
        k = self.scale_for(w, h)
        img = np.zeros((round(h * k), round(w * k), 3), dtype=np.uint8)
        for i, text in enumerate(["SAYIM DURAKLATILDI", "AeroClass uygulamasindan durduruldu.", "Goruntu islenmiyor."]):
            size = 1.0 if i == 0 else 0.7
            (tw, _), _ = cv2.getTextSize(text, cv2.FONT_HERSHEY_SIMPLEX, size, 2 if i == 0 else 1)
            y = img.shape[0] // 2 - 30 + i * 40
            cv2.putText(img, text, ((img.shape[1] - tw) // 2, y), cv2.FONT_HERSHEY_SIMPLEX, size, (230, 230, 230),
                        2 if i == 0 else 1, cv2.LINE_AA)  # fmt: skip
        cv2.imshow(self.title, img)
        key = cv2.waitKey(1) & 0xFF
        return key != ord("q") and cv2.getWindowProperty(self.title, cv2.WND_PROP_VISIBLE) >= 1

    def pump(self) -> bool:
        """Henüz kare yokken pencereyi canlı tutar."""
        key = self.cv2.waitKey(30) & 0xFF
        return key != ord("q")

    def close(self) -> None:
        self.cv2.destroyAllWindows()


@dataclass
class Snapshot:
    """Sayım döngüsünün son sonucu; önizleme bunu kameranın kendi hızındaki karelerin üstüne çizer."""

    people: list = field(default_factory=list)
    count: int | None = None
    light: LightInfo | None = None
    fps: float = 0.0
    state: str = CAMERA_CONNECTING
    paused: bool = False


def count_loop(cfg: Config, source: FrameSource, detector: PersonDetector, link: MqttLink | None,
               stop: threading.Event, on_result=None) -> None:  # fmt: skip
    """Sayım döngüsü: kareyi hedef hızda (varsayılan 2 kare/sn) işler, medyanı yayımlar."""
    window = TimeWindow(cfg.smoothing_s)
    rate = RateMeter()
    min_gap = 1.0 / cfg.target_fps
    last_seq = 0
    last_infer = 0.0
    last_publish = 0.0
    state = ""
    was_paused = False

    while not stop.is_set():
        # Hedef işlem hızını aşmamak için bekle (kamera 15 kare/sn verse de sayım için 1–2 yeterli).
        wait = last_infer + min_gap - time.monotonic()
        if wait > 0 and stop.wait(wait):
            break

        frame = source.wait_newer(last_seq, timeout=1.0)
        now = time.monotonic()

        new_state = camera_state(source, cfg.stale_after_s)
        if new_state != state:
            log.log(logging.INFO if new_state == CAMERA_OK else logging.WARNING, "Kamera: %s", CAMERA_TEXT[new_state])
            state = new_state
            if link:
                link.set_camera_state(state)
        if state != CAMERA_OK:
            # Bayat veri yayımlanmaz; uygulama "—" gösterir. Görüntü gelince pencere sıfırdan dolar.
            window.clear()
            if on_result:
                on_result(Snapshot(state=state))
            continue
        if link is not None and link.paused:
            # Uygulamadan duraklatıldı: kare işlenmez, sayı yayımlanmaz. Kamera bağlantısı açık kalır ki
            # sürdürülünce sayım beklemeden başlasın; kamera durumu bildirilmeye devam eder.
            if not was_paused:
                window.clear()
                was_paused = True
            if on_result:
                on_result(Snapshot(state=state, paused=True))
            stop.wait(0.5)
            continue
        was_paused = False
        if frame is None or frame.seq <= last_seq:
            continue

        last_seq = frame.seq
        last_infer = now
        people = detector.detect(frame.image, cfg.roi)
        light = analyze_light(frame.image)
        conf = sum(c for _, c in people) / len(people) if people else None
        window.add(Sample(now, len(people), conf, light.low_light))
        rate.tick(now)

        count = window.median_count()
        # En az iki örnek: tek karelik ilk ölçüm yayımlanmaz, hız da ilk mesajdan itibaren doğru olur.
        if now - last_publish >= cfg.interval and count is not None and len(window) >= 2:
            last_publish = now
            fps = rate.rate(now)
            low_light = window.low_light()  # Son 10 sn'nin çoğunluğu; tek kareye göre titremez
            payload = occupancy_payload(time.time(), count, window.mean_confidence(), fps, cfg.camera_id, low_light)
            if link:
                link.publish_occupancy(payload)
            log.info(
                "Kişi sayısı: %d (güven %s, %.1f kare/sn, çıkarım %.0f ms%s)",
                count,
                "—" if "confidence" not in payload else f"{payload['confidence']:.2f}",
                fps,
                detector.last_ms,
                ", AZ IŞIK" if low_light else "",
            )
        if on_result:
            on_result(Snapshot(people, count, light, rate.rate(now), state))


def run(cfg: Config, stop: threading.Event | None = None, detector: PersonDetector | None = None) -> None:
    stop = stop or threading.Event()
    detector = detector or PersonDetector(cfg.model, cfg.imgsz, cfg.confidence, cfg.device)
    detector.warmup()
    source = FrameSource(cfg.source, cfg.open_timeout_s, cfg.read_timeout_s).start()
    link = MqttLink(cfg).start() if cfg.mqtt_enabled else None

    log.info(
        "Kaynak: %s | model %s | hedef %.1f kare/sn | %.0f sn medyan | ROI: %s",
        source.label, cfg.model_label, cfg.target_fps, cfg.smoothing_s, f"{len(cfg.roi)} nokta" if cfg.roi else "tüm kare",
    )  # fmt: skip

    try:
        if not cfg.show:
            count_loop(cfg, source, detector, link, stop)
        else:
            # Önizlemede sayım ayrı iş parçacığında çalışır; pencere ise kameranın her karesini gösterir
            # (~15 kare/sn). Böylece görüntü akıcı olur, sayım hızı ve işlemci yükü değişmez.
            # Kutular en son sayımdan gelir (saniyede 2 kez yenilenir). Pencere ana iş parçacığında kalmalı.
            latest = Snapshot()

            def keep(snap: Snapshot) -> None:
                nonlocal latest
                latest = snap

            counter = threading.Thread(target=count_loop, args=(cfg, source, detector, link, stop, keep), name="counter", daemon=True)
            counter.start()
            preview = Preview(cfg)
            shown, image = 0, None
            try:
                while not stop.is_set() and counter.is_alive():
                    frame = source.wait_newer(shown, timeout=0.2)
                    if frame is not None:
                        shown, image = frame.seq, frame.image
                    if image is None:
                        if not preview.pump():
                            break
                        continue
                    snap = latest
                    if snap.paused:
                        if not preview.show_paused(image.shape):
                            break
                        continue
                    if not preview.show(image, snap.people, snap.count, snap.light, snap.fps, snap.state):
                        break
            finally:
                stop.set()
                counter.join(timeout=5)
                preview.close()
    finally:
        log.info("Kapatılıyor")
        stop.set()
        source.stop()
        if link:
            link.close()


def main(argv: list[str] | None = None) -> None:
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s", datefmt="%H:%M:%S")
    cfg = load_config(argv)
    stop = threading.Event()
    signal.signal(signal.SIGINT, lambda *_: stop.set())
    signal.signal(signal.SIGTERM, lambda *_: stop.set())
    run(cfg, stop)
