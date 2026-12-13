"""Kayıt ve rapor servisi: telemetri ayrıştırma, dakikalık birleştirme, raporlar, yayımlanan mesajlar."""

import json
from datetime import datetime

from aeroclass_vision.config import Config
from aeroclass_vision.db import Database
from aeroclass_vision.fwparse import parse_telemetry, parse_topic
from aeroclass_vision.recorder import MinuteAggregator, Recorder, export_csv, to_ms
from aeroclass_vision.reports import (
    comfort_score,
    day_report,
    detect_lessons,
    grade,
    lesson_report,
    occupancy_schedule,
    severity,
    violations,
    week_report,
)

ROOT = "aeroforge/aeroclass/d101"
# Yerel saatle 2026-12-14 Pazartesi 09:00
T0 = int(datetime(2026, 12, 14, 9, 0).timestamp())


def tele(**kw) -> bytes:
    """Düğüm yazılımı biçiminde telemetri."""
    d: dict = {"dugum": "sol-01", "rssi": -60}
    if "co2" in kw:
        d["hava"] = {"eco2_ppm": kw["co2"], "isinma_tamam": True}
    if "temp" in kw:
        d["ic"] = {"sicaklik_c": kw["temp"], "nem_yuzde": kw.get("hum", 45)}
    if "noise" in kw:
        d["ses"] = {"db_spl_tahmini": kw["noise"], "etkinlik": kw.get("act", "ders")}
    if "lux" in kw:
        d["isik_lux"] = kw["lux"]
    if "win" in kw:
        d["pencere_1_acik"], d["pencere_2_acik"] = kw["win"]
    return json.dumps(d).encode()


def rows(n: int, start: int = T0, **fields) -> list[dict]:
    """`n` dakikalık satır; alan değeri sabit ya da dakika → değer fonksiyonu."""
    out = []
    for i in range(n):
        r = {"t": start + i * 60}
        for k, v in fields.items():
            val = v(i) if callable(v) else v
            if val is not None:
                r[k] = val
        out.append(r)
    return out


# ---- Ayrıştırma ----


def test_parse_topic_and_telemetry():
    assert parse_topic(f"{ROOT}/sag-01/telemetri", ROOT) == ("sag", "telemetri")
    assert parse_topic(f"{ROOT}/kamera-01/telemetri", ROOT) is None
    assert parse_topic("baska/sag-01/telemetri", ROOT) is None
    m = parse_telemetry(tele(co2=812, temp=22.5, noise=48, lux=420, win=(True, False)))
    assert m == {"co2": 812.0, "temp": 22.5, "hum": 45.0, "noise": 48.0, "lux": 420.0, "windows_open": 1, "activity": "ders", "rssi": -60}


def test_parse_telemetry_ignores_bad_fields_and_warmup():
    raw = json.dumps({"ic": {"sicaklik_c": "abc", "nem_yuzde": 150}, "hava": {"eco2_ppm": 900, "isinma_tamam": False}, "isik_lux": None})
    assert parse_telemetry(raw) == {"warmup": True}
    assert parse_telemetry(b"[1,2]") is None
    assert parse_telemetry(b"{bozuk") is None


# ---- Dakikalık birleştirme ----


def test_aggregator_combines_nodes_like_app():
    a = MinuteAggregator()
    a.add_telemetry(T0 + 1, "sol", {"co2": 900, "lux": 400, "noise": 50, "windows_open": 1})
    a.add_telemetry(T0 + 5, "sag", {"co2": 700, "lux": 200, "noise": 62, "temp": 22})
    a.add_telemetry(T0 + 20, "sol", {"co2": 1000, "lux": 420, "noise": 48, "windows_open": 1})
    a.add_people(T0 + 30, 20)
    a.add_people(T0 + 35, 22)
    t, row = a.add_telemetry(T0 + 61, "sol", {"co2": 950})
    assert t == T0
    assert row["co2"] == 950  # sol ortalaması 950, sağ 700 → en kötü
    assert row["noise"] == 62  # en yüksek
    assert row["noise_max"] == 62
    assert row["lux"] == (410 + 200) / 2  # düğüm ortalamalarının ortalaması
    assert row["people"] == 21
    assert row["windows_open"] == 1
    assert row["nodes"] == 2


# ---- Raporlar ----


def test_severity_and_score_match_app():
    assert severity("co2", 1000) == "serious"
    assert severity("co2", 799) == "good"
    assert severity("temp", 19.5) == "serious"
    assert severity("lux", 140) == "serious"
    # Uygulamadaki comfortScore ile aynı örnek (TS: Math.round(82,5) = 83): CO₂ 1300 ppm → alt puan 50, ağırlık 0,35
    s = comfort_score({"co2": 1300, "noise": 50, "temp": 23, "hum": 45, "lux": 400, "people": 20})
    assert abs(s - 82.5) < 1e-9
    assert grade(90)["letter"] == "A"
    assert grade(None)["letter"] == "—"


def test_detect_lessons_merges_short_gaps_and_drops_short_sessions():
    # 40 dk ders (ortasında 3 dk kamera boşluğu), 30 dk boş, 10 dk kısa toplanma
    people = [25] * 18 + [None] * 3 + [25] * 19 + [0] * 30 + [5] * 10
    r = rows(len(people), people=lambda i: people[i], activity="sessiz")
    lessons = detect_lessons(r)
    assert lessons == [(T0, T0 + 39 * 60)]


def test_detect_lessons_falls_back_to_sound_activity_without_camera():
    r = rows(20, activity="ders")
    assert detect_lessons(r) == [(T0, T0 + 19 * 60)]


def test_violations_runs_and_peaks():
    co2 = [800] * 5 + [1100, 1300, 1600, 1200] + [900] * 5 + [1050]
    v = violations(rows(len(co2), co2=lambda i: co2[i]))
    assert len(v) == 1  # sondaki tek dakikalık aşım sayılmaz
    assert v[0]["metric"] == "co2"
    assert v[0]["minutes"] == 4
    assert v[0]["peak"] == 1600
    assert v[0]["severity"] == "critical"


def test_lux_violation_only_when_occupied():
    r = rows(10, lux=100, people=lambda i: 0 if i < 5 else 20)
    v = violations(r)
    assert [x["minutes"] for x in v] == [5]


def test_lesson_report_content():
    r = rows(45, co2=lambda i: 700 + 15 * i, temp=22.0, hum=40, noise=52, lux=380, people=lambda i: 20 + (i == 30) * 6,
             windows_open=lambda i: 1 if 35 <= i < 40 else 0, duct_temp=36.0, room_temp=21.0)  # fmt: skip
    rep = lesson_report(r)
    assert rep["duration_min"] == 45
    assert rep["occupancy"]["max"] == 26
    assert rep["occupancy"]["max_t"] == T0 + 30 * 60
    assert rep["ventilation"] == {"openings": 1, "open_minutes": 5}
    assert rep["energy"]["hvac_minutes"] == 45
    assert rep["energy"]["hvac_waste_minutes"] == 5  # pencere açıkken
    assert rep["metrics"]["co2"]["max"] == 1360
    assert rep["violations"][0]["metric"] == "co2"
    assert any("Pencere 1 kez açıldı" in h for h in rep["highlights"])


def test_day_and_week_reports():
    day = rows(60, co2=600, temp=22, people=lambda i: 15 if i < 40 else 0, lux=400)
    rep = day_report(day, T0 - 9 * 3600)
    assert rep["date"] == "2026-12-14"
    assert len(rep["lessons"]) == 1
    assert rep["lessons"][0]["duration_min"] == 40
    assert rep["energy"]["empty_lights_minutes"] == 20
    wk = week_report(day, T0 - 9 * 3600)
    assert len(wk["days"]) == 7
    assert wk["days"][-1]["lessons"] == 1
    assert wk["days"][0]["minutes"] == 0
    sch = wk["schedule"]
    assert sch["busiest"] == {"weekday": "Pzt", "hour": 9, "avg": 10.0}


def test_occupancy_schedule_grid():
    sch = occupancy_schedule(rows(120, people=10))
    assert sch["hours"][0] == 7
    mon = sch["grid"][0]
    assert mon[sch["hours"].index(9)] == 10
    assert mon[sch["hours"].index(10)] == 10
    assert mon[sch["hours"].index(8)] is None


# ---- Kaydedici (uçtan uca, bellek içi veritabanı) ----


def make_recorder():
    published: dict[str, dict] = {}
    cfg = Config(source="-", sensor_root=ROOT)
    db = Database(":memory:")
    rec = Recorder(cfg, db, publish=lambda topic, payload: published.__setitem__(topic, payload), clock=lambda: T0)
    return rec, db, published


def test_recorder_end_to_end():
    rec, db, published = make_recorder()
    for i in range(20):
        t = T0 + i * 60
        rec.handle(f"{ROOT}/sol-01/telemetri", tele(co2=700 + 20 * i, noise=50, lux=400, win=(False, False)), now=t + 5)
        rec.handle(f"{ROOT}/sag-01/telemetri", tele(temp=22, hum=40, co2=650), now=t + 8)
        rec.handle("aeroclass/sinif-101/occupancy", json.dumps({"v": 1, "ts": t, "count": 18}).encode(), now=t + 10)
    rec.handle("aeroclass/sinif-101/occupancy", b'{"count": true}', now=T0 + 20 * 60)  # geçersiz: yok sayılır
    rec.tick(now=T0 + 20 * 60 + 70)  # son dakika kapanır
    mins = db.minutes(T0, T0 + 3600)
    assert len(mins) == 20
    assert mins[0]["co2"] == 700 and mins[0]["people"] == 18 and mins[0]["nodes"] == 2
    assert db.counts()["raw"] == 40

    reports = rec.publish_reports(now=T0 + 21 * 60)
    assert set(published) == {
        "aeroclass/sinif-101/report/day",
        "aeroclass/sinif-101/report/lessons",
        "aeroclass/sinif-101/report/week",
        "aeroclass/sinif-101/status/recorder",
    }
    lessons = reports["lessons"]["lessons"]
    assert len(lessons) == 1
    assert lessons[0]["ongoing"] is True
    assert lessons[0]["start"] == T0 * 1000  # uygulamalar için ms
    assert published["aeroclass/sinif-101/status/recorder"]["minutes"] == 20
    assert reports["day"]["minutes"] == 20


def test_reports_without_data():
    rec, _db, published = make_recorder()
    reports = rec.publish_reports(now=T0)
    assert reports["day"]["minutes"] == 0
    assert reports["lessons"]["lessons"] == []
    assert published["aeroclass/sinif-101/status/recorder"]["online"] is True


def test_to_ms_converts_only_time_keys():
    assert to_ms({"start": 10, "minutes": 10, "x": [{"peak_t": 2, "peak": 2}]}) == {
        "start": 10000,
        "minutes": 10,
        "x": [{"peak_t": 2000, "peak": 2}],
    }


def test_csv_export(tmp_path, monkeypatch):
    db = Database(":memory:")
    db.put_minute(T0, {"co2": 812.4, "temp": 22.55, "people": 18.0, "activity": "ders"})
    monkeypatch.setattr("aeroclass_vision.recorder.time.time", lambda: T0 + 120)
    out = tmp_path / "o.csv"
    assert export_csv(db, 1, str(out)) == 1
    text = out.read_text(encoding="utf-8-sig").splitlines()
    assert text[0].startswith("Zaman;CO2 (ppm);Sıcaklık (°C)")
    assert text[1].startswith("2026-12-14 09:00;812;22,6;")  # ondalık virgül (Excel Türkçe)
    assert text[1].endswith(";ders")
