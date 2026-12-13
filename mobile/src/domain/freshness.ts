import type { ConnectionState, SourceMode } from './types';

/** Bağlıyken bu süreden eski veri "bayat" sayılır (düğümler birkaç saniyede bir yayın yapar). */
export const STALE_AFTER_MS = 30_000;

export type FreshTone = 'live' | 'stale' | 'sim' | 'wait' | 'down';

export interface Freshness {
  tone: FreshTone;
  /** Kısa etiket: Canlı, Simülasyon, Bağlanıyor… */
  label: string;
  /** İkinci satır: "son veri 3 sn önce", "örnek veri" gibi. */
  detail?: string;
}

const CONN_LABEL: Record<ConnectionState, string> = {
  idle: 'Durduruldu',
  connecting: 'Bağlanıyor',
  online: 'Bağlı',
  reconnecting: 'Yeniden bağlanıyor',
  offline: 'Bağlantı yok',
  error: 'Bağlantı hatası',
};

export function agoShort(ts: number, now: number): string {
  const s = Math.max(0, Math.round((now - ts) / 1000));
  if (s < 3) return 'şimdi';
  if (s < 60) return `${s} sn önce`;
  const m = Math.round(s / 60);
  if (m < 60) return `${m} dk önce`;
  return `${Math.round(m / 60)} sa önce`;
}

/** Bağlantı durumunu ve son verinin yaşını tek, okunur bir göstergeye çevirir. */
export function freshness(state: ConnectionState, source: SourceMode, lastTs: number | undefined, now: number): Freshness {
  if (state !== 'online') {
    return { tone: state === 'error' || state === 'offline' ? 'down' : 'wait', label: CONN_LABEL[state] };
  }
  if (source === 'simulation') return { tone: 'sim', label: 'Simülasyon', detail: 'örnek veri' };
  if (!lastTs) return { tone: 'wait', label: 'Bağlı', detail: 'veri bekleniyor' };
  const age = now - lastTs;
  if (age > STALE_AFTER_MS) return { tone: 'stale', label: 'Bağlı', detail: `son veri ${agoShort(lastTs, now)}` };
  return { tone: 'live', label: 'Canlı', detail: `son veri ${agoShort(lastTs, now)}` };
}
