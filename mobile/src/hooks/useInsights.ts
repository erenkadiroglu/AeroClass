import { useMemo } from 'react';

import { computeInsights, type Insight } from '@/domain/insights';
import { withRoomCapacity } from '@/domain/thresholds';
import { useLive } from '@/store/live';
import { useSettings } from '@/store/settings';

import { useNow } from './useNow';
import { useOccupancy } from './useOccupancy';

/**
 * Analiz ekranının kartları. Hesap ağır olabildiği için (24 saatlik seriler) her mesajda değil, 5 saniyede bir
 * yenilenir. Mobil ve web aynı kancayı kullanır.
 */
export function useInsights(): Insight[] {
  const now = useNow(5_000);
  const settingsThresholds = useSettings((s) => s.thresholds);
  const occ = useOccupancy();
  const capacity = useLive((s) => s.occupancy?.capacity);
  return useMemo(() => {
    const s = useLive.getState();
    return computeInsights({
      now,
      thresholds: withRoomCapacity(settingsThresholds, { capacity }),
      telemetry: s.telemetry,
      people: occ.people,
      history: s.history,
      minutely: s.minutely,
      aux: s.aux,
      auxMinutely: s.auxMinutely,
      nodeHistory: s.nodeHistory,
      linkStats: s.linkStats,
      adviceSpans: s.adviceSpans,
      evaluation: s.evaluation,
    });
    // Store'un kendisi değil, 5 sn'lik saat tetikler (bilerek).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [now, settingsThresholds, capacity, occ.people]);
}
