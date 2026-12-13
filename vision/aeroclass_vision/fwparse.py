"""Sensör düğümlerinin (FW 0.6) `telemetri` mesajını kaydedicinin kullandığı sade biçime çevirir.

Uygulamadaki `mobile/src/domain/firmware.ts → parseFwTelemetry` ile aynı alanlar ve aynı kurallar:
`null` "ölçüm yok" demektir; aralık dışı ya da bozuk alan yalnızca o alan için yok sayılır.
"""

from __future__ import annotations

import json
import math
import re

# Düğüm kimliği (`sol-01`, `aeroclass-sag` …) → uygulamadaki ad
NODES = ("sol", "orta", "sag")
_TR = str.maketrans("ğşıöüçâîû", "gsioucaiu")


def resolve_node(raw: str) -> str | None:
    s = raw.lower().translate(_TR).strip()
    s = re.sub(r"^aeroclass[-_ ]?", "", s)
    for n in NODES:
        if s == n or re.match(rf"^{n}(?![a-z])", s):
            return n
    return None


def parse_topic(topic: str, root: str) -> tuple[str, str] | None:
    """`<kök>/sag-01/telemetri` → ("sag", "telemetri"). Sensör düğümüne ait olmayan konular için None."""
    base = root.rstrip("/") + "/"
    if not topic.startswith(base):
        return None
    parts = topic[len(base) :].split("/")
    if len(parts) != 2 or parts[1] not in ("telemetri", "durum", "saglik", "olay", "ozet"):
        return None
    node = resolve_node(parts[0])
    return (node, parts[1]) if node else None


def _num(v, lo: float, hi: float) -> float | None:
    if isinstance(v, bool) or not isinstance(v, int | float):
        return None
    f = float(v)
    return f if math.isfinite(f) and lo <= f <= hi else None


def _obj(v) -> dict:
    return v if isinstance(v, dict) else {}


def _bool(v) -> bool | None:
    return v if isinstance(v, bool) else None


def parse_telemetry(raw: bytes | str) -> dict | None:
    """Ölçümler sözlüğü (yalnızca gelen alanlar). JSON nesnesi değilse None."""
    try:
        d = json.loads(raw)
    except (ValueError, UnicodeDecodeError):
        return None
    if not isinstance(d, dict):
        return None
    ic = _obj(d.get("ic"))
    ses = _obj(d.get("ses"))
    hava = _obj(d.get("hava"))
    out: dict = {
        "temp": _num(ic.get("sicaklik_c"), -40, 85),
        "hum": _num(ic.get("nem_yuzde"), 0, 100),
        "co2": _num(hava.get("eco2_ppm"), 0, 10_000),
        "noise": _num(ses.get("db_spl_tahmini"), 0, 140),
        "lux": _num(d.get("isik_lux"), 0, 100_000),
        "room_temp": _num(d.get("dis_sicaklik_c"), -55, 125),
        "duct_temp": _num(d.get("menfez_sicaklik_c"), -55, 125),
    }
    out = {k: v for k, v in out.items() if v is not None}
    if hava and hava.get("isinma_tamam") is False:
        out["warmup"] = True
        out.pop("co2", None)  # ısınırken CO₂ güvenilir değil
    w1, w2 = _bool(d.get("pencere_1_acik")), _bool(d.get("pencere_2_acik"))
    if w1 is not None or w2 is not None:
        out["windows_open"] = int(bool(w1)) + int(bool(w2))
    activity = ses.get("etkinlik")
    if isinstance(activity, str) and activity in ("sessiz", "ders", "hareketli", "belirsiz"):
        out["activity"] = activity
    rssi = _num(d.get("rssi"), -127, -1)
    if rssi is not None:
        out["rssi"] = int(rssi)
    return out
