import mqtt, { type MqttClient } from 'mqtt';

import { explainMqttError } from '@/domain/broker';
import { sensorTopics } from '@/domain/firmware';
import { encodeVisionCommand, topics } from '@/domain/schema';
import type { VisionCommand } from '@/domain/types';

import type { DataSource, DataSourceHandlers, MqttConfig } from './types';

/**
 * Gerçek donanıma bağlanan veri kaynağı.
 *
 * Uygulama EMQX Cloud'a şifreli WebSocket (wss://, 8084) ile bağlanır. Üç ESP32 düğümü ve kişi sayım servisi
 * aynı broker'a MQTT/TLS (8883) ile bağlanıp kendi konularına yayın yapar:
 * - sensör düğümleri: `<sensorRoot>/#` (yazılımın şeması, bkz. `firmware.ts`)
 * - kişi sayımı: `<prefix>/<roomId>/occupancy` ve `…/status/vision` (bkz. `schema.ts`)
 * - kamera analizi (ML programı): `<prefix>/<roomId>/analysis` ve `…/status/analysis` (bkz. `classAnalysis.ts`)
 * - sınıf durumu modelleri: `<prefix>/<roomId>/roomstate` ve `…/status/roomstate` (bkz. `roomState.ts`)
 */
export class MqttDataSource implements DataSource {
  readonly kind = 'mqtt' as const;
  private client?: MqttClient;
  private handlers?: DataSourceHandlers;
  private t;
  private sensors;

  constructor(private cfg: MqttConfig) {
    this.t = topics(cfg.prefix, cfg.roomId);
    this.sensors = sensorTopics(cfg.sensorRoot);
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
      client.subscribe([this.sensors.all, this.t.occupancy, this.t.visionStatus, this.t.reports, this.t.recorderStatus, this.t.analysis, this.t.analysisStatus, this.t.roomState, this.t.roomStateStatus], { qos: 0 }, (err) => {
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

  sendVisionCommand(cmd: VisionCommand): boolean {
    if (!this.client?.connected) return false;
    const payload = encodeVisionCommand(cmd);
    // Retained: servis o an kapalı olsa da açıldığında son tercihi broker'dan alır.
    this.client.publish(this.t.visionCommand, payload, { qos: 1, retain: true });
    this.handlers?.onMessage({ topic: this.t.visionCommand, payload, receivedAt: Date.now(), direction: 'out' });
    return true;
  }
}
