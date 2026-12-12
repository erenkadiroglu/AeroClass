import { z } from 'zod';

import { resolveNodeId, SENSOR_NODES } from './nodes';
import { normalizeTimestamp } from './schema';
import type { MetricKey, NodeStatus, SoundActivity, Telemetry } from './types';

/**
 * Sensör düğümlerinin (3 × ESP32) MQTT şeması: arkadaşımızın yazılımı (FW 0.6, `aeroclass_sol/orta/sag.ino`).
 * Yazılımın kendi belgesi pakettedir (`MQTT_SEMA.md`); özet ve uygulamanın alanları nasıl kullandığı:
 * docs/MQTT_SOZLESMESI.md.
 *
 * Konular `<kök>/<düğüm-kimliği>/<tür>` biçimindedir; kök varsayılan olarak `aeroforge/aeroclass/d101`:
 *
 * | Tür         | Ne zaman                          | Retained | Uygulamada                      |
 * | ----------- | --------------------------------- | -------- | ------------------------------- |
 * | `telemetri` | değer değişince + 10 sn'de bir    | hayır    | ölçümler (tam durum)            |
 * | `durum`     | bağlanınca; kopunca LWT           | evet     | çevrimiçi / çevrimdışı          |
 * | `saglik`    | sensör durumu değişince           | evet     | sensör arıza tablosu            |
 * | `olay`      | olay anında                       | hayır    | yalnızca akış ekranı            |
 * | `ozet`      | dakikada bir                      | hayır    | yalnızca akış ekranı            |
 *
 * Kural: her telemetri mesajı düğümün tam durumudur; `null` "ölçüm yok" demektir (sensör arızalı ya da
 * ısınıyor) ve önceki değer taşınmaz.
 */

/** Uygulamanın desteklediği düğüm yazılımı şeması (yazılım FW 0.6.x; 0.5 ile aynı mesajlar) */
export const FW_SCHEMA_VERSION = '0.6';

/** Sensör düğümlerinin varsayılan konu kökü (yazılımdaki `MQTT_KOK/SINIF_ID`) */
export const DEFAULT_SENSOR_ROOT = 'aeroforge/aeroclass/d101';

/** Uygulamadaki düğüm adı → yazılımdaki düğüm kimliği (`DUGUM_ID`) */
export const FW_NODE_ID: Readonly<Record<string, string>> = { sol: 'sol-01', orta: 'orta-01', sag: 'sag-01' };

export type FwKind = 'telemetri' | 'durum' | 'saglik' | 'olay' | 'ozet';
const FW_KINDS: readonly FwKind[] = ['telemetri', 'durum', 'saglik', 'olay', 'ozet'];

const trimRoot = (root: string) => root.trim().replace(/\/+$/, '');

/** Sensör düğümlerinin konuları */
export function sensorTopics(root: string) {
  const base = trimRoot(root);
  return {
    base,
    /** Tek abonelik yeterli: düğümlerin tüm mesajları */
    all: `${base}/#`,
    of: (node: string, kind: FwKind) => `${base}/${FW_NODE_ID[node] ?? node}/${kind}`,
  };
}

export interface FwTopic {
  /** Uygulamadaki düğüm adı (`sol`, `orta`, `sag`) */
  node: string;
  kind: FwKind;
}

/**
 * `…/sag-01/telemetri` → `{ node: 'sag', kind: 'telemetri' }`. Kökün dışındaki ya da sensör düğümüne ait olmayan
 * konular (ör. yazılımın sınıf bilgisayarı programının `kamera-01`, `sinif`, `pc-01` konuları) için undefined.
 */
export function parseFwTopic(topic: string, root: string): FwTopic | undefined {
  const base = `${trimRoot(root)}/`;
  if (!topic.startsWith(base)) return undefined;
  const parts = topic.slice(base.length).split('/');
  if (parts.length !== 2) return undefined;
  const [device, kind] = parts as [string, string];
  if (!(FW_KINDS as readonly string[]).includes(kind)) return undefined;
  const node = resolveNodeId(device);
  if (!node || !SENSOR_NODES.some((n) => n.id === node)) return undefined;
  return { node, kind: kind as FwKind };
}

// ---- Telemetri ----

// Tek bir alan bozuk ya da aralık dışı gelirse yalnızca o alan yok sayılır; mesajın geri kalanı kullanılır.
const num = (min: number, max: number) => z.number().finite().min(min).max(max).nullish().catch(undefined);
const bool = z.boolean().nullish().catch(undefined);
const text = (max = 32) => z.string().max(max).nullish().catch(undefined);
const obj = <T extends z.ZodRawShape>(shape: T) => z.object(shape).nullish().catch(undefined);

const fwTelemetrySchema = z.object({
  ts: z.number().finite().nullish().catch(undefined),
  dugum: text(),
  // Sol: DS18B20 sınıf içi termometre (yazılımda adı `dis_sicaklik_c`; uygulamada "Isı")
  dis_sicaklik_c: num(-55, 125),
  // Orta: DS18B20 tavan klimasının kanalında ("Menfez")
  menfez_sicaklik_c: num(-55, 125),
  isik_lux: num(0, 100_000),
  ic: obj({ sicaklik_c: num(-40, 85), nem_yuzde: num(0, 100) }),
  ses: obj({ db_spl_tahmini: num(0, 140), etkinlik: text(16) }),
  hava: obj({
    eco2_ppm: num(0, 10_000),
    isinma_tamam: bool,
    kalibrasyon_gerekli: bool,
    kirlilik_orani: num(0, 1000),
  }),
  pencere_1_acik: bool,
  pencere_2_acik: bool,
  konfor: obj({ hissedilen_c: num(-40, 85) }),
  sinif_durumu: obj({ havalandirma: text() }),
  arizalar: z.array(z.string().max(32)).max(16).nullish().catch(undefined),
  rssi: num(-127, 0),
  calisma_s: num(0, 1e10),
});

function parseJson(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    return undefined;
  }
}

const SOUND_ACTIVITIES: readonly SoundActivity[] = ['sessiz', 'ders', 'hareketli', 'belirsiz'];
const nan = (v: number | null | undefined) => v ?? Number.NaN;

/**
 * Bir düğümün `telemetri` mesajını uygulamanın ölçüm paketine çevirir. Mesaj JSON nesnesi değilse null.
 * Düğümde olmayan sensörlerin alanları NaN kalır ve sınıf değeri hesaplanırken atlanır.
 */
export function parseFwTelemetry(raw: string, node: string, receivedAt = Date.now()): Telemetry | null {
  const r = fwTelemetrySchema.safeParse(parseJson(raw));
  if (!r.success) return null;
  const d = r.data;
  const hava = d.hava ?? undefined;
  // Pencere kontakları: yalnızca Sol düğümde. Biri arızalıysa (null) kapalı varsayılmaz, dizi yine iki elemanlı
  // tutulur ki Pencere 2 yanlışlıkla Pencere 1 olarak görünmesin.
  const hasWindows = d.pencere_1_acik != null || d.pencere_2_acik != null;
  const rssi = d.rssi ?? undefined;
  const activity = d.ses?.etkinlik ?? undefined;
  const faults = d.arizalar?.filter(Boolean);
  return {
    ts: normalizeTimestamp(d.ts || undefined, receivedAt),
    device: d.dugum ?? FW_NODE_ID[node] ?? node,
    node,
    temp: nan(d.ic?.sicaklik_c),
    hum: nan(d.ic?.nem_yuzde),
    co2: nan(hava?.eco2_ppm),
    // MQ-135 ilk 3 dakika ısınır; bu sürede CO₂ alanı null gelir.
    warmup: hava ? hava.isinma_tamam === false : undefined,
    noise: nan(d.ses?.db_spl_tahmini),
    lux: nan(d.isik_lux),
    roomTemp: d.dis_sicaklik_c ?? undefined,
    ductTemp: d.menfez_sicaklik_c ?? undefined,
    windows: hasWindows ? [d.pencere_1_acik === true, d.pencere_2_acik === true] : undefined,
    window: hasWindows ? d.pencere_1_acik === true || d.pencere_2_acik === true : undefined,
    // Bağlantı yokken yazılım 0 gönderir; bu bir ölçüm değildir.
    rssi: rssi !== undefined && rssi < 0 ? rssi : undefined,
    uptime: d.calisma_s ?? undefined,
    feelsLike: d.konfor?.hissedilen_c ?? undefined,
    soundActivity: activity && (SOUND_ACTIVITIES as readonly string[]).includes(activity) ? (activity as SoundActivity) : undefined,
    co2Calibrate: hava?.kalibrasyon_gerekli === true ? true : undefined,
    pollution: hava?.kirlilik_orani ?? undefined,
    faults: faults?.length ? faults : undefined,
    ventilation: d.sinif_durumu?.havalandirma ?? undefined,
  };
}

// ---- Durum ve sağlık ----

const fwStatusSchema = z.object({
  durum: z.enum(['cevrimici', 'cevrimdisi']),
  fw: text(),
  ip: text(64),
  baglanti: text(),
});

/** `durum` (retained): `{"durum":"cevrimici","fw":"0.6.0","ip":"…","baglanti":"bulut"}` ya da LWT `{"durum":"cevrimdisi"}` */
export function parseFwStatus(raw: string, receivedAt = Date.now()): NodeStatus | null {
  const r = fwStatusSchema.safeParse(parseJson(raw));
  if (!r.success) return null;
  const d = r.data;
  return {
    online: d.durum === 'cevrimici',
    ts: receivedAt,
    fw: d.fw ?? undefined,
    ip: d.ip ?? undefined,
    link: d.baglanti === 'yerel' ? 'local' : d.baglanti === 'bulut' ? 'cloud' : undefined,
  };
}

const fwHealthSchema = z.object({
  sensorler: z.record(z.string().max(16), z.string().max(32)),
});

/** `saglik` (retained): `{"sensorler":{"mq135":"ok","dht11":"okunamiyor"}}` → sensör → durum */
export function parseFwHealth(raw: string): Record<string, string> | null {
  const r = fwHealthSchema.safeParse(parseJson(raw));
  if (!r.success) return null;
  return Object.keys(r.data.sensorler).length > 16 ? null : r.data.sensorler;
}

/** Olay ve özet mesajları yalnızca akışta gösterilir; geçerli JSON nesnesi olması yeterli. */
export function isFwObject(raw: string): boolean {
  const v = parseJson(raw);
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

// ---- Ekran metinleri ----

export const SENSOR_LABEL: Readonly<Record<string, string>> = {
  mq135: 'MQ-135 hava kalitesi',
  dht11: 'DHT11 sıcaklık/nem',
  ds18b20: 'DS18B20 termometre',
  bh1750: 'BH1750 ışık',
  inmp441: 'INMP441 mikrofon',
};

export const sensorLabel = (key: string) => SENSOR_LABEL[key] ?? key;

export const FAULT_TEXT: Readonly<Record<string, string>> = {
  bulunamadi: 'bulunamadı',
  okunamiyor: 'okunamıyor',
  adc_tavanda: 'sinyal tavanda',
  adc_tabanda: 'sinyal yok (0 V)',
  aralik_disi: 'imkânsız değer',
  donmus: 'değer donmuş',
  sinyal_yok: 'sinyal yok',
};

export const faultText = (code: string) => FAULT_TEXT[code] ?? code.replace(/_/g, ' ');

/** Sağlık tablosundaki arızalı sensörler: `[['mq135', 'adc_tavanda'], …]` */
export function faultyFromHealth(health: Record<string, string> | undefined): [string, string][] {
  if (!health) return [];
  return Object.entries(health).filter(([, v]) => v !== 'ok');
}

/**
 * Bir düğümün arızalı sensörleri ve nedenleri. Ayrıntılı neden `saglik` tablosundadır; tablo henüz
 * gelmediyse telemetrideki `arizalar` dizisi kullanılır (neden bilinmez: `''`).
 */
export function nodeFaults(n: { telemetry?: Pick<Telemetry, 'faults'>; status?: Pick<NodeStatus, 'health'> }): [string, string][] {
  const out = faultyFromHealth(n.status?.health);
  for (const f of n.telemetry?.faults ?? []) if (!out.some(([k]) => k === f)) out.push([f, '']);
  return out;
}

/** "BH1750 ışık (bulunamadı), DHT11 sıcaklık/nem" */
export const faultsText = (faults: [string, string][]) =>
  faults.map(([k, code]) => (code ? `${sensorLabel(k)} (${faultText(code)})` : sensorLabel(k))).join(', ');

export const SOUND_ACTIVITY_TEXT: Readonly<Record<SoundActivity, string>> = {
  sessiz: 'Sessiz',
  ders: 'Ders işleniyor',
  hareketli: 'Hareketli',
  belirsiz: 'Belirleniyor',
};

/** Orta düğümün havalandırma önerisi (yazılımın E8 özelliği) */
export const VENTILATION_TEXT: Readonly<Record<string, string>> = {
  gerek_yok: 'Hava iyi',
  pencere_acin: 'CO₂ yüksek: pencereyi açın',
  kisa_sure_acin: 'CO₂ yüksek, dışarısı soğuk: pencereyi 5 dk açın',
  havalandiriliyor: 'Pencere açık, havalandırılıyor',
  kapiyi_da_acin: '10 dk\'dır açık ama CO₂ düşmüyor: kapıyı da açın',
  kapatilabilir: 'Hava tazelendi: pencere kapatılabilir',
  veri_yok: 'Sol/Sağ düğümden veri yok',
};

/** Pencere çipinin altında gösterilen kısa hali */
export const VENTILATION_SHORT: Readonly<Record<string, string>> = {
  gerek_yok: 'hava iyi',
  pencere_acin: 'açılmalı',
  kisa_sure_acin: '5 dk açın',
  havalandiriliyor: 'havalandırılıyor',
  kapiyi_da_acin: 'kapıyı da açın',
  kapatilabilir: 'kapatılabilir',
};

/**
 * Hava kirliliği oranı (yazılımın `hava.kirlilik_orani`): MQ-135'in şu anki direncinin kalibrasyondaki temiz havaya
 * oranı. 1,0 = kalibrasyondaki kadar temiz, 2,0 = iki kat kirli. Yazılım belgesine göre genel hava kalitesinin en
 * güvenilir göstergesidir (CO₂ ppm değeri bir tahmindir).
 */
export function pollutionText(v: number | undefined): string {
  if (v === undefined || !Number.isFinite(v)) return '—';
  return `${v.toLocaleString('tr-TR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} kat`;
}

const fmt1 = (v: number) => v.toLocaleString('tr-TR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });

/**
 * Ölçüm satırında sensör adının yerine gösterilen kısa bilgi (yazılımın hesapladığı ek değerler):
 * sıcaklıkta hissedilen sıcaklık, seste sınıfın etkinliği, CO₂'de ısınma ve kalibrasyon durumu.
 */
export function metricNote(metric: MetricKey, t: Telemetry | undefined): string | undefined {
  if (!t) return undefined;
  switch (metric) {
    case 'temp':
      return t.feelsLike !== undefined && Number.isFinite(t.feelsLike) ? `hissedilen ${fmt1(t.feelsLike)}\u00a0°C` : undefined;
    case 'noise':
      return t.soundActivity && t.soundActivity !== 'belirsiz' ? SOUND_ACTIVITY_TEXT[t.soundActivity] : undefined;
    case 'co2':
      if (t.co2Calibrate) return 'sensör kalibre edilmeli';
      return t.warmup ? 'sensör ısınıyor' : undefined;
    default:
      return undefined;
  }
}
