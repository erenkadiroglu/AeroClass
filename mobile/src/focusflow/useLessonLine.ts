import { useNow } from '@/hooks/useNow';
import { useLive } from '@/store/live';

import { useModel } from './apply';
import { lessonLine, SIM_SPEED } from './model';

/** Ders süresi ve tahmin edilen ara zamanı; öneriler de aynı sayıları kullanır. Sınıf boşsa tanımsız. */
export function useLessonLine(): string | undefined {
  const now = useNow(1000);
  // Sayım kısa süre gecikse de satır kaybolmasın: bilinen son kişi sayısı
  const people = useLive((s) => s.history.people.at(-1)?.v);
  const breakUntil = useModel((s) => s.breakUntil);
  const r = useModel((s) => s.result);
  if (r?.lesson === undefined || !people) return undefined;
  return lessonLine(r, ((breakUntil - now) * (r.simulated ? SIM_SPEED : 1)) / 60_000);
}
