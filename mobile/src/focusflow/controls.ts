import { SimulationEngine, type Scenario } from '@/services/simulation/engine';

import { currentScenario, setScenario, startRuntime } from '@/services/runtime';

/**
 * Simülasyondaki sınıfı elle yönetir: pencereler tek tek, klima ve ara. Mobil uygulamayla ortak motorun dosyası değişmez;
 * çalışan motor nesnesine buradan ulaşılır.
 */
let engine: SimulationEngine | undefined;
let hvacOff = false;
let generating = false;
let own = false;
let onScenario: (() => void) | undefined;
/** Dersten önceki teneffüs: 36 ölçüm × 2 sn × 20 kat hız = 24 dakika, pencereler açık */
const AIRING_STEPS = 36;
/** Havasız başlayan senaryolarda, teneffüsten sonra pencereler kapalı işlenen önceki ders: 42 ölçüm = 28 dakika */
const STALE_STEPS = 42;
/** Sınıfın yeniden dolduğu son ölçüm */
const FILL_STEPS = 1;
let preparing = false;
let next: Scenario = 'auto';
let onBreak: ((minutes: number, natural: boolean) => void) | undefined;

export function connectControls(scenarioPicked: () => void, breakStarted: (minutes: number, natural: boolean) => void) {
  onScenario = scenarioPicked;
  onBreak = breakStarted;
  const proto = SimulationEngine.prototype;
  const { step, setScenario: pick, history } = proto;
  proto.step = function (dt: number) {
    // Grafik geçmişini üreten yavaş motor değil, canlı akan motor
    if ((this as unknown as { timeScale: number }).timeScale > 1) engine = this;
    const { temp, ductTemp, phase, people } = this.state;
    step.call(this, dt);
    if (this === engine && !preparing && !generating) {
      // Gürültülü sınıf boşalmaz: ders sürerken gürültü yükselmiştir.
      if (this.state.scenario === 'noisy') this.state.people = this.state.targetPeople = people;
      // Doğal akışta teneffüs kendiliğinden başladı: ders sayacı ve öneriler bunu bir ara sayar.
      if (this.state.scenario === 'auto' && phase === 'lesson' && this.state.phase !== 'lesson') {
        const minutes = this.state.phaseLeft / 60;
        setTimeout(() => currentScenario() === 'auto' && onBreak?.(minutes, true), 0);
      }
    }
    if (preparing && this === engine) this.state.temp = Math.max(this.state.temp, 22); // teneffüste sınıf üşümeden havalanır
    if (this !== engine || !hvacOff) return;
    // Klima elle kapatıldı: sıcaklık, motorun kendi formülüyle ama ısıtma olmadan yeniden hesaplanır.
    const st = this.state;
    const s = dt * (this as unknown as { timeScale: number }).timeScale;
    const open = st.windows.filter(Boolean).length;
    const inner = 17.5 + st.people * 0.06;
    const target = open ? inner * (1 - 0.15 * open) + st.outdoor * 0.15 * open : inner;
    st.hvac = 'off';
    st.temp = target + (temp - target) * Math.exp(-(open ? 0.0012 : 0.0008) * s);
    st.ductTemp = st.temp + 0.8 + (ductTemp - st.temp - 0.8) * Math.exp(-0.012 * s); // menfez, kapandığı ekranda hemen görülsün diye motordan hızlı soğur
  };
  // Ders sayacı 0'dan başlarken hava, üretilen 10 saatlik geçmişin sonundaki kirli hâlinden devam ediyordu.
  // Geçmiş artık pencereler açık bir teneffüsle biter; ders temiz havayla ve kapalı pencereyle başlar.
  proto.history = function (count: number, stepReal: number, endTs = Date.now()) {
    // Havalandırmanın ve teneffüsün etkisi ancak kirli havada görülür: bu ikisi bir dersin sonundaki havayla başlar.
    const stale = next === 'ventilate' || next === 'break' ? STALE_STEPS : 0;
    if ((this as unknown as { timeScale: number }).timeScale <= 1 || count <= AIRING_STEPS + stale) return history.call(this, count, stepReal, endTs);
    const st = this.state;
    const { scenario } = st;
    let left = count;
    const part = (n: number) => history.call(this, n, stepReal, endTs - (left -= n) * stepReal * 1000);
    generating = true;
    const parts = [part(count - AIRING_STEPS - stale)];
    Object.assign(st, { scenario: 'break', windows: [true, true], people: 7, targetPeople: 7 });
    preparing = true;
    parts.push(part(AIRING_STEPS - FILL_STEPS));
    preparing = false;
    Object.assign(st, { scenario: 'lesson', windows: [false, false], people: 22, targetPeople: 24 });
    parts.push(part(FILL_STEPS + stale));
    generating = false;
    Object.assign(st, { scenario, phase: 'lesson', phaseLeft: 40 * 60 });
    hvacOff = false;
    onScenario?.();
    const all = (n: 'sol' | 'orta' | 'sag') => parts.flatMap((p) => p.nodes[n]);
    return { nodes: { sol: all('sol'), orta: all('orta'), sag: all('sag') }, occupancy: parts.flatMap((p) => p.occupancy) };
  };
  proto.setScenario = function (s: Scenario) {
    pick.call(this, s);
    if (own || this !== engine) return;
    hvacOff = false; // Ayarlar'dan yeni senaryo seçildi
    // Her seçim yeni bir ders sayılır: simülasyon temiz havayla baştan kurulur, sonra seçilen senaryoya geçilir.
    next = s;
    startRuntime();
    next = 'auto';
    own = true;
    setScenario(s);
    own = false;
    if (s === 'empty' && engine) engine.state.people = engine.state.targetPeople = 0;
    onScenario?.();
    if (s === 'break') onBreak?.(10, false);
  };
}

/** Senaryoyu değiştirir, ama pencereleri olduğu gibi bırakır. */
function keepWindows(s: Scenario, windows: boolean[] | undefined = engine?.state.windows) {
  if (!engine || !windows) return;
  const w = [...windows];
  own = true;
  setScenario(s);
  own = false;
  engine.state.windows = [!!w[0], !!w[1]];
}

export const controllable = () => currentScenario() !== undefined && !!engine;
export const hvacIsOff = () => hvacOff;
/** Pencerelerin şu anki gerçek durumu; ölçüm 2 saniye geriden gelir, peş peşe basınca eski durumu geri yazardı. */
export const windowsNow = (): boolean[] => [...(engine?.state.windows ?? [false, false])];

/** Pencereleri ayarlar. Kendi kendine pencere açıp kapatan senaryolardan "Ders"e geçilir; kalabalık değişmez. */
export function setWindows(open: boolean[]) {
  if (!engine) return;
  const s = currentScenario();
  if (s === 'auto' || s === 'ventilate' || s === 'hvac-window') keepWindows('lesson', open);
  else engine.state.windows = [!!open[0], !!open[1]];
}

export function setHvac(on: boolean) {
  if (currentScenario() === 'hvac-window') keepWindows('lesson'); // boş sınıf boş kalır
  hvacOff = !on;
  if (engine) engine.state.hvac = on ? 'heating' : 'off';
}

export const startBreak = () => keepWindows('break');
export const endBreak = () => currentScenario() === 'break' && keepWindows('lesson');
