import { analysisFlowDetail } from './classAnalysis';
import type { FwKind } from './firmware';
import { nodeDef, nodeLabel } from './nodes';
import { roomFlowDetail } from './roomState';

/**
 * Veri akışı günlüğünde her mesajın başlığı: genel "Sensör" yerine hangi düğümden ve hangi sensörlerden
 * geldiği yazılır (ör. "Sol düğüm · ölçüm" / "BH1750 ışık · DS18B20 termometre · MC-38 pencere · INMP441 ses · MQ-135 hava").
 */
export interface FlowLabel {
  title: string;
  detail?: string;
}

/** Yazılımın telemetri alanı → o alanı ölçen sensör (gönderilen sırayla değil, bu sırayla yazılır). */
const TELEMETRY_SENSORS: [field: string, label: string][] = [
  ['ic', 'DHT11 sıcaklık/nem'],
  ['dis_sicaklik_c', 'DS18B20 termometre'],
  ['menfez_sicaklik_c', 'DS18B20 menfez'],
  ['isik_lux', 'BH1750 ışık'],
  ['pencere_1_acik', 'MC-38 pencere'],
  ['pencere_2_acik', 'MC-38 pencere'],
  ['ses', 'INMP441 ses'],
  ['hava', 'MQ-135 hava'],
];

const KIND_TEXT: Record<FwKind, string> = {
  telemetri: 'ölçüm',
  durum: 'bağlantı durumu',
  saglik: 'sensör sağlığı',
  olay: 'olay',
  ozet: 'dakikalık özet',
};

function parseObject(raw: string): Record<string, unknown> | undefined {
  try {
    const v: unknown = JSON.parse(raw);
    return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : undefined;
  } catch {
    return undefined;
  }
}

/** Telemetri paketinde değeri olan alanların sensörleri; paket okunamazsa düğümün takılı sensörleri. */
export function telemetrySensors(node: string, payload: string): string[] {
  const d = parseObject(payload);
  if (d) {
    const found = TELEMETRY_SENSORS.filter(([field]) => d[field] !== undefined && d[field] !== null).map(([, label]) => label);
    if (found.length) return [...new Set(found)];
  }
  return nodeDef(node)?.sensors ?? [];
}

export type FlowRoute =
  | { fw: { node: string; kind: FwKind } }
  | { vision: 'occupancy' | 'status' | 'command' }
  | { recorder: 'day' | 'lessons' | 'week' | 'status' }
  | { analysis: 'data' | 'status' }
  | { roomState: 'data' | 'status' };

const RECORDER_TEXT = { day: 'günlük karne', lessons: 'ders raporları', week: 'haftalık rapor', status: 'servis durumu' } as const;

export function describeMessage(route: FlowRoute, payload: string): FlowLabel {
  if ('fw' in route) {
    const { node, kind } = route.fw;
    const title = `${nodeLabel(node)} düğüm · ${KIND_TEXT[kind]}`;
    if (kind === 'telemetri') return { title, detail: telemetrySensors(node, payload).join(' · ') || undefined };
    return { title };
  }
  if ('analysis' in route) {
    return route.analysis === 'data'
      ? { title: 'Kamera analizi · sınıfın özeti', detail: analysisFlowDetail(payload) }
      : { title: 'Kamera analizi · program durumu' };
  }
  if ('roomState' in route) {
    return route.roomState === 'data'
      ? { title: 'Sınıf durumu modelleri · sonuç', detail: roomFlowDetail(payload) }
      : { title: 'Sınıf durumu modelleri · servis durumu' };
  }
  if ('recorder' in route) {
    const title = `Kayıt servisi · ${RECORDER_TEXT[route.recorder]}`;
    if (route.recorder !== 'day') return { title };
    const d = parseObject(payload);
    const letter = (d?.grade as { letter?: unknown } | undefined)?.letter;
    return { title, detail: typeof letter === 'string' && letter !== '—' ? `Ortam notu ${letter}` : undefined };
  }
  switch (route.vision) {
    case 'occupancy': {
      const count = parseObject(payload)?.count;
      return { title: 'Kamera · kişi sayımı', detail: typeof count === 'number' ? `${count} kişi (YOLO)` : 'Tapo C200 + YOLO' };
    }
    case 'status':
      return { title: 'Kamera · servis durumu' };
    case 'command':
      return { title: 'Kamera · komut' };
  }
}
