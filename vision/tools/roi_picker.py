"""İlgi bölgesi (ROI) çizme aracı (Faz 2).

Kameradan tek bir kare alır ve pencerede gösterir. Sınıfın oturma alanının köşelerine sırayla tıklayın;
yalnızca bu bölgede AYAKLARI olan kişiler sayılır (kapıdan görünen koridor dışarıda kalır).

Tuşlar:  sol tık = nokta ekle   u = son noktayı geri al   r = sıfırla   Enter = bitir   q / Esc = vazgeç

Kare diske kaydedilmez. Sonuç `ROI=...` satırı olarak yazdırılır; --write ile .env'e de işlenir.

Kullanım (vision/ klasöründe):
    python -m tools.roi_picker
    python -m tools.roi_picker --write
"""

from __future__ import annotations

import argparse
import os
import re
import sys
from pathlib import Path

import cv2
import numpy as np
from dotenv import load_dotenv

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from aeroclass_vision.capture import configure_ffmpeg
from aeroclass_vision.counting import format_roi, mask_url, parse_roi

TITLE = "AeroClass ROI - kosa tikla, Enter: bitir, u: geri al, r: sifirla, q: vazgec"


def grab_frame(source: str) -> np.ndarray:
    configure_ffmpeg(5.0)
    src: str | int = int(source) if source.isdigit() else source
    cap = cv2.VideoCapture(src) if isinstance(src, int) else cv2.VideoCapture(src, cv2.CAP_FFMPEG)
    frame = None
    for _ in range(15):  # İlk kareler bozuk/gri olabilir (anahtar kareye kadar)
        ok, f = cap.read()
        if ok:
            frame = f
    cap.release()
    if frame is None:
        sys.exit(f"Kare alınamadı: {mask_url(source)}. Önce `python -m tools.check_camera` çalıştırın.")
    return frame


def write_env(env_path: Path, roi_text: str) -> None:
    text = env_path.read_text(encoding="utf-8") if env_path.exists() else ""
    line = f"ROI={roi_text}"
    if re.search(r"^ROI=.*$", text, flags=re.M):
        text = re.sub(r"^ROI=.*$", line, text, flags=re.M)
    else:
        text = text.rstrip("\n") + f"\n{line}\n"
    env_path.write_text(text, encoding="utf-8")


def main() -> None:
    load_dotenv()
    ap = argparse.ArgumentParser(description="AeroClass ROI çizme aracı")
    ap.add_argument("--source", default=os.getenv("RTSP_URL", ""), help="RTSP adresi veya video (varsayılan: .env RTSP_URL)")
    ap.add_argument("--write", action="store_true", help="Sonucu .env dosyasındaki ROI satırına yaz")
    args = ap.parse_args()
    if not args.source:
        ap.error(".env içinde RTSP_URL yok; --source verin")

    frame = grab_frame(args.source)
    h, w = frame.shape[:2]
    scale = min(1.0, 1280 / w)  # 1080p kare ekrana sığsın
    disp_w, disp_h = int(w * scale), int(h * scale)
    base = cv2.resize(frame, (disp_w, disp_h)) if scale < 1 else frame.copy()

    try:
        pts: list[tuple[float, float]] = parse_roi(os.getenv("ROI", ""))  # Varsa mevcut bölgeden başla
    except ValueError:
        pts = []

    def on_mouse(event, x, y, _flags, _param):
        if event == cv2.EVENT_LBUTTONDOWN:
            pts.append((min(max(x / disp_w, 0.0), 1.0), min(max(y / disp_h, 0.0), 1.0)))

    cv2.namedWindow(TITLE)
    cv2.setMouseCallback(TITLE, on_mouse)
    while True:
        img = base.copy()
        px = [(int(x * disp_w), int(y * disp_h)) for x, y in pts]
        if len(px) >= 3:
            overlay = img.copy()
            cv2.fillPoly(overlay, [np.array(px, dtype=np.int32)], (110, 200, 230))
            img = cv2.addWeighted(overlay, 0.25, img, 0.75, 0)
        if len(px) >= 2:
            cv2.polylines(img, [np.array(px, dtype=np.int32)], len(px) >= 3, (110, 200, 230), 2)
        for i, p in enumerate(px):
            cv2.circle(img, p, 5, (40, 40, 240), -1)
            cv2.putText(img, str(i + 1), (p[0] + 6, p[1] - 6), cv2.FONT_HERSHEY_SIMPLEX, 0.5, (255, 255, 255), 1)
        cv2.putText(img, f"{len(pts)} nokta", (10, 25), cv2.FONT_HERSHEY_SIMPLEX, 0.7, (255, 255, 255), 2)
        cv2.imshow(TITLE, img)
        key = cv2.waitKey(30) & 0xFF
        if key in (13, 10):  # Enter
            if len(pts) >= 3:
                break
            print("En az 3 nokta gerekli")
        elif key == ord("u") and pts:
            pts.pop()
        elif key == ord("r"):
            pts.clear()
        elif key in (ord("q"), 27):
            cv2.destroyAllWindows()
            sys.exit("Vazgeçildi, hiçbir şey değiştirilmedi")
    cv2.destroyAllWindows()

    roi_text = format_roi(pts)
    print(f"\nROI={roi_text}\n")
    if args.write:
        write_env(Path(".env"), roi_text)
        print(".env dosyasına yazıldı. Kontrol için: python person_counter.py --show --no-mqtt")
    else:
        print("Bu satırı vision/.env dosyasına yapıştırın (veya --write ile otomatik yazdırın).")


if __name__ == "__main__":
    main()
