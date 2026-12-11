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
    assert.match(ev.advice[0]!.detail, /açık tutun/);
    assert.doesNotMatch(ev.advice[0]!.detail, /kapı/i);
  });

  it('hava tazelenip sınıf soğuyunca pencereyi kapatmayı önerir', () => {
    assert.ok(run({ window: true, co2: 520, temp: 20.5 }).advice.some((a) => a.id === 'window-close'));
    // Sınıf hâlâ sıcaksa ya da hava tazelenmediyse önerilmez.
    assert.ok(!run({ window: true, co2: 520, temp: 23 }).advice.some((a) => a.id === 'window-close'));
    assert.ok(!run({ window: true, co2: 950, temp: 20.5 }).advice.some((a) => a.id === 'window-close'));
  });

  it('dışarısı soğuksa havalandırma bitince sınıf henüz soğumadan pencereyi kapatmayı önerir', () => {
    const ev = run({ window: true, co2: 520, temp: 23, outTemp: 6 });
    const a = ev.advice.find((x) => x.id === 'window-close');
    assert.ok(a);
    assert.match(a.detail, /Dışarısı 6/);
    assert.ok(!run({ window: true, co2: 520, temp: 23, outTemp: 18 }).advice.some((x) => x.id === 'window-close'));
  });

  it('sınıf sıcak ve dışarısı serinse pencereyi açmayı önerir', () => {
    const a = run({ window: false, temp: 27.5, outTemp: 15 }).advice.find((x) => x.id === 'temp-high');
    assert.ok(a);
    assert.match(a.detail, /Dışarısı 15/);
  });

  it('boş sınıfta açık pencereyi hatırlatır', () => {
    assert.ok(run({ window: true }, 0).advice.some((a) => a.id === 'empty-window'));
    assert.ok(!run({ window: false }, 0).advice.some((a) => a.id === 'empty-window'));
  });

  it('pencere bilgisi yokken (sensör bildirmedi) öneriler kapalı pencere varsayar, hata vermez', () => {
    const ev = run({ window: undefined, co2: 1650 });
    assert.equal(ev.advice[0]?.id, 'co2-critical');
    assert.match(ev.advice[0]!.detail, /Pencereleri/);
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

describe('evaluate — kamera ve kişi sayımı', () => {
  const vision = { online: true, ts: now, camera: 'ok' as const };
  const runCam = (camera: 'ok' | 'no_signal', people: number, lowLight = false) =>
    evaluate({
      telemetry: { ...base, lux: 450 },
      occupancy: { ts: now - 1000, count: people, lowLight },
      vision: { ...vision, camera },
      thresholds: DEFAULT_THRESHOLDS,
      now,
    });

  it('kamera görüntüsü yokken uyarır ve kişi sayısını kullanmaz', () => {
    const ev = runCam('no_signal', 0);
    assert.ok(ev.advice.some((a) => a.id === 'camera-lost'));
    assert.equal(ev.metric.people, undefined);
    // Son sayı 0 olsa bile "sınıf boş, ışıklar açık" denmemeli: kişi sayısı bilinmiyor.
    assert.ok(!ev.advice.some((a) => a.id === 'empty-lights'));
  });

  it('kamera varken boş sınıf önerisi çalışır', () => {
    assert.ok(runCam('ok', 0).advice.some((a) => a.id === 'empty-lights'));
  });

  it('kapasite uyarısı eski sayıyla tetiklenmez', () => {
    assert.ok(!runCam('no_signal', 45).advice.some((a) => a.id === 'capacity'));
    assert.ok(runCam('ok', 45).advice.some((a) => a.id === 'capacity'));
  });

  it('az ışıkta güvenilirlik uyarısı verir', () => {
    assert.ok(runCam('ok', 12, true).advice.some((a) => a.id === 'camera-low-light'));
    assert.ok(!runCam('ok', 12, false).advice.some((a) => a.id === 'camera-low-light'));
  });

  it('servis çökünce (LWT) uyarır', () => {
    const ev = evaluate({
      telemetry: base,
      occupancy: { ts: now - 1000, count: 10 },
      vision: { online: false, ts: now },
      thresholds: DEFAULT_THRESHOLDS,
      now,
    });
    assert.ok(ev.advice.some((a) => a.id === 'vision-offline'));
  });

  it('kamera hiç kurulmamışsa (veri yok) uyarı üretmez', () => {
    const ev = evaluate({ telemetry: base, thresholds: DEFAULT_THRESHOLDS, now });
    assert.ok(!ev.advice.some((a) => a.id === 'vision-offline' || a.id === 'camera-lost'));
  });

  it('ESP32 verisi yokken de kamera uyarısı görünür', () => {
    const ev = evaluate({ vision: { ...vision, camera: 'no_signal' }, thresholds: DEFAULT_THRESHOLDS, now });
    assert.ok(ev.advice.some((a) => a.id === 'camera-lost'));
  });
});
