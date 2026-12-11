import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { cameraChecks, hostOf, type CameraCheckInput } from './camera';
import { evaluate } from './evaluate';
import { occupancyView } from './occupancy';
import { encodeVisionCommand, parseStatus, topics } from './schema';
import { DEFAULT_THRESHOLDS } from './thresholds';
import type { NodeStatus, Occupancy } from './types';

const NOW = 1_765_370_000_000;
const occ: Occupancy = { ts: NOW - 2_000, count: 5, confidence: 0.8 };
const vis = (over: Partial<NodeStatus> = {}): NodeStatus => ({ online: true, ts: NOW, camera: 'ok', fw: 'yolo11s-960', ...over });

function input(over: Partial<CameraCheckInput> & { o?: Occupancy; v?: NodeStatus } = {}): CameraCheckInput {
  const v = 'v' in over ? over.v : vis();
  const o = 'o' in over ? over.o : occ;
  return {
    source: 'mqtt',
    connection: 'online',
    brokerHost: '192.168.0.20:9001',
    vision: v,
    view: occupancyView(o, v, NOW),
    lastAgeS: o ? (NOW - o.ts) / 1000 : undefined,
    ...over,
  };
}

const states = (i: CameraCheckInput) => cameraChecks(i).map((c) => c.state);

describe('cameraChecks', () => {
  it('her şey çalışıyorsa dört adım da tamam', () => {
    assert.deepEqual(states(input()), ['ok', 'ok', 'ok', 'ok']);
  });

  it('broker yoksa sonraki adımlar devre dışı, sorun broker olarak gösterilir', () => {
    const c = cameraChecks(input({ connection: 'error' }));
    assert.deepEqual(c.map((x) => x.state), ['fail', 'off', 'off', 'off']);
    assert.match(c[0]!.detail, /aynı Wi-Fi/);
  });

  it('servisten hiç haber yoksa kullanıcıya servisi MQTT açık başlatması söylenir', () => {
    const c = cameraChecks(input({ v: undefined, o: undefined }));
    assert.deepEqual(c.map((x) => x.state), ['ok', 'wait', 'off', 'off']);
    assert.match(c[1]!.detail, /--no-mqtt olmadan/);
  });

  it('servis kapandıysa (LWT) sorun servis adımındadır', () => {
    assert.deepEqual(states(input({ v: vis({ online: false }) })), ['ok', 'fail', 'off', 'off']);
  });

  it('kamera görüntüsü yoksa Gizlilik Modu ve Wi-Fi hatırlatılır', () => {
    const c = cameraChecks(input({ v: vis({ camera: 'no_signal' }) }));
    assert.deepEqual(c.map((x) => x.state), ['ok', 'ok', 'fail', 'off']);
    assert.match(c[2]!.detail, /Gizlilik Modu/);
  });

  it('duraklatılmışsa veri adımı arıza değil, bilinçli kapalıdır', () => {
    const c = cameraChecks(input({ v: vis({ paused: true }) }));
    assert.deepEqual(c.map((x) => x.state), ['ok', 'ok', 'ok', 'off']);
    assert.match(c[3]!.detail, /duraklatıldı/);
  });

  it('bayat sayı hata olarak gösterilir', () => {
    assert.equal(states(input({ o: { ...occ, ts: NOW - 60_000 } }))[3], 'fail');
  });

  it('simülasyonda broker adımı telefon içi olarak açıklanır', () => {
    assert.match(cameraChecks(input({ source: 'simulation' }))[0]!.detail, /Simülasyon/);
  });
});

describe('sayımı duraklatma', () => {
  it('durum mesajındaki paused ve roi okunur', () => {
    const s = parseStatus('{"online":true,"camera":"ok","paused":true,"roi":false}', NOW);
    assert.equal(s?.paused, true);
    assert.equal(s?.roi, false);
  });

  it('eski servis paused göndermezse tanımsız kalır', () => {
    assert.equal(parseStatus('{"online":true,"camera":"ok"}', NOW)?.paused, undefined);
  });

  it('komut sözleşmeye uygun kodlanır', () => {
    assert.deepEqual(JSON.parse(encodeVisionCommand({ paused: true })), { v: 1, paused: true });
    assert.equal(topics('aeroclass', 'sinif-101').visionCommand, 'aeroclass/sinif-101/cmd/vision');
  });

  it('duraklatılınca kişi sayısı bilinmez ve uyarı üretilmez', () => {
    const v = vis({ paused: true });
    const view = occupancyView(occ, v, NOW);
    assert.equal(view.state, 'paused');
    assert.equal(view.people, undefined);
    const ev = evaluate({ occupancy: occ, vision: v, thresholds: DEFAULT_THRESHOLDS, now: NOW });
    assert.ok(!ev.advice.some((a) => a.id.startsWith('camera') || a.id === 'vision-offline'));
  });

  it('servis kapalıysa duraklatma bilgisi değil "kapalı" durumu öncelikli', () => {
    assert.equal(occupancyView(occ, vis({ online: false, paused: true }), NOW).state, 'offline');
  });
});

describe('hostOf', () => {
  it('adres ve portu ayıklar', () => {
    assert.equal(hostOf('ws://192.168.0.20:9001/mqtt'), '192.168.0.20:9001');
    assert.equal(hostOf('wss://broker.hivemq.com:8884/mqtt'), 'broker.hivemq.com:8884');
  });
});
