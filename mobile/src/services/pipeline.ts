import { parseAnalysis, parseAnalysisStatus } from '@/domain/classAnalysis';
import { evaluate } from '@/domain/evaluate';
import { SENSOR_METRICS, severityRank } from '@/domain/metrics';
import { isFwObject, parseFwHealth, parseFwStatus, parseFwTelemetry, parseFwTopic, type FwTopic } from '@/domain/firmware';
import { describeMessage } from '@/domain/flowLabel';
import { co2Forecast, trackAdvice, type AuxKey, type AuxSeries } from '@/domain/insights';
import { combineNodes, nodeSummaries, VISION_NODE } from '@/domain/nodes';
import { parseRecorderStatus, parseReport, shiftedReports, type RecorderRoute } from '@/domain/reports';
import { parseRoomState, parseRoomStateStatus } from '@/domain/roomState';
import { parseOccupancy, parseStatus, topics } from '@/domain/schema';
import { withRoomCapacity } from '@/domain/thresholds';
import type { Channel, MetricKey, SourceMode, Thresholds, VisionCommand } from '@/domain/types';
import type { Scenario } from '@/services/simulation/engine';
import { emptyHistory, useLive, type Point, type SensorEntry } from '@/store/live';

import { SimulationDataSource } from './datasource/simulation';
import { SAMPLE_REPORTS } from './simulation/sampleReports';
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
/** Kalıcı geçmişte ölçüm dışı serilerin (pencere, skor) saklandığı anahtar */
const AUX_STORAGE_KEY = '_aux';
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

/** Bir konunun ne olduğu: sensör düğümü mesajı (yazılımın şeması) ya da kişi sayımı mesajı. */
export type Route =
  | { channel: Channel; fw: FwTopic; vision?: undefined; recorder?: undefined; analysis?: undefined; roomState?: undefined }
  | { channel: Channel; fw?: undefined; vision: 'occupancy' | 'status' | 'command'; recorder?: undefined; analysis?: undefined; roomState?: undefined }
  | { channel: Channel; fw?: undefined; vision?: undefined; recorder: RecorderRoute; analysis?: undefined; roomState?: undefined }
  | { channel: Channel; fw?: undefined; vision?: undefined; recorder?: undefined; analysis: 'data' | 'status'; roomState?: undefined }
  | { channel: Channel; fw?: undefined; vision?: undefined; recorder?: undefined; analysis?: undefined; roomState: 'data' | 'status' };

const FW_CHANNEL: Record<FwTopic['kind'], Channel> = {
  telemetri: 'telemetry',
  durum: 'status',
  saglik: 'status',
  olay: 'event',
  ozet: 'event',
};

/** Konuyu ayarlardaki köklere göre sınıflandırır; uygulamayı ilgilendirmeyen konular için undefined. */
export function routeOf(topic: string, cfg: Pick<MqttConfig, 'prefix' | 'roomId' | 'sensorRoot'>): Route | undefined {
  const fw = parseFwTopic(topic, cfg.sensorRoot);
  if (fw) return { channel: FW_CHANNEL[fw.kind], fw };
  const t = topics(cfg.prefix, cfg.roomId);
  if (topic === t.occupancy) return { channel: 'occupancy', vision: 'occupancy' };
  if (topic === t.visionStatus) return { channel: 'status', vision: 'status' };
  if (topic === t.visionCommand) return { channel: 'command', vision: 'command' };
  if (topic === t.reportDay) return { channel: 'event', recorder: 'day' };
  if (topic === t.reportLessons) return { channel: 'event', recorder: 'lessons' };
  if (topic === t.reportWeek) return { channel: 'event', recorder: 'week' };
  if (topic === t.recorderStatus) return { channel: 'status', recorder: 'status' };
  if (topic === t.analysis) return { channel: 'occupancy', analysis: 'data' };
  if (topic === t.analysisStatus) return { channel: 'status', analysis: 'status' };
  if (topic === t.roomState) return { channel: 'event', roomState: 'data' };
  if (topic === t.roomStateStatus) return { channel: 'status', roomState: 'status' };
  return undefined;
}

const sensorPackets = (sensors: Record<string, SensorEntry>) =>
  Object.entries(sensors).map(([node, e]) => ({ node, telemetry: e.telemetry, receivedAt: e.receivedAt }));

export interface Pipeline {
  start: () => void;
  stop: () => void;
  /** Gelen (ya da uygulamadan çıkan) tek bir mesajı işler. Testler ve veri kaynakları kullanır. */
  ingest: (msg: RawMessage) => void;
  /** Cihaz zaman aşımı denetimi; çalışırken 5 sn'de bir kendiliğinden çağrılır. */
  checkNodes: () => void;
  refreshEvaluation: () => void;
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
  const minuteBucket: Partial<Record<MetricKey | `aux:${AuxKey}`, { minute: number; sum: number; n: number }>> = {};

  function persistMinutely() {
    try {
      const { minutely, auxMinutely } = useLive.getState();
      void Promise.resolve(platform.storage.save(JSON.stringify({ ...minutely, [AUX_STORAGE_KEY]: auxMinutely }))).catch(() => {});
    } catch {
      // Depolama dolu ya da kapalı; grafik etkilenmez.
    }
  }

  async function restoreMinutely() {
    try {
      const raw = await platform.storage.load();
      if (!raw) return;
      const { [AUX_STORAGE_KEY]: auxRaw, ...data } = JSON.parse(raw) as Record<string, unknown>;
      const cutoff = now() - 24 * 60 * 60_000;
      const trim = (obj: object) =>
        Object.fromEntries(Object.entries(obj).map(([k, pts]) => [k, Array.isArray(pts) ? (pts as Point[]).filter((p) => p.t >= cutoff) : []]));
      const aux = auxRaw && typeof auxRaw === 'object' ? (trim(auxRaw) as Partial<AuxSeries>) : undefined;
      useLive.getState().restoreMinutely(trim(data) as Record<MetricKey, Point[]>, aux);
    } catch {
      // Bozuk veri yok sayılır.
    }
  }

  function aggregate(key: MetricKey | `aux:${AuxKey}`, t: number, v: number) {
    const minute = Math.floor(t / 60_000);
    const b = minuteBucket[key];
    if (!b || b.minute !== minute) {
      if (b && b.n > 0) {
        const p = { t: b.minute * 60_000 + 30_000, v: b.sum / b.n };
        if (key.startsWith('aux:')) useLive.getState().appendAuxMinutely(key.slice(4) as AuxKey, p);
        else useLive.getState().appendMinutely(key as MetricKey, p);
        // Simülasyon verisi kalıcı geçmişe yazılmaz; yalnızca gerçek ölçümler saklanır.
        if (key === 'co2' && platform.settings().source === 'mqtt') persistMinutely();
      }
      minuteBucket[key] = { minute, sum: v, n: 1 };
    } else {
      b.sum += v;
      b.n += 1;
    }
  }

  /** Ölçüm dışı seriye (pencere, skor) nokta ekler: ham seri + dakikalık ortalama */
  function appendAux(key: AuxKey, t: number, v: number) {
    useLive.getState().appendAux(key, { t, v });
    aggregate(`aux:${key}`, t, v);
  }

  function reevaluate() {
    const live = useLive.getState();
    const { thresholds, notifications } = platform.settings();
    const t = now();
    const th = withRoomCapacity(thresholds, live.occupancy);
    const forecast = live.telemetry?.warmup ? undefined : co2Forecast(live.history.co2, th);
    const ev = evaluate({
      telemetry: live.telemetry,
      occupancy: live.occupancy,
      vision: live.nodes.vision,
      thresholds: th,
      now: t,
      nodes: nodeSummaries(live.sensors, live.nodes),
      co2MinutesToWarn: forecast?.minutesToWarn,
    });
    live.setEvaluation(ev);
    // Skorun seyri ve önerilerin sonucu için kayıt (yalnızca taze ölçüm varken).
    if (ev.score !== null && live.telemetry && t - live.telemetry.ts <= 30_000) appendAux('score', t, ev.score);
    const spans = trackAdvice(live.adviceSpans, ev.advice, t);
    if (spans !== live.adviceSpans) live.setAdviceSpans(spans);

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
    const route = routeOf(msg.topic, platform.settings().mqtt);
    if (!route) return;
    const { channel } = route;

    let valid = true;
    if (msg.direction === 'in') {
      if (route.fw) {
        const { node, kind } = route.fw;
        const prev = live.nodes[node];
        if (kind === 'telemetri') {
          const t = parseFwTelemetry(msg.payload, node, msg.receivedAt);
          valid = !!t;
          if (t) {
            live.setSensor(node, t, msg.receivedAt);
            // Sınıf değeri: tüm düğümlerin son paketlerinden (kopan düğüm hariç) yeniden hesaplanır.
            const room = combineNodes(sensorPackets(useLive.getState().sensors), msg.receivedAt)!;
            live.setTelemetry(room);
            SENSOR_METRICS.forEach((k) => {
              const v = room[k];
              if (v !== undefined && Number.isFinite(v)) aggregate(k, room.ts, v);
            });
            if (room.windows) appendAux('window', room.ts, room.windows.filter(Boolean).length);
            if (!prev?.online) live.setNode(node, { ...prev, online: true, ts: msg.receivedAt });
          }
        } else if (kind === 'durum') {
          const s = parseFwStatus(msg.payload, msg.receivedAt);
          valid = !!s;
          // Sağlık tablosu ayrı (retained) mesajla gelir; durum değişince kaybolmasın.
          if (s) live.setNode(node, { ...s, health: prev?.health });
        } else if (kind === 'saglik') {
          const health = parseFwHealth(msg.payload);
          valid = !!health;
          if (health) live.setNode(node, { online: prev?.online ?? false, ts: prev?.ts ?? msg.receivedAt, ...prev, health });
        } else {
          valid = isFwObject(msg.payload);
        }
      } else if (route.vision === 'occupancy') {
        const o = parseOccupancy(msg.payload, msg.receivedAt);
        valid = !!o;
        if (o) {
          live.setOccupancy(o);
          aggregate('people', o.ts, o.count);
          if (!live.nodes.vision?.online) live.setNode('vision', { ...live.nodes.vision, online: true, ts: msg.receivedAt });
        }
      } else if (route.vision === 'status') {
        const s = parseStatus(msg.payload, msg.receivedAt);
        valid = !!s;
        if (s) live.setNode(VISION_NODE, s);
      } else if (route.analysis === 'data') {
        const a = parseAnalysis(msg.payload, msg.receivedAt);
        valid = !!a;
        if (a) live.setAnalysis(a);
      } else if (route.analysis === 'status') {
        const s = parseAnalysisStatus(msg.payload, msg.receivedAt);
        valid = !!s;
        if (s) live.setAnalysisStatus(s);
      } else if (route.roomState === 'data') {
        const r = parseRoomState(msg.payload, msg.receivedAt);
        valid = !!r;
        if (r) live.setRoomState(r);
      } else if (route.roomState === 'status') {
        const s = parseRoomStateStatus(msg.payload, msg.receivedAt);
        valid = !!s;
        if (s) live.setRoomStateStatus(s);
      } else if (route.recorder === 'status') {
        const s = parseRecorderStatus(msg.payload, msg.receivedAt);
        valid = !!s;
        if (s) live.setReport('recorder', s);
      } else if (route.recorder) {
        const r = parseReport(route.recorder, msg.payload);
        valid = !!r;
        if (r) live.setReport(route.recorder, r);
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
      ...describeMessage(
        route.fw ? { fw: route.fw } : route.recorder ? { recorder: route.recorder } : route.analysis ? { analysis: route.analysis } : route.roomState ? { roomState: route.roomState } : { vision: route.vision },
        msg.payload,
      ),
    });

    // Durum mesajı da değerlendirmeyi değiştirir (ör. kamera koptu, sayım duraklatıldı). Raporlar ve kamera analizi
    // ortam değerlendirmesine girmez.
    if (valid && channel !== 'command' && !route.recorder && !route.analysis && !route.roomState) reevaluate();
  }

  /** Simülasyonun ürettiği geçmişi, akış günlüğüne ve uyarılara karıştırmadan grafiklere yükler. */
  function applyBackfill(b: Backfill) {
    const toSeries = (msgs: RawMessage[]) => {
      const out = emptyHistory();
      const windows: Point[] = [];
      const perNode: Record<string, Partial<Record<MetricKey, Point[]>>> = {};
      const sensors: Record<string, SensorEntry> = {};
      const cfg = platform.settings().mqtt;
      for (const m of [...msgs].sort((a, b) => a.receivedAt - b.receivedAt)) {
        const route = routeOf(m.topic, cfg);
        if (route?.fw?.kind === 'telemetri') {
          const { node } = route.fw;
          const t = parseFwTelemetry(m.payload, node, m.receivedAt);
          if (!t) continue;
          sensors[node] = { telemetry: t, receivedAt: m.receivedAt };
          const room = combineNodes(sensorPackets(sensors), m.receivedAt)!;
          const nh = (perNode[node] ??= {});
          if (room.windows) windows.push({ t: room.ts, v: room.windows.filter(Boolean).length });
          SENSOR_METRICS.forEach((k) => {
            const v = room[k];
            if (v !== undefined && Number.isFinite(v)) out[k].push({ t: room.ts, v });
            const nv = t[k];
            if (nv !== undefined && Number.isFinite(nv)) (nh[k] ??= []).push({ t: t.ts, v: nv });
          });
        } else if (route?.vision === 'occupancy') {
          const o = parseOccupancy(m.payload, m.receivedAt);
          if (o) out.people.push({ t: o.ts, v: o.count });
        }
      }
      return { series: out, perNode, windows };
    };
    const recent = toSeries(b.recent);
    const daily = toSeries(b.daily);
    useLive.setState({
      history: recent.series,
      nodeHistory: recent.perNode,
      minutely: daily.series,
      aux: { window: recent.windows, score: [] },
      auxMinutely: { window: daily.windows, score: [] },
    });
  }

  function checkNodes() {
    const live = useLive.getState();
    const t = now();
    const ids = new Set([VISION_NODE, ...Object.keys(live.nodes), ...Object.keys(live.sensors)]);
    ids.forEach((id) => {
      const n = live.nodes[id];
      // Kamera görüntüsü yokken ya da sayım duraklatılmışken servis bilerek sayı göndermez; bu bir çökme
      // değildir. Servisin gerçekten kapandığını broker LWT ile bildirir.
      if (id === VISION_NODE && ((n?.camera && n.camera !== 'ok') || n?.paused)) return;
      const occ = live.occupancy;
      // Yaş, mesajın bu cihaza ulaştığı andan ölçülür: göndericinin saati yanlış olsa da sonuç doğru kalır.
      const lastData = id === VISION_NODE ? (occ ? (occ.receivedAt ?? occ.ts) : undefined) : live.sensors[id]?.receivedAt;
      if (n?.online && lastData && t - lastData > NODE_TIMEOUT_MS) live.setNode(id, { ...n, online: false, ts: t });
    });
    // Kopan düğümün ölçümleri sınıf değerinden çıkarılır (grafiğe yeni nokta eklenmez).
    const packets = sensorPackets(live.sensors);
    if (packets.length) useLive.setState({ telemetry: combineNodes(packets, t) });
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

    source = mode === 'mqtt' ? platform.createMqttSource(mqtt) : new SimulationDataSource(mqtt);
    if (source.backfill) applyBackfill(source.backfill());
    else void restoreMinutely();
    // Simülasyonda kayıt servisi yok: Raporlar ekranı örnek raporlarla dolar (ekranda "örnek" yazar).
    if (mode !== 'mqtt') useLive.setState({ reports: { ...shiftedReports(SAMPLE_REPORTS, now()), sample: true } });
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
    sendVisionCommand: (cmd) => source?.sendVisionCommand(cmd) ?? false,
    setScenario: (s) => {
      if (source instanceof SimulationDataSource) source.setScenario(s);
    },
    currentScenario: () => (source instanceof SimulationDataSource ? source.scenario : undefined),
  };
}
