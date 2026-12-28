import { z } from 'zod';

import type { CameraState, NodeStatus, Occupancy, VisionCommand } from './types';

/**
 * Kişi sayım servisinin (kamera + YOLO, `vision/`) MQTT sözleşmesi. Ayrıntı: docs/MQTT_SOZLESMESI.md
 *
 * Sensör düğümlerinin (3 × ESP32) mesajları arkadaşımızın yazılımının şemasındadır ve `firmware.ts`'te
 * ayrıştırılır; bu dosya yalnızca kişi sayımını, servis durumunu ve servise giden komutu kapsar.
 */
/** Kişi sayımı mesajlarının biçim sürümü (`occupancy` ve `cmd/vision` içindeki `v`). Servis de 1 gönderir. */
export const CONTRACT_VERSION = 1;

/** Kişi sayımı konuları: `<önek>/<sınıf>/…` (varsayılan `aeroclass/sinif-101`) */
export const topics = (prefix: string, roomId: string) => {
  const base = `${prefix.replace(/\/+$/, '')}/${roomId}`;
  return {
    base,
    occupancy: `${base}/occupancy`,
    /** Servisin retained durumu (LWT ile kopunca `{"online":false}`) */
    visionStatus: `${base}/status/vision`,
    visionCommand: `${base}/cmd/vision`,
    /** Kayıt servisinin retained raporları (`reports.ts`) */
    reports: `${base}/report/+`,
    reportDay: `${base}/report/day`,
    reportLessons: `${base}/report/lessons`,
    reportWeek: `${base}/report/week`,
    recorderStatus: `${base}/status/recorder`,
    /** Kamera analizi (ML programı): sınıfın özeti ve programın retained durumu (`classAnalysis.ts`) */
    analysis: `${base}/analysis`,
    analysisStatus: `${base}/status/analysis`,
    /** Sınıf durumu modelleri (klima, sensör arızası, genel durum): sonuç ve servisin retained durumu (`roomState.ts`) */
    roomState: `${base}/roomstate`,
    roomStateStatus: `${base}/status/roomstate`,
  };
};

const num = z.number().finite();

export const occupancySchema = z.object({
  v: z.number().int().optional(),
  ts: num.optional(),
  count: z.number().int().min(0).max(500),
  confidence: num.min(0).max(1).optional(),
  fps: num.min(0).optional(),
  source: z.string().max(64).optional(),
  lowLight: z.boolean().optional(),
  // Biçimi bozuksa yalnızca bu alan yok sayılır; sayı yine geçerlidir.
  capacity: z.number().int().min(1).max(500).optional().catch(undefined),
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

