import { z } from 'zod';

import { normalizeTimestamp } from './schema';
import type { ConnectionState, Severity, SourceMode } from './types';

/**
 * Sınıf durumu modelleri: Makine Öğrenmesi projesinde Hüseyin'in bölümü (aeroclass-ml deposu, `sinif_durumu/`).
 *
 * Sınıftaki bilgisayar sensör düğümlerinin son 70 dakikasını, kameranın saydığı kişiyi ve dış havayı üç modele verir:
 * klima açık mı (Extra Trees), sıcaklık sensörü sağlam mı (One-Class SVM), sınıf genel olarak ne durumda (K-means).
 * Uygulamanın menfez sıcaklığından hesapladığı klima durumundan bağımsızdır. Ayrıntı: docs/MQTT_SOZLESMESI.md, "Sınıf durumu".
 */

/** Servis 30 saniyede bir yayın yapar; bu süreden eski sonuç gösterilmez. */
export const ROOM_STATE_STALE_MS = 3 * 60_000;

export const ROOM_LABEL: Record<string, string> = {
  full_warming: 'Dolu, hızla ısınan',
  full_mild: 'Dolu, ılık gün',
  full_cool: 'Dolu, serin gün',
  empty_mild: 'Boş, ılık gün',
  empty_cool: 'Boş, serin gün',
  empty_cold: 'Boş ve soğuk',
  empty_cooling: 'Boş, soğuyan kış günü',
};
const FAULT_TEXT: Record<string, string> = {
  jump: 'Ani sıçrama',
  stuck: '1 saattir aynı değer',
  mismatch: 'Diğer sensörlerle uyumsuz',
};
const MISSING_TEXT: Record<string, string> = {
  temp: 'Sol düğümün sıcaklığı',
  hum: 'nem',
  backup: 'Orta ya da Sağ düğümün sıcaklığı',
  people: 'kişi sayısı',
  weather: 'dış hava',
};

const num = z.number().finite();
export const roomStateSchema = z.object({
  v: z.number().int().optional(),
  ts: num.optional(),
  ready: z.boolean(),
  missing: z.array(z.string().max(16)).max(8).optional().catch(undefined),
  steps: z.object({ have: num.int().min(0), need: num.int().min(1) }).optional().catch(undefined),
  at: num.optional().catch(undefined),
  inHours: z.boolean().optional().catch(undefined),
  people: num.int().min(0).max(500).optional().catch(undefined),
  temp: num.min(-40).max(85).optional().catch(undefined),
  hum: num.min(0).max(100).optional().catch(undefined),
  outTemp: num.min(-60).max(60).optional().catch(undefined),
  sensor: z.object({ ok: z.boolean(), fault: z.string().max(16).optional() }).optional().catch(undefined),
  ac: z.object({ state: z.enum(['on', 'off', 'uncertain']), p: num.min(0).max(1) }).optional().catch(undefined),
  room: z.string().max(24).optional().catch(undefined),
  // Sunum senaryosu: ortam ölçülmedi, bilgisayardaki panelde açık olan senaryodan geldi. `live`: kişi sayısı canlı kameradan.
  // Bozuksa mesaj bütünüyle atılır; senaryo hiçbir zaman ölçüm gibi gösterilmez.
  scenario: z.object({ name: z.string().max(80), time: z.string().max(8), live: z.boolean().optional() }).optional(),
  co2: num.min(0).max(20000).optional().catch(undefined),
  sensorPeople: num.int().min(0).max(500).optional().catch(undefined),
  extra: z.array(z.tuple([z.string().max(40), z.string().max(120)])).max(6).optional().catch(undefined),
});

export type RoomState = z.infer<typeof roomStateSchema> & { ts: number; receivedAt: number };
export interface RoomStateStatus {
  online: boolean;
  receivedAt: number;
}

function json(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    return undefined;
  }
}

export function parseRoomState(raw: string, receivedAt = Date.now()): RoomState | null {
  const r = roomStateSchema.safeParse(json(raw));
  // Hazır olduğunu söyleyen ama sensör kararı taşımayan mesaj anlamsızdır.
  if (!r.success || (r.data.ready && !r.data.sensor && !r.data.scenario)) return null;
  return { ...r.data, ts: normalizeTimestamp(r.data.ts, receivedAt), receivedAt };
}

export function parseRoomStateStatus(raw: string, receivedAt = Date.now()): RoomStateStatus | null {
  const r = z.object({ online: z.boolean() }).safeParse(json(raw));
  return r.success ? { online: r.data.online, receivedAt } : null;
}

export interface RoomRow {
  key: string;
  icon: string;
  label: string;
  value: string;
  detail?: string;
  severity?: Severity;
}

/** Modelin verdiği olasılık kesinlik değildir; %100 yazılmaz. */
const pct = (v: number) => (v > 0.99 ? '%99 üstü' : `%${Math.round(100 * v)}`);

/** Sonucun üç satırı. Sıcaklık sensörü arızalıysa diğer iki model o ölçüme dayandığı için sonuç vermez. */
export function roomRows(s: RoomState): RoomRow[] {
  if (s.scenario) return scenarioRows(s);
  return modelRows(s);
}

/** Senaryoda yalnızca çalışan modellerin satırı gösterilir: senaryoda her ölçüm bulunmayabilir. */
function scenarioRows(s: RoomState): RoomRow[] {
  const broken = s.sensor?.ok === false;
  const rows = modelRows(broken ? s : { ...s, sensor: { ok: true } }).filter((r) =>
    r.key === 'sensor' ? !!s.sensor : r.key === 'ac' ? broken || !!s.ac : broken || !!s.room,
  );
  if (s.sensorPeople !== undefined) rows.push({ key: 'people', icon: 'account-group-outline', label: 'Sensörlere göre kişi sayısı', value: `${s.sensorPeople} kişi` });
  (s.extra ?? []).forEach(([label, value], i) => rows.push({ key: `extra-${i}`, icon: 'chart-line', label: label.charAt(0).toLocaleUpperCase('tr-TR') + label.slice(1), value }));
  return rows;
}

function modelRows(s: RoomState): RoomRow[] {
  const broken = !s.sensor?.ok;
  const none = { value: 'Söylenemez', detail: 'Sıcaklık sensörü arızalı' };
  const ac = s.ac;
  return [
    {
      key: 'ac',
      icon: 'air-conditioner',
      label: 'Klima',
      ...(broken || !ac
        ? none
        : ac.state === 'uncertain'
          ? { value: 'Kararsız', detail: `Açık olma olasılığı ${pct(ac.p)}` }
          : ac.state === 'on'
            ? { value: 'Açık', detail: `${pct(ac.p)} olasılıkla` }
            : { value: 'Kapalı', detail: `${pct(1 - ac.p)} olasılıkla` }),
    },
    {
      key: 'sensor',
      icon: 'thermometer-check',
      label: 'Sıcaklık sensörü',
      ...(broken
        ? { value: 'Arızalı', detail: FAULT_TEXT[s.sensor?.fault ?? ''] ?? 'Olağan dışı ölçüm', severity: 'serious' as const }
        : { value: 'Sağlam', severity: 'good' as const }),
    },
    { key: 'room', icon: 'home-thermometer-outline', label: 'Genel durum', ...(broken || !s.room ? none : { value: ROOM_LABEL[s.room] ?? 'Bilinmeyen durum' }) },
  ];
}

/** Sonuç henüz yokken ne beklendiği */
export function roomMissingText(s: RoomState): string {
  if (s.scenario) return `Senaryo: ${s.scenario.name}, saat ${s.scenario.time}. Modeller karar için önce senaryonun ilk 1 saatini bekliyor.`;
  const miss = (s.missing ?? []).map((m) => MISSING_TEXT[m] ?? m);
  const steps = s.steps && s.steps.have > 0 && s.steps.have < s.steps.need ? ` Toplanan: ${s.steps.have * 10} / ${s.steps.need * 10} dakika.` : '';
  return `Modeller son 70 dakikanın ölçümünü ister.${miss.length ? ` Eksik: ${miss.join(', ')}.` : ''}${steps}`;
}

export type RoomStateView = { state: 'live'; room: RoomState } | { state: 'hidden' } | { state: 'collecting' | 'offline' | 'waiting' | 'stale'; reason: string };

export function roomStateView(i: { source: SourceMode; connection: ConnectionState; status?: RoomStateStatus; room?: RoomState; now: number }): RoomStateView {
  // Servis bu broker'a hiç bağlanmadıysa kart hiç görünmez. Simülasyonda sonucu uygulamanın kendisi üretir (focusflow/connect.ts).
  if (i.connection !== 'online' || (!i.status && !i.room)) return { state: 'hidden' };
  if (i.status?.online === false) return { state: 'offline', reason: 'Makine öğrenmesi programı kapalı. Sınıftaki bilgisayarda başlatılınca sonuçlar gelir.' };
  if (!i.room) return { state: 'waiting', reason: 'Program açık; ilk sonuç birazdan gelir.' };
  if (i.now - i.room.receivedAt > ROOM_STATE_STALE_MS) return { state: 'stale', reason: 'Bir süredir sonuç gelmedi; bilgisayarın interneti kopmuş olabilir.' };
  if (!i.room.ready) return { state: 'collecting', reason: roomMissingText(i.room) };
  return { state: 'live', room: i.room };
}

/** Senaryonun tek satırlık özeti: "Klima açık · Sensör sağlam · Dolu, ılık gün" */
export function scenarioLine(s: RoomState): string {
  const low = (v: string) => v.charAt(0).toLocaleLowerCase('tr-TR') + v.slice(1);
  if (s.sensor?.ok === false) return `Sıcaklık sensörü arızalı: ${low(FAULT_TEXT[s.sensor.fault ?? ''] ?? 'Olağan dışı ölçüm')}`;
  const parts = roomRows(s).map((r) => (r.key === 'ac' ? `Klima ${low(r.value)}` : r.key === 'sensor' ? `Sensör ${low(r.value)}` : r.key === 'people' ? `Sensörlere göre ${r.value}` : r.key === 'room' ? r.value : `${r.label}: ${r.value}`));
  return parts.join(' · ');
}

/** Veri akışı ekranındaki kısa açıklama: "Klima açık · Sensör sağlam · Dolu, serin gün" */
export function roomFlowDetail(raw: string): string | undefined {
  const s = parseRoomState(raw);
  if (!s) return undefined;
  if (!s.ready) return 'Yeterli ölçüm bekleniyor';
  if (s.scenario) return `Senaryo ${s.scenario.time} · ${scenarioLine(s)}`;
  if (!s.sensor?.ok) return 'Sıcaklık sensörü arızalı';
  const [ac, , room] = roomRows(s);
  return `Klima ${ac!.value.toLocaleLowerCase('tr-TR')} · ${room!.value}`;
}
