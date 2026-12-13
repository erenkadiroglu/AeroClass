import { useMemo } from 'react';

import { analyze, type SeriesAnalysis } from '@/domain/analysis';
import { compareNodes, nodeLabel } from '@/domain/nodes';
import { withRoomCapacity } from '@/domain/thresholds';
import type { MetricKey, SensorMetricKey } from '@/domain/types';
import { useLive, type Point } from '@/store/live';
import { useSettings } from '@/store/settings';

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

const rangeMs = (range: RangeKey) => RANGES.find((r) => r.value === range)!.ms;

/** Seçilen aralık için nokta dizisi ve özet istatistikler. 24 saatte dakikalık ortalamalar kullanılır. */
export function useSeries(metric: MetricKey, range: RangeKey): { points: Point[]; ms: number; stats?: SeriesStats; analysis?: SeriesAnalysis } {
  const raw = useLive((s) => s.history[metric]);
  const minutely = useLive((s) => s.minutely[metric]);
  const settingsThresholds = useSettings((s) => s.thresholds);
  const capacity = useLive((s) => s.occupancy?.capacity);
  const thresholds = useMemo(() => withRoomCapacity(settingsThresholds, { capacity }), [settingsThresholds, capacity]);
  const ms = rangeMs(range);
  return useMemo(() => {
    const src = range === '24h' ? [...minutely, ...raw.slice(-1)] : raw;
    const end = src.at(-1)?.t ?? Date.now();
    const points = src.filter((p) => p.t >= end - ms);
    const analysis = analyze(metric, points, thresholds);
    if (!analysis) return { points, ms };
    return { points, ms, analysis, stats: { min: analysis.min, max: analysis.max, avg: analysis.avg, n: analysis.n } };
  }, [raw, minutely, range, ms, metric, thresholds]);
}

export interface NodeSeries {
  node: string;
  label: string;
  points: Point[];
}

/**
 * Bir ölçümün düğüm düğüm ayrı serileri (ör. Sol ve Sağ'daki iki CO₂ sensörü). Yalnızca o ölçümü gönderen
 * düğümler döner; tek kaynaktan gelen ölçümde (ör. menfez) karşılaştırma gösterilmez. Düğüm geçmişi oturum
 * boyunca ham olarak tutulur (son 30 dk), 24 saatlik görünümde de bu kadarı çizilir.
 */
export function useNodeSeries(metric: MetricKey, range: RangeKey): NodeSeries[] {
  const nodeHistory = useLive((s) => s.nodeHistory);
  const ms = rangeMs(range);
  return useMemo(() => {
    if (metric === 'people') return [];
    const key = metric as SensorMetricKey;
    const ids = Object.keys(nodeHistory).filter((id) => (nodeHistory[id]?.[key]?.length ?? 0) > 0);
    const end = Math.max(0, ...ids.map((id) => nodeHistory[id]![key]!.at(-1)!.t));
    return ids
      .sort(compareNodes)
      .map((id) => ({ node: id, label: nodeLabel(id), points: nodeHistory[id]![key]!.filter((p) => p.t >= end - ms) }));
  }, [nodeHistory, metric, ms]);
}
