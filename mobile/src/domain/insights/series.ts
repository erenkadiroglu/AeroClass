import type { Point } from '../analysis';

/**
 * Veri işleme fonksiyonlarının ortak yardımcıları. Ölçümler `{ t, v }` noktalarıdır: ham veri (son 30 dk) ve
 * dakikalık ortalamalar (son 24 sa) ayrı tutulur; uzun aralıklı hesaplar ikisini `joinSeries` ile birleştirir.
 */

export const MIN = 60_000;

/** Dakikalık ortalamaları (eski) ham verinin (yeni) önüne ekler; çakışan aralıkta ham veri esas alınır. */
export function joinSeries(minutely: Point[], raw: Point[]): Point[] {
  if (!raw.length) return minutely;
  if (!minutely.length) return raw;
  const start = raw[0]!.t;
  return [...minutely.filter((p) => p.t < start - 30_000), ...raw];
}

/** `t` anında geçerli değer: o andan önceki son nokta. `maxAgeMs`'ten eskiyse bilinmiyor sayılır. */
export function valueAt(points: Point[], t: number, maxAgeMs = Infinity): number | undefined {
  let lo = 0;
  let hi = points.length - 1;
  let found = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (points[mid]!.t <= t) {
      found = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  if (found === -1) return undefined;
  const p = points[found]!;
  return t - p.t <= maxAgeMs ? p.v : undefined;
}

export function mean(values: number[]): number | undefined {
  return values.length ? values.reduce((s, v) => s + v, 0) / values.length : undefined;
}

export function median(values: number[]): number | undefined {
  if (!values.length) return undefined;
  const s = [...values].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
}

/** Noktaları `bucketMs` genişliğindeki kovalara ortalar: anahtar kovanın sırası (`floor(t / bucketMs)`). */
export function bucketize(points: Point[], bucketMs = MIN): Map<number, number> {
  const acc = new Map<number, { s: number; n: number }>();
  for (const p of points) {
    const k = Math.floor(p.t / bucketMs);
    const e = acc.get(k) ?? { s: 0, n: 0 };
    e.s += p.v;
    e.n += 1;
    acc.set(k, e);
  }
  const out = new Map<number, number>();
  acc.forEach((e, k) => out.set(k, e.s / e.n));
  return out;
}

/** Yerel saatle günün başı (gece yarısı). */
export function startOfDay(t: number): number {
  const d = new Date(t);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

/** Basit doğrusal regresyon y = a·x + b; en az 3 nokta ve x'te değişim gerekir. */
export function linearFit(x: number[], y: number[]): { a: number; b: number; r: number } | undefined {
  const n = Math.min(x.length, y.length);
  if (n < 3) return undefined;
  let sx = 0;
  let sy = 0;
  for (let i = 0; i < n; i++) {
    sx += x[i]!;
    sy += y[i]!;
  }
  const mx = sx / n;
  const my = sy / n;
  let sxx = 0;
  let sxy = 0;
  let syy = 0;
  for (let i = 0; i < n; i++) {
    const dx = x[i]! - mx;
    const dy = y[i]! - my;
    sxx += dx * dx;
    sxy += dx * dy;
    syy += dy * dy;
  }
  if (sxx === 0) return undefined;
  const a = sxy / sxx;
  const r = syy === 0 ? 0 : sxy / Math.sqrt(sxx * syy);
  return { a, b: my - a * mx, r };
}

/** Türkçe sayı biçimi; eksi işareti tipografik (−), kısa çizgi (-) değil */
export const fmt = (v: number, d = 0) => v.toLocaleString('tr-TR', { maximumFractionDigits: d, minimumFractionDigits: d }).replace(/^-/, '−');

/** "45 sn", "12 dk", "1 sa 20 dk" */
export function durationText(ms: number): string {
  const m = Math.round(ms / MIN);
  if (ms < MIN) return `${Math.max(0, Math.round(ms / 1000))} sn`;
  if (m < 60) return `${m} dk`;
  const h = Math.floor(m / 60);
  const r = m % 60;
  return r ? `${h} sa ${r} dk` : `${h} sa`;
}

/** "14:05" */
export function clockText(t: number): string {
  const d = new Date(t);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}
