import { z } from 'zod';

import type { Severity } from './types';

/**
 * Kayıt servisinin (sınıf bilgisayarı, `vision/aeroclass_vision/recorder.py`) yayımladığı raporlar. Servis tüm
 * ölçümleri SQLite veritabanına yazar ve raporları orada hesaplar; uygulama yalnızca gösterir ve paylaşır.
 *
 * | Konu                              | İçerik                                     |
 * | --------------------------------- | ------------------------------------------ |
 * | `<önek>/<oda>/report/day`         | bugünün karnesi (5 dk'da bir güncellenir)  |
 * | `<önek>/<oda>/report/lessons`     | bugünün dersleri                           |
 * | `<önek>/<oda>/report/week`        | son 7 gün + doluluk çizelgesi              |
 * | `<önek>/<oda>/status/recorder`    | servis durumu (LWT ile çevrimdışı)         |
 *
 * Tümü retained'dır: uygulama bağlanır bağlanmaz son raporları alır. Zamanlar epoch ms.
 */

export type ReportKind = 'day' | 'lessons' | 'week';
/** Kayıt servisinin konuları: üç rapor ve servis durumu */
export type RecorderRoute = ReportKind | 'status';

const n = z.number().finite();
const optNum = n
  .nullish()
  .transform((v) => v ?? undefined)
  .optional();
const str = (max = 64) => z.string().max(max);

const gradeSchema = z.object({ letter: str(2), label: str(32) }).catch({ letter: '—', label: 'Veri yok' });

const statsSchema = z.object({ avg: n, min: n, max: n, in_range_pct: optNum });

const summaryShape = {
  minutes: n.int().min(0),
  metrics: z.record(z.string(), statsSchema).catch({}),
  occupancy: z.object({ avg: n, max: n, max_t: n, minutes: n }).nullish().catch(undefined).transform((v) => v ?? undefined),
  ventilation: z.object({ openings: n, open_minutes: n }).optional().catch(undefined),
  energy: z
    .object({ hvac_minutes: n, hvac_waste_minutes: n, empty_lights_minutes: n, kwh: n })
    .optional()
    .catch(undefined),
  score: optNum,
  grade: gradeSchema.optional(),
};

const violationSchema = z.object({
  metric: str(16),
  label: str(),
  unit: str(8),
  start: n,
  end: n,
  minutes: n,
  peak: n,
  peak_t: n,
  severity: z.enum(['good', 'warning', 'serious', 'critical']).catch('serious'),
});

const lessonSchema = z.object({
  ...summaryShape,
  start: n,
  end: n,
  duration_min: n,
  violations: z.array(violationSchema).max(100).catch([]),
  highlights: z.array(str(300)).max(20).catch([]),
  ongoing: z.boolean().optional(),
});

const lessonBriefSchema = z.object({
  start: n,
  end: n,
  duration_min: n,
  score: optNum,
  grade: gradeSchema.optional(),
  occupancy: summaryShape.occupancy,
});

export const dayReportSchema = z.object({
  v: n.optional(),
  generated: n,
  date: str(10),
  day_start: n,
  ...summaryShape,
  metrics: summaryShape.metrics.optional(),
  lessons: z.array(lessonBriefSchema).max(30).catch([]).optional(),
  violations: z.array(violationSchema).max(200).catch([]).optional(),
  highlights: z.array(str(300)).max(20).catch([]).optional(),
});

export const lessonsReportSchema = z.object({
  v: n.optional(),
  generated: n,
  date: str(10),
  lessons: z.array(lessonSchema).max(30),
});

const weekDaySchema = z.object({
  date: str(10),
  minutes: n,
  score: optNum,
  grade: gradeSchema.optional(),
  co2_in_range_pct: optNum,
  lessons: optNum,
  kwh: optNum,
  people_max: optNum,
});

export const weekReportSchema = z.object({
  v: n.optional(),
  generated: n,
  days: z.array(weekDaySchema).max(31),
  schedule: z
    .object({
      weekdays: z.array(str(8)).max(7),
      hours: z.array(n).max(24),
      grid: z.array(z.array(n.nullable()).max(24)).max(7),
      busiest: z.object({ weekday: str(8), hour: n, avg: n }).nullish().transform((v) => v ?? undefined),
    })
    .optional()
    .catch(undefined),
});

export const recorderStatusSchema = z.object({
  online: z.boolean(),
  fw: str(32).optional(),
  minutes: optNum,
  since: optNum,
  generated: optNum,
});

export type DayReport = z.infer<typeof dayReportSchema>;
export type LessonsReport = z.infer<typeof lessonsReportSchema>;
export type LessonReport = z.infer<typeof lessonSchema>;
export type WeekReport = z.infer<typeof weekReportSchema>;
export type Violation = z.infer<typeof violationSchema>;
export type RecorderStatus = z.infer<typeof recorderStatusSchema> & { receivedAt: number };

export interface Reports {
  day?: DayReport;
  lessons?: LessonsReport;
  week?: WeekReport;
  recorder?: RecorderStatus;
  /** Simülasyonun örnek raporları (gerçek ölçüm değil) */
  sample?: boolean;
}

function json(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    return undefined;
  }
}

const SCHEMA = { day: dayReportSchema, lessons: lessonsReportSchema, week: weekReportSchema } as const;

export function parseReport<K extends ReportKind>(kind: K, raw: string): z.infer<(typeof SCHEMA)[K]> | null {
  const r = SCHEMA[kind].safeParse(json(raw));
  return r.success ? (r.data as z.infer<(typeof SCHEMA)[K]>) : null;
}

export function parseRecorderStatus(raw: string, receivedAt: number): RecorderStatus | null {
  const r = recorderStatusSchema.safeParse(json(raw));
  return r.success ? { ...r.data, receivedAt } : null;
}

// ---- Okunur metin (paylaşma) ----

const pad = (v: number) => String(v).padStart(2, '0');
export const hm = (t: number) => {
  const d = new Date(t);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
};
export const dateText = (iso: string) => {
  const [y, m, d] = iso.split('-');
  return `${d}.${m}.${y}`;
};
const num = (v: number, d = 0) => v.toLocaleString('tr-TR', { maximumFractionDigits: d, minimumFractionDigits: d });

const METRIC_TEXT: Record<string, { label: string; unit: string; d: number }> = {
  co2: { label: 'CO₂', unit: 'ppm', d: 0 },
  temp: { label: 'Sıcaklık', unit: '°C', d: 1 },
  hum: { label: 'Nem', unit: '%', d: 0 },
  noise: { label: 'Gürültü', unit: 'dB', d: 0 },
  lux: { label: 'Işık', unit: 'lx', d: 0 },
};

/** Ölçüm satırları: "CO₂: ort. 812, en yüksek 1.240 ppm · uygun süre %86" */
export function metricLines(metrics: Record<string, z.infer<typeof statsSchema>> | undefined): string[] {
  if (!metrics) return [];
  return Object.entries(METRIC_TEXT).flatMap(([k, m]) => {
    const s = metrics[k];
    if (!s) return [];
    const range = s.in_range_pct !== undefined ? ` · uygun süre %${num(s.in_range_pct)}` : '';
    return [`${m.label}: ort. ${num(s.avg, m.d)}, en düşük ${num(s.min, m.d)}, en yüksek ${num(s.max, m.d)} ${m.unit}${range}`];
  });
}

export const violationLine = (v: Violation) => `${hm(v.start)}–${hm(v.end)} ${v.label}: ${num(v.minutes)} dk (en kötü ${num(v.peak)} ${v.unit})`;

/** Dersin raporu, mesajla paylaşılacak düz metin */
export function lessonReportText(l: LessonReport, room: string, date: string): string {
  const out = [
    `AeroClass ders raporu · ${room}`,
    `${dateText(date)} ${hm(l.start)}–${hm(l.end)} (${num(l.duration_min)} dk)${l.ongoing ? ' · sürüyor' : ''}`,
    `Ortam notu: ${l.grade?.letter ?? '—'} (${l.grade?.label ?? 'veri yok'}${l.score !== undefined ? `, skor ${num(l.score)}` : ''})`,
    '',
    ...l.highlights.map((h) => `• ${h}`),
    '',
    ...metricLines(l.metrics),
  ];
  if (l.violations.length) out.push('', 'Sınır aşımları:', ...l.violations.map(violationLine));
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

/** Günlük karne, düz metin */
export function dayReportText(d: DayReport, room: string): string {
  const out = [
    `AeroClass günlük karne · ${room}`,
    `${dateText(d.date)} · kayıtlı süre ${num(d.minutes)} dk`,
    `Ortam notu: ${d.grade?.letter ?? '—'} (${d.grade?.label ?? 'veri yok'}${d.score !== undefined ? `, skor ${num(d.score)}` : ''})`,
    '',
    ...(d.highlights ?? []).map((h) => `• ${h}`),
    '',
    ...metricLines(d.metrics),
  ];
  if (d.lessons?.length) {
    out.push('', 'Dersler:', ...d.lessons.map((l) => `${hm(l.start)}–${hm(l.end)} ${num(l.duration_min)} dk · not ${l.grade?.letter ?? '—'}`));
  }
  if (d.violations?.length) out.push('', 'Sınır aşımları:', ...d.violations.map(violationLine));
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

/** Kayıt servisi durumu: "Çalışıyor · 1.234 dk kayıtlı" */
export function recorderText(s: RecorderStatus | undefined, now: number): { ok: boolean; text: string } {
  if (!s) return { ok: false, text: 'Kayıt servisinden haber yok. Sınıf bilgisayarındaki servis (kamera servisiyle birlikte) çalışmalı.' };
  if (!s.online) return { ok: false, text: 'Kayıt servisi kapalı. Son raporlar gösteriliyor.' };
  const days = s.since !== undefined ? Math.max(1, Math.round((now - s.since) / 86_400_000)) : undefined;
  return {
    ok: true,
    text: `Çalışıyor · ${num(s.minutes ?? 0)} dakika kayıtlı${days ? ` (${num(days)} günlük)` : ''}`,
  };
}

// ---- Örnek raporu bugüne kaydırma (simülasyon) ----

const DAY_MS = 86_400_000;
const TIME_KEYS = new Set(['generated', 'day_start', 'start', 'end', 'max_t', 'peak_t', 'since']);

const shiftDate = (iso: string, days: number) => {
  const [y, m, d] = iso.split('-').map(Number);
  const t = new Date(Date.UTC(y!, m! - 1, d! + days));
  return t.toISOString().slice(0, 10);
};

/** Rapordaki zamanları `ms`, tarihleri `days` gün kaydırır (`ms` verilmezse tam gün). */
export function shiftReportDays(value: unknown, days: number, ms = days * DAY_MS): unknown {
  if (Array.isArray(value)) return value.map((v) => shiftReportDays(v, days, ms));
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(
    Object.entries(value).map(([k, v]) => {
      if (TIME_KEYS.has(k) && typeof v === 'number') return [k, v + ms];
      if (k === 'date' && typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v)) return [k, shiftDate(v, days)];
      return [k, shiftReportDays(v, days, ms)];
    }),
  );
}

/**
 * Örnek raporları bugüne yaklaştırır ve doğrular. Haftanın günleri bozulmasın diye tam hafta kaydırılır (örnek
 * Cuma ise bugün ya da önceki en yakın Cuma'ya). Saatler yerel saate göre korunur (09:00 dersi her saat
 * diliminde 09:00 görünür).
 */
export function shiftedReports(sample: Record<'day' | 'lessons' | 'week' | 'recorder', unknown>, now: number): Reports {
  const day = sample.day as { day_start?: number } | undefined;
  const today = new Date(now);
  today.setHours(0, 0, 0, 0);
  const raw = day?.day_start ? today.getTime() - day.day_start : 0;
  const rawDays = Math.round(raw / DAY_MS);
  const days = Math.floor(rawDays / 7) * 7;
  const ms = raw - (rawDays - days) * DAY_MS;
  const s = (v: unknown) => JSON.stringify(shiftReportDays(v, days, ms));
  return {
    day: parseReport('day', s(sample.day)) ?? undefined,
    lessons: parseReport('lessons', s(sample.lessons)) ?? undefined,
    week: parseReport('week', s(sample.week)) ?? undefined,
    recorder: parseRecorderStatus(s(sample.recorder), now) ?? undefined,
  };
}

// ---- Ekran yardımcıları (mobil ve web aynı) ----

/** Harf notunun rengi: A/B iyi, C uyarı, D ciddi, F kritik */
export function gradeSeverity(letter: string | undefined): Severity | undefined {
  if (letter === 'A' || letter === 'B') return 'good';
  if (letter === 'C') return 'warning';
  if (letter === 'D') return 'serious';
  if (letter === 'F') return 'critical';
  return undefined;
}

const WEEKDAY_SHORT = ['Paz', 'Pzt', 'Sal', 'Çar', 'Per', 'Cum', 'Cmt'];

/** "2026-12-11" → "Cum 11.12" */
export function shortDay(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  const wd = new Date(y!, m! - 1, d!).getDay();
  return `${WEEKDAY_SHORT[wd]} ${String(d).padStart(2, '0')}.${String(m).padStart(2, '0')}`;
}

/** Ders listesi satırı: "09:00–09:50 · 50 dk · en çok 27 kişi" */
export function lessonSummary(l: { start: number; end: number; duration_min: number; occupancy?: { max: number } }): string {
  const people = l.occupancy ? ` · en çok ${num(l.occupancy.max)} kişi` : '';
  return `${hm(l.start)}–${hm(l.end)} · ${num(l.duration_min)} dk${people}`;
}

/** Doluluk çizelgesi hücresinin yoğunluğu (0–1); veri yoksa undefined */
export function heatLevel(v: number | null | undefined, max: number): number | undefined {
  if (v === null || v === undefined) return undefined;
  return max > 0 ? Math.max(0, Math.min(1, v / max)) : 0;
}

export const reportNumber = num;

const WEEKDAY_LONG = ['Pazar', 'Pazartesi', 'Salı', 'Çarşamba', 'Perşembe', 'Cuma', 'Cumartesi'];
const MONTHS = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'];

/** "2026-12-11" → "Cuma, 11 Aralık 2026" */
export function longDate(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  const wd = new Date(y!, m! - 1, d!).getDay();
  return `${WEEKDAY_LONG[wd]}, ${d} ${MONTHS[m! - 1]} ${y}`;
}

/** Günün skoru, haftalık rapordaki bir önceki kayıtlı güne göre kaç puan değişti */
export function scoreChange(week: WeekReport | undefined, date: string, score: number | undefined): number | undefined {
  if (!week || score === undefined) return undefined;
  const prev = [...week.days].filter((d) => d.date < date && d.minutes > 0 && d.score !== undefined).sort((a, b) => (a.date < b.date ? 1 : -1))[0];
  return prev ? Math.round(score - prev.score!) : undefined;
}

/** İhlal türü: zaman çizelgesindeki rengi belirler */
export type ViolationKind = 'co2' | 'noise' | 'other';
export const violationKind = (metric: string): ViolationKind => (metric === 'co2' ? 'co2' : metric === 'noise' ? 'noise' : 'other');

export interface TimelineSpan {
  /** Çizelgedeki yeri, % (0–100) */
  left: number;
  width: number;
}

export interface DayTimeline {
  startHour: number;
  endHour: number;
  hours: number[];
  lessons: (TimelineSpan & { start: number; end: number; letter?: string; ongoing?: boolean })[];
  marks: (TimelineSpan & { kind: ViolationKind; label: string; start: number; end: number })[];
}

/**
 * "Günün akışı" çizelgesi: dersler ve eşik ihlalleri saat ekseninde. Eksen en az 08:00–17:00'dir, daha erken ya
 * da geç kayıt varsa genişler.
 */
export function dayTimeline(day: DayReport | undefined, lessons: LessonsReport | undefined): DayTimeline | undefined {
  if (!day) return undefined;
  const lessonList = lessons && lessons.date === day.date ? lessons.lessons : (day.lessons ?? []);
  const violations = day.violations ?? [];
  if (!lessonList.length && !violations.length) return undefined;
  const base = new Date(day.day_start);
  base.setHours(0, 0, 0, 0);
  const t0 = base.getTime();
  const hourOf = (t: number) => (t - t0) / 3_600_000;
  const all = [...lessonList, ...violations];
  const startHour = Math.min(8, Math.floor(Math.min(...all.map((x) => hourOf(x.start)))));
  const endHour = Math.max(17, Math.ceil(Math.max(...all.map((x) => hourOf(x.end)))));
  const span = Math.max(1, endHour - startHour);
  const pos = (s: number, e: number): TimelineSpan => {
    const left = ((hourOf(s) - startHour) / span) * 100;
    const width = Math.max(0.6, ((e - s) / 3_600_000 / span) * 100);
    return { left: Math.max(0, Math.min(100, left)), width: Math.min(width, 100 - Math.max(0, left)) };
  };
  return {
    startHour,
    endHour,
    hours: Array.from({ length: span + 1 }, (_, i) => startHour + i),
    lessons: lessonList.map((l) => ({ ...pos(l.start, l.end), start: l.start, end: l.end, letter: l.grade?.letter, ongoing: 'ongoing' in l ? (l.ongoing as boolean | undefined) : undefined })),
    marks: violations.map((v) => ({ ...pos(v.start, v.end), kind: violationKind(v.metric), label: v.label, start: v.start, end: v.end })),
  };
}

/** Doluluk çizelgesi hücresinin basamağı (0–5, 6 tonluk renk ölçeği için); veri yoksa undefined */
export function heatStep(v: number | null | undefined, max: number, steps = 6): number | undefined {
  const lv = heatLevel(v, max);
  if (lv === undefined) return undefined;
  if (lv <= 0) return 0;
  return Math.max(1, Math.min(steps - 1, Math.ceil(lv * (steps - 1))));
}

/** Notun eşiği: A için en az 85 (kayıt servisindeki `grade` ile aynı) */
export const GRADE_A_MIN = 85;

const escapeHtml = (s: string) => s.replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[ch]!);

/**
 * Rapor metnini (karne / ders raporu) yazdırılabilir, PDF'e uygun bir sayfaya çevirir. Web'de yazdırma penceresi,
 * mobilde PDF dosyası bu sayfadan üretilir; iki platformda da aynı görünür.
 * İlk satır başlık, ikinci satır alt başlık olur; "Ad: değer" satırları tabloya, "•" satırları maddeye,
 * ":" ile biten satırlar bölüm başlığına dönüşür.
 */
export function reportHtml(text: string, generatedAt: Date): string {
  const [title = 'AeroClass raporu', subtitle = '', ...rest] = text.split('\n');
  const parts: string[] = [];
  let list: string[] = [];
  let rows: string[] = [];
  const flush = () => {
    if (list.length) parts.push(`<ul>${list.join('')}</ul>`);
    if (rows.length) parts.push(`<table>${rows.join('')}</table>`);
    list = [];
    rows = [];
  };
  for (const raw of rest) {
    const line = raw.trim();
    if (!line) {
      flush();
      continue;
    }
    if (line.startsWith('• ')) {
      if (rows.length) flush();
      list.push(`<li>${escapeHtml(line.slice(2))}</li>`);
      continue;
    }
    if (line.endsWith(':')) {
      flush();
      parts.push(`<h2>${escapeHtml(line.slice(0, -1))}</h2>`);
      continue;
    }
    const kv = /^([^:]{2,28}): (.+)$/.exec(line);
    if (kv) {
      if (list.length) flush();
      rows.push(`<tr><th>${escapeHtml(kv[1]!)}</th><td>${escapeHtml(kv[2]!)}</td></tr>`);
      continue;
    }
    if (list.length) flush();
    rows.push(`<tr><td colspan="2">${escapeHtml(line)}</td></tr>`);
  }
  flush();
  const stamp = `${pad(generatedAt.getDate())}.${pad(generatedAt.getMonth() + 1)}.${generatedAt.getFullYear()} ${pad(generatedAt.getHours())}:${pad(generatedAt.getMinutes())}`;
  return (
    '<!doctype html><html lang="tr"><head><meta charset="utf-8">' +
    '<meta name="viewport" content="width=device-width, initial-scale=1">' +
    `<title>${escapeHtml(title)}</title><style>` +
    '@page{margin:18mm 16mm}@media screen{body{margin:32px auto;max-width:760px;padding:0 24px}}' +
    'body{font:13px/1.55 -apple-system,"Segoe UI",Roboto,system-ui,sans-serif;color:#17211c;margin:0}' +
    '.brand{display:flex;align-items:center;gap:8px;font-size:11px;letter-spacing:.08em;text-transform:uppercase;color:#1d6796;font-weight:700}' +
    '.brand i{width:8px;height:8px;border-radius:4px;background:#1f7a4d;display:inline-block}' +
    'h1{font-size:22px;line-height:1.25;margin:10px 0 2px}' +
    '.sub{color:#4a5c54;margin:0 0 18px}' +
    'h2{font-size:14px;margin:20px 0 6px;padding-bottom:4px;border-bottom:1px solid #d9e1dc}' +
    'ul{margin:6px 0 12px;padding-left:18px}li{margin:3px 0}' +
    'table{width:100%;border-collapse:collapse;margin:6px 0 12px}' +
    'th,td{text-align:left;vertical-align:top;padding:6px 8px;border-bottom:1px solid #e6ece8}' +
    'th{width:32%;color:#4a5c54;font-weight:600}' +
    'tr:first-child th,tr:first-child td{border-top:1px solid #e6ece8}' +
    'footer{margin-top:28px;padding-top:8px;border-top:1px solid #d9e1dc;color:#66776f;font-size:11px}' +
    '</style></head><body>' +
    '<div class="brand"><i></i>AeroClass · sınıf ortam izleme</div>' +
    `<h1>${escapeHtml(title)}</h1>` +
    (subtitle ? `<p class="sub">${escapeHtml(subtitle)}</p>` : '') +
    parts.join('') +
    `<footer>Oluşturuldu: ${stamp} · Veriler sınıftaki ESP32 düğümlerinden ve kamera sayımından; görüntü kaydedilmez.</footer>` +
    '</body></html>'
  );
}
