import mqtt, { type MqttClient } from 'mqtt';

import { explainMqttError } from '@/domain/broker';
import { encodeFanCommand, encodeVisionCommand, topics } from '@/domain/schema';
import type { FanCommand, VisionCommand } from '@/domain/types';

import type { DataSource, DataSourceHandlers, MqttConfig } from './types';

/**
 * Gerçek donanıma bağlanan veri kaynağı.
 *
 * Telefon MQTT broker'a WebSocket üzerinden bağlanır (ws:// veya wss://). ESP32 ve görüntü işleme
 * servisi aynı broker'a TCP (1883) ile bağlanıp sözleşmedeki başlıklara yayın yapar.
 */
export class MqttDataSource implements DataSource {
  readonly kind = 'mqtt' as const;
  private client?: MqttClient;
  private handlers?: DataSourceHandlers;
  private t;

  constructor(private cfg: MqttConfig) {
    this.t = topics(cfg.prefix, cfg.roomId);
  }

  start(handlers: DataSourceHandlers) {
    this.handlers = handlers;
    handlers.onConnection('connecting', this.cfg.url);

    let client: MqttClient;
    try {
      client = mqtt.connect(this.cfg.url, {
        clientId: `aeroclass-app-${Math.random().toString(16).slice(2, 10)}`,
        username: this.cfg.username || undefined,
        password: this.cfg.password || undefined,
        protocolVersion: 4,
        clean: true,
        keepalive: 30,
        connectTimeout: 8000,
        reconnectPeriod: 3000,
      });
    } catch (e) {
      handlers.onConnection('error', e instanceof Error ? e.message : String(e));
      return;
    }
    this.client = client;

    client.on('connect', () => {
      handlers.onConnection('online', this.cfg.url);
      client.subscribe([this.t.telemetry, this.t.occupancy, this.t.status], { qos: 0 }, (err) => {
        if (err) handlers.onConnection('error', `Abonelik başarısız: ${err.message}`);
      });
    });
    client.on('reconnect', () => handlers.onConnection('reconnecting', this.cfg.url));
    client.on('offline', () => handlers.onConnection('offline', 'Broker ile bağlantı koptu'));
    client.on('error', (err) => handlers.onConnection('error', explainMqttError(err.message)));
    client.on('message', (topic, payload) => {
      handlers.onMessage({ topic, payload: payload.toString(), receivedAt: Date.now(), direction: 'in' });
    });
  }

  stop() {
    const c = this.client;
    this.client = undefined;
    if (c) {
      c.removeAllListeners();
      c.end(true);
    }
    this.handlers?.onConnection('idle');
    this.handlers = undefined;
  }

  sendFanCommand(cmd: FanCommand) {
    const payload = encodeFanCommand(cmd);
    if (!this.client?.connected) {
      this.handlers?.onConnection('error', 'Komut gönderilemedi: broker bağlantısı yok');
      return;
    }
    this.client.publish(this.t.fanCommand, payload, { qos: 1 });
    this.handlers?.onMessage({ topic: this.t.fanCommand, payload, receivedAt: Date.now(), direction: 'out' });
  }

  sendVisionCommand(cmd: VisionCommand): boolean {
    if (!this.client?.connected) return false;
    const payload = encodeVisionCommand(cmd);
    // Retained: servis o an kapalı olsa da açıldığında son tercihi broker'dan alır.
    this.client.publish(this.t.visionCommand, payload, { qos: 1, retain: true });
    this.handlers?.onMessage({ topic: this.t.visionCommand, payload, receivedAt: Date.now(), direction: 'out' });
    return true;
  }
}
