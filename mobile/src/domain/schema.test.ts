import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { encodeVisionCommand, normalizeTimestamp, parseOccupancy, parseStatus, topics } from './schema';

describe('Kişi sayımı sözleşmesi', () => {
  it('saat ayarsız cihazda alış zamanını kullanır', () => {
    const rx = Date.now();
    assert.equal(normalizeTimestamp(12345, rx), rx);
    assert.equal(normalizeTimestamp(undefined, rx), rx);
    assert.equal(normalizeTimestamp(Math.round(rx / 1000), rx), Math.round(rx / 1000) * 1000);
  });

  it('kişi sayımı ve durum mesajlarını ayrıştırır', () => {
    assert.equal(parseOccupancy('{"count":17,"confidence":0.8}')?.count, 17);
    assert.equal(parseOccupancy('{"count":-1}'), null);
    assert.equal(parseOccupancy('{"count":3,"capacity":40}')?.capacity, 40);
    // Bozuk kapasite yalnızca yok sayılır; sayı geçerli kalır.
    assert.equal(parseOccupancy('{"count":3,"capacity":"kırk"}')?.count, 3);
    assert.equal(parseOccupancy('{"count":3,"capacity":0}')?.capacity, undefined);
    assert.equal(parseStatus('online')?.online, true);
    assert.equal(parseStatus('{"online":false}')?.online, false);
    assert.equal(parseStatus('{"online":true,"camera":"ok","paused":false}')?.camera, 'ok');
  });

  it('sayım komutunu sözleşmeye göre kodlar', () => {
    assert.deepEqual(JSON.parse(encodeVisionCommand({ paused: true })), { v: 1, paused: true });
  });

  it('konuları önek ve sınıfa göre üretir', () => {
    const t = topics('aeroclass/', 'sinif-101');
    assert.equal(t.occupancy, 'aeroclass/sinif-101/occupancy');
    assert.equal(t.visionStatus, 'aeroclass/sinif-101/status/vision');
    assert.equal(t.visionCommand, 'aeroclass/sinif-101/cmd/vision');
  });
});
