"""Ölçüm veritabanı (SQLite, tek dosya; kurulum ve şifre gerektirmez).

Tablolar:
- `ham`: sensör düğümlerinin her telemetri mesajı (düğüm bazında). `RAW_KEEP_DAYS` gün saklanır.
- `kisi`: kamera servisinin her kişi sayısı mesajı. `RAW_KEEP_DAYS` gün saklanır.
- `dakika`: sınıf düzeyinde dakikalık ortalamalar (raporların kaynağı). Süresiz saklanır (yılda ~30 MB).

Kamera görüntüsü hiçbir tabloya yazılmaz; yalnızca sayılar saklanır.
"""

from __future__ import annotations

import sqlite3
import threading
import time
from pathlib import Path

RAW_KEEP_DAYS = 14

MINUTE_COLUMNS = (
    "co2",
    "temp",
    "hum",
    "room_temp",
    "duct_temp",
    "noise",
    "noise_max",
    "lux",
    "people",
    "windows_open",
    "activity",
    "nodes",
)

SCHEMA = """
CREATE TABLE IF NOT EXISTS ham (
  ts REAL NOT NULL,            -- alış zamanı (epoch sn)
  node TEXT NOT NULL,          -- sol / orta / sag
  co2 REAL, temp REAL, hum REAL, room_temp REAL, duct_temp REAL, noise REAL, lux REAL,
  windows_open INTEGER, warmup INTEGER, activity TEXT, rssi INTEGER
);
CREATE INDEX IF NOT EXISTS ham_ts ON ham(ts);
CREATE TABLE IF NOT EXISTS kisi (
  ts REAL NOT NULL,
  count INTEGER NOT NULL,
  confidence REAL
);
CREATE INDEX IF NOT EXISTS kisi_ts ON kisi(ts);
CREATE TABLE IF NOT EXISTS dakika (
  t INTEGER PRIMARY KEY,       -- dakikanın başı (epoch sn)
  co2 REAL, temp REAL, hum REAL, room_temp REAL, duct_temp REAL,
  noise REAL, noise_max REAL, lux REAL,
  people REAL,                 -- ortalama kişi sayısı (kamera yoksa NULL)
  windows_open REAL,           -- ortalama açık pencere sayısı
  activity TEXT,               -- düğümlerin ses etkinliği (en sık)
  nodes INTEGER                -- o dakika veri gönderen düğüm sayısı
);
"""


class Database:
    """İş parçacığı güvenli küçük sarmalayıcı (MQTT geri çağrıları ayrı iş parçacığında çalışır)."""

    def __init__(self, path: str | Path):
        self.path = str(path)
        if self.path != ":memory:":
            Path(self.path).parent.mkdir(parents=True, exist_ok=True)
        self._lock = threading.Lock()
        self._con = sqlite3.connect(self.path, check_same_thread=False)
        self._con.row_factory = sqlite3.Row
        with self._lock:
            if self.path != ":memory:":
                # Yazarken okumayı engellemez; elektrik kesilse de dosya bozulmaz.
                self._con.execute("PRAGMA journal_mode=WAL")
            self._con.executescript(SCHEMA)
            self._con.commit()

    def close(self) -> None:
        with self._lock:
            self._con.close()

    def add_raw(self, ts: float, node: str, m: dict) -> None:
        with self._lock:
            self._con.execute(
                "INSERT INTO ham VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)",
                (ts, node, m.get("co2"), m.get("temp"), m.get("hum"), m.get("room_temp"), m.get("duct_temp"), m.get("noise"),
                 m.get("lux"), m.get("windows_open"), int(bool(m.get("warmup"))), m.get("activity"), m.get("rssi")),
            )  # fmt: skip

    def add_people(self, ts: float, count: int, confidence: float | None) -> None:
        with self._lock:
            self._con.execute("INSERT INTO kisi VALUES (?,?,?)", (ts, count, confidence))

    def put_minute(self, t: int, row: dict) -> None:
        cols = ", ".join(MINUTE_COLUMNS)
        marks = ", ".join("?" for _ in MINUTE_COLUMNS)
        with self._lock:
            self._con.execute(f"INSERT OR REPLACE INTO dakika (t, {cols}) VALUES (?, {marks})", (t, *(row.get(c) for c in MINUTE_COLUMNS)))
            self._con.commit()

    def commit(self) -> None:
        with self._lock:
            self._con.commit()

    def minutes(self, start: int, end: int) -> list[dict]:
        """`start` ≤ t < `end` arasındaki dakikalık kayıtlar (zamana göre sıralı)."""
        with self._lock:
            cur = self._con.execute("SELECT * FROM dakika WHERE t >= ? AND t < ? ORDER BY t", (start, end))
            return [{k: r[k] for k in r.keys() if r[k] is not None} for r in cur.fetchall()]

    def counts(self) -> dict:
        with self._lock:
            c = self._con.execute(
                "SELECT (SELECT COUNT(*) FROM dakika), (SELECT MIN(t) FROM dakika), (SELECT COUNT(*) FROM ham), (SELECT COUNT(*) FROM kisi)"
            ).fetchone()
        return {"minutes": c[0], "since": c[1], "raw": c[2], "people": c[3]}

    def prune(self, now: float | None = None, keep_days: int = RAW_KEEP_DAYS) -> None:
        """Ham kayıtların eskilerini siler (dakikalık ortalamalar kalır)."""
        cutoff = (now or time.time()) - keep_days * 86400
        with self._lock:
            self._con.execute("DELETE FROM ham WHERE ts < ?", (cutoff,))
            self._con.execute("DELETE FROM kisi WHERE ts < ?", (cutoff,))
            self._con.commit()
