import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { SAMPLE_REPORTS } from '../services/simulation/sampleReports';
import {
  dayReportText,
  reportHtml,
  dayTimeline,
  heatStep,
  longDate,
  scoreChange,
  lessonReportText,
  parseRecorderStatus,
  parseReport,
  recorderText,
  shiftedReports,
  shiftReportDays,
} from './reports';

// Örnek rapor Cuma 11.12.2026'ya ait; testler bir sonraki Pazar (20.12) çalışıyormuş gibi.
const NOW = new Date(2026, 11, 20, 10, 0).getTime();

describe('Kayıt servisi raporları', () => {
  it('kaydedicinin ürettiği raporları ayrıştırır', () => {
    const day = parseReport('day', JSON.stringify(SAMPLE_REPORTS.day));
    assert.ok(day);
    assert.equal(day.date, '2026-12-11');
    assert.equal(day.grade?.letter, 'A');
    assert.ok(day.lessons!.length >= 4);
    assert.ok(day.violations!.some((v) => v.metric === 'co2'));
    const lessons = parseReport('lessons', JSON.stringify(SAMPLE_REPORTS.lessons));
    assert.ok(lessons && lessons.lessons.length === day.lessons!.length);
    const week = parseReport('week', JSON.stringify(SAMPLE_REPORTS.week));
    assert.equal(week?.days.length, 7);
    assert.equal(week?.schedule?.grid.length, 7);
    assert.ok(week?.schedule?.busiest);
  });

  it('boş günü ve bozuk mesajı kaldırır', () => {
    const empty = parseReport('day', '{"v":1,"generated":1,"date":"2026-12-13","day_start":0,"minutes":0}');
    assert.equal(empty?.minutes, 0);
    assert.equal(empty?.grade, undefined);
    assert.equal(parseReport('day', 'bozuk'), null);
    assert.equal(parseReport('week', '{"generated":1}'), null);
    // Skor yoksa (null) alan yok sayılır
    const noScore = parseReport('day', '{"generated":1,"date":"2026-12-13","day_start":0,"minutes":3,"score":null}');
    assert.equal(noScore?.score, undefined);
  });

  it('servis durumunu okur', () => {
    assert.equal(parseRecorderStatus('{"online":false}', NOW)?.online, false);
    const s = parseRecorderStatus('{"online":true,"fw":"kayit-1.0","minutes":1500,"since":null}', NOW);
    assert.equal(s?.since, undefined);
    assert.match(recorderText(s!, NOW).text, /1\.500 dakika/);
    assert.equal(recorderText(undefined, NOW).ok, false);
    assert.equal(recorderText({ online: false, receivedAt: NOW }, NOW).ok, false);
  });

  it('örnek raporu bugüne kaydırır', () => {
    assert.deepEqual(shiftReportDays({ date: '2026-12-31', start: 0, inner: [{ end: 5 }] }, 1), {
      date: '2027-01-01',
      start: 86_400_000,
      inner: [{ end: 86_400_005 }],
    });
    // Pazar → önceki Cuma (haftanın günü korunur); Cuma günü → aynı gün
    const r = shiftedReports(SAMPLE_REPORTS, NOW);
    assert.equal(r.day?.date, '2026-12-18');
    assert.equal(r.week?.days.at(-1)?.date, '2026-12-18');
    assert.equal(new Date(r.day!.lessons![0]!.start).getDate(), 18);
    assert.equal(new Date(r.day!.lessons![0]!.start).getHours(), 9);
    assert.equal(shiftedReports(SAMPLE_REPORTS, new Date(2026, 11, 25, 8).getTime()).day?.date, '2026-12-25');
    assert.equal(r.recorder?.online, true);
  });

  it('paylaşılacak metni üretir', () => {
    const r = shiftedReports(SAMPLE_REPORTS, NOW);
    const text = dayReportText(r.day!, 'sinif-101');
    assert.match(text, /^AeroClass günlük karne · sinif-101\n18\.12\.2026/);
    assert.match(text, /Ortam notu: A/);
    assert.match(text, /CO₂: ort\. \d+/);
    assert.match(text, /Dersler:\n09:00–09:50/);
    assert.match(text, /Sınır aşımları:/);
    const lesson = lessonReportText(r.lessons!.lessons[0]!, 'sinif-101', r.lessons!.date);
    assert.match(lesson, /AeroClass ders raporu/);
    assert.match(lesson, /09:00–09:50 \(50 dk\)/);
    assert.ok(!/\n\n\n/.test(lesson));
  });

  it('PDF sayfası: başlık, tablo, maddeler, bölümler ve kaçışlı metin', () => {
    const r = shiftedReports(SAMPLE_REPORTS, NOW);
    const html = reportHtml(dayReportText(r.day!, 'sinif-101'), new Date(2026, 11, 18, 14, 5));
    assert.match(html, /<h1>AeroClass günlük karne · sinif-101<\/h1>/);
    assert.match(html, /<p class="sub">18\.12\.2026/);
    assert.match(html, /<tr><th>Ortam notu<\/th><td>A/);
    assert.match(html, /<h2>Dersler<\/h2>/);
    assert.match(html, /<h2>Sınır aşımları<\/h2>/);
    assert.match(html, /<li>/);
    assert.match(html, /Oluşturuldu: 18\.12\.2026 14:05/);
    assert.match(reportHtml('Başlık <b>\nalt\nA & B: <x>', new Date()), /<th>A &amp; B<\/th><td>&lt;x&gt;<\/td>/);
  });

  it('ekran yardımcıları: uzun tarih, skor değişimi, ısı basamağı', () => {
    assert.equal(longDate('2026-12-11'), 'Cuma, 11 Aralık 2026');
    assert.equal(longDate('2026-01-05'), 'Pazartesi, 5 Ocak 2026');
    const week = parseReport('week', JSON.stringify(SAMPLE_REPORTS.week))!;
    const prev = week.days.filter((d) => d.date < '2026-12-11' && d.minutes > 0).at(-1)!;
    assert.equal(scoreChange(week, '2026-12-11', 90), Math.round(90 - prev.score!));
    assert.equal(scoreChange(week, '2026-12-11', undefined), undefined);
    assert.equal(heatStep(null, 30), undefined);
    assert.equal(heatStep(0, 30), 0);
    assert.equal(heatStep(1, 30), 1);
    assert.equal(heatStep(30, 30), 5);
  });

  it('günün akışı: dersler ve ihlaller saat ekseninde', () => {
    const day = parseReport('day', JSON.stringify(SAMPLE_REPORTS.day))!;
    const lessons = parseReport('lessons', JSON.stringify(SAMPLE_REPORTS.lessons))!;
    const tl = dayTimeline(day, lessons)!;
    assert.ok(tl.startHour <= 8 && tl.endHour >= 17);
    assert.equal(tl.hours.length, tl.endHour - tl.startHour + 1);
    assert.equal(tl.lessons.length, lessons.lessons.length);
    assert.ok(tl.marks.some((m) => m.kind === 'co2'));
    for (const x of [...tl.lessons, ...tl.marks]) {
      assert.ok(x.left >= 0 && x.left <= 100 && x.width > 0 && x.left + x.width <= 100.0001);
    }
    // Dersler sıralı ve birbirine binmiyor
    for (let i = 1; i < tl.lessons.length; i++) assert.ok(tl.lessons[i]!.left >= tl.lessons[i - 1]!.left + tl.lessons[i - 1]!.width - 0.001);
    assert.equal(dayTimeline(undefined, lessons), undefined);
  });
});
