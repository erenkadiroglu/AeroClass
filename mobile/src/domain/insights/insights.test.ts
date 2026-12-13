import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import type { Point } from '../analysis';
import { comfortScore, scoreBreakdown, type Advice } from '../evaluate';
import { DEFAULT_THRESHOLDS as TH } from '../thresholds';
import type { Telemetry } from '../types';
import {
  MIN,
  adviceOutcomes,
  airChangeRate,
  co2Forecast,
  compareSides,
  computeInsights,
  crowdForecast,
  emptyAux,
  energyWaste,
  findAnomalies,
  hvacSession,
  joinSeries,
  lightingState,
  modelPerPersonRate,
  nodeReliability,
  perPersonCo2,
  scoreHero,
  tempOutlook,
  trackAdvice,
  updateLinkStats,
  valueAt,
  ventilationEvents,
} from './index';

const T0 = 1_765_399_980_000; // dakika başı
const SEC = 1000;
/** f(dakika) → değer; `stepMs` aralıklı noktalar */
const gen = (minutes: number, f: (m: number) => number, stepMs = 10 * SEC, t0 = T0): Point[] => {
  const out: Point[] = [];
  for (let t = 0; t <= minutes * MIN; t += stepMs) out.push({ t: t0 + t, v: f(t / MIN) });
  return out;
};
const step = (pairs: [number, number][], t0 = T0): Point[] => pairs.map(([m, v]) => ({ t: t0 + m * MIN, v }));

describe('seri yardımcıları', () => {
  it('valueAt: o andaki son değer, eskiyse bilinmiyor', () => {
    const p = step([[0, 1], [5, 2]]);
    assert.equal(valueAt(p, T0 + 3 * MIN), 1);
    assert.equal(valueAt(p, T0 + 6 * MIN), 2);
    assert.equal(valueAt(p, T0 - 1), undefined);
    assert.equal(valueAt(p, T0 + 9 * MIN, 2 * MIN), undefined);
  });

  it('joinSeries: ham verinin başladığı yerden sonra dakikalık değer kullanılmaz', () => {
    const minutely = step([[0, 1], [1, 1], [2, 1], [3, 1]]);
    const raw = step([[2, 5], [3, 5]]);
    assert.deepEqual(joinSeries(minutely, raw).map((p) => p.v), [1, 1, 5, 5]);
  });
});

describe('tahmin (#1, #2)', () => {
  it('CO₂ dakikada 20 ppm artıyorsa uyarı eşiğine kalan süreyi hesaplar', () => {
    const co2 = gen(10, (m) => 600 + 20 * m);
    const f = co2Forecast(co2, TH)!;
    assert.equal(f.trend, 'rising');
    assert.ok(Math.abs(f.ratePerMin - 20) < 0.5);
    // şimdiki ~800 ppm → 1000 ppm için ~10 dk
    assert.ok(f.minutesToWarn! > 9 && f.minutesToWarn! < 11, String(f.minutesToWarn));
    assert.ok(f.minutesToCritical! > 34 && f.minutesToCritical! < 36);
  });

  it('kısa veriyle tahmin yapmaz, düşen CO₂\'de süre vermez', () => {
    assert.equal(co2Forecast(gen(2, () => 700), TH), undefined);
    const f = co2Forecast(gen(10, (m) => 900 - 10 * m), TH)!;
    assert.equal(f.trend, 'falling');
    assert.equal(f.minutesToWarn, undefined);
  });

  it('soğuk sınıf ısınıyorsa 20 °C\'ye ulaşma süresi', () => {
    const t = tempOutlook(gen(10, (m) => 17 + 0.1 * m), TH)!;
    assert.equal(t.state, 'approaching');
    assert.equal(t.target, 20);
    assert.ok(t.minutesToTarget! > 19 && t.minutesToTarget! < 21, String(t.minutesToTarget));
  });

  it('aralıktayken üst sınıra doğru gidiyorsa çıkış süresi', () => {
    const t = tempOutlook(gen(10, (m) => 24 + 0.05 * m), TH)!;
    assert.equal(t.state, 'in-range');
    assert.ok(t.minutesToLeave! > 29 && t.minutesToLeave! < 31);
  });

  it('soğuk sınıf daha da soğuyorsa "uzaklaşıyor"', () => {
    assert.equal(tempOutlook(gen(10, (m) => 18 - 0.1 * m), TH)!.state, 'away');
  });
});

describe('doluluk (#3, #9)', () => {
  it('fiziksel model: 150 m³ sınıfta kişi başına ~2 ppm/dk', () => {
    assert.ok(Math.abs(modelPerPersonRate() - 2.08) < 0.01);
  });

  it('kapalı pencerede kişi sayısına göre artıştan kişi başı katkıyı bulur', () => {
    // 0–10. dk 10 kişi, 10–20. dk 25 kişi; kişi başı 2 ppm/dk, sızıntı −3 ppm/dk
    const people = gen(20, (m) => (m < 10 ? 10 : 25), MIN);
    let c = 600;
    const co2: Point[] = [];
    for (let m = 0; m <= 20; m++) {
      co2.push({ t: T0 + m * MIN + 30 * SEC, v: c });
      c += (m < 10 ? 10 : 25) * 2 - 3;
    }
    const est = perPersonCo2(co2, people, step([[0, 0]]))!;
    assert.ok(Math.abs(est.ppmPerPersonMin - 2) < 0.15, String(est.ppmPerPersonMin));
    assert.ok(Math.abs(est.baseline + 3) < 2);
  });

  it('pencere açıkken geçen dakikaları kullanmaz', () => {
    const co2 = gen(20, (m) => 600 + 30 * m, MIN);
    const est = perPersonCo2(co2, step([[0, 15]]), step([[0, 1]]));
    assert.equal(est, undefined);
  });

  it('kalabalık tahmini: 30 kişi, kapalı pencere', () => {
    const f = crowdForecast(30, 700, false, TH)!;
    assert.equal(f.source, 'model');
    assert.ok(f.minutesToWarn! > 4 && f.minutesToWarn! < 5.5, String(f.minutesToWarn));
    assert.equal(crowdForecast(30, 700, true, TH)!.minutesToWarn, undefined);
    assert.equal(crowdForecast(0, 700, false, TH), undefined);
  });
});

describe('havalandırma (#4, #5)', () => {
  it('üstel düşüşten saatlik hava değişimini bulur', () => {
    // ACH = 6 → k = 0,1 /dk
    const pts = gen(10, (m) => 420 + 800 * Math.exp(-0.1 * m), 30 * SEC);
    assert.ok(Math.abs(airChangeRate(pts)! - 6) < 0.05);
  });

  it('pencere açılışını bulur, düşüşü ve ACH\'yi hesaplar', () => {
    const windows = step([[0, 0], [5, 2], [17, 0]]);
    const co2 = gen(20, (m) => (m < 5 ? 1300 : 420 + 880 * Math.exp(-0.08 * (m - 5))), 30 * SEC);
    const [e] = ventilationEvents(co2, windows, T0 + 20 * MIN);
    assert.ok(e);
    assert.equal(e.start, T0 + 5 * MIN);
    assert.equal(e.end, T0 + 17 * MIN);
    assert.equal(e.measuring, false);
    assert.ok(e.dropPct > 40, String(e.dropPct));
    assert.ok(Math.abs(e.ach! - 4.8) < 0.3, String(e.ach));
  });

  it('yeni açılan pencere "ölçülüyor"', () => {
    const windows = step([[0, 0], [9, 1]]);
    const [e] = ventilationEvents(gen(10, () => 1100), windows, T0 + 10 * MIN);
    assert.equal(e!.measuring, true);
  });
});

describe('enerji (#6, #7, #8)', () => {
  it('klima çalışırken açık pencere ve boş sınıf sürelerini sayar', () => {
    // 0–30. dk klima ısıtıyor (menfez 38, sınıf 21); 10–20 pencere açık; 20–30 sınıf boş ve aydınlık
    const s = {
      duct: gen(30, () => 38, MIN),
      room: gen(30, () => 21, MIN),
      windows: step([[0, 0], [10, 1], [20, 0]]),
      people: gen(30, (m) => (m < 20 ? 20 : 0), MIN),
      lux: gen(30, () => 450, MIN),
    };
    const w = energyWaste(s, TH, T0, T0 + 30 * MIN);
    assert.equal(w.hvacWindowMin, 10);
    assert.equal(w.emptyHvacMin, 11);
    assert.equal(w.hvacWasteMin, 21);
    assert.equal(w.emptyLightsMin, 11);
    assert.ok(Math.abs(w.kWh - (21 / 60) * 2.5 - (11 / 60) * 0.4) < 1e-9);
  });

  it('klima 20 dk ısıtıyor ama sınıf ısınmıyorsa etkisiz', () => {
    const duct = gen(30, (m) => (m < 10 ? 21 : 38), 30 * SEC);
    const room = gen(30, () => 19, 30 * SEC);
    const s = hvacSession(duct, room, T0 + 30 * MIN)!;
    assert.equal(s.mode, 'heating');
    assert.ok(s.minutes >= 19 && s.minutes <= 21, String(s.minutes));
    assert.equal(s.effective, false);
  });

  it('klima ısıtırken sınıf ısınıyorsa etkili', () => {
    const duct = gen(30, () => 38, 30 * SEC);
    const room = gen(30, (m) => 18 + 0.06 * m, 30 * SEC);
    assert.equal(hvacSession(duct, room, T0 + 30 * MIN)!.effective, true);
  });

  it('ışık açılışından gün ışığı payını çıkarır', () => {
    const lux = gen(20, (m) => (m < 10 ? 320 : 320 + 400), 10 * SEC);
    const l = lightingState(lux)!;
    assert.equal(l.lightsOn, true);
    assert.equal(Math.round(l.daylightLux!), 320);
    assert.equal(l.lastSwitch!.t, T0 + 10 * MIN);
  });

  it('yavaş değişen gün ışığında açma/kapama görmez', () => {
    const l = lightingState(gen(30, (m) => 200 + 10 * m, 10 * SEC))!;
    assert.equal(l.lightsOn, undefined);
  });
});

describe('veri kalitesi (#16, #17, #18)', () => {
  it('tek ölçümlük sıçramayı gürültü, kalıcı değişimi olay sayar', () => {
    const co2 = step([[0, 700], [1, 705], [2, 1300], [3, 710], [4, 712]]);
    const lux = step([[0, 200], [1, 205], [2, 560], [3, 565], [4, 562]]);
    const a = findAnomalies({ sol: { co2, lux } });
    assert.equal(a.length, 2);
    assert.equal(a.find((x) => x.metric === 'co2')!.kind, 'spike');
    assert.equal(a.find((x) => x.metric === 'lux')!.kind, 'step');
  });

  it('bir taraf daha havasızsa söyler', () => {
    const sol = gen(10, () => 1100, 30 * SEC);
    const sag = gen(10, (m) => 800 + (m % 2) * 40, 30 * SEC);
    const [c] = compareSides({ sol: { co2: sol }, sag: { co2: sag } });
    assert.equal(c!.verdict, 'side');
    assert.match(c!.text, /sol tarafı daha havasız/);
  });

  it('birlikte değişen ama sabit farklı iki sensör kalibrasyon farkıdır', () => {
    const sol = gen(20, (m) => 700 + 20 * m, MIN);
    const sag = gen(20, (m) => 500 + 20 * m, MIN);
    const [c] = compareSides({ sol: { co2: sol }, sag: { co2: sag } });
    assert.equal(c!.verdict, 'offset');
  });

  it('kesintiyi ve sinyal gücünü hesaplar', () => {
    let s = updateLinkStats(undefined, T0, -60);
    s = updateLinkStats(s, T0 + 10 * SEC, -70);
    s = updateLinkStats(s, T0 + 70 * SEC, -65); // 60 sn kesinti → 50 sn kayıp
    const [r] = nodeReliability({ sol: s }, T0 + 100 * SEC);
    assert.equal(r!.drops, 1);
    assert.ok(Math.abs(r!.uptimePct - 50) < 0.01, String(r!.uptimePct));
    assert.equal(r!.rssiAvg, -65);
    assert.equal(r!.rssiMin, -70);
  });
});

describe('önerinin sonucu (#20)', () => {
  const adv = (id: string): Advice => ({ id, severity: 'serious', icon: '', title: id, detail: '' });

  it('öneri aralıklarını açar ve kapatır', () => {
    let spans = trackAdvice([], [adv('co2-warn')], T0);
    assert.equal(spans.length, 1);
    assert.equal(trackAdvice(spans, [adv('co2-warn')], T0 + MIN), spans);
    spans = trackAdvice(spans, [], T0 + 5 * MIN);
    assert.equal(spans[0]!.end, T0 + 5 * MIN);
  });

  it('havalandırma önerisinden sonra pencere açıldıysa ve CO₂ düştüyse "uygulandı"', () => {
    const spans = [{ id: 'co2-warn', title: 'Hava ağırlaşıyor', severity: 'serious' as const, start: T0, end: T0 + 12 * MIN }];
    const windows = step([[0, 0], [3, 1]]);
    const co2 = gen(20, (m) => (m < 3 ? 1100 : 1100 - 30 * (m - 3)), 30 * SEC);
    const series = { co2, temp: [], noise: [], lux: [], duct: [], room: [], windows };
    const [o] = adviceOutcomes(spans, series, TH, T0 + 20 * MIN);
    assert.equal(o!.status, 'followed');
    assert.equal(o!.actedAt, T0 + 3 * MIN);
    assert.match(o!.effect!, /10 dk'da %27 düştü/);
  });

  it('uzun süre uygulanmayan öneri "uygulanmadı"', () => {
    const spans = [{ id: 'co2-warn', title: 'x', severity: 'serious' as const, start: T0 }];
    const series = { co2: gen(20, () => 1100), temp: [], noise: [], lux: [], duct: [], room: [], windows: step([[0, 0]]) };
    assert.equal(adviceOutcomes(spans, series, TH, T0 + 20 * MIN)[0]!.status, 'ignored');
  });
});

describe('skor kırılımı (#19)', () => {
  const t: Telemetry = { ts: T0, device: 'x', temp: 23, hum: 45, co2: 1300, noise: 50, lux: 400 };
  it('kayıpların toplamı skoru verir', () => {
    const parts = scoreBreakdown(t, TH, 20);
    const score = Math.round(100 - parts.reduce((s, p) => s + p.loss, 0));
    assert.equal(score, comfortScore(t, TH, 20));
    assert.equal([...parts].sort((a, b) => b.loss - a.loss)[0]!.key, 'co2');
  });
  it('boş sınıfta aydınlık skora katılmaz', () => {
    assert.ok(!scoreBreakdown(t, TH, 0).some((p) => p.key === 'lux'));
  });
});

describe('kartlar', () => {
  it('veri yokken her kart "bekleniyor" olarak gelir, hata vermez', () => {
    const empty = { co2: [], temp: [], hum: [], roomTemp: [], ductTemp: [], noise: [], lux: [], people: [] };
    const cards = computeInsights({
      now: T0,
      thresholds: TH,
      history: empty,
      minutely: empty,
      aux: emptyAux(),
      auxMinutely: emptyAux(),
      nodeHistory: {},
      linkStats: {},
      adviceSpans: [],
    });
    assert.ok(cards.length >= 12);
    assert.ok(cards.every((c) => c.title && c.detail));
  });

  it('dolu veride tahmin ve havalandırma kartları değer gösterir', () => {
    const now = T0 + 20 * MIN;
    const co2 = gen(20, (m) => (m < 12 ? 700 + 25 * m : 1000 - 20 * (m - 12)), 10 * SEC);
    const empty = { co2: [], temp: [], hum: [], roomTemp: [], ductTemp: [], noise: [], lux: [], people: [] };
    const cards = computeInsights({
      now,
      thresholds: TH,
      history: { ...empty, co2, temp: gen(20, () => 22), people: step([[0, 25]]) },
      minutely: empty,
      aux: { window: step([[0, 0], [12, 2]]), score: [] },
      auxMinutely: emptyAux(),
      nodeHistory: {},
      linkStats: {},
      adviceSpans: [],
      people: 25,
      telemetry: { ts: now, device: 'sinif', temp: 22, hum: 40, co2: 840, noise: 50, lux: 400, windows: [true, true], window: true },
    });
    const vent = cards.find((c) => c.id === 'ventilation')!;
    assert.match(vent.value, /^%\d+ düşüş$/);
    assert.equal(vent.compare?.length, 2);
    assert.ok(vent.compare![0]!.value > vent.compare![1]!.value);
    const fc = cards.find((c) => c.id === 'co2-forecast')!;
    assert.equal(fc.value, 'Düşüyor');
    assert.ok(fc.chart && fc.chart.points.length >= 2 && fc.chart.threshold === TH.co2Warn);
    // Düşerken ileriye doğru tahmin çizgisi çizilmez
    assert.equal(fc.chart.projection, undefined);
  });

  it('yükselen CO₂ için tahmin çizgisi eşiğe kadar uzanır', () => {
    const now = T0 + 10 * MIN;
    const empty = { co2: [], temp: [], hum: [], roomTemp: [], ductTemp: [], noise: [], lux: [], people: [] };
    const cards = computeInsights({
      now,
      thresholds: TH,
      history: { ...empty, co2: gen(10, (m) => 600 + 20 * m) },
      minutely: empty,
      aux: emptyAux(),
      auxMinutely: emptyAux(),
      nodeHistory: {},
      linkStats: {},
      adviceSpans: [],
    });
    const p = cards.find((c) => c.id === 'co2-forecast')!.chart!.projection!;
    assert.equal(p.length, 2);
    assert.ok(p[1]!.v >= TH.co2Warn && p[1]!.t > p[0]!.t);
  });
});

describe('skor paneli', () => {
  const parts = [
    { key: 'co2' as const, label: 'CO₂', weight: 0.4, sub: 70, loss: 9.2 },
    { key: 'noise' as const, label: 'Gürültü', weight: 0.2, sub: 75, loss: 5 },
    { key: 'temp' as const, label: 'Sıcaklık', weight: 0.2, sub: 90, loss: 2 },
    { key: 'hum' as const, label: 'Nem', weight: 0.1, sub: 80, loss: 2 },
    { key: 'lux' as const, label: 'Aydınlık', weight: 0.1, sub: 100, loss: 0 },
  ];
  const ev = {
    score: 82,
    scoreLabel: 'İyi',
    severity: 'warning' as const,
    headline: 'CO₂ yükseliyor',
    metric: {},
    advice: [{ id: 'a', severity: 'warning' as const, icon: 'window-open', title: 'Bir pencereyi açın', detail: 'CO₂ yükseliyor.' }],
    parts,
  };
  it('kayıpları en büyük ikisi + diğer olarak verir, gidişatı hesaplar', () => {
    const now = T0 + 12 * MIN;
    const h = scoreHero(ev, step([[1, 90], [2, 89], [8, 85], [12, 82]]), now)!;
    assert.deepEqual(h.losses.map((l) => [l.label, l.loss]), [['CO₂', 9], ['Gürültü', 5], ['Diğer', 4]]);
    assert.equal(h.trend, 'falling');
    assert.equal(h.advice?.title, 'Bir pencereyi açın');
  });
  it('üst sınır uygulandıysa kalan pay ayrıca gösterilir', () => {
    const h = scoreHero({ ...ev, score: 45, cap: 45 }, [], T0)!;
    assert.equal(h.losses.reduce((a, l) => a + l.loss, 0) + 45, 100);
    assert.equal(h.losses.at(-1)!.label, 'Ciddi sorun sınırı');
  });
  it('geçmiş yoksa gidişat belirsiz, veri yoksa panel yok', () => {
    assert.equal(scoreHero(ev, [], T0)!.trend, undefined);
    assert.equal(scoreHero(undefined, [], T0), undefined);
    assert.equal(scoreHero({ ...ev, score: null }, [], T0), undefined);
  });
});
