/**
 * Donanım hazır olmadan uygulamayı ve sunumu çalıştırabilmek için sınıf ortamı simülatörü.
 *
 * Basit ama fiziksel olarak tutarlı bir model kullanır:
 *  - CO₂: kişi başına üretim + hava değişim oranına (pencere, kapı, fan) bağlı seyrelme
 *  - Sıcaklık/nem: kalorifer hedefi, kişi sayısı ve açık pencereden ısı kaybı
 *  - Gürültü: ders / teneffüs / boş evrelerine göre rastgele yürüyüş
 *  - Aydınlık: günün saatine bağlı gün ışığı + aydınlatma
 *
 * Çıktılar MQTT sözleşmesindeki ham JSON biçimindedir; böylece simülasyon verisi de canlı veriyle
 * aynı ayrıştırma hattından geçer. Bu dosya React Native'e bağımlı değildir, Node.js'te de çalışır
 * (bkz. scripts/simulator.ts).
 */

export type Phase = 'lesson' | 'break' | 'empty';

export type Scenario = 'auto' | 'lesson' | 'break' | 'stuffy' | 'noisy' | 'ventilate' | 'empty' | 'camera-lost' | 'dark';

export const SCENARIOS: { key: Scenario; label: string; description: string }[] = [
  { key: 'auto', label: 'Doğal akış', description: 'Ders, teneffüs ve boş sınıf evreleri sırayla döner.' },
  { key: 'lesson', label: 'Ders', description: 'Kalabalık ve sessiz sınıf; CO₂ yavaşça artar.' },
  { key: 'break', label: 'Teneffüs', description: 'Kapı açık, koridor ve sınıf gürültülü.' },
  { key: 'stuffy', label: 'Havasız sınıf', description: 'Kapalı pencere ve kapasite üstü kişi; CO₂ kritik.' },
  { key: 'noisy', label: 'Gürültülü sınıf', description: 'Ses seviyesi kritik eşiğin üstünde.' },
  { key: 'ventilate', label: 'Havalandırma', description: 'Pencere açık, fan tam devirde; CO₂ hızla düşer.' },
  { key: 'empty', label: 'Boş sınıf', description: 'Kimse yok, ışıklar açık unutulmuş.' },
  { key: 'camera-lost', label: 'Kamera koptu', description: 'Kameradan görüntü gelmiyor; kişi sayısı "bilinmiyor" olarak gösterilir.' },
  { key: 'dark', label: 'Karanlık sınıf', description: 'Işıklar kapalı, perdeler çekili; kamera gece görüşünde, sayım güvenilirliği düşük.' },
];

export interface SimState {
  /** Simülasyon saati (gün içindeki saniye); ders evreleri bununla hızlandırılır */
  clock: number;
  /** Dış hava ve gün ışığı için gerçek saat (hızlandırılmaz) */
  envClock: number;
  phase: Phase;
  phaseLeft: number;
  scenario: Scenario;
  people: number;
  targetPeople: number;
  co2: number;
  temp: number;
  hum: number;
  noise: number;
  noisePeak: number;
  lux: number;
  lightsOn: boolean;
  outTemp: number;
  ductTemp: number;
  window: boolean;
  door: boolean;
  fanMode: 'auto' | 'manual';
  fanDuty: number;
  fanRpm: number;
  uptime: number;
}

const ROOM_VOLUME_L = 180_000; // ~ 8 × 7.5 × 3 m
const CO2_OUTDOOR = 420;
const CO2_PER_PERSON_LPS = 0.0052; // sakin oturan yetişkin
const FAN_MAX_RPM = 1800;

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const approach = (v: number, target: number, rate: number, dt: number) => v + (target - v) * (1 - Math.exp(-rate * dt));

const PHASE_LENGTH: Record<Phase, number> = { lesson: 40 * 60, break: 10 * 60, empty: 15 * 60 };
const NEXT_PHASE: Record<Phase, Phase> = { lesson: 'break', break: 'lesson', empty: 'lesson' };

export interface EngineOptions {
  seed?: number;
  /** Gerçek 1 saniyede geçen simülasyon saniyesi. 20 → 40 dk'lık ders 2 dakikada biter. */
  timeScale?: number;
  device?: string;
  /** Başlangıç saati (gün içindeki saniye). Varsayılan: gerçek saat. */
  startClock?: number;
}

export class SimulationEngine {
  readonly state: SimState;
  private rand: () => number;
  private timeScale: number;
  private device: string;

  constructor(opts: EngineOptions = {}) {
    this.rand = mulberry32(opts.seed ?? Date.now());
    this.timeScale = opts.timeScale ?? 20;
    this.device = opts.device ?? 'esp32-sim';
    const d = new Date();
    this.state = {
      clock: opts.startClock ?? d.getHours() * 3600 + d.getMinutes() * 60,
      envClock: opts.startClock ?? d.getHours() * 3600 + d.getMinutes() * 60,
      phase: 'lesson',
      phaseLeft: PHASE_LENGTH.lesson * 0.6,
      scenario: 'auto',
      people: 22,
      targetPeople: 24,
      co2: 760,
      temp: 22.4,
      hum: 41,
      noise: 47,
      noisePeak: 55,
      lux: 420,
      lightsOn: true,
      outTemp: 9.5,
      ductTemp: 21,
      window: false,
      door: false,
      fanMode: 'auto',
      fanDuty: 10,
      fanRpm: 300,
      uptime: 0,
    };
  }

  setScenario(s: Scenario) {
    const st = this.state;
    st.scenario = s;
    switch (s) {
      case 'auto':
        break;
      case 'lesson':
        st.window = false;
        st.door = false;
        break;
      case 'break':
        st.door = true;
        break;
      case 'stuffy':
        st.window = false;
        st.door = false;
        st.people = Math.max(st.people, 30);
        st.co2 = Math.max(st.co2, 1350);
        st.fanMode = 'manual';
        st.fanDuty = 0;
        break;
      case 'noisy':
        st.noise = Math.max(st.noise, 68);
        break;
      case 'ventilate':
        st.window = true;
        st.fanMode = 'manual';
        st.fanDuty = 100;
        break;
      case 'dark':
        st.lightsOn = false;
        st.lux = Math.min(st.lux, 15); // Işık anında söner
        break;
      case 'camera-lost':
        // Fiziksel ortam değişmez; yalnızca kişi sayım mesajları kesilir (veri kaynağı yönetir).
        break;
      case 'empty':
        st.people = Math.min(st.people, 3);
        st.window = false;
        st.door = false;
        st.lightsOn = true;
        break;
    }
  }

  applyFanCommand(cmd: { mode: 'auto' | 'manual'; duty: number }) {
    this.state.fanMode = cmd.mode;
    if (cmd.mode === 'manual') this.state.fanDuty = clamp(cmd.duty, 0, 100);
  }

  private phaseForScenario(): Phase {
    const s = this.state.scenario;
    if (s === 'break' || s === 'noisy') return 'break';
    if (s === 'empty') return 'empty';
    if (s === 'auto') return this.state.phase;
    return 'lesson';
  }

  /** Simülasyonu `dtReal` gerçek saniye kadar ilerletir. */
  step(dtReal: number) {
    const st = this.state;
    const r = this.rand;
    const dt = dtReal * this.timeScale;
    st.uptime += dtReal;
    st.clock = (st.clock + dt) % 86_400;
    st.envClock = (st.envClock + dtReal) % 86_400;

    // — Evreler (yalnızca doğal akışta değişir)
    if (st.scenario === 'auto') {
      st.phaseLeft -= dt;
      if (st.phaseLeft <= 0) {
        st.phase = NEXT_PHASE[st.phase];
        st.phaseLeft = PHASE_LENGTH[st.phase] * (0.8 + r() * 0.4);
        if (st.phase === 'break' && r() < 0.25) {
          st.phase = 'empty';
          st.phaseLeft = PHASE_LENGTH.empty;
        }
        st.door = st.phase === 'break';
      }
    }
    const phase = this.phaseForScenario();

    // — Kişi sayısı
    const target =
      st.scenario === 'stuffy' ? 33 : phase === 'lesson' ? 24 : phase === 'break' ? 7 : 0;
    if (target > 0 && r() < 0.02 * this.timeScale * dtReal) st.targetPeople = clamp(target + Math.round((r() - 0.5) * 4), 0, 40);
    if (Math.abs(st.targetPeople - target) > 4) st.targetPeople = target;
    if (st.people !== st.targetPeople && r() < 0.6) st.people += Math.sign(st.targetPeople - st.people);

    // — Pencere (doğal akışta öğretmen havalandırır)
    if (st.scenario === 'auto') {
      if (!st.window && st.co2 > 1150 && phase !== 'lesson') st.window = true;
      if (st.window && (st.co2 < 700 || (phase === 'lesson' && st.co2 < 900))) st.window = false;
    }

    // — Fan (otomatik modda CO₂'ye göre)
    if (st.fanMode === 'auto') {
      st.fanDuty = Math.round(clamp(((st.co2 - 700) / 700) * 100, 0, 100));
    }
    const rpmTarget = st.fanDuty > 0 ? 250 + (FAN_MAX_RPM - 250) * (st.fanDuty / 100) : 0;
    st.fanRpm = approach(st.fanRpm, rpmTarget, 0.8, dtReal) + (rpmTarget > 0 ? (r() - 0.5) * 20 : 0);

    // — CO₂
    const ach = 0.4 + (st.window ? 5.5 : 0) + (st.door ? 1 : 0) + (st.fanDuty / 100) * 3; // saatlik hava değişimi
    const gen = ((st.people * CO2_PER_PERSON_LPS) / ROOM_VOLUME_L) * 1e6; // ppm/sn
    const decay = ((st.co2 - CO2_OUTDOOR) * ach) / 3600;
    st.co2 = clamp(st.co2 + (gen - decay) * dt + (r() - 0.5) * 6, CO2_OUTDOOR - 10, 5000);

    // — Sıcaklık ve nem
    st.outTemp = approach(st.outTemp, 8 + 4 * Math.sin(((st.envClock / 3600 - 9) / 24) * 2 * Math.PI), 0.01, dtReal) + (r() - 0.5) * 0.04;
    // Kalorifer odayı ısıtır; açık pencere sıcaklığı dış havaya doğru çeker.
    const heating = 22 + st.people * 0.05;
    const tempTarget = st.window ? heating * 0.8 + st.outTemp * 0.2 : heating;
    st.temp = approach(st.temp, tempTarget, st.window ? 0.0012 : 0.0008, dt) + (r() - 0.5) * 0.04;
    st.ductTemp = approach(st.ductTemp, st.fanDuty > 0 ? st.outTemp + (st.temp - st.outTemp) * 0.4 : st.temp - 0.5, 0.003, dt);
    const humTarget = 36 + st.people * 0.45 - (st.window ? 6 : 0);
    st.hum = clamp(approach(st.hum, humTarget, 0.0008, dt) + (r() - 0.5) * 0.3, 15, 90);

    // — Gürültü
    let base = phase === 'lesson' ? 47 : phase === 'break' ? 68 : 35;
    if (st.scenario === 'noisy') base = 74;
    if (st.door && phase !== 'empty') base += 3;
    if (phase === 'lesson' && r() < 0.05) base += 10 * r(); // soru-cevap, gülüşme
    st.noise = clamp(approach(st.noise, base, 1.2, dtReal) + (r() - 0.5) * 3, 28, 100);
    st.noisePeak = clamp(st.noise + 4 + r() * 10, st.noise, 110);

    // — Aydınlık
    const h = st.envClock / 3600;
    const sun = h > 7 && h < 18 ? Math.sin(((h - 7) / 11) * Math.PI) * 260 : 0;
    const daylight = st.scenario === 'dark' ? sun * 0.05 : sun; // karanlık senaryo: perdeler çekili
    if (st.scenario === 'dark') st.lightsOn = false;
    else if (st.scenario !== 'empty') st.lightsOn = st.people > 0 || phase === 'break';
    st.lux = clamp(approach(st.lux, daylight + (st.lightsOn ? 330 : 0) + 8, 0.5, dtReal) + (r() - 0.5) * 3, 0, 2000);
  }

  /**
   * Grafiklerin ilk açılışta boş görünmemesi için geçmişi üretir: motoru `count` adım ilerletir ve
   * her adımın ham mesajlarını, `endTs` anında biten zaman damgalarıyla döndürür.
   */
  history(count: number, stepReal: number, endTs = Date.now()) {
    const telemetry: ReturnType<SimulationEngine['telemetryPayload']>[] = [];
    const occupancy: ReturnType<SimulationEngine['occupancyPayload']>[] = [];
    for (let i = count - 1; i >= 0; i--) {
      this.step(stepReal);
      const ts = endTs - i * stepReal * 1000;
      telemetry.push({ ...this.telemetryPayload(ts), ts });
      occupancy.push({ ...this.occupancyPayload(ts), ts });
    }
    return { telemetry, occupancy };
  }

  /** ESP32'nin `telemetry` başlığına gönderdiği ham mesaj. */
  telemetryPayload(now = Date.now()) {
    const s = this.state;
    const r1 = (v: number) => Math.round(v * 10) / 10;
    return {
      v: 1,
      device: this.device,
      ts: Math.round(now / 1000),
      temp: r1(s.temp),
      hum: Math.round(s.hum),
      co2: Math.round(s.co2),
      noise: r1(s.noise),
      noisePeak: r1(s.noisePeak),
      lux: Math.round(s.lux),
      outTemp: r1(s.outTemp),
      ductTemp: r1(s.ductTemp),
      window: s.window,
      door: s.door,
      fan: { mode: s.fanMode, duty: Math.round(s.fanDuty), rpm: Math.max(0, Math.round(s.fanRpm)) },
      rssi: -55 - Math.round(this.rand() * 10),
      uptime: Math.round(s.uptime),
    };
  }

  /** Görüntü işleme servisinin `occupancy` başlığına gönderdiği ham mesaj. */
  occupancyPayload(now = Date.now()) {
    // Kamera ~30 lx altında gece görüşüne (kızılötesi) geçer; tespit güveni düşer.
    const lowLight = this.state.lux < 30;
    return {
      v: 1,
      ts: Math.round(now / 1000),
      count: this.state.people,
      confidence: Math.round(((lowLight ? 0.5 : 0.78) + this.rand() * 0.15) * 100) / 100,
      fps: Math.round((1.8 + this.rand() * 0.3) * 10) / 10,
      source: 'tapo-c200-sim',
      lowLight,
    };
  }
}
