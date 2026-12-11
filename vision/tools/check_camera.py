"""Kamera bağlantı testi (Faz 1).

Kamerayla ilgili her şeyi tek komutla kontrol eder ve sorunu Türkçe açıklar:
  - Kameraya ağ üzerinden ulaşılıyor mu (RTSP 554, ONVIF 2020 portları)?
  - Akış açılıyor mu, kaç saniyede?
  - Çözünürlük, kare hızı, karelerin arasındaki en uzun boşluk (donma)
  - Görüntü parlaklığı, kızılötesi (gece görüşü) modunda mı?

Görüntü kaydedilmez. Şifre çıktıda gizlenir.

Kullanım (vision/ klasöründe):
    python -m tools.check_camera                 # .env'deki RTSP_URL
    python -m tools.check_camera --both          # stream1 (1080p) ve stream2'yi karşılaştır
    python -m tools.check_camera --source "rtsp://kullanici:sifre@192.168.1.50:554/stream1" --seconds 20
"""

from __future__ import annotations

import argparse
import itertools
import os
import socket
import statistics
import sys
import time
from urllib.parse import urlsplit

from dotenv import load_dotenv

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from aeroclass_vision.capture import configure_ffmpeg
from aeroclass_vision.counting import analyze_light, mask_url

OK, WARN, FAIL = "[ OK ]", "[UYARI]", "[HATA]"


def port_open(host: str, port: int, timeout: float = 3.0) -> tuple[bool, str]:
    try:
        with socket.create_connection((host, port), timeout=timeout):
            return True, "açık"
    except TimeoutError:
        return False, "zaman aşımı (cihaz yanıt vermiyor: IP yanlış, cihaz kapalı veya farklı ağda)"
    except ConnectionRefusedError:
        return False, "reddedildi (cihaz var ama bu port kapalı)"
    except OSError as e:
        return False, str(e)


def check_network(url: str) -> bool:
    parts = urlsplit(url)
    host, port = parts.hostname, parts.port or 554
    if not host:
        print(f"{FAIL} Adreste IP yok: {mask_url(url)}")
        return False
    print(f"\nAğ: {host}")
    ok, why = port_open(host, port)
    print(f"{OK if ok else FAIL} RTSP portu {port}: {why}")
    onvif, why2 = port_open(host, 2020)
    print(f"{OK if onvif else WARN} ONVIF portu 2020: {why2}")
    if not ok:
        print(
            "      Kontrol edin:\n"
            "      • Kameranın IP'si: Tapo uygulaması → kamera → Ayarlar → Cihaz Bilgisi\n"
            "      • Bilgisayar ve kamera AYNI Wi-Fi ağında mı? (Kamera yalnızca 2,4 GHz)\n"
            "      • Telefon hotspot'u kullanıyorsanız bazı telefonlar cihazların birbirini görmesini engeller\n"
            "      • Kamera Gizlilik Modu'nda mı?"
        )
    if parts.password and any(ch in parts.password for ch in "@:/?#"):
        print(f"{WARN} Şifrede @ : / ? # karakterleri var; adres bozulabilir. Kamera Hesabı şifresini yalnızca harf/rakam yapın.")
    return ok


def check_stream(url: str, seconds: float) -> dict | None:
    import cv2

    print(f"\nAkış: {mask_url(url)}")
    configure_ffmpeg(5.0)
    t0 = time.monotonic()
    cap = cv2.VideoCapture(url, cv2.CAP_FFMPEG, [cv2.CAP_PROP_OPEN_TIMEOUT_MSEC, 10000, cv2.CAP_PROP_READ_TIMEOUT_MSEC, 5000])
    if not cap.isOpened():
        print(
            f"{FAIL} Akış açılamadı ({time.monotonic() - t0:.1f} sn).\n"
            "      • Kullanıcı adı/şifre Tapo hesabınız DEĞİL; Ayarlar → Gelişmiş Ayarlar → Kamera Hesabı'nda oluşturulan bilgiler\n"
            "      • Adresin sonu /stream1 veya /stream2 olmalı\n"
            "      • Bazı yeni yazılım sürümlerinde Tapo Lab → 'Üçüncü taraf uyumluluğu' açılmalı (menüde varsa)"
        )
        return None
    open_s = time.monotonic() - t0
    w, h = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH)), int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT))
    declared = cap.get(cv2.CAP_PROP_FPS)
    print(f"{OK} Açıldı ({open_s:.1f} sn): {w}x{h}, bildirilen {declared:.1f} kare/sn")

    stamps: list[float] = []
    lights = []
    end = time.monotonic() + seconds
    print(f"      {seconds:.0f} sn ölçülüyor…", flush=True)
    while time.monotonic() < end:
        ok, frame = cap.read()
        if not ok:
            print(f"{FAIL} Okuma sırasında akış kesildi ({len(stamps)} kare alınmıştı)")
            break
        stamps.append(time.monotonic())
        if len(stamps) % 15 == 1:
            lights.append(analyze_light(frame))
    cap.release()
    if len(stamps) < 2:
        return None

    gaps = [b - a for a, b in itertools.pairwise(stamps)]
    fps = (len(stamps) - 1) / (stamps[-1] - stamps[0])
    max_gap = max(gaps)
    print(f"{OK if fps >= 5 else WARN} Ölçülen hız: {fps:.1f} kare/sn ({len(stamps)} kare)")
    print(f"{OK if max_gap < 1.0 else WARN} En uzun boşluk: {max_gap * 1000:.0f} ms (ortanca {statistics.median(gaps) * 1000:.0f} ms)")
    if max_gap >= 1.0:
        print("      Akış takılıyor: Wi-Fi sinyali zayıf olabilir ya da Tapo uygulamasında canlı izleme açık olabilir.")
    brightness = statistics.fmean(li.brightness for li in lights)
    ir = sum(li.grayscale for li in lights) > len(lights) / 2
    print(f"{WARN if ir else OK} Görüntü modu: {'KIZILÖTESİ (gece görüşü, siyah-beyaz)' if ir else 'renkli (gündüz)'}")
    print(f"{WARN if brightness < 45 else OK} Ortalama parlaklık: {brightness:.0f} / 255")
    if w < 1000:
        print("      Not: Düşük çözünürlüklü akış. Arka sıralardaki kişiler küçük kalabilir; Faz 4'te stream1 ile karşılaştırın.")
    return {"url": mask_url(url), "res": f"{w}x{h}", "fps": fps, "open_s": open_s, "max_gap": max_gap, "ir": ir}


def main() -> None:
    load_dotenv()
    ap = argparse.ArgumentParser(description="AeroClass kamera bağlantı testi")
    ap.add_argument("--source", default=os.getenv("RTSP_URL", ""), help="RTSP adresi (varsayılan: .env RTSP_URL)")
    ap.add_argument("--seconds", type=float, default=10.0, help="Ölçüm süresi")
    ap.add_argument("--both", action="store_true", help="stream1 ve stream2'yi sırayla test et")
    args = ap.parse_args()
    if not args.source:
        ap.error(".env içinde RTSP_URL yok; --source verin")

    url = args.source
    print("AeroClass kamera testi — görüntü kaydedilmez\n" + "-" * 48)
    if url.lower().startswith("rtsp") and not check_network(url):
        sys.exit(1)

    urls = [url]
    if args.both:
        if "/stream1" in url or "/stream2" in url:
            urls = [url.replace("/stream2", "/stream1"), url.replace("/stream1", "/stream2")]
        else:
            print(f"{WARN} --both için adres /stream1 veya /stream2 ile bitmeli; yalnızca verilen adres test ediliyor")

    results = [r for u in urls if (r := check_stream(u, args.seconds))]
    if not results:
        sys.exit(1)
    print("\nÖzet (kurulum kaydına yazın):")
    for r in results:
        print(f"  {r['url']}: {r['res']}, {r['fps']:.1f} kare/sn, açılış {r['open_s']:.1f} sn, en uzun boşluk {r['max_gap'] * 1000:.0f} ms")


if __name__ == "__main__":
    main()
