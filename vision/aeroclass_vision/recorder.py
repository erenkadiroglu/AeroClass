"""Kayıt ve rapor servisi: broker'daki ölçümleri SQLite veritabanına yazar, raporları hesaplayıp geri yayımlar.

Kamera servisiyle birlikte sınıf bilgisayarında çalışır (ayrı bir MQTT bağlantısıyla); kamera olmadan tek başına da
çalıştırılabilir:

    python -m aeroclass_vision.recorder            # kaydı başlat
    python -m aeroclass_vision.recorder rapor      # bugünün raporunu terminale yaz
    python -m aeroclass_vision.recorder csv        # son 7 günün dakikalık ölçümlerini CSV'ye aktar

Yayımlanan (retained) raporlar — uygulama ve web paneli "Raporlar" ekranında gösterir:

    <önek>/<oda>/report/day       bugünün karnesi (5 dk'da bir güncellenir)
    <önek>/<oda>/report/lessons   bugünün dersleri (ders raporları)
    <önek>/<oda>/report/week      son 7 gün + doluluk çizelgesi
    <önek>/<oda>/status/recorder  servis durumu (LWT ile çevrimdışı)
"""

from __future__ import annotations

import argparse
import csv
import json
import logging
import os
import signal
import threading
import time
from collections import Counter
from datetime import datetime, timedelta

from .config import Config, load_mqtt_config
from .db import Database
from .fwparse import parse_telemetry, parse_topic
from .reports import TH, _n, day_report, detect_lessons, lesson_report, week_report

log = logging.getLogger("aeroclass.recorder")

RECORDER_VERSION = "kayit-1.0"
# Raporların yeniden hesaplanıp yayımlanma aralığı (sn)
REPORT_INTERVAL_S = 300
# Dakika bittikten sonra geç gelen mesajlar için bekleme (sn)
MINUTE_GRACE_S = 5
# Bir dersin "sürüyor" sayılması için son dakikasının bu kadar yakın olması gerekir (sn)
ONGOING_S = 3 * 60

# Raporlarda zaman alanları epoch sn olarak hesaplanır; uygulamalar ms bekler.
_TIME_KEYS = {"start", "end", "max_t", "peak_t", "day_start", "since", "generated"}


def to_ms(obj):
    """Rapor sözlüğündeki zaman alanlarını (sn) ms'ye çevirir."""
    if isinstance(obj, dict):
        return {k: (int(v * 1000) if k in _TIME_KEYS and isinstance(v, int | float) else to_ms(v)) for k, v in obj.items()}
    if isinstance(obj, list):
        return [to_ms(v) for v in obj]
    return obj


def day_bounds(t: float) -> tuple[int, int]:
    d = datetime.fromtimestamp(t).replace(hour=0, minute=0, second=0, microsecond=0)
    return int(d.timestamp()), int((d + timedelta(days=1)).timestamp())


class MinuteAggregator:
    """Mesajları dakikalık sınıf değerine çevirir. Birleştirme kuralları uygulamadaki `combineNodes` ile aynı:
    CO₂ ve ses en kötü (en yüksek) düğümden, diğerleri düğüm ortalamalarının ortalaması."""

    METRICS = ("co2", "temp", "hum", "room_temp", "duct_temp", "noise", "lux", "windows_open")

    def __init__(self) -> None:
        self.minute: int | None = None
        self._reset()

    def _reset(self) -> None:
        self.acc: dict[str, dict[str, list[float]]] = {}
        self.noise_max: float | None = None
        self.people: list[float] = []
        self.activity: Counter[str] = Counter()

    def _roll(self, t: float) -> tuple[int, dict] | None:
        m = int(t // 60 * 60)
        if self.minute is None:
            self.minute = m
            return None
        if m <= self.minute:
            return None
        done = self.finish()
        self.minute = m
        return done

    def finish(self) -> tuple[int, dict] | None:
        """Geçerli dakikayı kapatır: `(dakika başı, satır)`; veri yoksa None."""
        if self.minute is None:
            return None
        row: dict = {}
        per_node = {node: {k: sum(v) / len(v) for k, v in metrics.items() if v} for node, metrics in self.acc.items()}
        for k in self.METRICS:
            vals = [m[k] for m in per_node.values() if k in m]
            if not vals:
                continue
            row[k] = max(vals) if k in ("co2", "noise") else sum(vals) / len(vals)
        if self.noise_max is not None:
            row["noise_max"] = self.noise_max
        if self.people:
            row["people"] = sum(self.people) / len(self.people)
        if self.activity:
            row["activity"] = self.activity.most_common(1)[0][0]
        row["nodes"] = len(per_node)
        t = self.minute
        has_data = bool(per_node) or bool(self.people)
        self._reset()
        return (t, row) if has_data else None

    def add_telemetry(self, t: float, node: str, m: dict) -> tuple[int, dict] | None:
        done = self._roll(t)
        node_acc = self.acc.setdefault(node, {})
        for k in self.METRICS:
            if m.get(k) is not None:
                node_acc.setdefault(k, []).append(float(m[k]))
        if m.get("noise") is not None:
            self.noise_max = m["noise"] if self.noise_max is None else max(self.noise_max, m["noise"])
        if m.get("activity"):
            self.activity[m["activity"]] += 1
        return done

    def add_people(self, t: float, count: int) -> tuple[int, dict] | None:
        done = self._roll(t)
        self.people.append(float(count))
        return done

    def due(self, now: float) -> bool:
        return self.minute is not None and now >= self.minute + 60 + MINUTE_GRACE_S


class Recorder:
    """MQTT mesajlarını veritabanına yazar ve raporları yayımlar. `publish(topic, payload_dict)` verilmezse yayımlamaz
    (testler ve `--no-mqtt`)."""

    def __init__(self, cfg: Config, db: Database, publish=None, clock=time.time) -> None:
        self.cfg = cfg
        self.db = db
        self.publish = publish
        self.clock = clock
        self.agg = MinuteAggregator()
        self.base = cfg.base
        self.occupancy_topic = f"{self.base}/occupancy"
        self.report_topics = {k: f"{self.base}/report/{k}" for k in ("day", "lessons", "week")}
        self.status_topic = f"{self.base}/status/recorder"
        self._lock = threading.Lock()
        self._last_report = 0.0
        self._last_prune = 0.0
        self._lesson_open = False
        # Son yayımlanan raporda hiç kayıt yoksa ilk dakika yazılınca beklemeden yeniden yayımlanır.
        self._report_empty = True

    # ---- Gelen mesajlar ----

    def handle(self, topic: str, payload: bytes, now: float | None = None) -> None:
        now = self.clock() if now is None else now
        with self._lock:
            done = None
            if topic == self.occupancy_topic:
                done = self._on_occupancy(payload, now)
            elif self.cfg.sensor_root:
                route = parse_topic(topic, self.cfg.sensor_root)
                if route and route[1] == "telemetri":
                    m = parse_telemetry(payload)
                    if m:
                        self.db.add_raw(now, route[0], m)
                        done = self.agg.add_telemetry(now, route[0], m)
            if done:
                self._store_minute(*done)

    def _on_occupancy(self, payload: bytes, now: float):
        try:
            d = json.loads(payload)
        except (ValueError, UnicodeDecodeError):
            return None
        if not isinstance(d, dict) or not isinstance(d.get("count"), int) or isinstance(d.get("count"), bool) or not 0 <= d["count"] <= 500:
            return None
        conf = d.get("confidence") if isinstance(d.get("confidence"), int | float) else None
        self.db.add_people(now, d["count"], conf)
        return self.agg.add_people(now, d["count"])

    def _store_minute(self, t: int, row: dict) -> None:
        self.db.put_minute(t, row)
        if self._report_empty:
            self._last_report = 0.0

    # ---- Zamanlayıcı ----

    def tick(self, now: float | None = None) -> None:
        """5 sn'de bir çağrılır: biten dakikayı yazar, gerekirse raporları yayımlar, eski ham kayıtları siler."""
        now = self.clock() if now is None else now
        with self._lock:
            if self.agg.due(now):
                done = self.agg.finish()
                self.agg.minute = None
                if done:
                    self._store_minute(*done)
            self.db.commit()
        if now - self._last_report >= REPORT_INTERVAL_S or self._lesson_changed(now):
            self.publish_reports(now)
        if now - self._last_prune >= 6 * 3600:
            self._last_prune = now
            self.db.prune(now)

    def _lesson_changed(self, now: float) -> bool:
        """Ders başlayınca/bitince raporu beklemeden yenile."""
        rows = self.db.minutes(int(now) - 30 * 60, int(now) + 60)
        lessons = detect_lessons(rows)
        open_now = bool(lessons) and lessons[-1][1] >= now - ONGOING_S
        changed = open_now != self._lesson_open
        self._lesson_open = open_now
        return changed

    # ---- Raporlar ----

    def build_reports(self, now: float) -> dict[str, dict]:
        start, end = day_bounds(now)
        rows = self.db.minutes(start, end)
        generated = int(now)
        day = (
            day_report(rows, start, TH)
            if rows
            else {"date": datetime.fromtimestamp(start).strftime("%Y-%m-%d"), "day_start": start, "minutes": 0}
        )
        by_t = {int(r["t"]): r for r in rows}
        lessons = []
        for a, b in detect_lessons(rows):
            lr = lesson_report([by_t[t] for t in range(a, b + 60, 60) if t in by_t], TH)
            lr["ongoing"] = b >= now - ONGOING_S
            lessons.append(lr)
        week_rows = self.db.minutes(int((datetime.fromtimestamp(start) - timedelta(days=6)).timestamp()), end)
        week = week_report(week_rows, start, TH)
        stamp = {"v": 1, "generated": generated}
        return {
            "day": to_ms({**stamp, **day}),
            "lessons": to_ms({**stamp, "date": day["date"], "lessons": lessons[-10:]}),
            "week": to_ms({**stamp, **week}),
        }

    def publish_reports(self, now: float | None = None) -> dict[str, dict]:
        now = self.clock() if now is None else now
        self._last_report = now
        reports = self.build_reports(now)
        self._report_empty = not reports["day"].get("minutes")
        if self.publish:
            for k, payload in reports.items():
                self.publish(self.report_topics[k], payload)
            self.publish(self.status_topic, self.status(True))
        return reports

    def status(self, online: bool) -> dict:
        if not online:
            return {"online": False}
        c = self.db.counts()
        return to_ms({"online": True, "fw": RECORDER_VERSION, "minutes": c["minutes"], "since": c["since"], "generated": int(self.clock())})


# ---- MQTT ----


class RecorderService:
    """Kaydediciyi broker'a bağlar ve zamanlayıcıyı çalıştırır (kendi iş parçacıklarında)."""

    def __init__(self, cfg: Config, db_path: str) -> None:
        import paho.mqtt.client as mqtt

        from .mqtt_link import configure_client, explain_refusal

        self.cfg = cfg
        self.db = Database(db_path)
        self._explain = explain_refusal
        self.stop_event = threading.Event()
        c = mqtt.Client(mqtt.CallbackAPIVersion.VERSION2, client_id=f"aeroclass-kayit-{cfg.room}-{os.getpid()}")
        configure_client(c, cfg)
        self.recorder = Recorder(cfg, self.db, publish=self._publish)
        c.will_set(self.recorder.status_topic, json.dumps({"online": False}), qos=1, retain=True)
        c.on_connect = self._on_connect
        c.on_connect_fail = lambda _c, _u: log.warning(
            "Kayıt servisi broker'a ulaşamıyor (%s:%s), yeniden deneniyor", cfg.mqtt_host, cfg.mqtt_port
        )
        c.on_message = lambda _c, _u, msg: self.recorder.handle(msg.topic, msg.payload)
        c.reconnect_delay_set(min_delay=1, max_delay=10)
        self.client = c
        self.connected = False
        self._timer = threading.Thread(target=self._loop, name="recorder", daemon=True)

    def _publish(self, topic: str, payload: dict) -> None:
        if self.connected:
            self.client.publish(topic, json.dumps(payload, ensure_ascii=False, separators=(",", ":")), qos=1, retain=True)

    def _on_connect(self, _c, _u, _flags, reason, _props) -> None:
        if reason.is_failure:
            log.error("Kayıt servisi broker'a bağlanamadı: %s", self._explain(reason))
            return
        self.connected = True
        topics = [(self.recorder.occupancy_topic, 0)]
        if self.cfg.sensor_root:
            topics.append((f"{self.cfg.sensor_root}/#", 0))
        self.client.subscribe(topics)
        log.info(
            "Kayıt servisi bağlı; veritabanı: %s (%s dakika kayıtlı)", self.db.path, f"{self.db.counts()['minutes']:,}".replace(",", ".")
        )
        self.recorder.publish_reports()

    def _loop(self) -> None:
        while not self.stop_event.wait(5):
            try:
                self.recorder.tick()
            except Exception:  # Rapor hatası kaydı durdurmasın
                log.exception("Kayıt/rapor hatası")

    def start(self) -> RecorderService:
        self.client.connect_async(self.cfg.mqtt_host, self.cfg.mqtt_port, keepalive=30)
        self.client.loop_start()
        self._timer.start()
        return self

    def close(self) -> None:
        self.stop_event.set()
        try:
            with self.recorder._lock:
                done = self.recorder.agg.finish()
                if done:
                    self.db.put_minute(*done)
            if self.connected:
                self.recorder.publish_reports()
                self.client.publish(self.recorder.status_topic, json.dumps({"online": False}), qos=1, retain=True).wait_for_publish(2)
        finally:
            self.client.disconnect()
            self.client.loop_stop()
            self.db.close()


# ---- Komut satırı ----


def print_report(db: Database, day: str | None) -> None:
    t = datetime.strptime(day, "%Y-%m-%d").timestamp() if day else time.time()
    start, end = day_bounds(t)
    rows = db.minutes(start, end)
    if not rows:
        print(f"{datetime.fromtimestamp(start):%d.%m.%Y} için kayıt yok.")
        return
    rep = day_report(rows, start, TH)
    hm = lambda s: datetime.fromtimestamp(s).strftime("%H:%M")  # noqa: E731
    g = rep["grade"]
    print(f"\nAeroClass günlük rapor — {datetime.fromtimestamp(start):%d.%m.%Y}")
    print(f"Kayıtlı süre: {rep['minutes']} dk · Ortam notu: {g['letter']} ({g['label']}, skor {_n(rep['score'] or 0)})\n")
    for line in rep["highlights"]:
        print(f"  • {line}")
    if rep["lessons"]:
        print("\nDersler:")
        for les in rep["lessons"]:
            span = f"{hm(les['start'])}–{hm(les['end'])}"
            print(f"  {span}  {les['duration_min']} dk  not {les['grade']['letter']}  skor {_n(les['score'] or 0)}")
    if rep["violations"]:
        print("\nEşik ihlalleri:")
        for v in rep["violations"]:
            print(f"  {hm(v['start'])}–{hm(v['end'])}  {v['label']}: {v['minutes']} dk, en kötü {_n(v['peak'])} {v['unit']}")
    print()


CSV_COLUMNS = [
    ("co2", "CO2 (ppm)", 0), ("temp", "Sıcaklık (°C)", 1), ("hum", "Nem (%)", 0), ("room_temp", "Sınıf termometresi (°C)", 1),
    ("duct_temp", "Klima menfezi (°C)", 1), ("noise", "Gürültü (dB)", 0), ("noise_max", "Gürültü tepe (dB)", 0), ("lux", "Işık (lx)", 0),
    ("people", "Kişi", 1), ("windows_open", "Açık pencere", 1), ("activity", "Ses etkinliği", None),
]  # fmt: skip


def export_csv(db: Database, days: int, path: str) -> int:
    """Son `days` günün dakikalık kayıtlarını Excel'in Türkçe ayarına uygun CSV'ye (`;`, ondalık virgül) yazar."""
    end = int(time.time()) + 60
    rows = db.minutes(end - days * 86400, end)
    with open(path, "w", newline="", encoding="utf-8-sig") as f:
        w = csv.writer(f, delimiter=";")
        w.writerow(["Zaman", *(label for _, label, _ in CSV_COLUMNS)])
        for r in rows:
            cells = [datetime.fromtimestamp(r["t"]).strftime("%Y-%m-%d %H:%M")]
            for key, _, dec in CSV_COLUMNS:
                v = r.get(key)
                cells.append("" if v is None else v if dec is None else f"{v:.{dec}f}".replace(".", ","))
            w.writerow(cells)
    return len(rows)


def record_db_path() -> str:
    return os.getenv("RECORD_DB", "").strip() or "data/aeroclass.db"


def main(argv: list[str] | None = None) -> None:
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s", datefmt="%H:%M:%S")
    ap = argparse.ArgumentParser(description="AeroClass kayıt ve rapor servisi")
    sub = ap.add_subparsers(dest="cmd")
    r = sub.add_parser("rapor", help="Günlük raporu terminale yazar")
    r.add_argument("--tarih", help="YYYY-AA-GG (varsayılan bugün)")
    c = sub.add_parser("csv", help="Dakikalık ölçümleri CSV dosyasına aktarır")
    c.add_argument("--gun", type=int, default=7, help="Kaç günlük (varsayılan 7)")
    c.add_argument("--cikti", default="olcumler.csv")
    args = ap.parse_args(argv)

    cfg = load_mqtt_config()
    path = record_db_path()
    if path == "0":
        raise SystemExit("RECORD_DB=0: kayıt kapalı (.env)")
    if args.cmd == "rapor":
        print_report(Database(path), args.tarih)
        return
    if args.cmd == "csv":
        n = export_csv(Database(path), args.gun, args.cikti)
        print(f"{n} dakikalık kayıt yazıldı: {args.cikti}")
        return

    svc = RecorderService(cfg, path).start()
    stop = threading.Event()
    signal.signal(signal.SIGINT, lambda *_: stop.set())
    signal.signal(signal.SIGTERM, lambda *_: stop.set())
    log.info("Kayıt servisi çalışıyor (durdurmak için Ctrl+C)")
    try:
        while not stop.wait(1):
            pass
    finally:
        svc.close()


if __name__ == "__main__":
    main()
