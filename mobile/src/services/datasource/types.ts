import type { ConnectionState, FanCommand, VisionCommand } from '@/domain/types';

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
  sendFanCommand(cmd: FanCommand): void;
  /** Kişi sayımını duraklatır / sürdürür. Bağlantı yoksa false döner. */
  sendVisionCommand(cmd: VisionCommand): boolean;
}

export interface MqttConfig {
  url: string;
  username?: string;
  password?: string;
  prefix: string;
  roomId: string;
}
