import type { Point } from '../analysis';
import type { Thresholds } from '../types';
import { FORECAST_HORIZON_MIN } from './forecast';
import { MIN, bucketize, linearFit, mean, valueAt } from './series';

/**
 * Doluluk ile hava kalitesi arasındaki ilişki.
 *
 * Kapalı bir odada CO₂'nin artış hızı içerideki kişi sayısıyla orantılıdır (her kişi solunumla CO₂ üretir).
 * Pencereler kapalıyken ölçülen dakikalık artışlar kişi sayısına göre regresyonla çözülür: eğim "kişi başına
 * dakikada kaç ppm" verir. Ölçüm yetmezse fiziksel model (oda hacmi ve kişi başı CO₂ üretimi) kullanılır.
 */

/** Varsayılan sınıf hacmi (m³): yaklaşık 7 m × 8 m × 2,7 m */
export const ROOM_VOLUME_M3 = 150;
/** Oturan bir yetişkinin CO₂ üretimi, L/sn (ASHRAE 62.1 / ASTM D6245) */
export const CO2_PER_PERSON_LPS = 0.0052;
/** Regresyon için gereken en az dakika sayısı */
export const PER_PERSON_MIN_SAMPLES = 10;

/** Fiziksel model: havalandırma yokken kişi başına CO₂ artışı, ppm/dk */
export function modelPerPersonRate(volumeM3 = ROOM_VOLUME_M3): number {
  // (L/dk) / (oda hacmi, L) × 10⁶ ppm
  return (CO2_PER_PERSON_LPS * 60 * 1e6) / (volumeM3 * 1000);
}

export interface PerPersonEstimate {
  /** Kişi başına CO₂ artışı, ppm/dk */
  ppmPerPersonMin: number;
  /** Kimse yokken dakikalık değişim (sızıntı ile seyrelme), ppm/dk; genelde sıfıra yakın ya da eksi */
  baseline: number;
  /** Kullanılan dakika sayısı */
  n: number;
  /** Kişi sayısı ile artış arasındaki korelasyon (kişi sayısı değişmediyse tanımsız) */
  r?: number;
}

/**
 * Pencereler kapalıyken geçen dakikalardan kişi başı CO₂ katkısını ölçer.
 * `windows`: açık pencere sayısı (0 = kapalı); pencere sensörü yoksa boş dizi (kapalı varsayılır).
 */
export function perPersonCo2(co2: Point[], people: Point[], windows: Point[]): PerPersonEstimate | undefined {
  const c = bucketize(co2, MIN);
  const p = bucketize(people, MIN);
  const x: number[] = [];
  const y: number[] = [];
  const keys = [...c.keys()].sort((a, b) => a - b);
  for (let i = 1; i < keys.length; i++) {
    const k0 = keys[i - 1]!;
    const k1 = keys[i]!;
    if (k1 - k0 !== 1) continue;
    // Kişi sayısı yalnızca değişince de gelebilir: o dakikada geçerli olan değer (en çok 3 dk eski).
    const at = (k: number) => p.get(k) ?? valueAt(people, k * MIN + MIN, 3 * MIN);
    const pa = at(k0);
    const pb = at(k1);
    if (pa === undefined || pb === undefined) continue;
    // İki dakikanın arasındaki artışa o aralıktaki kişiler yol açar.
    const pk = (pa + pb) / 2;
    const w0 = windows.length ? valueAt(windows, k0 * MIN + MIN) : 0;
    const w1 = windows.length ? valueAt(windows, k1 * MIN + MIN) : 0;
    if (w0 !== 0 || w1 !== 0) continue;
    const d = c.get(k1)! - c.get(k0)!;
    // Tek dakikada 100 ppm'den büyük oynama sensör gürültüsüdür.
    if (Math.abs(d) > 100) continue;
    x.push(pk);
    y.push(d);
  }
  if (x.length < PER_PERSON_MIN_SAMPLES) return undefined;
  const xm = mean(x)!;
  const varX = x.reduce((s, v) => s + (v - xm) ** 2, 0) / x.length;
  if (varX >= 0.25) {
    const fit = linearFit(x, y);
    if (fit && fit.a > 0) return { ppmPerPersonMin: fit.a, baseline: fit.b, n: x.length, r: fit.r };
  }
  // Kişi sayısı hep aynıysa eğim çözülemez: ortalama artış kişi sayısına bölünür (sızıntı sıfır varsayılır).
  if (xm < 1) return undefined;
  const rate = mean(y)! / xm;
  return rate > 0 ? { ppmPerPersonMin: rate, baseline: 0, n: x.length } : undefined;
}

export interface CrowdForecast {
  people: number;
  /** measured: bu sınıfta ölçülen katsayı · model: fiziksel model */
  source: 'measured' | 'model';
  ppmPerPersonMin: number;
  /** Pencereler kapalı kalırsa beklenen artış, ppm/dk */
  ratePerMin: number;
  windowsOpen: boolean;
  minutesToWarn?: number;
}

/** "Bu kalabalıkla pencereler kapalı kalırsa ~X dk'da uyarı eşiği" */
export function crowdForecast(
  people: number | undefined,
  co2Now: number | undefined,
  windowsOpen: boolean,
  th: Thresholds,
  measured?: PerPersonEstimate,
): CrowdForecast | undefined {
  if (people === undefined || people <= 0 || co2Now === undefined || !Number.isFinite(co2Now)) return undefined;
  const source = measured ? 'measured' : 'model';
  const ppmPerPersonMin = measured?.ppmPerPersonMin ?? modelPerPersonRate();
  const ratePerMin = people * ppmPerPersonMin + (measured?.baseline ?? 0);
  let minutesToWarn: number | undefined;
  if (!windowsOpen && ratePerMin > 0 && co2Now < th.co2Warn) {
    const m = (th.co2Warn - co2Now) / ratePerMin;
    if (m <= FORECAST_HORIZON_MIN) minutesToWarn = m;
  }
  return { people, source, ppmPerPersonMin, ratePerMin, windowsOpen, minutesToWarn };
}
