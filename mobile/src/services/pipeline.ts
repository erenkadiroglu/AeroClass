import { evaluate } from '@/domain/evaluate';
import { severityRank } from '@/domain/metrics';
import { parseOccupancy, parseStatus, parseTelemetry } from '@/domain/schema';
import type { Channel, FanCommand, MetricKey, NodeId, SourceMode, Thresholds, VisionCommand } from '@/domain/types';
import type { Scenario } from '@/services/simulation/engine';
import { useLive, type Point } from '@/store/live';

import { SimulationDataSource } from './datasource/simulation';
import type { Backfill, DataSource, MqttConfig, RawMessage } from './datasource/types';

/**
 * Veri işleme hattı: mesajları sözleşmeye göre ayrıştırır, canlı durumu günceller, değerlendirmeyi
 * çalıştırır, uyarı üretir ve sessiz kalan cihazları çevrimdışı sayar.
 *
 * Mobil uygulama ve web paneli bu hattı ortak kullanır; ikisi arasında yalnızca platforma bağlı
 * parçalar (ayarların nereden okunduğu, kalıcı depolama, bildirim, MQTT istemcisi) farklıdır ve
 * `PipelinePlatform` ile verilir. Böylece bir kuralın düzeltilmesi iki istemciye birlikte yansır.
 */

/** Bir durumun uyarıya dönüşmesi için kesintisiz sürmesi gereken süre (anlık sıçramaları eler) */
export const ALERT_HOLD_MS = 6_000;
/** Aynı uyarının tekrar bildirilmesi için beklenecek süre */
export const ALERT_COOLDOWN_MS = 10 * 60_000;
/** Bu süre boyunca mesaj gelmeyen cihaz çevrimdışı sayılır */
export const NODE_TIMEOUT_MS = 30_000;

export interface PipelineSettings {
  source: SourceMode;
  mqtt: MqttConfig;
  thresholds: Thresholds;
  notifications: boolean;
}

export interface PipelinePlatform {
  settings: () => PipelineSettings;
  createMqttSource: (cfg: MqttConfig) => DataSource;
  notify: (title: string, body: string) => void;
  /** Son 24 saatin dakikalık ortalamaları (yalnızca gerçek ölçümler) kalıcı saklanır. */
  storage: {
    load: () => Promise<string | null> | string | null;
    save: (value: string) => Promise<void> | void;
  };
  /** Test için saat; varsayılan `Date.now` */
  now?: () => number;
}

const METRIC_KEYS = ['co2', 'temp', 'hum', 'noise', 'lux'] as const;

export function channelOf(topic: string): Channel | undefined {
  if (topic.endsWith('/telemetry')) return 'telemetry';
  if (topic.endsWith('/occupancy')) return 'occupancy';
  if (topic.includes('/status/')) return 'status';
  if (topic.includes('/cmd/')) return 'command';
  return undefined;
}

export interface Pipeline {
  start: () => void;
  stop: () => void;
  /** Gelen (ya da uygulamadan çıkan) tek bir mesajı işler. Testler ve veri kaynakları kullanır. */
  ingest: (msg: RawMessage) => void;
  /** Cihaz zaman aşımı denetimi; çalışırken 5 sn'de bir kendiliğinden çağrılır. */
  checkNodes: () => void;
  refreshEvaluation: () => void;
  sendFanCommand: (cmd: FanCommand) => void;
  /** Kişi sayımını duraklatır / sürdürür. Broker bağlantısı yoksa false döner. */
  sendVisionCommand: (cmd: VisionCommand) => boolean;
  setScenario: (s: Scenario) => void;
  currentScenario: () => Scenario | undefined;
}

export function createPipeline(platform: PipelinePlatform): Pipeline {
  const now = platform.now ?? Date.now;
  let source: DataSource | undefined;
  let msgId = 0;
  let watchdog: ReturnType<typeof setInterval> | undefined;
  const firstSeen = new Map<string, number>();
  const lastAlerted = new Map<string, number>();
  const minuteBucket: Partial<Record<MetricKey, { minute: number; sum: number; n: number }>> = {};

  function persistMinutely() {
    try {
      void Promise.resolve(platform.storage.save(JSON.stringify(useLive.getState().minutely))).catch(() => {});
    } catch {
      // Depolama dolu ya da kapalı; grafik etkilenmez.
    }
  }

  async function restoreMinutely() {
    try {
      const raw = await platform.storage.load();
      if (!raw) return;
      const data = JSON.parse(raw) as Record<MetricKey, Point[]>;
      const cutoff = now() - 24 * 60 * 60_000;
      const trimmed = Object.fromEntries(
        Object.entries(data).map(([k, pts]) => [k, Array.isArray(pts) ? pts.filter((p) => p.t >= cutoff) : []]),
      ) as Record<MetricKey, Point[]>;
      useLive.getState().restoreMinutely(trimmed);
    } catch {
      // Bozuk veri yok sayılır.
    }
  }

  function aggregate(key: MetricKey, t: number, v: number) {
    const minute = Math.floor(t / 60_000);
    const b = minuteBucket[key];
    if (!b || b.minute !== minute) {
      if (b && b.n > 0) {
        useLive.getState().appendMinutely(key, { t: b.minute * 60_000 + 30_000, v: b.sum / b.n });
        // Simülasyon verisi kalıcı geçmişe yazılmaz; yalnızca gerçek ölçümler saklanır.
        if (key === 'co2' && platform.settings().source === 'mqtt') persistMinutely();
      }
      minuteBucket[key] = { minute, sum: v, n: 1 };
    } else {
      b.sum += v;
      b.n += 1;
    }
  }

  function reevaluate() {
    const live = useLive.getState();
    const { thresholds, notifications } = platform.settings();
    const t = now();
    const ev = evaluate({ telemetry: live.telemetry, occupancy: live.occupancy, vision: live.nodes.vision, thresholds, now: t });
    live.setEvaluation(ev);

    // Uyarı üretimi: yalnızca ciddi ve kritik durumlar, belirli bir süre devam ederse.
    const active = new Set<string>();
    for (const a of ev.advice) {
      if (severityRank(a.severity) < severityRank('serious')) continue;
      active.add(a.id);
      const since = firstSeen.get(a.id) ?? t;
      firstSeen.set(a.id, since);
      const last = lastAlerted.get(a.id) ?? 0;
      if (t - since >= ALERT_HOLD_MS && t - last >= ALERT_COOLDOWN_MS) {
        lastAlerted.set(a.id, t);
        live.addAlert({ id: `${a.id}-${t}`, adviceId: a.id, severity: a.severity, icon: a.icon, title: a.title, detail: a.detail, ts: t, read: false });
        if (notifications) platform.notify(a.title, a.detail);
      }
    }
    for (const id of [...firstSeen.keys()]) if (!active.has(id)) firstSeen.delete(id);
  }

  function ingest(msg: RawMessage) {
    const live = useLive.getState();
    const channel = channelOf(msg.topic);
    if (!channel) return;

    let valid = true;
    if (msg.direction === 'in') {
      if (channel === 'telemetry') {
        const t = parseTelemetry(msg.payload, msg.receivedAt, live.telemetry);
        valid = !!t;
        if (t) {
          live.setTelemetry(t);
          METRIC_KEYS.forEach((k) => Number.isFinite(t[k]) && aggregate(k, t.ts, t[k]));
          if (!live.nodes.esp32?.online) live.setNode('esp32', { ...live.nodes.esp32, online: true, ts: msg.receivedAt });
        }
      } else if (channel === 'occupancy') {
        const o = parseOccupancy(msg.payload, msg.receivedAt);
        valid = !!o;
        if (o) {
          live.setOccupancy(o);
          aggregate('people', o.ts, o.count);
          if (!live.nodes.vision?.online) live.setNode('vision', { ...live.nodes.vision, online: true, ts: msg.receivedAt });
        }
      } else if (channel === 'status') {
        const node = msg.topic.split('/').pop() as NodeId;
        const s = parseStatus(msg.payload, msg.receivedAt);
        valid = !!s && (node === 'esp32' || node === 'vision');
        if (s && valid) live.setNode(node, s);
      }
    }

    live.pushMessage({
      id: ++msgId,
      ts: msg.receivedAt,
      channel,
      topic: msg.topic,
      direction: msg.direction,
      bytes: msg.payload.length,
      payload: msg.payload,
      valid,
    });

    // Durum mesajı da değerlendirmeyi değiştirir (ör. kamera koptu, sayım duraklatıldı).
    if (valid && channel !== 'command') reevaluate();
  }

  /** Simülasyonun ürettiği geçmişi, akış günlüğüne ve uyarılara karıştırmadan grafiklere yükler. */
  function applyBackfill(b: Backfill) {
    const toSeries = (msgs: RawMessage[]) => {
      const out: Record<MetricKey, Point[]> = { co2: [], temp: [], hum: [], noise: [], lux: [], people: [] };
      for (const m of msgs) {
        if (m.topic.endsWith('/telemetry')) {
          const t = parseTelemetry(m.payload, m.receivedAt);
          if (t) METRIC_KEYS.forEach((k) => Number.isFinite(t[k]) && out[k].push({ t: t.ts, v: t[k] }));
        } else {
          const o = parseOccupancy(m.payload, m.receivedAt);
          if (o) out.people.push({ t: o.ts, v: o.count });
        }
      }
      return out;
    };
    useLive.setState({ history: toSeries(b.recent), minutely: toSeries(b.daily) });
  }

  function checkNodes() {
    const live = useLive.getState();
    const t = now();
    (['esp32', 'vision'] as const).forEach((id) => {
      const n = live.nodes[id];
      // Kamera görüntüsü yokken ya da sayım duraklatılmışken servis bilerek sayı göndermez; bu bir çökme
      // değildir. Servisin gerçekten kapandığını broker LWT ile bildirir.
      if (id === 'vision' && ((n?.camera && n.camera !== 'ok') || n?.paused)) return;
      const occ = live.occupancy;
      // Yaş, mesajın bu cihaza ulaştığı andan ölçülür: göndericinin saati yanlış olsa da sonuç doğru kalır.
      const lastData = id === 'esp32' ? live.telemetry?.ts : occ ? (occ.receivedAt ?? occ.ts) : undefined;
      if (n?.online && lastData && t - lastData > NODE_TIMEOUT_MS) live.setNode(id, { ...n, online: false, ts: t });
    });
    reevaluate();
  }

  function stop() {
    if (watchdog) clearInterval(watchdog);
    watchdog = undefined;
    source?.stop();
    source = undefined;
  }

  function start() {
    stop();
    const { source: mode, mqtt } = platform.settings();
    useLive.getState().resetSession();
    firstSeen.clear();
    for (const k of Object.keys(minuteBucket) as MetricKey[]) delete minuteBucket[k];

    source = mode === 'mqtt' ? platform.createMqttSource(mqtt) : new SimulationDataSource(mqtt.prefix, mqtt.roomId);
    if (source.backfill) applyBackfill(source.backfill());
    else void restoreMinutely();
    source.start({
      onMessage: ingest,
      onConnection: (state, detail) => useLive.getState().setConnection(state, detail),
    });
    watchdog = setInterval(checkNodes, 5_000);
  }

  return {
    start,
    stop,
    ingest,
    checkNodes,
    refreshEvaluation: reevaluate,
    sendFanCommand: (cmd) => source?.sendFanCommand(cmd),
    sendVisionCommand: (cmd) => source?.sendVisionCommand(cmd) ?? false,
    setScenario: (s) => {
      if (source instanceof SimulationDataSource) source.setScenario(s);
    },
    currentScenario: () => (source instanceof SimulationDataSource ? source.scenario : undefined),
  };
}
