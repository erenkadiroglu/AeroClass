/**
 * Uygulamanın tüm katmanlarında kullanılan temel veri tipleri.
 * MQTT mesaj biçimleri: sensör düğümleri için `firmware.ts`, kişi sayımı için `schema.ts`; ayrıntı
 * `docs/MQTT_SOZLESMESI.md`.
 */

/**
 * Ölçüm paketi (normalize edilmiş hâli). Hem tek bir sensör düğümünün paketi hem de üç düğümün birleştirilmiş
 * "sınıf" değeri bu biçimdedir (bkz. `nodes.ts → combineNodes`).
 *
 * Sınıftaki sensörler üç ESP32 düğümüne dağılmıştır (Sol, Orta, Sağ): sıcaklık ve nem (DHT11), hava kalitesi
 * (MQ-135), ses (INMP441), ışık (BH1750), iki pencere kontağı (MC-38 ×2), ısı (DS18B20, sınıf içi termometre) ve
 * menfez sıcaklığı (DS18B20, tavan klimasının kanalında). Kapı sensörü ve fan yoktur; bu alanlar gelse de yok sayılır.
 */
export interface Telemetry {
  /** Ölçüm zamanı (ms, epoch). Cihaz saati yoksa alış zamanı kullanılır. */
  ts: number;
  device: string;
  /** Paketi gönderen düğüm (`sol`, `orta`, `sag`; eski tek düğümlü kurulumda `esp32`) */
  node?: string;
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
  /** Isı: sınıfın içindeki hava sıcaklığı, °C (DS18B20 dijital termometre, ±0,5 °C) */
  roomTemp?: number;
  /** Menfez: tavan klimasının hava kanalındaki sıcaklık, °C (DS18B20) */
  ductTemp?: number;
  /** Pencere kontakları (MC-38), sırayla Pencere 1, Pencere 2…; `true` = açık */
  windows?: boolean[];
  /** Herhangi bir pencere açık mı. Sensör henüz bildirmediyse tanımsız. */
  window?: boolean;
  /** Wi-Fi sinyal gücü, dBm */
  rssi?: number;
  /** Cihazın açık kalma süresi, sn */
  uptime?: number;

  // ---- Düğümün kendi hesapladıkları (yazılım FW 0.6, "edge" özellikleri) ----
  /** Hissedilen sıcaklık, °C (sıcaklık ve nemden) */
  feelsLike?: number;
  /** Ses etkinliği: son dakikalarda sınıf sessiz mi, ders mi işleniyor, hareketli mi */
  soundActivity?: SoundActivity;
  /** MQ-135 ısınmış ama temiz havanın altında okuyor: yeniden kalibre edilmeli */
  co2Calibrate?: boolean;
  /** Hava kirliliği oranı: kalibrasyon anındaki havaya göre kat (1 = o kadar temiz) */
  pollution?: number;
  /** Düğümün arızalı bildirdiği sensörler (`mq135`, `dht11`, `ds18b20`, `bh1750`, `inmp441`) */
  faults?: string[];
  /** Orta düğümün sınıf düzeyindeki havalandırma önerisi (kod; bkz. `VENTILATION_TEXT`) */
  ventilation?: string;
}

export type SoundActivity = 'sessiz' | 'ders' | 'hareketli' | 'belirsiz';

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
  /** Sınıf kapasitesi. Servisin ayarıdır (`ROOM_CAPACITY`); uygulamada gösterilmez, yalnızca uyarıda kullanılır. */
  capacity?: number;
}

/**
 * Cihaz kimliği: kişi sayım servisi `vision`, sensör düğümleri `sol`, `orta`, `sag` (eski tek düğümlü kurulumda
 * `esp32`). Bilinmeyen bir düğüm adı da kabul edilir ve olduğu gibi gösterilir.
 */
export type NodeId = string;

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
  /** Sensör düğümü hangi sunucuya bağlı: EMQX Cloud ya da internet kesikken sınıftaki yedek sunucu */
  link?: 'cloud' | 'local';
  /** Sensör düğümü: sensörlerin sağlık tablosu (`ok` ya da arıza kodu), retained `saglik` mesajından */
  health?: Record<string, string>;
}

/** Sayım servisinin yerel ağda sunduğu canlı görüntü (`status/vision` → `preview`). */
export interface PreviewInfo {
  /** Örn. `http://192.168.0.10:8090` */
  url: string;
  token: string;
}

/** Ölçülebilen ve grafiği çizilebilen büyüklükler. */
export type MetricKey = 'co2' | 'temp' | 'hum' | 'roomTemp' | 'ductTemp' | 'noise' | 'lux' | 'people';

/** Sensör düğümlerinden gelen (kamera dışındaki) ölçümler */
export type SensorMetricKey = Exclude<MetricKey, 'people'>;

export type Severity = 'good' | 'warning' | 'serious' | 'critical';

export type ConnectionState = 'idle' | 'connecting' | 'online' | 'reconnecting' | 'offline' | 'error';

export type SourceMode = 'simulation' | 'mqtt';

/** Akış ekranında gösterilen mesaj kanalları. */
/** `event`: sensör düğümlerinin olay ve dakikalık özet mesajları (yalnızca akışta gösterilir) */
export type Channel = 'telemetry' | 'occupancy' | 'status' | 'event' | 'command';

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
  /** Akış günlüğündeki başlık: hangi düğüm / hangi sensörler (ör. "Sol düğüm · ölçüm") */
  title?: string;
  /** Başlığın altındaki açıklama (ör. "BH1750 ışık · INMP441 ses") */
  detail?: string;
}

/** Kişi sayım servisine komut (`cmd/vision`, retained). */
export interface VisionCommand {
  paused: boolean;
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
