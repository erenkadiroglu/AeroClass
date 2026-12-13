import { slope, type Point } from '../analysis';
import type { Severity } from '../types';
import { MIN, linearFit, valueAt } from './series';

/**
 * Havalandırma etkinliği: pencere açıldıktan sonra CO₂'nin ne kadar ve ne hızla düştüğü, buradan da odanın
 * saatlik hava değişim sayısı (ACH).
 *
 * Hava değişim sayısı izleyici gaz azalma yöntemiyle (ASTM E741) hesaplanır: içeride CO₂ üretimi yokken
 * C(t) − C_dış = (C₀ − C_dış)·e^(−ACH·t). ln(C − C_dış)'nin zamana göre eğimi −ACH'dir. İçeride insanlar varken
 * üretim düşüşü yavaşlatır; bulunan değer gerçek hava değişiminin alt sınırıdır.
 */

/** Dış havanın CO₂ derişimi, ppm */
export const OUTDOOR_CO2 = 420;
/** Bir havalandırmanın değerlendirildiği en uzun süre */
export const VENT_EVAL_MS = 20 * MIN;
/** Bundan kısa açık kalan pencerede sonuç "ölçülüyor" olarak gösterilir */
export const VENT_MIN_MS = 2 * MIN;

export interface VentilationEvent {
  /** Pencerenin açıldığı an */
  start: number;
  /** Kapandığı an (hâlâ açıksa tanımsız) */
  end?: number;
  /** Değerlendirilen süre, ms (açık kalınan süre, en çok `VENT_EVAL_MS`) */
  spanMs: number;
  startCo2: number;
  endCo2: number;
  minCo2: number;
  /** Başlangıca göre düşüş, % (artı: düştü) */
  dropPct: number;
  /** Düşüş hızı, ppm/dk (artı: düşüyor) */
  ratePerMin: number;
  /** Saatlik hava değişim sayısı (alt sınır) */
  ach?: number;
  /** Değerlendirme için yeterli süre geçmedi */
  measuring: boolean;
}

/** ln(C − C_dış) doğrusunun eğiminden saatlik hava değişim sayısı. */
export function airChangeRate(points: Point[], outdoor = OUTDOOR_CO2): number | undefined {
  const use = points.filter((p) => p.v - outdoor > 30);
  if (use.length < 3 || use.at(-1)!.t - use[0]!.t < VENT_MIN_MS) return undefined;
  const t0 = use[0]!.t;
  const fit = linearFit(
    use.map((p) => (p.t - t0) / 3_600_000),
    use.map((p) => Math.log(p.v - outdoor)),
  );
  if (!fit) return undefined;
  const ach = -fit.a;
  return ach > 0 ? Math.min(ach, 60) : 0;
}

export interface AchLevel {
  label: string;
  severity: Severity;
}

/**
 * Sınıflar için hava değişim hedefi: saatte en az 5 (Harvard T.H. Chan "5 adımda sınıf havalandırma" rehberi;
 * ASHRAE 62.1'in 25–30 kişilik sınıf için öngördüğü dış hava debisi de buna yakındır).
 */
export function achLevel(ach: number): AchLevel {
  if (ach >= 5) return { label: 'Yeterli', severity: 'good' };
  if (ach >= 3) return { label: 'Sınırda', severity: 'warning' };
  return { label: 'Yetersiz', severity: 'serious' };
}

/**
 * Pencere açılışlarını bulur ve her biri için CO₂ düşüşünü hesaplar. `windows`: açık pencere sayısı.
 * Yalnızca açılış anı bilinen olaylar (öncesinde "kapalı" ölçümü olan) döner; en yenisi başta.
 */
export function ventilationEvents(co2: Point[], windows: Point[], now: number): VentilationEvent[] {
  const events: VentilationEvent[] = [];
  let i = 1;
  while (i < windows.length) {
    if (!(windows[i]!.v > 0 && windows[i - 1]!.v === 0)) {
      i++;
      continue;
    }
    const start = windows[i]!.t;
    let j = i + 1;
    while (j < windows.length && windows[j]!.v > 0) j++;
    const end = j < windows.length ? windows[j]!.t : undefined;
    i = j + 1;

    const evalEnd = Math.min(end ?? now, start + VENT_EVAL_MS);
    const startCo2 = valueAt(co2, start, 2 * MIN) ?? co2.find((p) => p.t >= start && p.t <= start + MIN)?.v;
    if (startCo2 === undefined) continue;
    const pts = [{ t: start, v: startCo2 }, ...co2.filter((p) => p.t > start && p.t <= evalEnd)];
    const spanMs = evalEnd - start;
    const measuring = spanMs < VENT_MIN_MS || pts.length < 3;
    const endCo2 = pts.at(-1)!.v;
    events.push({
      start,
      end,
      spanMs,
      startCo2,
      endCo2,
      minCo2: Math.min(...pts.map((p) => p.v)),
      dropPct: ((startCo2 - endCo2) / startCo2) * 100,
      ratePerMin: pts.length >= 2 ? -slope(pts) * MIN : 0,
      ach: measuring ? undefined : airChangeRate(pts),
      measuring,
    });
  }
  return events.reverse();
}
