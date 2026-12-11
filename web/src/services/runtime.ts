import { evaluate } from '@/domain/evaluate';
import { severityRank } from '@/domain/metrics';
import { parseOccupancy, parseStatus, parseTelemetry } from '@/domain/schema';
import type { Channel, FanCommand, MetricKey, NodeId } from '@/domain/types';
import { WebMqttDataSource } from '~/services/mqttSource';
import { SimulationDataSource } from '@/services/datasource/simulation';
import type { Backfill, DataSource, RawMessage } from '@/services/datasource/types';
import type { Scenario } from '@/services/simulation/engine';
import { useLive, type Point } from '@/store/live';

import { useSettings } from '~/store/settings';

/**
 * Mobil uygulamadaki `services/runtime.ts` ile aynı hat: mesajları sözleşmeye göre ayrıştırır, canlı
 * durumu günceller, değerlendirmeyi çalıştırır ve uyarı üretir. Platforma özgü iki fark vardır:
 * kalıcı geçmiş `localStorage`'da tutulur, bildirimler tarayıcı bildirimi olarak gösterilir.
 */

const ALERT_HOLD_MS = 6_000;
const ALERT_COOLDOWN_MS = 10 * 60_000;
const NODE_TIMEOUT_MS = 30_000;
const MINUTELY_KEY = 'aeroclass.web.minutely.v1';

let source: DataSource | undefined;
let msgId = 0;
let watchdog: ReturnType<typeof setInterval> | undefined;

const firstSeen = new Map<string, number>();
const lastAlerted = new Map<string, number>();
const minuteBucket: Partial<Record<MetricKey, { minute: number; sum: number; n: number }>> = {};

function channelOf(topic: string): Channel | undefined {
  if (topic.endsWith('/telemetry')) return 'telemetry';
  if (topic.endsWith('/occupancy')) return 'occupancy';
  if (topic.includes('/status/')) return 'status';
  if (topic.includes('/cmd/')) return 'command';
  return undefined;
}

function notify(title: string, body: string) {
  if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
  try {
    new Notification(title, { body, icon: '/favicon.png', tag: title });
  } catch {
    // Bazı tarayıcılar sekme arka plandayken bildirime izin vermez.
  }
}

export async function requestNotificationPermission(): Promise<boolean> {
  if (typeof Notification === 'undefined') return false;
  if (Notification.permission === 'granted') return true;
  if (Notification.permission === 'denied') return false;
  return (await Notification.requestPermission()) === 'granted';
}

function persistMinutely() {
  try {
    localStorage.setItem(MINUTELY_KEY, JSON.stringify(useLive.getState().minutely));
  } catch {
    // Depolama dolu ya da kapalı; grafik etkilenmez.
  }
}

function restoreMinutely() {
  try {
    const raw = localStorage.getItem(MINUTELY_KEY);
    if (!raw) return;
    const data = JSON.parse(raw) as Record<MetricKey, Point[]>;
    const cutoff = Date.now() - 24 * 60 * 60_000;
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
      if (key === 'co2' && useSettings.getState().source === 'mqtt') persistMinutely();
    }
    minuteBucket[key] = { minute, sum: v, n: 1 };
  } else {
    b.sum += v;
    b.n += 1;
  }
}

function reevaluate() {
  const live = useLive.getState();
  const { thresholds, notifications } = useSettings.getState();
  const now = Date.now();
  const ev = evaluate({ telemetry: live.telemetry, occupancy: live.occupancy, thresholds, now });
  live.setEvaluation(ev);

  const active = new Set<string>();
  for (const a of ev.advice) {
    if (severityRank(a.severity) < severityRank('serious')) continue;
    active.add(a.id);
    const since = firstSeen.get(a.id) ?? now;
    firstSeen.set(a.id, since);
    const last = lastAlerted.get(a.id) ?? 0;
    if (now - since >= ALERT_HOLD_MS && now - last >= ALERT_COOLDOWN_MS) {
      lastAlerted.set(a.id, now);
      live.addAlert({ id: `${a.id}-${now}`, adviceId: a.id, severity: a.severity, icon: a.icon, title: a.title, detail: a.detail, ts: now, read: false });
      if (notifications) notify(a.title, a.detail);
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
        (['co2', 'temp', 'hum', 'noise', 'lux'] as const).forEach((k) => Number.isFinite(t[k]) && aggregate(k, t.ts, t[k]));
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

  if (valid && (channel === 'telemetry' || channel === 'occupancy')) reevaluate();
}

const METRIC_KEYS = ['co2', 'temp', 'hum', 'noise', 'lux'] as const;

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
  const now = Date.now();
  (['esp32', 'vision'] as const).forEach((id) => {
    const n = live.nodes[id];
    const lastData = id === 'esp32' ? live.telemetry?.ts : live.occupancy?.ts;
    if (n?.online && lastData && now - lastData > NODE_TIMEOUT_MS) live.setNode(id, { ...n, online: false, ts: now });
  });
  reevaluate();
}

export function startRuntime() {
  stopRuntime();
  const { source: mode, mqtt } = useSettings.getState();
  useLive.getState().resetSession();
  firstSeen.clear();
  for (const k of Object.keys(minuteBucket) as MetricKey[]) delete minuteBucket[k];

  source = mode === 'mqtt' ? new WebMqttDataSource(mqtt) : new SimulationDataSource(mqtt.prefix, mqtt.roomId);
  if (source.backfill) applyBackfill(source.backfill());
  else restoreMinutely();
  source.start({
    onMessage: ingest,
    onConnection: (state, detail) => useLive.getState().setConnection(state, detail),
  });
  watchdog = setInterval(checkNodes, 5_000);
}

export function stopRuntime() {
  if (watchdog) clearInterval(watchdog);
  watchdog = undefined;
  source?.stop();
  source = undefined;
}

export function sendFanCommand(cmd: FanCommand) {
  source?.sendFanCommand(cmd);
}

export function setScenario(s: Scenario) {
  if (source instanceof SimulationDataSource) source.setScenario(s);
}

export function currentScenario(): Scenario | undefined {
  return source instanceof SimulationDataSource ? source.scenario : undefined;
}

export function refreshEvaluation() {
  reevaluate();
}
