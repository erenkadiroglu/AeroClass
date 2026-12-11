import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';

import { DEFAULT_THRESHOLDS } from '@/domain/thresholds';
import { useLive } from '@/store/live';

import type { DataSource, RawMessage } from './datasource/types';
import { ALERT_HOLD_MS, channelOf, createPipeline, NODE_TIMEOUT_MS } from './pipeline';

const T0 = 1_765_370_000_000;
let clock = T0;
const notified: string[] = [];

const pipeline = createPipeline({
  settings: () => ({
    source: 'mqtt',
    mqtt: { url: 'ws://test', prefix: 'aeroclass', roomId: 'sinif-101' },
    thresholds: DEFAULT_THRESHOLDS,
    notifications: true,
  }),
  createMqttSource: () => ({}) as DataSource,
  notify: (title) => notified.push(title),
  storage: { load: () => null, save: () => {} },
  now: () => clock,
});

const base = 'aeroclass/sinif-101';
const msg = (topic: string, body: unknown, at = clock): RawMessage => ({
  topic: `${base}/${topic}`,
  payload: JSON.stringify(body),
  receivedAt: at,
  direction: 'in',
});
const telemetry = (over: Record<string, unknown> = {}) => ({ temp: 22, hum: 45, co2: 650, noise: 45, lux: 400, window: false, door: false, ...over });
const adviceIds = () => (useLive.getState().evaluation?.advice ?? []).map((a) => a.id);

describe('ortak veri hattı', () => {
  beforeEach(() => {
    clock = T0;
    notified.length = 0;
    useLive.getState().resetSession();
    useLive.setState({ alerts: [] });
  });

  it('başlıktan kanalı bulur', () => {
    assert.equal(channelOf(`${base}/telemetry`), 'telemetry');
    assert.equal(channelOf(`${base}/occupancy`), 'occupancy');
    assert.equal(channelOf(`${base}/status/vision`), 'status');
    assert.equal(channelOf(`${base}/cmd/vision`), 'command');
    assert.equal(channelOf(`${base}/baska`), undefined);
  });

  it('sayım duraklatılınca servis çevrimdışı sayılmaz ve uyarı üretilmez', () => {
    pipeline.ingest(msg('occupancy', { count: 3 }));
    pipeline.ingest(msg('status/vision', { online: true, camera: 'ok', paused: true }));
    clock = T0 + NODE_TIMEOUT_MS + 10_000;
    pipeline.checkNodes();
    assert.equal(useLive.getState().nodes.vision?.online, true);
    assert.ok(!adviceIds().includes('vision-offline'));
    // Duraklatılmışken eski sayı değerlendirmeye girmez.
    assert.equal(useLive.getState().evaluation?.metric.people, undefined);
  });

  it('kamera görüntüsü yokken servis çevrimdışı sayılmaz; "kamera yok" uyarısı verilir', () => {
    pipeline.ingest(msg('occupancy', { count: 3 }));
    pipeline.ingest(msg('status/vision', { online: true, camera: 'no_signal' }));
    clock = T0 + NODE_TIMEOUT_MS + 10_000;
    pipeline.checkNodes();
    assert.equal(useLive.getState().nodes.vision?.online, true);
    assert.ok(adviceIds().includes('camera-lost'));
  });

  it('sayı gelmeyi bırakan servis 30 sn sonra çevrimdışı sayılır', () => {
    pipeline.ingest(msg('status/vision', { online: true, camera: 'ok' }));
    pipeline.ingest(msg('occupancy', { count: 3 }));
    clock = T0 + NODE_TIMEOUT_MS + 1_000;
    pipeline.checkNodes();
    assert.equal(useLive.getState().nodes.vision?.online, false);
    assert.ok(adviceIds().includes('vision-offline'));
  });

  it('bilgisayarın saati geri olsa da taze sayı çevrimdışı sayılmaz (yaş alış anından ölçülür)', () => {
    pipeline.ingest(msg('status/vision', { online: true, camera: 'ok' }));
    pipeline.ingest(msg('occupancy', { count: 3, ts: Math.round((T0 - 3_600_000) / 1000) }));
    clock = T0 + 5_000;
    pipeline.checkNodes();
    assert.equal(useLive.getState().nodes.vision?.online, true);
    assert.equal(useLive.getState().evaluation?.metric.people, 'good');
  });

  it('kritik durum ancak kesintisiz sürünce uyarıya dönüşür ve bir kez bildirilir', () => {
    pipeline.ingest(msg('telemetry', telemetry({ co2: 1800 })));
    assert.equal(useLive.getState().alerts.length, 0);
    clock = T0 + ALERT_HOLD_MS + 1_000;
    pipeline.ingest(msg('telemetry', telemetry({ co2: 1810 })));
    clock += 2_000;
    pipeline.ingest(msg('telemetry', telemetry({ co2: 1820 })));
    const alerts = useLive.getState().alerts.filter((a) => a.adviceId === 'co2-critical');
    assert.equal(alerts.length, 1);
    assert.deepEqual(notified, [alerts[0]!.title]);
  });

  it('şemaya uymayan mesaj yok sayılır ve akışta işaretlenir', () => {
    pipeline.ingest(msg('telemetry', { temp: 'sıcak' }));
    assert.equal(useLive.getState().telemetry, undefined);
    assert.equal(useLive.getState().messages[0]?.valid, false);
  });
});
