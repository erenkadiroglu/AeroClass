import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { scoreLabel } from './evaluate';
import { freshness } from './freshness';
import { metricGoodBand, metricTarget, SEVERITY_LABEL } from './metrics';
import { missingReason } from './missing';
import { DEFAULT_THRESHOLDS } from './thresholds';
import type { Telemetry } from './types';

const NOW = 1_800_000_000_000;
const tele = (extra: Partial<Telemetry> = {}): Telemetry => ({ ts: NOW, device: 'x', temp: NaN, hum: NaN, co2: NaN, noise: NaN, lux: NaN, ...extra });

describe('eksik değerin nedeni', () => {
  it('çevrimdışı ve hiç veri göndermeyen düğümleri ayırır', () => {
    const r = missingReason('co2', { now: NOW, sensors: {}, nodes: { sol: { online: false, ts: NOW } } });
    assert.equal(r, 'Sol düğüm çevrimdışı · Sağ düğümden veri gelmedi');
  });
  it('eski paketi süreyle, arızayı sensör adıyla, ısınmayı ayrıca söyler', () => {
    const r = missingReason('roomTemp', { now: NOW, sensors: { sol: { telemetry: tele(), receivedAt: NOW - 3 * 60_000 } }, nodes: {} });
    assert.equal(r, "Sol düğüm 3 dk'dır veri göndermiyor");
    const f = missingReason('lux', {
      now: NOW,
      sensors: { sol: { telemetry: tele(), receivedAt: NOW }, sag: { telemetry: tele(), receivedAt: NOW } },
      nodes: { sol: { online: true, ts: NOW, health: { bh1750: 'bulunamadi' } }, sag: { online: true, ts: NOW, health: { bh1750: 'bulunamadi' } } },
    });
    assert.equal(f, 'BH1750 arızalı (bulunamadı)');
    const w = missingReason('co2', { now: NOW, sensors: { sol: { telemetry: tele({ warmup: true }), receivedAt: NOW }, sag: { telemetry: tele({ warmup: true }), receivedAt: NOW } }, nodes: {} });
    assert.equal(w, 'MQ-135 ısınıyor (~3 dk)');
  });
});

describe('ortak dil', () => {
  it('skor etiketi ölçümlerle aynı dört kelimeyi kullanır', () => {
    assert.deepEqual([90, 72, 60, 40, 10].map(scoreLabel), ['İyi', 'İyi', 'Dikkat', 'Kötü', 'Kritik']);
    assert.deepEqual(Object.values(SEVERITY_LABEL), ['İyi', 'Dikkat', 'Kötü', 'Kritik']);
  });
  it('hedef ve iyi aralık eşik ayarlarından gelir', () => {
    assert.equal(metricTarget('co2', DEFAULT_THRESHOLDS), 'Hedef: 1.000 ppm altı');
    assert.equal(metricTarget('temp', DEFAULT_THRESHOLDS), 'Hedef: 20–26 °C');
    assert.equal(metricTarget('people', DEFAULT_THRESHOLDS), undefined);
    assert.deepEqual(metricGoodBand('lux', DEFAULT_THRESHOLDS), { min: 300 });
  });
});

it('freshness: canlı, bayat, simülasyon ve bağlantı yok', () => {
  const now = 1_000_000;
  assert.deepEqual(freshness('online', 'mqtt', now - 3_000, now), { tone: 'live', label: 'Canlı', detail: 'son veri 3 sn önce' });
  assert.equal(freshness('online', 'mqtt', now - 120_000, now).tone, 'stale');
  assert.equal(freshness('online', 'mqtt', now - 120_000, now).detail, 'son veri 2 dk önce');
  assert.equal(freshness('online', 'mqtt', 0, now).detail, 'veri bekleniyor');
  assert.equal(freshness('online', 'simulation', now, now).label, 'Simülasyon');
  assert.equal(freshness('offline', 'mqtt', now, now).tone, 'down');
  assert.equal(freshness('reconnecting', 'mqtt', now, now).tone, 'wait');
});
