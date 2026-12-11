import { useMemo } from 'react';

import { nodeSummaries, type NodeSummary } from '@/domain/nodes';
import { useLive } from '@/store/live';

/** Sensör düğümleri (Sol, Orta, Sağ): durum, son paket ve alış zamanı. */
export function useNodes(): NodeSummary[] {
  const sensors = useLive((s) => s.sensors);
  const nodes = useLive((s) => s.nodes);
  return useMemo(() => nodeSummaries(sensors, nodes), [sensors, nodes]);
}
