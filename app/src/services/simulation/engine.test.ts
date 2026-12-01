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

  it('elle fan komutunu uygular', () => {
    const e = new SimulationEngine({ seed: 4 });
    e.applyFanCommand({ mode: 'manual', duty: 60 });
    e.step(2);
    assert.equal(e.telemetryPayload().fan.duty, 60);
  });
});
