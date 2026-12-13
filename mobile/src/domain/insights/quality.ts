import { alignSeries, correlation, type Point } from '../analysis';
import { METRICS } from '../metrics';
import { nodeLabel } from '../nodes';
import type { SensorMetricKey, Severity } from '../types';
import { MIN, fmt, mean } from './series';

/**
 * Veri kalitesi: ani sıçramalar (sensör gürültüsü mü gerçek olay mı), aynı ölçümü yapan iki düğümün
 * karşılaştırılması (sınıfın bir tarafı daha mı havasız, yoksa sensörlerden biri mi kaymış) ve düğümlerin
 * bağlantı güvenilirliği.
 */

export type NodeHistory = Record<string, Partial<Record<SensorMetricKey, Point[]>>>;

/** Ardışık iki ölçüm arasında "ani" sayılan değişim (ölçüm biriminde) */
export const ANOMALY_STEP: Partial<Record<SensorMetricKey, number>> = {
  co2: 250,
  temp: 2,
  hum: 10,
  roomTemp: 1.5,
  ductTemp: 8,
  // Ses doğası gereği ani değişir (konuşma, kahkaha, zil): sıçraması bir sensör hatası sayılmaz.
  lux: 200,
};

export interface Anomaly {
  node: string;
  metric: SensorMetricKey;
  t: number;
  value: number;
  /** spike: tek ölçümlük sıçrayıp geri döndü (gürültü) · step: yeni seviyede kaldı (gerçek olay) */
  kind: 'spike' | 'step';
  delta: number;
}

/** Ani değişimin olası nedeni (adım türünde) */
export function stepCause(metric: SensorMetricKey, delta: number): string {
  switch (metric) {
    case 'lux':
      return delta > 0 ? 'ışıklar açıldı ya da perde açıldı' : 'ışıklar kapandı ya da perde çekildi';
    case 'co2':
      return delta < 0 ? 'pencere açıldı' : 'sınıfa kalabalık girdi';
    case 'noise':
      return delta > 0 ? 'teneffüs ya da grup çalışması başladı' : 'sınıf sessizleşti';
    case 'ductTemp':
      return 'klima açıldı ya da kapandı';
    case 'temp':
    case 'roomTemp':
      return 'sensöre güneş ya da sıcak hava geldi';
    case 'hum':
      return 'pencere açıldı ya da sensör nefes/buhar aldı';
  }
}

/** Tüm düğümlerin ham geçmişinde ani değişimleri bulur; en yenisi başta. */
export function findAnomalies(history: NodeHistory): Anomaly[] {
  const out: Anomaly[] = [];
  for (const [node, metrics] of Object.entries(history)) {
    for (const [k, pts] of Object.entries(metrics) as [SensorMetricKey, Point[] | undefined][]) {
      const limit = ANOMALY_STEP[k];
      if (!pts || pts.length < 3 || limit === undefined) continue;
      for (let i = 1; i < pts.length; i++) {
        const prev = pts[i - 1]!.v;
        const cur = pts[i]!.v;
        const jump = cur - prev;
        if (Math.abs(jump) < limit) continue;
        const next = pts[i + 1]?.v;
        if (next === undefined) continue; // sonucu henüz belli değil
        const back = next - cur;
        if (Math.sign(back) === -Math.sign(jump) && Math.abs(back) >= limit * 0.6) {
          out.push({ node, metric: k, t: pts[i]!.t, value: cur, kind: 'spike', delta: jump });
          i++; // dönüş noktası ayrıca sayılmasın
        } else if (Math.abs(back) < limit * 0.5) {
          out.push({ node, metric: k, t: pts[i]!.t, value: cur, kind: 'step', delta: jump });
        }
      }
    }
  }
  return out.sort((a, b) => b.t - a.t);
}

/** İki düğüm arasındaki farkın "anlamlı" sayıldığı sınır */
const SIDE_DIFF: Partial<Record<SensorMetricKey, number>> = { co2: 150, noise: 6, lux: 80, temp: 1.5, hum: 8 };
/** Karşılaştırılan düğüm çiftleri: aynı ölçümü yapan iki sensör */
const PAIRS: { metric: SensorMetricKey; a: string; b: string }[] = [
  { metric: 'co2', a: 'sol', b: 'sag' },
  { metric: 'lux', a: 'sol', b: 'sag' },
  { metric: 'noise', a: 'sol', b: 'sag' },
  { metric: 'temp', a: 'orta', b: 'sag' },
  { metric: 'hum', a: 'orta', b: 'sag' },
];
const COMPARE_RECENT_MS = 10 * MIN;

export interface NodeComparison {
  metric: SensorMetricKey;
  a: { node: string; label: string; avg: number };
  b: { node: string; label: string; avg: number };
  /** a − b */
  diff: number;
  /** same: fark yok · side: bir taraf belirgin farklı · offset: fark sabit ve iki sensör birlikte değişiyor (kalibrasyon farkı) */
  verdict: 'same' | 'side' | 'offset';
  text: string;
  severity: Severity;
}

const SIDE_WORD: Partial<Record<SensorMetricKey, [string, string]>> = {
  co2: ['daha havasız', 'havası daha temiz'],
  lux: ['daha aydınlık', 'daha karanlık'],
  noise: ['daha gürültülü', 'daha sessiz'],
  temp: ['daha sıcak', 'daha serin'],
  hum: ['daha nemli', 'daha kuru'],
};

export function compareSides(history: NodeHistory): NodeComparison[] {
  const out: NodeComparison[] = [];
  for (const { metric, a, b } of PAIRS) {
    const pa = history[a]?.[metric];
    const pb = history[b]?.[metric];
    if (!pa?.length || !pb?.length) continue;
    const end = Math.max(pa.at(-1)!.t, pb.at(-1)!.t);
    const ra = pa.filter((p) => p.t >= end - COMPARE_RECENT_MS).map((p) => p.v);
    const rb = pb.filter((p) => p.t >= end - COMPARE_RECENT_MS).map((p) => p.v);
    const avgA = mean(ra);
    const avgB = mean(rb);
    if (avgA === undefined || avgB === undefined) continue;
    const diff = avgA - avgB;
    const limit = SIDE_DIFF[metric]!;
    const m = METRICS[metric];
    const la = nodeLabel(a);
    const lb = nodeLabel(b);
    const amount = `${fmt(Math.abs(diff), m.decimals)} ${m.unit}`;

    // Sabit fark: iki sensör birlikte inip çıkıyor ama aralarında hep aynı fark var → kalibrasyon/konum farkı.
    const al = alignSeries(pa, pb, MIN);
    const diffs = al.x.map((x, i) => x - al.y[i]!);
    const r = correlation(al.x, al.y);
    const dm = mean(diffs);
    const sd = dm === undefined ? Infinity : Math.sqrt(mean(diffs.map((d) => (d - dm) ** 2))!);
    const isOffset = diffs.length >= 10 && r !== undefined && r >= 0.7 && Math.abs(dm!) >= limit && sd < limit / 2;

    let verdict: NodeComparison['verdict'] = 'same';
    let text = `${la} ve ${lb} benzer ölçüyor (fark ${amount}).`;
    let severity: Severity = 'good';
    if (isOffset) {
      verdict = 'offset';
      severity = 'warning';
      text = `${la} ile ${lb} arasında sürekli ${amount} fark var ve ikisi birlikte değişiyor: sınıfta gerçek bir fark değil, sensörlerden birinin kalibrasyonu kaymış olabilir.`;
    } else if (Math.abs(diff) >= limit) {
      verdict = 'side';
      severity = 'warning';
      const [more] = SIDE_WORD[metric]!;
      const side = diff > 0 ? la : lb;
      text = `Sınıfın ${side.toLocaleLowerCase('tr-TR')} tarafı ${more} (${amount} fark).`;
    }
    out.push({ metric, a: { node: a, label: la, avg: avgA }, b: { node: b, label: lb, avg: avgB }, diff, verdict, text, severity });
  }
  return out;
}

/** Düğümün yazılımı değer değişmese de en geç bu aralıkla paket gönderir (FW 0.6 kalp atışı) */
export const HEARTBEAT_MS = 10_000;
/** Bu kadar paket gelmezse kesinti sayılır */
export const LINK_GAP_MS = 30_000;

/** Bir düğümün bağlantı istatistiği (oturum boyunca biriktirilir). */
export interface NodeLinkStats {
  since: number;
  lastAt: number;
  packets: number;
  /** Kesintide geçen toplam süre, ms */
  downMs: number;
  /** Kesinti sayısı */
  drops: number;
  rssiSum: number;
  rssiN: number;
  rssiMin: number;
}

export function updateLinkStats(prev: NodeLinkStats | undefined, receivedAt: number, rssi: number | undefined): NodeLinkStats {
  const s: NodeLinkStats = prev
    ? { ...prev }
    : { since: receivedAt, lastAt: receivedAt, packets: 0, downMs: 0, drops: 0, rssiSum: 0, rssiN: 0, rssiMin: 0 };
  const gap = receivedAt - s.lastAt;
  if (prev && gap > LINK_GAP_MS) {
    s.downMs += gap - HEARTBEAT_MS;
    s.drops += 1;
  }
  s.lastAt = Math.max(s.lastAt, receivedAt);
  s.packets += 1;
  if (rssi !== undefined && Number.isFinite(rssi) && rssi < 0) {
    s.rssiSum += rssi;
    s.rssiN += 1;
    s.rssiMin = s.rssiN === 1 ? rssi : Math.min(s.rssiMin, rssi);
  }
  return s;
}

export interface NodeReliability {
  node: string;
  label: string;
  /** Bağlı kalınan sürenin oranı, % */
  uptimePct: number;
  drops: number;
  /** İzlenen süre, ms */
  observedMs: number;
  rssiAvg?: number;
  rssiMin?: number;
  signal?: string;
  severity: Severity;
}

/** Wi-Fi sinyal gücünün okunuşu (dBm) */
export function signalText(rssi: number): string {
  if (rssi >= -60) return 'çok iyi';
  if (rssi >= -70) return 'iyi';
  if (rssi >= -80) return 'zayıf';
  return 'çok zayıf';
}

export function nodeReliability(stats: Record<string, NodeLinkStats>, now: number): NodeReliability[] {
  return Object.entries(stats).map(([node, s]) => {
    const observedMs = Math.max(1, now - s.since);
    const silent = now - s.lastAt;
    const ongoing = silent > LINK_GAP_MS ? silent - HEARTBEAT_MS : 0;
    const uptimePct = Math.max(0, Math.min(100, (1 - (s.downMs + ongoing) / observedMs) * 100));
    const rssiAvg = s.rssiN ? s.rssiSum / s.rssiN : undefined;
    const weak = rssiAvg !== undefined && rssiAvg < -80;
    const severity: Severity = uptimePct < 90 || ongoing > 0 ? 'serious' : uptimePct < 98 || weak ? 'warning' : 'good';
    return {
      node,
      label: nodeLabel(node),
      uptimePct,
      drops: s.drops + (ongoing > 0 ? 1 : 0),
      observedMs,
      rssiAvg,
      rssiMin: s.rssiN ? s.rssiMin : undefined,
      signal: rssiAvg !== undefined ? signalText(rssiAvg) : undefined,
      severity,
    };
  });
}
