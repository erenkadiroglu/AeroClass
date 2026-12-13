import type { NodeStatus, Telemetry } from './types';

/**
 * Sınıftaki sensör düğümleri ve düğümlerden gelen ölçümlerin tek bir "sınıf değerine" dönüştürülmesi.
 *
 * Her ESP32 düğümü kendi konusuna (`<kök>/sol-01/telemetri` …) yalnızca kendi sensörlerini gönderir (bkz.
 * `firmware.ts`). Uygulama her düğümün son paketini ayrı tutar ve sınıf değerini alan adına göre hesaplar; hangi
 * sensörün hangi düğümde olduğunu bilmesi gerekmez. Bir sensör başka düğüme taşınsa da kod değişmez.
 */

export interface SensorNodeDef {
  id: string;
  label: string;
  /** Krokideki yeri */
  position: 'left' | 'center' | 'right';
  /** Montaj rehberine göre düğümdeki sensörler (bilgi amaçlı; birleştirme alan adına bakar) */
  sensors: string[];
}

/** Montaj rehberindeki üç düğüm. Sıra: krokide soldan sağa; pencereler de bu sırayla numaralanır. */
export const SENSOR_NODES: readonly SensorNodeDef[] = [
  { id: 'sol', label: 'Sol', position: 'left', sensors: ['BH1750 ışık', 'DS18B20 termometre', 'MC-38 ×2 pencere', 'INMP441 ses', 'MQ-135 hava'] },
  { id: 'orta', label: 'Orta', position: 'center', sensors: ['DHT11 sıcaklık/nem', 'DS18B20 menfez'] },
  { id: 'sag', label: 'Sağ', position: 'right', sensors: ['BH1750 ışık', 'DHT11 sıcaklık/nem', 'INMP441 ses', 'MQ-135 hava'] },
];

export const VISION_NODE = 'vision';

/** Bu süredir veri göndermeyen düğümün ölçümleri sınıf değerine katılmaz. */
export const NODE_FRESH_MS = 30_000;

const TR_FOLD: Record<string, string> = { ğ: 'g', ş: 's', ı: 'i', ö: 'o', ü: 'u', ç: 'c', â: 'a', î: 'i', û: 'u' };

function fold(s: string): string {
  return s
    .toLocaleLowerCase('tr-TR')
    .replace(/[ğşıöüçâîû]/g, (ch) => TR_FOLD[ch] ?? ch)
    .trim();
}

/**
 * Konudaki ya da paketteki düğüm adını standart biçime getirir:
 * `sol-01`, `Sol`, `aeroclass-sol`, `SAĞ`, `sag_2` → `sol` / `sag`. Bilinmeyen adlar sadeleştirilip korunur.
 */
export function resolveNodeId(raw: string | undefined): string | undefined {
  if (!raw) return undefined;
  const s = fold(raw).replace(/^aeroclass[-_ ]?/, '');
  for (const n of SENSOR_NODES) {
    if (s === n.id || new RegExp(`^${n.id}(?![a-z])`).test(s)) return n.id;
  }
  const clean = s.replace(/[^a-z0-9-]/g, '').slice(0, 24);
  return clean || undefined;
}

export function nodeLabel(id: string): string {
  if (id === VISION_NODE) return 'Kişi sayımı';
  return SENSOR_NODES.find((n) => n.id === id)?.label ?? id;
}

export function nodeDef(id: string): SensorNodeDef | undefined {
  return SENSOR_NODES.find((n) => n.id === id);
}

const order = (id: string) => {
  const i = SENSOR_NODES.findIndex((n) => n.id === id);
  return i === -1 ? SENSOR_NODES.length : i;
};

/** Düğümleri krokideki sıraya (Sol, Orta, Sağ, sonra diğerleri alfabetik) dizer. */
export function compareNodes(a: string, b: string): number {
  return order(a) - order(b) || a.localeCompare(b);
}

/** Bir düğümün son paketi ve telefona ulaştığı an. */
export interface NodePacket {
  node: string;
  telemetry: Telemetry;
  receivedAt: number;
}

const finite = (v: number | undefined): v is number => v !== undefined && Number.isFinite(v);

function mean(values: number[]): number {
  return values.length ? values.reduce((s, v) => s + v, 0) / values.length : Number.NaN;
}

function max(values: number[]): number {
  return values.length ? Math.max(...values) : Number.NaN;
}

/**
 * Düğümlerin son paketlerinden sınıf değerini hesaplar.
 *
 * - Sıcaklık, nem, ısı, menfez, ışık: ortalama
 * - Ses (ortalama ve tepe): en yüksek; sınıfın gürültülü bir bölgesi gözden kaçmasın
 * - Hava kalitesi: en kötü (en yüksek CO₂); ısınmakta olan MQ-135 hesaba katılmaz
 * - Pencereler: düğüm sırasıyla art arda (Pencere 1, Pencere 2…); biri açıksa "açık"
 * - Yazılımın ek değerleri: hissedilen sıcaklık ortalama, ses etkinliği en gürültülü düğümden,
 *   havalandırma önerisi Orta düğümden, kirlilik oranı en kötü düğümden; bir düğüm kalibrasyon isterse sınıf da ister
 *
 * Son `freshMs` içinde veri göndermeyen düğüm dışarıda bırakılır. Hiçbir düğüm taze değilse son değerler
 * korunur (zaman damgası eski kalır; değerlendirme "veri gelmiyor" uyarısını verir).
 */
export function combineNodes(packets: NodePacket[], now: number, freshMs = NODE_FRESH_MS): Telemetry | undefined {
  if (!packets.length) return undefined;
  const sorted = [...packets].sort((a, b) => compareNodes(a.node, b.node));
  const fresh = sorted.filter((p) => now - p.receivedAt <= freshMs);
  const use = (fresh.length ? fresh : sorted).map((p) => p.telemetry);

  const pick = (k: 'temp' | 'hum' | 'lux' | 'noise' | 'roomTemp' | 'ductTemp' | 'noisePeak' | 'feelsLike' | 'pollution') => use.map((t) => t[k]).filter(finite);

  const co2Ready = use.filter((t) => finite(t.co2) && !t.warmup).map((t) => t.co2);
  const co2Warm = use.filter((t) => finite(t.co2) && t.warmup).map((t) => t.co2);
  const co2 = co2Ready.length ? max(co2Ready) : max(co2Warm);
  // Yazılım ısınma süresince CO₂'yi null gönderir; değer olmasa da "ısınıyor" bilgisi korunur.
  const warmup = co2Ready.length ? false : co2Warm.length || use.some((t) => t.warmup) ? true : undefined;

  const windowLists = use.map((t) => t.windows).filter((w): w is boolean[] => !!w);
  const windows = windowLists.length ? windowLists.flat() : undefined;

  const roomTemp = mean(pick('roomTemp'));
  const ductTemp = mean(pick('ductTemp'));
  const noisePeak = max(pick('noisePeak'));
  const feelsLike = mean(pick('feelsLike'));
  // MQ-135'in kalibrasyon havasına göre kirlilik oranı: CO₂ gibi en kötü düğüm esas alınır (ısınan hariç).
  const pollution = max(use.filter((t) => !t.warmup).map((t) => t.pollution).filter(finite));
  // Sesin etkinliği en gürültülü düğümden alınır (ses de en yüksek değerle gösterilir).
  const loudest = use.filter((t) => t.soundActivity).sort((a, b) => (finite(b.noise) ? b.noise : -1) - (finite(a.noise) ? a.noise : -1))[0];

  return {
    ts: Math.max(...use.map((t) => t.ts)),
    device: 'sinif',
    temp: mean(pick('temp')),
    hum: mean(pick('hum')),
    co2,
    warmup,
    noise: max(pick('noise')),
    noisePeak: Number.isFinite(noisePeak) ? noisePeak : undefined,
    lux: mean(pick('lux')),
    roomTemp: Number.isFinite(roomTemp) ? roomTemp : undefined,
    ductTemp: Number.isFinite(ductTemp) ? ductTemp : undefined,
    windows,
    window: windows ? windows.some(Boolean) : undefined,
    feelsLike: Number.isFinite(feelsLike) ? feelsLike : undefined,
    pollution: Number.isFinite(pollution) ? pollution : undefined,
    soundActivity: loudest?.soundActivity,
    co2Calibrate: use.some((t) => t.co2Calibrate) || undefined,
    ventilation: use.find((t) => t.ventilation)?.ventilation,
  };
}

/** Uygulamanın gösterdiği tek bir düğüm satırı (sistem kartı, kroki, akış). */
export interface NodeSummary {
  id: string;
  label: string;
  def?: SensorNodeDef;
  /** online: veri geliyor · offline: koptu (LWT ya da zaman aşımı) · waiting: hiç veri gelmedi */
  state: 'online' | 'offline' | 'waiting';
  telemetry?: Telemetry;
  receivedAt?: number;
  /** Son durum mesajı (yazılım sürümü, IP, bağlantı türü, sensör sağlığı) */
  status?: NodeStatus;
}

/** Gösterilecek düğüm listesi. Beklenen üç düğüm her zaman listelenir (gelmeyen "bekleniyor" görünür). */
export function nodeSummaries(
  sensors: Record<string, { telemetry: Telemetry; receivedAt: number }>,
  status: Record<string, NodeStatus | undefined>,
): NodeSummary[] {
  const ids = new Set<string>([
    ...SENSOR_NODES.map((n) => n.id),
    ...Object.keys(sensors),
    ...Object.keys(status).filter((k) => k !== VISION_NODE),
  ]);
  return [...ids].sort(compareNodes).map((id) => {
    const s = sensors[id];
    const st = status[id];
    const state: NodeSummary['state'] = st?.online ? 'online' : st || s ? 'offline' : 'waiting';
    return { id, label: nodeLabel(id), def: nodeDef(id), state, telemetry: s?.telemetry, receivedAt: s?.receivedAt, status: st };
  });
}

/** Tavan klimasının çalışma durumu: menfez (kanal) ile sınıf sıcaklığı arasındaki farktan çıkarılır. */
export type HvacMode = 'heating' | 'cooling' | 'idle';

/**
 * Menfez sınıftan bu kadar sıcak/soğuksa klima ısıtıyor/soğutuyor sayılır (°C). Klima kapalıyken fark 2–2,5 °C'ye
 * çıkabilir (iki DS18B20'nin ±0,5 °C hatası + tavanda toplanan sıcak hava); çalışırken üflenen hava ısıtmada
 * 10–20 °C, soğutmada 8–12 °C farklıdır ve inverter kısıldığında bile genelde 3 °C'nin üstünde kalır.
 * Kayıt servisinde aynı değer: `vision/aeroclass_vision/reports.py → HVAC_DELTA`.
 */
export const HVAC_DELTA = 3;

export function hvacMode(ductTemp: number | undefined, roomTemp: number | undefined): HvacMode | undefined {
  if (!finite(ductTemp) || !finite(roomTemp)) return undefined;
  const d = ductTemp - roomTemp;
  if (d >= HVAC_DELTA) return 'heating';
  if (d <= -HVAC_DELTA) return 'cooling';
  return 'idle';
}

/** Klima durumunu belirlemek için sınıf sıcaklığı: varsa DS18B20 (ısı), yoksa DHT11. */
export function roomReference(t: Pick<Telemetry, 'roomTemp' | 'temp'> | undefined): number | undefined {
  if (!t) return undefined;
  if (finite(t.roomTemp)) return t.roomTemp;
  return finite(t.temp) ? t.temp : undefined;
}

export const HVAC_TEXT: Record<HvacMode, string> = {
  heating: 'Isıtıyor',
  cooling: 'Soğutuyor',
  idle: 'Kapalı',
};

const fmt1 = (v: number, d: number) => v.toLocaleString('tr-TR', { minimumFractionDigits: d, maximumFractionDigits: d });

/** Krokide düğümün altında gösterilen en fazla iki kısa ölçüm (ör. "412 lx", "22,8 °C"). */
export function nodeBrief(t: Telemetry | undefined): string[] {
  if (!t) return [];
  const out: string[] = [];
  if (finite(t.lux)) out.push(`${fmt1(t.lux, 0)} lx`);
  if (finite(t.temp)) out.push(`${fmt1(t.temp, 1)} °C`);
  else if (finite(t.roomTemp)) out.push(`${fmt1(t.roomTemp, 1)} °C`);
  if (out.length < 2 && finite(t.hum)) out.push(`%${fmt1(t.hum, 0)}`);
  if (out.length < 2 && finite(t.noise)) out.push(`${fmt1(t.noise, 0)} dB`);
  return out.slice(0, 2);
}

/** Pencere adları: `Pencere 1`, `Pencere 2`… */
export const windowLabel = (i: number) => `Pencere ${i + 1}`;

/** "1/2 açık", "Kapalı", "—" */
export function windowsText(windows: boolean[] | undefined): string {
  if (!windows?.length) return '—';
  const open = windows.filter(Boolean).length;
  if (windows.length === 1) return open ? 'Açık' : 'Kapalı';
  if (open === 0) return 'Kapalı';
  if (open === windows.length) return 'Hepsi açık';
  return `${open}/${windows.length} açık`;
}
