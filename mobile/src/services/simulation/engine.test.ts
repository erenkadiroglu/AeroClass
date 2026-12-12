import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { parseFwTelemetry } from '../../domain/firmware';
import { combineNodes } from '../../domain/nodes';
import { parseOccupancy } from '../../domain/schema';
import { SIM_NODES, SimulationEngine } from './engine';

describe('simülasyon motoru', () => {
  it('düğüm yazılımının şemasına uygun mesajlar üretir', () => {
    const e = new SimulationEngine({ seed: 1 });
    for (let i = 0; i < 200; i++) {
      e.step(2);
      const p = e.nodePayloads();
      for (const n of SIM_NODES) assert.ok(parseFwTelemetry(JSON.stringify(p[n]), n), `${n} telemetrisi geçersiz`);
      assert.ok(parseOccupancy(JSON.stringify(e.occupancyPayload())), 'kişi sayımı geçersiz');
    }
  });

  it('havasız sınıf senaryosunda CO₂ kritik seviyeye çıkar', () => {
    const e = new SimulationEngine({ seed: 2 });
    e.setScenario('stuffy');
    for (let i = 0; i < 30; i++) e.step(2);
    assert.ok(e.state.co2 > 1400);
  });

  it('havalandırma CO₂ değerini düşürür', () => {
    const e = new SimulationEngine({ seed: 3 });
    e.setScenario('stuffy');
    for (let i = 0; i < 10; i++) e.step(2);
    const before = e.state.co2;
    e.setScenario('ventilate');
    for (let i = 0; i < 60; i++) e.step(2);
    assert.ok(e.state.co2 < before - 200);
  });

  it('her düğüm yalnızca montaj rehberindeki sensörlerini gönderir (kapı ve fan yok)', () => {
    const p = new SimulationEngine({ seed: 4 }).nodePayloads();
    const meta = ['ts', 'sira', 'sinif', 'dugum', 'rol', 'gonderim', 'konfor', 'uyarilar', 'arizalar', 'rssi', 'calisma_s'];
    const keys = (o: object) => Object.keys(o).filter((k) => !meta.includes(k)).sort();
    assert.deepEqual(keys(p.sol), ['dis_sicaklik_c', 'hava', 'isik_lux', 'pencere_1_acik', 'pencere_2_acik', 'ses']);
    assert.deepEqual(keys(p.orta), ['ic', 'menfez_sicaklik_c', 'sinif_durumu']);
    assert.deepEqual(keys(p.sag), ['hava', 'ic', 'isik_lux', 'ses']);
  });

  it('MQ-135 ısınırken CO₂ yerine null gönderir (gerçek yazılım gibi)', () => {
    const e = new SimulationEngine({ seed: 8 });
    const first = e.nodePayloads();
    assert.equal(first.sol.hava.eco2_ppm, null);
    assert.equal(first.sol.hava.isinma_tamam, false);
    e.step(30);
    assert.equal(typeof e.nodePayloads().sol.hava.eco2_ppm, 'number');
  });

  it('üç düğümün birleşimi tüm sınıf ölçümlerini verir', () => {
    const e = new SimulationEngine({ seed: 5 });
    e.step(30);
    const p = e.nodePayloads(1_000_000);
    const room = combineNodes(
      SIM_NODES.map((n) => ({ node: n, telemetry: parseFwTelemetry(JSON.stringify(p[n]), n, 1_000_000)!, receivedAt: 1_000_000 })),
      1_000_000,
    )!;
    for (const k of ['co2', 'temp', 'hum', 'noise', 'lux'] as const) assert.ok(Number.isFinite(room[k]), k);
    assert.ok(room.roomTemp !== undefined && room.ductTemp !== undefined);
    assert.equal(room.windows?.length, 2);
  });

  it('klima termostatla ısıtır; menfez ısıtırken sınıftan belirgin şekilde sıcaktır', () => {
    const e = new SimulationEngine({ seed: 6 });
    e.setScenario('lesson');
    e.state.temp = 20;
    for (let i = 0; i < 5; i++) e.step(2);
    assert.equal(e.state.hvac, 'heating');
    assert.ok(e.state.ductTemp - e.state.temp > 4);
    // Sınıf ısınınca termostat klimayı kapatır; menfez sınıf sıcaklığına iner.
    let off = false;
    for (let i = 0; i < 300 && !off; i++) {
      e.step(2);
      off = String(e.state.hvac) === 'off';
    }
    assert.ok(off);
  });

  it('"klima açıkken pencere açık" senaryosu Pencere 2\'yi açar ve klimayı çalıştırır', () => {
    const e = new SimulationEngine({ seed: 7 });
    e.setScenario('hvac-window');
    for (let i = 0; i < 40; i++) e.step(2);
    assert.deepEqual(e.state.windows, [false, true]);
    assert.equal(e.state.hvac, 'heating');
  });
});

describe('simülasyon — kamera senaryoları', () => {
  it('karanlık senaryoda lowLight bildirilir ve güven düşer', () => {
    const e = new SimulationEngine({ seed: 3, timeScale: 20 });
    e.setScenario('dark');
    for (let i = 0; i < 60; i++) e.step(2);
    const o = e.occupancyPayload();
    assert.equal(o.lowLight, true);
    assert.ok(o.confidence < 0.7);
    assert.ok(parseOccupancy(JSON.stringify(o)));
  });

  it('normal derste lowLight yok', () => {
    const e = new SimulationEngine({ seed: 3, timeScale: 20 });
    e.setScenario('lesson');
    for (let i = 0; i < 60; i++) e.step(2);
    assert.equal(e.occupancyPayload().lowLight, false);
  });
});
