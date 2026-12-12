import type { ConnectionState, VisionCommand } from '@/domain/types';

/**
 * Ham mesaj olayı. Kaynak ne olursa olsun (simülasyon veya MQTT) mesajlar bu biçimde
 * yayımlanır ve aynı ayrıştırma hattından geçer.
 */
export interface RawMessage {
  topic: string;
  payload: string;
  receivedAt: number;
  direction: 'in' | 'out';
}

export interface DataSourceHandlers {
  onMessage: (msg: RawMessage) => void;
  onConnection: (state: ConnectionState, detail?: string) => void;
}

export interface Backfill {
  /** Son dakikaların ham mesajları (5 ve 30 dk grafikleri) */
  recent: RawMessage[];
  /** Son 24 saatin dakikalık mesajları */
  daily: RawMessage[];
}

export interface DataSource {
  readonly kind: 'simulation' | 'mqtt';
  /** Varsa bağlantı öncesi geçmiş veri (yalnızca simülasyon) */
  backfill?(): Backfill;
  start(handlers: DataSourceHandlers): void;
  stop(): void;
  /** Kişi sayımını duraklatır / sürdürür. Bağlantı yoksa false döner. */
  sendVisionCommand(cmd: VisionCommand): boolean;
}

export interface MqttConfig {
  url: string;
  username?: string;
  password?: string;
  /** Kişi sayımı konularının öneki ve sınıf kimliği: `<prefix>/<roomId>/occupancy` (`aeroclass/sinif-101`) */
  prefix: string;
  roomId: string;
  /** Sensör düğümlerinin (ESP32) konu kökü: `<sensorRoot>/<düğüm>/telemetri` (`aeroforge/aeroclass/d101`) */
  sensorRoot: string;
}
