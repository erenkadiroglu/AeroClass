import { useCallback } from 'react';

import { missingReason } from '@/domain/missing';
import { OCCUPANCY_STATE_TEXT } from '@/domain/occupancy';
import type { MetricKey } from '@/domain/types';
import { useLive } from '@/store/live';

import { useNow } from './useNow';
import { useOccupancy } from './useOccupancy';

/** "—" yerine gösterilecek kısa neden: hangi düğüm sustu, hangi sensör arızalı, kamera neden saymıyor. */
export function useMissingReason(): (key: MetricKey) => string {
  const now = useNow(5_000);
  const sensors = useLive((s) => s.sensors);
  const nodes = useLive((s) => s.nodes);
  const occ = useOccupancy();
  return useCallback(
    (key: MetricKey) =>
      key === 'people'
        ? occ.state === 'waiting'
          ? 'Kamera sayımı bekleniyor'
          : OCCUPANCY_STATE_TEXT[occ.state]
        : missingReason(key, { now, sensors, nodes }),
    [now, sensors, nodes, occ.state],
  );
}
