import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { evaluate } from './evaluate';
import { DEFAULT_THRESHOLDS, withRoomCapacity } from './thresholds';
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

  it('klima ısıtırken pencere açıksa (havalandırma gerekmiyorsa) uyarır ve açık pencereyi adıyla söyler', () => {
    const a = run({ window: true, windows: [false, true], co2: 700, temp: 22.5, roomTemp: 22.6, ductTemp: 36 }).advice.find((x) => x.id === 'hvac-window');
    assert.ok(a);
    assert.match(a.title, /ısıtırken/);
    assert.match(a.detail, /Pencere 2 açık/);
    assert.match(a.detail, /menfez 36,0 °C/);
    // Hava ağırken pencere açık olmalı: klima uyarısı verilmez.
    assert.ok(!run({ window: true, co2: 1300, roomTemp: 22, ductTemp: 36 }).advice.some((x) => x.id === 'hvac-window'));
    // Klima kapalıysa (menfez ≈ sınıf) uyarı yok.
    assert.ok(!run({ window: true, co2: 700, roomTemp: 22, ductTemp: 23 }).advice.some((x) => x.id === 'hvac-window'));
  });

  it('sınıf sıcakken klima hâlâ ısıtıyorsa klimayı kısmayı önerir', () => {
    const a = run({ temp: 27.5, roomTemp: 27.4, ductTemp: 38 }).advice.find((x) => x.id === 'temp-high');
    assert.ok(a);
    assert.match(a.detail, /klima hâlâ ısıtıyor/);
  });

  it('sınıf soğukken klima soğutuyorsa klimayı kapatmayı önerir', () => {
    const a = run({ temp: 17.5, roomTemp: 17.6, ductTemp: 12 }).advice.find((x) => x.id === 'temp-low');
    assert.ok(a);
    assert.match(a.detail, /hâlâ soğutuyor/);
  });

  it('boş sınıfta çalışan klimayı bildirir', () => {
    assert.ok(run({ roomTemp: 22, ductTemp: 37 }, 0).advice.some((a) => a.id === 'empty-hvac'));
    assert.ok(!run({ roomTemp: 22, ductTemp: 22.5 }, 0).advice.some((a) => a.id === 'empty-hvac'));
  });

  it('DHT11 ile DS18B20 arasında büyük fark varsa sensör konumunu kontrol ettirir', () => {
    assert.ok(run({ temp: 25.5, roomTemp: 22 }).advice.some((a) => a.id === 'temp-mismatch'));
    assert.ok(!run({ temp: 22.6, roomTemp: 22 }).advice.some((a) => a.id === 'temp-mismatch'));
  });

  it('ısı (DS18B20) eşiklere göre değerlendirilir, menfezin durumu yoktur', () => {
    const ev = run({ roomTemp: 27.5, ductTemp: 40 });
    assert.equal(ev.metric.roomTemp, 'serious');
    assert.equal(ev.metric.ductTemp, undefined);
  });

  it('kopan düğümü adıyla bildirir; ölçümler diğer düğümlerle sürer', () => {
    const ev = evaluate({
      telemetry: base,
      occupancy: { ts: now, count: 20 },
      thresholds: DEFAULT_THRESHOLDS,
      now,
      nodes: [
        { id: 'sol', label: 'Sol', state: 'online' },
        { id: 'sag', label: 'Sağ', state: 'offline', def: { id: 'sag', label: 'Sağ', position: 'right', sensors: ['BH1750 ışık'] } },
        { id: 'orta', label: 'Orta', state: 'waiting' },
      ],
    });
    const a = ev.advice.find((x) => x.id === 'node-offline-sag');
    assert.ok(a);
    assert.equal(a.title, 'Sağ düğümden veri gelmiyor');
    assert.ok(!ev.advice.some((x) => x.id === 'node-offline-orta'));
  });

  it('düğümün bildirdiği sensör arızasını adıyla ve nedeniyle bildirir', () => {
    const ev = evaluate({
      telemetry: base,
      occupancy: { ts: now, count: 20 },
      thresholds: DEFAULT_THRESHOLDS,
      now,
      nodes: [
        { id: 'sol', label: 'Sol', state: 'online', status: { online: true, ts: now, health: { mq135: 'ok', bh1750: 'bulunamadi' } } },
        { id: 'sag', label: 'Sağ', state: 'online', telemetry: { ...base, faults: ['dht11'] } },
        // Kopan düğümün eski arıza bilgisi tekrar bildirilmez (kopma uyarısı yeter).
        { id: 'orta', label: 'Orta', state: 'offline', telemetry: { ...base, faults: ['ds18b20'] } },
      ],
    });
    const sol = ev.advice.find((a) => a.id === 'sensor-fault-sol');
    assert.ok(sol);
    assert.equal(sol.title, 'Sol düğümde sensör arızası');
    assert.match(sol.detail, /BH1750 ışık \(bulunamadı\)/);
    assert.match(ev.advice.find((a) => a.id === 'sensor-fault-sag')!.detail, /^DHT11 sıcaklık\/nem\./);
    assert.ok(!ev.advice.some((a) => a.id === 'sensor-fault-orta'));
    assert.ok(!ev.advice.some((a) => a.id === 'all-good'));
  });

  it('MQ-135 kalibrasyon isterse bildirir; ısınırken istemez', () => {
    assert.match(run({ co2Calibrate: true }).advice.find((a) => a.id === 'co2-calibrate')!.detail, /kalibre/);
    assert.ok(!run({ co2Calibrate: true, warmup: true }).advice.some((a) => a.id === 'co2-calibrate'));
    assert.ok(!run({}).advice.some((a) => a.id === 'co2-calibrate'));
  });

  it('boş sınıfta açık pencereyi hatırlatır', () => {
    assert.ok(run({ window: true }, 0).advice.some((a) => a.id === 'empty-window'));
    assert.match(run({ window: true, windows: [true, true] }, 0).advice.find((a) => a.id === 'empty-window')!.detail, /İki pencere de açık/);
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

  it('servisin gönderdiği kapasiteyi kullanır', () => {
    const th = (capacity: number) => withRoomCapacity(DEFAULT_THRESHOLDS, { capacity });
    const occ = { ts: now, count: 40, capacity: 50 };
    assert.ok(!evaluate({ telemetry: base, occupancy: occ, thresholds: th(50), now }).advice.some((a) => a.id === 'capacity'));
    assert.ok(evaluate({ telemetry: base, occupancy: { ...occ, count: 25 }, thresholds: th(20), now }).advice.some((a) => a.id === 'capacity'));
    assert.equal(withRoomCapacity(DEFAULT_THRESHOLDS, undefined), DEFAULT_THRESHOLDS);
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
