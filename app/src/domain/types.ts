/**
 * Uygulamanın tüm katmanlarında kullanılan temel veri tipleri.
 * MQTT mesaj biçimleri için bkz. `schema.ts` ve `docs/MQTT_SOZLESMESI.md`.
 */

export type FanMode = 'auto' | 'manual';

export interface FanState {
  mode: FanMode;
  /** PWM görev oranı, % (0–100) */
  duty: number;
  /** Takometreden okunan devir, RPM */
  rpm: number;
}

/** ESP32'den gelen tek bir ölçüm paketi (normalize edilmiş hâli). */
export interface Telemetry {
  /** Ölçüm zamanı (ms, epoch). Cihaz saati yoksa alış zamanı kullanılır. */
  ts: number;
  device: string;
  /** İç ortam sıcaklığı, °C (DHT11) */
  temp: number;
  /** Bağıl nem, % (DHT11) */
  hum: number;
  /** Tahmini CO₂ eşdeğeri, ppm (MQ-135) */
  co2: number;
  /** MQ-135 henüz ısınıyor; CO₂ tahmini güvenilir değil */
  warmup?: boolean;
  /** Ortalama ses seviyesi, dB (INMP441) */
  noise: number;
  /** Ölçüm penceresindeki tepe ses seviyesi, dB */
  noisePeak?: number;
  /** Aydınlık, lx (BH1750) */
  lux: number;
  /** Dış ortam sıcaklığı, °C (DS18B20 #1) */
  outTemp?: number;
  /** Havalandırma menfezi sıcaklığı, °C (DS18B20 #2) */
  ductTemp?: number;
  /** Pencere açık mı (MC-38 #1) */
  window: boolean;
  /** Kapı açık mı (MC-38 #2) */
  door: boolean;
  fan: FanState;
  /** Wi-Fi sinyal gücü, dBm */
  rssi?: number;
  /** Cihazın açık kalma süresi, sn */
  uptime?: number;
}

/** Kamera + görüntü işleme servisinden gelen kişi sayımı. */
export interface Occupancy {
  /** Ölçüm zamanı (servisin saati) */
  ts: number;
  /** Mesajın telefona ulaştığı an. Bilgisayarın saati yanlış olsa da "kaç saniye önce" bununla hesaplanır. */
  receivedAt?: number;
  count: number;
  /** Tespitlerin ortalama güven skoru (0–1) */
  confidence?: number;
  /** Görüntü işleme hızı, kare/sn */
  fps?: number;
  source?: string;
  /** Kamera gece görüşünde (kızılötesi) ya da ortam çok karanlık: sayım güvenilirliği düşük */
  lowLight?: boolean;
}

export type NodeId = 'esp32' | 'vision';

/** Kişi sayım servisinin bildirdiği kamera durumu (`status/vision` içindeki `camera` alanı). */
export type CameraState = 'ok' | 'connecting' | 'no_signal';

export interface NodeStatus {
  online: boolean;
  ts: number;
  ip?: string;
  fw?: string;
  /** Yalnızca `vision` düğümü: kameradan görüntü geliyor mu */
  camera?: CameraState;
  /** Yalnızca `vision` düğümü: sayım uygulamadan duraklatıldı (görüntü işlenmiyor) */
  paused?: boolean;
  /** Yalnızca `vision` düğümü: sayım alanı (ROI) çizilmiş mi; değilse tüm kare sayılır */
  roi?: boolean;
  /** Yalnızca `vision` düğümü: yerel ağ canlı görüntüsünün adresi ve erişim anahtarı (görüntü buluta gitmez) */
  preview?: PreviewInfo;
}

/** Sayım servisinin yerel ağda sunduğu canlı görüntü (`status/vision` → `preview`). */
export interface PreviewInfo {
  /** Örn. `http://192.168.0.10:8090` */
  url: string;
  token: string;
}

/** Ölçülebilen ve grafiği çizilebilen büyüklükler. */
export type MetricKey = 'co2' | 'temp' | 'hum' | 'noise' | 'lux' | 'people';

export type Severity = 'good' | 'warning' | 'serious' | 'critical';

export type ConnectionState = 'idle' | 'connecting' | 'online' | 'reconnecting' | 'offline' | 'error';

export type SourceMode = 'simulation' | 'mqtt';

/** Akış ekranında gösterilen mesaj kanalları. */
export type Channel = 'telemetry' | 'occupancy' | 'status' | 'command';

export interface FlowMessage {
  id: number;
  ts: number;
  channel: Channel;
  topic: string;
  /** Uygulamadan çıkan mesajlar için 'out' */
  direction: 'in' | 'out';
  bytes: number;
  payload: string;
  /** Şemaya uymayan mesajlar işaretlenir, uygulama bunları yok sayar. */
  valid: boolean;
}

/** Kişi sayım servisine komut (`cmd/vision`, retained). */
export interface VisionCommand {
  paused: boolean;
}

export interface FanCommand {
  mode: FanMode;
  duty: number;
}

export interface Thresholds {
  co2Warn: number;
  co2Critical: number;
  noiseWarn: number;
  noiseCritical: number;
  tempMin: number;
  tempMax: number;
  humMin: number;
  humMax: number;
  luxMin: number;
  capacity: number;
}
