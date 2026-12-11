import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { encodeVisionCommand, normalizeTimestamp, parseOccupancy, parseStatus, parseTelemetry, topics } from './schema';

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
};

describe('MQTT sözleşmesi', () => {
  it('geçerli telemetriyi ayrıştırır', () => {
    const t = parseTelemetry(JSON.stringify(valid), 1764590000_000);
    assert.ok(t);
    assert.equal(t.co2, 812);
    assert.equal(t.ts, 1764590000_000);
    assert.equal(t.window, false);
  });

  it('kapı ve fan alanlarını (artık sensörü yok) paketi reddetmeden yok sayar', () => {
    const t = parseTelemetry(JSON.stringify({ ...valid, door: true, fan: { mode: 'auto', duty: 40 } }));
    assert.ok(t);
    assert.equal(t.co2, 812);
    assert.ok(!('door' in t) && !('fan' in t));
  });

  it('ısı ve menfez sıcaklığını (DS18B20) okur; gelmezse ya da null ise tanımsız bırakır', () => {
    const t = parseTelemetry(JSON.stringify({ ...valid, roomTemp: 22.8, ductTemp: 34.5 }))!;
    assert.equal(t.roomTemp, 22.8);
    assert.equal(t.ductTemp, 34.5);
    const n = parseTelemetry(JSON.stringify({ ...valid, roomTemp: null }))!;
    assert.equal(n.roomTemp, undefined);
    assert.equal(n.ductTemp, undefined);
    assert.equal(parseTelemetry(JSON.stringify({ ...valid, ductTemp: 300 })), null);
  });

  it('iki pencere kontağını okur; tek kontaklı ve window1/window2 biçimlerini de kabul eder', () => {
    const { window: _w, ...noWindow } = valid;
    const two = parseTelemetry(JSON.stringify({ ...noWindow, windows: [false, true] }))!;
    assert.deepEqual(two.windows, [false, true]);
    assert.equal(two.window, true);
    assert.deepEqual(parseTelemetry(JSON.stringify({ ...noWindow, window1: true, window2: false }))!.windows, [true, false]);
    assert.deepEqual(parseTelemetry(JSON.stringify(valid))!.windows, [false]);
    assert.equal(parseTelemetry(JSON.stringify({ ...noWindow, windows: [true, 'açık'] })), null);
  });

  it('düğüm adını pakette taşır; v2 başlıklarını üretir', () => {
    assert.equal(parseTelemetry(JSON.stringify({ ...valid, node: 'sol' }))!.node, 'sol');
    const t = topics('aeroclass', 'sinif-101');
    assert.equal(t.telemetryOf('sag'), 'aeroclass/sinif-101/telemetry/sag');
    assert.equal(t.telemetryAll, 'aeroclass/sinif-101/telemetry/+');
  });

  it('pencere bilgisi gelmezse paketi reddetmez; önceki değeri taşır, hiç yoksa bilinmiyor', () => {
    const { window: _w, ...noWindow } = valid;
    assert.equal(parseTelemetry(JSON.stringify(noWindow))?.window, undefined);
    const prev = parseTelemetry(JSON.stringify({ ...valid, window: true }))!;
    assert.equal(parseTelemetry(JSON.stringify(noWindow), Date.now(), prev)?.window, true);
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

  it('sayım komutunu sözleşmeye göre kodlar', () => {
    assert.deepEqual(JSON.parse(encodeVisionCommand({ paused: true })), { v: 2, paused: true });
  });

  it('başlıkları önek ve sınıfa göre üretir', () => {
    const t = topics('aeroclass/', 'sinif-101');
    assert.equal(t.telemetry, 'aeroclass/sinif-101/telemetry');
    assert.equal(t.visionCommand, 'aeroclass/sinif-101/cmd/vision');
  });
});
