import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { parseOccupancy, parseTelemetry } from '../../domain/schema';
import { SimulationEngine } from './engine';

describe('simülasyon motoru', () => {
  it('sözleşmeye uygun mesajlar üretir', () => {
    const e = new SimulationEngine({ seed: 1 });
    for (let i = 0; i < 200; i++) {
      e.step(2);
      assert.ok(parseTelemetry(JSON.stringify(e.telemetryPayload())), 'telemetri geçersiz');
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

  it('yalnızca sınıftaki sensörlerin verisini üretir (kapı ve fan yok)', () => {
    const p = new SimulationEngine({ seed: 4 }).telemetryPayload();
    assert.deepEqual(Object.keys(p).sort(), ['co2', 'device', 'ductTemp', 'hum', 'lux', 'noise', 'noisePeak', 'outTemp', 'rssi', 'temp', 'ts', 'uptime', 'v', 'window']);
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
