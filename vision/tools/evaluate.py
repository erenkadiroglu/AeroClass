"""Sayım doğruluğunu ölçer ve yapılandırmaları karşılaştırır (Faz 4).

Etiketli örnek karelerde (labels.csv: dosya, gercek) her yapılandırmayı çalıştırır:
    model × imgsz × güven eşiği × ölçek
ve kabul ölçütlerine (docs/KAMERA_PLANI.md §2) göre bir tablo üretir.

`--scales 1,0.667` ile 1080p kareler ayrıca stream2 çözünürlüğüne (1280×720) küçültülerek denenir; böylece
stream1/stream2 kararı tek kayıt setiyle verilir. Servisle birebir aynı dedektör ve ROI mantığı kullanılır.

Kullanım (vision/ klasöründe):
    python -m tools.evaluate --samples samples
    python -m tools.evaluate --samples samples --models yolo11n.pt,yolo11s.pt --imgsz 640,960,1280 \
        --conf 0.3,0.4,0.5 --scales 1,0.667 --report ../docs/DOGRULUK_RAPORU.md
"""

from __future__ import annotations

import argparse
import csv
import os
import statistics
import sys
from dataclasses import dataclass
from datetime import datetime
from pathlib import Path

from dotenv import load_dotenv

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from aeroclass_vision.counting import parse_roi

BUCKETS = [("0", 0, 0), ("1–10", 1, 10), ("11–30", 11, 30), ("31+", 31, 10**6)]


@dataclass(frozen=True)
class Result:
    model: str
    imgsz: int
    conf: float
    scale: float
    truth: tuple[int, ...]
    pred: tuple[int, ...]
    ms: float

    @property
    def name(self) -> str:
        return f"{self.model} · {self.imgsz} · conf {self.conf:.2f} · ölçek {self.scale:g}"


def summarize(truth: list[int] | tuple[int, ...], pred: list[int] | tuple[int, ...]) -> dict:
    """Ortalama mutlak hata, sapma (eksik/fazla sayma eğilimi) ve isabet oranları."""
    if not truth:
        return {"n": 0}
    err = [p - t for t, p in zip(truth, pred, strict=True)]
    absd = [abs(e) for e in err]
    n = len(err)
    out = {
        "n": n,
        "mae": statistics.fmean(absd),
        "bias": statistics.fmean(err),
        "exact": sum(e == 0 for e in absd) / n,
        "within1": sum(e <= 1 for e in absd) / n,
        "within2": sum(e <= 2 for e in absd) / n,
    }
    for label, lo, hi in BUCKETS:
        idx = [i for i, t in enumerate(truth) if lo <= t <= hi]
        if idx:
            out[f"mae[{label}]"] = statistics.fmean(absd[i] for i in idx)
            out[f"exact[{label}]"] = sum(absd[i] == 0 for i in idx) / len(idx)
            out[f"within2[{label}]"] = sum(absd[i] <= 2 for i in idx) / len(idx)
    return out


def acceptance(s: dict) -> dict[str, bool | None]:
    """docs/KAMERA_PLANI.md §2 — K1, K2, K3 (örnek yoksa None)."""
    k1 = None if "mae[1–10]" not in s else s["exact[1–10]"] >= 0.90 and s["mae[1–10]"] <= 0.5
    k2 = None if "mae[11–30]" not in s else s["mae[11–30]"] <= 1.5 and s["within2[11–30]"] >= 0.90
    k3 = None if "mae[0]" not in s else s["mae[0]"] == 0
    return {"K1": k1, "K2": k2, "K3": k3}


def read_labels(folder: Path) -> list[tuple[Path, int]]:
    rows = []
    with (folder / "labels.csv").open(encoding="utf-8") as f:
        for r in csv.DictReader(f):
            g = (r.get("gercek") or "").strip()
            if not g:
                continue
            path = folder / r["dosya"]
            if path.exists():
                rows.append((path, int(g)))
    return rows


def evaluate(rows, models, sizes, confs, scales, roi, device) -> list[Result]:
    import cv2

    from aeroclass_vision.detector import PersonDetector

    images = [(cv2.imread(str(p)), t) for p, t in rows]
    results: list[Result] = []
    min_conf = min(confs)
    for model in models:
        for imgsz in sizes:
            det = PersonDetector(model, imgsz, min_conf, device)
            det.warmup()
            for scale in scales:
                counts: dict[float, list[int]] = {c: [] for c in confs}
                truth: list[int] = []
                times: list[float] = []
                for img, t in images:
                    if scale != 1:
                        img = cv2.resize(img, None, fx=scale, fy=scale, interpolation=cv2.INTER_AREA)
                    # En düşük eşikle bir kez çalıştır, diğer eşikler için süz (NMS sonucu aynıdır).
                    dets = det.detect(img, roi)
                    times.append(det.last_ms)
                    truth.append(t)
                    for c in confs:
                        counts[c].append(sum(1 for _, s in dets if s >= c))
                ms = statistics.fmean(times)
                for c in confs:
                    results.append(Result(Path(model).name, imgsz, c, scale, tuple(truth), tuple(counts[c]), ms))
                print(f"  {Path(model).name} imgsz={imgsz} ölçek={scale:g}: {ms:.0f} ms/kare", flush=True)
    return results


def pct(x: float | None) -> str:
    return "—" if x is None else f"%{x * 100:.0f}"


def render(results: list[Result], n: int, roi_used: bool) -> str:
    mark = {True: "✅", False: "❌", None: "—"}
    lines = [
        "# Kişi sayımı doğruluk raporu",
        "",
        f"Tarih: {datetime.now():%d.%m.%Y %H:%M} · Örnek kare: {n} · ROI: {'var' if roi_used else 'yok (tüm kare)'}",
        "",
        "Ölçütler: K1 (1–10 kişi: tam doğru ≥ %90, MAE ≤ 0,5) · K2 (11–30: MAE ≤ 1,5, ±2 içinde ≥ %90) · K3 (boş sınıf: hata yok).",
        "Sapma < 0 ise model eksik sayıyor, > 0 ise fazla sayıyor. Görüntü içermez.",
        "",
        "| Yapılandırma | MAE | Sapma | Tam doğru | ±1 | ±2 | ms/kare | K1 | K2 | K3 |",
        "| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |",
    ]
    scored = []
    for r in results:
        s = summarize(r.truth, r.pred)
        a = acceptance(s)
        scored.append((r, s, a))
    scored.sort(key=lambda x: (x[1]["mae"], x[0].ms))
    for r, s, a in scored:
        lines.append(
            f"| {r.name} | {s['mae']:.2f} | {s['bias']:+.2f} | {pct(s['exact'])} | {pct(s['within1'])} | {pct(s['within2'])} "
            f"| {r.ms:.0f} | {mark[a['K1']]} | {mark[a['K2']]} | {mark[a['K3']]} |"
        )
    passing = [(r, s) for r, s, a in scored if all(v is not False for v in a.values()) and r.ms <= 1000]
    lines += ["", "## Öneri", ""]
    if n < 100:
        lines += [f"> ⚠️ Yalnızca {n} örnek var. Güvenilir bir karar için en az 100 (hedef ~200) etiketli kare toplayın.", ""]
    if passing:
        best = min(passing, key=lambda x: (x[0].ms, x[1]["mae"]))[0]
        lines.append(f"Ölçütleri sağlayan ve ≥ 1 kare/sn çalışan **en hafif** yapılandırma: **{best.name}**.")
        lines.append("")
        lines.append(f"`.env`: `MODEL={best.model}` · `IMGSZ={best.imgsz}` · `CONFIDENCE={best.conf:.2f}`")
        if best.scale < 1:
            lines.append("Ölçek < 1 seçildi: `RTSP_URL` adresini `/stream2` ile kullanın.")
    else:
        lines.append(
            "Hiçbir yapılandırma tüm ölçütleri sağlamadı. Kamera konumunu (yükseklik, açı), ROI'yi ve ışığı gözden "
            "geçirin; daha büyük model / çözünürlük deneyin."
        )
    return "\n".join(lines) + "\n"


def main() -> None:
    load_dotenv()
    ap = argparse.ArgumentParser(description="AeroClass sayım doğruluğu ölçümü")
    ap.add_argument("--samples", default="samples", help="labels.csv ve karelerin olduğu klasör")
    ap.add_argument("--models", default=os.getenv("MODEL", "yolo11n.pt"), help="Virgülle: yolo11n.pt,yolo11s.pt")
    ap.add_argument("--imgsz", default="640,960,1280")
    ap.add_argument("--conf", default="0.30,0.40,0.50")
    ap.add_argument("--scales", default="1", help="1 = kayıt çözünürlüğü; 0.667 ≈ 1080p'den stream2 (1280×720)")
    ap.add_argument("--no-roi", action="store_true", help=".env'deki ROI'yi kullanma")
    ap.add_argument("--device", default=os.getenv("DEVICE", ""))
    ap.add_argument("--report", help="Raporu bu Markdown dosyasına da yaz")
    args = ap.parse_args()

    folder = Path(args.samples)
    if not (folder / "labels.csv").exists():
        sys.exit(f"{folder}/labels.csv yok. Önce: python -m tools.capture_samples --onay --senaryo …")
    rows = read_labels(folder)
    if not rows:
        sys.exit("labels.csv'de 'gercek' sütunu dolu satır yok. Her kare için gerçek kişi sayısını yazın.")
    roi = [] if args.no_roi else parse_roi(os.getenv("ROI", ""))

    models = [m.strip() for m in args.models.split(",") if m.strip()]
    sizes = [int(x) for x in args.imgsz.split(",")]
    confs = [float(x) for x in args.conf.split(",")]
    scales = [float(x) for x in args.scales.split(",")]
    print(f"{len(rows)} etiketli kare, {len(models) * len(sizes) * len(confs) * len(scales)} yapılandırma deneniyor…")

    report = render(evaluate(rows, models, sizes, confs, scales, roi, args.device), len(rows), bool(roi))
    print("\n" + report)
    if args.report:
        Path(args.report).write_text(report, encoding="utf-8")
        print(f"Rapor yazıldı: {args.report}")


if __name__ == "__main__":
    main()
