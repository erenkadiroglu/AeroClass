import { z } from 'zod';

import { previewHost, previewViewUrl, type PreviewAvailability } from './preview';
import { normalizeTimestamp } from './schema';
import type { ConnectionState, PreviewInfo, SourceMode } from './types';

/**
 * Kamera analizi: Makine Öğrenmesi projesinin canlı programı (aeroclass-ml deposu, `canli/calistir.py --aeroclass`).
 *
 * Program sınıftaki bilgisayarda kamerayı izler; kişileri bulur (YOLO), yüzleri okuyup altı ifadeyi (CNN, transfer
 * öğrenme), yorgunluğu (yüz noktaları + SVM/RF) ve dikkat durumunu tahmin eder. Broker'a iki saniyede bir yalnızca
 * sınıfın sayısal özetini yazar; görüntü buluta gitmez, uygulama onu kişi sayımındaki gibi yerel ağdan çeker.
 * Ayrıntı: docs/MQTT_SOZLESMESI.md, "Kamera analizi".
 */

export const STATE_KEYS = ['focused', 'distracted', 'sleepy'] as const;
export type StateKey = (typeof STATE_KEYS)[number];
export const STATE_LABEL: Record<StateKey, string> = { focused: 'Odaklanmış', distracted: 'Dikkati dağınık', sleepy: 'Uykulu' };
/** Görüntüdeki kişi köşeleriyle aynı renkler (programın çizimi: canli/aeroclass.py, RENK); her iki temada okunur. */
export const STATE_COLOR: Record<StateKey, string> = { focused: '#8EC5E8', distracted: '#E8B07E', sleepy: '#C6A6F0' };
const STATE_LOWER: Record<StateKey, string> = { focused: 'odaklanmış', distracted: 'dikkati dağınık', sleepy: 'uykulu' };

/** Paneldeki altı ifade; korkmuş, şaşkınla birlikte gösterilir (yüzde en çok karışan çift). */
export const EXPRESSION_KEYS = ['happy', 'neutral', 'surprised', 'sad', 'angry', 'disgusted'] as const;
export type ExpressionKey = (typeof EXPRESSION_KEYS)[number];
export const EXPRESSION_LABEL: Record<ExpressionKey, string> = {
  happy: 'Mutlu',
  neutral: 'Nötr',
  surprised: 'Şaşkın',
  sad: 'Üzgün',
  angry: 'Kızgın',
  disgusted: 'İğrenmiş',
};

/** Tek kişi ölçülürken "dikkati dağınık" kararının nedeni */
export const REASON_TEXT: Record<string, string> = {
  phone: 'telefon',
  looking_away: 'başka yöne bakıyor',
  movement: 'hareket örüntüsü',
  eyes: 'göz ve yüz ölçümleri',
};

/** Program iki saniyede bir yayın yapar; bu süreden eski özet gösterilmez. */
export const ANALYSIS_STALE_MS = 10_000;

const share = z.number().finite().min(0).max(1);
const count = z.number().int().min(0).max(500);
const shares = <K extends string>(keys: readonly K[]) =>
  z.object(Object.fromEntries(keys.map((k) => [k, share])) as Record<K, typeof share>);

export const analysisSchema = z.object({
  v: z.number().int().optional(),
  ts: z.number().finite().optional(),
  people: count,
  faces: count,
  measured: count,
  // Biçimi bozuk bir alan yalnızca kendisi yok sayılır; özetin geri kalanı geçerli kalır.
  states: shares(STATE_KEYS).optional().catch(undefined),
  expressions: shares(EXPRESSION_KEYS).optional().catch(undefined),
  fatigue: share.optional().catch(undefined),
  learning: z.object({ people: count, seconds: z.number().int().min(0).max(3600) }).optional().catch(undefined),
  lowLight: count.optional().catch(undefined),
  reason: z.string().max(32).optional().catch(undefined),
  fps: z.number().finite().min(0).max(240).optional().catch(undefined),
});

export type ClassAnalysis = z.infer<typeof analysisSchema> & { ts: number; receivedAt: number };

export const analysisStatusSchema = z.object({
  online: z.boolean(),
  fw: z.string().max(32).optional().catch(undefined),
  models: z
    .object({ people: z.string().max(64).optional(), expression: z.string().max(200).optional() })
    .optional()
    .catch(undefined),
  preview: z
    .object({
      url: z.string().max(200).regex(/^https?:\/\/[^\s/]+$/),
      token: z.string().min(8).max(128).regex(/^[\w-]+$/),
    })
    .optional()
    .catch(undefined),
});

export type AnalysisStatus = z.infer<typeof analysisStatusSchema> & { preview?: PreviewInfo; receivedAt: number };

function json(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    return undefined;
  }
}

export function parseAnalysis(raw: string, receivedAt = Date.now()): ClassAnalysis | null {
  const r = analysisSchema.safeParse(json(raw));
  if (!r.success) return null;
  return { ...r.data, ts: normalizeTimestamp(r.data.ts, receivedAt), receivedAt };
}

export function parseAnalysisStatus(raw: string, receivedAt = Date.now()): AnalysisStatus | null {
  const r = analysisStatusSchema.safeParse(json(raw));
  return r.success ? { ...r.data, receivedAt } : null;
}

/** Oranlar sözlüğünden en büyük olan; eşitlikte sözleşmedeki sıra. */
export function dominant<K extends string>(keys: readonly K[], v?: Record<K, number>): K | undefined {
  if (!v) return undefined;
  return keys.reduce<K | undefined>((best, k) => (best === undefined || v[k] > v[best] ? k : best), undefined);
}

const pct = (v: number) => `%${Math.round(100 * v)}`;

export interface AnalysisHeadline {
  /** "Sınıfın durumu" / "Kişinin durumu" */
  eyebrow: string;
  title: string;
  state?: StateKey;
  note: string;
}

/** Bilgisayardaki panelin "Sınıfın durumu" kartıyla aynı metinler (aeroclass-ml, canli/arayuz/panel.js). */
export function analysisHeadline(a: ClassAnalysis): AnalysisHeadline {
  const n = a.measured;
  const state = n ? dominant(STATE_KEYS, a.states) : undefined;
  const eyebrow = n === 1 ? 'Kişinin durumu' : 'Sınıfın durumu';
  const title = !n || !state ? (a.people ? 'Ölçülüyor' : 'Kimse görünmüyor') : n === 1 ? STATE_LABEL[state] : `${pct(a.states![state])} ${STATE_LOWER[state]}`;
  let note: string;
  if (n === 1 && state === 'distracted' && a.reason && REASON_TEXT[a.reason]) note = `Neden: ${REASON_TEXT[a.reason]}`;
  else if (a.lowLight)
    note = `${a.people === 1 ? 'Işık yetersiz' : `${a.lowLight} kişide ışık yetersiz`}: göz kırpmalar seçilemediği için uykululuk söylenmiyor.`;
  else if (a.learning)
    note =
      a.people === 1
        ? `Kişinin normali öğreniliyor: ${a.learning.seconds} sn. Uykululuk ondan sonra söylenir.`
        : `${a.learning.people} kişinin normali öğreniliyor; uykulukları sonra söylenir.`;
  else if (n) note = `Durumu ölçülen: ${n} / ${a.people} kişi`;
  else note = a.people ? 'Durum için yaklaşık 15 saniye yüz ölçümü gerekir.' : 'Kameranın önüne biri geçince ölçüm başlar.';
  return { eyebrow, title, state, note };
}

/**
 * - `live`: güncel özet var
 * - `offline`: program kapalı (düzgün kapandı ya da LWT) veya hiç açılmadı
 * - `waiting`: program açık, ilk özet bekleniyor
 * - `stale`: program açık görünüyor ama bir süredir özet gelmedi
 */
export type AnalysisView =
  | { state: 'live'; analysis: ClassAnalysis; reason?: undefined }
  | { state: 'simulation' | 'no-broker' | 'offline' | 'waiting' | 'stale'; reason: string; analysis?: undefined };

export interface AnalysisInput {
  source: SourceMode;
  connection: ConnectionState;
  status?: AnalysisStatus;
  analysis?: ClassAnalysis;
  now: number;
}

export function analysisView(i: AnalysisInput): AnalysisView {
  // Ortam simülasyondayken kamera gerçek olabilir (focusflow/cameraLink.ts); programdan haber yoksa ekran boş kalır.
  if (i.source === 'simulation' && !i.status && !i.analysis) {
    return { state: 'simulation', reason: 'Kamera programı bağlı değil. Ayarlar’da EMQX bilgilerini girin ve bilgisayarda programı başlatın; ortam simülasyonda kalabilir.' };
  }
  if (i.connection !== 'online') return { state: 'no-broker', reason: 'Broker bağlantısı bekleniyor.' };
  const a = i.analysis;
  const fresh = a && i.now - a.receivedAt <= ANALYSIS_STALE_MS;
  if (i.status?.online === false || (!i.status && !fresh)) {
    return {
      state: 'offline',
      reason: 'Analiz programı çalışmıyor. Sınıftaki bilgisayarda programı AeroClass bağlantısıyla (--aeroclass) başlatın.',
    };
  }
  if (!a) return { state: 'waiting', reason: 'Program açık; ilk özet birkaç saniye içinde gelir.' };
  if (!fresh) return { state: 'stale', reason: 'Bir süredir özet gelmedi; program takılmış ya da bilgisayarın interneti kopmuş olabilir.' };
  return { state: 'live', analysis: a };
}

/** Programın yerel ağdaki canlı görüntüsü (kişi sayım servisinin önizlemesiyle aynı yol). */
export function analysisPreview(i: Pick<AnalysisInput, 'source' | 'connection' | 'status'>): PreviewAvailability {
  if (i.source === 'simulation' && !i.status) return { kind: 'simulation', reason: 'Kamera programı bağlı değil.' };
  if (i.connection !== 'online') return { kind: 'no-broker', reason: 'Önce broker bağlantısı gerekli; görüntünün adresi bu bağlantıyla öğreniliyor.' };
  const s = i.status;
  if (!s?.online) return { kind: 'service-offline', reason: 'Analiz programı çalışmıyor. Sınıftaki bilgisayarda programı başlatın.' };
  if (!s.preview) {
    return { kind: 'unsupported', reason: 'Program canlı görüntü adresi bildirmiyor (--aeroclass-port 0 ile başlatılmış olabilir).' };
  }
  return { kind: 'ready', viewUrl: previewViewUrl(s.preview), host: previewHost(s.preview) };
}

/** Veri akışı ekranındaki kısa açıklama: "3 kişi · %67 odaklanmış" */
export function analysisFlowDetail(raw: string): string | undefined {
  const a = parseAnalysis(raw);
  if (!a) return undefined;
  const s = a.measured ? dominant(STATE_KEYS, a.states) : undefined;
  return [`${a.people} kişi`, s ? `${pct(a.states![s])} ${STATE_LOWER[s]}` : undefined].filter(Boolean).join(' · ');
}
