"""Ayarlar: önce komut satırı, sonra `.env` / ortam değişkenleri, sonra varsayılanlar."""

from __future__ import annotations

import argparse
import logging
import os
from dataclasses import dataclass, field

from dotenv import load_dotenv

from .counting import Point, parse_roi

log = logging.getLogger("aeroclass.vision.config")


@dataclass
class Config:
    source: str
    mqtt_host: str = "localhost"
    mqtt_port: int = 1883
    mqtt_user: str = ""
    mqtt_pass: str = ""
    mqtt_tls: bool = False
    mqtt_ca_file: str = ""  # "" = işletim sisteminin güvenilir sertifikaları
    prefix: str = "aeroclass"
    room: str = "sinif-101"
    # Düğüm yazılımının başlık kökü; kişi sayısı düğümlere `<kök>/sinif/doluluk` olarak da gider. "" = gönderilmez.
    sensor_root: str = "aeroforge/aeroclass/d101"
    camera_id: str = "tapo-c200"
    # Sınıf kapasitesi (kişi). Her kişi sayısı mesajıyla gönderilir; uygulamalarda ayarlanmaz. 0 = gönderilmez.
    capacity: int = 30
    model: str = "yolo11s.pt"
    imgsz: int = 960
    device: str = ""  # "" = otomatik (CPU / CUDA), "cpu", "0" …
    confidence: float = 0.40
    target_fps: float = 4.0
    # Sayı değişince hemen yayımlanır; değişmezse en geç bu kadar saniyede bir ("hâlâ buradayım").
    interval: float = 5.0
    # Kısa süreli titremeyi (bir karede görünmeyen kişi) süzmek için son kaç saniyenin medyanı alınır.
    smoothing_s: float = 1.5
    stale_after_s: float = 5.0
    open_timeout_s: float = 8.0
    read_timeout_s: float = 5.0
    roi: list[Point] = field(default_factory=list)
    show: bool = False
    mqtt_enabled: bool = True
    # Yerel ağ önizlemesi (uygulamadaki canlı görüntü). 0 = kapalı.
    preview_port: int = 8090
    preview_token: str = ""
    preview_url: str = ""  # "" = bilgisayarın yerel IP'si otomatik bulunur
    preview_fps: float = 10.0
    preview_blur_faces: bool = False

    @property
    def base(self) -> str:
        return f"{self.prefix.rstrip('/')}/{self.room}"

    @property
    def model_label(self) -> str:
        name = os.path.basename(self.model.rstrip("/\\"))
        for ext in (".pt", ".onnx", "_openvino_model"):
            name = name.removesuffix(ext)
        return f"{name}-{self.imgsz}"


def _env(name: str, default: str) -> str:
    value = os.getenv(name)
    return default if value is None or value.strip() == "" else value.strip()


def _float(name: str, default: float, minimum: float | None = None) -> float:
    raw = _env(name, str(default))
    try:
        value = float(raw)
    except ValueError as e:
        raise SystemExit(f"{name} sayı olmalı, okunan değer: {raw!r}") from e
    if minimum is not None and value < minimum:
        raise SystemExit(f"{name} en az {minimum} olmalı, okunan değer: {value}")
    return value


def _capacity() -> int:
    """`ROOM_CAPACITY`: sınıfın kişi kapasitesi (1–500). 0 = gönderilmez."""
    value = _float("ROOM_CAPACITY", 30, 0)
    if value != int(value) or value > 500:
        raise SystemExit(f"ROOM_CAPACITY 0–500 arasında tamsayı olmalı, okunan değer: {value:g}")
    return int(value)


def normalize_sensor_root(raw: str) -> str:
    """`aeroforge/aeroclass/d101/#` ya da sonda `/` yazılsa da kökü düzeltir. `0` / `-` = doluluk yayını kapalı."""
    root = raw.strip()
    if root in ("0", "-"):
        return ""
    root = root.removesuffix("#").rstrip("/")
    if "+" in root or "#" in root:
        raise SystemExit(f"SENSOR_ROOT joker karakter (+ #) içeremez, okunan değer: {raw!r}")
    return root


def _mqtt_settings() -> dict:
    """MQTT ayarları (`.env`). Servis ve `tools.check_mqtt` aynı okumayı kullanır."""
    port = int(_float("MQTT_PORT", 1883, 1))
    raw_tls = _env("MQTT_TLS", "auto").lower()
    if raw_tls not in ("auto", "0", "1"):
        raise SystemExit(f"MQTT_TLS 0, 1 veya auto olmalı, okunan değer: {raw_tls!r}")
    # auto: 8883 şifreli MQTT'nin standart portudur (EMQX Cloud yalnızca bunu kabul eder).
    tls = port == 8883 if raw_tls == "auto" else raw_tls == "1"
    ca_file = _env("MQTT_CA_FILE", "")
    if ca_file and not os.path.isfile(ca_file):
        raise SystemExit(f"MQTT_CA_FILE bulunamadı: {ca_file} (dosya yolunu kontrol edin)")
    return {
        "mqtt_host": _env("MQTT_HOST", "localhost"),
        "mqtt_port": port,
        "mqtt_user": _env("MQTT_USER", ""),
        "mqtt_pass": _env("MQTT_PASS", ""),
        "mqtt_tls": tls,
        "mqtt_ca_file": ca_file,
        "prefix": _env("MQTT_PREFIX", "aeroclass"),
        "room": _env("ROOM_ID", "sinif-101"),
        "sensor_root": normalize_sensor_root(_env("SENSOR_ROOT", "aeroforge/aeroclass/d101")),
    }


def load_mqtt_config() -> Config:
    """Yalnızca MQTT ayarlarını okur (görüntü kaynağı gerekmez)."""
    load_dotenv()
    return Config(source="-", **_mqtt_settings())


def load_config(argv: list[str] | None = None) -> Config:
    load_dotenv()
    ap = argparse.ArgumentParser(description="AeroClass kişi sayım servisi")
    ap.add_argument("--source", default=_env("RTSP_URL", ""), help="RTSP adresi, video dosyası veya kamera indeksi (0)")
    ap.add_argument("--show", action="store_true", default=_env("SHOW_PREVIEW", "0") == "1", help="Önizleme penceresi (kurulum için)")
    ap.add_argument("--no-mqtt", action="store_true", help="MQTT'ye bağlanma; sayıları yalnızca günlüğe yaz (deneme için)")
    ap.add_argument("--model", default=_env("MODEL", "yolo11s.pt"))
    ap.add_argument("--imgsz", type=int, default=int(_float("IMGSZ", 960, 160)))
    args = ap.parse_args(argv)
    if not args.source:
        ap.error("Görüntü kaynağı yok: .env içinde RTSP_URL tanımlayın ya da --source verin")

    if os.getenv("SMOOTHING_WINDOW") and not os.getenv("SMOOTHING_SECONDS"):
        log.warning("SMOOTHING_WINDOW artık kullanılmıyor; yerine SMOOTHING_SECONDS (varsayılan 1.5) kullanın")
    smoothing_s = _float("SMOOTHING_SECONDS", 1.5, 0.3)
    if smoothing_s > 5:
        log.warning(
            "SMOOTHING_SECONDS=%s: kişi sayısı uygulamada ~%.0f sn gecikmeyle değişir. Anlık güncelleme için 1.5 önerilir.",
            f"{smoothing_s:g}", smoothing_s / 2,
        )  # fmt: skip
    preview_port = int(_float("PREVIEW_PORT", 8090, 0))
    if preview_port > 65535:
        raise SystemExit(f"PREVIEW_PORT 0–65535 arasında olmalı, okunan değer: {preview_port}")

    try:
        roi = parse_roi(_env("ROI", ""))
    except ValueError as e:
        raise SystemExit(f"ROI hatalı: {e}") from e

    return Config(
        source=args.source,
        **_mqtt_settings(),
        camera_id=_env("CAMERA_ID", "tapo-c200"),
        capacity=_capacity(),
        model=args.model,
        imgsz=args.imgsz,
        device=_env("DEVICE", ""),
        confidence=_float("CONFIDENCE", 0.40, 0.01),
        target_fps=_float("TARGET_FPS", 4.0, 0.1),
        interval=_float("PUBLISH_INTERVAL", 5.0, 0.5),
        smoothing_s=smoothing_s,
        stale_after_s=_float("STALE_AFTER", 5.0, 1.0),
        open_timeout_s=_float("OPEN_TIMEOUT", 8.0, 1.0),
        read_timeout_s=_float("READ_TIMEOUT", 5.0, 1.0),
        roi=roi,
        show=args.show,
        mqtt_enabled=not args.no_mqtt,
        preview_port=preview_port,
        preview_token=_env("PREVIEW_TOKEN", ""),
        preview_url=_env("PREVIEW_URL", "").rstrip("/"),
        preview_fps=_float("PREVIEW_FPS", 10.0, 1.0),
        preview_blur_faces=_env("PREVIEW_BLUR_FACES", "0") == "1",
    )
