/**
 * Donanım hazır olmadan uygulamayı ve sunumu çalıştırabilmek için sınıf ortamı simülatörü.
 *
 * Basit ama fiziksel olarak tutarlı bir model kullanır:
 *  - CO₂: kişi başına üretim + hava değişim oranına (iki pencere) bağlı seyrelme
 *  - Sıcaklık/nem: termostatla çalışan tavan kliması, kişi sayısı ve açık pencereden ısı kaybı
 *  - Menfez: klima ısıtırken sıcak, soğuturken soğuk hava; kapalıyken tavan havası
 *  - Gürültü: ders / teneffüs / boş evrelerine göre rastgele yürüyüş
 *  - Aydınlık: günün saatine bağlı gün ışığı + aydınlatma
 *
 * Çıktılar MQTT sözleşmesindeki ham JSON biçimindedir: üç sensör düğümünün (Sol, Orta, Sağ) her biri yalnızca
 * kendi sensörlerini gönderir; böylece simülasyon verisi de canlı veriyle aynı ayrıştırma ve birleştirme
 * hattından geçer. Bu dosya React Native'e bağımlı değildir, Node.js'te de çalışır
 * (bkz. scripts/simulator.ts).
 */

export type Phase = 'lesson' | 'break' | 'empty';

export type Scenario =
  | 'auto'
  | 'lesson'
  | 'break'
  | 'stuffy'
  | 'noisy'
  | 'ventilate'
  | 'hvac-window'
  | 'empty'
  | 'camera-lost'
  | 'node-lost'
  | 'sensor-fault'
  | 'dark';

export type HvacState = 'heating' | 'cooling' | 'off';

/** Simülasyondaki sensör düğümleri (montaj rehberindeki yerleşim) */
export const SIM_NODES = ['sol', 'orta', 'sag'] as const;
export type SimNode = (typeof SIM_NODES)[number];

/** Düğümlerin montaj rehberine göre sensörleri (yazılımın `saglik` mesajındaki adlarla) */
export const SIM_NODE_SENSORS: Record<SimNode, string[]> = {
  sol: ['mq135', 'ds18b20', 'bh1750', 'inmp441'],
  orta: ['dht11', 'ds18b20'],
  sag: ['mq135', 'dht11', 'bh1750', 'inmp441'],
};

export const SCENARIOS: { key: Scenario; label: string; description: string }[] = [
  { key: 'auto', label: 'Doğal akış', description: 'Ders, teneffüs ve boş sınıf evreleri sırayla döner.' },
  { key: 'lesson', label: 'Ders', description: 'Kalabalık ve sessiz sınıf; CO₂ yavaşça artar.' },
  { key: 'break', label: 'Teneffüs', description: 'Sınıf yarı boş ve gürültülü.' },
  { key: 'stuffy', label: 'Havasız sınıf', description: 'Kapalı pencere ve kapasite üstü kişi; CO₂ kritik.' },
  { key: 'noisy', label: 'Gürültülü sınıf', description: 'Ses seviyesi kritik eşiğin üstünde.' },
  { key: 'ventilate', label: 'Havalandırma', description: 'İki pencere de açık; CO₂ hızla düşer, sınıf serinler.' },
  { key: 'hvac-window', label: 'Klima açıkken pencere açık', description: 'Klima ısıtıyor ama Pencere 2 açık; enerji boşa gidiyor.' },
  { key: 'empty', label: 'Boş sınıf', description: 'Kimse yok, ışıklar ve klima açık unutulmuş.' },
  { key: 'camera-lost', label: 'Kamera koptu', description: 'Kameradan görüntü gelmiyor; kişi sayısı "bilinmiyor" olarak gösterilir.' },
  { key: 'node-lost', label: 'Sağ düğüm koptu', description: 'Sağ ESP32 çevrimdışı; ölçümler Sol ve Orta düğümle sürer.' },
  { key: 'sensor-fault', label: 'Sensör arızası', description: 'Sol düğümün ışık sensörü (BH1750) bulunamıyor; ışık Sağ düğümle ölçülür.' },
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
  /** Dış hava (yayımlanmaz; açık pencereden ısı kaybını hesaplamak için) */
  outdoor: number;
  /** Tavan kliması: termostatla ısıtır; "hvac-window" senaryosunda zorla açık */
  hvac: HvacState;
  /** Menfez sıcaklığı (DS18B20, klima kanalı) */
  ductTemp: number;
  /** Pencere 1 ve Pencere 2 (MC-38 ×2, Sol düğüm) */
  windows: [boolean, boolean];
  uptime: number;
}

const ROOM_VOLUME_L = 180_000; // ~ 8 × 7.5 × 3 m
const CO2_OUTDOOR = 420;
const CO2_PER_PERSON_LPS = 0.0052; // sakin oturan yetişkin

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
  /** Başlangıç saati (gün içindeki saniye). Varsayılan: gerçek saat. */
  startClock?: number;
}

export class SimulationEngine {
  readonly state: SimState;
  private rand: () => number;
  private timeScale: number;
  /** Yazılımdaki `sira` sayacı (mesaj kaybını anlamak için) */
  private seq = 0;

  constructor(opts: EngineOptions = {}) {
    this.rand = mulberry32(opts.seed ?? Date.now());
    this.timeScale = opts.timeScale ?? 20;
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
      outdoor: 7.5,
      hvac: 'heating',
      ductTemp: 33,
      windows: [false, false],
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
        st.windows = [false, false];
        break;
      case 'break':
        break;
      case 'stuffy':
        st.windows = [false, false];
        st.people = Math.max(st.people, 30);
        st.co2 = Math.max(st.co2, 1350);
        break;
      case 'noisy':
        st.noise = Math.max(st.noise, 68);
        break;
      case 'ventilate':
        st.windows = [true, true];
        break;
      case 'hvac-window':
        st.windows = [false, true];
        st.hvac = 'heating';
        break;
      case 'node-lost':
        // Fiziksel ortam değişmez; yalnızca Sağ düğümün mesajları kesilir (veri kaynağı yönetir).
        break;
      case 'sensor-fault':
        // Fiziksel ortam değişmez; Sol düğüm ışığı ölçemez (mesajda null + arıza listesi).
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
        st.windows = [false, false];
        st.lightsOn = true;
        st.hvac = 'heating';
        break;
    }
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
      }
    }
    const phase = this.phaseForScenario();

    // — Kişi sayısı
    const target =
      st.scenario === 'stuffy' ? 33 : phase === 'lesson' ? 24 : phase === 'break' ? 7 : 0;
    if (target > 0 && r() < 0.02 * this.timeScale * dtReal) st.targetPeople = clamp(target + Math.round((r() - 0.5) * 4), 0, 40);
    if (Math.abs(st.targetPeople - target) > 4) st.targetPeople = target;
    if (st.people !== st.targetPeople && r() < 0.6) st.people += Math.sign(st.targetPeople - st.people);

    // — Pencereler (doğal akışta öğretmen havalandırır: önce bir, hava çok ağırsa iki pencere)
    if (st.scenario === 'auto') {
      const [w1, w2] = st.windows;
      if (!w1 && st.co2 > 1150 && phase !== 'lesson') st.windows = [true, st.co2 > 1400];
      if (w1 && !w2 && st.co2 > 1400) st.windows = [true, true];
      if ((w1 || w2) && (st.co2 < 700 || (phase === 'lesson' && st.co2 < 900))) st.windows = [false, false];
    }
    const openCount = st.windows.filter(Boolean).length;

    // — CO₂
    const ach = 0.6 + openCount * 3.5; // saatlik hava değişimi (sızıntı + açık pencereler)
    const gen = ((st.people * CO2_PER_PERSON_LPS) / ROOM_VOLUME_L) * 1e6; // ppm/sn
    const decay = ((st.co2 - CO2_OUTDOOR) * ach) / 3600;
    st.co2 = clamp(st.co2 + (gen - decay) * dt + (r() - 0.5) * 6, CO2_OUTDOOR - 10, 5000);

    // — Klima (termostat): 21,5 °C altında ısıtmaya başlar, 23,2 °C üstünde durur. Boş sınıf ve "klima açıkken
    // pencere açık" senaryolarında unutulmuş gibi çalışmaya devam eder.
    st.outdoor = approach(st.outdoor, 6 + 4 * Math.sin(((st.envClock / 3600 - 9) / 24) * 2 * Math.PI), 0.01, dtReal);
    if (st.scenario === 'hvac-window' || st.scenario === 'empty') st.hvac = 'heating';
    else if (st.hvac === 'heating' && st.temp > 23.2) st.hvac = 'off';
    else if (st.hvac !== 'heating' && st.temp < 21.5) st.hvac = 'heating';

    // — Sıcaklık ve nem: klima odayı ısıtır, kişiler ısı katar, açık pencereler dış havaya doğru çeker.
    const inner = st.hvac === 'heating' ? 26 : st.hvac === 'cooling' ? 18 : 17.5 + st.people * 0.06;
    const tempTarget = openCount ? inner * (1 - 0.15 * openCount) + st.outdoor * 0.15 * openCount : inner;
    st.temp = approach(st.temp, tempTarget, openCount ? 0.0012 : 0.0008, dt) + (r() - 0.5) * 0.04;
    // Menfez (tavan klimasının kanalı): ısıtırken sıcak, soğuturken soğuk hava; kapalıyken tavandaki ılık hava.
    const ductTarget = st.hvac === 'heating' ? 38 : st.hvac === 'cooling' ? 14 : st.temp + 0.8;
    st.ductTemp = approach(st.ductTemp, ductTarget, 0.004, dt) + (r() - 0.5) * 0.06;
    const humTarget = 36 + st.people * 0.45 - openCount * 3 - (st.hvac === 'heating' ? 3 : 0);
    st.hum = clamp(approach(st.hum, humTarget, 0.0008, dt) + (r() - 0.5) * 0.3, 15, 90);

    // — Gürültü
    let base = phase === 'lesson' ? 47 : phase === 'break' ? 68 : 35;
    if (st.scenario === 'noisy') base = 74;
    if (openCount && phase !== 'empty') base += 2; // dışarıdan gelen ses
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
    const nodes: Record<SimNode, { ts: number }[]> = { sol: [], orta: [], sag: [] };
    const occupancy: ReturnType<SimulationEngine['occupancyPayload']>[] = [];
    for (let i = count - 1; i >= 0; i--) {
      this.step(stepReal);
      const ts = endTs - i * stepReal * 1000;
      const p = this.nodePayloads(ts);
      SIM_NODES.forEach((n) => nodes[n].push({ ...p[n], ts }));
      occupancy.push({ ...this.occupancyPayload(ts), ts });
    }
    return { nodes, occupancy };
  }

  /**
   * Üç sensör düğümünün `<kök>/<düğüm>-01/telemetri` konusuna gönderdiği ham mesajlar, gerçek yazılımın (FW 0.6)
   * şemasında. Her düğüm montaj rehberindeki sensörlerini gönderir; aynı büyüklüğü ölçen iki düğüm arasında
   * gerçekçi küçük farklar vardır (pencere tarafı daha aydınlık, MQ-135'ler birbirinden biraz farklı okur…).
   * Düğümlerin kendi hesapladıkları (hissedilen sıcaklık, ses etkinliği, havalandırma önerisi) da üretilir.
   */
  /** Yazılımın retained `saglik` mesajı: her sensörün durumu ("ok" ya da arıza kodu). */
  nodeHealth(n: SimNode, now = Date.now()) {
    const fault = n === 'sol' && this.state.scenario === 'sensor-fault';
    return {
      ts: Math.round(now / 1000),
      dugum: `${n}-01`,
      sensorler: Object.fromEntries(SIM_NODE_SENSORS[n].map((k) => [k, fault && k === 'bh1750' ? 'bulunamadi' : 'ok'])),
    };
  }

  nodePayloads(now = Date.now()) {
    const s = this.state;
    const r = this.rand;
    const r1 = (v: number) => Math.round(v * 10) / 10;
    const r2 = (v: number) => Math.round(v * 100) / 100;
    const jitter = (amp: number) => (r() - 0.5) * 2 * amp;
    const ts = Math.round(now / 1000);
    const calisma_s = Math.round(s.uptime);
    const warm = s.uptime >= 20; // simülasyonda MQ-135 ısınması kısa tutulur (gerçekte 3 dk)
    this.seq += 1;
    const head = (rol: SimNode) => ({ ts, sira: this.seq, sinif: 'd101', dugum: `${rol}-01`, rol, gonderim: 'kalp' });
    const activity = s.noise < 40 ? 'sessiz' : s.noise > 65 ? 'hareketli' : 'ders';
    const ses = (db: number) => ({ db_spl_tahmini: r1(db), kalibrasyon: 'otomatik', etkinlik: activity });
    const hava = (ppm: number) => ({
      eco2_ppm: warm ? Math.round(ppm) : null,
      isinma_tamam: warm,
      kalibrasyon_gerekli: false,
      kalibrasyon: 'otomatik',
      kirlilik_orani: warm ? r2(ppm / 420) : null,
    });
    const airClass = (ppm: number) => (ppm < 800 ? 'iyi' : ppm <= 1200 ? 'orta' : 'kotu');
    const feels = (t: number, h: number) => r1(t + (h - 40) * 0.04);

    const solCo2 = s.co2 + 18 + jitter(6);
    const sagCo2 = s.co2 - 12 + jitter(6);
    const solLux = Math.round(Math.max(0, s.lux * 1.08 + jitter(4)));
    const sagLux = Math.round(Math.max(0, s.lux * 0.92 + jitter(4)));
    const ortaT = r1(s.temp + jitter(0.1));
    const ortaH = Math.round(s.hum + jitter(0.6));
    const sagT = r1(s.temp + 0.3 + jitter(0.1));
    const sagH = Math.round(s.hum - 1 + jitter(0.6));
    const roomCo2 = Math.max(solCo2, sagCo2);
    const solFault = s.scenario === 'sensor-fault';
    const open = s.windows.some(Boolean);
    const havalandirma = !warm
      ? 'veri_yok'
      : open
        ? roomCo2 < 700
          ? 'kapatilabilir'
          : 'havalandiriliyor'
        : roomCo2 > 1200
          ? 'pencere_acin'
          : 'gerek_yok';

    return {
      sol: {
        ...head('sol'),
        dis_sicaklik_c: r1(s.temp + 0.2 + jitter(0.05)),
        isik_lux: solFault ? null : solLux,
        ses: ses(s.noise + jitter(1.2)),
        hava: hava(solCo2),
        pencere_1_acik: s.windows[0],
        pencere_2_acik: s.windows[1],
        konfor: { hava_sinifi: airClass(solCo2), genel: 'rahat' },
        uyarilar: [],
        arizalar: solFault ? ['bh1750'] : [],
        rssi: -54 - Math.round(r() * 6),
        calisma_s,
      },
      orta: {
        ...head('orta'),
        ic: { sicaklik_c: ortaT, nem_yuzde: ortaH },
        menfez_sicaklik_c: r1(s.ductTemp),
        konfor: { hissedilen_c: feels(ortaT, ortaH), hava_sinifi: airClass(roomCo2), genel: 'rahat' },
        sinif_durumu: {
          eco2_ppm: warm ? Math.round(roomCo2) : null,
          isik_ort_lux: solFault ? sagLux : Math.round((solLux + sagLux) / 2),
          pencere_acik: open,
          isik_durumu: (solFault ? sagLux : (solLux + sagLux) / 2) < 300 ? 'yetersiz' : 'yeterli',
          havalandirma,
        },
        uyarilar: [],
        arizalar: [],
        rssi: -58 - Math.round(r() * 6),
        calisma_s,
      },
      sag: {
        ...head('sag'),
        ic: { sicaklik_c: sagT, nem_yuzde: sagH },
        isik_lux: sagLux,
        ses: ses(s.noise - 1.5 + jitter(1.2)),
        hava: hava(sagCo2),
        konfor: { hissedilen_c: feels(sagT, sagH), hava_sinifi: airClass(sagCo2), genel: 'rahat' },
        uyarilar: [],
        arizalar: [],
        rssi: -63 - Math.round(r() * 6),
        calisma_s,
      },
    } satisfies Record<SimNode, unknown>;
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
