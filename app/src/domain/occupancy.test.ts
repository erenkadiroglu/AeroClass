import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { OCCUPANCY_STALE_MS, occupancyView } from './occupancy';
import { parseOccupancy, parseStatus } from './schema';
import type { NodeStatus, Occupancy } from './types';

const NOW = 1_765_370_000_000;
const occ = (over: Partial<Occupancy> = {}): Occupancy => ({ ts: NOW - 2_000, count: 17, confidence: 0.8, ...over });
const vis = (over: Partial<NodeStatus> = {}): NodeStatus => ({ online: true, ts: NOW - 60_000, camera: 'ok', ...over });

describe('occupancyView', () => {
  it('güncel sayı canlıdır', () => {
    const v = occupancyView(occ(), vis(), NOW);
    assert.equal(v.state, 'live');
    assert.equal(v.people, 17);
    assert.equal(v.lowLight, false);
  });

  it('kamera görüntüsü yokken son sayı GÖSTERİLMEZ', () => {
    const v = occupancyView(occ({ ts: NOW - 1_000 }), vis({ camera: 'no_signal' }), NOW);
    assert.equal(v.state, 'no-camera');
    assert.equal(v.people, undefined);
  });

  it('bağlanırken sayı bilinmez', () => {
    assert.equal(occupancyView(undefined, vis({ camera: 'connecting' }), NOW).state, 'no-camera');
  });

  it('servis çöktüyse (LWT) çevrimdışı', () => {
    const v = occupancyView(occ(), vis({ online: false, camera: undefined }), NOW);
    assert.equal(v.state, 'offline');
    assert.equal(v.people, undefined);
  });

  it('uzun süre sayı gelmezse bayat', () => {
    const v = occupancyView(occ({ ts: NOW - OCCUPANCY_STALE_MS - 1 }), vis(), NOW);
    assert.equal(v.state, 'stale');
    assert.equal(v.people, undefined);
  });

  it('hiç veri yokken bekleniyor', () => {
    assert.equal(occupancyView(undefined, undefined, NOW).state, 'waiting');
  });

  it('camera alanı göndermeyen eski servis sürümüyle de çalışır', () => {
    const v = occupancyView(occ(), vis({ camera: undefined }), NOW);
    assert.equal(v.state, 'live');
    assert.equal(v.people, 17);
  });

  it('boş sınıf (0) bilinen bir sayıdır', () => {
    assert.equal(occupancyView(occ({ count: 0 }), vis(), NOW).people, 0);
  });

  it('az ışık bayrağını taşır', () => {
    assert.equal(occupancyView(occ({ lowLight: true }), vis(), NOW).lowLight, true);
  });
});

describe('sözleşme eki (camera, lowLight)', () => {
  it('status/vision camera alanını okur', () => {
    assert.equal(parseStatus('{"online":true,"fw":"yolo11n-960","camera":"no_signal"}', NOW)?.camera, 'no_signal');
  });

  it('bilinmeyen camera değeri paketi bozmaz, yok sayılır', () => {
    const s = parseStatus('{"online":true,"camera":"rebooting"}', NOW);
    assert.ok(s);
    assert.equal(s.camera, undefined);
  });

  it('camera alanı olmayan eski mesaj geçerlidir', () => {
    assert.equal(parseStatus('{"online":true}', NOW)?.online, true);
  });

  it('occupancy lowLight alanını okur; servisin gerçek mesajı geçerlidir', () => {
    const o = parseOccupancy('{"v":1,"ts":1765370000,"count":17,"confidence":0.82,"fps":2.0,"source":"tapo-c200","lowLight":true}', NOW);
    assert.equal(o?.lowLight, true);
    assert.equal(o?.count, 17);
  });

  it('kimse yokken confidence gönderilmeyebilir', () => {
    assert.equal(parseOccupancy('{"v":1,"ts":1765370000,"count":0,"fps":2.0,"source":"tapo-c200","lowLight":false}', NOW)?.count, 0);
  });
});
