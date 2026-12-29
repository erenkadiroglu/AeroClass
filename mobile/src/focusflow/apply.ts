import { create } from 'zustand';

import { refreshEvaluation } from '@/services/runtime';

import { controllable, endBreak, hvacIsOff, setHvac, setWindows, startBreak, windowsNow } from './controls';
import type { CameraState } from './eren';
import { addSample, focusScore, type FocusSample, type StateShares } from './focus';
import type { ClassState } from './huseyin';
import { BREAK_MIN, newLesson, SIM_SPEED, type ModelResult } from './model';

/** Son model sonuçları, uygulanan öneri ve yapay sensör arızası (bütün ekranlar buradan okur) */
export const useModel = create<{
  result?: ModelResult;
  classState?: ClassState;
  /** Aranın bittiği (ya da biteceği) an */
  breakUntil: number;
  focus: FocusSample[];
  /** Az önce yapılan işlem; sensörler yeni durumu gösterene kadar öneri yerine bu görünür */
  acted?: { text: string; until: number };
  fault: boolean;
  camera?: CameraState;
}>()(() => ({ breakUntil: 0, focus: [], fault: false }));

const LABELS: Record<string, string> = {
  'ml-window': 'Uygula: pencereleri aç',
  'ml-both': 'Uygula: pencereleri aç, ara ver',
  'ml-break': 'Uygula: ara ver',
  'window-close': 'Uygula: pencereleri kapat',
  'hvac-window': 'Uygula: pencereleri kapat',
  'ml-warm': 'Uygula: klimayı aç',
  'empty-hvac': 'Uygula: klimayı kapat',
};
/** Öneri simülasyonda uygulanabiliyorsa düğmenin yazısı. Canlı modda pencereyi öğretmen açar. */
export const applyLabel = (id: string): string | undefined => (controllable() && (id !== 'ml-warm' || hvacIsOff()) && (id !== 'empty-hvac' || !hvacIsOff()) ? LABELS[id] : undefined);

/** Sensörler 2 saniyede bir ölçer; o zamana kadar eski öneri yeniden gösterilmez. */
const SETTLE_MS = 4_500;
let timer: ReturnType<typeof setTimeout> | undefined;

function done(text: string, ms = SETTLE_MS) {
  useModel.setState({ acted: { text, until: Date.now() + ms } });
  refreshEvaluation();
}

export function toggleWindow(i: number) {
  const now = windowsNow();
  const next = now.map((v, k) => (k === i ? !v : v));
  setWindows(next);
  done(`Pencere ${i + 1} ${next[i] ? 'açıldı' : 'kapatıldı'}`);
}

function setAll(open: boolean) {
  setWindows([open, open]);
  done(open ? 'Pencereler açıldı' : 'Pencereler kapatıldı');
}

export function toggleHvac() {
  const on = hvacIsOff();
  setHvac(on);
  done(on ? 'Klima açıldı' : 'Klima kapatıldı');
}

export function finishBreak() {
  clearTimeout(timer);
  endBreak();
  // breakUntil geçmişte kalır: bir sonraki aranın zamanı buradan sayılır.
  useModel.setState((s) => ({ breakUntil: Math.min(s.breakUntil, Date.now()) }));
  // Sınıf yerleşirken skor kısa süre düşük kalır; bu sırada yeni öneri verilmez.
  done('Ders başladı', 8_000);
}

/** `natural`: teneffüsü doğal akış kendisi başlattı, senaryo değiştirilmez */
export function takeBreak(minutes = BREAK_MIN, natural = false) {
  if (!natural) startBreak();
  const ms = (minutes * 60_000) / SIM_SPEED;
  useModel.setState({ breakUntil: Date.now() + ms, acted: undefined });
  clearTimeout(timer);
  timer = setTimeout(finishBreak, ms);
  refreshEvaluation();
}

/** Ayarlar'dan yeni senaryo seçilince süren ara iptal olur. */
export function scenarioPicked() {
  newLesson(true);
  clearTimeout(timer);
  useModel.setState((s) => ({ breakUntil: Math.min(s.breakUntil, Date.now()), acted: undefined, focus: [] }));
}

/** Ders sayacını sıfırlar; pencereler ve hava olduğu gibi kalır. */
export function restartLesson() {
  if (Date.now() < useModel.getState().breakUntil) finishBreak();
  newLesson();
  useModel.setState({ focus: [] });
  done('Yeni ders başladı');
}

/** Öneriyi AeroClass'ın kendi simülasyonunda uygular. */
export function applyAdvice(id: string) {
  if (!controllable()) return;
  const { result } = useModel.getState();
  if (id === 'window-close' || id === 'hvac-window') return setAll(false);
  if (id === 'ml-warm' || id === 'empty-hvac') return toggleHvac();
  if (id === 'ml-window' || id === 'ml-both') setAll(true);
  // Ara süresini model seçer (10, 15 ya da 20 dk).
  if (id === 'ml-break' || id === 'ml-both') takeBreak((result?.best ?? result?.focusBreak)?.breakLen);
  if (id === 'ml-both') done('Pencereler açıldı, ara başladı');
}

/** Eren'in modeli her sonuç ürettiğinde çağrılır. Yüz okunamadıysa hiçbir şey eklenmez. */
export function setFocus(shares: StateShares) {
  const v = focusScore(shares);
  if (v !== undefined) useModel.setState((s) => ({ focus: addSample(s.focus, v) }));
}
