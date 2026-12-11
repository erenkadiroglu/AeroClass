import type { NodeStatus, Occupancy } from './types';

/**
 * Kişi sayım servisi sayı değişince hemen, değişmezse en geç 5 sn'de bir yayın yapar. 15 sn sayı gelmezse son
 * değer bayat kabul edilir (servis takıldı, ağ koptu). Önceki davranış 60 sn boyunca eski sayıyı canlıymış gibi
 * kullanıyordu.
 */
export const OCCUPANCY_STALE_MS = 15_000;

/**
 * Son kişi sayısı mesajının yaşı (ms). Telefonun mesajı aldığı ana göre hesaplanır: sınıftaki bilgisayarın saati
 * birkaç saniye bile ileri/geri olsa sayı yanlışlıkla "bayat" görünmez.
 */
export function occupancyAgeMs(o: Occupancy, now: number): number {
  return now - (o.receivedAt ?? o.ts);
}

/** Servis sayı değişmese de en geç bu kadar sürede bir yayın yapar (+ ağ payı). Bu süre içindeki veri "canlı"dır. */
export const OCCUPANCY_HEARTBEAT_MS = 7_000;

/** "canlı" ya da "12 sn önce": sayı düzenli geliyorsa saniye saniye oynayan bir süre göstermez. */
export function occupancyFreshness(o: Occupancy, now: number, ago: (ts: number, now: number) => string): string {
  return occupancyAgeMs(o, now) <= OCCUPANCY_HEARTBEAT_MS ? 'canlı' : ago(o.receivedAt ?? o.ts, now);
}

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
  if (occupancyAgeMs(o, now) > OCCUPANCY_STALE_MS) return { ...base, state: 'stale' };
  return { state: 'live', people: o.count, lowLight: !!o.lowLight, occupancy: o };
}
