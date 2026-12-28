import { create } from 'zustand';

import type { AnalysisStatus, ClassAnalysis } from '@/domain/classAnalysis';
import type { Evaluation } from '@/domain/evaluate';
import { emptyAux, updateLinkStats, type AdviceSpan, type AuxKey, type AuxSeries, type NodeLinkStats } from '@/domain/insights';
import { SENSOR_METRICS } from '@/domain/metrics';
import type { Reports } from '@/domain/reports';
import type { RoomState, RoomStateStatus } from '@/domain/roomState';
import type {
  Channel,
  ConnectionState,
  FlowMessage,
  MetricKey,
  NodeId,
  NodeStatus,
  Occupancy,
  SensorMetricKey,
  Severity,
  Telemetry,
} from '@/domain/types';

export interface Point {
  t: number;
  v: number;
}

export interface ChannelStats {
  count: number;
  bytes: number;
  invalid: number;
  lastTs: number;
  /** Son 10 saniyedeki mesaj zamanları (hız hesabı için) */
  recent: number[];
}

export interface AlertEntry {
  id: string;
  adviceId: string;
  severity: Severity;
  icon: string;
  title: string;
  detail: string;
  ts: number;
  read: boolean;
}

/** Ham veride tutulan süre (5 dk ve 30 dk grafikleri bu veriden çizilir) */
export const RAW_WINDOW_MS = 30 * 60 * 1000;
/** Dakikalık ortalamalarda tutulan süre (24 sa grafiği) */
export const AGG_WINDOW_MS = 24 * 60 * 60 * 1000;
const MAX_MESSAGES = 250;
const MAX_ALERTS = 200;

export const emptyHistory = (): Record<MetricKey, Point[]> => ({
  co2: [],
  temp: [],
  hum: [],
  roomTemp: [],
  ductTemp: [],
  noise: [],
  lux: [],
  people: [],
});

/** Bir sensör düğümünün son paketi (o düğümün kendi ölçümleri) ve telefona ulaştığı an */
export interface SensorEntry {
  telemetry: Telemetry;
  receivedAt: number;
}

const metricValue = (t: Telemetry, k: SensorMetricKey): number | undefined => t[k];
const emptyStats = (): Record<Channel, ChannelStats> => ({
  telemetry: { count: 0, bytes: 0, invalid: 0, lastTs: 0, recent: [] },
  occupancy: { count: 0, bytes: 0, invalid: 0, lastTs: 0, recent: [] },
  status: { count: 0, bytes: 0, invalid: 0, lastTs: 0, recent: [] },
  event: { count: 0, bytes: 0, invalid: 0, lastTs: 0, recent: [] },
  command: { count: 0, bytes: 0, invalid: 0, lastTs: 0, recent: [] },
});

export interface LiveState {
  connection: ConnectionState;
  connectionDetail?: string;
  connectedSince?: number;
  /** Sınıf değeri: düğümlerin birleştirilmiş ölçümü (bkz. `combineNodes`) */
  telemetry?: Telemetry;
  /** Her sensör düğümünün (sol, orta, sag) son paketi */
  sensors: Record<string, SensorEntry>;
  /** Düğüm bazında son 30 dakikanın ölçümleri (düğüm karşılaştırma grafikleri) */
  nodeHistory: Record<string, Partial<Record<SensorMetricKey, Point[]>>>;
  occupancy?: Occupancy;
  nodes: Partial<Record<NodeId, NodeStatus>>;
  history: Record<MetricKey, Point[]>;
  minutely: Record<MetricKey, Point[]>;
  /** Ölçüm dışı seriler (açık pencere sayısı, ortam skoru): ham, son 30 dk */
  aux: AuxSeries;
  /** Aynı serilerin dakikalık ortalamaları, son 24 sa */
  auxMinutely: AuxSeries;
  /** Düğüm bağlantı istatistikleri (kesinti, sinyal gücü) */
  linkStats: Record<string, NodeLinkStats>;
  /** Önerilerin başlangıç/bitiş zamanları (önerinin sonucu izlenir) */
  adviceSpans: AdviceSpan[];
  /** Kayıt servisinin son raporları (retained) ve servis durumu */
  reports: Reports;
  /** Kamera analizi (ML programı): sınıfın son özeti ve programın durumu */
  analysis?: ClassAnalysis;
  analysisStatus?: AnalysisStatus;
  /** Sınıf durumu modelleri: klima, sıcaklık sensörü, genel durum */
  roomState?: RoomState;
  roomStateStatus?: RoomStateStatus;
  evaluation?: Evaluation;
  messages: FlowMessage[];
  stats: Record<Channel, ChannelStats>;
  alerts: AlertEntry[];
  /** Sunum için: Akış ekranındaki mesaj listesini dondurur */
  paused: boolean;

  setConnection: (s: ConnectionState, detail?: string) => void;
  pushMessage: (m: FlowMessage) => void;
  setTelemetry: (t: Telemetry) => void;
  setSensor: (node: string, t: Telemetry, receivedAt: number) => void;
  setOccupancy: (o: Occupancy) => void;
  setNode: (id: NodeId, s: NodeStatus) => void;
  setEvaluation: (e: Evaluation) => void;
  appendMinutely: (key: MetricKey, p: Point) => void;
  restoreMinutely: (m: Record<MetricKey, Point[]>, aux?: Partial<AuxSeries>) => void;
  appendAux: (key: AuxKey, p: Point) => void;
  appendAuxMinutely: (key: AuxKey, p: Point) => void;
  setAdviceSpans: (spans: AdviceSpan[]) => void;
  setReport: <K extends keyof Reports>(key: K, value: Reports[K]) => void;
  setAnalysis: (a: ClassAnalysis) => void;
  setAnalysisStatus: (s: AnalysisStatus) => void;
  setRoomState: (s: RoomState) => void;
  setRoomStateStatus: (s: RoomStateStatus) => void;
  addAlert: (a: AlertEntry) => void;
  markAlertsRead: () => void;
  clearAlerts: () => void;
  setPaused: (p: boolean) => void;
  resetSession: () => void;
}

/** Aynı saniye içinde gelen noktalar tek nokta sayılır (üç düğüm aynı anda paket gönderince grafik zikzak yapmasın). */
export const SAME_POINT_MS = 1000;

export function pushPoint(arr: Point[], p: Point, windowMs: number): Point[] {
  const cutoff = p.t - windowMs;
  let start = 0;
  while (start < arr.length && arr[start]!.t < cutoff) start++;
  const next = start > 0 ? arr.slice(start) : arr.slice();
  const last = next.at(-1);
  if (last && p.t < last.t) {
    // Geç gelen nokta (ör. en taze düğüm sustuğunda birleşik zaman geri gider): sıraya yerleştir, grafik geri sarmasın.
    let i = next.length - 1;
    while (i >= 0 && next[i]!.t > p.t) i--;
    if (i >= 0 && p.t - next[i]!.t < SAME_POINT_MS) next[i] = p;
    else next.splice(i + 1, 0, p);
    return next;
  }
  if (last && p.t - last.t < SAME_POINT_MS) next[next.length - 1] = p;
  else next.push(p);
  return next;
}

export const useLive = create<LiveState>()((set) => ({
  connection: 'idle',
  nodes: {},
  sensors: {},
  nodeHistory: {},
  history: emptyHistory(),
  minutely: emptyHistory(),
  aux: emptyAux(),
  auxMinutely: emptyAux(),
  linkStats: {},
  adviceSpans: [],
  reports: {},
  messages: [],
  stats: emptyStats(),
  alerts: [],
  paused: false,

  setConnection: (connection, connectionDetail) =>
    set((s) => ({
      connection,
      connectionDetail,
      connectedSince: connection === 'online' ? (s.connection === 'online' ? s.connectedSince : Date.now()) : undefined,
    })),

  pushMessage: (m) =>
    set((s) => {
      const st = s.stats[m.channel];
      const recent = st.recent.filter((t) => m.ts - t < 10_000);
      recent.push(m.ts);
      return {
        messages: s.paused ? s.messages : [m, ...s.messages].slice(0, MAX_MESSAGES),
        stats: {
          ...s.stats,
          [m.channel]: {
            count: st.count + 1,
            bytes: st.bytes + m.bytes,
            invalid: st.invalid + (m.valid ? 0 : 1),
            lastTs: m.ts,
            recent,
          },
        },
      };
    }),

  setTelemetry: (t) =>
    set((s) => {
      const h = { ...s.history };
      SENSOR_METRICS.forEach((k) => {
        const v = metricValue(t, k);
        if (v !== undefined && Number.isFinite(v)) h[k] = pushPoint(h[k], { t: t.ts, v }, RAW_WINDOW_MS);
      });
      return { telemetry: t, history: h };
    }),

  setSensor: (node, t, receivedAt) =>
    set((s) => {
      const prev = s.nodeHistory[node] ?? {};
      const h: Partial<Record<SensorMetricKey, Point[]>> = { ...prev };
      SENSOR_METRICS.forEach((k) => {
        const v = metricValue(t, k);
        if (v !== undefined && Number.isFinite(v)) h[k] = pushPoint(prev[k] ?? [], { t: t.ts, v }, RAW_WINDOW_MS);
      });
      return {
        sensors: { ...s.sensors, [node]: { telemetry: t, receivedAt } },
        nodeHistory: { ...s.nodeHistory, [node]: h },
        linkStats: { ...s.linkStats, [node]: updateLinkStats(s.linkStats[node], receivedAt, t.rssi) },
      };
    }),

  setOccupancy: (o) =>
    set((s) => ({
      occupancy: o,
      history: { ...s.history, people: pushPoint(s.history.people, { t: o.ts, v: o.count }, RAW_WINDOW_MS) },
    })),

  setNode: (id, status) => set((s) => ({ nodes: { ...s.nodes, [id]: status } })),
  setEvaluation: (evaluation) => set({ evaluation }),

  appendMinutely: (key, p) =>
    set((s) => ({ minutely: { ...s.minutely, [key]: pushPoint(s.minutely[key], p, AGG_WINDOW_MS) } })),
  restoreMinutely: (m, aux) => set({ minutely: { ...emptyHistory(), ...m }, auxMinutely: { ...emptyAux(), ...aux } }),
  appendAux: (key, p) => set((s) => ({ aux: { ...s.aux, [key]: pushPoint(s.aux[key], p, RAW_WINDOW_MS) } })),
  appendAuxMinutely: (key, p) =>
    set((s) => ({ auxMinutely: { ...s.auxMinutely, [key]: pushPoint(s.auxMinutely[key], p, AGG_WINDOW_MS) } })),
  setAdviceSpans: (adviceSpans) => set({ adviceSpans }),
  setReport: (key, value) => set((s) => ({ reports: { ...s.reports, [key]: value } })),
  setAnalysis: (analysis) => set({ analysis }),
  // Program kapanınca son özet de silinir; eski bir durum canlıymış gibi kalmasın.
  setAnalysisStatus: (analysisStatus) => set((s) => ({ analysisStatus, analysis: analysisStatus.online ? s.analysis : undefined })),
  setRoomState: (roomState) => set({ roomState }),
  setRoomStateStatus: (roomStateStatus) => set((s) => ({ roomStateStatus, roomState: roomStateStatus.online ? s.roomState : undefined })),

  addAlert: (a) => set((s) => ({ alerts: [a, ...s.alerts].slice(0, MAX_ALERTS) })),
  markAlertsRead: () => set((s) => ({ alerts: s.alerts.map((a) => (a.read ? a : { ...a, read: true })) })),
  clearAlerts: () => set({ alerts: [] }),
  setPaused: (paused) => set({ paused }),

  resetSession: () =>
    set({
      telemetry: undefined,
      sensors: {},
      nodeHistory: {},
      occupancy: undefined,
      nodes: {},
      history: emptyHistory(),
      minutely: emptyHistory(),
      aux: emptyAux(),
      auxMinutely: emptyAux(),
      linkStats: {},
      adviceSpans: [],
      reports: {},
      analysis: undefined,
      analysisStatus: undefined,
      roomState: undefined,
      roomStateStatus: undefined,
      evaluation: undefined,
      messages: [],
      stats: emptyStats(),
    }),
}));
