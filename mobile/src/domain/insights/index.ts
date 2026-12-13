import type { Point } from '../analysis';
import type { Evaluation } from '../evaluate';
import { HVAC_DELTA, nodeLabel } from '../nodes';
import { METRICS } from '../metrics';
import type { MetricKey, Severity, Telemetry, Thresholds } from '../types';
import { crowdForecast, modelPerPersonRate, perPersonCo2 } from './crowd';
import { energyWaste, hvacSession, lightingState } from './energy';
import { co2Forecast, tempOutlook } from './forecast';
import { adviceOutcomes, type AdviceSpan } from './outcome';
import { compareSides, findAnomalies, nodeReliability, stepCause, type NodeHistory, type NodeLinkStats } from './quality';
import { MIN, bucketize, clockText, durationText, fmt, joinSeries, mean, startOfDay, valueAt } from './series';
import { achLevel, ventilationEvents } from './ventilation';

export * from './crowd';
export * from './energy';
export * from './forecast';
export * from './outcome';
export * from './quality';
export * from './series';
export * from './ventilation';

/**
 * Veri işleme sonuçlarını ekranda gösterilecek kartlara dönüştürür. Mobil uygulama ve web paneli aynı kartları
 * gösterir; hesaplar yalnızca bu klasördeki saf fonksiyonlardadır (birim testli).
 */

/** Ölçüm dışı zaman serileri: açık pencere sayısı ve ortam skoru */
export type AuxKey = 'window' | 'score';
export type AuxSeries = Record<AuxKey, Point[]>;
export const emptyAux = (): AuxSeries => ({ window: [], score: [] });

export interface InsightInput {
  now: number;
  thresholds: Thresholds;
  telemetry?: Telemetry;
  /** Kameranın güncel kişi sayısı (bilinmiyorsa tanımsız) */
  people?: number;
  /** Ham ölçümler (son 30 dk) */
  history: Record<MetricKey, Point[]>;
  /** Dakikalık ortalamalar (son 24 sa) */
  minutely: Record<MetricKey, Point[]>;
  aux: AuxSeries;
  auxMinutely: AuxSeries;
  nodeHistory: NodeHistory;
  linkStats: Record<string, NodeLinkStats>;
  adviceSpans: AdviceSpan[];
  evaluation?: Evaluation;
}

export type InsightGroup = 'score' | 'forecast' | 'ventilation' | 'occupancy' | 'energy' | 'quality' | 'outcome';

export const INSIGHT_GROUPS: { key: InsightGroup; label: string; icon: string }[] = [
  { key: 'score', label: 'Ortam skoru', icon: 'gauge' },
  { key: 'forecast', label: 'Tahmin', icon: 'chart-timeline-variant' },
  { key: 'ventilation', label: 'Havalandırma', icon: 'weather-windy' },
  { key: 'occupancy', label: 'Doluluk', icon: 'account-group' },
  { key: 'energy', label: 'Enerji', icon: 'lightning-bolt-outline' },
  { key: 'quality', label: 'Veri kalitesi', icon: 'chip' },
  { key: 'outcome', label: 'Önerilerin sonucu', icon: 'check-decagram-outline' },
];

export interface InsightBar {
  label: string;
  /** 0–100 */
  value: number;
  note: string;
  severity: Severity;
}

export interface Insight {
  id: string;
  group: InsightGroup;
  icon: string;
  title: string;
  /** Kartın büyük değeri ("~18 dk", "%35") */
  value: string;
  detail: string;
  /** Yorumun rengi; bilgi kartında tanımsız */
  severity?: Severity;
  /** Hesap için henüz yeterli veri yok */
  pending?: boolean;
  /** Ek satırlar (düğüm düğüm, öneri öneri) */
  lines?: { text: string; severity?: Severity }[];
  /** Çubuklar (skor kırılımı) */
  bars?: InsightBar[];
  /** Küçük grafik */
  spark?: Point[];
  /** Eksenli grafik: geçmiş ölçümler, kesikli tahmin çizgisi ve eşik (CO₂ tahmini) */
  chart?: InsightChart;
  /** Önce/sonra karşılaştırması (havalandırma: pencere açılınca ve sonra CO₂) */
  compare?: InsightCompare[];
}

export interface InsightChart {
  points: Point[];
  /** Bugünkü hızla devam ederse (iki nokta: şimdi → ileri) */
  projection?: Point[];
  threshold?: number;
  thresholdLabel?: string;
  unit: string;
  /** Dikey eksenin en küçük aralığı (küçük oynamalar büyük dalga gibi görünmesin) */
  minSpan?: number;
}

export interface InsightCompare {
  label: string;
  value: number;
  display: string;
}

export type ScoreTrend = 'rising' | 'falling' | 'steady';

export interface ScoreHero {
  score: number;
  label: string;
  severity: Severity;
  headline: string;
  /** Son 10 dakikadaki değişim (puan); geçmiş yoksa tanımsız */
  delta?: number;
  trend?: ScoreTrend;
  /** Skordan düşen puanlar (en büyük ikisi ayrı, kalanı "Diğer") */
  losses: { label: string; loss: number; severity: Severity }[];
  /** En önemli öneri (iyi durumda tanımsız) */
  advice?: { title: string; detail: string; icon: string; severity: Severity };
}

/** Analiz ekranının üst paneli: skor, gidişatı, puan kayıpları ve en önemli öneri. */
export function scoreHero(ev: Evaluation | undefined, scores: Point[], now: number): ScoreHero | undefined {
  if (!ev || ev.score === null) return undefined;
  const sorted = [...ev.parts].filter((p) => p.loss >= 0.5).sort((a, b) => b.loss - a.loss);
  const losses = sorted.slice(0, 2).map((p) => ({ label: p.label, loss: Math.round(p.loss), severity: SUB_SEVERITY(p.sub) }));
  const rest = sorted.slice(2).reduce((a, p) => a + p.loss, 0);
  if (rest >= 0.5) losses.push({ label: 'Diğer', loss: Math.round(rest), severity: 'warning' });
  // Ciddi bir sorun skoru üst sınırla kestiyse, ölçüm kayıplarının ötesindeki pay ayrı gösterilir (çubuk 100'e tamamlanır)
  const capLoss = 100 - ev.score - losses.reduce((a, l) => a + l.loss, 0);
  if (ev.cap !== undefined && capLoss >= 1) losses.push({ label: 'Ciddi sorun sınırı', loss: Math.round(capLoss), severity: 'critical' });
  const recent = scores.filter((p) => p.t >= now - 12 * MIN && p.t <= now);
  const past = recent.find((p) => p.t >= now - 10 * MIN);
  const delta = past && recent.length >= 2 && now - past.t >= 3 * MIN ? ev.score - past.v : undefined;
  const trend: ScoreTrend | undefined = delta === undefined ? undefined : delta >= 3 ? 'rising' : delta <= -3 ? 'falling' : 'steady';
  const top = ev.advice.find((a) => a.severity !== 'good');
  return {
    score: ev.score,
    label: ev.scoreLabel,
    severity: ev.severity,
    headline: ev.headline,
    delta: delta === undefined ? undefined : Math.round(delta),
    trend,
    losses,
    advice: top ? { title: top.title, detail: top.detail, icon: top.icon, severity: top.severity } : undefined,
  };
}

const SUB_SEVERITY = (v: number): Severity => (v >= 80 ? 'good' : v >= 60 ? 'warning' : v >= 40 ? 'serious' : 'critical');

const minutesText = (m: number) => (m < 1 ? '1 dk içinde' : `~${fmt(m)} dk`);

/** Sık çizilen ekranlar için ağır serileri seyreltir (15 sn'lik ortalamalar) */
function thin(points: Point[], bucketMs = 15_000, minCount = 200): Point[] {
  if (points.length < minCount) return points;
  return [...bucketize(points, bucketMs).entries()].sort((a, b) => a[0] - b[0]).map(([k, v]) => ({ t: k * bucketMs + bucketMs / 2, v }));
}

function scoreCards(i: InsightInput): Insight[] {
  const ev = i.evaluation;
  const out: Insight[] = [];
  if (!ev || ev.score === null || !ev.parts.length) {
    out.push({ id: 'score-parts', group: 'score', icon: 'gauge', title: 'Skor kırılımı', value: '—', detail: 'Ölçüm gelince skorun hangi ölçümden puan kaybettiği burada görünür.', pending: true });
  } else {
    const sorted = [...ev.parts].sort((a, b) => b.loss - a.loss);
    const top = sorted[0]!;
    const detail =
      ev.cap !== undefined
        ? `Ciddi bir sorun olduğu için skor ${ev.cap} ile sınırlandı. En çok puan kaybettiren: ${top.label.toLocaleLowerCase('tr-TR')} (−${fmt(top.loss)}).`
        : top.loss >= 1
          ? `Skoru en çok ${top.label.toLocaleLowerCase('tr-TR')} düşürüyor (−${fmt(top.loss)} puan).`
          : 'Tüm ölçümler tam puan alıyor.';
    out.push({
      id: 'score-parts',
      group: 'score',
      icon: 'gauge',
      title: 'Skor kırılımı',
      value: String(ev.score),
      detail,
      severity: ev.severity === 'good' ? 'good' : ev.score >= 70 ? 'good' : ev.score >= 50 ? 'warning' : 'serious',
      bars: sorted.map((p) => ({
        label: p.label,
        value: p.sub,
        note: p.loss >= 0.5 ? `−${fmt(p.loss)}` : 'tam',
        severity: SUB_SEVERITY(p.sub),
      })),
    });
  }
  const scores = joinSeries(i.auxMinutely.score, i.aux.score).filter((p) => p.t >= i.now - 3 * 60 * MIN);
  if (scores.length >= 3) {
    const avg = mean(scores.map((p) => p.v))!;
    const low = scores.reduce((a, b) => (b.v < a.v ? b : a));
    out.push({
      id: 'score-history',
      group: 'score',
      icon: 'chart-areaspline',
      title: 'Skorun seyri (3 sa)',
      value: fmt(avg),
      detail: `Ortalama ${fmt(avg)}; en düşük ${fmt(low.v)} (${clockText(low.t)}).`,
      severity: avg >= 70 ? 'good' : avg >= 50 ? 'warning' : 'serious',
      spark: thin(scores, 60_000),
    });
  }
  return out;
}

function forecastCards(i: InsightInput, th: Thresholds): Insight[] {
  const out: Insight[] = [];
  const f = co2Forecast(i.history.co2, th);
  if (!f) {
    out.push({ id: 'co2-forecast', group: 'forecast', icon: 'molecule-co2', title: 'CO₂ tahmini', value: '—', detail: 'Tahmin için en az 3 dakikalık CO₂ ölçümü gerekli.', pending: true });
  } else {
    const rate = `${f.ratePerMin > 0 ? '+' : ''}${fmt(f.ratePerMin, 1)} ppm/dk`;
    let value: string;
    let detail: string;
    let severity: Severity = 'good';
    if (f.current >= th.co2Warn) {
      value = f.trend === 'falling' ? 'Düşüyor' : 'Eşik aşıldı';
      detail = `CO₂ ${fmt(f.current)} ppm, uyarı eşiğinin üstünde (${rate}).${f.minutesToCritical !== undefined ? ` Bu hızla ${minutesText(f.minutesToCritical)} sonra kritik eşik (${fmt(th.co2Critical)} ppm).` : ''}`;
      severity = f.trend === 'falling' ? 'warning' : 'serious';
    } else if (f.minutesToWarn !== undefined) {
      value = minutesText(f.minutesToWarn);
      detail = `CO₂ ${fmt(f.current)} ppm ve ${rate} yükseliyor; bu hızla ${minutesText(f.minutesToWarn)} sonra ${fmt(th.co2Warn)} ppm uyarı eşiği aşılır.`;
      severity = f.minutesToWarn <= 15 ? 'serious' : 'warning';
    } else {
      value = f.trend === 'rising' ? 'Yavaş artış' : f.trend === 'falling' ? 'Düşüyor' : 'Sabit';
      detail = `CO₂ ${fmt(f.current)} ppm (${rate}). Önümüzdeki 2 saatte eşik aşımı beklenmiyor.`;
    }
    // Grafik için 2 dakikalık ortalamalar (MQ-135'in kısa oynamaları çizgiyi bozmasın)
    const pts = thin(i.history.co2.filter((p) => p.t >= i.now - 30 * MIN), 2 * MIN, 0);
    const last = pts.at(-1);
    let projection: Point[] | undefined;
    if (last && f.ratePerMin > 0 && f.current < th.co2Critical) {
      const ahead = f.minutesToWarn !== undefined ? Math.min(60, Math.max(5, f.minutesToWarn * 1.15)) : 15;
      projection = [
        { t: last.t, v: f.current },
        { t: last.t + ahead * MIN, v: f.current + f.ratePerMin * ahead },
      ];
    }
    out.push({
      id: 'co2-forecast',
      group: 'forecast',
      icon: 'molecule-co2',
      title: 'CO₂ tahmini',
      value,
      detail,
      severity,
      chart: pts.length >= 2 ? { points: pts, projection, threshold: th.co2Warn, thresholdLabel: `Uyarı ${fmt(th.co2Warn)}`, unit: 'ppm', minSpan: 500 } : undefined,
    });
  }

  const roomPts = i.history.roomTemp.length >= 4 ? i.history.roomTemp : i.history.temp;
  const tOut = tempOutlook(roomPts, th);
  if (!tOut) {
    out.push({ id: 'temp-outlook', group: 'forecast', icon: 'thermometer', title: 'Sıcaklık gidişatı', value: '—', detail: 'Tahmin için en az 3 dakikalık sıcaklık ölçümü gerekli.', pending: true });
  } else {
    const rate = `${tOut.ratePer10m > 0 ? '+' : ''}${fmt(tOut.ratePer10m, 1)} °C/10 dk`;
    const range = `${fmt(th.tempMin)}–${fmt(th.tempMax)} °C`;
    let value: string;
    let detail: string;
    let severity: Severity = 'good';
    switch (tOut.state) {
      case 'in-range':
        value = tOut.minutesToLeave !== undefined ? minutesText(tOut.minutesToLeave) : 'Uygun';
        detail =
          tOut.minutesToLeave !== undefined
            ? `Sınıf ${fmt(tOut.current, 1)} °C (${rate}); bu hızla ${minutesText(tOut.minutesToLeave)} sonra konfor aralığının (${range}) dışına çıkar.`
            : `Sınıf ${fmt(tOut.current, 1)} °C, konfor aralığında (${range}) ve ${tOut.trend === 'steady' ? 'sabit' : 'yavaş değişiyor'}.`;
        severity = tOut.minutesToLeave !== undefined && tOut.minutesToLeave <= 30 ? 'warning' : 'good';
        break;
      case 'approaching':
        value = tOut.minutesToTarget !== undefined ? minutesText(tOut.minutesToTarget) : 'Yaklaşıyor';
        detail = `Sınıf ${fmt(tOut.current, 1)} °C (${rate}); ${tOut.minutesToTarget !== undefined ? `${minutesText(tOut.minutesToTarget)} sonra` : 'zamanla'} ${fmt(tOut.target!)} °C'ye ulaşır.`;
        severity = 'warning';
        break;
      case 'away':
        value = 'Uzaklaşıyor';
        detail = `Sınıf ${fmt(tOut.current, 1)} °C ve konfor aralığından (${range}) uzaklaşıyor (${rate}). Klimayı ya da pencereyi kontrol edin.`;
        severity = 'serious';
        break;
      case 'stuck':
        value = 'Değişmiyor';
        detail = `Sınıf ${fmt(tOut.current, 1)} °C, konfor aralığının (${range}) dışında ve düzelmiyor.`;
        severity = 'serious';
        break;
    }
    out.push({ id: 'temp-outlook', group: 'forecast', icon: 'thermometer', title: 'Sıcaklık gidişatı', value, detail, severity });
  }
  return out;
}

function ventilationCards(i: InsightInput, co2All: Point[], windowsAll: Point[]): Insight[] {
  const out: Insight[] = [];
  if (!windowsAll.length) {
    out.push({ id: 'ventilation', group: 'ventilation', icon: 'window-open-variant', title: 'Havalandırma etkinliği', value: '—', detail: 'Pencere sensörlerinden veri gelmedi.', pending: true });
    return out;
  }
  const events = ventilationEvents(co2All, windowsAll, i.now).filter((e) => e.start >= i.now - 24 * 60 * MIN);
  const last = events[0];
  if (!last) {
    out.push({
      id: 'ventilation',
      group: 'ventilation',
      icon: 'window-open-variant',
      title: 'Havalandırma etkinliği',
      value: '—',
      detail: 'Pencere açıldığında CO₂\'nin ne kadar ve ne hızla düştüğü burada ölçülür.',
      pending: true,
    });
  } else if (last.measuring) {
    out.push({
      id: 'ventilation',
      group: 'ventilation',
      icon: 'window-open-variant',
      title: 'Havalandırma etkinliği',
      value: 'Ölçülüyor',
      detail: `Pencere açıldı (${clockText(last.start)}); etkisini ölçmek için en az 2 dakika gerekli.`,
      pending: true,
    });
  } else {
    const dur = durationText(last.spanMs);
    const sev: Severity = last.dropPct >= 20 ? 'good' : last.dropPct >= 8 ? 'warning' : 'serious';
    out.push({
      id: 'ventilation',
      group: 'ventilation',
      icon: 'window-open-variant',
      title: 'Havalandırma etkinliği',
      value: last.dropPct >= 0 ? `%${fmt(last.dropPct)} düşüş` : 'Düşmedi',
      detail: `Pencere açıldı (${clockText(last.start)})${last.end ? ` ve ${durationText(last.end - last.start)} açık kaldı` : ' ve hâlâ açık'}. ${dur} içinde CO₂ ${fmt(last.startCo2)} → ${fmt(last.endCo2)} ppm (${fmt(Math.max(0, last.ratePerMin), 0)} ppm/dk).`,
      severity: sev,
      compare: [
        { label: 'Açılınca', value: last.startCo2, display: `${fmt(last.startCo2)} ppm` },
        { label: `${dur} sonra`, value: last.endCo2, display: `${fmt(last.endCo2)} ppm` },
      ],
      lines:
        events.length > 1
          ? events.slice(1, 4).map((e) => ({
              text: `${clockText(e.start)} · ${durationText(e.spanMs)} · %${fmt(e.dropPct)} düşüş${e.ach !== undefined ? ` · ${fmt(e.ach, 1)} hava değişimi/sa` : ''}`,
              severity: e.measuring ? undefined : e.dropPct >= 20 ? 'good' : 'warning',
            }))
          : undefined,
    });
  }
  const withAch = events.find((e) => e.ach !== undefined);
  if (!withAch) {
    out.push({
      id: 'ach',
      group: 'ventilation',
      icon: 'autorenew',
      title: 'Hava değişim hızı',
      value: '—',
      detail: 'Pencere en az 2 dakika açık kaldığında, CO₂\'nin düşüş eğrisinden odanın havasının saatte kaç kez yenilendiği hesaplanır.',
      pending: true,
    });
  } else {
    const lvl = achLevel(withAch.ach!);
    out.push({
      id: 'ach',
      group: 'ventilation',
      icon: 'autorenew',
      title: 'Hava değişim hızı',
      value: `${fmt(withAch.ach!, 1)} /sa`,
      detail: `${clockText(withAch.start)} havalandırmasında oda havası saatte ~${fmt(withAch.ach!, 1)} kez yenilendi: ${lvl.label.toLocaleLowerCase('tr-TR')}. Sınıflar için hedef saatte en az 5. Hesap: ln(CO₂ − 420 ppm) eğrisinin eğimi (izleyici gaz yöntemi); içeride insan varken gerçek değer bundan biraz yüksektir.`,
      severity: lvl.severity,
    });
  }
  return out;
}

function occupancyCards(i: InsightInput, th: Thresholds, co2All: Point[], windowsAll: Point[]): Insight[] {
  const out: Insight[] = [];
  const peopleAll = joinSeries(i.minutely.people, i.history.people);
  const est = perPersonCo2(co2All, peopleAll, windowsAll);
  const model = modelPerPersonRate();
  if (!est) {
    out.push({
      id: 'per-person',
      group: 'occupancy',
      icon: 'account-arrow-up-outline',
      title: 'Kişi başı CO₂ katkısı',
      value: '—',
      detail: `Pencereler kapalıyken en az 10 dakika kişi sayısı ve CO₂ ölçümü gerekli. Fiziksel modele göre (150 m³ sınıf) kişi başına ~${fmt(model, 1)} ppm/dk beklenir.`,
      pending: true,
    });
  } else {
    out.push({
      id: 'per-person',
      group: 'occupancy',
      icon: 'account-arrow-up-outline',
      title: 'Kişi başı CO₂ katkısı',
      value: `${fmt(est.ppmPerPersonMin, 1)} ppm/dk`,
      detail: `Pencereler kapalıyken ölçülen ${est.n} dakikadan: her kişi CO₂'yi dakikada ~${fmt(est.ppmPerPersonMin, 1)} ppm artırıyor${est.r !== undefined ? ` (r = ${fmt(est.r, 2)})` : ''}. Fiziksel model (150 m³, kişi başı 0,0052 L/sn) ${fmt(model, 1)} ppm/dk öngörür; fark odanın gerçek hacmini ve sızıntıyı gösterir.`,
      severity: undefined,
    });
  }
  const t = i.telemetry;
  const cf = crowdForecast(i.people, t && !t.warmup ? t.co2 : undefined, !!t?.window, th, est);
  if (!cf) {
    out.push({
      id: 'crowd-forecast',
      group: 'occupancy',
      icon: 'account-group',
      title: 'Kalabalığın etkisi',
      value: '—',
      detail: i.people === 0 ? 'Sınıf boş.' : 'Kişi sayısı ya da CO₂ ölçümü bilinmiyor (kamera servisi çalışmalı).',
      pending: i.people !== 0,
    });
  } else {
    const basis = cf.source === 'measured' ? 'bu sınıfta ölçülen katsayıyla' : 'fiziksel modelle';
    out.push({
      id: 'crowd-forecast',
      group: 'occupancy',
      icon: 'account-group',
      title: 'Kalabalığın etkisi',
      value: cf.windowsOpen ? 'Pencere açık' : cf.minutesToWarn !== undefined ? minutesText(cf.minutesToWarn) : `+${fmt(cf.ratePerMin)} ppm/dk`,
      detail: cf.windowsOpen
        ? `${cf.people} kişi dakikada ~${fmt(cf.ratePerMin)} ppm CO₂ ekliyor; pencere açık olduğu için seyreliyor.`
        : cf.minutesToWarn !== undefined
          ? `${cf.people} kişiyle pencereler kapalı kalırsa CO₂ dakikada ~${fmt(cf.ratePerMin)} ppm artar ve ${minutesText(cf.minutesToWarn)} sonra ${fmt(th.co2Warn)} ppm aşılır (${basis}).`
          : `${cf.people} kişi dakikada ~${fmt(cf.ratePerMin)} ppm CO₂ ekliyor (${basis}).`,
      severity: !cf.windowsOpen && cf.minutesToWarn !== undefined && cf.minutesToWarn <= 20 ? 'warning' : undefined,
    });
  }
  return out;
}

function energyCards(i: InsightInput, th: Thresholds, windowsAll: Point[]): Insight[] {
  const out: Insight[] = [];
  const roomRaw = i.history.roomTemp.length ? i.history.roomTemp : i.history.temp;
  const roomMin = i.minutely.roomTemp.length ? i.minutely.roomTemp : i.minutely.temp;
  const duct = joinSeries(i.minutely.ductTemp, i.history.ductTemp);
  const room = joinSeries(roomMin, roomRaw);
  const people = joinSeries(i.minutely.people, i.history.people);
  const lux = joinSeries(i.minutely.lux, i.history.lux);

  const w = energyWaste({ duct, room, windows: windowsAll, people, lux }, th, startOfDay(i.now), i.now);
  if (!w.coveredMin) {
    out.push({ id: 'energy-waste', group: 'energy', icon: 'lightning-bolt-outline', title: 'Bugünkü enerji israfı', value: '—', detail: 'Bugün henüz ölçüm yok.', pending: true });
  } else {
    const lines: Insight['lines'] = [
      { text: `Klima çalışırken pencere açık: ${durationText(w.hvacWindowMin * MIN)}`, severity: w.hvacWindowMin ? 'warning' : 'good' },
      { text: `Sınıf boşken klima çalıştı: ${durationText(w.emptyHvacMin * MIN)}`, severity: w.emptyHvacMin ? 'warning' : 'good' },
      { text: `Sınıf boşken ışıklar açık (aydınlık ≥ ${fmt(th.luxMin)} lx): ${durationText(w.emptyLightsMin * MIN)}`, severity: w.emptyLightsMin ? 'warning' : 'good' },
    ];
    const total = w.hvacWasteMin + w.emptyLightsMin;
    out.push({
      id: 'energy-waste',
      group: 'energy',
      icon: 'lightning-bolt-outline',
      title: 'Bugünkü enerji israfı',
      value: total ? `≈ ${fmt(w.kWh, 1)} kWh` : 'Yok',
      detail: `Bugün ölçülen ${durationText(w.coveredMin * MIN)} içinde. Tahmin ${fmt(2.5, 1)} kW klima ve ${fmt(0.4, 1)} kW aydınlatma varsayımıyla; kişi sayısı bilinmeyen dakikalar "boş sınıf" sayılmaz.`,
      severity: w.kWh >= 1 ? 'serious' : total ? 'warning' : 'good',
      lines,
    });
  }

  const s = hvacSession(duct, room, i.now);
  if (!duct.length) {
    out.push({ id: 'hvac', group: 'energy', icon: 'air-conditioner', title: 'Klima verimliliği', value: '—', detail: 'Menfez sensöründen veri gelmedi.', pending: true });
  } else if (!s) {
    const ductNow = valueAt(duct, i.now, 3 * MIN);
    const roomNow = valueAt(room, i.now, 3 * MIN);
    if (ductNow === undefined || roomNow === undefined) {
      out.push({
        id: 'hvac',
        group: 'energy',
        icon: 'air-conditioner',
        title: 'Klima verimliliği',
        value: '—',
        detail: `${ductNow === undefined ? 'Menfez' : 'Sınıf'} sıcaklığı son 3 dakikadır gelmiyor; klimanın durumu bilinmiyor.`,
        pending: true,
      });
    } else {
      const d = ductNow - roomNow;
      out.push({
        id: 'hvac',
        group: 'energy',
        icon: 'air-conditioner',
        title: 'Klima verimliliği',
        value: 'Kapalı',
        detail: `Menfez ${fmt(ductNow, 1)} °C, sınıf ${fmt(roomNow, 1)} °C (fark ${d > 0 ? '+' : d < 0 ? '−' : ''}${fmt(Math.abs(d), 1)} °C). Klimanın çalışıyor sayılması için menfez sınıftan en az ${fmt(HVAC_DELTA)} °C sıcak ya da soğuk olmalı.`,
      });
    }
  } else {
    const verb = s.mode === 'heating' ? 'ısıtıyor' : 'soğutuyor';
    const change = `${s.roomChange > 0 ? '+' : ''}${fmt(s.roomChange, 1)} °C`;
    const judge =
      s.effective === undefined
        ? `Etkisi ${Math.ceil(15 - s.minutes)} dk sonra değerlendirilecek.`
        : s.effective
          ? 'Klima odayı etkili şekilde değiştiriyor.'
          : `Klima ${Math.round(s.minutes)} dk'dır çalışıyor ama sınıf yeterince ${s.mode === 'heating' ? 'ısınmıyor' : 'soğumuyor'}: pencere açık olabilir, kapı açık kalmış olabilir ya da filtre tıkalı olabilir.`;
    out.push({
      id: 'hvac',
      group: 'energy',
      icon: 'air-conditioner',
      title: 'Klima verimliliği',
      value: change,
      detail: `Klima ${durationText(s.minutes * MIN)} süredir ${verb} (menfez − sınıf: ${fmt(s.delta, 1)} °C). O zamandan beri sınıf ${change} değişti (${fmt(s.ratePer10m, 1)} °C/10 dk). ${judge}`,
      severity: s.effective === false ? 'serious' : s.effective ? 'good' : undefined,
    });
  }

  const light = lightingState(thin(i.history.lux));
  if (!light) {
    out.push({ id: 'daylight', group: 'energy', icon: 'white-balance-sunny', title: 'Gün ışığı', value: '—', detail: 'Işık sensöründen veri gelmedi.', pending: true });
  } else if (light.lightsOn === undefined) {
    out.push({
      id: 'daylight',
      group: 'energy',
      icon: 'white-balance-sunny',
      title: 'Gün ışığı',
      value: `${fmt(light.lux)} lx`,
      detail: 'Son 30 dakikada ışıkların açılıp kapandığı görülmedi. Işıklar açılıp kapandığında aydınlıktaki ani değişimden gün ışığının payı hesaplanır.',
    });
  } else if (light.lightsOn) {
    const enough = light.daylightLux! >= th.luxMin;
    out.push({
      id: 'daylight',
      group: 'energy',
      icon: 'white-balance-sunny',
      title: 'Gün ışığı',
      value: enough ? 'Işıklar gereksiz' : 'Işıklar gerekli',
      detail: enough
        ? `Işıklar açıldı (${clockText(light.lastSwitch!.t)}, +${fmt(light.lastSwitch!.stepLx)} lx). Onlar olmadan da ~${fmt(light.daylightLux!)} lx gün ışığı var; ${fmt(th.luxMin)} lx yeterli. Işıkları kapatabilirsiniz.`
        : `Işıklar açık (+${fmt(light.lastSwitch!.stepLx)} lx). Gün ışığı tek başına ~${fmt(light.daylightLux!)} lx; ${fmt(th.luxMin)} lx için ışıklar gerekli.`,
      severity: enough ? 'warning' : 'good',
    });
  } else {
    out.push({
      id: 'daylight',
      group: 'energy',
      icon: 'white-balance-sunny',
      title: 'Gün ışığı',
      value: `${fmt(light.lux)} lx`,
      detail: `Işıklar kapandı (${clockText(light.lastSwitch!.t)}); şu an yalnızca gün ışığı var${light.lux < th.luxMin ? `, ${fmt(th.luxMin)} lx'in altında: ışıkları açın` : ' ve yeterli'}.`,
      severity: light.lux < th.luxMin ? 'warning' : 'good',
    });
  }
  return out;
}

function qualityCards(i: InsightInput): Insight[] {
  const out: Insight[] = [];
  const anomalies = findAnomalies(i.nodeHistory);
  const spikes = anomalies.filter((a) => a.kind === 'spike');
  const steps = anomalies.filter((a) => a.kind === 'step');
  const anomalyLine = (a: (typeof anomalies)[number]) => {
    const m = METRICS[a.metric];
    const d = `${a.delta > 0 ? '+' : '−'}${fmt(Math.abs(a.delta), m.decimals)} ${m.unit}`;
    return a.kind === 'spike'
      ? { text: `${clockText(a.t)} · ${nodeLabel(a.node)} ${m.label.toLocaleLowerCase('tr-TR')} ${d} sıçrayıp geri döndü: sensör gürültüsü`, severity: 'warning' as Severity }
      : { text: `${clockText(a.t)} · ${nodeLabel(a.node)} ${m.label.toLocaleLowerCase('tr-TR')} ${d}: ${stepCause(a.metric, a.delta)}` };
  };
  out.push({
    id: 'anomalies',
    group: 'quality',
    icon: 'pulse',
    title: 'Ani değişimler (30 dk)',
    value: anomalies.length ? `${spikes.length} gürültü · ${steps.length} olay` : 'Yok',
    detail: anomalies.length
      ? 'Tek ölçümlük sıçrayıp geri dönen değerler sensör gürültüsüdür ve kararlarda dikkate alınmamalı; yeni seviyede kalan değişimler gerçek olaylardır.'
      : 'Son 30 dakikada ani sıçrama ya da basamak görülmedi.',
    severity: spikes.length >= 3 ? 'warning' : 'good',
    lines: anomalies.slice(0, 5).map(anomalyLine),
  });

  const sides = compareSides(i.nodeHistory);
  if (!sides.length) {
    out.push({ id: 'sides', group: 'quality', icon: 'compare-horizontal', title: 'Sol ↔ Sağ karşılaştırması', value: '—', detail: 'Aynı ölçümü yapan iki düğümden de veri gerekli.', pending: true });
  } else {
    const diff = sides.filter((s) => s.verdict !== 'same');
    out.push({
      id: 'sides',
      group: 'quality',
      icon: 'compare-horizontal',
      title: 'Sol ↔ Sağ karşılaştırması',
      value: diff.length ? `${diff.length} fark` : 'Tutarlı',
      detail: 'Sınıfın iki yanındaki aynı tür sensörlerin son 10 dakikalık ortalamaları karşılaştırılır.',
      severity: diff.some((s) => s.verdict === 'offset') ? 'warning' : 'good',
      lines: sides.map((s) => ({ text: `${METRICS[s.metric].label}: ${s.text}`, severity: s.severity })),
    });
  }

  const rel = nodeReliability(i.linkStats, i.now);
  if (!rel.length) {
    out.push({ id: 'reliability', group: 'quality', icon: 'access-point-network', title: 'Düğüm güvenilirliği', value: '—', detail: 'Sensör düğümlerinden henüz paket gelmedi.', pending: true });
  } else {
    const minUp = Math.min(...rel.map((r) => r.uptimePct));
    out.push({
      id: 'reliability',
      group: 'quality',
      icon: 'access-point-network',
      title: 'Düğüm güvenilirliği',
      value: `%${fmt(minUp, minUp >= 99.95 ? 0 : 1)}`,
      detail: 'Bu cihaz bağlı kaldığı süre boyunca düğümlerin bağlantıda kalma oranı ve Wi-Fi sinyal gücü (en düşük oran gösterilir).',
      severity: rel.reduce<Severity>((s, r) => (r.severity === 'serious' ? 'serious' : s === 'serious' ? s : r.severity === 'warning' ? 'warning' : s), 'good'),
      lines: rel.map((r) => ({
        text: `${r.label}: %${fmt(r.uptimePct, 1)} bağlı · ${r.drops} kesinti${r.rssiAvg !== undefined ? ` · sinyal ${r.signal} (${fmt(r.rssiAvg)} dBm)` : ''} · ${durationText(r.observedMs)} izlendi`,
        severity: r.severity,
      })),
    });
  }
  return out;
}

const OUTCOME_TEXT = { followed: 'uygulandı', resolved: 'kendiliğinden düzeldi', ignored: 'uygulanmadı', pending: 'bekleniyor' } as const;
const OUTCOME_SEVERITY: Record<keyof typeof OUTCOME_TEXT, Severity | undefined> = {
  followed: 'good',
  resolved: undefined,
  ignored: 'warning',
  pending: undefined,
};

function outcomeCards(i: InsightInput, th: Thresholds, co2All: Point[], windowsAll: Point[]): Insight[] {
  const room = joinSeries(i.minutely.roomTemp.length ? i.minutely.roomTemp : i.minutely.temp, i.history.roomTemp.length ? i.history.roomTemp : i.history.temp);
  const outcomes = adviceOutcomes(
    i.adviceSpans,
    {
      co2: co2All,
      temp: joinSeries(i.minutely.temp, i.history.temp),
      noise: i.history.noise,
      lux: joinSeries(i.minutely.lux, i.history.lux),
      duct: joinSeries(i.minutely.ductTemp, i.history.ductTemp),
      room,
      windows: windowsAll,
    },
    th,
    i.now,
  );
  if (!outcomes.length) {
    return [
      {
        id: 'outcomes',
        group: 'outcome',
        icon: 'check-decagram-outline',
        title: 'Önerilerin sonucu',
        value: '—',
        detail: 'Uygulama bir şey önerdiğinde (ör. "pencereyi açın") önerinin uygulanıp uygulanmadığı ve sonucu burada izlenir.',
        pending: true,
      },
    ];
  }
  const decided = outcomes.filter((o) => o.status === 'followed' || o.status === 'ignored');
  const followed = decided.filter((o) => o.status === 'followed').length;
  return [
    {
      id: 'outcomes',
      group: 'outcome',
      icon: 'check-decagram-outline',
      title: 'Önerilerin sonucu',
      value: decided.length ? `${followed}/${decided.length} uygulandı` : 'İzleniyor',
      detail: 'Öneriden sonraki 30 dakikada beklenen eylem (pencere, ışık, klima) yapıldı mı ve ölçümler düzeldi mi.',
      severity: decided.length ? (followed / decided.length >= 0.5 ? 'good' : 'warning') : undefined,
      lines: outcomes.slice(0, 6).map((o) => ({
        text: `${clockText(o.span.start)} · ${o.span.title} → ${OUTCOME_TEXT[o.status]}${o.actedAt && o.status === 'followed' ? ` (${durationText(o.actedAt - o.span.start)} sonra)` : ''}${o.effect ? `; ${o.effect}` : ''}`,
        severity: OUTCOME_SEVERITY[o.status],
      })),
    },
  ];
}

/** Tüm içgörü kartları, `INSIGHT_GROUPS` sırasıyla. */
export function computeInsights(i: InsightInput): Insight[] {
  const th = i.thresholds;
  const co2All = joinSeries(i.minutely.co2, i.history.co2);
  const windowsAll = joinSeries(i.auxMinutely.window, i.aux.window);
  return [
    ...scoreCards(i),
    ...forecastCards(i, th),
    ...ventilationCards(i, co2All, windowsAll),
    ...occupancyCards(i, th, co2All, windowsAll),
    ...energyCards(i, th, windowsAll),
    ...qualityCards(i),
    ...outcomeCards(i, th, co2All, windowsAll),
  ];
}

