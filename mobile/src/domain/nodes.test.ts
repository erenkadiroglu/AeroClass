import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { combineNodes, hvacMode, nodeSummaries, resolveNodeId, windowsText, type NodePacket } from './nodes';
import type { Telemetry } from './types';

const NOW = 1_765_400_000_000;
const tel = (over: Partial<Telemetry>): Telemetry => ({
  ts: NOW,
  device: 'x',
  temp: Number.NaN,
  hum: Number.NaN,
  co2: Number.NaN,
  noise: Number.NaN,
  lux: Number.NaN,
  ...over,
});
const pkt = (node: string, over: Partial<Telemetry>, receivedAt = NOW): NodePacket => ({ node, telemetry: tel(over), receivedAt });

describe('düğüm adları', () => {
  it('farklı yazımları standart düğüm adına çevirir', () => {
    assert.equal(resolveNodeId('sol'), 'sol');
    assert.equal(resolveNodeId('Sol-01'), 'sol');
    assert.equal(resolveNodeId('aeroclass-sag'), 'sag');
    assert.equal(resolveNodeId('SAĞ'), 'sag');
    assert.equal(resolveNodeId('orta_2'), 'orta');
    assert.equal(resolveNodeId('kamera-01'), 'kamera-01');
    assert.equal(resolveNodeId('solar'), 'solar');
    assert.equal(resolveNodeId(''), undefined);
  });
});

describe('düğümlerin birleştirilmesi', () => {
  const sol = pkt('sol', { lux: 420, roomTemp: 22.8, windows: [false, true], noise: 50, noisePeak: 62, co2: 700 });
  const orta = pkt('orta', { temp: 22.0, hum: 40, ductTemp: 35 });
  const sag = pkt('sag', { lux: 380, temp: 23.0, hum: 44, noise: 46, noisePeak: 58, co2: 640 });

  it('ortalama, en yüksek ve en kötü kurallarını uygular', () => {
    const r = combineNodes([sag, sol, orta], NOW)!;
    assert.equal(r.temp, 22.5);
    assert.equal(r.hum, 42);
    assert.equal(r.lux, 400);
    assert.equal(r.noise, 50);
    assert.equal(r.noisePeak, 62);
    assert.equal(r.co2, 700);
    assert.equal(r.roomTemp, 22.8);
    assert.equal(r.ductTemp, 35);
    assert.deepEqual(r.windows, [false, true]);
    assert.equal(r.window, true);
  });

  it('30 sn veri göndermeyen düğümü dışarıda bırakır', () => {
    const staleSag = { ...sag, receivedAt: NOW - 45_000 };
    const r = combineNodes([sol, orta, staleSag], NOW)!;
    assert.equal(r.temp, 22);
    assert.equal(r.lux, 420);
    assert.equal(r.co2, 700);
  });

  it('hiçbir düğüm taze değilse son değerleri korur (eski zaman damgasıyla)', () => {
    const old = (p: NodePacket) => ({ ...p, receivedAt: NOW - 90_000, telemetry: { ...p.telemetry, ts: NOW - 90_000 } });
    const r = combineNodes([old(sol), old(sag)], NOW)!;
    assert.equal(r.lux, 400);
    assert.equal(r.ts, NOW - 90_000);
  });

  it('ısınan MQ-135 hesaba katılmaz; hepsi ısınıyorsa "ısınıyor" bildirir', () => {
    const warmSol = pkt('sol', { co2: 1900, warmup: true });
    assert.equal(combineNodes([warmSol, sag], NOW)!.co2, 640);
    assert.equal(combineNodes([warmSol, sag], NOW)!.warmup, false);
    const r = combineNodes([warmSol], NOW)!;
    assert.equal(r.co2, 1900);
    assert.equal(r.warmup, true);
  });

  it('pencere bilgisi yoksa bilinmiyor; ölçülmeyen büyüklük NaN', () => {
    const r = combineNodes([orta], NOW)!;
    assert.equal(r.window, undefined);
    assert.ok(Number.isNaN(r.lux));
    assert.equal(r.roomTemp, undefined);
  });

  it('pencereleri düğüm sırasıyla numaralar', () => {
    assert.equal(windowsText([false, true]), '1/2 açık');
    assert.equal(windowsText([false, false]), 'Kapalı');
    assert.equal(windowsText([true, true]), 'Hepsi açık');
    assert.equal(windowsText(undefined), '—');
  });
});

describe('yazılımın ek değerleri', () => {
  it('hissedilen sıcaklığı ortalar; ses etkinliği en gürültülü düğümden, havalandırma Orta\'dan gelir', () => {
    const c = combineNodes(
      [
        pkt('sol', { noise: 48, soundActivity: 'sessiz' }),
        pkt('orta', { feelsLike: 24, ventilation: 'pencere_acin' }),
        pkt('sag', { noise: 62, soundActivity: 'hareketli', feelsLike: 25, co2Calibrate: true, pollution: 1.4 }),
        pkt('ek', { pollution: 3, warmup: true }),
      ],
      NOW,
    )!;
    assert.equal(c.pollution, 1.4, 'ısınan sensörün oranı sayılmaz');
    assert.equal(c.feelsLike, 24.5);
    assert.equal(c.soundActivity, 'hareketli');
    assert.equal(c.ventilation, 'pencere_acin');
    assert.equal(c.co2Calibrate, true);
  });

  it('değer yoksa alanlar boş kalır', () => {
    const c = combineNodes([pkt('sol', {})], NOW)!;
    assert.equal(c.feelsLike, undefined);
    assert.equal(c.soundActivity, undefined);
    assert.equal(c.co2Calibrate, undefined);
    assert.equal(c.ventilation, undefined);
  });
});

describe('düğüm listesi', () => {
  it('beklenen üç düğümü her zaman gösterir; gelmeyen "bekleniyor"', () => {
    const list = nodeSummaries({ sol: { telemetry: tel({}), receivedAt: NOW } }, { sol: { online: true, ts: NOW }, sag: { online: false, ts: NOW } });
    assert.deepEqual(
      list.map((n) => [n.id, n.state]),
      [
        ['sol', 'online'],
        ['orta', 'waiting'],
        ['sag', 'offline'],
      ],
    );
  });

  it('üç düğümün dışındaki bir kaynak listenin sonuna eklenir', () => {
    const list = nodeSummaries({ ek: { telemetry: tel({}), receivedAt: NOW } }, { ek: { online: true, ts: NOW } });
    assert.deepEqual(list.map((n) => n.label), ['Sol', 'Orta', 'Sağ', 'ek']);
    assert.deepEqual(list.map((n) => n.state), ['waiting', 'waiting', 'waiting', 'online']);
  });
});

describe('klima durumu', () => {
  it('menfez ile sınıf arasındaki farktan çıkarılır', () => {
    assert.equal(hvacMode(36, 22), 'heating');
    assert.equal(hvacMode(15, 24), 'cooling');
    assert.equal(hvacMode(23, 22), 'idle');
    assert.equal(hvacMode(25, 22), 'heating');
    assert.equal(hvacMode(24.5, 22), 'idle');
    assert.equal(hvacMode(19, 22), 'cooling');
    assert.equal(hvacMode(undefined, 22), undefined);
  });
});
