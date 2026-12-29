import { scoreBreakdown, scoreLabel, type Advice, type Evaluation } from '@/domain/evaluate';
import type { Insight } from '@/domain/insights';
import { severityRank } from '@/domain/metrics';
import type { Severity, Thresholds } from '@/domain/types';
import type { LiveState, Point } from '@/store/live';

import { focusTrend, USUAL_DROP, type FocusSample } from './focus';
import real from './model.json';
import sim from './sim-model.json';
import { predictTemp } from './temp';

/**
 * FocusFlow (Makine Öğrenmesi projesi): panelin canlı ölçümlerinden LSTM ile CO₂ tahmini, öneri ve ders kalitesi.
 * Simülasyonda `sim-model.json` (gerçek dersliklerle eğitilip simülasyon verisiyle uyarlanan LSTM,
 * `focusflow/kod/31_panel_modeli.py`), canlı modda `model.json` (yalnızca gerçek derslikler) kullanılır.
 */
type Weights = Record<'l.weight_ih_l0' | 'l.weight_hh_l0' | 'c.weight', number[][]> & Record<'l.bias_ih_l0' | 'l.bias_hh_l0' | 'c.bias' | 'mu' | 'sd' | 'ysd', number[]>;
interface Room {
  /** Kişi başına CO₂ üretimi (ppm/dk) */
  kisi: number;
  /** Pencereler kapalıyken ve pencere başına saatlik hava değişimi */
  a0: number;
  pencere: number;
}
const MIN = 60_000;
/** Simülasyon motoru zamanı 20 kat hızlı akıtır: 20 dakika sonrası ekranda 1 dakika sonradır. */
export const SIM_SPEED = 20;
/** Önerilebilecek ara süreleri. En kısası okuldaki teneffüs kadardır; hangisinin yeteceğini havanın düzelme süresi belirler. */
const BREAKS = [10, 15, 20];
export const BREAK_MIN = BREAKS[0]!;
/** Hava, sınırın bu kadar altına inince "temizlendi" sayılır (AeroClass'ın dikkat eşiği: 800 ppm) */
const CLEAN = 200;
/** Sonraki ders hesabı: teneffüs ve ders süresi */
const NEXT = { rest: 10, lesson: 40 };
/** Ara, geçen sürenin üçte birini aşmasın: bundan önce ara önerilmez. */
export const LESSON_MIN = 2 * BREAK_MIN;
/** Teneffüste sınıfta kalan kişi (simülasyondaki değer) */
const BREAK_PEOPLE = 7;
/** Dinlenmiş sınıfın odağı en az bu sayılır. Kameradan odak gelmiyorsa ders bu puanla başlar, `USUAL_DROP` hızıyla düşer. */
const FOCUS = 75;
/** Pencere açık kalsın diye bu sıcaklığa kadar serinliğe izin verilir (DSÖ'nün konut alt sınırı: 18 °C) */
const COOL_OK = 18;
/** 10 dakikalık ara, odak kaybının %74'ünü geri getirir (Sharpe 2025; `focusflow/kod/29_kalite_oneri.py` ile aynı) */
const RECOVERY = 0.74;
/** Aradan sonra sınıfın toplanıp derse dönmesi, dakika (varsayım; ortalama bir sınıfta en iyi düzen böylece 40 dakikalık ders çıkıyor) */
const SETTLE = 5;
/** Ara zamanı en çok bu kadar ders dakikası sonrası için aranır */
const AHEAD = 90;
/** Odak bu kadar ders dakikası ölçülmeden ara zamanı söylenmez; iç hesap `FOCUS_MIN` dakikada başlar */
const FOCUS_WAIT = 20;
const FOCUS_MIN = 8;
/** Havanın sınırı aşacağı an araya bundan yakınsa ara öne alınır; pencere ikinci kez açtırılmaz */
const MERGE = 10;
const H = 32;
const sig = (x: number) => 1 / (1 + Math.exp(-x));
const n0 = (v: number) => Math.round(v).toLocaleString('tr-TR');
const n1 = (v: number) => v.toLocaleString('tr-TR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const ppm = (v: number) => n0(Math.round(v / 10) * 10);

function lstm(m: Weights, rows: number[][]): number[] {
  let h = new Array<number>(H).fill(0);
  const c = new Array<number>(H).fill(0);
  for (const row of rows) {
    const x = row.map((v, i) => (v - m.mu[i]!) / m.sd[i]!);
    const z = Array.from({ length: 4 * H }, (_, r) => {
      let t = m['l.bias_ih_l0'][r]! + m['l.bias_hh_l0'][r]!;
      for (let i = 0; i < x.length; i++) t += m['l.weight_ih_l0'][r]![i]! * x[i]!;
      for (let i = 0; i < H; i++) t += m['l.weight_hh_l0'][r]![i]! * h[i]!;
      return t;
    });
    h = h.map((_, i) => {
      c[i] = sig(z[H + i]!) * c[i]! + sig(z[i]!) * Math.tanh(z[2 * H + i]!);
      return sig(z[3 * H + i]!) * Math.tanh(c[i]!);
    });
  }
  return m['c.weight'].map((w, k) => (w.reduce((t, v, i) => t + v * h[i]!, 0) + m['c.bias'][k]!) * m.ysd[k]!);
}

/** `rows`: 5 dakika arayla 6 satır. Dönen: 5, 10 ve 20 dakika sonraki CO₂ (ppm). */
export function predict(rows: number[][], simulated: boolean): [number, number, number] {
  const models = (simulated ? sim.lstm : real.lstm) as Weights[];
  const outs = models.map((m) => lstm(m, rows));
  const at = (k: number) => rows.at(-1)![0]! + outs.reduce((t, o) => t + o[k]!, 0) / outs.length;
  return [at(0), at(1), at(2)];
}

/** CO₂ → verim çarpanı (Wargocki ve ark. 2020): 2100 ppm'den 900'e inince hız %12 artar */
const airFactor = (c: number) => 1 - ((Math.min(Math.max(c, 900), 2100) - 900) / 1200) * (1 - 1 / 1.12);
/** Sıcaklık → verim çarpanı (Wargocki ve ark. 2019), 20–30 °C */
const heatFactor = (temp: number) => {
  const t = Math.min(Math.max(temp, 20), 30);
  return Math.min((0.2269 * t * t - 13.441 * t + 277.84) / 99.78, 1);
};

/**
 * CO₂'nin dakika dakika gidişi (kütle dengesi). Sınıfın değerleri (kişi başına üretim, kapalıyken ve pencere başına hava
 * değişimi) ölçümlerden öğrenildi. İlk `breakLen` dakika sınıf aradadır.
 */
export function trace(co2: number, people: number, windows: number, breakLen: number, minutes: number, room: Room, simulated: boolean): number[] {
  const rate = (room.a0 + room.pencere * windows) / 60;
  const out = [co2];
  let p = people;
  for (let t = 0; t < minutes; t++) {
    const target = t < breakLen ? Math.min(people, BREAK_PEOPLE) : people;
    // Simülasyonda sınıf birden boşalmaz: dakikada yaklaşık 0,9 kişi girer ya da çıkar
    p = simulated ? p + Math.sign(target - p) * Math.min(0.9, Math.abs(target - p)) : target;
    const eq = 420 + (room.kisi * p) / rate;
    out.push(eq + (out[t]! - eq) * Math.exp(-rate));
  }
  return out;
}

/** Değerin `limit` altına indiği ilk dakika (ara noktayla); süre içinde inmezse tanımsız */
export function minutesBelow(path: number[], limit: number): number | undefined {
  const k = path.findIndex((v) => v <= limit);
  return k <= 0 ? (k === 0 ? 0 : undefined) : k - 1 + (path[k - 1]! - limit) / (path[k - 1]! - path[k]!);
}
/** Değerin `limit` üstüne çıktığı ilk dakika */
export const minutesAbove = (path: number[], limit: number) => minutesBelow(path.map((v) => -v), -limit);

export const roomOf = (simulated: boolean): Room => (simulated ? sim.oda : { kisi: real.kisi, a0: real.a0, pencere: real.pencere });

/** Bir seçeneğin 40 dakikalık sonucu. Kalite = odak × hava × ısı, ara dakikası 0. */
function project(co2: number, people: number, temp: number, windows: number, breakLen: number, room: Room, simulated: boolean, focus: number, lost: number, drop: number) {
  const c = trace(co2, people, windows, breakLen, 40, room, simulated);
  let loss = lost;
  let sum = 0;
  for (let t = 0; t < 40; t++) {
    if (t < breakLen) continue;
    if (breakLen && t === breakLen) loss *= 1 - RECOVERY;
    sum += Math.max(0, focus - loss) * airFactor((c[t]! + c[t + 1]!) / 2) * heatFactor(temp);
    loss += drop;
  }
  return { at20: c[20]!, quality: sum / 40, breakLen };
}

/** Uzun vadede en iyi düzen: her `p` ders dakikasında bir ara verilirse, aralar dahil dakika başına ortalama kalite en çok kaç? */
function bestAverage(rested: number, drop: number, co2: number[], heat: number): number {
  let a = 0;
  let b = 0;
  let best = 0;
  for (let t = 0; t < co2.length; t++) {
    const q = airFactor(co2[t]!) * heat;
    a += q;
    b += q * t;
    const p = t + 1;
    if (p < LESSON_MIN) continue;
    // Düzen oturunca her ders, kaybın aradan kalan kısmıyla başlar.
    const left = ((1 - RECOVERY) / RECOVERY) * drop * p;
    best = Math.max(best, ((rested - left) * a - drop * b) / (p + BREAK_MIN + SETTLE));
  }
  return best;
}

export interface BreakTime {
  /** Aranın en uygun olduğu an, şimdiden kaç dakika sonra; 90 dakikada gerekmiyorsa tanımsız */
  wait?: number;
  /** Derse devam etmenin ve ara vermenin dakika başına getirisi (kalite puanı) */
  now: number;
  after: number;
  /** Odak bunun altına inince ara vermek, derse devam etmekten iyidir */
  limit: number;
}

/**
 * Ara ne zaman verilmeli? Derse bir dakika daha devam etmenin getirisi (o dakikanın kalitesi: odak × hava × ısı), aranın
 * getirisinin altına indiği ilk dakika. Aranın getirisi: uzun vadede ulaşılabilecek en iyi ortalama ve sonraki derse daha
 * dinç, daha temiz havayla başlama. Toplam ders kalitesini en yükseğe çıkaran kural budur; sabit süre yoktur.
 */
export function breakTime(focus: { now: number; drop: number }, normal: number, path: number[], temp: number, people: number, windows: number, all: number, room: Room, simulated: boolean, warn: number): BreakTime {
  const heat = heatFactor(temp);
  const g = 1 - RECOVERY;
  const at = (d: number) => {
    const f = Math.max(0, focus.now - focus.drop * d);
    const here = airFactor(path[d]!) * heat;
    // Arada sınıf boşalır, pencereler açılır. Sonraki derste hava, pencere önerileriyle sınırın altında tutulur.
    const rested = trace(path[d]!, people, all, BREAK_MIN, BREAK_MIN, room, simulated).at(-1)!;
    const fresh = airFactor(rested) * heat;
    const gain = RECOVERY * bestAverage(normal, focus.drop, trace(rested, people, windows, 0, 120, room, simulated).map((v) => Math.min(v, warn)), heat);
    return { now: f * here, after: gain + g * (normal - g * (normal - f)) * fresh, limit: Math.min(100, (gain + g * RECOVERY * normal * fresh) / (here - g * g * fresh)) };
  };
  const first = at(0);
  for (let d = 0; d < path.length; d++) {
    const q = d ? at(d) : first;
    if (q.now <= q.after) return { ...first, wait: d };
  }
  return first;
}

export type Action = 'ml-window' | 'ml-break' | 'ml-both';
interface Option {
  id: Action;
  at20: number;
  quality: number;
  /** Ara süresi, dakika (ara yoksa 0) */
  breakLen: number;
  /** Ara bitince beklenen CO₂ */
  after?: number;
}
export interface ModelResult {
  now: number;
  forecast: [number, number, number];
  /** Şu anki ve 20 dakika sonraki sıcaklık (°C) */
  temp: [number, number];
  /** Sınırın aşılacağı dakika (şimdi altında, 20 dk içinde aşılacaksa) */
  minutesToWarn?: number;
  simulated: boolean;
  /** Son 30 dakikanın ölçümleri (sınıf saatiyle) */
  points: Point[];
  quality?: number;
  best?: Option;
  /** Havanın düzelme süreleri; hava zaten temizse boş */
  recovery?: { id?: Action; text: string; warn?: number; clean?: number }[];
  /** Sınıf soğuk: kısa havalandırma düzeni */
  cold?: boolean;
  /** Soğukta pencereleri kapatma zamanı: hava temizlendi ya da artık daha fazla temizlenmiyor */
  closeNow?: boolean;
  /** Klima ısıtıyor ya da soğutuyor */
  hvac?: boolean;
  /** Pencereler kapalıyken sınırın aşılmasına kalan dakika */
  closedMinutes?: number;
  heating?: boolean;
  /** Pencere yeni kapandı/açıldı: tersini önermeden önce beklenecek sınıf dakikası */
  holdClosed?: number;
  holdOpen?: number;
  /** Tavan uygulanmamış ortam skoru */
  score?: number;
  /** Ortam skorunu en çok düşüren ölçüm */
  weakest?: string;
  /** Hava temizken (800 ppm) bütün pencereler kapatılırsa sınırın aşılacağı dakika */
  lasts?: number;
  /** Sonraki derste açık pencere sayısına göre sınırın aşılacağı dakika (aşılmazsa tanımsız) */
  next?: (number | undefined)[];
  /** Eren'in modelinden gelen odak (0–100); gelmediyse tanımsız */
  focus?: number;
  /** Pencereler şimdi kapatılırsa 20 dakika sonraki CO₂; sınırı aşacaksa ve sınıf üşümüyorsa dolu */
  closedAt20?: number;
  /** Ara yeni bitti: sınıf yerleşirken gürültü uyarısı verilmez */
  settling?: boolean;
  /** Aranın bitmesine kalan süre (sınıf dakikası) */
  restLeft?: number;
  temperature: number;
  /** Şu an açık pencere var mı, hepsi mi? */
  open?: 'none' | 'some' | 'all';
  /** Uygulanan ara sürüyor */
  resting?: boolean;
  noise?: number;
  /** Son aradan beri geçen ders süresi (dakika) */
  lesson?: number;
  /** Tahmin edilen ara zamanı (ders dakikası); ara gerekmiyorsa ya da henüz hesaplanamıyorsa tanımsız */
  breakAt?: number;
  /** Odak yeni ölçülmeye başladı, ara zamanı henüz söylenmez */
  breakWait?: boolean;
  /** Sınıfta kimse yok */
  empty?: boolean;
  /** Ara zamanı geldi */
  breakDue?: boolean;
  /** Ara kararının sayıları */
  breakTime?: BreakTime;
  /** Odağın bu dersteki gidişi (sınıf saatiyle, dakika ortalamaları) */
  focusPoints?: Point[];
  focusStart?: number;
  /** Odak dakikada kaç puan düşüyor */
  focusDrop?: number;
  /** Önerilen havalandırma süresi; pencereler açıkken kapatmaya kalan süre (dakika) */
  airMinutes?: number;
  closeIn?: number;
  /** Bu derste havalandırma yapıldı */
  aired?: boolean;
  /** Pencereler araya kadar açık kalacak */
  untilBreak?: boolean;
  /** Hava iyi, ama ara ders kalitesini artıracak: yalnızca ara önerilir. Aradan sonraki kalite. */
  focusBreak?: Option;
}

const lastBefore = (l: Point[], t: number) => {
  for (let i = l.length - 1; i >= 0; i--) if (l[i]!.t <= t) return l[i]!.v;
  return undefined;
};

/** Dersin başladığı an: simülasyonda sayfa açılınca, yeni senaryo seçilince ya da "Yeni ders" ile sıfırlanır. */
export const clock = { start: Date.now() };
/** Pencere değiştikten sonra tersi en az bu kadar sınıf dakikası önerilmez (hava çok kötüyse beklenmez) */
const HOLD_CLOSED = 10;
const HOLD_OPEN = 10;
const HOLD_LIMIT = 400;
/** Bir seferde önerilen en uzun havalandırma */
const AIR_MAX = 30;
/** Araya bu kadar dakikadan az kaldıysa pencereler kapatılmaz: birkaç dakika sonra arada yeniden açılacaktı */
const KEEP_OPEN = 10;

/** Süreler bir kez hesaplanır, her ölçümde yeniden değişmez. Pencerelerin kapatılacağı an: */
let closeAt: number | undefined;
/** Bu derste havalandırıldı mı? Ders sayacı başa dönünce sıfırlanır. */
let aired = false;
let lastLesson = 0;
/** Ekrandaki önerinin süresi: hesaplandığı andaki CO₂ ile saklanır, hava belirgin değişmedikçe aynı kalır */
let airing: { min: number; co2: number; untilBreak: boolean } | undefined;
let resting: { min: number; id: Action } | undefined;
/** Ara zamanı tahmini (ders dakikası): `est` yumuşatılmış, `plan` ekranda yazan 5'in katı. Ekrandaki sayı ancak tahmin belirgin değişince değişir. */
let est: number | undefined;
let plan: number | undefined;
let planAt = 0;
let far = false;
let due = false;
/** Pencere önerisinin ilk gösterildiği an ve pencereler açılırken söylenen: araya kadar mı açık kalacak? */
let advised: number | undefined;
let keep = false;
/** "Kapatın" bir kez denince pencereler kapanana kadar geri alınmaz */
let closing = false;
/** Sınıfın dinlenmişken ölçülen odağı: ilk dersin başlangıcı, sonraki dersler daha yüksek başlarsa yavaşça yükselir. `started`: bu dersin başlangıcı */
let normal: number | undefined;
let started: number | undefined;

/** Son pencere değişikliği */
let turned: { t: number; opened: boolean } | undefined;
let lastOpen: number | undefined;
let ignoreUntil = 0;
export function newLesson(scenario = false) {
  clock.start = Date.now();
  turned = undefined;
  lastOpen = undefined;
  closeAt = undefined;
  aired = false;
  lastLesson = 0;
  airing = resting = est = plan = advised = undefined;
  due = far = keep = closing = false;
  normal = started = undefined;
  // Senaryonun kendi pencere değişikliği kullanıcı hareketi sayılmaz.
  if (scenario) ignoreUntil = Date.now() + 5_000;
}

/** Son aradan (ya da sınıf dolmadan önceki andan) beri geçen ders süresi, dakika. Kayıt kısaysa eldeki süre döner. */
export function lessonMinutes(s: LiveState, simulated: boolean, breakUntil: number): number {
  const l = simulated ? s.history.people : s.minutely.people;
  const last = l.at(-1);
  if (!last) return 0;
  let from = Math.max(l[0]!.t, breakUntil, simulated ? clock.start : 0);
  // Teneffüste sınıfın en az yarısı boşalır; küçük giriş çıkışlar sayacı sıfırlamaz.
  const low = Math.max(BREAK_PEOPLE, last.v * 0.5);
  for (let i = l.length - 1; i >= 0 && l[i]!.t > from; i--) if (l[i]!.v <= low) from = l[i]!.t;
  // Kamera kopunca kişi sayısı gelmez, ama ders sürer: süre son sensör ölçümüne göre sayılır.
  const now = simulated ? Math.max(last.t, s.history.co2.at(-1)?.t ?? 0) : last.t;
  return Math.max(0, ((now - from) * (simulated ? SIM_SPEED : 1)) / MIN);
}

/** Son 10 saniyenin tahminleri: tek tahmin oynaktır, ortalaması alınır. Pencere değişince baştan başlar. */
let recent: { t: number; w: number; d: number[] }[] = [];
/** Ekrandaki öneri; sınırda gidip gelmemesi için bir sonraki kararda biraz kayrılır */
let shown: Action | undefined;
/**
 * Sınıf soğuk mu? Uygun aralığın yarım derece altında başlar. Soğukta kısa havalandırma yapılır:
 * hava temizlenince pencereler kapanır, sınır yeniden aşılınca açılır.
 */
const COOL_START = -0.5;
let cool = false;
/** Skor 70'in altına indi mi? "Her şey yolunda" ancak 73'te geri gelir. */
let low = false;
/** Pencereler açık, ama hava düzelmiyor mu? Sınırda yazı gidip gelmesin diye 60 ppm pay bırakılır. */
let slow = false;

export function runModel(s: LiveState, th: Thresholds, simulated: boolean, breakUntil: number, tempFaulty = false, samples: FocusSample[] = [], hvacOn?: boolean): ModelResult | undefined {
  const end = s.history.co2.at(-1)?.t;
  if (end === undefined || !s.telemetry || s.telemetry.warmup) return undefined;
  const speed = simulated ? SIM_SPEED : 1;
  const step = (5 * MIN) / speed;
  const mean = (l: Point[], t: number) => {
    const v = l.filter((p) => p.t > t - step && p.t <= t);
    if (v.length || !simulated) return v.length ? v.reduce((a, p) => a + p.v, 0) / v.length : undefined;
    // Pencere arkada kalınca tarayıcı simülasyonu yavaşlatır, ölçümler seyrekleşir: aradaki değer iki komşu ölçümden bulunur.
    const mid = t - step / 2;
    const next = l.findIndex((p) => p.t > mid);
    const [x, y] = [l[next - 1], l[next]];
    return x && y ? x.v + ((y.v - x.v) * (mid - x.t)) / (y.t - x.t) : undefined;
  };
  const d = new Date(end);
  const a = ((d.getHours() * 60 + d.getMinutes()) / 1440) * 2 * Math.PI;
  // Hüseyin'in modeli Orta düğümün sıcaklığını arızalı bulduysa Sağ düğümün ölçümü kullanılır.
  const spare = tempFaulty ? s.nodeHistory.sag?.temp : undefined;
  const temps = spare?.length ? spare : s.history.temp;
  const temp = spare?.at(-1)?.v ?? s.telemetry.temp;
  const rows: number[][] = [];
  for (let i = 5; i >= 0; i--) {
    const t = end - i * step;
    const r = [mean(s.history.co2, t), mean(temps, t), mean(s.history.hum, t), Math.sin(a), Math.cos(a)];
    // Kamera koptuysa bilinen son kişi sayısı kullanılır
    if (simulated) r.push(lastBefore(s.aux.window, t), lastBefore(s.history.people, t) ?? s.history.people[0]?.v);
    if (r.some((v) => v === undefined || !Number.isFinite(v))) return undefined;
    rows.push(r as number[]);
  }
  const now = s.history.co2.at(-1)!.v;
  const people = s.history.people.at(-1)?.v;
  const windows = s.telemetry.windows;
  const w = windows?.filter(Boolean).length ?? 0;
  if (lastOpen !== undefined && w !== lastOpen && Date.now() > ignoreUntil) turned = { t: end, opened: w > lastOpen };
  // Ders başında zaten açık olan pencere havalandırma sayılmaz.
  const opened = w > 0 && lastOpen === 0 && Date.now() > ignoreUntil;
  lastOpen = w;
  const since = turned ? ((end - turned.t) * speed) / MIN : Infinity;
  const holdClosed = turned && !turned.opened && since < HOLD_CLOSED && now < th.co2Warn + HOLD_LIMIT ? HOLD_CLOSED - since : 0;
  const holdOpen = turned?.opened && w > 0 && since < HOLD_OPEN ? HOLD_OPEN - since : 0;
  recent = [...recent.filter((p) => p.w === w && p.t <= end && p.t > end - 10_000), { t: end, w, d: predict(rows, simulated).map((v) => v - now) }];
  const smooth = [0, 1, 2].map((k) => now + recent.reduce((t, p) => t + p.d[k]!, 0) / recent.length);
  // Simülasyonda LSTM ile havalandırma hesabının ortalaması alınır (hatayı yarıya indirdi: `40_panel_sinavi.mjs`, HIBRIT).
  // Gerçek derslikte bu birleşim sınanmadı; canlı modda yalnızca LSTM kullanılır.
  const balance = simulated && people ? trace(now, people, w, 0, 20, roomOf(true), true) : undefined;
  const forecast = smooth.map((v, k) => Math.max(400, balance ? (v + balance[[5, 10, 20][k]!]!) / 2 : v)) as [number, number, number];
  const warn = th.co2Warn;
  let minutesToWarn: number | undefined;
  if (now < warn) {
    const path = [now, ...forecast];
    const at = [0, 5, 10, 20];
    const k = path.findIndex((v) => v >= warn);
    if (k > 0) minutesToWarn = at[k - 1]! + ((warn - path[k - 1]!) / (path[k]! - path[k - 1]!)) * (at[k]! - at[k - 1]!);
  }
  const points = s.history.co2.filter((p) => p.t >= end - 6 * step).map((p) => ({ t: end + (p.t - end) * speed, v: p.v }));
  const result: ModelResult = { now, forecast, temp: [rows[5]![1]!, predictTemp(rows, simulated)], minutesToWarn, simulated, points, temperature: temp, resting: Date.now() < breakUntil, settling: Date.now() < breakUntil + 6_000, restLeft: (Math.max(0, breakUntil - Date.now()) * speed) / MIN, noise: s.telemetry.noise };
  const parts = scoreBreakdown(s.telemetry, th, people);
  result.score = Math.round(100 - parts.reduce((t, x) => t + x.loss, 0));
  result.weakest = parts.reduce((x, y) => (y.loss > x.loss ? y : x)).label.toLocaleLowerCase('tr-TR');
  const previous = shown;
  shown = undefined;
  // Pencereler kapandıktan sonra düzen 2 °C daha sürer; yoksa sınıf biraz ısınır ısınmaz pencere erkenden açtırılır.
  cool = temp < th.tempMin + (!cool ? COOL_START : w > 0 ? 0.5 : 2);
  result.cold = cool;
  result.heating = (s.telemetry.ductTemp ?? temp) > temp + 5;
  // Klima: Hüseyin'in modeli kararsızsa ya da yoksa menfez sıcaklığına bakılır.
  result.hvac = hvacOn ?? Math.abs((s.telemetry.ductTemp ?? temp) - temp) > 3;
  result.empty = people === 0;
  if (people === undefined || !people || !windows) return result;
  const room = roomOf(simulated);
  // Gerçek derslik ölçümünde "pencere" tek değerdir (açık/kapalı); simülasyonda pencere başına ayrı etki var.
  const eff = (open: number) => (simulated ? open : Math.min(1, open));
  const open = eff(windows.filter(Boolean).length);
  const all = eff(windows.length);
  const lesson = lessonMinutes(s, simulated, breakUntil);
  // Odak: ölçülüyorsa bu dersin ölçümlerinden, ölçülmüyorsa aradan beri geçen süreden.
  const from = end - (lesson * MIN) / speed;
  const measured = focusTrend(samples, from, speed);
  const focus = measured ?? { start: FOCUS, now: Math.max(0, FOCUS - USUAL_DROP * lesson), drop: USUAL_DROP, minutes: lesson };
  if (measured) started = measured.start;
  const base = Math.max(normal ?? 0, focus.start, focus.now);
  const lost = base - focus.now;
  if (measured) {
    result.focus = measured.now;
    const bins = new Map<number, number[]>();
    for (const p of samples) if (p.t >= from) bins.set(Math.floor(((p.t - from) * speed) / MIN), [...(bins.get(Math.floor(((p.t - from) * speed) / MIN)) ?? []), p.v]);
    result.focusPoints = [...bins].map(([m, v]) => ({ t: end + (m - lesson) * MIN, v: v.reduce((x, y) => x + y, 0) / v.length }));
  }
  result.focusStart = focus.start;
  result.focusDrop = focus.drop;
  result.lesson = lesson;
  result.holdClosed = holdClosed;
  result.holdOpen = holdOpen;
  result.open = open === 0 ? 'none' : open < all ? 'some' : 'all';
  const run = (w: number, b: number, n = people) => project(now, n, temp, w, b, room, simulated, base, lost, focus.drop);
  const stay = run(open, 0);
  result.quality = stay.quality;
  // Aradan sonra sınıf yeniden dolar: son 45 dakikanın en kalabalık hâline göre hesaplanır.
  const full = Math.max(...s.history.people.filter((p) => p.t >= end - 9 * step).map((p) => p.v), people);
  if (open > 0) {
    const closed = run(0, 0, full).at20;
    if (closed >= warn) result.closedAt20 = closed;
  }
  const clean = warn - CLEAN;
  result.closedMinutes = minutesAbove(trace(now, full, 0, 0, 60, room, simulated), warn);
  // Kişi sayısı kapıdan giriş çıkışla oynar; süre hesabında son 10 dakikanın ortalaması kullanılır.
  const crowd = mean(s.history.people, end) ?? people;
  const at = (min: number) => end + (min * MIN) / speed;
  const airTime = () => Math.min(AIR_MAX, Math.max(HOLD_OPEN, Math.ceil((minutesBelow(trace(now, crowd, all, 0, 60, room, simulated), clean) ?? AIR_MAX) / 5) * 5));
  const isResting = Date.now() < breakUntil;
  const passed = Math.max(0, lesson - lastLesson);
  if (isResting || lesson < lastLesson - 2) {
    aired = due = far = keep = closing = false;
    est = plan = advised = undefined;
  }
  if ((isResting || lesson < lastLesson - 2) && started !== undefined) {
    normal = normal === undefined ? started : normal + Math.max(0, started - normal) * 0.3;
    started = undefined;
  }
  lastLesson = lesson;
  if (w === 0) {
    closeAt = undefined;
    closing = false;
  } else if (isResting) closeAt = breakUntil;
  else if (opened || closeAt === undefined) {
    // Klima çalışırken temiz havada açık unutulmuş pencere: havalandırma gerekmez, hemen kapatılır.
    const min = airing?.min ?? (!opened && now <= clean && result.hvac ? 0 : airTime());
    closeAt = at(min);
    aired ||= opened;
    keep = airing?.untilBreak ?? lesson + min > (plan ?? est ?? Infinity) - KEEP_OPEN;
  }
  if (w > 0) airing = advised = undefined;
  if (isResting) resting = undefined;
  const hasBreak = people > BREAK_PEOPLE;
  if (hasBreak && !isResting) {
    // Ara zamanı odağın gidişinden ve havanın tahmininden hesaplanır.
    // Bu derste henüz havalandırılmadıysa pencere önerisinin uygulanacağı varsayılır; 10 dakika uygulanmazsa varsayılmaz.
    const ignored = advised !== undefined && ((end - advised) * speed) / MIN >= HOLD_OPEN;
    const willAir = open === 0 && !aired && !ignored;
    // Pencerelerin kapanacağı dakika biliniyorsa sonrası kapalı pencereyle hesaplanır.
    const shut = !aired ? undefined : open === 0 ? 0 : keep || closeAt === undefined ? undefined : Math.min(AHEAD, Math.ceil(Math.max(0, ((closeAt - end) * speed) / MIN)));
    const before = trace(now, crowd, willAir && now >= warn ? all : open, 0, shut ?? AHEAD, room, simulated).map((v) => (willAir ? Math.min(v, Math.max(now, warn)) : v));
    const closed = shut === undefined ? [] : trace(before.at(-1)!, crowd, 0, 0, AHEAD - shut, room, simulated);
    const path = [...before, ...closed.slice(1)];
    const b = breakTime(focus, base, path, temp, crowd, open, all, room, simulated, warn);
    const above = minutesAbove(closed, warn);
    const heavy = shut === undefined || above === undefined ? undefined : shut + above;
    const wait = b.wait !== undefined && heavy !== undefined && b.wait > heavy && b.wait - heavy <= MERGE ? heavy : (b.wait ?? AHEAD);
    if (!samples.length || (measured?.minutes ?? 0) >= FOCUS_MIN) est = est === undefined ? lesson + wait : est + (lesson + wait - est) * (1 - Math.exp(-passed / 8));
    result.breakTime = b;
    result.breakWait = samples.length > 0 && (measured?.minutes ?? 0) < FOCUS_WAIT;
    if (!result.breakWait && est !== undefined) {
      due = lesson >= Math.max(LESSON_MIN, est) || (due && wait < 8);
      // Ekrandaki dakika en sık 8 dakikada bir ve ancak belirgin değişince değişir.
      if (plan === undefined || (Math.abs(est - plan) > 5 && lesson - planAt >= 8)) [plan, planAt] = [Math.max(LESSON_MIN, Math.round(est / 5) * 5), lesson];
      far = est - lesson > (far ? 50 : 65);
      if (!far) result.breakAt = plan;
    }
    result.breakDue = due;
  }
  const expected = plan ?? est ?? Infinity;
  const times = (text: string, w: number, b: number, id?: Action) => {
    const path = trace(now, people, w, b, 60, room, simulated);
    return { id, text, warn: minutesBelow(path, warn), clean: minutesBelow(path, clean) };
  };
  if (now > clean)
    result.recovery = [
      times(open ? 'Pencereler böyle kalırsa' : 'Pencereler kapalı kalırsa', open, 0),
      ...(open < all ? [times('Bütün pencereler açılırsa', all, 0, 'ml-window')] : []),
      times(open ? 'Böyle ara verilirse' : 'Pencere açmadan ara verilirse', open, 60, 'ml-break'),
      ...(open < all ? [times('Pencereler açılıp ara verilirse', all, 60, 'ml-both')] : []),
    ];
  result.lasts = minutesAbove(trace(clean, full, 0, 0, 90, room, simulated), warn);
  // Sonraki ders: şimdi 10 dakika teneffüs, ardından aynı kalabalıkla 40 dakika; pencereler baştan sona aynı.
  result.next = Array.from({ length: all + 1 }, (_, w) => minutesAbove(trace(now, full, w, NEXT.rest, NEXT.rest + NEXT.lesson, room, simulated).slice(NEXT.rest), warn));
  if (Date.now() < breakUntil) return result;
  /** Hava sınırın altındaysa okul arası yeter. Kötüyse havanın temizlenmesine yeten en kısa ara; hiçbiri yetmiyorsa, uzatmak havayı belirgin düzeltiyorsa en uzunu. */
  const rest = (id: Action, w: number): Option => {
    const path = trace(now, crowd, w, 60, BREAKS.at(-1)!, room, simulated);
    const last = BREAKS.at(-1)!;
    const len = now < warn ? BREAK_MIN : BREAKS.find((b) => path[b]! <= clean) ?? (path[BREAK_MIN]! - path[last]! >= 100 ? last : BREAK_MIN);
    return { id, after: now < warn ? undefined : path[len]!, ...run(w, len) };
  };
  /** Ara önerisi ekrandayken süresi değişmez. */
  const planned = (id: Action, w: number): Option => {
    const o = rest(id, w);
    if (resting?.id !== id) resting = { id, min: o.breakLen };
    return resting.min === o.breakLen ? o : { ...o, after: o.after === undefined ? undefined : trace(now, crowd, w, 60, resting.min, room, simulated)[resting.min]!, ...run(w, resting.min) };
  };
  // Öneri ekrandayken tahmin sınırın biraz altına inerse öneri hemen kaybolmaz.
  const bad = now >= warn || (!cool && forecast[0] >= warn - (previous === 'ml-window' ? 80 : 0));
  const breakDue = hasBreak && due;

  result.aired = aired;
  if (open > 0) {
    if (closeAt !== undefined && end >= closeAt && now >= warn) {
      closeAt = at(10); // süre doldu ama hava hâlâ kötü: 10 dakika daha
      closing = false;
    }
    const closeIn = Math.max(0, (((closeAt ?? end) - end) * speed) / MIN);
    result.closeIn = closeIn;
    // Pencereler açılırken ne söylendiyse süre dolana kadar o geçerlidir.
    result.untilBreak = hasBreak && (closeIn > 0 ? keep : !closing && lesson > expected - (keep ? 2 * KEEP_OPEN : KEEP_OPEN));
    if (breakDue) result.focusBreak = planned('ml-break', open);
    else if (closing || (!holdOpen && now < warn && ((closeIn <= 0 && !result.untilBreak) || (cool && (now <= clean + 50 || now - trace(now, crowd, open, 0, 5, room, simulated)[5]! < 30))))) result.closeNow = closing = true;
    else if (open < all && !holdOpen && !cool && temp >= COOL_OK + 1 && forecast[2] >= warn + (previous ? 50 : 100)) result.best = { id: 'ml-window', ...run(all, 0) };
  } else if (!holdClosed) {
    // Derste bir kez havalandırılır; ikincisi araya bırakılır. Hava çok kötüleşirse beklenmez.
    if (breakDue) {
      const pause = planned('ml-both', all);
      if (now >= warn) result.best = pause;
      else result.focusBreak = pause;
    } else if (bad && (!aired || now >= warn + HOLD_LIMIT)) {
      if (!airing || Math.abs(airing.co2 - now) > 300) {
        const min = airTime(); // +4: önerinin görülüp uygulanmasına kadar geçen süre
        airing = { min, co2: now, untilBreak: hasBreak && lesson + min + 4 > expected - KEEP_OPEN };
        advised ??= end;
      }
      result.airMinutes = airing.min;
      result.untilBreak = airing.untilBreak;
      result.best = { id: 'ml-window', ...run(all, 0) };
    }
  }
  shown = (result.best ?? result.focusBreak)?.id;
  if (!shown) resting = undefined;
  return result;
}

const titleOf = (o: Option, open?: ModelResult['open']) => {
  const w = open === 'some' ? 'Diğer pencereyi de açın' : 'Pencereleri açın';
  return o.id === 'ml-window' ? w : o.id === 'ml-break' ? `${o.breakLen} dakika ara verin` : `${w} ve ${o.breakLen} dakika ara verin`;
};
/** Öneri: kısa cümle `detail`, sayılar ve gerekçe `why` ("Neden?" altında açılır) */
export type ModelAdvice = Advice & { why?: string };

/** Dakikalar 5'er yuvarlanır; ekranda sürekli değişen kesin sayı verilmez. */
const about = (v: number) => `yaklaşık ${Math.max(5, Math.ceil(v / 5) * 5)} dakika`;
const soon = (v: number) => (v <= 5 ? 'birkaç dakika içinde' : v <= 12 ? 'yaklaşık 10 dakika içinde' : 'yaklaşık 20 dakika içinde');
const lessonText = (m: number) => `${Math.floor(m)} dakikadır`;

/** Tahmin edilen ara zamanı */
const breakText = (r: ModelResult) => (r.breakAt === undefined || r.breakDue || r.lesson === undefined || r.lesson >= r.breakAt ? '' : ` Ara yaklaşık ${r.breakAt}. dakikada.`);

/** Ders süresi ve ara zamanı tek satırda; öneriler de aynı sayıları kullanır. `left`: aranın bitmesine kalan dakika */
export function lessonLine(r: ModelResult, left: number): string {
  if (r.empty) return 'Sınıf boş';
  if (left > 0) return `Ara sürüyor · derse ${Math.ceil(left)} dk`;
  const next = r.breakDue ? 'ara zamanı geldi' : r.breakAt !== undefined ? `ara yaklaşık ${r.breakAt}. dakikada` : r.breakWait ? 'ara zamanı hesaplanıyor' : 'ara şimdilik gerekmiyor';
  return `Ders ${Math.floor(r.lesson ?? 0)} dk · ${next}`;
}

const focusText = (r: ModelResult) =>
  r.focus !== undefined
    ? `Odak ders başında ${n0(r.focusStart ?? 0)}, şimdi ${n0(r.focus)}; 10 dakikada ~${n0((r.focusDrop ?? 0) * 10)} puan düşüyor.`
    : `Odak ölçülmüyor; 10 dakikada ~${n0(USUAL_DROP * 10)} puan düştüğü varsayılıyor.`;

/** Ara önerisinin sayısal gerekçesi */
const breakWhy = (r: ModelResult, o: Option, clean: number) =>
  [
    focusText(r),
    r.breakTime ? `Odak ${n0(r.breakTime.limit)} puanın altına inince ara vermek, derse devam etmekten daha kazançlı.` : '',
    o.after === undefined ? '' : `Ara sonunda CO₂ ~${ppm(o.after)} ppm${o.after > clean ? '; hava tam temizlenmez' : ''}.`,
  ]
    .filter(Boolean)
    .join(' ');

/**
 * Model, AeroClass kurallarının üstüne eklenir: hava, pencere ve ara konusunda tek ve kısa bir öneri bırakır.
 * Kritik CO₂'nin önem derecesi düşürülmez; ses, ışık, nem, sensör ve kamera kuralları aynen çalışır.
 */
export function withModel(ev: Evaluation, r: ModelResult | undefined, th: Thresholds, acted?: { text: string; until: number }): Evaluation {
  if (!r) return ev;
  // AeroClass, oda 20 °C'nin azıcık altına inince skora 65 tavanı koyar (97 → 65). 18 °C'ye kadar yalnızca sıcaklığın kendi puan kaybı sayılır.
  if (ev.cap === 65 && r.score !== undefined && r.temperature >= COOL_OK && !ev.advice.some((a) => a.id !== 'temp-low' && severityRank(a.severity) >= severityRank('serious')))
    ev = { ...ev, score: r.score, scoreLabel: scoreLabel(r.score), cap: undefined };
  const warn = th.co2Warn;
  const clean = warn - CLEAN;
  const level: Severity = r.now >= th.co2Critical ? 'critical' : r.now >= warn ? 'serious' : 'warning';
  let advice: ModelAdvice[] = ev.advice.filter((a) => !a.id.startsWith('ml-') && a.id !== 'all-good');
  const drop = (...ids: string[]) => (advice = advice.filter((a) => !ids.includes(a.id)));
  const finish = (headline?: string): Evaluation => {
    advice.sort((a, b) => severityRank(b.severity) - severityRank(a.severity));
    const top = advice[0]!;
    return { ...ev, advice, severity: top.severity, headline: headline ?? top.title };
  };

  if (r.empty) {
    // Boş sınıfta sıcaklık kimseyi etkilemez; sorun unutulan klimadır, onun önerisi zaten var.
    const hot = advice.some((a) => a.id === 'temp-high' || a.id === 'temp-low');
    drop('temp-high', 'temp-low');
    if (hot && r.score !== undefined && !advice.some((a) => severityRank(a.severity) >= severityRank('serious'))) ev = { ...ev, score: r.score, scoreLabel: scoreLabel(r.score), cap: undefined };
  }
  if (r.settling) drop('noise-critical', 'noise-warn');
  if (!r.cold) drop('temp-low');

  if (r.resting) {
    // Ara sürerken gürültü, serinlik ve pencere uyarıları verilmez; ara bitince yeniden bakılır.
    drop('noise-critical', 'noise-warn', 'co2-critical', 'co2-warn', 'co2-rising', 'co2-forecast', 'window-close', 'hvac-window');
    advice = advice.filter((a) => a.id !== 'temp-low' || a.severity === 'critical');
    // Pencereler az önce açtırıldıysa sensör henüz görmemiş olabilir.
    const closed = !(acted && Date.now() < acted.until) && r.open === 'none' && r.now > clean + (r.cold || r.holdClosed ? 100 : 0);
    advice.unshift({
      id: closed ? 'ml-window' : 'ml-resting',
      severity: closed ? level : 'good',
      icon: closed ? 'window-open-variant' : 'timer-sand',
      title: closed ? 'Arada pencereleri açın' : 'Ara sürüyor',
      detail: closed ? 'Pencereler kapalıyken ara havayı temizlemez.' : `Derse yaklaşık ${n0(Math.max(1, r.restLeft ?? 0))} dakika var. Gürültü arada olağandır; skor bu yüzden düşebilir.`,
    });
    return finish('Ara sürüyor');
  }
  if (acted && Date.now() < acted.until) {
    drop('empty-hvac', 'co2-critical', 'co2-warn', 'co2-rising', 'co2-forecast', 'window-close', 'hvac-window', 'temp-low');
    advice.unshift({ id: 'ml-done', severity: 'good', icon: 'check-circle-outline', title: acted.text, detail: 'Etkisi birazdan ölçümlerde görünecek.' });
    return finish(acted.text);
  }

  const o = r.best;
  // Kısa havalandırma: pencere, klima ve sıcaklık için tek öneri verilir; hava temizlenince kapatılır.
  drop('window-close', 'hvac-window', 'co2-rising', 'co2-forecast');
  if (r.closeNow)
    advice.unshift({
      id: 'window-close',
      severity: 'warning',
      icon: 'window-closed-variant',
      title: 'Pencereleri kapatın',
      detail: r.cold ? 'Hava temizlendi, sınıf soğudu.' : r.hvac && !r.aired && (r.lesson ?? 0) < 10 ? 'Hava temiz. Açık kalırsa klima boşa çalışır.' : r.hvac ? 'Hava temizlendi. Açık kalırsa klima boşa çalışır.' : 'Hava temizlendi, bu kadar havalandırma yeter.',
      why: `CO₂ ${n0(r.now)} ppm, sıcaklık ${n1(r.temperature)} °C.${r.closedMinutes === undefined ? '' : ` Pencereler kapalıyken hava ${about(r.closedMinutes)} sonra yeniden ağırlaşır; o zaman ara verilir ya da kısa süre açılır.`}`,
    });
  if (r.cold) {
    drop('temp-low');
    const why = `Sıcaklık ${n1(r.temperature)} °C, uygun aralık ${n0(th.tempMin)}–${n0(th.tempMax)} °C. CO₂ ${n0(r.now)} ppm, sınır ${n0(warn)}.`;
    if (r.open === 'none' && !o && !r.focusBreak && r.now < warn)
      advice.unshift(
        r.heating
          ? { id: 'ml-warming', severity: 'good', icon: 'thermometer', title: r.temperature < th.tempMin + 0.5 ? 'Sınıf ısınıyor' : 'Hava ve sıcaklık iyi', detail: `Pencereler kapalı kalsın.${breakText(r)}`, why }
          : { id: 'ml-warm', severity: 'warning', icon: 'thermometer-low', title: 'Klimayı açın', detail: 'Sınıf serin ve pencereler kapalı.', why },
      );
  }

  let headline: string | undefined;
  if (o) {
    drop('co2-critical', 'co2-warn', 'co2-rising', 'co2-forecast', ...(o.id === 'ml-break' ? [] : ['window-close', 'hvac-window']));
    const early = r.now < warn;
    const fix = r.recovery?.find((x) => x.id === o.id)?.warn;
    const air = r.airMinutes;
    const state = early ? `Hava ${soon(r.minutesToWarn ?? 20)} ağırlaşacak.` : 'İçerinin havası ağırlaştı.';
    const effect = o.id === 'ml-window' ? (r.untilBreak ? 'Araya kadar açık kalsın.' : air ? 'Süre dolunca kapatın.' : fix !== undefined ? `Açarsanız ${about(fix)}da düzelir.` : 'Açarsanız düzelmeye başlar.') : o.id === 'ml-both' ? 'Ara da verirseniz hem hava hem dikkat toparlanır.' : 'Kısa bir ara hem havayı hem dikkati toparlar.';
    advice.unshift({
      id: o.id,
      severity: level,
      icon: o.id === 'ml-break' ? 'timer-sand' : 'window-open-variant',
      title: o.id === 'ml-window' && air && !r.untilBreak ? `Pencereleri ${air} dakika açın` : titleOf(o, r.open),
      detail: `${state} ${effect}`,
      why: `CO₂ şu an ${n0(r.now)} ppm, sınır ${n0(warn)}. 20 dakika sonra: böyle kalırsa ~${ppm(r.forecast[2])}, uygulanırsa ~${ppm(o.at20)} ppm.${o.breakLen ? ` ${breakWhy(r, o, clean)}` : ''}`,
    });
    if (early) headline = 'Şu an iyi, hava birazdan ağırlaşacak';
  } else if (r.open !== undefined && r.open !== 'none' && !r.closeNow && !r.focusBreak) {
    slow = r.now > clean + 50 && r.forecast[1] >= r.now - (slow ? 60 : 0);
    drop('co2-critical', 'co2-warn');
    advice.unshift({
      id: 'ml-clearing',
      // Pencereler açıldı ve hava düzeliyor: gereken yapıldı, uyarı yumuşar.
      severity: r.now < warn ? 'good' : r.forecast[1] < r.now ? 'warning' : level,
      icon: 'weather-windy',
      title: slow ? 'Pencereler açık kalsın' : 'Hava temizleniyor',
      detail: slow ? 'Sınıf kalabalık, hava yavaş temizleniyor.' : r.untilBreak ? `Pencereler araya kadar açık kalsın.${breakText(r)}` : `Pencereleri ${about(r.closeIn ?? 0)} sonra kapatacaksınız.`,
      why: `CO₂ şu an ${n0(r.now)} ppm. 20 dakika sonra ~${ppm(r.forecast[2])} ppm bekleniyor.`,
    });
  } else if (r.focusBreak) {
    advice.unshift({
      id: r.focusBreak.id,
      severity: 'warning',
      icon: 'timer-sand',
      title: titleOf(r.focusBreak, r.open),
      detail: `${r.focus !== undefined ? 'Öğrencilerin dikkati azaldı.' : `${lessonText(r.lesson ?? 0)} ders işleniyor.`} Kısa bir ara toparlar${r.focusBreak.id === 'ml-both' ? '; sınıf boşken hava da temizlenir' : r.open === 'none' ? '' : '; pencereler arada açık kalsın'}.`,
      why: breakWhy(r, r.focusBreak, clean),
    });
    if (!r.closeNow) headline = 'Ara verme zamanı';
  }
  // Bu derste havalandırıldı ya da pencere yeni kapandı: yeni bir öneri yerine sıradaki adım söylenir.
  if (!o && !r.focusBreak && r.open === 'none' && !r.closeNow && (r.now >= warn || r.forecast[2] >= warn) && !advice.some((a) => ['ml-warming', 'ml-warm'].includes(a.id))) {
    drop('co2-critical', 'co2-warn', 'co2-rising', 'co2-forecast');
    advice.unshift({
      id: 'ml-wait',
      severity: r.now >= warn ? 'warning' : 'good',
      icon: 'window-closed-variant',
      title: r.now >= warn ? 'Hava ağırlaşmaya başladı' : 'Şimdilik hava iyi',
      detail: r.aired && r.now >= warn && r.breakAt !== undefined ? `Arada havalandıracağız.${breakText(r)}` : r.aired || !r.lesson ? `Şu an bir şey yapmanız gerekmiyor.${breakText(r)}` : r.now >= warn ? 'Pencereler yeni kapandı; birkaç dakika sonra havalandıracağız.' : 'Şu an bir şey yapmanız gerekmiyor. Sıradaki adım kısa bir havalandırma.',
      why: `CO₂ ${n0(r.now)} ppm, 20 dakika sonra ~${ppm(r.forecast[2])} ppm bekleniyor. İkinci havalandırma araya denk getirilir; CO₂ ${n0(warn + HOLD_LIMIT)} ppm'i geçerse beklenmez.`,
    });
  }
  if (!advice.length) {
    low = ev.score !== null && ev.score < (low ? 73 : 70);
    const good = !low;
    const chilly = r.open !== 'none' && r.temperature < th.tempMin;
    const weak = !good ? r.weakest : undefined;
    advice = [
      good
        ? { id: 'all-good', severity: 'good', icon: 'check-circle-outline', title: chilly ? 'Hava temiz, sınıf biraz serin' : 'Her şey yolunda', detail: chilly ? 'Pencereler şimdilik açık kalsın.' : r.open === 'none' ? 'Şu an yapmanız gereken bir şey yok.' : r.now <= clean ? 'Pencereler böyle kalsın; hava temiz.' : 'Pencereler böyle kalsın.', why: `CO₂ ${n0(r.now)} ppm; 20 dakika sonra ~${ppm(r.forecast[2])} ppm bekleniyor.` }
        : { id: 'ml-watch', severity: 'warning', icon: 'alert-circle-outline', title: 'Ortam sınırda', detail: `${weak ? `Skoru en çok ${weak} düşürüyor. ` : ''}Şu an yapmanız gereken bir şey yok.` },
    ];
    headline = good ? 'Ortam ders için uygun' : 'Ortam sınırda';
  }
  const top = [...advice].sort((a, b) => severityRank(b.severity) - severityRank(a.severity))[0]!;
  return finish(top.id === o?.id || (top.id === r.focusBreak?.id && !r.closeNow) || top.id === 'all-good' || top.id === 'ml-watch' ? headline : undefined);
}

const mins = (v: number | undefined, max: number) => (v === undefined ? `${max} dk içinde olmaz` : `~${n0(Math.max(1, v))} dk`);

/** Havanın düzelme süresi ve sonraki ders kartları */
function airCards(r: ModelResult, th: Thresholds, time: string): Insight[] {
  const out: Insight[] = [];
  const warn = th.co2Warn;
  const clean = warn - CLEAN;
  const source = r.simulated ? 'bu simülasyonun 110 koşusundan' : 'gerçek derslik ölçümlerinden';
  if (r.lasts !== undefined || r.recovery) {
    const fast = r.recovery?.reduce((a, b) => ((b.clean ?? 99) < (a.clean ?? 99) ? b : a));
    out.push({
      id: 'ml-recovery',
      group: 'ventilation',
      icon: 'timer-sand',
      title: 'Hava kaç dakikada düzelir?',
      value: fast ? mins(fast.clean, 60) : 'Temiz',
      detail: `${fast ? `En hızlısı: ${fast.text.toLocaleLowerCase('tr-TR')}. ` : `CO₂ ${n0(r.now)} ppm. `}${r.lasts === undefined ? 'Temizlenen hava, pencereler kapansa da 90 dakikada bozulmaz.' : `Temizlenen hava, pencereler kapanınca ~${n0(r.lasts)} dakika dayanır.`}`,
      target: `Temiz: ${n0(clean)} ppm`,
      severity: r.recovery ? (r.now >= warn ? 'serious' : 'warning') : 'good',
      lines: r.recovery?.map((x) => ({
        text: `${x.text}: ${x.clean === undefined && (x.warn === undefined || r.now <= warn) ? '60 dakikada düzelmez' : [r.now > warn && `sınırın altına ${mins(x.warn, 60)}`, x.clean === undefined ? 'tam temizlenmez' : `temiz ${mins(x.clean, 60)}`].filter(Boolean).join(', ')}`,
        severity: x.clean !== undefined && x.clean <= 20 ? ('good' as const) : ('warning' as const),
      })),
      method: `Sınıfın kişi başına ne kadar CO₂ ürettiği ve havasını kapalıyken, pencere açıkken ne hızla yenilediği ${source} öğrenildi. Buradan CO₂ dakika dakika hesaplanır. Ara süresi de bununla seçilir: hava sınırın altındaysa 10 dakika; kötüyse 10, 15 ve 20 dakikadan havayı temizlemeye yeten en kısası.${time}`,
    });
  }
  if (r.next) {
    const ok = r.next.findIndex((v) => v === undefined);
    const name = (w: number) => (w === 0 ? 'Pencereler kapalı' : w === r.next!.length - 1 ? 'Bütün pencereler açık' : `${w} pencere açık`);
    out.push({
      id: 'ml-next',
      group: 'ventilation',
      icon: 'calendar-clock',
      title: 'Sonraki ders',
      value: ok === 0 ? 'Pencere gerekmez' : ok > 0 ? name(ok) : 'Pencere yetmez',
      detail: ok === 0 ? 'Teneffüsten sonra pencereler kapalıyken de sınır aşılmaz.' : ok > 0 ? `Teneffüste ve derste ${ok === r.next.length - 1 ? 'bütün pencereler' : `${ok} pencere`} açık kalırsa sınır aşılmaz.` : (r.next.at(-1) ?? 0) < 1 ? `${NEXT.rest} dakikalık teneffüs yetmiyor; sınıfı daha uzun havalandırın.` : 'Bütün pencereler açık olsa da sınır aşılır; derste ara verin.',
      severity: ok >= 0 ? 'good' : 'serious',
      lines: r.next.map((v, w) => ({ text: `${name(w)}: ${v === undefined ? 'sınır aşılmaz' : v < 1 ? 'sınır baştan aşılmış olur' : `${n0(v)}. dakikada aşılır`}`, severity: v === undefined ? ('good' as const) : ('serious' as const) })),
      method: `Şimdi ${NEXT.rest} dakika teneffüs verilip aynı kalabalıkla ${NEXT.lesson} dakika ders işlenirse ne olacağı hesaplanır.${time}`,
    });
  }
  return out;
}

/** Analiz sayfasında eğilim çizgisine dayanan CO₂ kartının yerine LSTM kartı, yanına ders kalitesi kartı gelir. */
export function modelCards(cards: Insight[], r: ModelResult | undefined, th: Thresholds): Insight[] {
  if (!r) return cards;
  const p = r.forecast[2];
  const t0 = r.points.at(-1)!.t;
  const time = r.simulated ? ' Süreler sınıf saatiyledir; simülasyon 20 kat hızlı aktığı için 20 dakika ekranda 1 dakikada geçer.' : '';
  const forecast: Insight = {
    id: 'co2-forecast',
    group: 'forecast',
    icon: 'molecule-co2',
    title: r.simulated ? 'CO₂ tahmini (LSTM + havalandırma hesabı)' : 'CO₂ tahmini (LSTM)',
    value: `~${ppm(p)} ppm`,
    detail: `20 dakika sonra beklenen değer. Şu an ${n0(r.now)} ppm${r.minutesToWarn !== undefined ? `; sınırın yaklaşık ${n0(Math.max(1, r.minutesToWarn))} dk sonra aşılması bekleniyor` : ''}.`,
    target: `Sınır: ${n0(th.co2Warn)} ppm`,
    severity: p >= th.co2Critical ? 'critical' : p >= th.co2Warn ? 'serious' : 'good',
    lines: [5, 10, 20].map((m, i) => ({ text: `${m} dk sonra: ~${ppm(r.forecast[i]!)} ppm`, severity: r.forecast[i]! >= th.co2Warn ? ('serious' as const) : ('good' as const) })),
    method: r.simulated
      ? `Son 30 dakikanın CO₂, sıcaklık, nem, pencere ve kişi değerlerini sırayla okuyan LSTM sinir ağı. 14 gerçek derslikle eğitildi, ardından bu simülasyonun verisiyle uyarlandı. Son 10 saniyenin tahminleri, öğrenilen havalandırma hesabıyla ortalanır.${time}`
      : 'Son 30 dakikanın CO₂, sıcaklık ve nem değerlerini sırayla okuyan LSTM sinir ağı; 14 gerçek derslikle eğitildi.',
    chart: { points: r.points, projection: [{ t: t0, v: r.now }, ...[5, 10, 20].map((m, i) => ({ t: t0 + m * MIN, v: r.forecast[i]! }))], threshold: th.co2Warn, thresholdLabel: `Sınır ${n0(th.co2Warn)}`, unit: 'ppm', minSpan: 500 },
  };
  const out = cards.filter((c) => c.id !== 'co2-forecast' && c.id !== 'temp-outlook');
  const [tNow, t20] = r.temp;
  const heat: Insight = {
    id: 'ml-temp',
    group: 'forecast',
    icon: 'thermometer',
    title: 'Sıcaklık tahmini (Random Forest)',
    value: `~${n1(t20)} °C`,
    detail: `20 dakika sonra beklenen değer. Şu an ${n1(tNow)} °C.`,
    target: `Uygun aralık: ${n0(th.tempMin)}–${n0(th.tempMax)} °C`,
    severity: t20 < th.tempMin || t20 > th.tempMax ? 'warning' : 'good',
    method: `Son 25 dakikanın sıcaklık değişimi, CO₂ değişimi, nem ve ${r.simulated ? 'pencere ve kişi sayısına' : 'saate'} bakan Random Forest; ${r.simulated ? 'bu simülasyonun verisiyle' : '14 gerçek derslikle'} eğitildi.${time}`,
  };
  const extra = [forecast, heat, ...airCards(r, th, time)];
  if (r.breakTime && r.lesson !== undefined) {
    const at = r.breakTime.wait;
    const line = r.focusPoints && r.focusPoints.length > 1 && r.focus !== undefined;
    extra.unshift({
      id: 'ml-break-time',
      group: 'forecast',
      icon: 'timer-sand',
      title: 'Ara zamanı (odak + ortam)',
      value: r.breakDue ? 'Şimdi' : r.breakAt !== undefined ? `~${r.breakAt}. dakika` : r.breakWait ? 'Hesaplanıyor' : 'Gerekmiyor',
      detail: `Ders ${n0(Math.floor(r.lesson))} dakikadır sürüyor. ${focusText(r)}`,
      severity: r.breakDue ? 'warning' : 'good',
      method: `Odak, ${r.focus === undefined ? 'kamera bağlı olmadığı için varsayımdır' : "Eren'in kamera modelinden gelir; bu dersin ölçümlerine regresyon doğrusu çekilir"}. Havayı LSTM ve havalandırma hesabı tahmin eder. Her dakika için derse devam etmenin getirisi (odak × hava × ısı) ile ara vermenin getirisi karşılaştırılır; aranın daha kazançlı olduğu ilk dakika seçilir. Sabit süre yoktur; yalnızca ${LESSON_MIN} dakikadan önce ara önerilmez.${time}`,
      ...(line
        ? {
            chart: {
              points: r.focusPoints!,
              projection: [0, 1].map((k) => ({ t: t0 + k * Math.min(30, Math.max(5, at ?? 30)) * MIN, v: Math.max(0, r.focus! - k * (r.focusDrop ?? 0) * Math.min(30, Math.max(5, at ?? 30))) })),
              threshold: Math.round(r.breakTime.limit),
              thresholdLabel: 'Ara sınırı',
              unit: 'puan',
              minSpan: 40,
            },
          }
        : {}),
    });
  }
  if (r.quality !== undefined)
    extra.push({
      id: 'ml-quality',
      group: 'forecast',
      icon: 'bullseye-arrow',
      title: 'Ders kalitesi (40 dk)',
      value: `${n1(r.quality)} puan`,
      detail: r.best ? `Böyle devam ederse ${n1(r.quality)}; "${titleOf(r.best)}" uygulanırsa ${n1(r.best.quality)} puan bekleniyor.` : r.focusBreak !== undefined ? `Böyle devam ederse ${n1(r.quality)}; ${r.focusBreak.breakLen} dakika ara verilirse ${n1(r.focusBreak.quality)} puan bekleniyor.` : 'Önümüzdeki 40 dakikada beklenen ortalama. Kaliteyi artıracak bir değişiklik yok.',
      method: `Kalite = odak × hava etkisi × ısı etkisi; ara verilen dakika 0 sayılır. ${focusText(r)} 10 dakikalık ara, kaybın %${n0(RECOVERY * 100)}'ünü geri getirir (Sharpe 2025).${time}`,
    });
  return [...extra, ...out];
}
