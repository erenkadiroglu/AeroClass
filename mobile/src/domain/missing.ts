import { faultText, nodeFaults } from './firmware';
import { METRICS } from './metrics';
import { NODE_FRESH_MS, nodeLabel } from './nodes';
import type { NodeStatus, SensorMetricKey, Telemetry } from './types';

/**
 * Bir ölçüm ekranda "—" olduğunda nedenini söyler ("Sol düğüm 2 dk'dır veri göndermiyor", "MQ-135 ısınıyor").
 * Sunumda ve arıza ararken boş bir çizgi yerine neyin eksik olduğu görünür. Ölçümü gönderen düğümler
 * `METRICS[key].nodes` listesindedir; düğümlerden biri çalışıyorsa değer zaten gelir, bu yüzden ilk nedeni
 * düğüm sırasıyla verir.
 */

/** Ölçüm → onu üreten sensörün arıza kodu (düğüm yazılımındaki ad) */
const METRIC_SENSOR: Record<SensorMetricKey, string> = {
  co2: 'mq135',
  temp: 'dht11',
  hum: 'dht11',
  roomTemp: 'ds18b20',
  ductTemp: 'ds18b20',
  noise: 'inmp441',
  lux: 'bh1750',
};

const SENSOR_SHORT: Record<string, string> = {
  mq135: 'MQ-135',
  dht11: 'DHT11',
  ds18b20: 'DS18B20',
  bh1750: 'BH1750',
  inmp441: 'INMP441',
};

export interface MissingInput {
  now: number;
  /** Her düğümün son paketi ve alındığı an */
  sensors: Record<string, { telemetry: Telemetry; receivedAt: number } | undefined>;
  nodes: Partial<Record<string, NodeStatus>>;
}

const ago = (ms: number) => {
  const m = Math.round(ms / 60_000);
  return m < 1 ? `${Math.max(1, Math.round(ms / 1000))} sn'dir` : m < 60 ? `${m} dk'dır` : `${Math.round(m / 60)} saattir`;
};

/** Değer yoksa kısa neden; değer varsa ya da neden bilinmiyorsa tanımsız. */
export function missingReason(key: SensorMetricKey, i: MissingInput): string {
  const sensor = METRIC_SENSOR[key];
  const reasons: string[] = [];
  for (const id of METRICS[key].nodes) {
    const label = `${nodeLabel(id)} düğüm`;
    const entry = i.sensors[id];
    const status = i.nodes[id];
    if (status && !status.online) {
      reasons.push(`${label} çevrimdışı`);
      continue;
    }
    if (!entry) {
      reasons.push(`${label}den veri gelmedi`);
      continue;
    }
    const age = i.now - entry.receivedAt;
    if (age > NODE_FRESH_MS) {
      reasons.push(`${label} ${ago(age)} veri göndermiyor`);
      continue;
    }
    const fault = nodeFaults({ telemetry: entry.telemetry, status }).find(([k]) => k === sensor);
    if (fault) {
      reasons.push(`${SENSOR_SHORT[sensor] ?? sensor} arızalı${fault[1] ? ` (${faultText(fault[1])})` : ''}`);
      continue;
    }
    if (key === 'co2' && entry.telemetry.warmup) {
      reasons.push('MQ-135 ısınıyor (~3 dk)');
      continue;
    }
    reasons.push(`${label} bu ölçümü göndermiyor`);
  }
  // Aynı nedenleri birleştir: "Sol düğüm çevrimdışı · Sağ düğüm çevrimdışı" yerine tek tek kısa liste
  const unique = [...new Set(reasons)];
  return unique.length ? unique.join(' · ') : 'Veri bekleniyor';
}
