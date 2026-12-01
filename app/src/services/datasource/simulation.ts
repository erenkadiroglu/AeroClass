import { encodeFanCommand, topics } from '@/domain/schema';
import type { FanCommand } from '@/domain/types';
import { SimulationEngine, type Scenario } from '@/services/simulation/engine';

import type { Backfill, DataSource, DataSourceHandlers, RawMessage } from './types';

const TELEMETRY_MS = 2000;
const OCCUPANCY_MS = 3000;

/**
 * Donanım yokken kullanılan veri kaynağı. Gerçek cihazların göndereceği MQTT mesajlarının
 * aynısını üretir; uygulamanın geri kalanı farkı görmez.
 */
export class SimulationDataSource implements DataSource {
  readonly kind = 'simulation' as const;
  private engine = new SimulationEngine({ timeScale: 20 });
  private timers: ReturnType<typeof setInterval>[] = [];
  private handlers?: DataSourceHandlers;
  private t;

  constructor(prefix: string, roomId: string) {
    this.t = topics(prefix, roomId);
  }

  backfill(): Backfill {
    const now = Date.now();
    const toRaw = (topic: string) => (body: { ts: number }): RawMessage => ({
      topic,
      payload: JSON.stringify(body),
      receivedAt: body.ts,
      direction: 'in',
    });
    // 24 saatlik görünüm: gerçek zaman ölçeğinde, dakikada bir örnek
    const dayStart = new Date(now - 24 * 3600_000);
    const day = new SimulationEngine({ timeScale: 1, seed: 7, startClock: dayStart.getHours() * 3600 + dayStart.getMinutes() * 60 });
    const d = day.history(24 * 60, 60, now - 60_000);
    // Son 30 dakika: canlı akışla aynı motor ve hızda, 2 saniyede bir örnek
    const r = this.engine.history(900, TELEMETRY_MS / 1000, now - TELEMETRY_MS);
    return {
      recent: [...r.telemetry.map(toRaw(this.t.telemetry)), ...r.occupancy.map(toRaw(this.t.occupancy))],
      daily: [...d.telemetry.map(toRaw(this.t.telemetry)), ...d.occupancy.map(toRaw(this.t.occupancy))],
    };
  }

  start(handlers: DataSourceHandlers) {
    this.handlers = handlers;
    handlers.onConnection('connecting');
    const emit = (topic: string, body: unknown) =>
      handlers.onMessage({ topic, payload: JSON.stringify(body), receivedAt: Date.now(), direction: 'in' });

    // Gerçek bağlantıdaki gibi önce cihaz durumları (retained) gelir.
    setTimeout(() => {
      handlers.onConnection('online');
      emit(this.t.statusOf('esp32'), { online: true, ip: '192.168.1.42', fw: '1.0.0-sim' });
      emit(this.t.statusOf('vision'), { online: true, fw: 'yolo11n-sim' });
      emit(this.t.telemetry, this.engine.telemetryPayload());
      emit(this.t.occupancy, this.engine.occupancyPayload());
    }, 350);

    let last = Date.now();
    this.timers.push(
      setInterval(() => {
        const now = Date.now();
        this.engine.step((now - last) / 1000);
        last = now;
        emit(this.t.telemetry, this.engine.telemetryPayload(now));
      }, TELEMETRY_MS),
      setInterval(() => emit(this.t.occupancy, this.engine.occupancyPayload()), OCCUPANCY_MS),
    );
  }

  stop() {
    this.timers.forEach(clearInterval);
    this.timers = [];
    this.handlers?.onConnection('idle');
    this.handlers = undefined;
  }

  sendFanCommand(cmd: FanCommand) {
    const payload = encodeFanCommand(cmd);
    this.handlers?.onMessage({ topic: this.t.fanCommand, payload, receivedAt: Date.now(), direction: 'out' });
    // Komutun cihaza ulaşma gecikmesini taklit et.
    setTimeout(() => this.engine.applyFanCommand(cmd), 250);
  }

  setScenario(s: Scenario) {
    this.engine.setScenario(s);
  }

  get scenario(): Scenario {
    return this.engine.state.scenario;
  }
}
