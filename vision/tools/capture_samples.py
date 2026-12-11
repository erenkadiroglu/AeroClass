"""Doğruluk ölçümü için örnek kare toplama (Faz 4).

!! Bu araç, servisin aksine kameradan GÖRÜNTÜ KAYDEDER. Yalnızca:
   - kayıt için onay vermiş kişiler (proje ekibi / gönüllüler) sınıftayken,
   - erişimi kısıtlı bir klasöre,
   - değerlendirme bitince SİLİNMEK üzere kullanın (docs/KAMERA_PLANI.md §6).

Her `--every` saniyede bir kare kaydeder ve `labels.csv` dosyasına satır ekler. Sonra her satırın
`gercek` sütununa karede gerçekte kaç kişi olduğunu elle yazarsınız.

Kullanım (vision/ klasöründe):
    python -m tools.capture_samples --onay --senaryo 5-kisi-oturan --every 10 --count 20
    python -m tools.capture_samples --onay --senaryo bos-sinif --gercek 0 --count 10   # bilinen sayı
"""

from __future__ import annotations

import argparse
import csv
import os
import sys
import time
from datetime import datetime
from pathlib import Path

import cv2
from dotenv import load_dotenv

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from aeroclass_vision.capture import FrameSource

FIELDS = ["dosya", "gercek", "senaryo", "zaman", "cozunurluk"]


def main() -> None:
    load_dotenv()
    ap = argparse.ArgumentParser(description="Doğruluk ölçümü için örnek kare toplama")
    ap.add_argument("--onay", action="store_true", help="Karedeki herkesin kayda onay verdiğini beyan ederim")
    ap.add_argument("--source", default=os.getenv("RTSP_URL", ""), help="Varsayılan: .env RTSP_URL (stream1 önerilir)")
    ap.add_argument("--out", default="samples", help="Klasör (varsayılan: vision/samples, git'e eklenmez)")
    ap.add_argument("--senaryo", required=True, help="Ör. 5-kisi-oturan, bos-sinif, los-isik, kapi-gecis")
    ap.add_argument("--every", type=float, default=10.0, help="Kaç saniyede bir kare (varsayılan 10)")
    ap.add_argument("--count", type=int, default=20, help="Kaç kare (varsayılan 20)")
    ap.add_argument("--gercek", type=int, help="Senaryo boyunca kişi sayısı sabitse buraya yazın; etiket otomatik dolar")
    args = ap.parse_args()

    if not args.onay:
        sys.exit(
            "Bu araç görüntü KAYDEDER. Karedeki herkesin onayı varsa --onay ile çalıştırın.\n"
            "Ayrıntı: docs/KAMERA_PLANI.md §6 (Gizlilik ve KVKK)"
        )
    if not args.source:
        ap.error(".env içinde RTSP_URL yok; --source verin")

    out = Path(args.out)
    out.mkdir(parents=True, exist_ok=True)
    (out / "BENI-OKU.txt").write_text(
        "Bu klasördeki kareler yalnızca AeroClass doğruluk ölçümü içindir.\n"
        "Paylaşmayın, buluta yüklemeyin, git'e eklemeyin. Değerlendirme bitince klasörü tamamen silin.\n",
        encoding="utf-8",
    )
    labels = out / "labels.csv"
    new_file = not labels.exists()

    src = FrameSource(args.source).start()
    print(f"Senaryo: {args.senaryo} | {args.count} kare, {args.every:.0f} sn arayla | klasör: {out.resolve()}")
    saved = 0
    last_seq = 0
    try:
        with labels.open("a", newline="", encoding="utf-8") as f:
            w = csv.DictWriter(f, fieldnames=FIELDS)
            if new_file:
                w.writeheader()
            while saved < args.count:
                frame = src.wait_newer(last_seq, timeout=10)
                if frame is None:
                    print("Kamera görüntüsü yok, bekleniyor…")
                    continue
                last_seq = frame.seq
                stamp = datetime.now()
                name = f"{args.senaryo}_{stamp:%Y%m%d_%H%M%S}_{saved + 1:03d}.jpg"
                cv2.imwrite(str(out / name), frame.image, [cv2.IMWRITE_JPEG_QUALITY, 92])
                h, wd = frame.image.shape[:2]
                w.writerow({
                    "dosya": name,
                    "gercek": "" if args.gercek is None else args.gercek,
                    "senaryo": args.senaryo,
                    "zaman": stamp.isoformat(timespec="seconds"),
                    "cozunurluk": f"{wd}x{h}",
                })  # fmt: skip
                f.flush()
                saved += 1
                print(f"  {saved}/{args.count}  {name}")
                if saved < args.count:
                    time.sleep(args.every)
    except KeyboardInterrupt:
        print("Durduruldu")
    finally:
        src.stop()

    print(f"\n{saved} kare kaydedildi → {labels}")
    if args.gercek is None:
        print("Şimdi labels.csv'yi açıp her satırın 'gercek' sütununa karedeki kişi sayısını yazın.")
    print("Sonra: python -m tools.evaluate --samples", out)


if __name__ == "__main__":
    main()
