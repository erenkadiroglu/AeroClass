import type { NodeStatus, Occupancy } from './types';

/**
 * Kişi sayım servisi 2 sn'de bir yayın yapar. Bu süreden uzun süre sayı gelmezse son değer bayat kabul edilir
 * (servis takıldı, ağ koptu). Önceki davranış 60 sn boyunca eski sayıyı canlıymış gibi kullanıyordu.
 */
export const OCCUPANCY_STALE_MS = 15_000;

/**
 * - `live`: güncel sayı var
 * - `no-camera`: servis çalışıyor ama kameradan görüntü gelmiyor (fiş, Wi-Fi, gizlilik modu)
 * - `offline`: servis kapalı veya çöktü (LWT)
 * - `paused`: sayım uygulamadan bilerek duraklatıldı (gizlilik); bir arıza değildir
 * - `stale`: servis açık görünüyor ama bir süredir sayı gelmedi
 * - `waiting`: henüz hiç sayı gelmedi
 */
export type OccupancyState = 'live' | 'paused' | 'no-camera' | 'offline' | 'stale' | 'waiting';

export interface OccupancyView {
  state: OccupancyState;
  /** Yalnızca `live` iken tanımlıdır. Bilinmeyen sayı asla 0 gibi gösterilmez. */
  people?: number;
  lowLight: boolean;
  occupancy?: Occupancy;
}

export const OCCUPANCY_STATE_TEXT: Record<OccupancyState, string> = {
  live: 'Canlı',
  paused: 'Sayım duraklatıldı',
  'no-camera': 'Kamera görüntüsü yok',
  offline: 'Sayım servisi kapalı',
  stale: 'Sayı gelmiyor',
  waiting: 'Bekleniyor',
};

/** Kişi sayısının şu an güvenilir olup olmadığına karar veren tek yer (panel, kroki, değerlendirme hepsi bunu kullanır). */
export function occupancyView(o: Occupancy | undefined, vision: NodeStatus | undefined, now: number): OccupancyView {
  const base = { lowLight: false, occupancy: o };
  if (vision && !vision.online) return { ...base, state: 'offline' };
  if (vision?.paused) return { ...base, state: 'paused' };
  if (vision?.camera === 'no_signal' || vision?.camera === 'connecting') return { ...base, state: 'no-camera' };
  if (!o) return { ...base, state: 'waiting' };
  if (now - o.ts > OCCUPANCY_STALE_MS) return { ...base, state: 'stale' };
  return { state: 'live', people: o.count, lowLight: !!o.lowLight, occupancy: o };
}
