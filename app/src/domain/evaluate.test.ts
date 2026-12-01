import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { evaluate } from './evaluate';
import { DEFAULT_THRESHOLDS } from './thresholds';
import type { Telemetry } from './types';

const now = Date.now();
const base: Telemetry = {
  ts: now,
  device: 'test',
  temp: 22,
  hum: 45,
  co2: 650,
  noise: 45,
  lux: 450,
  window: false,
  door: false,
  fan: { mode: 'auto', duty: 0, rpm: 0 },
};
const run = (t: Partial<Telemetry>, people = 20) =>
  evaluate({ telemetry: { ...base, ...t }, occupancy: { ts: now, count: people }, thresholds: DEFAULT_THRESHOLDS, now });

describe('evaluate', () => {
  it('ideal ortamda olumlu geri bildirim verir', () => {
    const ev = run({});
    assert.equal(ev.severity, 'good');
    assert.equal(ev.advice[0]?.id, 'all-good');
    assert.ok((ev.score ?? 0) >= 90);
  });

  it('yüksek CO₂ için havalandırma ister', () => {
    const ev = run({ co2: 1650 });
    assert.equal(ev.severity, 'critical');
    assert.equal(ev.advice[0]?.id, 'co2-critical');
    assert.match(ev.advice[0]!.detail, /Pencereleri/);
  });

  it('pencere zaten açıksa farklı öneri verir', () => {
    const ev = run({ co2: 1650, window: true });
    assert.match(ev.advice[0]!.detail, /kapıyı/);
  });

  it('gürültüyü kademeli değerlendirir', () => {
    assert.equal(run({ noise: 63 }).advice[0]?.id, 'noise-warn');
    assert.equal(run({ noise: 75 }).advice[0]?.id, 'noise-critical');
  });

  it('boş sınıfta ışık uyarısı verir', () => {
    const ev = run({ lux: 500 }, 0);
    assert.ok(ev.advice.some((a) => a.id === 'empty-lights'));
  });

  it('kapasite aşımını bildirir', () => {
    assert.ok(run({}, 40).advice.some((a) => a.id === 'capacity'));
  });

  it('bayat veride sensör uyarısı verir', () => {
    const ev = evaluate({ telemetry: { ...base, ts: now - 60_000 }, thresholds: DEFAULT_THRESHOLDS, now });
    assert.ok(ev.advice.some((a) => a.id === 'stale'));
  });

  it('eksik sensör değerinde yanlış öneri üretmez', () => {
    const ev = run({ co2: Number.NaN, noise: Number.NaN });
    assert.ok(ev.advice.some((a) => a.id === 'sensor-missing'));
    assert.ok(!ev.advice.some((a) => a.id.startsWith('co2') || a.id.startsWith('noise')));
    assert.ok(ev.score !== null && Number.isFinite(ev.score));
  });

  it('veri yokken bekleme durumunu döndürür', () => {
    const ev = evaluate({ thresholds: DEFAULT_THRESHOLDS, now });
    assert.equal(ev.score, null);
    assert.equal(ev.advice[0]?.id, 'no-data');
  });
});

describe('ortam skoru', () => {
  it('kritik durumda iyi görünmez', () => {
    const ev = run({ co2: 1800 });
    assert.ok((ev.score ?? 100) <= 45);
  });
});
