import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';

import { DEFAULT_SENSOR_ROOT } from '@/domain/firmware';
import { DEFAULT_THRESHOLDS } from '@/domain/thresholds';
import { useLive } from '@/store/live';

import type { DataSource, RawMessage } from './datasource/types';
import { ALERT_HOLD_MS, createPipeline, NODE_TIMEOUT_MS, routeOf } from './pipeline';

const T0 = 1_765_370_000_000;
let clock = T0;
const notified: string[] = [];
const CFG = { url: 'wss://test:8084/mqtt', prefix: 'aeroclass', roomId: 'sinif-101', sensorRoot: DEFAULT_SENSOR_ROOT };

const pipeline = createPipeline({
  settings: () => ({ source: 'mqtt', mqtt: CFG, thresholds: DEFAULT_THRESHOLDS, notifications: true }),
  createMqttSource: () => ({}) as DataSource,
  notify: (title) => notified.push(title),
  storage: { load: () => null, save: () => {} },
  now: () => clock,
});

const VISION = 'aeroclass/sinif-101';
const raw = (topic: string, body: unknown, at = clock): RawMessage => ({ topic, payload: JSON.stringify(body), receivedAt: at, direction: 'in' });
/** Kişi sayımı konuları */
const vision = (topic: string, body: unknown) => raw(`${VISION}/${topic}`, body);
/** Düğüm yazılımının konuları: `<kök>/sol-01/telemetri` … */
const fw = (node: 'sol' | 'orta' | 'sag', kind: string, body: unknown) => raw(`${DEFAULT_SENSOR_ROOT}/${node}-01/${kind}`, body);

// Yazılımın şemasındaki (MQTT_SEMA.md) mesajlar
const sol = (o: Record<string, unknown> = {}) => ({
  dugum: 'sol-01',
  dis_sicaklik_c: 22.8,
  isik_lux: 420,
  ses: { db_spl_tahmini: 50 },
  hava: { eco2_ppm: 700, isinma_tamam: true },
  pencere_1_acik: false,
  pencere_2_acik: true,
  ...o,
});
const orta = (o: Record<string, unknown> = {}) => ({ dugum: 'orta-01', ic: { sicaklik_c: 22, nem_yuzde: 40 }, menfez_sicaklik_c: 35, ...o });
const sag = (o: Record<string, unknown> = {}) => ({
  dugum: 'sag-01',
  ic: { sicaklik_c: 23, nem_yuzde: 44 },
  isik_lux: 380,
  ses: { db_spl_tahmini: 46 },
  hava: { eco2_ppm: 640, isinma_tamam: true },
  ...o,
});
const adviceIds = () => (useLive.getState().evaluation?.advice ?? []).map((a) => a.id);

describe('ortak veri hattı', () => {
  beforeEach(() => {
    clock = T0;
    notified.length = 0;
    useLive.getState().resetSession();
    useLive.setState({ alerts: [] });
  });

  it('konudan kanalı ve düğümü bulur', () => {
    assert.deepEqual(routeOf(`${DEFAULT_SENSOR_ROOT}/sol-01/telemetri`, CFG), { channel: 'telemetry', fw: { node: 'sol', kind: 'telemetri' } });
    assert.equal(routeOf(`${DEFAULT_SENSOR_ROOT}/sag-01/durum`, CFG)?.channel, 'status');
    assert.equal(routeOf(`${DEFAULT_SENSOR_ROOT}/orta-01/saglik`, CFG)?.channel, 'status');
    assert.equal(routeOf(`${DEFAULT_SENSOR_ROOT}/sol-01/olay`, CFG)?.channel, 'event');
    assert.equal(routeOf(`${VISION}/occupancy`, CFG)?.channel, 'occupancy');
    assert.equal(routeOf(`${VISION}/status/vision`, CFG)?.channel, 'status');
    assert.equal(routeOf(`${VISION}/cmd/vision`, CFG)?.channel, 'command');
    // Yazılımın sınıf bilgisayarı programının konuları ve eski v2 konuları uygulamayı ilgilendirmez.
    assert.equal(routeOf(`${DEFAULT_SENSOR_ROOT}/sinif/doluluk`, CFG), undefined);
    assert.equal(routeOf(`${DEFAULT_SENSOR_ROOT}/kamera-01/telemetri`, CFG), undefined);
    assert.equal(routeOf(`${VISION}/telemetry/sol`, CFG), undefined);
  });

  it('kamera analizi: özet ve program durumu saklanır, ortam değerlendirmesine karışmaz', () => {
    assert.equal(routeOf(`${VISION}/analysis`, CFG)?.analysis, 'data');
    assert.equal(routeOf(`${VISION}/status/analysis`, CFG)?.analysis, 'status');
    pipeline.ingest(vision('status/analysis', { online: true, preview: { url: 'http://192.168.137.1:8091', token: 'Abc_def-123456789' } }));
    pipeline.ingest(vision('analysis', { v: 1, ts: clock / 1000, people: 2, faces: 2, measured: 2, states: { focused: 1, distracted: 0, sleepy: 0 } }));
    const s = useLive.getState();
    assert.equal(s.analysis?.people, 2);
    assert.equal(s.analysisStatus?.preview?.url, 'http://192.168.137.1:8091');
    assert.equal(s.occupancy, undefined); // kişi sayımı servisinin sayısı yerine geçmez
    assert.equal(s.evaluation, undefined);
    assert.equal(s.messages[0]?.title, 'Kamera analizi · sınıfın özeti');
    pipeline.ingest(vision('status/analysis', { online: false }));
    assert.equal(useLive.getState().analysis, undefined);
  });

  it('sınıf durumu modelleri: sonuç saklanır, servis kapanınca silinir, değerlendirmeye karışmaz', () => {
    pipeline.ingest(vision('status/roomstate', { online: true, fw: 'aeroclass-ml-1' }));
    pipeline.ingest(vision('roomstate', { v: 1, ready: true, people: 9, sensor: { ok: true }, ac: { state: 'on', p: 0.9 }, room: 'full_cool' }));
    const s = useLive.getState();
    assert.equal(s.roomState?.room, 'full_cool');
    assert.equal(s.evaluation, undefined);
    assert.equal(s.messages[0]?.title, 'Sınıf durumu modelleri · sonuç');
    pipeline.ingest(vision('status/roomstate', { online: false }));
    assert.equal(useLive.getState().roomState, undefined);
  });

  it('sayım duraklatılınca servis çevrimdışı sayılmaz ve uyarı üretilmez', () => {
    pipeline.ingest(vision('occupancy', { count: 3 }));
    pipeline.ingest(vision('status/vision', { online: true, camera: 'ok', paused: true }));
    clock = T0 + NODE_TIMEOUT_MS + 10_000;
    pipeline.checkNodes();
    assert.equal(useLive.getState().nodes.vision?.online, true);
    assert.ok(!adviceIds().includes('vision-offline'));
    // Duraklatılmışken eski sayı değerlendirmeye girmez.
    assert.equal(useLive.getState().evaluation?.metric.people, undefined);
  });

  it('kamera görüntüsü yokken servis çevrimdışı sayılmaz; "kamera yok" uyarısı verilir', () => {
    pipeline.ingest(vision('occupancy', { count: 3 }));
    pipeline.ingest(vision('status/vision', { online: true, camera: 'no_signal' }));
    clock = T0 + NODE_TIMEOUT_MS + 10_000;
    pipeline.checkNodes();
    assert.equal(useLive.getState().nodes.vision?.online, true);
    assert.ok(adviceIds().includes('camera-lost'));
  });

  it('sayı gelmeyi bırakan servis 30 sn sonra çevrimdışı sayılır', () => {
    pipeline.ingest(vision('status/vision', { online: true, camera: 'ok' }));
    pipeline.ingest(vision('occupancy', { count: 3 }));
    clock = T0 + NODE_TIMEOUT_MS + 1_000;
    pipeline.checkNodes();
    assert.equal(useLive.getState().nodes.vision?.online, false);
    assert.ok(adviceIds().includes('vision-offline'));
  });

  it('bilgisayarın saati geri olsa da taze sayı çevrimdışı sayılmaz (yaş alış anından ölçülür)', () => {
    pipeline.ingest(vision('status/vision', { online: true, camera: 'ok' }));
    pipeline.ingest(vision('occupancy', { count: 3, ts: Math.round((T0 - 3_600_000) / 1000) }));
    clock = T0 + 5_000;
    pipeline.checkNodes();
    assert.equal(useLive.getState().nodes.vision?.online, true);
    assert.equal(useLive.getState().evaluation?.metric.people, 'good');
  });

  it('kritik durum ancak kesintisiz sürünce uyarıya dönüşür ve bir kez bildirilir', () => {
    pipeline.ingest(fw('sag', 'telemetri', sag({ hava: { eco2_ppm: 1800, isinma_tamam: true } })));
    assert.equal(useLive.getState().alerts.length, 0);
    clock = T0 + ALERT_HOLD_MS + 1_000;
    pipeline.ingest(fw('sag', 'telemetri', sag({ hava: { eco2_ppm: 1810, isinma_tamam: true } })));
    clock += 2_000;
    pipeline.ingest(fw('sag', 'telemetri', sag({ hava: { eco2_ppm: 1820, isinma_tamam: true } })));
    const alerts = useLive.getState().alerts.filter((a) => a.adviceId === 'co2-critical');
    assert.equal(alerts.length, 1);
    assert.deepEqual(notified, [alerts[0]!.title]);
  });

  it('şemaya uymayan mesaj yok sayılır ve akışta işaretlenir', () => {
    pipeline.ingest({ ...fw('sol', 'telemetri', {}), payload: '{bozuk' });
    assert.equal(useLive.getState().telemetry, undefined);
    assert.equal(useLive.getState().messages[0]?.valid, false);
  });

  it('üç düğümün paketlerini ayrı tutar ve sınıf değerini birleştirir', () => {
    pipeline.ingest(fw('sol', 'telemetri', sol()));
    pipeline.ingest(fw('orta', 'telemetri', orta()));
    pipeline.ingest(fw('sag', 'telemetri', sag()));
    const s = useLive.getState();
    assert.deepEqual(Object.keys(s.sensors).sort(), ['orta', 'sag', 'sol']);
    assert.equal(s.telemetry?.temp, 22.5);
    assert.equal(s.telemetry?.lux, 400);
    assert.equal(s.telemetry?.co2, 700);
    assert.equal(s.telemetry?.roomTemp, 22.8);
    assert.deepEqual(s.telemetry?.windows, [false, true]);
    assert.equal(s.nodes.sag?.online, true);
    assert.equal(s.nodeHistory.sol?.lux?.at(-1)?.v, 420);
    assert.equal(s.history.ductTemp.at(-1)?.v, 35);
  });

  it('ısınan MQ-135 (CO₂ null) "ısınıyor" olarak görünür', () => {
    pipeline.ingest(fw('sol', 'telemetri', sol({ hava: { eco2_ppm: null, isinma_tamam: false } })));
    const t = useLive.getState().telemetry!;
    assert.ok(Number.isNaN(t.co2));
    assert.equal(t.warmup, true);
    assert.ok(adviceIds().includes('warmup'));
  });

  it('kopan düğüm çevrimdışı olur, adıyla bildirilir ve sınıf değerinden çıkarılır', () => {
    pipeline.ingest(fw('sol', 'telemetri', sol()));
    pipeline.ingest(fw('sag', 'telemetri', sag()));
    clock = T0 + NODE_TIMEOUT_MS + 1_000;
    pipeline.ingest(fw('sol', 'telemetri', sol()));
    pipeline.checkNodes();
    const s = useLive.getState();
    assert.equal(s.nodes.sag?.online, false);
    assert.equal(s.nodes.sol?.online, true);
    assert.equal(s.telemetry?.lux, 420);
    assert.ok(adviceIds().includes('node-offline-sag'));
  });

  it('düğümün LWT mesajı (durum: cevrimdisi) onu çevrimdışı yapar; sağlık tablosu korunur', () => {
    pipeline.ingest(fw('sag', 'durum', { durum: 'cevrimici', fw: '0.6.0', ip: '192.168.137.42', baglanti: 'bulut' }));
    pipeline.ingest(fw('sag', 'saglik', { sensorler: { mq135: 'ok', dht11: 'okunamiyor' } }));
    pipeline.ingest(fw('sag', 'telemetri', sag()));
    let n = useLive.getState().nodes.sag!;
    assert.equal(n.online, true);
    assert.equal(n.fw, '0.6.0');
    assert.equal(n.link, 'cloud');
    assert.equal(n.health?.dht11, 'okunamiyor');
    pipeline.ingest(fw('sag', 'durum', { durum: 'cevrimdisi' }));
    n = useLive.getState().nodes.sag!;
    assert.equal(n.online, false);
    assert.equal(n.health?.dht11, 'okunamiyor');
    assert.equal(useLive.getState().messages[0]?.valid, true);
  });

  it('olay ve özet mesajlarını akışa ekler, ölçümlere karıştırmaz', () => {
    pipeline.ingest(fw('sol', 'olay', { tur: 'pencere_1', acik: true }));
    const s = useLive.getState();
    assert.equal(s.messages[0]?.channel, 'event');
    assert.equal(s.messages[0]?.valid, true);
    assert.equal(s.telemetry, undefined);
  });
});
