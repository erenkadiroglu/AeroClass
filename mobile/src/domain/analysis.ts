import { metricGoodBand, METRICS } from './metrics';
import type { MetricKey, Thresholds } from './types';

/**
 * Grafik ekranlarındaki analizler: aralık istatistikleri, eşik dışında geçen süre, eğilim ve iki ölçüm
 * arasındaki ilişki. Saf fonksiyonlardır; mobil ve web aynı sonuçları gösterir.
 */

export interface Point {
  t: number;
  v: number;
}

export type TrendDir = 'rising' | 'falling' | 'steady';

export interface SeriesAnalysis {
  n: number;
  first: number;
  last: number;
  min: number;
  max: number;
  avg: number;
  /** İyi aralığın (grafikteki yeşil bant) dışında geçen sürenin oranı, 0–1. İyi aralığı olmayan ölçümde undefined. */
  outShare?: number;
  /** İyi aralıktan kaç kez dışarı çıkıldı */
  exceedances?: number;
  /** Doğrusal eğilim: 10 dakikadaki değişim (ölçüm biriminde) */
  slopePer10m: number;
  trend: TrendDir;
}

/** Eğilimin "değişmiyor" sayılacağı sınır (10 dk'daki değişim). Ölçümün olağan oynamasına göre seçildi. */
const STEADY_PER_10M: Record<MetricKey, number> = {
  co2: 40,
  temp: 0.3,
  hum: 1.5,
  roomTemp: 0.3,
  ductTemp: 1,
  noise: 2,
  lux: 30,
  people: 1,
};

/** En küçük kareler eğimi (birim / ms). Tek nokta ya da sıfır süre için 0. */
export function slope(points: Point[]): number {
  const n = points.length;
  if (n < 2) return 0;
  const t0 = points[0]!.t;
  let sx = 0;
  let sy = 0;
  let sxx = 0;
  let sxy = 0;
  for (const p of points) {
    const x = p.t - t0;
    sx += x;
    sy += p.v;
    sxx += x * x;
    sxy += x * p.v;
  }
  const den = n * sxx - sx * sx;
  return den === 0 ? 0 : (n * sxy - sx * sy) / den;
}

export function analyze(metric: MetricKey, points: Point[], th: Thresholds): SeriesAnalysis | undefined {
  if (!points.length) return undefined;
  let min = Infinity;
  let max = -Infinity;
  let sum = 0;
  for (const p of points) {
    min = Math.min(min, p.v);
    max = Math.max(max, p.v);
    sum += p.v;
  }

  // İyi aralık dışı süre: grafikteki yeşil bantla aynı sınırlar. Her nokta bir sonrakine kadar geçerli sayılır
  // (düzensiz örneklemede de doğru oran). CO₂ ve seste sınır değerin kendisi de dışarıda sayılır ("1.000 ppm altı").
  let outShare: number | undefined;
  let exceedances: number | undefined;
  // Kişi sayısının ve menfezin iyi aralığı yoktur; grafikte aralık dışı süre de verilmez.
  const band = metricGoodBand(metric, th);
  const upperInclusive = metric === 'co2' || metric === 'noise';
  const outside = (v: number) =>
    !!band && ((band.max !== undefined && (upperInclusive ? v >= band.max : v > band.max)) || (band.min !== undefined && v < band.min));
  if (band) {
    let outMs = 0;
    let totalMs = 0;
    exceedances = 0;
    let prevBad = false;
    points.forEach((p, i) => {
      const bad = outside(p.v);
      if (bad && !prevBad && i > 0) exceedances!++;
      prevBad = bad;
      const next = points[i + 1];
      if (!next) return;
      const dt = Math.max(0, next.t - p.t);
      totalMs += dt;
      if (bad) outMs += dt;
    });
    outShare = totalMs > 0 ? outMs / totalMs : prevBad ? 1 : 0;
  }

  const slopePer10m = slope(points) * 10 * 60_000;
  const trend: TrendDir = Math.abs(slopePer10m) < STEADY_PER_10M[metric] ? 'steady' : slopePer10m > 0 ? 'rising' : 'falling';

  return {
    n: points.length,
    first: points[0]!.v,
    last: points.at(-1)!.v,
    min,
    max,
    avg: sum / points.length,
    outShare,
    exceedances,
    slopePer10m,
    trend,
  };
}

export const TREND_TEXT: Record<TrendDir, string> = { rising: 'Yükseliyor', falling: 'Düşüyor', steady: 'Sabit' };
export const TREND_ICON: Record<TrendDir, string> = { rising: 'trending-up', falling: 'trending-down', steady: 'trending-neutral' };

/**
 * İki seriyi ortak zaman kovalarına (varsayılan 30 sn) oturtur; ikisinde de değeri olan kovaları döndürür.
 * Farklı sıklıkta gelen ölçümleri (ör. 10 sn'de bir telemetri, değiştikçe kişi sayısı) karşılaştırmak için.
 */
export function alignSeries(a: Point[], b: Point[], bucketMs = 30_000): { x: number[]; y: number[] } {
  const bucket = (pts: Point[]) => {
    const m = new Map<number, { s: number; n: number }>();
    for (const p of pts) {
      const k = Math.floor(p.t / bucketMs);
      const e = m.get(k) ?? { s: 0, n: 0 };
      e.s += p.v;
      e.n += 1;
      m.set(k, e);
    }
    return m;
  };
  const ma = bucket(a);
  const mb = bucket(b);
  const x: number[] = [];
  const y: number[] = [];
  [...ma.keys()].sort((p, q) => p - q).forEach((k) => {
    const eb = mb.get(k);
    if (!eb) return;
    const ea = ma.get(k)!;
    x.push(ea.s / ea.n);
    y.push(eb.s / eb.n);
  });
  return { x, y };
}

/** Pearson korelasyon katsayısı; en az 5 ortak nokta ve iki seride de değişim yoksa undefined. */
export function correlation(x: number[], y: number[]): number | undefined {
  const n = Math.min(x.length, y.length);
  if (n < 5) return undefined;
  const mx = x.reduce((s, v) => s + v, 0) / n;
  const my = y.reduce((s, v) => s + v, 0) / n;
  let sxy = 0;
  let sxx = 0;
  let syy = 0;
  for (let i = 0; i < n; i++) {
    const dx = x[i]! - mx;
    const dy = y[i]! - my;
    sxy += dx * dy;
    sxx += dx * dx;
    syy += dy * dy;
  }
  if (sxx === 0 || syy === 0) return undefined;
  return sxy / Math.sqrt(sxx * syy);
}

/** "güçlü pozitif ilişki" gibi okunur bir özet. */
export function correlationText(r: number | undefined): string {
  if (r === undefined) return 'Karşılaştırmak için yeterli veri yok';
  const a = Math.abs(r);
  const strength = a >= 0.7 ? 'güçlü' : a >= 0.4 ? 'orta' : a >= 0.2 ? 'zayıf' : 'belirgin değil';
  if (strength === 'belirgin değil') return 'Belirgin bir ilişki yok';
  return `${strength.charAt(0).toLocaleUpperCase('tr-TR') + strength.slice(1)} ${r > 0 ? 'pozitif' : 'negatif'} ilişki`;
}

/** Hazır karşılaştırmalar: derste anlatılabilecek neden-sonuç ilişkileri. */
export interface ComparePreset {
  key: string;
  a: MetricKey;
  b: MetricKey;
  label: string;
  hint: string;
}

export const COMPARE_PRESETS: ComparePreset[] = [
  { key: 'people-co2', a: 'people', b: 'co2', label: 'Kişi × hava kalitesi', hint: 'Sınıf doldukça CO₂ yükselir; pencere açılınca düşer.' },
  { key: 'duct-room', a: 'ductTemp', b: 'roomTemp', label: 'Menfez × sınıf', hint: 'Klima ısıtırken menfez yükselir, sınıf gecikmeli olarak ısınır.' },
  { key: 'people-noise', a: 'people', b: 'noise', label: 'Kişi × gürültü', hint: 'Teneffüste ve kalabalıkta ses seviyesi artar.' },
  { key: 'temp-room', a: 'temp', b: 'roomTemp', label: 'İki termometre', hint: 'DHT11 ve DS18B20 sıcaklık sensörleri birbirine yakın ölçmeli; fark sensör konumunu gösterir.' },
];

/** Grafikteki ölçümleri CSV'ye çevirir (Excel'in Türkçe ayarı için `;` ayraç, ondalık virgül). */
export function toCsv(columns: { key: string; label: string; points: Point[]; decimals: number }[], bucketMs = 60_000): string {
  const rows = new Map<number, Record<string, number>>();
  for (const c of columns) {
    const sums = new Map<number, { s: number; n: number }>();
    for (const p of c.points) {
      const k = Math.floor(p.t / bucketMs) * bucketMs;
      const e = sums.get(k) ?? { s: 0, n: 0 };
      e.s += p.v;
      e.n += 1;
      sums.set(k, e);
    }
    sums.forEach((e, k) => {
      const r = rows.get(k) ?? {};
      r[c.key] = e.s / e.n;
      rows.set(k, r);
    });
  }
  const pad = (n: number) => String(n).padStart(2, '0');
  const stamp = (t: number) => {
    const d = new Date(t);
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  };
  const head = ['Zaman', ...columns.map((c) => c.label)].join(';');
  const body = [...rows.keys()]
    .sort((a, b) => a - b)
    .map((k) => {
      const r = rows.get(k)!;
      return [stamp(k), ...columns.map((c) => (r[c.key] === undefined ? '' : r[c.key]!.toFixed(c.decimals).replace('.', ',')))].join(';');
    });
  return [head, ...body].join('\n');
}

/** "+45 ppm / 10 dk"; sıfıra yuvarlanan eğim işaretsiz yazılır ("0,0 °C / 10 dk", "−0,0" değil). */
export function slopeText(metric: MetricKey, a: Pick<SeriesAnalysis, 'slopePer10m'>): string {
  const def = METRICS[metric];
  const d = Math.max(def.decimals, Math.abs(a.slopePer10m) < 1 ? 1 : 0);
  const r = Math.round(Math.abs(a.slopePer10m) * 10 ** d) / 10 ** d;
  const sign = r === 0 ? '' : a.slopePer10m > 0 ? '+' : '−';
  return `${sign}${r.toLocaleString('tr-TR', { minimumFractionDigits: d, maximumFractionDigits: d })} ${def.unit} / 10 dk`;
}
