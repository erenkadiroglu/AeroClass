"""Görüntü kütüphanelerinden bağımsız sayım mantığı (birim testleri yalnızca bunu kullanır).

- İlgi bölgesi (ROI) ayrıştırma ve nokta-çokgen testi
- Zamana dayalı medyan penceresi
- Düşük ışık / kızılötesi (gece görüşü) tespiti
- MQTT mesaj gövdeleri
"""

from __future__ import annotations

import json
import statistics
from collections import deque
from collections.abc import Sequence
from dataclasses import dataclass
from urllib.parse import urlsplit, urlunsplit

import numpy as np

Point = tuple[float, float]
Box = tuple[float, float, float, float]

CONTRACT_VERSION = 1


# --------------------------------------------------------------------------- ROI


def parse_roi(text: str) -> list[Point]:
    """`"x1,y1;x2,y2;x3,y3"` biçimindeki normalize (0–1) noktaları ayrıştırır. Boş metin = tüm kare."""
    pts: list[Point] = []
    for pair in filter(None, (p.strip() for p in text.split(";"))):
        try:
            x, y = (float(v) for v in pair.split(","))
        except ValueError as e:
            raise ValueError(f"ROI noktası okunamadı: {pair!r} (beklenen biçim: x,y)") from e
        if not (0 <= x <= 1 and 0 <= y <= 1):
            raise ValueError(f"ROI noktası 0–1 aralığında olmalı: {pair!r}")
        pts.append((x, y))
    if pts and len(pts) < 3:
        raise ValueError("ROI en az 3 noktadan oluşmalı")
    return pts


def format_roi(points: Sequence[Point]) -> str:
    return ";".join(f"{x:.3f},{y:.3f}" for x, y in points)


def point_in_polygon(x: float, y: float, poly: Sequence[Point]) -> bool:
    """Işın atma yöntemi. Kenar üzerindeki noktalar içeride sayılır."""
    n = len(poly)
    inside = False
    for i in range(n):
        x1, y1 = poly[i]
        x2, y2 = poly[(i + 1) % n]
        # Kenar üzerinde mi?
        cross = (x - x1) * (y2 - y1) - (y - y1) * (x2 - x1)
        if abs(cross) < 1e-9 and min(x1, x2) - 1e-9 <= x <= max(x1, x2) + 1e-9 and min(y1, y2) - 1e-9 <= y <= max(y1, y2) + 1e-9:
            return True
        if (y1 > y) != (y2 > y):
            xi = x1 + (y - y1) * (x2 - x1) / (y2 - y1)
            if x < xi:
                inside = not inside
    return inside


def foot_point(box: Box) -> Point:
    """Kutunun alt-orta noktası: kişinin zemine bastığı yer. Koridordan geçenleri dışlamak için kullanılır."""
    x1, _y1, x2, y2 = box
    return (x1 + x2) / 2, y2


def filter_by_roi(detections: Sequence[tuple[Box, float]], roi: Sequence[Point], width: int, height: int) -> list[tuple[Box, float]]:
    if not roi:
        return list(detections)
    poly = [(x * width, y * height) for x, y in roi]
    return [d for d in detections if point_in_polygon(*foot_point(d[0]), poly)]


# --------------------------------------------------------------------------- Zaman penceresi


@dataclass(frozen=True)
class Sample:
    t: float
    count: int
    confidence: float | None  # Karede kimse yoksa None
    low_light: bool = False


class TimeWindow:
    """Son `seconds` saniyedeki örnekleri tutar.

    Kare sayısına değil zamana dayanır: işlem hızı değişse de filtre aynı süreyi kapsar.
    """

    def __init__(self, seconds: float):
        if seconds <= 0:
            raise ValueError("Pencere süresi pozitif olmalı")
        self.seconds = seconds
        self._items: deque[Sample] = deque()

    def add(self, sample: Sample) -> None:
        self._items.append(sample)
        self._trim(sample.t)

    def _trim(self, now: float) -> None:
        while self._items and now - self._items[0].t > self.seconds:
            self._items.popleft()

    def clear(self) -> None:
        self._items.clear()

    def __len__(self) -> int:
        return len(self._items)

    def median_count(self) -> int | None:
        if not self._items:
            return None
        # round(): çift sayıda örnekte medyan x.5 olabilir; Python bankacı yuvarlaması yapar (2.5 → 2).
        # Kişi sayısında bu kabul edilebilir ve kararlıdır.
        return round(statistics.median(s.count for s in self._items))

    def mean_confidence(self) -> float | None:
        vals = [s.confidence for s in self._items if s.confidence is not None]
        return statistics.fmean(vals) if vals else None

    def low_light(self) -> bool:
        """Penceredeki karelerin yarısından fazlası az ışıklıysa True.

        Tek kareye bakılmaz: sınırdaki ışıkta bayrak her mesajda açılıp kapanmasın.
        """
        if not self._items:
            return False
        return sum(s.low_light for s in self._items) * 2 > len(self._items)


class RateMeter:
    """İşlenen kare hızını (kare/sn) kayan pencereyle ölçer."""

    def __init__(self, seconds: float = 5.0):
        self.seconds = seconds
        self._ts: deque[float] = deque()

    def tick(self, now: float) -> None:
        self._ts.append(now)
        while self._ts and now - self._ts[0] > self.seconds:
            self._ts.popleft()

    def rate(self, now: float) -> float:
        while self._ts and now - self._ts[0] > self.seconds:
            self._ts.popleft()
        if len(self._ts) < 2:
            return 0.0
        span = self._ts[-1] - self._ts[0]
        return (len(self._ts) - 1) / span if span > 0 else 0.0


# --------------------------------------------------------------------------- Işık


@dataclass(frozen=True)
class LightInfo:
    brightness: float  # 0–255 ortalama parlaklık
    grayscale: bool  # Kızılötesi gece görüşü: renk kanalları neredeyse eşit
    low_light: bool


def analyze_light(frame: np.ndarray, dark_threshold: float = 45.0, gray_threshold: float = 4.0) -> LightInfo:
    """BGR karede ortalama parlaklığı ve kızılötesi (renksiz) modu tespit eder.

    Tapo C200 karanlıkta 850 nm kızılötesi moda geçer; görüntü siyah-beyaza döner ve model doğruluğu düşer.
    Kızılötesi karede renk bilgisi hiç yoktur: her pikselde B≈G≈R. Bu yüzden ortalamaya değil, en renkli
    piksellere (%99'luk dilim) bakılır. Ortalama kullanılsaydı beyaz duvarın kapladığı renkli bir sahne de
    "siyah-beyaz" sanılırdı; sahnede küçük de olsa renkli bir alan varsa kare renkli sayılır.
    """
    small = frame[::8, ::8].astype(np.int16)  # Hız için seyreltme
    if small.ndim == 2 or small.shape[2] == 1:
        brightness = float(small.mean())
        return LightInfo(round(brightness, 1), True, True)
    b, g, r = small[..., 0], small[..., 1], small[..., 2]
    brightness = float((0.114 * b + 0.587 * g + 0.299 * r).mean())
    chroma = (np.abs(b - g) + np.abs(g - r)) / 2  # Piksel başına renklilik
    grayscale = bool(np.percentile(chroma, 99) < gray_threshold)
    return LightInfo(round(brightness, 1), grayscale, grayscale or brightness < dark_threshold)


# --------------------------------------------------------------------------- Mesajlar

CAMERA_OK = "ok"
CAMERA_CONNECTING = "connecting"
CAMERA_NO_SIGNAL = "no_signal"


def occupancy_payload(
    ts: float, count: int, confidence: float | None, fps: float, source: str, low_light: bool, capacity: int | None = None
) -> dict:
    payload: dict = {"v": CONTRACT_VERSION, "ts": int(ts), "count": int(count)}
    if confidence is not None:
        payload["confidence"] = round(confidence, 2)
    payload["fps"] = round(fps, 1)
    payload["source"] = source
    payload["lowLight"] = bool(low_light)
    # Sınıf kapasitesi servisin ayarıdır (ROOM_CAPACITY); uygulama göstermez, "Kapasite aşıldı" uyarısında kullanır.
    if capacity:
        payload["capacity"] = int(capacity)
    return payload


def status_payload(
    online: bool,
    camera: str | None = None,
    fw: str | None = None,
    paused: bool | None = None,
    roi: bool | None = None,
    preview: dict | None = None,
) -> dict:
    """`status/vision` mesajı.

    `paused`: sayım uygulamadan duraklatıldı; `roi`: sayım alanı çizilmiş;
    `preview`: yerel ağ önizlemesinin adresi ve erişim anahtarı (`{"url": ..., "token": ...}`). Görüntünün kendisi
    broker'a hiç gitmez; uygulama görüntüyü bu adresten, yalnızca aynı yerel ağdayken doğrudan alır.
    """
    payload: dict = {"online": online}
    if fw:
        payload["fw"] = fw[:32]
    if camera:
        payload["camera"] = camera
    if online and paused is not None:
        payload["paused"] = paused
    if online and roi is not None:
        payload["roi"] = roi
    if online and preview:
        payload["preview"] = preview
    return payload


# --------------------------------------------------------------------------- Düğüm yazılımı için doluluk

DOLULUK_BOS = "bos"
DOLULUK_DERS = "ders"
DOLULUK_BILINMIYOR = "bilinmiyor"
# Sınıf ancak bu kadar saniye kesintisiz 0 kişi görülürse "boş" sayılır: oturan birini birkaç kare
# kaçırmak ya da kapıdan çıkıp giren biri ışıkları kapatma önerisini tetiklemesin.
DOLULUK_BOS_AFTER_S = 30.0
# Değişmese de en geç bu kadar saniyede bir yayımlanır (düğümler değeri 5 dk taze sayar).
DOLULUK_HEARTBEAT_S = 60.0
# Kişi sayısı değişince güncelleme, broker'ı yormamak için en sık bu aralıkla gönderilir.
DOLULUK_MIN_GAP_S = 10.0
# Mesajın bu servisten geldiğini gösterir. Düğümler bu alanı okumaz; servis başka bir yayıncıyı (ör. düğüm
# yazılımıyla gelen sınıf PC'si programı) bununla ayırt eder.
DOLULUK_KAYNAK = "kamera-servisi"
# Başka bir yayıncının mesajı bu kadar saniyeden yeniyse o program çalışıyor sayılır.
DOLULUK_FOREIGN_FRESH_S = 180.0


def doluluk_payload(ts: float, durum: str, count: int | None) -> dict:
    """`<sensör kökü>/sinif/doluluk` mesajı (düğüm yazılımının MQTT_SEMA biçimi).

    Düğümler yalnızca `durum` alanını okur; `kisi_sayisi` ve `oylar` bilgi amaçlıdır.
    """
    payload: dict = {"ts": int(ts), "durum": durum}
    if durum != DOLULUK_BILINMIYOR and count is not None:
        payload["oylar"] = {"kamera": "bos" if durum == DOLULUK_BOS else "dolu"}
        payload["kisi_sayisi"] = int(count)
    payload["kaynak"] = DOLULUK_KAYNAK
    return payload


def is_foreign_doluluk(raw: bytes | str, now_ts: float, fresh_s: float = DOLULUK_FOREIGN_FRESH_S) -> bool:
    """`sinif/doluluk` başlığına bu servis dışında, şu an çalışan bir program mı yazıyor?

    Bu servisin kendi mesajı, bozuk mesaj ve eski (ör. kapanmış bir programdan kalan retained) mesaj sayılmaz.
    """
    try:
        data = json.loads(raw)
    except (ValueError, TypeError):
        return False
    if not isinstance(data, dict) or data.get("kaynak") == DOLULUK_KAYNAK:
        return False
    ts = data.get("ts")
    if isinstance(ts, bool) or not isinstance(ts, (int, float)):
        return False
    return abs(now_ts - ts) <= fresh_s


class DolulukTracker:
    """Kişi sayısından sınıf durumunu (boş / ders / bilinmiyor) çıkarır ve ne zaman yayımlanacağına karar verir.

    `update` her döngüde çağrılır; yayımlanması gereken bir mesaj varsa onu, yoksa None döndürür.
    `count=None`: kamera görüntü vermiyor ya da sayım duraklatıldı (durum "bilinmiyor").
    """

    def __init__(
        self,
        bos_after_s: float = DOLULUK_BOS_AFTER_S,
        heartbeat_s: float = DOLULUK_HEARTBEAT_S,
        min_gap_s: float = DOLULUK_MIN_GAP_S,
    ):
        self.bos_after_s = bos_after_s
        self.heartbeat_s = heartbeat_s
        self.min_gap_s = min_gap_s
        self._zero_since: float | None = None
        self._durum: str | None = None
        self._last_publish: float | None = None
        self._published: tuple[str, int | None] | None = None

    @property
    def durum(self) -> str | None:
        return self._durum

    def update(self, now: float, count: int | None, wall_ts: float) -> dict | None:
        if count is None:
            self._zero_since = None
            durum: str | None = DOLULUK_BILINMIYOR
        elif count > 0:
            self._zero_since = None
            durum = DOLULUK_DERS
        else:
            if self._zero_since is None:
                self._zero_since = now
            if now - self._zero_since >= self.bos_after_s:
                durum = DOLULUK_BOS
            elif self._durum in (DOLULUK_DERS, DOLULUK_BOS):
                durum = self._durum  # Henüz kararsız: önceki durum sürer (kişi sayısı 0 olarak gider).
            else:
                durum = None  # Açılışta / kameradan sonra ilk 30 sn: karar verilene kadar yayın yok.
        if durum is None:
            return None
        self._durum = durum

        current = (durum, count if durum != DOLULUK_BILINMIYOR else None)
        last = self._last_publish
        due = (
            self._published is None
            or current[0] != self._published[0]
            or now - last >= self.heartbeat_s
            or (current[1] != self._published[1] and now - last >= self.min_gap_s)
        )
        if not due:
            return None
        self._last_publish = now
        self._published = current
        return doluluk_payload(wall_ts, durum, current[1])


def parse_vision_command(raw: bytes | str) -> bool | None:
    """Uygulamadan gelen `cmd/vision` komutu: `{"v":1,"paused":true}`.

    Duraklatma durumunu döndürür; biçim hatalıysa None (komut yok sayılır, servis olduğu gibi devam eder).
    """
    try:
        data = json.loads(raw)
    except (ValueError, TypeError):
        return None
    if not isinstance(data, dict):
        return None
    paused = data.get("paused")
    return paused if isinstance(paused, bool) else None


# --------------------------------------------------------------------------- Yardımcılar


def mask_url(url: str) -> str:
    """Günlüklerde RTSP şifresini gizler: rtsp://kullanici:***@192.168.1.50:554/stream1"""
    try:
        parts = urlsplit(url)
    except ValueError:
        return url
    if not parts.password:
        return url
    host = parts.hostname or ""
    if parts.port:
        host = f"{host}:{parts.port}"
    netloc = f"{parts.username}:***@{host}"
    return urlunsplit((parts.scheme, netloc, parts.path, parts.query, parts.fragment))
