"""Yerel ağ önizlemesi: uygulamadaki canlı kamera görüntüsü.

Sayım servisi, kameranın görüntüsünü kişi kutuları ve sayım alanıyla birlikte **yalnızca yerel ağda** bir MJPEG
akışı olarak sunar. Görüntü broker'a (EMQX Cloud) ya da başka bir sunucuya hiç gitmez; telefon görüntüyü bu
bilgisayardan doğrudan alır. Bu yüzden telefon sınıftaki bilgisayarla aynı Wi-Fi ağında olmalıdır.

- Erişim anahtarı (token) olmadan görüntü verilmez. Anahtar her açılışta rastgele üretilir (ya da `.env`'deki
  `PREVIEW_TOKEN`) ve uygulamaya şifreli MQTT bağlantısı üzerinden, `status/vision` mesajında bildirilir.
- Kareler yalnızca biri izlerken üretilir; kimse izlemiyorsa ek işlemci yükü yoktur.
- Hiçbir kare diske yazılmaz.
- Sayım uygulamadan duraklatıldıysa görüntü de verilmez (duraklatma = kamera kapalı).

Adresler:
    /view?token=…          Uygulamanın açtığı sayfa (tam ekran görüntü, kopunca kendiliğinden yeniden bağlanır)
    /stream.mjpg?token=…   MJPEG akışı
    /snapshot.jpg?token=…  Tek kare
"""

from __future__ import annotations

import hmac
import html
import logging
import secrets
import socket
import threading
import time
from collections.abc import Callable
from dataclasses import dataclass, field
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, quote, urlsplit

import cv2

from .counting import CAMERA_CONNECTING, CAMERA_OK, LightInfo
from .render import NO_SIGNAL_LINES, PAUSED_LINES, annotate, message_frame

log = logging.getLogger("aeroclass.vision.stream")

MAX_W, MAX_H = 960, 540
JPEG_QUALITY = 70
MAX_CLIENTS = 3
# Akış telefonda ~3 kat küçük gösterilir; yazılar okunabilsin diye bilgisayar penceresindekinden büyük.
# Uygulamada yalnızca sağ altta küçük bir etiket çizilir (görüntüyü kapatmasın), ayrıntılar uygulamanın kendisinde.
TEXT_SCALE = 1.0
BOUNDARY = "aeroclassframe"


@dataclass
class Snapshot:
    """Sayım döngüsünün son sonucu; önizlemeler bunu kameranın kendi hızındaki karelerin üstüne çizer."""

    people: list = field(default_factory=list)
    count: int | None = None
    light: LightInfo | None = None
    fps: float = 0.0
    state: str = CAMERA_CONNECTING
    paused: bool = False


class SnapshotBox:
    """Sayım iş parçacığından önizlemelere en son sonucu güvenle aktarır."""

    def __init__(self) -> None:
        self._snap = Snapshot()
        self._lock = threading.Lock()

    def set(self, snap: Snapshot) -> None:
        with self._lock:
            self._snap = snap

    def get(self) -> Snapshot:
        with self._lock:
            return self._snap


def local_ip(probe_host: str = "8.8.8.8") -> str | None:
    """Bilgisayarın yerel ağdaki IP adresi (internete çıkan ağ arayüzü). Paket gönderilmez."""
    s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    try:
        s.connect((probe_host, 80))
        ip = s.getsockname()[0]
    except OSError:
        return None
    finally:
        s.close()
    return None if ip.startswith(("0.", "127.")) else ip


def new_token() -> str:
    return secrets.token_urlsafe(18)


def view_page(token: str) -> bytes:
    """Uygulamanın WebView'da açtığı sayfa: siyah zemin, ekrana sığan görüntü, kopunca yeniden bağlanma."""
    t = html.escape(quote(token, safe=""))
    return f"""<!doctype html>
<html lang="tr"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no">
<title>AeroClass canlı görüntü</title>
<style>html,body{{margin:0;height:100%;background:#000;overflow:hidden}}
img{{width:100%;height:100%;object-fit:contain;display:block}}</style></head>
<body><img id="v" alt="AeroClass canlı görüntü" src="stream.mjpg?token={t}">
<script>var v=document.getElementById('v');v.onerror=function(){{setTimeout(function(){{
v.src='stream.mjpg?token={t}&r='+Date.now();}},2000);}};</script>
</body></html>""".encode()


class PreviewServer:
    """Yerel ağ MJPEG sunucusu. `start()` ile ayrı iş parçacığında çalışır."""

    def __init__(
        self,
        source,
        snapshots: SnapshotBox,
        roi,
        token: str,
        port: int,
        fps: float = 10.0,
        blur_faces: bool = False,
        host: str = "0.0.0.0",
        clock: Callable[[], float] = time.monotonic,
    ):
        self.source = source
        self.snapshots = snapshots
        self.roi = roi
        self.token = token
        self.fps = fps
        self.blur_faces = blur_faces
        self.clock = clock
        self._stop = threading.Event()
        self._slots = threading.BoundedSemaphore(MAX_CLIENTS)
        self.viewers = 0
        self._viewers_lock = threading.Lock()
        server = self

        class Handler(BaseHTTPRequestHandler):
            protocol_version = "HTTP/1.1"

            def log_message(self, fmt, *args):  # Varsayılan erişim günlüğü (her istek) kapalı
                return

            def do_GET(self):
                server._handle(self)

        self.httpd = ThreadingHTTPServer((host, port), Handler)
        self.httpd.daemon_threads = True
        self.port = self.httpd.server_address[1]
        self._thread: threading.Thread | None = None

    # ------------------------------------------------------------------ yaşam döngüsü

    def start(self) -> PreviewServer:
        self._thread = threading.Thread(target=self.httpd.serve_forever, kwargs={"poll_interval": 0.5}, name="preview", daemon=True)
        self._thread.start()
        return self

    def stop(self) -> None:
        self._stop.set()
        self.httpd.shutdown()
        self.httpd.server_close()

    # ------------------------------------------------------------------ istekler

    def _authorized(self, query: dict) -> bool:
        given = (query.get("token") or [""])[0]
        return bool(self.token) and hmac.compare_digest(given.encode(), self.token.encode())

    def _handle(self, req: BaseHTTPRequestHandler) -> None:
        url = urlsplit(req.path)
        query = parse_qs(url.query)
        if url.path == "/health":
            return self._send(req, HTTPStatus.OK, b"ok", "text/plain; charset=utf-8")
        if url.path not in ("/view", "/stream.mjpg", "/snapshot.jpg"):
            return self._send(req, HTTPStatus.NOT_FOUND, "Bulunamadı".encode(), "text/plain; charset=utf-8")
        if not self._authorized(query):
            log.warning("Önizleme: anahtarsız/yanlış anahtarlı istek reddedildi (%s)", req.client_address[0])
            return self._send(req, HTTPStatus.FORBIDDEN, "Erişim anahtarı geçersiz".encode(), "text/plain; charset=utf-8")
        if url.path == "/view":
            return self._send(req, HTTPStatus.OK, view_page(self.token), "text/html; charset=utf-8")
        if url.path == "/snapshot.jpg":
            frame = self.source.wait_newer(0, timeout=1.0)
            return self._send(req, HTTPStatus.OK, self._jpeg(frame.image if frame else None), "image/jpeg")
        self._stream(req)

    @staticmethod
    def _send(req: BaseHTTPRequestHandler, status: HTTPStatus, body: bytes, ctype: str) -> None:
        req.send_response(status)
        req.send_header("Content-Type", ctype)
        req.send_header("Content-Length", str(len(body)))
        req.send_header("Cache-Control", "no-store")
        req.send_header("X-Content-Type-Options", "nosniff")
        req.end_headers()
        req.wfile.write(body)

    def _render(self, image) -> object:
        snap = self.snapshots.get()
        if snap.paused:
            return message_frame(MAX_W, MAX_H, PAUSED_LINES)
        if image is None or snap.state not in (CAMERA_OK, CAMERA_CONNECTING):
            return message_frame(MAX_W, MAX_H, NO_SIGNAL_LINES)
        return annotate(
            image,
            snap.people,
            snap.count,
            snap.light,
            snap.fps,
            snap.state,
            self.roi,
            MAX_W,
            MAX_H,
            self.blur_faces,
            TEXT_SCALE,
            minimal=True,
        )

    def _jpeg(self, image) -> bytes:
        ok, buf = cv2.imencode(".jpg", self._render(image), [cv2.IMWRITE_JPEG_QUALITY, JPEG_QUALITY])
        return buf.tobytes() if ok else b""

    def _stream(self, req: BaseHTTPRequestHandler) -> None:
        if not self._slots.acquire(blocking=False):
            return self._send(req, HTTPStatus.SERVICE_UNAVAILABLE, "Çok fazla izleyici".encode(), "text/plain; charset=utf-8")
        with self._viewers_lock:
            self.viewers += 1
            if self.viewers == 1:
                log.info("Önizleme: uygulamadan canlı görüntü izleniyor (%s)", req.client_address[0])
        try:
            req.send_response(HTTPStatus.OK)
            req.send_header("Content-Type", f"multipart/x-mixed-replace; boundary={BOUNDARY}")
            req.send_header("Cache-Control", "no-store")
            req.send_header("Connection", "close")
            req.end_headers()
            min_gap = 1.0 / self.fps
            seq, last = 0, 0.0
            while not self._stop.is_set():
                wait = last + min_gap - self.clock()
                if wait > 0 and self._stop.wait(wait):
                    break
                frame = self.source.wait_newer(seq, timeout=1.0)
                if frame is not None:
                    seq = frame.seq
                last = self.clock()
                # Görüntü gelmiyorsa da saniyede bir "görüntü yok" karesi gönderilir; bağlantı askıda kalmaz.
                data = self._jpeg(frame.image if frame is not None else None)
                part = f"--{BOUNDARY}\r\nContent-Type: image/jpeg\r\nContent-Length: {len(data)}\r\n\r\n".encode()
                req.wfile.write(part + data + b"\r\n")
                req.wfile.flush()
        except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError, TimeoutError, OSError):
            pass  # İzleyici ekranı kapattı / ağdan çıktı
        finally:
            req.close_connection = True
            with self._viewers_lock:
                self.viewers -= 1
                if self.viewers == 0:
                    log.info("Önizleme: izleyen kalmadı, görüntü üretimi durdu")
            self._slots.release()


def preview_info(cfg, port: int, token: str) -> dict | None:
    """Uygulamaya `status/vision` içinde bildirilen önizleme adresi. IP bulunamazsa None (uygulama nedenini yazar)."""
    if cfg.preview_url:
        return {"url": cfg.preview_url, "token": token}
    ip = local_ip()
    if ip is None:
        log.warning("Önizleme: bilgisayarın yerel IP adresi bulunamadı; .env'de PREVIEW_URL=http://<IP>:%d yazın", port)
        return None
    return {"url": f"http://{ip}:{port}", "token": token}
