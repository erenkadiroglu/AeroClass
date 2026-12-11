import { HVAC_TEXT, windowLabel, type HvacMode, type NodeSummary } from './nodes';
import type { OccupancyState } from './occupancy';

/**
 * Sınıf krokisindeki nesnelerin (pencereler, klima, kamera, sensör düğümleri) durum metni ve tonu. Mobil ve web
 * krokisi aynı metinleri kullanır; durum hiçbir zaman yalnızca renkle anlatılmaz (nokta + metin).
 */

/** good: çalışıyor · warn: duraklatıldı · bad: koptu/yok · open: açık pencere · heat/cool: klima · idle: pasif */
export type PlanTone = 'good' | 'warn' | 'bad' | 'open' | 'heat' | 'cool' | 'idle';

export interface PlanItem {
  key: string;
  icon: string;
  label: string;
  value: string;
  tone: PlanTone;
}

export type CameraPlanState = 'live' | 'paused' | 'waiting' | 'off';

export function cameraPlanState(state: OccupancyState): CameraPlanState {
  if (state === 'live') return 'live';
  if (state === 'paused') return 'paused';
  if (state === 'waiting') return 'waiting';
  return 'off';
}

const CAMERA: Record<CameraPlanState, { value: string; tone: PlanTone }> = {
  live: { value: 'Canlı', tone: 'good' },
  paused: { value: 'Duraklatıldı', tone: 'warn' },
  waiting: { value: 'Bekleniyor', tone: 'idle' },
  off: { value: 'Görüntü yok', tone: 'bad' },
};

export const NODE_STATE_TEXT: Record<NodeSummary['state'], { value: string; tone: PlanTone }> = {
  online: { value: 'Çevrimiçi', tone: 'good' },
  offline: { value: 'Bağlantı yok', tone: 'bad' },
  waiting: { value: 'Bekleniyor', tone: 'idle' },
};

export function hvacTone(mode: HvacMode | undefined): PlanTone {
  return mode === 'heating' ? 'heat' : mode === 'cooling' ? 'cool' : 'idle';
}

/** Krokinin altındaki durum şeridi: Pencere 1, Pencere 2, Klima, Kamera. */
export function planLegend({
  windows,
  windowCount = 2,
  hvac,
  camera,
}: {
  windows?: boolean[];
  windowCount?: number;
  hvac?: HvacMode;
  camera: CameraPlanState;
}): PlanItem[] {
  const n = Math.max(windowCount, windows?.length ?? 0);
  const items: PlanItem[] = Array.from({ length: n }, (_, i) => {
    const w = windows?.[i];
    return {
      key: `window-${i}`,
      icon: w ? 'window-open-variant' : 'window-closed-variant',
      label: windowLabel(i),
      value: w === undefined ? '—' : w ? 'Açık' : 'Kapalı',
      tone: w ? 'open' : 'idle',
    };
  });
  items.push({ key: 'hvac', icon: 'air-conditioner', label: 'Klima', value: hvac ? HVAC_TEXT[hvac] : '—', tone: hvacTone(hvac) });
  items.push({ key: 'camera', icon: camera === 'off' ? 'cctv-off' : 'cctv', label: 'Kamera', ...CAMERA[camera] });
  return items;
}
