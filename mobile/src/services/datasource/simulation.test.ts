import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { parseStatus } from '@/domain/schema';

import { SimulationDataSource } from './simulation';
import type { RawMessage } from './types';

describe('simülasyon: sayımı duraklatma', () => {
  it('komutu gönderir, servis gibi onaylar ve duraklatılınca sayı yayımlamaz', async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'] });
    const msgs: RawMessage[] = [];
    const src = new SimulationDataSource('aeroclass', 'sinif-101');
    src.start({ onMessage: (m) => msgs.push(m), onConnection: () => {} });
    t.mock.timers.tick(400);
    assert.ok(msgs.some((m) => m.topic.endsWith('/occupancy')), 'başlangıçta sayı gelir');

    assert.equal(src.sendVisionCommand({ paused: true }), true);
    const out = msgs.at(-1)!;
    assert.equal(out.direction, 'out');
    assert.equal(out.topic, 'aeroclass/sinif-101/cmd/vision');

    t.mock.timers.tick(500);
    const status = msgs.filter((m) => m.topic.endsWith('/status/vision')).at(-1)!;
    assert.equal(parseStatus(status.payload)?.paused, true);

    const before = msgs.filter((m) => m.topic.endsWith('/occupancy')).length;
    t.mock.timers.tick(10_000);
    assert.equal(msgs.filter((m) => m.topic.endsWith('/occupancy')).length, before, 'duraklatılınca sayı yok');

    src.sendVisionCommand({ paused: false });
    t.mock.timers.tick(4_000);
    assert.ok(msgs.filter((m) => m.topic.endsWith('/occupancy')).length > before, 'sürdürülünce sayı geri gelir');
    src.stop();
  });

  it('başlatılmadan komut gönderilemez', () => {
    assert.equal(new SimulationDataSource('aeroclass', 'sinif-101').sendVisionCommand({ paused: true }), false);
  });
});
