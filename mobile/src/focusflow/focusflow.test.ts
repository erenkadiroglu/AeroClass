import assert from 'node:assert/strict';
import { test } from 'node:test';

import { analysisView, parseAnalysis } from '@/domain/classAnalysis';
import { roomStateView } from '@/domain/roomState';
import { DEFAULT_THRESHOLDS } from '@/domain/thresholds';
import { useLive } from '@/store/live';

import { focusScore, focusTrend, type FocusSample } from './focus';
import { breakTime, roomOf, runModel, trace } from './model';

const message = (focused: number, distracted: number, sleepy: number, measured = 10) =>
  parseAnalysis(JSON.stringify({ v: 1, people: 12, faces: 10, measured, states: { focused, distracted, sleepy }, fatigue: 0.2 }))!;

test("Eren'in durum payları odak puanına çevrilir", () => {
  const { states } = message(0.3, 0.55, 0.15);
  assert.equal(Math.round(focusScore({ odaklanmis: states!.focused, dikkatiDaginik: states!.distracted, uykulu: states!.sleepy })!), 30);
});

test('yüzü ölçülen yoksa puan üretilmez', () => {
  assert.equal(focusScore({ odaklanmis: 0, dikkatiDaginik: 0, uykulu: 0 }), undefined);
  useLive.getState().setAnalysis(message(0, 0, 0, 0));
  assert.equal(useLive.getState().analysis?.measured, 0);
});

/** Dakikada `drop` puan düşen, ±3 puan oynayan ölçümler; dakikada bir */
const samples = (start: number, drop: number, minutes: number): FocusSample[] =>
  Array.from({ length: minutes + 1 }, (_, m) => ({ t: m * 60_000, v: start - drop * m + (m % 2 ? 3 : -3) }));

test('odağın düşüş hızı oynayan ölçümlerden bulunur', () => {
  const slow = focusTrend(samples(80, 0.3, 30), 0, 1)!;
  const fast = focusTrend(samples(80, 0.9, 30), 0, 1)!;
  assert.ok(Math.abs(slow.drop - 0.3) < 0.1 && Math.abs(fast.drop - 0.9) < 0.1);
  assert.ok(Math.abs(fast.now - 53) < 3);
});

const room = roomOf(true);
const wait = (drop: number, co2: number, windows: number) => breakTime({ now: 80, drop }, 80, trace(co2, 24, windows, 0, 90, room, true), 22, 24, windows, 2, room, true, 1000).wait ?? 90;

test('ara zamanı sabit değildir: odak hızlı düşerse ve hava kötüyse öne gelir', () => {
  assert.ok(wait(0.9, 600, 2) < wait(0.5, 600, 2) && wait(0.5, 600, 2) < wait(0.3, 600, 2));
  assert.ok(wait(0.5, 2200, 0) < wait(0.5, 600, 2) - 5);
  assert.equal(wait(0, 600, 2), 90); // odak düşmüyorsa ara gerekmez
});

test('simülasyonda kamera programı yoksa kamera ekranı boş kalır, bağlanınca gerçek sonucu gösterir', () => {
  const now = Date.now();
  const base = { source: 'simulation' as const, connection: 'online' as const, now };
  const status = { online: true, receivedAt: now };
  const analysis = { ...message(0.7, 0.2, 0.1), receivedAt: now };
  assert.equal(analysisView(base).analysis, undefined);
  assert.equal(analysisView({ ...base, status, analysis }).state, 'live');
  assert.equal(analysisView({ ...base, status: { ...status, online: false }, analysis }).state, 'offline');
  assert.equal(analysisView({ ...base, status, analysis, now: now + 60_000 }).state, 'stale');
});

test("simülasyonda Hüseyin'in kartı sonuç gelince görünür, gelmeyince gizli kalır", () => {
  const now = Date.now();
  const base = { source: 'simulation' as const, connection: 'online' as const, now };
  assert.equal(roomStateView(base).state, 'hidden');
  const scenario = { name: 'AeroClass simülasyonu', time: '10:00' };
  assert.equal(roomStateView({ ...base, room: { ts: now, receivedAt: now, ready: true, sensor: { ok: true }, scenario } }).state, 'live');
});

test('ölçümler seyrekleşince (pencere arkada) model susmaz', () => {
  const end = Date.now();
  const every = (ms: number, v: (i: number) => number) => Array.from({ length: Math.floor(300_000 / ms) + 1 }, (_, i, l = Math.floor(300_000 / ms)) => ({ t: end - (l - i) * ms, v: v((i * ms) / 60_000) }));
  const run = (ms: number) => {
    const s = useLive.getState();
    const history = { ...s.history, co2: every(ms, (m) => 900 + 200 * m), temp: every(ms, () => 22), hum: every(ms, () => 40), people: every(ms, () => 24) };
    return runModel({ ...s, history, aux: { ...s.aux, window: every(ms, () => 0) }, telemetry: { temp: 22, hum: 40, co2: 1900, windows: [false, false], warmup: false } as never }, DEFAULT_THRESHOLDS, true, 0);
  };
  const dense = run(2_000);
  const sparse = run(60_000);
  assert.ok(dense?.lesson && sparse?.lesson);
  assert.ok(Math.abs(dense.forecast[2] - sparse.forecast[2]) < 150);
  // Odak verilmedi: sonuçta ölçülmüş gibi görünen bir odak yok
  assert.equal(dense.focus, undefined);
});
