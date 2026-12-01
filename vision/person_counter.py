"""
AeroClass kişi sayım servisi.

Tapo C200 kameranın RTSP görüntü akışını okur, YOLO ile karedeki kişileri sayar ve sonucu
MQTT veri sözleşmesine göre yayımlar:

    <önek>/<sınıf>/occupancy       {"v":1,"ts":...,"count":17,"confidence":0.82,"fps":9.6,"source":"tapo-c200"}
    <önek>/<sınıf>/status/vision   {"online":true,...}  (retained, LWT)

Gizlilik: Görüntüler diske yazılmaz ve hiçbir yere gönderilmez; yalnızca kişi sayısı iletilir.

Kullanım:
    python -m venv .venv && source .venv/bin/activate     (Windows: .venv\\Scripts\\activate)
    pip install -r requirements.txt
    cp .env.example .env   # ayarları düzenleyin
    python person_counter.py
    python person_counter.py --source video.mp4 --show   # kamera olmadan bir video ile deneme
"""

from __future__ import annotations

import argparse
import json
import logging
import os
import signal
import statistics
import threading
import time
from collections import deque
from dataclasses import dataclass

import cv2
import numpy as np
import paho.mqtt.client as mqtt
from dotenv import load_dotenv
from ultralytics import YOLO

PERSON_CLASS = 0
log = logging.getLogger("aeroclass.vision")


@dataclass
class Config:
    source: str
    mqtt_host: str
    mqtt_port: int
    mqtt_user: str
    mqtt_pass: str
    prefix: str
    room: str
    model: str
    confidence: float
    interval: float
    smoothing: int
    roi: list[tuple[float, float]]
    show: bool

    @property
    def base(self) -> str:
        return f"{self.prefix.rstrip('/')}/{self.room}"


def parse_roi(text: str) -> list[tuple[float, float]]:
    pts: list[tuple[float, float]] = []
    for pair in filter(None, (p.strip() for p in text.split(";"))):
        x, y = (float(v) for v in pair.split(","))
        pts.append((x, y))
    if pts and len(pts) < 3:
        raise ValueError("ROI en az 3 noktadan oluşmalı")
    return pts


def load_config() -> Config:
    load_dotenv()
    ap = argparse.ArgumentParser(description="AeroClass kişi sayım servisi")
    ap.add_argument("--source", default=os.getenv("RTSP_URL", ""), help="RTSP adresi, video dosyası veya kamera indeksi (0)")
    ap.add_argument("--show", action="store_true", default=os.getenv("SHOW_PREVIEW", "0") == "1", help="Önizleme penceresi")
    args = ap.parse_args()
    if not args.source:
        ap.error("Görüntü kaynağı yok: .env içinde RTSP_URL tanımlayın ya da --source verin")
    return Config(
        source=args.source,
        mqtt_host=os.getenv("MQTT_HOST", "localhost"),
        mqtt_port=int(os.getenv("MQTT_PORT", "1883")),
        mqtt_user=os.getenv("MQTT_USER", ""),
        mqtt_pass=os.getenv("MQTT_PASS", ""),
        prefix=os.getenv("MQTT_PREFIX", "aeroclass"),
        room=os.getenv("ROOM_ID", "sinif-101"),
        model=os.getenv("MODEL", "yolo11n.pt"),
        confidence=float(os.getenv("CONFIDENCE", "0.40")),
        interval=float(os.getenv("PUBLISH_INTERVAL", "2.0")),
        smoothing=max(1, int(os.getenv("SMOOTHING_WINDOW", "5"))),
        roi=parse_roi(os.getenv("ROI", "")),
        show=args.show,
    )


class LatestFrame:
    """RTSP akışını ayrı bir iş parçacığında okur ve yalnızca en son kareyi tutar.

    Model kareleri kameradan yavaş işlese bile gecikme birikmez; bağlantı koparsa yeniden bağlanır.
    """

    def __init__(self, source: str):
        self.source = int(source) if source.isdigit() else source
        self.is_file = isinstance(self.source, str) and not self.source.lower().startswith(("rtsp://", "http://", "https://"))
        self._frame: np.ndarray | None = None
        self._lock = threading.Lock()
        self._stop = threading.Event()
        self._thread = threading.Thread(target=self._run, daemon=True)
        self.connected = False

    def start(self) -> LatestFrame:
        os.environ.setdefault("OPENCV_FFMPEG_CAPTURE_OPTIONS", "rtsp_transport;tcp")
        self._thread.start()
        return self

    def _run(self) -> None:
        while not self._stop.is_set():
            cap = cv2.VideoCapture(self.source, cv2.CAP_FFMPEG if isinstance(self.source, str) else cv2.CAP_ANY)
            if not cap.isOpened():
                self.connected = False
                log.warning("Görüntü kaynağı açılamadı, 3 sn sonra tekrar denenecek")
                time.sleep(3)
                continue
            log.info("Görüntü akışı açıldı")
            self.connected = True
            delay = 1 / (cap.get(cv2.CAP_PROP_FPS) or 25) if self.is_file else 0
            while not self._stop.is_set():
                ok, frame = cap.read()
                if not ok:
                    if self.is_file:
                        cap.set(cv2.CAP_PROP_POS_FRAMES, 0)  # video dosyası başa sarılır
                        continue
                    log.warning("Kare okunamadı, yeniden bağlanılıyor")
                    break
                with self._lock:
                    self._frame = frame
                if delay:
                    time.sleep(delay)
            self.connected = False
            cap.release()

    def get(self) -> np.ndarray | None:
        with self._lock:
            return None if self._frame is None else self._frame.copy()

    def stop(self) -> None:
        self._stop.set()


def make_mqtt(cfg: Config) -> mqtt.Client:
    client = mqtt.Client(mqtt.CallbackAPIVersion.VERSION2, client_id=f"aeroclass-vision-{os.getpid()}")
    if cfg.mqtt_user:
        client.username_pw_set(cfg.mqtt_user, cfg.mqtt_pass)
    status_topic = f"{cfg.base}/status/vision"
    client.will_set(status_topic, json.dumps({"online": False}), qos=1, retain=True)

    def on_connect(c: mqtt.Client, _userdata, _flags, reason, _props):
        if reason.is_failure:
            log.error("MQTT bağlantısı reddedildi: %s", reason)
            return
        log.info("MQTT bağlı: %s:%s", cfg.mqtt_host, cfg.mqtt_port)
        c.publish(status_topic, json.dumps({"online": True, "fw": f"{os.path.basename(cfg.model)}"}), qos=1, retain=True)

    client.on_connect = on_connect
    client.reconnect_delay_set(min_delay=1, max_delay=10)
    client.connect_async(cfg.mqtt_host, cfg.mqtt_port, keepalive=30)
    client.loop_start()
    return client


def inside(poly_px: np.ndarray | None, x: float, y: float) -> bool:
    return poly_px is None or cv2.pointPolygonTest(poly_px, (x, y), False) >= 0


def main() -> None:
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s", datefmt="%H:%M:%S")
    cfg = load_config()
    log.info("Model yükleniyor: %s (ilk çalıştırmada indirilir)", cfg.model)
    model = YOLO(cfg.model)
    frames = LatestFrame(cfg.source).start()
    client = make_mqtt(cfg)
    occupancy_topic = f"{cfg.base}/occupancy"

    stop = threading.Event()
    signal.signal(signal.SIGINT, lambda *_: stop.set())
    signal.signal(signal.SIGTERM, lambda *_: stop.set())

    counts: deque[int] = deque(maxlen=cfg.smoothing)
    confidences: deque[float] = deque(maxlen=cfg.smoothing)
    processed = 0
    window_start = time.monotonic()
    last_publish = 0.0
    fps = 0.0

    while not stop.is_set():
        frame = frames.get()
        if frame is None:
            time.sleep(0.1)
            continue

        h, w = frame.shape[:2]
        poly = np.array([[x * w, y * h] for x, y in cfg.roi], dtype=np.float32) if cfg.roi else None

        result = model.predict(frame, classes=[PERSON_CLASS], conf=cfg.confidence, verbose=False)[0]
        people = []
        for box, conf in zip(result.boxes.xyxy.tolist(), result.boxes.conf.tolist(), strict=True):
            x1, y1, x2, y2 = box
            # Kişinin ayak noktası bölge içindeyse sayılır (koridordan geçenler dışarıda kalır).
            if inside(poly, (x1 + x2) / 2, y2):
                people.append((box, conf))

        counts.append(len(people))
        if people:
            confidences.append(sum(c for _, c in people) / len(people))

        processed += 1
        elapsed = time.monotonic() - window_start
        if elapsed >= 2:
            fps = processed / elapsed
            processed = 0
            window_start = time.monotonic()

        now = time.time()
        if now - last_publish >= cfg.interval:
            last_publish = now
            # Medyan, tek karelik yanlış tespitleri ve kısa süreli kapanmaları bastırır.
            count = round(statistics.median(counts))
            payload = {
                "v": 1,
                "ts": int(now),
                "count": count,
                "confidence": round(statistics.fmean(confidences), 2) if confidences else 0.0,
                "fps": round(fps, 1),
                "source": "tapo-c200",
            }
            client.publish(occupancy_topic, json.dumps(payload), qos=0)
            log.info("Kişi sayısı: %d (güven %.2f, %.1f kare/sn)", count, payload["confidence"], fps)

        if cfg.show:
            for (x1, y1, x2, y2), conf in people:
                cv2.rectangle(frame, (int(x1), int(y1)), (int(x2), int(y2)), (120, 220, 170), 2)
                cv2.putText(frame, f"{conf:.2f}", (int(x1), int(y1) - 6), cv2.FONT_HERSHEY_SIMPLEX, 0.5, (120, 220, 170), 1)
            if poly is not None:
                cv2.polylines(frame, [poly.astype(np.int32)], True, (230, 200, 110), 2)
            cv2.putText(frame, f"Kisi: {len(people)}", (12, 32), cv2.FONT_HERSHEY_SIMPLEX, 1.0, (255, 255, 255), 2)
            cv2.imshow("AeroClass - kisi sayimi", frame)
            if cv2.waitKey(1) & 0xFF == ord("q"):
                break

    log.info("Kapatılıyor")
    client.publish(f"{cfg.base}/status/vision", json.dumps({"online": False}), qos=1, retain=True).wait_for_publish(2)
    client.loop_stop()
    client.disconnect()
    frames.stop()
    if cfg.show:
        cv2.destroyAllWindows()


if __name__ == "__main__":
    main()
