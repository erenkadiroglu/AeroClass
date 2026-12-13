"""Veritabanındaki dakikalık kayıtlardan raporlar: ders tespiti, ders raporu, günlük karne, sınır aşımı günlüğü,
haftalık özet ve doluluk çizelgesi.

Saf fonksiyonlardır (veritabanı ve MQTT bilmez); girdi, `db.minutes()` satırlarıdır:
`{"t": dakikanın başı (epoch sn), "co2": …, "temp": …, "people": …, "windows_open": …}`; ölçülmeyen alan yoktur
ya da None'dır.

Eşikler ve skor formülü uygulamayla aynıdır (`mobile/src/domain/thresholds.ts`, `evaluate.ts → scoreBreakdown`).
"""

from __future__ import annotations

from dataclasses import asdict, dataclass
from datetime import datetime, timedelta

# ---- Eşikler (uygulamanın varsayılanları) ----


@dataclass(frozen=True)
class Thresholds:
    co2_warn: float = 1000
    co2_critical: float = 1500
    noise_warn: float = 60
    noise_critical: float = 70
    temp_min: float = 20
    temp_max: float = 26
    hum_min: float = 30
    hum_max: float = 60
    lux_min: float = 300


TH = Thresholds()
SEVERITY_RANK = {"good": 0, "warning": 1, "serious": 2, "critical": 3}

# Klima: menfez sınıftan bu kadar sıcak/soğuksa çalışıyor sayılır (°C) — `nodes.ts → HVAC_DELTA`
HVAC_DELTA = 3.0
# Enerji varsayımları — `insights/energy.ts`
HVAC_KW = 2.5
LIGHTS_KW = 0.4

# Ders tespiti: en az bu kadar kişi, en az bu kadar dakika; aradaki kısa boşluklar (teneffüs değil, kamera
# titremesi) birleştirilir.
LESSON_MIN_PEOPLE = 3
LESSON_MIN_MINUTES = 15
LESSON_MAX_GAP = 5

METRIC_LABEL = {
    "co2": "Hava kalitesi (CO₂)",
    "noise": "Gürültü",
    "temp": "Sıcaklık",
    "hum": "Nem",
    "lux": "Işık",
}
METRIC_UNIT = {"co2": "ppm", "noise": "dB", "temp": "°C", "hum": "%", "lux": "lx", "room_temp": "°C", "duct_temp": "°C", "people": "kişi"}


def _f(row: dict, key: str) -> float | None:
    v = row.get(key)
    return None if v is None else float(v)


def severity(metric: str, v: float, th: Thresholds = TH) -> str:
    """Uygulamadaki `metricSeverity` ile aynı."""
    if metric == "co2":
        return "critical" if v >= th.co2_critical else "serious" if v >= th.co2_warn else "warning" if v >= th.co2_warn - 200 else "good"
    if metric == "noise":
        return (
            "critical" if v >= th.noise_critical else "serious" if v >= th.noise_warn else "warning" if v >= th.noise_warn - 5 else "good"
        )
    if metric == "temp":
        if v >= th.temp_max + 3 or v <= th.temp_min - 3:
            return "critical"
        if v > th.temp_max or v < th.temp_min:
            return "serious"
        return "warning" if v > th.temp_max - 1 or v < th.temp_min + 1 else "good"
    if metric == "hum":
        if v > th.hum_max + 15 or v < th.hum_min - 10:
            return "serious"
        return "warning" if v > th.hum_max or v < th.hum_min else "good"
    if metric == "lux":
        return "serious" if v < th.lux_min * 0.5 else "warning" if v < th.lux_min else "good"
    return "good"


def in_range(metric: str, v: float, th: Thresholds = TH) -> bool:
    """Karne için "uygun": uyarı eşiğinin altında (iyi ya da dikkat)."""
    return SEVERITY_RANK[severity(metric, v, th)] <= 1


def _clamp(v: float) -> float:
    return max(0.0, min(100.0, v))


def comfort_score(row: dict, th: Thresholds = TH) -> float | None:
    """Uygulamadaki ağırlıklı ortam skoru (`scoreBreakdown`), üst sınır uygulanmadan."""
    parts: list[tuple[float, float]] = []
    co2, noise, temp, hum, lux = (_f(row, k) for k in ("co2", "noise", "temp", "hum", "lux"))
    people = row.get("people")
    if co2 is not None:
        parts.append((0.35, _clamp(100 - (co2 - 600) / (th.co2_critical + 500 - 600) * 100)))
    if noise is not None:
        good, bad = th.noise_warn - 10, th.noise_critical + 10
        parts.append((0.2, _clamp(100 - (noise - good) / (bad - good) * 100)))
    if temp is not None:
        off = temp - th.temp_max if temp > th.temp_max else th.temp_min - temp if temp < th.temp_min else 0
        parts.append((0.2, _clamp(100 - off * 15)))
    if hum is not None:
        off = hum - th.hum_max if hum > th.hum_max else th.hum_min - hum if hum < th.hum_min else 0
        parts.append((0.1, _clamp(100 - off * 3)))
    if lux is not None and (people is None or round(people) != 0):
        parts.append((0.15, _clamp(lux / th.lux_min * 100)))
    if not parts:
        return None
    w = sum(p[0] for p in parts)
    return sum(p[0] * p[1] for p in parts) / w


def grade(score: float | None) -> dict:
    """Skordan harf notu ve okunuşu."""
    if score is None:
        return {"letter": "—", "label": "Veri yok"}
    for limit, letter, label in ((85, "A", "Çok iyi"), (70, "B", "İyi"), (55, "C", "Orta"), (40, "D", "Kötü")):
        if score >= limit:
            return {"letter": letter, "label": label}
    return {"letter": "F", "label": "Çok kötü"}


def hvac_mode(row: dict) -> str | None:
    duct = _f(row, "duct_temp")
    room = _f(row, "room_temp")
    if room is None:
        room = _f(row, "temp")
    if duct is None or room is None:
        return None
    d = duct - room
    return "heating" if d >= HVAC_DELTA else "cooling" if d <= -HVAC_DELTA else "idle"


# ---- Ders tespiti ----


def is_lesson_minute(row: dict) -> bool | None:
    """Kamera varsa kişi sayısı, yoksa düğümlerin ses etkinliği (ders / hareketli) karar verir."""
    people = row.get("people")
    if people is not None:
        return people >= LESSON_MIN_PEOPLE
    act = row.get("activity")
    if act in ("ders", "hareketli"):
        return True
    if act in ("sessiz",):
        return False
    return None


def detect_lessons(rows: list[dict]) -> list[tuple[int, int]]:
    """Ders aralıkları: `(ilk dakika, son dakika)` (epoch sn, dakika başı). Satırlar zamana göre sıralı olmalı."""
    spans: list[list[int]] = []
    for r in rows:
        if not is_lesson_minute(r):
            continue
        t = int(r["t"])
        if spans and t - spans[-1][1] <= (LESSON_MAX_GAP + 1) * 60:
            spans[-1][1] = t
        else:
            spans.append([t, t])
    return [(a, b) for a, b in spans if (b - a) // 60 + 1 >= LESSON_MIN_MINUTES]


# ---- İhlal günlüğü ----


def violations(rows: list[dict], th: Thresholds = TH, min_minutes: int = 2) -> list[dict]:
    """Eşik dışında kalınan kesintisiz süreler (ölçüm başına). Aydınlık yalnızca sınıf doluyken sayılır."""
    out: list[dict] = []
    for metric in ("co2", "noise", "temp", "hum", "lux"):
        run: dict | None = None
        prev_t: int | None = None

        def close(run: dict | None) -> None:
            if run and run["minutes"] >= min_minutes:
                out.append(run)

        for r in rows:
            v = _f(r, metric)
            t = int(r["t"])
            gap = prev_t is not None and t - prev_t > 120
            prev_t = t
            if metric == "lux" and (r.get("people") is None or r["people"] < 1):
                v = None
            sev = severity(metric, v, th) if v is not None else None
            bad = sev is not None and SEVERITY_RANK[sev] >= 2
            if run and (not bad or gap):
                close(run)
                run = None
            if not bad:
                continue
            worse = metric not in ("lux",) and (metric != "temp" or v > th.temp_max) and (metric != "hum" or v > th.hum_max)
            if run is None:
                run = {"metric": metric, "label": METRIC_LABEL[metric], "unit": METRIC_UNIT[metric], "start": t, "end": t + 60,
                       "minutes": 0, "peak": v, "peak_t": t, "severity": sev}  # fmt: skip
            run["end"] = t + 60
            run["minutes"] += 1
            if (v > run["peak"]) if worse else (v < run["peak"]):
                run["peak"], run["peak_t"] = v, t
            if SEVERITY_RANK[sev] > SEVERITY_RANK[run["severity"]]:
                run["severity"] = sev
        close(run)
    return sorted(out, key=lambda x: x["start"])


# ---- Özet ----


def _stats(values: list[float]) -> dict | None:
    if not values:
        return None
    return {"avg": round(sum(values) / len(values), 1), "min": round(min(values), 1), "max": round(max(values), 1)}


def summarize(rows: list[dict], th: Thresholds = TH) -> dict:
    """Bir aralığın (ders ya da gün) özeti: ölçüm istatistikleri, uygun süre oranı, havalandırma, enerji, skor."""
    metrics: dict[str, dict] = {}
    for m in ("co2", "noise", "temp", "hum", "lux", "room_temp", "duct_temp"):
        vals = [float(r[m]) for r in rows if r.get(m) is not None]
        s = _stats(vals)
        if s is None:
            continue
        if m in METRIC_LABEL:
            use = [float(r[m]) for r in rows if r.get(m) is not None and (m != "lux" or (r.get("people") or 0) >= 1)]
            if use:
                s["in_range_pct"] = round(100 * sum(in_range(m, v, th) for v in use) / len(use), 1)
        metrics[m] = s

    people = [(int(r["t"]), float(r["people"])) for r in rows if r.get("people") is not None]
    occupancy = None
    if people:
        peak_t, peak = max(people, key=lambda p: p[1])
        occupancy = {"avg": round(sum(p for _, p in people) / len(people), 1), "max": round(peak), "max_t": peak_t, "minutes": len(people)}

    # Havalandırma: pencerenin açıldığı sayı ve açık kalınan dakika
    openings, open_min, prev_open = 0, 0, None
    for r in rows:
        w = r.get("windows_open")
        if w is None:
            continue
        is_open = w > 0
        open_min += int(is_open)
        if is_open and prev_open is False:
            openings += 1
        prev_open = is_open

    hvac_min = hvac_waste = empty_lights = 0
    for r in rows:
        mode = hvac_mode(r)
        on = mode in ("heating", "cooling")
        empty = r.get("people") is not None and round(r["people"]) == 0
        is_open = (r.get("windows_open") or 0) > 0
        hvac_min += int(on)
        hvac_waste += int(on and (is_open or empty))
        empty_lights += int(empty and r.get("lux") is not None and r["lux"] >= th.lux_min)

    scores = [s for s in (comfort_score(r, th) for r in rows) if s is not None]
    score = round(sum(scores) / len(scores), 1) if scores else None
    return {
        "minutes": len(rows),
        "metrics": metrics,
        "occupancy": occupancy,
        "ventilation": {"openings": openings, "open_minutes": open_min},
        "energy": {
            "hvac_minutes": hvac_min,
            "hvac_waste_minutes": hvac_waste,
            "empty_lights_minutes": empty_lights,
            "kwh": round(hvac_waste / 60 * HVAC_KW + empty_lights / 60 * LIGHTS_KW, 2),
        },
        "score": score,
        "grade": grade(score),
    }


def lesson_report(rows: list[dict], th: Thresholds = TH) -> dict:
    """Tek bir dersin raporu (satırlar yalnızca o dersin dakikaları)."""
    start, end = int(rows[0]["t"]), int(rows[-1]["t"]) + 60
    rep = summarize(rows, th)
    rep.update({"start": start, "end": end, "duration_min": (end - start) // 60, "violations": violations(rows, th)})
    rep["highlights"] = highlights(rep, th)
    return rep


def _n(v: float, d: int = 0) -> str:
    """Türkçe sayı: binlik nokta, ondalık virgül (1.368 · 22,5)."""
    return f"{v:,.{d}f}".replace(",", "_").replace(".", ",").replace("_", ".")


def highlights(rep: dict, th: Thresholds = TH) -> list[str]:
    """Raporun okunur özeti: en önemli 3–5 cümle."""
    out: list[str] = []
    m = rep["metrics"]
    co2 = m.get("co2")
    if co2:
        out.append(
            f"CO₂ ortalama {_n(co2['avg'])} ppm, en yüksek {_n(co2['max'])} ppm; "
            f"sınırın altında geçen süre %{_n(co2.get('in_range_pct', 0))}."
        )
    occ = rep.get("occupancy")
    if occ:
        out.append(f"Ortalama {_n(occ['avg'])} kişi, en kalabalık an {occ['max']} kişi ({datetime.fromtimestamp(occ['max_t']):%H:%M}).")
    v = rep["ventilation"]
    if v["openings"] or v["open_minutes"]:
        out.append(f"Pencere {v['openings']} kez açıldı, toplam {v['open_minutes']} dk açık kaldı.")
    elif co2 and co2["max"] >= th.co2_warn:
        out.append("CO₂ sınırı aştığı hâlde pencere hiç açılmadı.")
    temp = m.get("temp") or m.get("room_temp")
    if temp:
        out.append(f"Sıcaklık {_n(temp['min'], 1)}–{_n(temp['max'], 1)} °C (ortalama {_n(temp['avg'], 1)} °C).")
    e = rep["energy"]
    if e["hvac_waste_minutes"] or e["empty_lights_minutes"]:
        hvac, lights = e["hvac_waste_minutes"], e["empty_lights_minutes"]
        out.append(f"Enerji israfı: klima {hvac} dk boşa çalıştı, boş sınıfta ışık {lights} dk; ≈ {_n(e['kwh'], 1)} kWh.")
    return out


def day_report(rows: list[dict], day_start: int, th: Thresholds = TH) -> dict:
    """Günlük karne: günün özeti, dersler ve ihlaller."""
    rep = summarize(rows, th)
    by_t = {int(r["t"]): r for r in rows}
    lessons = []
    for a, b in detect_lessons(rows):
        lrows = [by_t[t] for t in range(a, b + 60, 60) if t in by_t]
        lr = lesson_report(lrows, th)
        lessons.append({k: lr[k] for k in ("start", "end", "duration_min", "score", "grade", "occupancy")})
    rep.update(
        {
            "date": datetime.fromtimestamp(day_start).strftime("%Y-%m-%d"),
            "day_start": day_start,
            "lessons": lessons,
            "violations": violations(rows, th),
        }
    )
    rep["highlights"] = highlights(rep, th)
    return rep


WEEKDAYS = ("Pzt", "Sal", "Çar", "Per", "Cum", "Cmt", "Paz")


def occupancy_schedule(rows: list[dict], first_hour: int = 7, last_hour: int = 19) -> dict:
    """Doluluk çizelgesi: haftanın günü × saat için ortalama kişi sayısı (kamera verisi olan dakikalardan)."""
    acc: dict[tuple[int, int], list[float]] = {}
    for r in rows:
        if r.get("people") is None:
            continue
        d = datetime.fromtimestamp(int(r["t"]))
        if first_hour <= d.hour <= last_hour:
            acc.setdefault((d.weekday(), d.hour), []).append(float(r["people"]))
    hours = list(range(first_hour, last_hour + 1))
    grid = [[round(sum(acc[(wd, h)]) / len(acc[(wd, h)]), 1) if (wd, h) in acc else None for h in hours] for wd in range(7)]
    busiest = max(((wd, h, sum(v) / len(v)) for (wd, h), v in acc.items()), key=lambda x: x[2], default=None)
    return {
        "weekdays": list(WEEKDAYS),
        "hours": hours,
        "grid": grid,
        "busiest": {"weekday": WEEKDAYS[busiest[0]], "hour": busiest[1], "avg": round(busiest[2], 1)} if busiest else None,
    }


def week_report(rows: list[dict], today_start: int, th: Thresholds = TH, days: int = 7) -> dict:
    """Son `days` günün günlük özetleri ve doluluk çizelgesi."""
    out_days = []
    for i in range(days - 1, -1, -1):
        start = int((datetime.fromtimestamp(today_start) - timedelta(days=i)).timestamp())
        end = int((datetime.fromtimestamp(start) + timedelta(days=1)).timestamp())
        drows = [r for r in rows if start <= int(r["t"]) < end]
        if not drows:
            out_days.append({"date": datetime.fromtimestamp(start).strftime("%Y-%m-%d"), "minutes": 0})
            continue
        s = summarize(drows, th)
        out_days.append({
            "date": datetime.fromtimestamp(start).strftime("%Y-%m-%d"),
            "minutes": s["minutes"],
            "score": s["score"],
            "grade": s["grade"],
            "co2_in_range_pct": (s["metrics"].get("co2") or {}).get("in_range_pct"),
            "lessons": len(detect_lessons(drows)),
            "kwh": s["energy"]["kwh"],
            "people_max": (s["occupancy"] or {}).get("max"),
        })  # fmt: skip
    return {"days": out_days, "schedule": occupancy_schedule(rows), "thresholds": asdict(th)}
