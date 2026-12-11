import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { OCCUPANCY_STALE_MS, occupancyAgeMs, occupancyFreshness, occupancyView } from './occupancy';
import { previewAvailability, previewErrorText, previewHost, previewViewUrl } from './preview';
import { parseOccupancy, parseStatus } from './schema';
import type { NodeStatus, Occupancy } from './types';

const NOW = 1_765_370_000_000;
const info = { url: 'http://192.168.0.10:8090', token: 'Abc_def-123456' };
const vis = (over: Partial<NodeStatus> = {}): NodeStatus => ({ online: true, ts: NOW, camera: 'ok', preview: info, ...over });
const occ: Occupancy = { ts: NOW - 1_000, receivedAt: NOW - 1_000, count: 3 };
const view = occupancyView(occ, vis(), NOW);

describe('status/vision → preview', () => {
  it('adres ve anahtar okunur', () => {
    const s = parseStatus(JSON.stringify({ online: true, camera: 'ok', preview: info }));
    assert.deepEqual(s?.preview, info);
  });

  it('bozuk preview alanı durumu geçersiz kılmaz, yalnızca yok sayılır', () => {
    for (const bad of [
      { url: 'javascript:alert(1)', token: 'Abc_def-123456' },
      { url: 'http://1.2.3.4:8090/../x', token: 'Abc_def-123456' },
      { url: 'http://1.2.3.4:8090', token: 'kısa' },
      { url: 'http://1.2.3.4:8090', token: 'boşluk var içinde' },
      'metin',
    ]) {
      const s = parseStatus(JSON.stringify({ online: true, camera: 'ok', preview: bad }));
      assert.equal(s?.online, true);
      assert.equal(s?.camera, 'ok');
      assert.equal(s?.preview, undefined);
    }
  });

  it('eski servis preview göndermez', () => {
    assert.equal(parseStatus('{"online":true}')?.preview, undefined);
  });
});

describe('previewAvailability', () => {
  const base = { source: 'mqtt' as const, connection: 'online' as const, vision: vis(), view };

  it('her şey yolundaysa görüntü sayfasının adresi', () => {
    const p = previewAvailability(base);
    assert.equal(p.kind, 'ready');
    if (p.kind === 'ready') {
      assert.equal(p.viewUrl, 'http://192.168.0.10:8090/view?token=Abc_def-123456');
      assert.equal(p.host, '192.168.0.10:8090');
    }
  });

  it('duraklatılmış sayımda görüntü de kapalıdır', () => {
    assert.equal(previewAvailability({ ...base, vision: vis({ paused: true }) }).kind, 'paused');
  });

  it('servis kapalı, broker yok, simülasyon ve eski servis ayrı açıklanır', () => {
    assert.equal(previewAvailability({ ...base, vision: vis({ online: false }) }).kind, 'service-offline');
    assert.equal(previewAvailability({ ...base, vision: undefined }).kind, 'service-offline');
    assert.equal(previewAvailability({ ...base, connection: 'reconnecting' }).kind, 'no-broker');
    assert.equal(previewAvailability({ ...base, source: 'simulation' }).kind, 'simulation');
    assert.equal(previewAvailability({ ...base, vision: vis({ preview: undefined }) }).kind, 'unsupported');
  });

  it('adres yardımcıları', () => {
    assert.equal(previewViewUrl({ url: 'http://10.0.0.5:9000/', token: 'a b' }), 'http://10.0.0.5:9000/view?token=a%20b');
    assert.equal(previewHost({ url: 'https://pc.local:8090/', token: 'x' }), 'pc.local:8090');
  });

  it('hata açıklamaları nedenine göre değişir', () => {
    assert.match(previewErrorText('1.2.3.4:8090', 403), /anahtar/i);
    assert.match(previewErrorText('1.2.3.4:8090', 503), /en fazla 3/);
    assert.match(previewErrorText('1.2.3.4:8090'), /aynı Wi-Fi/);
  });
});

describe('son güncelleme telefonun saatine göre', () => {
  it('bilgisayarın saati 1 dk geri olsa da sayı bayat sayılmaz', () => {
    // Servis saati 60 sn geride: ts eski görünür ama mesaj az önce geldi.
    const o = parseOccupancy(JSON.stringify({ v: 1, ts: Math.floor((NOW - 60_000) / 1000), count: 4 }), NOW - 500);
    assert.ok(o);
    assert.equal(o.receivedAt, NOW - 500);
    assert.ok(occupancyAgeMs(o, NOW) < 1_000);
    assert.equal(occupancyView(o, vis(), NOW).state, 'live');
  });

  it('mesaj gerçekten gelmiyorsa yine bayat sayılır', () => {
    const o: Occupancy = { ts: NOW, receivedAt: NOW - OCCUPANCY_STALE_MS - 1, count: 4 };
    assert.equal(occupancyView(o, vis(), NOW).state, 'stale');
  });

  it('receivedAt yoksa (simülasyon, eski kayıt) ölçüm zamanı kullanılır', () => {
    assert.equal(occupancyAgeMs({ ts: NOW - 3_000, count: 1 }, NOW), 3_000);
  });
});

describe('occupancyFreshness', () => {
  const fmt = (ts: number, now: number) => `${Math.round((now - ts) / 1000)} sn önce`;
  it('düzenli gelen veri "canlı" görünür (5 sn aralıkla gelse de saniye saymaz)', () => {
    assert.equal(occupancyFreshness({ ts: 0, receivedAt: NOW - 4_900, count: 1 }, NOW, fmt), 'canlı');
  });
  it('gecikirse süre yazılır', () => {
    assert.equal(occupancyFreshness({ ts: 0, receivedAt: NOW - 12_000, count: 1 }, NOW, fmt), '12 sn önce');
  });
});
