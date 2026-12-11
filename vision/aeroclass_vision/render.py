"""Önizleme görüntüsünün çizimi: kişi kutuları, sayım alanı (ROI) ve bilgi kutusu.

Bilgisayardaki önizleme penceresi (`--show`) ve uygulamadaki canlı görüntü (yerel ağ akışı) aynı çizimi kullanır.
Kareler yalnızca bellekte işlenir; diske yazılmaz.
"""

from __future__ import annotations

from collections.abc import Sequence

import cv2
import numpy as np

from .counting import Box, LightInfo, Point

GREEN = (120, 220, 170)
ROI_COLOR = (110, 200, 230)
FONT = cv2.FONT_HERSHEY_SIMPLEX

# Yüz bulanıklaştırma: kişi kutusunun üst kısmı baş bölgesi kabul edilir. Ayrı bir yüz modeli gerekmez;
# oturan ya da ayakta duran kişide baş, kutunun üst ~%28'indedir.
HEAD_FRACTION = 0.28


def fit_scale(w: int, h: int, max_w: int, max_h: int) -> float:
    """Görüntüyü oranı korunarak en fazla max_w×max_h'ye sığdıran ölçek (büyütmez)."""
    return min(1.0, max_w / w, max_h / h)


def blur_heads(img: np.ndarray, boxes: Sequence[Box]) -> None:
    """Kişi kutularının baş bölgesini yerinde, güçlü biçimde bulanıklaştırır."""
    h, w = img.shape[:2]
    for x1, y1, x2, y2 in boxes:
        bw, bh = x2 - x1, y2 - y1
        if bw <= 2 or bh <= 2:
            continue
        hx1, hx2 = int(max(0, x1 + bw * 0.1)), int(min(w, x2 - bw * 0.1))
        hy1, hy2 = int(max(0, y1 - bh * 0.03)), int(min(h, y1 + bh * HEAD_FRACTION))
        if hx2 - hx1 < 2 or hy2 - hy1 < 2:
            continue
        region = img[hy1:hy2, hx1:hx2]
        k = max(15, (min(region.shape[:2]) // 2) | 1)  # tek sayı olmalı
        img[hy1:hy2, hx1:hx2] = cv2.GaussianBlur(region, (k, k), 0)


def annotate(
    image: np.ndarray,
    people: Sequence[tuple[Box, float]],
    count: int | None,
    light: LightInfo | None,
    fps: float,
    state: str,
    roi: Sequence[Point],
    max_w: int,
    max_h: int,
    blur_faces: bool = False,
    text_scale: float | None = None,
    minimal: bool = False,
) -> np.ndarray:
    """Kareyi küçültür ve üstüne tespitleri çizer. Kaynak kare değiştirilmez.

    `text_scale`: yazı boyutu. Telefonda küçük gösterilen akış için büyük verilir; boşsa genişliğe göre seçilir.
    `minimal`: uygulamadaki canlı görüntü için ayrıntılı bilgi kutusu yerine sağ altta küçük, yarı saydam bir
    etiket ("12 kisi · 4.0 fps"). Bilgisayardaki önizleme penceresi ayrıntılı kutuyu kullanır.
    """
    h, w = image.shape[:2]
    k = fit_scale(w, h, max_w, max_h)
    img = cv2.resize(image, (round(w * k), round(h * k)), interpolation=cv2.INTER_AREA) if k < 1 else image.copy()
    h, w = img.shape[:2]

    scale = text_scale if text_scale is not None else (0.6 if w >= 900 else 0.45)
    boxes = [tuple(int(v * k) for v in box) for box, _ in people]
    if blur_faces:
        blur_heads(img, boxes)
    for (x1, y1, x2, y2), (_, conf) in zip(boxes, people, strict=True):
        cv2.rectangle(img, (x1, y1), (x2, y2), GREEN, 2)
        cv2.circle(img, ((x1 + x2) // 2, y2), 4, GREEN, -1)  # sayım noktası (ayak)
        if not minimal:
            cv2.putText(img, f"{conf:.2f}", (x1, max(14, y1 - 6)), FONT, scale * 0.8, GREEN, 1 if scale < 0.8 else 2)
    if roi:
        poly = np.array([[x * w, y * h] for x, y in roi], dtype=np.int32)
        cv2.polylines(img, [poly], True, ROI_COLOR, 2)

    if minimal:
        shown = len(people) if count is None else count
        tag = f"{shown} kisi  {fps:.1f} fps"
        if light and light.grayscale:
            tag += "  IR"
        elif light and light.low_light:
            tag += "  az isik"
        _pill(img, tag, scale=scale * 0.6)
        return img

    lines = [
        f"Bu karede: {len(people)} kisi   Yayinlanan: {'-' if count is None else count}",
        f"{fps:.1f} kare/sn   kamera: {state}",
    ]
    if light:
        mode = "  KIZILOTESI" if light.grayscale else ("  AZ ISIK" if light.low_light else "")
        lines.append(f"isik {light.brightness:.0f}/255{mode}")
    _text_box(img, lines, scale=scale)
    return img


def _text_box(img: np.ndarray, lines: list[str], scale: float) -> None:
    """Yazılar sağ altta, yarı saydam koyu bir kutunun içinde: Tapo'nun sol üstteki tarih damgası ve sol alttaki
    logosuyla çakışmaz."""
    h, w = img.shape[:2]
    thick, step = (1 if scale < 0.8 else 2), round(40 * scale)
    box_w = max(cv2.getTextSize(t, FONT, scale, thick)[0][0] for t in lines) + 20
    box_h = step * len(lines) + 12
    top, left = max(0, h - box_h - 10), max(0, w - box_w - 10)
    overlay = img.copy()
    cv2.rectangle(overlay, (left, top), (w - 10, h - 10), (0, 0, 0), -1)
    cv2.addWeighted(overlay, 0.55, img, 0.45, 0, img)
    for i, text in enumerate(lines):
        cv2.putText(img, text, (left + 10, top + step + i * step), FONT, scale, (255, 255, 255), thick, cv2.LINE_AA)


def _pill(img: np.ndarray, text: str, scale: float) -> None:
    """Sağ altta tek satırlık, yarı saydam küçük etiket. Görüntünün en fazla ~%5'ini kaplar."""
    h, w = img.shape[:2]
    thick = 1 if scale < 0.9 else 2
    (tw, th), base = cv2.getTextSize(text, FONT, scale, thick)
    pad_x, pad_y, margin = round(10 * scale) + 4, round(6 * scale) + 3, 8
    x2, y2 = w - margin, h - margin
    x1, y1 = max(0, x2 - tw - 2 * pad_x), max(0, y2 - th - base - 2 * pad_y)
    overlay = img.copy()
    cv2.rectangle(overlay, (x1, y1), (x2, y2), (0, 0, 0), -1)
    cv2.addWeighted(overlay, 0.4, img, 0.6, 0, img)
    cv2.putText(img, text, (x1 + pad_x, y2 - pad_y - base), FONT, scale, (255, 255, 255), thick, cv2.LINE_AA)


def message_frame(width: int, height: int, lines: Sequence[str]) -> np.ndarray:
    """Görüntü yerine gösterilen siyah ekran ve ortalanmış açıklama (duraklatıldı, görüntü yok…)."""
    img = np.zeros((height, width, 3), dtype=np.uint8)
    base = min(1.0, width / 1280)
    for i, text in enumerate(lines):
        size = (1.0 if i == 0 else 0.7) * max(base, 0.5)
        thick = 2 if i == 0 else 1
        (tw, _), _ = cv2.getTextSize(text, FONT, size, thick)
        y = height // 2 - 30 + round(i * 40 * max(base, 0.6))
        cv2.putText(img, text, ((width - tw) // 2, y), FONT, size, (230, 230, 230), thick, cv2.LINE_AA)
    return img


PAUSED_LINES = ("SAYIM DURAKLATILDI", "AeroClass uygulamasindan durduruldu.", "Goruntu islenmiyor.")
NO_SIGNAL_LINES = ("KAMERA GORUNTUSU YOK", "Kameranin fisini ve Wi-Fi baglantisini kontrol edin.")
