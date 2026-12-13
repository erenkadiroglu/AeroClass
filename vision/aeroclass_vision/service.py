"""Kişi sayım servisinin ana döngüsü."""

from __future__ import annotations

import logging
import signal
import threading
import time

from .capture import FrameSource
from .config import Config, load_config
from .counting import (
    CAMERA_CONNECTING,
    CAMERA_NO_SIGNAL,
    CAMERA_OK,
    DolulukTracker,
    LightInfo,
    RateMeter,
    Sample,
    TimeWindow,
    analyze_light,
    occupancy_payload,
)
from .detector import PersonDetector
from .mqtt_link import MqttLink
from .render import PAUSED_LINES, annotate, fit_scale, message_frame
from .stream import PreviewServer, Snapshot, SnapshotBox, new_token, preview_info

__all__ = ["Snapshot", "count_loop", "main", "run"]

# Işık (gece görüşü) bayrağı kişi sayısından daha uzun bir pencereye bakar: sınırdaki ışıkta titremesin.
LIGHT_WINDOW_S = 10.0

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

    def __init__(self, cfg: Config):
        import cv2

        self.cv2 = cv2
        self.cfg = cfg
        self.title = "AeroClass - kisi sayimi (cikmak icin q)"
        cv2.namedWindow(self.title, cv2.WINDOW_AUTOSIZE)

    @classmethod
    def scale_for(cls, w: int, h: int) -> float:
        return fit_scale(w, h, cls.MAX_W, cls.MAX_H)

    def _present(self, img) -> bool:
        cv2 = self.cv2
        cv2.imshow(self.title, img)
        key = cv2.waitKey(1) & 0xFF
        # Pencere X ile kapatıldıysa da çık (aksi halde bir sonraki karede yeniden açılır).
        closed = cv2.getWindowProperty(self.title, cv2.WND_PROP_VISIBLE) < 1
        return key != ord("q") and not closed

    def show(self, image, people, count: int | None, light: LightInfo | None, fps: float, state: str) -> bool:
        img = annotate(image, people, count, light, fps, state, self.cfg.roi, self.MAX_W, self.MAX_H, self.cfg.preview_blur_faces)
        return self._present(img)

    def show_paused(self, shape) -> bool:
        """Sayım duraklatıldığında görüntü yerine boş ekran ve açıklama gösterilir."""
        h, w = shape[:2]
        k = self.scale_for(w, h)
        return self._present(message_frame(round(w * k), round(h * k), PAUSED_LINES))

    def pump(self) -> bool:
        """Henüz kare yokken pencereyi canlı tutar."""
        key = self.cv2.waitKey(30) & 0xFF
        return key != ord("q")

    def close(self) -> None:
        self.cv2.destroyAllWindows()


def count_loop(cfg: Config, source: FrameSource, detector: PersonDetector, link: MqttLink | None,
               stop: threading.Event, on_result=None) -> None:  # fmt: skip
    """Sayım döngüsü: kareyi hedef hızda (varsayılan 4 kare/sn) işler ve kısa bir medyanla süzer.

    Süzülmüş sayı değiştiği anda yayımlanır (uygulamada ~1 sn içinde görünür). Değişmezse en geç `interval`
    saniyede bir yine yayımlanır; uygulama servisin canlı olduğunu böyle anlar.
    """
    window = TimeWindow(cfg.smoothing_s)
    light_window = TimeWindow(max(LIGHT_WINDOW_S, cfg.smoothing_s))
    rate = RateMeter()
    min_gap = 1.0 / cfg.target_fps
    last_seq = 0
    last_infer = 0.0
    last_publish = 0.0
    last_count: int | None = None
    state = ""
    was_paused = False
    doluluk = DolulukTracker()

    def report_doluluk(count: int | None) -> None:
        # Düğümlere sınıf durumu: ders / boş (30 sn kesintisiz 0 kişi) / bilinmiyor (görüntü yok, duraklatıldı).
        payload = doluluk.update(time.monotonic(), count, time.time())
        if payload and link:
            link.publish_doluluk(payload)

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
            light_window.clear()
            last_count = None
            report_doluluk(None)
            if on_result:
                on_result(Snapshot(state=state))
            continue
        if link is not None and link.paused:
            # Uygulamadan duraklatıldı: kare işlenmez, sayı yayımlanmaz. Kamera bağlantısı açık kalır ki
            # sürdürülünce sayım beklemeden başlasın; kamera durumu bildirilmeye devam eder.
            if not was_paused:
                window.clear()
                light_window.clear()
                last_count = None
                was_paused = True
            report_doluluk(None)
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
        sample = Sample(now, len(people), conf, light.low_light)
        window.add(sample)
        light_window.add(sample)
        rate.tick(now)

        count = window.median_count()
        # En az iki örnek: tek karelik ilk ölçüm yayımlanmaz. Sonra sayı değişince hemen, değişmezse
        # `interval` saniyede bir yayımlanır.
        ready = count is not None and len(window) >= 2
        if ready and (count != last_count or now - last_publish >= cfg.interval):
            last_publish = now
            last_count = count
            fps = rate.rate(now)
            low_light = light_window.low_light()  # Son 10 sn'nin çoğunluğu; tek kareye göre titremez
            payload = occupancy_payload(time.time(), count, window.mean_confidence(), fps, cfg.camera_id, low_light, cfg.capacity)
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
        if ready:
            report_doluluk(count)
        if on_result:
            on_result(Snapshot(people, count, light, rate.rate(now), state))


def start_preview(cfg: Config, source: FrameSource, box: SnapshotBox) -> tuple[PreviewServer | None, dict | None]:
    """Yerel ağ önizlemesini başlatır. Port doluysa servis önizlemesiz çalışmaya devam eder."""
    if not cfg.preview_port:
        return None, None
    token = cfg.preview_token or new_token()
    try:
        server = PreviewServer(source, box, cfg.roi, token, cfg.preview_port, cfg.preview_fps, cfg.preview_blur_faces).start()
    except OSError as e:
        log.error("Önizleme başlatılamadı (port %d: %s). Uygulamada canlı görüntü olmayacak; sayım etkilenmez.", cfg.preview_port, e)
        return None, None
    info = preview_info(cfg, server.port, token)
    if info:
        log.info(
            "Önizleme: %s (yalnızca yerel ağ; uygulamada Kişi sayımı › Canlı görüntü%s)",
            info["url"], ", yüzler bulanık" if cfg.preview_blur_faces else "",
        )  # fmt: skip
    return server, info


def start_recorder(cfg: Config):
    """Kayıt ve rapor servisi (SQLite). `.env` içinde RECORD_DB=0 ise kapalı. Hata olursa sayım etkilenmez."""
    from .recorder import RecorderService, record_db_path

    path = record_db_path()
    if not cfg.mqtt_enabled or path == "0":
        return None
    try:
        svc = RecorderService(cfg, path).start()
    except Exception as e:  # veritabanı açılamadı (izin, disk) — sayım sürmeli
        log.error("Kayıt servisi başlatılamadı (%s); kişi sayımı etkilenmez.", e)
        return None
    log.info("Kayıt servisi: ölçümler %s dosyasına yazılıyor, raporlar 5 dk'da bir yayımlanıyor", path)
    return svc


def run(cfg: Config, stop: threading.Event | None = None, detector: PersonDetector | None = None) -> None:
    stop = stop or threading.Event()
    detector = detector or PersonDetector(cfg.model, cfg.imgsz, cfg.confidence, cfg.device)
    detector.warmup()
    source = FrameSource(cfg.source, cfg.open_timeout_s, cfg.read_timeout_s).start()
    box = SnapshotBox()
    server, info = start_preview(cfg, source, box)
    link = MqttLink(cfg, preview=info).start() if cfg.mqtt_enabled else None
    recorder = start_recorder(cfg)

    log.info(
        "Kaynak: %s | model %s | hedef %.1f kare/sn | %.1f sn medyan | ROI: %s",
        source.label, cfg.model_label, cfg.target_fps, cfg.smoothing_s, f"{len(cfg.roi)} nokta" if cfg.roi else "tüm kare",
    )  # fmt: skip
    if link and link.doluluk_topic:
        log.info("Düğümlere sınıf durumu: %s (boş / ders / bilinmiyor)", link.doluluk_topic)

    try:
        if not cfg.show:
            count_loop(cfg, source, detector, link, stop, box.set)
        else:
            # Önizlemede sayım ayrı iş parçacığında çalışır; pencere ise kameranın her karesini gösterir
            # (~15 kare/sn). Böylece görüntü akıcı olur, sayım hızı ve işlemci yükü değişmez.
            # Kutular en son sayımdan gelir. Pencere ana iş parçacığında kalmalı.
            counter = threading.Thread(target=count_loop, args=(cfg, source, detector, link, stop, box.set), name="counter", daemon=True)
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
                    snap = box.get()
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
        if server:
            server.stop()
        if recorder:
            recorder.close()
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
