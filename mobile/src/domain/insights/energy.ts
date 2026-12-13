import { slope, type Point } from '../analysis';
import { hvacMode, type HvacMode } from '../nodes';
import type { Thresholds } from '../types';
import { MIN, median, valueAt } from './series';

/**
 * Enerji: klima ve aydınlatmanın boşa çalıştığı süreler, klimanın odayı ne kadar etkili ısıttığı/soğuttuğu,
 * gün ışığının yeterli olup olmadığı.
 */

/** Tipik bir 24 000 BTU duvar/tavan klimasının elektrik gücü, kW */
export const HVAC_KW = 2.5;
/** Bir sınıfın genel aydınlatması (ör. 12 × 36 W floresan), kW */
export const LIGHTS_KW = 0.4;
/** Bir ölçüm bu kadar eskiyse o dakika için "bilinmiyor" sayılır */
const STALE_MS = 3 * MIN;

export interface EnergySeries {
  duct: Point[];
  /** Sınıf sıcaklığı (DS18B20 varsa o, yoksa DHT11) */
  room: Point[];
  /** Açık pencere sayısı */
  windows: Point[];
  people: Point[];
  lux: Point[];
}

export interface EnergyWaste {
  from: number;
  to: number;
  /** Klima çalışırken pencere açık geçen dakika */
  hvacWindowMin: number;
  /** Sınıf boşken klima çalışan dakika */
  emptyHvacMin: number;
  /** Sınıf boşken ışık yeterince aydınlık (ışık açık olabilir) geçen dakika */
  emptyLightsMin: number;
  /** Klimanın boşa çalıştığı toplam dakika (iki durum çakışınca bir kez sayılır) */
  hvacWasteMin: number;
  /** Tahmini boşa giden enerji, kWh (`HVAC_KW`, `LIGHTS_KW` varsayımlarıyla) */
  kWh: number;
  /** Verisi olan dakika sayısı */
  coveredMin: number;
}

/** `from`–`to` arasını dakika dakika tarar. Kişi sayısı bilinmeyen dakikada "boş sınıf" durumları sayılmaz. */
export function energyWaste(s: EnergySeries, th: Thresholds, from: number, to: number): EnergyWaste {
  const out: EnergyWaste = { from, to, hvacWindowMin: 0, emptyHvacMin: 0, emptyLightsMin: 0, hvacWasteMin: 0, kWh: 0, coveredMin: 0 };
  const first = Math.max(from, Math.min(...[s.duct, s.room, s.windows, s.people, s.lux].map((p) => p[0]?.t ?? Infinity)));
  for (let t = Math.ceil(first / MIN) * MIN; t <= to; t += MIN) {
    const duct = valueAt(s.duct, t, STALE_MS);
    const room = valueAt(s.room, t, STALE_MS);
    const w = valueAt(s.windows, t, Infinity);
    const people = valueAt(s.people, t, STALE_MS);
    const lux = valueAt(s.lux, t, STALE_MS);
    if (duct === undefined && people === undefined && lux === undefined) continue;
    out.coveredMin++;
    const mode = hvacMode(duct, room);
    const hvacOn = mode === 'heating' || mode === 'cooling';
    const open = (w ?? 0) > 0;
    const empty = people !== undefined && Math.round(people) === 0;
    if (hvacOn && open) out.hvacWindowMin++;
    if (hvacOn && empty) out.emptyHvacMin++;
    if (hvacOn && (open || empty)) out.hvacWasteMin++;
    if (empty && lux !== undefined && lux >= th.luxMin) out.emptyLightsMin++;
  }
  out.kWh = (out.hvacWasteMin / 60) * HVAC_KW + (out.emptyLightsMin / 60) * LIGHTS_KW;
  return out;
}

export interface HvacSession {
  mode: Exclude<HvacMode, 'idle'>;
  since: number;
  minutes: number;
  /** Menfez − sınıf, °C (anlık) */
  delta: number;
  /** Klima açıldığından beri sınıf sıcaklığındaki değişim, °C */
  roomChange: number;
  /** Sınıf sıcaklığının değişim hızı, °C/10 dk */
  ratePer10m: number;
  /** 15 dk'dan uzun çalıştıysa: oda beklenen yönde değişiyor mu */
  effective?: boolean;
}

/** Bu süre ve sonrasında klimanın etkisi değerlendirilir */
export const HVAC_JUDGE_MIN = 15;
/** Klima çalışırken oda en az bu hızla (°C/10 dk) ısınmalı ya da soğumalı */
export const HVAC_MIN_EFFECT_PER_10M = 0.2;

/** Klima şu an çalışıyorsa: ne zamandır çalıştığı ve odayı ne kadar etkilediği. En çok 3 saat geriye bakar. */
export function hvacSession(duct: Point[], room: Point[], now: number): HvacSession | undefined {
  const modeAt = (t: number) => hvacMode(valueAt(duct, t, STALE_MS), valueAt(room, t, STALE_MS));
  const mode = modeAt(now);
  if (mode !== 'heating' && mode !== 'cooling') return undefined;
  let since = now;
  for (let t = now - MIN; t >= now - 180 * MIN; t -= MIN) {
    if (modeAt(t) !== mode) break;
    since = t;
  }
  const roomPts = room.filter((p) => p.t >= since && p.t <= now);
  const roomStart = valueAt(room, since) ?? roomPts[0]?.v;
  const roomNow = valueAt(room, now);
  const ductNow = valueAt(duct, now);
  if (roomStart === undefined || roomNow === undefined || ductNow === undefined) return undefined;
  const minutes = (now - since) / MIN;
  const ratePer10m = roomPts.length >= 3 ? slope(roomPts) * 10 * MIN : 0;
  const effective =
    minutes >= HVAC_JUDGE_MIN
      ? mode === 'heating'
        ? ratePer10m >= HVAC_MIN_EFFECT_PER_10M
        : ratePer10m <= -HVAC_MIN_EFFECT_PER_10M
      : undefined;
  return { mode, since, minutes, delta: ductNow - roomNow, roomChange: roomNow - roomStart, ratePer10m, effective };
}

/** Işık açılınca/kapanınca aydınlıkta görülen en küçük ani değişim, lx */
export const LIGHT_STEP_LX = 120;
/** Basamağın iki yanında karşılaştırılan süre */
const STEP_SIDE_MS = 2 * MIN;

export interface LightingState {
  lux: number;
  /** Son algılanan ışık açma/kapama */
  lastSwitch?: { t: number; on: boolean; stepLx: number };
  /** Işıklar açık mı (bir açma algılandı ve sonra kapanmadı) */
  lightsOn?: boolean;
  /** Yapay ışığın katkısı çıkarıldığında kalan gün ışığı, lx */
  daylightLux?: number;
}

/**
 * Aydınlıktaki ani basamaklardan ışıkların açılıp kapandığını çıkarır (gün ışığı yavaş değişir, lamba bir anda).
 * Işık açıkken gün ışığı = anlık aydınlık − açılıştaki basamak.
 */
export function lightingState(lux: Point[]): LightingState | undefined {
  const last = lux.at(-1);
  if (!last) return undefined;
  let lastSwitch: LightingState['lastSwitch'];
  let lo = 0;
  for (let i = 1; i < lux.length; i++) {
    const t = lux[i]!.t;
    while (lux[lo]!.t < t - STEP_SIDE_MS) lo++;
    const before = median(lux.slice(lo, i).map((p) => p.v));
    let hi = i;
    while (hi < lux.length && lux[hi]!.t < t + STEP_SIDE_MS) hi++;
    const after = median(lux.slice(i, hi).map((p) => p.v));
    if (before === undefined || after === undefined) continue;
    const step = after - before;
    if (Math.abs(step) >= LIGHT_STEP_LX && lux[i]!.v - lux[i - 1]!.v !== 0 && Math.sign(lux[i]!.v - lux[i - 1]!.v) === Math.sign(step)) {
      lastSwitch = { t, on: step > 0, stepLx: Math.abs(step) };
      // Aynı basamağı tekrar saymamak için basamağın öbür yanına atla.
      while (i + 1 < lux.length && lux[i + 1]!.t < t + STEP_SIDE_MS) i++;
    }
  }
  if (!lastSwitch) return { lux: last.v };
  const lightsOn = lastSwitch.on;
  const daylightLux = lightsOn ? Math.max(0, last.v - lastSwitch.stepLx) : last.v;
  return { lux: last.v, lastSwitch, lightsOn, daylightLux };
}
