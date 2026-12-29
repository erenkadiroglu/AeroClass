import type { Advice, Evaluation } from '@/domain/evaluate';
import type { Insight } from '@/domain/insights';
import { severityRank } from '@/domain/metrics';
import type { LiveState, Point } from '@/store/live';

import data from './huseyin-model.json';
import { SIM_SPEED } from './model';

/**
 * Hüseyin Kartal'ın modelleri ("Sınıfta şu an ne oluyor?"): sensör arızası, klima ve sınıf durumu.
 * Hesap `aeroclass_kullan.py` ile aynıdır. Arıza modeli (One-Class SVM) onun eğittiği hâliyle; klima (Extra Trees) ve
 * sınıf durumu (K-Means, k=7) aynı yöntemle bu simülasyonun verisinde eğitildi: `focusflow/kod/33_huseyin_panel.py`.
 */
interface Tree {
  f: number[];
  t: number[];
  l: number[];
  r: number[];
  p: number[];
}
const TREES = data.klima as Tree[];
const { ariza, kume } = data;
const MIN = 60_000;
/** Yapay arızada Orta düğümün DHT11'ine eklenen hata (°C) */
export const FAULT_C = 3;

export interface ClassState {
  /** "normal" ya da "ARIZA: …"; karşılaştırılacak ikinci sensör yoksa tanımsız */
  sensor?: string;
  faulty: boolean;
  /** Klimanın açık olma olasılığı; sensör arızalıysa tanımsız */
  hvac?: number;
  /** Sınıfın durumu (küme adı) */
  room?: string;
  /** Denetlenen sensörün düğümü (yazılmazsa Orta) */
  node?: string;
}

export function hvacProbability(x: number[]): number {
  let sum = 0;
  for (const t of TREES) {
    let i = 0;
    while (t.l[i]! >= 0) i = x[t.f[i]!]! <= t.t[i]! ? t.l[i]! : t.r[i]!;
    sum += t.p[i]!;
  }
  return sum / TREES.length;
}

export function cluster(x: number[]): string {
  const z = x.map((v, i) => (v - kume.mu[i]!) / kume.sd[i]!);
  let best = 0;
  let min = Infinity;
  kume.c.forEach((c, k) => {
    const d = c.reduce((a, v, i) => a + (v - z[i]!) ** 2, 0);
    if (d < min) [min, best] = [d, k];
  });
  return kume.ad[best]!;
}

const std = (l: number[]) => {
  const m = l.reduce((a, b) => a + b, 0) / l.length;
  return Math.sqrt(l.reduce((a, b) => a + (b - m) ** 2, 0) / (l.length - 1));
};
const flat = (l: number[]) => Math.max(...l) - Math.min(...l) < 1e-9;

function suspicious(s: number[], r: number[], lesson: boolean): boolean {
  const s6 = s.slice(-6);
  if (flat(s6)) return true;
  const f = s.map((v, i) => v - r[i]!);
  const x = [f.at(-1)!, Math.abs(f.at(-1)! - f.at(-2)!), Math.log((std(s6) + 0.01) / (std(r.slice(-6)) + 0.01))];
  const m = lesson ? ariza.ders : ariza.ders_disi;
  const z = x.map((v, i) => (v - m.mu[i]!) / m.sd[i]!);
  const score = m.sv.reduce((t, v, k) => t + m.a[k]! * Math.exp(-m.g * v.reduce((a, q, i) => a + (q - z[i]!) ** 2, 0)), m.b);
  return score < 0;
}

/** Ana ve yedek sıcaklık sensörünün 10 dakikalık son 7 ortalaması */
export function sensorState(s: number[], r: number[], lesson: boolean): string {
  const f = s.map((v, i) => v - r[i]!);
  if (Math.abs(f.at(-1)! - f.at(-2)!) > ariza.sicrama) return 'ARIZA: ani sıçrama';
  if (!(suspicious(s, r, lesson) && suspicious(s.slice(0, -1), r.slice(0, -1), lesson))) return 'normal';
  return flat(s.slice(-6)) ? 'ARIZA: 1 saattir aynı değer' : 'ARIZA: diğer sensörle uyumsuz';
}

const median = (l: number[]) => {
  const s = [...l].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
};

/** Yalnızca simülasyonda: canlı modda sınıfta dış hava ölçümü ve 70 dakikalık geçmiş yok. */
export function runClassState(s: LiveState, simulated: boolean): ClassState | undefined {
  const end = s.history.co2.at(-1)?.t;
  if (!simulated || end === undefined || s.telemetry?.warmup) return undefined;
  const step = (10 * MIN) / SIM_SPEED;
  const bin = (l: Point[] | undefined, i: number) => {
    const v = (l ?? []).filter((p) => p.t > end - (i + 1) * step && p.t <= end - i * step);
    return v.length ? v.reduce((a, p) => a + p.v, 0) / v.length : NaN;
  };
  const seven = (l: Point[] | undefined) => [6, 5, 4, 3, 2, 1, 0].map((i) => bin(l, i));
  const ok = (l: number[]) => l.every(Number.isFinite);
  const out: ClassState = { faulty: false };

  // Ana sensör: Orta düğümün DHT11'i. Yedek: Sağ DHT11 ile Sol DS18B20'nin ortalaması (hangisi varsa).
  const main = s.nodeHistory.orta?.temp;
  const others = [s.nodeHistory.sag?.temp, s.nodeHistory.sol?.roomTemp].filter((l): l is Point[] => !!l && ok(seven(l)));
  if (ok(seven(main)) && others.length) {
    const ref = (i: number) => others.reduce((a, l) => a + bin(l, i), 0) / others.length;
    // Kalıcı fark, Hüseyin'in kalibrasyonundaki gibi geçmişteki farkların ortancası
    const diffs = Array.from({ length: 60 }, (_, i) => bin(main, i) - ref(i)).filter(Number.isFinite);
    const offset = median(diffs);
    out.sensor = sensorState(seven(main), [6, 5, 4, 3, 2, 1, 0].map((i) => ref(i) + offset), true);
    out.faulty = out.sensor !== 'normal';
  }
  const people = s.history.people.at(-1)?.v;
  const t = seven(s.history.temp);
  const h = seven(s.history.hum);
  if (out.faulty || people === undefined || !ok(t) || !ok(h)) return out;
  const now = new Date(end);
  const hour = now.getHours() + now.getMinutes() / 60;
  // Sınıfta dış hava sensörü yok; simülasyonun kendi dış hava formülü kullanılır.
  const outdoor = 6 + 4 * Math.sin(((hour - 9) / 24) * 2 * Math.PI);
  const d = [1, 3, 6].flatMap((i) => [t[6]! - t[6 - i]!, h[6]! - h[6 - i]!]);
  out.hvac = hvacProbability([t[6]!, h[6]!, outdoor, 70, t[6]! - outdoor, ...d, people, Math.min(18, Math.max(8, hour))]);
  out.room = cluster([t[6]!, h[6]!, outdoor, t[6]! - t[0]!, people]);
  return out;
}

const pct = (p: number) => `%${Math.round(p * 100)}`;
/** 0,5'e yakın olasılıkta karar verilmez (Hüseyin'in kuralı) */
export const hvacText = (p: number) => (p > 0.65 ? `Açık (${pct(p)})` : p < 0.35 ? `Kapalı (${pct(1 - p)})` : 'Kararsız');

/** Klima kararı: açık, kapalı ya da (kararsızsa) tanımsız */
export const hvacDecision = (c: ClassState | undefined): boolean | undefined => (c?.hvac === undefined ? undefined : c.hvac > 0.65 ? true : c.hvac < 0.35 ? false : undefined);

/** Arıza bulunursa öneri listesine eklenir. */
export function withClassState(ev: Evaluation, c: ClassState | undefined): Evaluation {
  if (!c) return ev;
  let advice = ev.advice.filter((a) => a.id !== 'hk-fault');
  if (!c.faulty) return { ...ev, advice };
  const node = c.node ?? 'Orta';
  const fault: Advice = {
    id: 'hk-fault',
    severity: 'warning',
    icon: 'alert-circle-outline',
    title: `Sıcaklık sensörünü kontrol edin (${node} düğüm)`,
    detail: `${c.sensor!.replace('ARIZA: ', '').replace(/^./, (q) => q.toLocaleUpperCase('tr-TR'))}. Klima ve sınıf durumu bu yüzden belirlenemiyor${node === 'Orta' ? '; tahminde Sağ düğümün sıcaklığı kullanılıyor' : ''}.`,
  };
  advice = [...advice.filter((a) => a.id !== 'all-good'), fault].sort((a, b) => severityRank(b.severity) - severityRank(a.severity));
  const top = advice[0]!;
  return { ...ev, advice, severity: top.severity, headline: top.title };
}

export function classCards(cards: Insight[], c: ClassState | undefined): Insight[] {
  if (!c) return cards;
  const off = 'Sıcaklık sensörü arızalı göründüğü için tahmin verilmiyor.';
  const out: Insight[] = [];
  if (c.sensor)
    out.push({
      id: 'hk-sensor',
      group: 'quality',
      icon: 'thermometer',
      title: 'Sıcaklık sensörü (One-Class SVM)',
      value: c.faulty ? 'Arıza' : 'Normal',
      detail: c.faulty ? `Orta düğüm: ${c.sensor.replace('ARIZA: ', '')}.` : 'Orta düğümün sıcaklığı diğer iki sensörle uyumlu.',
      severity: c.faulty ? 'serious' : 'good',
      method: "Hüseyin'in modeli. Yalnızca normal hâli öğrenen One-Class SVM; Orta DHT11'i Sağ DHT11 ve Sol DS18B20 ile karşılaştırır. 10 dakikada 2,5 °C'den büyük sıçrama ya da üst üste iki şüpheli ölçüm arıza sayılır.",
    });
  out.push({
    id: 'hk-hvac',
    group: 'energy',
    icon: 'air-conditioner',
    title: 'Klima açık mı? (Extra Trees)',
    value: c.hvac === undefined ? 'Belirlenemedi' : hvacText(c.hvac),
    detail: c.hvac === undefined ? (c.faulty ? off : 'Kişi sayısı ya da sıcaklık geçmişi eksik.') : 'Menfez sensörüne bakmadan, sıcaklık ve nemin gidişinden tahmin edildi.',
    method: "Hüseyin'in yöntemi: 13 öznitelikle Extra Trees. Gerçek derslikle eğittiği model o sınıfın ders düzenini öğrendiği için burada tutmadı; aynı yöntem bu simülasyonun verisiyle yeniden eğitildi. Dış hava, simülasyonun kendi formülünden alınır.",
  });
  out.push({
    id: 'hk-room',
    group: 'occupancy',
    icon: 'account-group',
    title: 'Sınıf hangi durumda? (K-Means)',
    value: c.room ?? 'Belirlenemedi',
    detail: c.room ? 'Sıcaklık, nem, dış hava, bir saatlik değişim ve kişi sayısına göre en yakın küme.' : c.faulty ? off : 'Kişi sayısı ya da sıcaklık geçmişi eksik.',
    method: "Hüseyin'in yöntemi: K-Means, 7 küme, 5 öznitelik. Kümeler bu simülasyonun verisinden çıkarıldı; adları biz verdik.",
  });
  return [...cards, ...out];
}
