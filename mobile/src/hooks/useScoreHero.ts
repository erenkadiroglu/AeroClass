import { useMemo } from 'react';

import { joinSeries, scoreHero, type ScoreHero } from '@/domain/insights';
import { useLive } from '@/store/live';

import { useNow } from './useNow';

/** Analiz ekranının üst paneli (skor, gidişat, puan kayıpları, en önemli öneri). Mobil ve web aynı kancayı kullanır. */
export function useScoreHero(): ScoreHero | undefined {
  const now = useNow(5_000);
  const ev = useLive((s) => s.evaluation);
  return useMemo(() => {
    const s = useLive.getState();
    return scoreHero(ev, joinSeries(s.auxMinutely.score, s.aux.score), now);
    // Skor serisi her mesajda değişir; 5 sn'lik saat yeterli (bilerek).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ev, now]);
}
