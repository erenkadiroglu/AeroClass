import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { encodeFanCommand, normalizeTimestamp, parseOccupancy, parseStatus, parseTelemetry, topics } from './schema';

const valid = {
  v: 1,
  device: 'esp32-01',
  ts: 1764590000,
  temp: 23.4,
  hum: 41,
  co2: 812,
  noise: 52.3,
  lux: 420,
  window: false,
  door: true,
  fan: { mode: 'auto', duty: 40, rpm: 820 },
};

describe('MQTT sözleşmesi', () => {
  it('geçerli telemetriyi ayrıştırır', () => {
    const t = parseTelemetry(JSON.stringify(valid), 1764590000_000);
    assert.ok(t);
    assert.equal(t.co2, 812);
    assert.equal(t.ts, 1764590000_000);
    assert.equal(t.fan.duty, 40);
  });

  it('bozuk veya aralık dışı mesajları reddeder', () => {
    assert.equal(parseTelemetry('{bozuk'), null);
    assert.equal(parseTelemetry(JSON.stringify({ ...valid, hum: 140 })), null);
    assert.equal(parseTelemetry(JSON.stringify({ ...valid, window: 'açık' })), null);
  });

  it('eksik ölçümü önceki paketten taşır', () => {
    const prev = parseTelemetry(JSON.stringify(valid))!;
    const { lux: _lux, ...partial } = valid;
    const t = parseTelemetry(JSON.stringify(partial), Date.now(), prev);
    assert.equal(t?.lux, 420);
    assert.ok(Number.isNaN(parseTelemetry(JSON.stringify(partial))!.lux));
  });

  it('saat ayarsız cihazda alış zamanını kullanır', () => {
    const rx = Date.now();
    assert.equal(normalizeTimestamp(12345, rx), rx);
    assert.equal(normalizeTimestamp(undefined, rx), rx);
    assert.equal(normalizeTimestamp(Math.round(rx / 1000), rx), Math.round(rx / 1000) * 1000);
  });

  it('kişi sayımı ve durum mesajlarını ayrıştırır', () => {
    assert.equal(parseOccupancy('{"count":17,"confidence":0.8}')?.count, 17);
    assert.equal(parseOccupancy('{"count":-1}'), null);
    assert.equal(parseStatus('online')?.online, true);
    assert.equal(parseStatus('{"online":false}')?.online, false);
  });

  it('fan komutunu sözleşmeye göre kodlar', () => {
    assert.deepEqual(JSON.parse(encodeFanCommand({ mode: 'manual', duty: 74.6 })), { v: 1, mode: 'manual', duty: 75 });
    assert.throws(() => encodeFanCommand({ mode: 'manual', duty: 120 }));
  });

  it('başlıkları önek ve sınıfa göre üretir', () => {
    const t = topics('aeroclass/', 'sinif-101');
    assert.equal(t.telemetry, 'aeroclass/sinif-101/telemetry');
    assert.equal(t.fanCommand, 'aeroclass/sinif-101/cmd/fan');
  });
});
