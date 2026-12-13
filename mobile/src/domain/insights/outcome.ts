import type { Point } from '../analysis';
import type { Advice } from '../evaluate';
import { hvacMode } from '../nodes';
import type { Severity, Thresholds } from '../types';
import { durationText, MIN, valueAt } from './series';

/**
 * Önerinin sonucu: uygulama "pencereyi açın" dedikten sonra pencere açıldı mı, açıldıysa CO₂ ne kadar düştü?
 * Öneriler zaman aralıkları (`AdviceSpan`) olarak kaydedilir; sonuç ölçüm geçmişinden çıkarılır. Böylece
 * sistemin geri bildiriminin işe yarayıp yaramadığı da ölçülmüş olur (kapalı döngü).
 */

export interface AdviceSpan {
  id: string;
  title: string;
  severity: Severity;
  start: number;
  /** Önerinin ortadan kalktığı an (hâlâ geçerliyse tanımsız) */
  end?: number;
}

/** Saklanan en fazla öneri aralığı */
export const MAX_SPANS = 40;
/** Bu önerilerin sonucu izlenmez (bilgi amaçlı, kullanıcıdan bir şey istemeyenler) */
const UNTRACKED = new Set(['all-good', 'no-data', 'warmup', 'stale']);

/** Etkin önerilere göre aralık listesini günceller: yeni öneri açılır, kaybolan öneri kapanır. */
export function trackAdvice(spans: AdviceSpan[], advice: Advice[], now: number): AdviceSpan[] {
  const active = new Map(advice.filter((a) => a.severity !== 'good' && !UNTRACKED.has(a.id)).map((a) => [a.id, a]));
  let changed = false;
  const next = spans.map((s) => {
    if (s.end === undefined && !active.has(s.id)) {
      changed = true;
      return { ...s, end: now };
    }
    return s;
  });
  const open = new Set(next.filter((s) => s.end === undefined).map((s) => s.id));
  for (const [id, a] of active) {
    if (open.has(id)) continue;
    changed = true;
    next.push({ id, title: a.title, severity: a.severity, start: now });
  }
  return changed ? next.slice(-MAX_SPANS) : spans;
}

export interface OutcomeSeries {
  co2: Point[];
  temp: Point[];
  noise: Point[];
  lux: Point[];
  duct: Point[];
  room: Point[];
  /** Açık pencere sayısı */
  windows: Point[];
}

type ActionKind = 'window-open' | 'window-close' | 'lights-off' | 'lights-on' | 'hvac-off' | 'level';

interface Rule {
  ids: RegExp;
  action: ActionKind;
  /** Kullanıcının yapması beklenen */
  expect: string;
}

const RULES: Rule[] = [
  { ids: /^co2-(warn|critical|rising|forecast)$/, action: 'window-open', expect: 'pencere açılması' },
  { ids: /^(window-close|hvac-window|empty-window)$/, action: 'window-close', expect: 'pencerenin kapatılması' },
  { ids: /^empty-lights$/, action: 'lights-off', expect: 'ışıkların kapatılması' },
  { ids: /^lux-low$/, action: 'lights-on', expect: 'ışıkların açılması' },
  { ids: /^empty-hvac$/, action: 'hvac-off', expect: 'klimanın kapatılması' },
  { ids: /^(temp-high|temp-low|noise-warn|noise-critical)$/, action: 'level', expect: 'değerin normale dönmesi' },
];

/** Bu süre içinde yapılan eylem öneriye bağlanır */
export const ACTION_WINDOW_MS = 30 * MIN;
/** Eylemden sonra etkinin ölçüldüğü süre */
export const EFFECT_MS = 10 * MIN;

export interface AdviceOutcome {
  span: AdviceSpan;
  expect: string;
  /** followed: öneri uygulandı · resolved: kendiliğinden düzeldi · ignored: uygulanmadı · pending: bekleniyor */
  status: 'followed' | 'resolved' | 'ignored' | 'pending';
  actedAt?: number;
  /** "CO₂ 10 dk'da %28 düştü" gibi etki özeti */
  effect?: string;
}

const fmtPct = (v: number) => `%${Math.round(v).toLocaleString('tr-TR')}`;

function firstTime(from: number, to: number, cond: (t: number) => boolean, stepMs = 15_000): number | undefined {
  for (let t = from; t <= to; t += stepMs) if (cond(t)) return t;
  return undefined;
}

/** İzlenen önerilerin sonuçları; en yenisi başta. */
export function adviceOutcomes(spans: AdviceSpan[], s: OutcomeSeries, th: Thresholds, now: number): AdviceOutcome[] {
  const out: AdviceOutcome[] = [];
  for (const span of spans) {
    const rule = RULES.find((r) => r.ids.test(span.id));
    if (!rule) continue;
    const until = Math.min(now, span.start + ACTION_WINDOW_MS, (span.end ?? now) + MIN);
    const w = (t: number) => valueAt(s.windows, t) ?? 0;
    const startLux = valueAt(s.lux, span.start);
    let actedAt: number | undefined;
    switch (rule.action) {
      case 'window-open':
        actedAt = w(span.start) > 0 ? undefined : firstTime(span.start, until, (t) => w(t) > 0);
        break;
      case 'window-close':
        actedAt = firstTime(span.start, until, (t) => w(t) === 0);
        break;
      case 'lights-off':
        actedAt = startLux === undefined ? undefined : firstTime(span.start, until, (t) => (valueAt(s.lux, t) ?? startLux) < startLux * 0.5);
        break;
      case 'lights-on':
        actedAt = firstTime(span.start, until, (t) => (valueAt(s.lux, t) ?? 0) >= th.luxMin);
        break;
      case 'hvac-off':
        actedAt = firstTime(span.start, until, (t) => hvacMode(valueAt(s.duct, t), valueAt(s.room, t)) === 'idle');
        break;
      case 'level':
        actedAt = span.end;
        break;
    }

    let effect: string | undefined;
    if (actedAt !== undefined && rule.action === 'window-open') {
      const c0 = valueAt(s.co2, actedAt);
      const t1 = Math.min(now, actedAt + EFFECT_MS);
      const c1 = valueAt(s.co2, t1);
      if (c0 !== undefined && c1 !== undefined && t1 - actedAt >= 2 * MIN) {
        const pct = ((c0 - c1) / c0) * 100;
        effect = pct > 0 ? `CO₂ ${Math.round((t1 - actedAt) / MIN)} dk'da ${fmtPct(pct)} düştü` : 'CO₂ düşmedi';
      }
    } else if (actedAt !== undefined && rule.action === 'level' && span.end !== undefined) {
      effect = `${durationText(span.end - span.start)} içinde normale döndü`;
    }

    let status: AdviceOutcome['status'];
    if (rule.action !== 'level' && actedAt !== undefined) status = 'followed';
    else if (span.end !== undefined) status = 'resolved';
    else status = now - span.start >= 15 * MIN ? 'ignored' : 'pending';
    out.push({ span, expect: rule.expect, status, actedAt, effect });
  }
  return out.sort((a, b) => b.span.start - a.span.start);
}
