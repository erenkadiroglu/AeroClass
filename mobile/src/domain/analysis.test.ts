import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { alignSeries, analyze, correlation, correlationText, slope, toCsv, type Point } from './analysis';
import { DEFAULT_THRESHOLDS } from './thresholds';

const T0 = 1_765_400_000_000;
const MIN = 60_000;
const series = (vals: number[], stepMs = MIN): Point[] => vals.map((v, i) => ({ t: T0 + i * stepMs, v }));

describe('aralık analizi', () => {
  it('boş seride sonuç yok', () => {
    assert.equal(analyze('co2', [], DEFAULT_THRESHOLDS), undefined);
  });

  it('en düşük / ortalama / en yüksek', () => {
    const a = analyze('temp', series([20, 22, 24]), DEFAULT_THRESHOLDS)!;
    assert.equal(a.min, 20);
    assert.equal(a.max, 24);
    assert.equal(a.avg, 22);
    assert.equal(a.first, 20);
    assert.equal(a.last, 24);
  });

  it('eşik dışında geçen süreyi zaman ağırlıklı hesaplar', () => {
    // 600 iyi, 1500 eşik dışı; noktalar arasında eşit süre → yarısı eşik dışı
    const a = analyze('co2', series([600, 600, 1500, 1500, 600]), DEFAULT_THRESHOLDS)!;
    assert.equal(a.outShare, 0.5);
    assert.equal(a.exceedances, 1);
  });

  it('düzensiz örneklemede uzun süren değer ağır basar', () => {
    const pts: Point[] = [
      { t: T0, v: 1500 },
      { t: T0 + 9 * MIN, v: 600 },
      { t: T0 + 10 * MIN, v: 600 },
    ];
    assert.equal(analyze('co2', pts, DEFAULT_THRESHOLDS)!.outShare, 0.9);
  });

  it('iyi aralık grafikteki bantla aynıdır (sınıra yakın ama içerideki değer dışarı sayılmaz)', () => {
    // Sıcaklık bandı 20–26 °C: 20,5 içeride, 19 dışarıda
    const a = analyze('temp', series([20.5, 20.5, 19, 19, 20.5]), DEFAULT_THRESHOLDS)!;
    assert.equal(a.outShare, 0.5);
    assert.equal(a.exceedances, 1);
    // CO₂ "1.000 ppm altı": tam 1.000 dışarıda
    assert.equal(analyze('co2', series([1000, 1000]), DEFAULT_THRESHOLDS)!.outShare, 1);
  });

  it('menfezin eşiği yok, eşik dışı süre hesaplanmaz', () => {
    const a = analyze('ductTemp', series([20, 40]), DEFAULT_THRESHOLDS)!;
    assert.equal(a.outShare, undefined);
    assert.equal(a.exceedances, undefined);
  });

  it('eğilim: CO₂ dakikada 20 ppm artıyorsa yükseliyor', () => {
    const a = analyze('co2', series([500, 520, 540, 560, 580]), DEFAULT_THRESHOLDS)!;
    assert.equal(a.trend, 'rising');
    assert.ok(Math.abs(a.slopePer10m - 200) < 1e-6);
  });

  it('eğilim: küçük oynama sabit sayılır', () => {
    const a = analyze('temp', series([22, 22.05, 21.98, 22.02, 22]), DEFAULT_THRESHOLDS)!;
    assert.equal(a.trend, 'steady');
  });

  it('eğilim: düşüş', () => {
    assert.equal(analyze('roomTemp', series([24, 23, 22, 21]), DEFAULT_THRESHOLDS)!.trend, 'falling');
  });

  it('tek noktada eğim sıfır', () => {
    assert.equal(slope(series([5])), 0);
  });
});

describe('iki ölçümün ilişkisi', () => {
  it('farklı sıklıktaki serileri ortak kovalarda eşler', () => {
    const a = series([1, 2, 3, 4], 30_000);
    const b = [{ t: T0 + 1000, v: 10 }, { t: T0 + 61_000, v: 30 }];
    assert.deepEqual(alignSeries(a, b, 30_000), { x: [1, 3], y: [10, 30] });
  });

  it('doğru orantıda r = 1, ters orantıda r = −1', () => {
    assert.ok(Math.abs(correlation([1, 2, 3, 4, 5], [2, 4, 6, 8, 10])! - 1) < 1e-9);
    assert.ok(Math.abs(correlation([1, 2, 3, 4, 5], [5, 4, 3, 2, 1])! + 1) < 1e-9);
  });

  it('az veri ya da sabit seride sonuç yok', () => {
    assert.equal(correlation([1, 2, 3], [1, 2, 3]), undefined);
    assert.equal(correlation([1, 1, 1, 1, 1], [1, 2, 3, 4, 5]), undefined);
  });

  it('okunur özet', () => {
    assert.equal(correlationText(0.85), 'Güçlü pozitif ilişki');
    assert.equal(correlationText(-0.5), 'Orta negatif ilişki');
    assert.equal(correlationText(0.05), 'Belirgin bir ilişki yok');
    assert.equal(correlationText(undefined), 'Karşılaştırmak için yeterli veri yok');
  });
});

describe('CSV', () => {
  it('dakikalık ortalama, noktalı virgül ve ondalık virgül', () => {
    const csv = toCsv([
      { key: 'temp', label: 'Sıcaklık (°C)', decimals: 1, points: [{ t: T0, v: 22 }, { t: T0 + 10_000, v: 23 }] },
      { key: 'co2', label: 'CO₂ (ppm)', decimals: 0, points: [{ t: T0 + MIN, v: 800 }] },
    ]);
    const lines = csv.split('\n');
    assert.equal(lines[0], 'Zaman;Sıcaklık (°C);CO₂ (ppm)');
    assert.equal(lines.length, 3);
    assert.match(lines[1]!, /;22,5;$/);
    assert.match(lines[2]!, /;;800$/);
  });
});
