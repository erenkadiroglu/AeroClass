"""YOLO kişi dedektörü. Servis ve değerlendirme aracı aynı sınıfı kullanır; sonuçlar birebir aynı olur."""

from __future__ import annotations

import logging
import time

import numpy as np

from .counting import Box, Point, filter_by_roi

log = logging.getLogger("aeroclass.vision.detector")

PERSON_CLASS = 0  # COCO "person"


class PersonDetector:
    def __init__(self, model: str, imgsz: int = 640, confidence: float = 0.40, device: str = ""):
        from ultralytics import YOLO  # Ağır içe aktarma: yalnızca gerektiğinde

        log.info("Model yükleniyor: %s (imgsz=%d; ilk çalıştırmada indirilir)", model, imgsz)
        self.model = YOLO(model)
        self.imgsz = imgsz
        self.confidence = confidence
        self.device = device or None
        self.last_ms = 0.0

    def detect(self, image: np.ndarray, roi: list[Point] | None = None) -> list[tuple[Box, float]]:
        t0 = time.perf_counter()
        result = self.model.predict(
            image,
            classes=[PERSON_CLASS],
            conf=self.confidence,
            imgsz=self.imgsz,
            device=self.device,
            verbose=False,
        )[0]
        self.last_ms = (time.perf_counter() - t0) * 1000
        boxes = result.boxes
        dets: list[tuple[Box, float]] = [
            (tuple(b), float(c))  # type: ignore[misc]
            for b, c in zip(boxes.xyxy.tolist(), boxes.conf.tolist(), strict=True)
        ]
        h, w = image.shape[:2]
        # Kişinin ayak noktası bölge içindeyse sayılır (koridordan geçenler dışarıda kalır).
        return filter_by_roi(dets, roi or [], w, h)

    def warmup(self) -> None:
        self.detect(np.zeros((360, 640, 3), dtype=np.uint8))
