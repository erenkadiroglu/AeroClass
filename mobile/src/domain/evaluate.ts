import { METRICS, metricSeverity, severityRank, worst } from './metrics';
import { faultsText, nodeFaults } from './firmware';
import { HVAC_TEXT, hvacMode, roomReference, type NodeSummary } from './nodes';
import { occupancyView, type OccupancyView } from './occupancy';
import type { MetricKey, NodeStatus, Occupancy, Severity, Telemetry, Thresholds } from './types';

/** Kullanıcıya gösterilen tek bir geri bildirim / öneri. */
export interface Advice {
  /** Aynı durumun tekrar tekrar bildirilmesini önlemek için sabit anahtar */
  id: string;
  severity: Severity;
  icon: string;
  title: string;
  detail: string;
}

export interface Evaluation {
  /** 0–100 ortam skoru; veri yoksa null */
  score: number | null;
  scoreLabel: string;
  severity: Severity;
  headline: string;
  metric: Partial<Record<MetricKey, Severity>>;
  advice: Advice[];
  /** Skorun bileşenleri (skor kırılımı); veri yoksa boş */
  parts: ScorePart[];
  /** Ciddi/kritik bir öneri yüzünden skora konan üst sınır (yoksa tanımsız) */
  cap?: number;
}

export interface EvaluationInput {
  telemetry?: Telemetry;
  occupancy?: Occupancy;
  /** Kişi sayım servisinin durumu (`status/vision`): kamera görüntüsü var mı, servis açık mı */
  vision?: NodeStatus;
  thresholds: Thresholds;
  now: number;
  /** Bu süreden eski veriler "bayat" kabul edilir */
  staleAfterMs?: number;
  /** Sensör düğümleri (Sol, Orta, Sağ): kopan düğüm ayrıca bildirilir */
  nodes?: NodeSummary[];
  /** CO₂ eğiliminden tahmin (bkz. `insights/forecast.ts`): uyarı eşiğine kalan süre, dk */
  co2MinutesToWarn?: number;
}

/** DHT11 ile DS18B20 arasında bu kadar fark varsa sensörlerden biri yanlış ölçüyor olabilir (°C). */
export const TEMP_MISMATCH_C = 3;

const clamp = (v: number, lo = 0, hi = 100) => Math.min(hi, Math.max(lo, v));
const lerpScore = (v: number, good: number, bad: number) => clamp(100 - ((v - good) / (bad - good)) * 100);
const fmt = (v: number, d = 0) => v.toLocaleString('tr-TR', { maximumFractionDigits: d, minimumFractionDigits: d });

const capitalize = (s: string) => s.charAt(0).toLocaleUpperCase('tr-TR') + s.slice(1);

/** "pencere açık", "Pencere 2 açık", "iki pencere de açık" */
export function openWindowsText(windows: boolean[] | undefined): string {
  if (!windows || windows.length <= 1) return 'pencere açık';
  const open = windows.flatMap((w, i) => (w ? [i + 1] : []));
  if (open.length === windows.length) return windows.length === 2 ? 'iki pencere de açık' : 'tüm pencereler açık';
  if (open.length === 1) return `Pencere ${open[0]} açık`;
  return `Pencere ${open.join(', ')} açık`;
}

/** Ortam skorunun bir bileşeni: alt puanı ve toplam skordan götürdüğü puan. */
export interface ScorePart {
  key: 'co2' | 'noise' | 'temp' | 'hum' | 'lux';
  label: string;
  /** Ağırlık (ölçülemeyen bileşenler çıkarılınca kalanlar yeniden ölçeklenir) */
  weight: number;
  /** Bu ölçümün kendi puanı, 0–100 */
  sub: number;
  /** Toplam skordan götürdüğü puan */
  loss: number;
}

/**
 * Ağırlıklı ortam (konfor) skorunun bileşenleri. Toplam skor = 100 − kayıpların toplamı.
 * Boş sınıfta aydınlık skora katılmaz; arızalı ya da henüz ölçülmemiş sensörler de katılmaz.
 */
export function scoreBreakdown(t: Telemetry, th: Thresholds, people?: number): ScorePart[] {
  const parts: Omit<ScorePart, 'loss'>[] = [];
  if (!t.warmup) parts.push({ key: 'co2', label: 'Hava kalitesi', weight: 0.35, sub: lerpScore(t.co2, 600, th.co2Critical + 500) });
  parts.push({ key: 'noise', label: 'Gürültü', weight: 0.2, sub: lerpScore(t.noise, th.noiseWarn - 10, th.noiseCritical + 10) });
  const tempOff = t.temp > th.tempMax ? t.temp - th.tempMax : t.temp < th.tempMin ? th.tempMin - t.temp : 0;
  parts.push({ key: 'temp', label: 'Sıcaklık', weight: 0.2, sub: clamp(100 - tempOff * 15) });
  const humOff = t.hum > th.humMax ? t.hum - th.humMax : t.hum < th.humMin ? th.humMin - t.hum : 0;
  parts.push({ key: 'hum', label: 'Nem', weight: 0.1, sub: clamp(100 - humOff * 3) });
  if (people !== 0) parts.push({ key: 'lux', label: 'Aydınlık', weight: 0.15, sub: clamp((t.lux / th.luxMin) * 100) });
  const valid = parts.filter((p) => Number.isFinite(p.sub));
  const wSum = valid.reduce((s, p) => s + p.weight, 0);
  return valid.map((p) => ({ ...p, weight: p.weight / wSum, loss: (p.weight * (100 - p.sub)) / wSum }));
}

/** Ağırlıklı ortam (konfor) skoru. Boş sınıfta aydınlık skora katılmaz. */
export function comfortScore(t: Telemetry, th: Thresholds, people?: number): number {
  const parts = scoreBreakdown(t, th, people);
  if (!parts.length) return Number.NaN;
  return Math.round(100 - parts.reduce((s, p) => s + p.loss, 0));
}

export function scoreLabel(score: number | null): string {
  if (score === null) return 'Veri yok';
  if (score >= 85) return 'Çok iyi';
  if (score >= 70) return 'İyi';
  if (score >= 50) return 'Orta';
  if (score >= 30) return 'Kötü';
  return 'Çok kötü';
}

export function scoreSeverity(score: number): Severity {
  if (score >= 70) return 'good';
  if (score >= 50) return 'warning';
  if (score >= 30) return 'serious';
  return 'critical';
}

/**
 * Anlık ölçümlerden durum özeti ve öneriler üretir.
 * Kurallar donanımdan bağımsızdır; aynı fonksiyon simülasyon ve canlı veride çalışır.
 */
/** Kamera ve kişi sayımıyla ilgili geri bildirimler. Kişi sayısı bilinmiyorsa bunu açıkça söyler. */
export function occupancyAdvice(view: OccupancyView, visionKnown: boolean): Advice[] {
  switch (view.state) {
    case 'no-camera':
      return [
        {
          id: 'camera-lost',
          severity: 'warning',
          icon: 'cctv-off',
          title: 'Kamera görüntüsü alınamıyor',
          detail:
            "Kişi sayımı durdu. Kameranın fişini ve Wi-Fi bağlantısını, Tapo uygulamasında Gizlilik Modu'nun kapalı olduğunu kontrol edin.",
        },
      ];
    case 'offline':
    case 'stale':
      return visionKnown
        ? [
            {
              id: 'vision-offline',
              severity: 'warning',
              icon: 'cctv-off',
              title: 'Kişi sayımı çalışmıyor',
              detail: 'Bilgisayardaki sayım servisinden veri gelmiyor. Servisin açık ve bilgisayarın ağa bağlı olduğunu kontrol edin.',
            },
          ]
        : [];
    case 'live':
      return view.lowLight
        ? [
            {
              id: 'camera-low-light',
              severity: 'warning',
              icon: 'weather-night',
              title: 'Işık az, kişi sayısı güvenilir olmayabilir',
              detail: 'Kamera gece görüşüne geçti. Işıkları açın ya da Tapo uygulamasında gece görüşünü Gündüz moduna alın.',
            },
          ]
        : [];
    default:
      return [];
  }
}

export function evaluate({
  telemetry: t,
  occupancy: o,
  vision,
  thresholds: th,
  now,
  staleAfterMs = 30_000,
  nodes = [],
  co2MinutesToWarn,
}: EvaluationInput): Evaluation {
  const advice: Advice[] = [];
  const metric: Partial<Record<MetricKey, Severity>> = {};

  // Kamera yokken ya da sayı bayatken kişi sayısı "bilinmiyor"dur; asla eski değer veya 0 varsayılmaz.
  const view = occupancyView(o, vision, now);
  const people = view.people;
  if (people !== undefined) metric.people = metricSeverity('people', people, th);
  const cameraAdvice = occupancyAdvice(view, vision !== undefined || o !== undefined);

  if (!t) {
    return {
      score: null,
      scoreLabel: scoreLabel(null),
      severity: 'warning',
      headline: 'Sensör verisi bekleniyor',
      metric,
      parts: [],
      advice: [
        {
          id: 'no-data',
          severity: 'warning',
          icon: 'access-point-network',
          title: 'Henüz ölçüm gelmedi',
          detail: 'Sensör düğümleri (ESP32) bağlandığında değerler burada görünecek. Ayarlar sekmesinden bağlantıyı kontrol edin.',
        },
        ...cameraAdvice,
      ],
    };
  }

  const stale = now - t.ts > staleAfterMs;
  if (stale) {
    advice.push({
      id: 'stale',
      severity: 'serious',
      icon: 'access-point-network',
      title: 'Sensörlerden veri gelmiyor',
      detail: `Son ölçüm ${fmt((now - t.ts) / 1000)} sn önce alındı. ESP32 düğümlerinin gücünü ve Wi-Fi bağlantısını kontrol edin.`,
    });
  } else {
    // Bir düğüm koptu ama diğerleri çalışıyor: ölçümler kalan düğümlerle sürer, kopan düğüm ayrıca bildirilir.
    for (const n of nodes) {
      if (n.state !== 'offline') continue;
      advice.push({
        id: `node-offline-${n.id}`,
        severity: 'warning',
        icon: 'access-point-network-off',
        title: `${n.label} düğümden veri gelmiyor`,
        detail: `${n.def ? `${n.def.sensors.join(', ')} ölçülemiyor; ` : ''}değerler diğer düğümlerle hesaplanıyor. Düğümün USB gücünü ve Wi-Fi bağlantısını kontrol edin.`,
      });
    }
  }
  // Yazılımın kendi sensör denetimi (saglik / arizalar): kopuk kablo, yanlış besleme, donmuş değer…
  for (const n of nodes) {
    if (n.state !== 'online') continue;
    const faults = nodeFaults(n);
    if (!faults.length) continue;
    advice.push({
      id: `sensor-fault-${n.id}`,
      severity: 'warning',
      icon: 'chip',
      title: `${n.label} düğümde sensör arızası`,
      detail: `${faultsText(faults)}. Bu sensörün ölçümü kullanılmıyor. Kablo bağlantısını ve besleme gerilimini (3,3 V / 5 V) kontrol edin.`,
    });
  }

  (['co2', 'noise', 'temp', 'hum', 'lux'] as const).forEach((k) => {
    if (Number.isFinite(t[k]) && !(k === 'co2' && t.warmup)) metric[k] = metricSeverity(k, t[k], th);
  });
  if (t.roomTemp !== undefined && Number.isFinite(t.roomTemp)) metric.roomTemp = metricSeverity('roomTemp', t.roomTemp, th);
  if (t.warmup) {
    advice.push({
      id: 'warmup',
      severity: 'warning',
      icon: 'timer-sand',
      title: 'Hava kalitesi sensörü ısınıyor',
      detail: 'MQ-135 açıldıktan sonra yaklaşık 3 dakika ısınır. Bu sürede CO₂ değeri değerlendirmeye alınmaz.',
    });
  }
  if (t.co2Calibrate && !t.warmup) {
    advice.push({
      id: 'co2-calibrate',
      severity: 'warning',
      icon: 'tune-variant',
      title: 'Hava kalitesi sensörü kalibre edilmeli',
      detail: 'Isınmış MQ-135 bir dakikadır 350 ppm altını gösteriyor; açık havada bile bu kadar düşük olmaz. Düğümü temiz dış havaya yakın tutup Arduino Seri Monitör\'den `kalibre` komutunu gönderin (ayar kalıcı olarak saklanır). O zamana kadar CO₂ değerine güvenmeyin.',
    });
  }
  const missing = (['temp', 'hum', 'co2', 'noise', 'lux'] as const).filter((k) => !Number.isFinite(t[k]));
  if (missing.length) {
    advice.push({
      id: 'sensor-missing',
      severity: 'warning',
      icon: 'chip',
      title: 'Bazı sensörlerden değer gelmiyor',
      detail: `Eksik ölçüm: ${missing.map((k) => METRICS[k].label.toLocaleLowerCase('tr-TR')).join(', ')}. Bağlantı kablolarını kontrol edin.`,
    });
  }
  // Eksik/ısınan ölçümlerle yanlış öneri üretmemek için karşılaştırmalar yalnızca geçerli değerlerde yapılır.
  const ok = (k: 'co2' | 'noise' | 'temp' | 'hum' | 'lux') => Number.isFinite(t[k]) && !(k === 'co2' && t.warmup);

  const occupied = people === undefined ? true : people > 0;

  // — Hava kalitesi / havalandırma
  if (!ok('co2')) {
    // değerlendirme yok
  } else if (t.co2 >= th.co2Critical) {
    advice.push({
      id: 'co2-critical',
      severity: 'critical',
      icon: 'weather-windy',
      title: 'Sınıf havasız, hemen havalandırın',
      detail: t.window
        ? `CO₂ ${fmt(t.co2)} ppm. Pencere açık; değer düşene kadar açık tutun, mümkünse karşılıklı pencereleri de açın.`
        : `CO₂ ${fmt(t.co2)} ppm. Dikkat ve odaklanma düşer. Pencereleri 5–10 dakika açın.`,
    });
  } else if (t.co2 >= th.co2Warn) {
    advice.push({
      id: 'co2-warn',
      severity: 'serious',
      icon: 'weather-windy',
      title: 'Hava ağırlaşıyor',
      detail: t.window
        ? `CO₂ ${fmt(t.co2)} ppm. Havalandırma sürüyor, değer düşene kadar pencereyi açık tutun.`
        : `CO₂ ${fmt(t.co2)} ppm. Teneffüste ya da şimdi kısa bir havalandırma yapın.`,
    });
  } else if (t.co2 >= th.co2Warn - 200 && occupied) {
    const eta = co2MinutesToWarn !== undefined ? ` Bu hızla yaklaşık ${fmt(Math.max(1, co2MinutesToWarn))} dk sonra aşılacak.` : '';
    advice.push({
      id: 'co2-rising',
      severity: 'warning',
      icon: 'weather-windy',
      title: 'Havalandırma yakında gerekecek',
      detail: `CO₂ ${fmt(t.co2)} ppm ve yükseliyor. Uyarı eşiği ${fmt(th.co2Warn)} ppm.${eta}`,
    });
  } else if (co2MinutesToWarn !== undefined && co2MinutesToWarn <= 20 && occupied && !t.window) {
    // Henüz eşiğe uzak ama hızla yükseliyor: sorun çıkmadan önce haber ver.
    advice.push({
      id: 'co2-forecast',
      severity: 'warning',
      icon: 'chart-timeline-variant',
      title: `Hava ${fmt(Math.max(1, co2MinutesToWarn))} dk içinde ağırlaşacak`,
      detail: `CO₂ ${fmt(t.co2)} ppm ve hızla yükseliyor; bu hızla ${fmt(th.co2Warn)} ppm uyarı eşiği yaklaşık ${fmt(Math.max(1, co2MinutesToWarn))} dk sonra aşılır. Teneffüste ya da şimdi kısa bir havalandırma önerilir.`,
    });
  }

  // — Klima (menfez sıcaklığı ile sınıf sıcaklığının farkı)
  const room = roomReference(t);
  const hvac = hvacMode(t.ductTemp, room);
  const hvacOn = hvac === 'heating' || hvac === 'cooling';
  const ductText = t.ductTemp !== undefined ? `menfez ${fmt(t.ductTemp, 1)} °C` : '';

  // Havalandırma tamamlandı, pencere hâlâ açık; sınıf soğumaya başladı
  if (ok('co2') && ok('temp') && t.window && t.co2 < th.co2Warn - 300 && t.temp < th.tempMin + 1.5) {
    advice.push({
      id: 'window-close',
      severity: 'warning',
      icon: 'window-closed-variant',
      title: 'Pencereyi kapatabilirsiniz',
      detail: `Hava tazelendi (${fmt(t.co2)} ppm) ve sınıf soğuyor (${fmt(t.temp, 1)} °C). Açık pencere ısı kaybına yol açıyor.`,
    });
  } else if (hvacOn && t.window && (!ok('co2') || t.co2 < th.co2Warn) && (people === undefined || people > 0)) {
    // Havalandırma gerekmiyorken klima açık ve pencere açık: enerji boşa gidiyor.
    advice.push({
      id: 'hvac-window',
      severity: 'warning',
      icon: 'air-conditioner',
      title: `Klima ${hvac === 'heating' ? 'ısıtırken' : 'soğuturken'} pencere açık`,
      detail: `Klima çalışıyor (${ductText}) ama ${openWindowsText(t.windows)}. Havalandırma bittiyse pencereyi kapatın; enerji boşa gidiyor.`,
    });
  }

  // — Gürültü
  if (!ok('noise')) {
    // değerlendirme yok
  } else if (t.noise >= th.noiseCritical) {
    advice.push({
      id: 'noise-critical',
      severity: 'critical',
      icon: 'volume-high',
      title: 'Sınıf şu anda çok gürültülü',
      detail: `Ortalama ${fmt(t.noise)} dB. Bu seviyede konuşmalar anlaşılmaz ve uzun sürede yorgunluk yapar.`,
    });
  } else if (t.noise >= th.noiseWarn) {
    advice.push({
      id: 'noise-warn',
      severity: 'serious',
      icon: 'volume-medium',
      title: 'Gürültü yükseldi',
      detail: t.window
        ? `${fmt(t.noise)} dB. Pencere açık; dışarıdan gelen ses de etkili olabilir.`
        : `${fmt(t.noise)} dB. Ders anlatımı için 60 dB altı önerilir.`,
    });
  }

  // — Sıcaklık
  if (!ok('temp')) {
    // değerlendirme yok
  } else if (t.temp > th.tempMax) {
    advice.push({
      id: 'temp-high',
      severity: metric.temp === 'critical' ? 'critical' : 'serious',
      icon: 'thermometer-high',
      title: 'Sınıf çok sıcak',
      detail:
        hvac === 'heating'
          ? `${fmt(t.temp, 1)} °C ve klima hâlâ ısıtıyor (${ductText}). Klimanın sıcaklığını düşürün ya da kapatın.`
          : t.window
            ? `${fmt(t.temp, 1)} °C. Klimayı soğutmaya alın ya da güneş alan perdeleri kapatın.`
            : `${fmt(t.temp, 1)} °C. Kısa süreli havalandırma, klimayı soğutmaya almak ya da güneş alan perdeleri kapatmak odayı serinletir.`,
    });
  } else if (t.temp < th.tempMin) {
    advice.push({
      id: 'temp-low',
      severity: metric.temp === 'critical' ? 'critical' : 'serious',
      icon: 'thermometer-low',
      title: 'Sınıf soğuk',
      detail:
        hvac === 'cooling'
          ? `${fmt(t.temp, 1)} °C ve klima hâlâ soğutuyor (${ductText}). Klimayı kapatın ya da ısıtmaya alın.`
          : t.window
            ? `${fmt(t.temp, 1)} °C ve ${openWindowsText(t.windows)}. Havalandırma bittiyse pencereyi kapatın.`
            : `${fmt(t.temp, 1)} °C. Konfor için en az ${fmt(th.tempMin)} °C önerilir; klimayı ısıtmaya alabilirsiniz.`,
    });
  }

  // — Nem
  if (!ok('hum')) {
    // değerlendirme yok
  } else if (t.hum < th.humMin) {
    advice.push({
      id: 'hum-low',
      severity: 'warning',
      icon: 'water-off',
      title: 'Hava kuru',
      detail: `Bağıl nem %${fmt(t.hum)}. Göz ve boğaz kuruluğu yapabilir.`,
    });
  } else if (t.hum > th.humMax) {
    advice.push({
      id: 'hum-high',
      severity: 'warning',
      icon: 'water',
      title: 'Nem yüksek',
      detail: `Bağıl nem %${fmt(t.hum)}. Havalandırma nemi düşürür.`,
    });
  }

  // — Aydınlık / enerji
  if (ok('lux') && occupied && t.lux < th.luxMin) {
    advice.push({
      id: 'lux-low',
      severity: metric.lux === 'serious' ? 'serious' : 'warning',
      icon: 'lightbulb-on-outline',
      title: 'Işık yetersiz',
      detail: `${fmt(t.lux)} lx ölçüldü. Okuma ve yazma için en az ${fmt(th.luxMin)} lx gerekir; ışıkları açın.`,
    });
  }
  if (ok('lux') && people === 0 && t.lux >= th.luxMin) {
    advice.push({
      id: 'empty-lights',
      severity: 'warning',
      icon: 'lightbulb-off-outline',
      title: 'Sınıf boş, ışıklar açık olabilir',
      detail: 'Kimse yok ama ortam aydınlık. Gereksizse ışıkları kapatarak enerji tasarrufu yapın.',
    });
  }
  if (people === 0 && t.window && (!ok('co2') || t.co2 < th.co2Warn)) {
    advice.push({
      id: 'empty-window',
      severity: 'warning',
      icon: 'window-open-variant',
      title: 'Boş sınıfta pencere açık',
      detail: `${capitalize(openWindowsText(t.windows))}. Çıkarken pencereyi kapatmayı unutmayın.`,
    });
  }
  if (people === 0 && hvacOn) {
    advice.push({
      id: 'empty-hvac',
      severity: 'warning',
      icon: 'air-conditioner',
      title: 'Boş sınıfta klima çalışıyor',
      detail: `Klima ${HVAC_TEXT[hvac!].toLocaleLowerCase('tr-TR')} (${ductText}). Sınıf boşsa kapatarak enerji tasarrufu yapın.`,
    });
  }

  // — Sensör tutarlılığı: DHT11 ile DS18B20 aynı odayı ölçüyor; büyük fark bir sensörün ısı kaynağına yakın
  // olduğunu (ör. MQ-135'in ısıtıcısı) ya da arızasını gösterir.
  if (ok('temp') && t.roomTemp !== undefined && Number.isFinite(t.roomTemp) && Math.abs(t.temp - t.roomTemp) >= TEMP_MISMATCH_C) {
    advice.push({
      id: 'temp-mismatch',
      severity: 'warning',
      icon: 'thermometer-alert',
      title: 'Sıcaklık sensörleri uyuşmuyor',
      detail: `DHT11 ${fmt(t.temp, 1)} °C, DS18B20 ${fmt(t.roomTemp, 1)} °C ölçüyor. Bir sensör ısı kaynağına (MQ-135, ESP32, güneş) yakın olabilir; yerini kontrol edin.`,
    });
  }

  // — Kapasite
  if (people !== undefined && people > th.capacity) {
    advice.push({
      id: 'capacity',
      severity: metric.people ?? 'serious',
      icon: 'account-group',
      title: 'Kapasite aşıldı',
      detail: `${people} kişi var, sınıf kapasitesi ${th.capacity}. Hava kalitesi daha hızlı bozulacak.`,
    });
  }

  advice.push(...cameraAdvice);
  advice.sort((a, b) => severityRank(b.severity) - severityRank(a.severity));

  const overall = advice.reduce<Severity>((s, a) => worst(s, a.severity), 'good');
  // Kritik bir sorun varken ortalama skor "iyi" görünmesin: en kötü duruma göre üst sınır uygulanır.
  const parts = scoreBreakdown(t, th, people);
  const raw = parts.length ? Math.round(100 - parts.reduce((s, p) => s + p.loss, 0)) : Number.NaN;
  const cap = overall === 'critical' ? 45 : overall === 'serious' ? 65 : 100;
  const score = Number.isFinite(raw) ? Math.min(raw, cap) : null;
  const headline = advice[0]?.title ?? 'Ortam ders için uygun';

  if (advice.length === 0) {
    advice.push({
      id: 'all-good',
      severity: 'good',
      icon: 'check-circle-outline',
      title: 'Her şey yolunda',
      detail: 'Hava kalitesi, sıcaklık, gürültü ve aydınlık önerilen aralıkta.',
    });
  }

  return {
    score,
    scoreLabel: scoreLabel(score),
    severity: overall,
    headline,
    metric,
    advice,
    parts,
    cap: score !== null && raw > cap ? cap : undefined,
  };
}
