import { occupancyView, type OccupancyView } from '@/domain/occupancy';
import { useLive } from '@/store/live';

import { useNow } from './useNow';

/** Ekranlar için kişi sayısı: kamera yoksa veya sayı bayatsa `people` tanımsızdır (saniyede bir yeniden değerlendirilir). */
export function useOccupancy(): OccupancyView {
  const now = useNow(1000);
  const o = useLive((s) => s.occupancy);
  const vision = useLive((s) => s.nodes.vision);
  return occupancyView(o, vision, now);
}
