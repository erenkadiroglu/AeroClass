import type { Thresholds } from './types';

/**
 * Varsayılan eşikler. Kaynaklar:
 * - CO₂: ASHRAE 62.1 / REHVA — 1000 ppm üzeri yetersiz havalandırma, 1500 ppm üzeri bilişsel performansta belirgin düşüş.
 * - Gürültü: WHO / ANSI S12.60 — sınıfta arka plan gürültüsü 35 dB(A); ders sırasında 60 dB üzeri anlaşılırlığı bozar.
 * - Sıcaklık/nem: ASHRAE 55 konfor aralığı (20–26 °C, %30–60 bağıl nem).
 * - Aydınlık: EN 12464-1 — sınıf ve ofis çalışma alanı için en az 300–500 lx.
 */
export const DEFAULT_THRESHOLDS: Thresholds = {
  co2Warn: 1000,
  co2Critical: 1500,
  noiseWarn: 60,
  noiseCritical: 70,
  tempMin: 20,
  tempMax: 26,
  humMin: 30,
  humMax: 60,
  luxMin: 300,
  // Sınıf kapasitesi uygulamadan ayarlanmaz: kişi sayım servisi (`ROOM_CAPACITY`) her mesajda gönderir.
  // Bu değer yalnızca servis kapasite göndermediğinde (eski sürüm, simülasyon) kullanılır.
  capacity: 30,
};

/** Ayarlar ekranındaki düzenlenebilir eşikler ve sınırları. */
export const THRESHOLD_FIELDS: {
  key: keyof Thresholds;
  label: string;
  unit: string;
  step: number;
  min: number;
  max: number;
}[] = [
  { key: 'co2Warn', label: 'CO₂ · kötü sınırı', unit: 'ppm', step: 50, min: 600, max: 2000 },
  { key: 'co2Critical', label: 'CO₂ · kritik sınırı', unit: 'ppm', step: 50, min: 800, max: 5000 },
  { key: 'noiseWarn', label: 'Gürültü · kötü sınırı', unit: 'dB', step: 1, min: 40, max: 90 },
  { key: 'noiseCritical', label: 'Gürültü · kritik sınırı', unit: 'dB', step: 1, min: 45, max: 100 },
  { key: 'tempMin', label: 'En düşük sıcaklık', unit: '°C', step: 0.5, min: 10, max: 25 },
  { key: 'tempMax', label: 'En yüksek sıcaklık', unit: '°C', step: 0.5, min: 20, max: 35 },
  { key: 'humMin', label: 'En düşük nem', unit: '%', step: 1, min: 10, max: 50 },
  { key: 'humMax', label: 'En yüksek nem', unit: '%', step: 1, min: 40, max: 90 },
  { key: 'luxMin', label: 'En düşük ışık', unit: 'lx', step: 25, min: 100, max: 1000 },
];

/** Uyarı eşiğinin kritik eşikten büyük girilmesi gibi tutarsızlıkları düzeltir. */
export function sanitizeThresholds(t: Thresholds): Thresholds {
  return {
    ...t,
    co2Critical: Math.max(t.co2Critical, t.co2Warn + 50),
    noiseCritical: Math.max(t.noiseCritical, t.noiseWarn + 1),
    tempMax: Math.max(t.tempMax, t.tempMin + 1),
    humMax: Math.max(t.humMax, t.humMin + 5),
  };
}

/** Servisin gönderdiği kapasite varsa onu kullanır (kapasite uygulamada ayarlanmaz). */
export function withRoomCapacity(t: Thresholds, occupancy: { capacity?: number } | undefined): Thresholds {
  const c = occupancy?.capacity;
  return c !== undefined && c > 0 && c !== t.capacity ? { ...t, capacity: c } : t;
}
