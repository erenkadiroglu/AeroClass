import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { DEFAULT_SENSOR_ROOT, parseFwHealth, parseFwStatus, parseFwTelemetry } from '@/domain/firmware';
import { parseStatus } from '@/domain/schema';

import { SimulationDataSource } from './simulation';
import type { RawMessage } from './types';

const CFG = { prefix: 'aeroclass', roomId: 'sinif-101', sensorRoot: DEFAULT_SENSOR_ROOT };

describe('simülasyon: düğüm mesajları', () => {
  it('üç düğüm gerçek yazılımın konularına ve şemasına göre yayın yapar', (t) => {
    t.mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'] });
    const msgs: RawMessage[] = [];
    const src = new SimulationDataSource(CFG);
    src.start({ onMessage: (m) => msgs.push(m), onConnection: () => {} });
    t.mock.timers.tick(400);
    for (const [node, id] of [['sol', 'sol-01'], ['orta', 'orta-01'], ['sag', 'sag-01']] as const) {
      const tel = msgs.find((m) => m.topic === `${DEFAULT_SENSOR_ROOT}/${id}/telemetri`);
      assert.ok(tel && parseFwTelemetry(tel.payload, node), `${node} telemetrisi`);
      const st = msgs.find((m) => m.topic === `${DEFAULT_SENSOR_ROOT}/${id}/durum`);
      assert.equal(st && parseFwStatus(st.payload)?.online, true, `${node} durumu`);
      assert.ok(msgs.some((m) => m.topic === `${DEFAULT_SENSOR_ROOT}/${id}/saglik`), `${node} sağlık tablosu`);
    }
    src.stop();
  });

  it('"Sağ düğüm koptu" senaryosunda LWT gibi çevrimdışı yayımlar', (t) => {
    t.mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'] });
    const msgs: RawMessage[] = [];
    const src = new SimulationDataSource(CFG);
    src.start({ onMessage: (m) => msgs.push(m), onConnection: () => {} });
    t.mock.timers.tick(400);
    src.setScenario('node-lost');
    const last = msgs.filter((m) => m.topic.endsWith('/sag-01/durum')).at(-1)!;
    assert.equal(parseFwStatus(last.payload)?.online, false);
    src.stop();
  });
});

describe('simülasyon: sensör arızası', () => {
  it('Sol BH1750 arızasını sağlık tablosunda ve telemetride bildirir, düzelince geri alır', (t) => {
    t.mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'] });
    const msgs: RawMessage[] = [];
    const src = new SimulationDataSource(CFG);
    src.start({ onMessage: (m) => msgs.push(m), onConnection: () => {} });
    t.mock.timers.tick(400);
    const health = () => parseFwHealth(msgs.filter((m) => m.topic.endsWith('/sol-01/saglik')).at(-1)!.payload)!;
    assert.equal(health().bh1750, 'ok');

    src.setScenario('sensor-fault');
    assert.equal(health().bh1750, 'bulunamadi');
    t.mock.timers.tick(2100);
    const tel = parseFwTelemetry(msgs.filter((m) => m.topic.endsWith('/sol-01/telemetri')).at(-1)!.payload, 'sol')!;
    assert.ok(Number.isNaN(tel.lux));
    assert.deepEqual(tel.faults, ['bh1750']);

    src.setScenario('auto');
    assert.equal(health().bh1750, 'ok');
    src.stop();
  });
});

describe('simülasyon: sayımı duraklatma', () => {
  it('komutu gönderir, servis gibi onaylar ve duraklatılınca sayı yayımlamaz', async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'] });
    const msgs: RawMessage[] = [];
    const src = new SimulationDataSource(CFG);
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
    assert.equal(new SimulationDataSource(CFG).sendVisionCommand({ paused: true }), false);
  });
});
