import { z } from 'zod';

import type { CameraState, NodeStatus, Occupancy, Telemetry, VisionCommand } from './types';

/**
 * MQTT veri sözleşmesi (v2). Donanım tarafındaki yazılımlar bu biçime uymalıdır.
 * Ayrıntılı açıklama: docs/MQTT_SOZLESMESI.md
 *
 * v2: Sınıfta üç sensör düğümü (Sol, Orta, Sağ) vardır; her biri kendi başlığına (`telemetry/<düğüm>`) yalnızca
 * kendi sensörlerini gönderir. v1'in tek başlığı (`telemetry`) geriye uyum için dinlenmeye devam eder.
 */
export const CONTRACT_VERSION = 2;

export const topics = (prefix: string, roomId: string) => {
  const base = `${prefix.replace(/\/+$/, '')}/${roomId}`;
  return {
    base,
    /** v1: tek düğümlü kurulumun başlığı */
    telemetry: `${base}/telemetry`,
    /** v2: tüm düğümlerin telemetrisi (abonelik) */
    telemetryAll: `${base}/telemetry/+`,
    telemetryOf: (node: string) => `${base}/telemetry/${node}`,
    occupancy: `${base}/occupancy`,
    status: `${base}/status/+`,
    statusOf: (node: string) => `${base}/status/${node}`,
    visionCommand: `${base}/cmd/vision`,
  };
};

const num = z.number().finite();

export const telemetrySchema = z.object({
  v: z.number().int().optional(),
  device: z.string().max(64).optional(),
  /** Gönderen düğüm (`sol`, `orta`, `sag`). Başlıkta düğüm adı varsa o kullanılır. */
  node: z.string().max(32).optional(),
  ts: num.optional(),
  // Bir sensör arızalansa da paket reddedilmesin diye ölçümler eksik/null olabilir.
  temp: num.min(-40).max(85).nullish(),
  hum: num.min(0).max(100).nullish(),
  co2: num.min(0).max(10000).nullish(),
  warmup: z.boolean().nullish(),
  noise: num.min(0).max(140).nullish(),
  noisePeak: num.min(0).max(140).nullish(),
  lux: num.min(0).max(100000).nullish(),
  // DS18B20 ×2: ısı (sınıf içi termometre) ve menfez (tavan klimasının kanalı)
  roomTemp: num.min(-55).max(125).nullish(),
  ductTemp: num.min(-55).max(125).nullish(),
  // Pencere kontakları (MC-38 ×2): sırayla Pencere 1, Pencere 2. Tek kontaklı eski yazılım `window`,
  // ayrı alan kullanan yazılım `window1`/`window2` gönderebilir. Kapı ve fan alanları sözleşmeden çıkarıldı;
  // eski bir yazılım gönderse de paket reddedilmez, yalnızca yok sayılır.
  windows: z.array(z.boolean()).max(8).nullish(),
  window: z.boolean().nullish(),
  window1: z.boolean().nullish(),
  window2: z.boolean().nullish(),
  rssi: num.optional(),
  uptime: num.optional(),
});

export const occupancySchema = z.object({
  v: z.number().int().optional(),
  ts: num.optional(),
  count: z.number().int().min(0).max(500),
  confidence: num.min(0).max(1).optional(),
  fps: num.min(0).optional(),
  source: z.string().max(64).optional(),
  lowLight: z.boolean().optional(),
});

const CAMERA_STATES: readonly CameraState[] = ['ok', 'connecting', 'no_signal'];

export const statusSchema = z.object({
  online: z.boolean(),
  ip: z.string().max(64).optional(),
  fw: z.string().max(32).optional(),
  // Bilinmeyen bir değer (ileriki bir servis sürümü) paketi geçersiz kılmaz; yalnızca yok sayılır.
  camera: z
    .string()
    .max(32)
    .optional()
    .transform((v): CameraState | undefined => (CAMERA_STATES as readonly string[]).includes(v ?? '') ? (v as CameraState) : undefined),
  paused: z.boolean().optional(),
  roi: z.boolean().optional(),
  // Yerel ağ önizlemesi. Biçimi bozuksa yalnızca bu alan yok sayılır, durum mesajı geçerli kalır.
  preview: z
    .object({
      url: z.string().max(200).regex(/^https?:\/\/[^\s/]+$/),
      token: z.string().min(8).max(128).regex(/^[\w-]+$/),
    })
    .optional()
    .catch(undefined),
});

const DAY = 24 * 60 * 60 * 1000;

/**
 * Cihaz saati saniye ya da milisaniye gönderebilir; saat ayarlı değilse (NTP yoksa)
 * ya da bir günden fazla sapıyorsa mesajın alındığı an kullanılır.
 */
export function normalizeTimestamp(ts: number | undefined, receivedAt: number): number {
  if (ts === undefined) return receivedAt;
  const ms = ts < 1e12 ? ts * 1000 : ts;
  return Math.abs(ms - receivedAt) > DAY ? receivedAt : ms;
}

function parseJson(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    return undefined;
  }
}

/** Paketteki pencere bilgisini tek biçime (sıralı dizi) getirir; hiç pencere bilgisi yoksa undefined. */
function windowsOf(d: z.infer<typeof telemetrySchema>): boolean[] | undefined {
  if (d.windows) return d.windows;
  if (d.window1 != null) return d.window2 != null ? [d.window1, d.window2] : [d.window1];
  if (d.window != null) return [d.window];
  return undefined;
}

/**
 * Ham telemetri mesajını doğrular ve normalize eder. Pakette olmayan ölçümler aynı düğümün bir önceki
 * paketinden taşınır; hiç ölçülmemişse NaN olur ve arayüzde "—" olarak gösterilir.
 */
export function parseTelemetry(raw: string, receivedAt = Date.now(), prev?: Telemetry): Telemetry | null {
  const r = telemetrySchema.safeParse(parseJson(raw));
  if (!r.success) return null;
  const d = r.data;
  const pick = (v: number | null | undefined, p: number | undefined) => v ?? p ?? Number.NaN;
  const windows = windowsOf(d) ?? prev?.windows;
  return {
    ts: normalizeTimestamp(d.ts, receivedAt),
    device: d.device ?? d.node ?? 'esp32',
    node: d.node,
    temp: pick(d.temp, prev?.temp),
    hum: pick(d.hum, prev?.hum),
    co2: pick(d.co2, prev?.co2),
    warmup: d.warmup ?? undefined,
    noise: pick(d.noise, prev?.noise),
    noisePeak: d.noisePeak ?? undefined,
    lux: pick(d.lux, prev?.lux),
    roomTemp: d.roomTemp ?? prev?.roomTemp,
    ductTemp: d.ductTemp ?? prev?.ductTemp,
    windows,
    window: windows ? windows.some(Boolean) : undefined,
    rssi: d.rssi,
    uptime: d.uptime,
  };
}

export function parseOccupancy(raw: string, receivedAt = Date.now()): Occupancy | null {
  const r = occupancySchema.safeParse(parseJson(raw));
  if (!r.success) return null;
  return { ...r.data, ts: normalizeTimestamp(r.data.ts, receivedAt), receivedAt };
}

export function parseStatus(raw: string, receivedAt = Date.now()): NodeStatus | null {
  // Basit cihazlar "online"/"offline" düz metni de gönderebilir.
  const text = raw.trim().toLowerCase();
  if (text === 'online' || text === 'offline') return { online: text === 'online', ts: receivedAt };
  const r = statusSchema.safeParse(parseJson(raw));
  if (!r.success) return null;
  return { ...r.data, ts: receivedAt };
}

/** Sayımı duraklat / sürdür. Retained gönderilir: servis yeniden başlasa da son tercih korunur. */
export function encodeVisionCommand(cmd: VisionCommand): string {
  return JSON.stringify({ v: CONTRACT_VERSION, paused: cmd.paused === true });
}

