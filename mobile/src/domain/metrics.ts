import type { MetricKey, SensorMetricKey, Severity, Telemetry, Thresholds } from './types';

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
      'MQ-135 gaz sensörlerinden hesaplanan CO₂ eşdeğeri; sol ve sağ düğümden kötü olanı gösterilir. İnsan solunumu arttıkça yükselir; yüksek değer odanın havalandırılması gerektiğini gösterir.',
    sensor: 'MQ-135 ×2 (Sol, Sağ)',
    unit: 'ppm',
    decimals: 0,
    icon: 'molecule-co2',
    domain: [400, 2000],
  },
  temp: {
    key: 'temp',
    label: 'Sıcaklık',
    description:
      'Orta ve sağ düğümdeki DHT11 sensörlerinin ortalaması. Konfor aralığı ASHRAE 55 standardına göre belirlenir.',
    sensor: 'DHT11 ×2 (Orta, Sağ)',
    unit: '°C',
    decimals: 1,
    icon: 'thermometer',
    domain: [15, 30],
  },
  hum: {
    key: 'hum',
    label: 'Nem',
    description: 'Bağıl nem. Çok kuru hava gözü ve boğazı tahriş eder, çok nemli hava ise küf riskini artırır.',
    sensor: 'DHT11 ×2 (Orta, Sağ)',
    unit: '%',
    decimals: 0,
    icon: 'water-percent',
    domain: [20, 80],
  },
  roomTemp: {
    key: 'roomTemp',
    label: 'Isı',
    description:
      'Sınıfın içindeki hava sıcaklığı; termometre gibi çalışan DS18B20 dijital sensörüyle (±0,5 °C) ölçülür. DHT11 değerleriyle karşılaştırılarak sensörlerin doğruluğu da izlenir.',
    sensor: 'DS18B20 (Sol)',
    unit: '°C',
    decimals: 1,
    icon: 'thermometer-lines',
    domain: [15, 30],
  },
  ductTemp: {
    key: 'ductTemp',
    label: 'Menfez',
    description:
      'Tavan klimasının hava kanalına yerleştirilen DS18B20 sensörü. Sınıf sıcaklığından belirgin şekilde sıcaksa klima ısıtıyor, soğuksa soğutuyor demektir.',
    sensor: 'DS18B20 (Orta, klima kanalı)',
    unit: '°C',
    decimals: 1,
    icon: 'air-conditioner',
    domain: [10, 45],
  },
  noise: {
    key: 'noise',
    label: 'Gürültü',
    description:
      'INMP441 dijital mikrofonlarla ölçülen ortalama ses seviyesi; sol ve sağ düğümden yüksek olanı gösterilir. 60 dB üzeri konuşmanın anlaşılmasını zorlaştırır.',
    sensor: 'INMP441 ×2 (Sol, Sağ)',
    unit: 'dB',
    decimals: 0,
    icon: 'volume-high',
    domain: [30, 90],
  },
  lux: {
    key: 'lux',
    label: 'Aydınlık',
    description: 'Çalışma yüzeyine düşen ışık miktarı (sol ve sağ düğümün ortalaması). Sınıf ve ofislerde en az 300 lx önerilir.',
    sensor: 'BH1750 ×2 (Sol, Sağ)',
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

export const METRIC_ORDER: MetricKey[] = ['co2', 'noise', 'temp', 'hum', 'roomTemp', 'ductTemp', 'lux', 'people'];

/** Sensör düğümlerinden gelen ölçümler (kişi sayısı hariç) */
export const SENSOR_METRICS: SensorMetricKey[] = ['co2', 'temp', 'hum', 'roomTemp', 'ductTemp', 'noise', 'lux'];

const SEVERITY_RANK: Record<Severity, number> = { good: 0, warning: 1, serious: 2, critical: 3 };

export const worst = (a: Severity, b: Severity): Severity => (SEVERITY_RANK[a] >= SEVERITY_RANK[b] ? a : b);
export const severityRank = (s: Severity) => SEVERITY_RANK[s];

/**
 * Tek bir ölçümün eşiklere göre durumu. Menfez sıcaklığı tek başına iyi/kötü değildir (klima ısıtırken 40 °C
 * normaldir); bu yüzden durumu yoktur.
 */
export function metricSeverity(key: MetricKey, value: number, t: Thresholds): Severity | undefined {
  switch (key) {
    case 'ductTemp':
      return undefined;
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
    case 'roomTemp':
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
    case 'roomTemp':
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
    case 'ductTemp':
    case 'people':
      // Kapasite ekranlarda gösterilmez (servisin ayarıdır); yalnızca "Kapasite aşıldı" uyarısında kullanılır.
      return [];
  }
}

/** Ekranlarda gösterilen anlık değerler: sensör ölçümleri sınıf değerinden, kişi sayısı kameradan. */
export function metricValues(t: Telemetry | undefined, people: number | undefined): Record<MetricKey, number | undefined> {
  return {
    co2: t?.co2,
    temp: t?.temp,
    hum: t?.hum,
    roomTemp: t?.roomTemp,
    ductTemp: t?.ductTemp,
    noise: t?.noise,
    lux: t?.lux,
    people,
  };
}

export function formatValue(key: MetricKey, value: number | undefined): string {
  if (value === undefined || Number.isNaN(value)) return '—';
  const d = METRICS[key].decimals;
  return value.toLocaleString('tr-TR', { minimumFractionDigits: d, maximumFractionDigits: d });
}
