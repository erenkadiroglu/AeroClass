import { slope, type Point } from '../analysis';
import type { Thresholds } from '../types';
import { MIN, mean } from './series';

/**
 * Tahmin: ölçümün son dakikalardaki eğiliminden (en küçük kareler doğrusu) eşiğe ne zaman ulaşacağı.
 * Sorun çıkmadan önce uyarmak için kullanılır ("bu hızla 18 dk sonra 1000 ppm").
 */

/** Eğilimin hesaplandığı süre */
export const FORECAST_WINDOW_MS = 10 * MIN;
/** En az bu kadar süreye yayılmış veri olmadan tahmin yapılmaz */
export const FORECAST_MIN_SPAN_MS = 3 * MIN;
/** Bundan uzak tahminler gösterilmez (eğilim o kadar uzun sürmez) */
export const FORECAST_HORIZON_MIN = 120;
/** CO₂ bu hızdan (ppm/dk) yavaş değişiyorsa "sabit" sayılır */
export const CO2_STEADY_PER_MIN = 3;
/** Sıcaklık bu hızdan (°C/10 dk) yavaş değişiyorsa "sabit" sayılır */
export const TEMP_STEADY_PER_10M = 0.2;

export type Trend = 'rising' | 'falling' | 'steady';

function recent(points: Point[]): Point[] | undefined {
  const end = points.at(-1)?.t;
  if (end === undefined) return undefined;
  const pts = points.filter((p) => p.t >= end - FORECAST_WINDOW_MS);
  if (pts.length < 4 || end - pts[0]!.t < FORECAST_MIN_SPAN_MS) return undefined;
  return pts;
}

export interface Co2Forecast {
  /** Son 3 ölçümün ortalaması (tek ölçümlük oynamayı yumuşatır) */
  current: number;
  /** Değişim hızı, ppm/dk (artı: yükseliyor) */
  ratePerMin: number;
  trend: Trend;
  /** Uyarı eşiğine kalan süre, dk (yükselmiyorsa ya da zaten aşıldıysa tanımsız) */
  minutesToWarn?: number;
  minutesToCritical?: number;
}

export function co2Forecast(co2: Point[], th: Thresholds): Co2Forecast | undefined {
  const pts = recent(co2);
  if (!pts) return undefined;
  const ratePerMin = slope(pts) * MIN;
  const current = mean(pts.slice(-3).map((p) => p.v))!;
  const trend: Trend = Math.abs(ratePerMin) < CO2_STEADY_PER_MIN ? 'steady' : ratePerMin > 0 ? 'rising' : 'falling';
  const eta = (limit: number) => {
    if (trend !== 'rising' || current >= limit) return undefined;
    const m = (limit - current) / ratePerMin;
    return m <= FORECAST_HORIZON_MIN ? m : undefined;
  };
  return { current, ratePerMin, trend, minutesToWarn: eta(th.co2Warn), minutesToCritical: eta(th.co2Critical) };
}

export interface TempOutlook {
  current: number;
  /** °C / 10 dk */
  ratePer10m: number;
  trend: Trend;
  /** in-range: konfor aralığında · approaching: aralığa doğru gidiyor · away: aralıktan uzaklaşıyor · stuck: dışarıda ve değişmiyor */
  state: 'in-range' | 'approaching' | 'away' | 'stuck';
  /** Aralığın en yakın sınırı (dışarıdayken) */
  target?: number;
  minutesToTarget?: number;
  /** Aralıktaysa ve bir sınıra doğru gidiyorsa: o sınıra kalan süre */
  minutesToLeave?: number;
}

/** Sınıf sıcaklığının konfor aralığına (ör. 20–26 °C) göre gidişatı. */
export function tempOutlook(temp: Point[], th: Thresholds): TempOutlook | undefined {
  const pts = recent(temp);
  if (!pts) return undefined;
  const ratePer10m = slope(pts) * 10 * MIN;
  const current = mean(pts.slice(-3).map((p) => p.v))!;
  const trend: Trend = Math.abs(ratePer10m) < TEMP_STEADY_PER_10M ? 'steady' : ratePer10m > 0 ? 'rising' : 'falling';
  const perMin = ratePer10m / 10;
  const within = (m: number) => (m <= FORECAST_HORIZON_MIN ? m : undefined);

  if (current >= th.tempMin && current <= th.tempMax) {
    const limit = trend === 'rising' ? th.tempMax : trend === 'falling' ? th.tempMin : undefined;
    const minutesToLeave = limit === undefined ? undefined : within((limit - current) / perMin);
    return { current, ratePer10m, trend, state: 'in-range', minutesToLeave };
  }
  const target = current < th.tempMin ? th.tempMin : th.tempMax;
  const towards = (current < th.tempMin && trend === 'rising') || (current > th.tempMax && trend === 'falling');
  if (towards) return { current, ratePer10m, trend, state: 'approaching', target, minutesToTarget: within((target - current) / perMin) };
  return { current, ratePer10m, trend, state: trend === 'steady' ? 'stuck' : 'away', target };
}
