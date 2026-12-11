import { useMemo } from 'react';

import type { MetricKey } from '@/domain/types';
import { useLive, type Point } from '@/store/live';

export type RangeKey = '5m' | '30m' | '24h';

export const RANGES: { value: RangeKey; label: string; ms: number }[] = [
  { value: '5m', label: '5 dk', ms: 5 * 60_000 },
  { value: '30m', label: '30 dk', ms: 30 * 60_000 },
  { value: '24h', label: '24 sa', ms: 24 * 60 * 60_000 },
];

export interface SeriesStats {
  min: number;
  max: number;
  avg: number;
  n: number;
}

/** Seçilen aralık için nokta dizisi ve özet istatistikler. 24 saatte dakikalık ortalamalar kullanılır. */
export function useSeries(metric: MetricKey, range: RangeKey): { points: Point[]; ms: number; stats?: SeriesStats } {
  const raw = useLive((s) => s.history[metric]);
  const minutely = useLive((s) => s.minutely[metric]);
  const ms = RANGES.find((r) => r.value === range)!.ms;
  return useMemo(() => {
    const src = range === '24h' ? [...minutely, ...raw.slice(-1)] : raw;
    const end = src.at(-1)?.t ?? Date.now();
    const points = src.filter((p) => p.t >= end - ms);
    if (!points.length) return { points, ms };
    let min = Infinity;
    let max = -Infinity;
    let sum = 0;
    for (const p of points) {
      min = Math.min(min, p.v);
      max = Math.max(max, p.v);
      sum += p.v;
    }
    return { points, ms, stats: { min, max, avg: sum / points.length, n: points.length } };
  }, [raw, minutely, range, ms]);
}
