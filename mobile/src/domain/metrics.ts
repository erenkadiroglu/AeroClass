import type { MetricKey, Severity, Thresholds } from './types';

export interface MetricDef {
  key: MetricKey;
  label: string;
  /** Uzun açıklama (detay ekranı) */
  description: string;
  sensor: string;
  unit: string;
  decimals: number;
  icon: string;
  /** Grafik ekseni için makul sınırlar */
  domain: [number, number];
}

export const METRICS: Record<MetricKey, MetricDef> = {
  co2: {
    key: 'co2',
    label: 'Hava kalitesi',
    description:
      'MQ-135 gaz sensöründen hesaplanan CO₂ eşdeğeri. İnsan solunumu arttıkça yükselir; yüksek değer odanın havalandırılması gerektiğini gösterir.',
    sensor: 'MQ-135',
    unit: 'ppm',
    decimals: 0,
    icon: 'molecule-co2',
    domain: [400, 2000],
  },
  temp: {
    key: 'temp',
    label: 'Sıcaklık',
    description: 'İç ortam sıcaklığı. Konfor aralığı ASHRAE 55 standardına göre belirlenir.',
    sensor: 'DHT11',
    unit: '°C',
    decimals: 1,
    icon: 'thermometer',
    domain: [15, 30],
  },
  hum: {
    key: 'hum',
    label: 'Nem',
    description: 'Bağıl nem. Çok kuru hava gözü ve boğazı tahriş eder, çok nemli hava ise küf riskini artırır.',
    sensor: 'DHT11',
    unit: '%',
    decimals: 0,
    icon: 'water-percent',
    domain: [20, 80],
  },
  noise: {
    key: 'noise',
    label: 'Gürültü',
    description: 'INMP441 dijital mikrofonla ölçülen ortalama ses seviyesi. 60 dB üzeri konuşmanın anlaşılmasını zorlaştırır.',
    sensor: 'INMP441',
    unit: 'dB',
    decimals: 0,
    icon: 'volume-high',
    domain: [30, 90],
  },
  lux: {
    key: 'lux',
    label: 'Aydınlık',
    description: 'Çalışma yüzeyine düşen ışık miktarı. Sınıf ve ofislerde en az 300 lx önerilir.',
    sensor: 'BH1750',
    unit: 'lx',
    decimals: 0,
    icon: 'brightness-6',
    domain: [0, 1000],
  },
  people: {
    key: 'people',
    label: 'Kişi sayısı',
    description: 'Tapo C200 kamera görüntüsünde YOLO modeliyle tespit edilen kişi sayısı. Görüntü yalnızca bellekte anlık işlenir, kaydedilmez; yalnızca sayı iletilir.',
    sensor: 'Tapo C200 + YOLO',
    unit: 'kişi',
    decimals: 0,
    icon: 'account-group',
    domain: [0, 40],
  },
};

export const METRIC_ORDER: MetricKey[] = ['co2', 'noise', 'temp', 'hum', 'lux', 'people'];

const SEVERITY_RANK: Record<Severity, number> = { good: 0, warning: 1, serious: 2, critical: 3 };

export const worst = (a: Severity, b: Severity): Severity => (SEVERITY_RANK[a] >= SEVERITY_RANK[b] ? a : b);
export const severityRank = (s: Severity) => SEVERITY_RANK[s];

/** Tek bir ölçümün eşiklere göre durumu. */
export function metricSeverity(key: MetricKey, value: number, t: Thresholds): Severity {
  switch (key) {
    case 'co2':
      if (value >= t.co2Critical) return 'critical';
      if (value >= t.co2Warn) return 'serious';
      if (value >= t.co2Warn - 200) return 'warning';
      return 'good';
    case 'noise':
      if (value >= t.noiseCritical) return 'critical';
      if (value >= t.noiseWarn) return 'serious';
      if (value >= t.noiseWarn - 5) return 'warning';
      return 'good';
    case 'temp':
      if (value >= t.tempMax + 3 || value <= t.tempMin - 3) return 'critical';
      if (value > t.tempMax || value < t.tempMin) return 'serious';
      if (value > t.tempMax - 1 || value < t.tempMin + 1) return 'warning';
      return 'good';
    case 'hum':
      if (value > t.humMax + 15 || value < t.humMin - 10) return 'serious';
      if (value > t.humMax || value < t.humMin) return 'warning';
      return 'good';
    case 'lux':
      if (value < t.luxMin * 0.5) return 'serious';
      if (value < t.luxMin) return 'warning';
      return 'good';
    case 'people':
      if (value > t.capacity * 1.15) return 'critical';
      if (value > t.capacity) return 'serious';
      if (value > t.capacity * 0.9) return 'warning';
      return 'good';
  }
}

/** Eşik çizgileri (grafiklerde kesikli referans olarak gösterilir). */
export function metricGuides(key: MetricKey, t: Thresholds): { value: number; severity: Severity; label: string }[] {
  switch (key) {
    case 'co2':
      return [
        { value: t.co2Warn, severity: 'serious', label: 'Uyarı' },
        { value: t.co2Critical, severity: 'critical', label: 'Kritik' },
      ];
    case 'noise':
      return [
        { value: t.noiseWarn, severity: 'serious', label: 'Uyarı' },
        { value: t.noiseCritical, severity: 'critical', label: 'Kritik' },
      ];
    case 'temp':
      return [
        { value: t.tempMin, severity: 'warning', label: 'Alt' },
        { value: t.tempMax, severity: 'warning', label: 'Üst' },
      ];
    case 'hum':
      return [
        { value: t.humMin, severity: 'warning', label: 'Alt' },
        { value: t.humMax, severity: 'warning', label: 'Üst' },
      ];
    case 'lux':
      return [{ value: t.luxMin, severity: 'warning', label: 'En az' }];
    case 'people':
      return [{ value: t.capacity, severity: 'serious', label: 'Kapasite' }];
  }
}

export function formatValue(key: MetricKey, value: number | undefined): string {
  if (value === undefined || Number.isNaN(value)) return '—';
  const d = METRICS[key].decimals;
  return value.toLocaleString('tr-TR', { minimumFractionDigits: d, maximumFractionDigits: d });
}
