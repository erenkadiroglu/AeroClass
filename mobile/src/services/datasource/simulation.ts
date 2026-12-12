import { sensorTopics } from '@/domain/firmware';
import { encodeVisionCommand, topics } from '@/domain/schema';
import type { CameraState, VisionCommand } from '@/domain/types';
import { SIM_NODES, SimulationEngine, type Scenario, type SimNode } from '@/services/simulation/engine';

import type { Backfill, DataSource, DataSourceHandlers, MqttConfig, RawMessage } from './types';

const TELEMETRY_MS = 2000;
const OCCUPANCY_MS = 3000;

/**
 * Donanım yokken kullanılan veri kaynağı. Gerçek cihazların (üç ESP32 düğümü, yazılım FW 0.6, ve kişi sayım
 * servisi) göndereceği MQTT mesajlarının aynısını aynı konulara üretir; uygulamanın geri kalanı farkı görmez.
 */

/** Düğümlerin montaj rehberine göre sensörleri (yazılımın `saglik` mesajındaki adlarla) */
const NODE_SENSORS: Record<SimNode, string[]> = {
  sol: ['mq135', 'ds18b20', 'bh1750', 'inmp441'],
  orta: ['dht11', 'ds18b20'],
  sag: ['mq135', 'dht11', 'bh1750', 'inmp441'],
};
export class SimulationDataSource implements DataSource {
  readonly kind = 'simulation' as const;
  private engine = new SimulationEngine({ timeScale: 20 });
  private timers: ReturnType<typeof setInterval>[] = [];
  private handlers?: DataSourceHandlers;
  private emit?: (topic: string, body: unknown) => void;
  private t;
  private sensors;
  private paused = false;

  constructor(cfg: Pick<MqttConfig, 'prefix' | 'roomId' | 'sensorRoot'>) {
    this.t = topics(cfg.prefix, cfg.roomId);
    this.sensors = sensorTopics(cfg.sensorRoot);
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
    const raw = (h: ReturnType<SimulationEngine['history']>) => [
      ...SIM_NODES.flatMap((n) => h.nodes[n].map(toRaw(this.sensors.of(n, 'telemetri')))),
      ...h.occupancy.map(toRaw(this.t.occupancy)),
    ];
    return { recent: raw(r), daily: raw(d) };
  }

  start(handlers: DataSourceHandlers) {
    this.handlers = handlers;
    handlers.onConnection('connecting');
    const emit = (topic: string, body: unknown) =>
      handlers.onMessage({ topic, payload: JSON.stringify(body), receivedAt: Date.now(), direction: 'in' });
    this.emit = emit;

    // Gerçek bağlantıdaki gibi önce cihaz durumları (retained) gelir.
    setTimeout(() => {
      handlers.onConnection('online');
      SIM_NODES.forEach((n, i) => {
        emit(this.sensors.of(n, 'durum'), this.nodeStatus(n, i));
        emit(this.sensors.of(n, 'saglik'), this.nodeHealth(n));
      });
      emit(this.t.visionStatus, this.visionStatus());
      this.emitNodes(Date.now());
      if (this.counting()) emit(this.t.occupancy, this.engine.occupancyPayload());
    }, 350);

    let last = Date.now();
    this.timers.push(
      setInterval(() => {
        const now = Date.now();
        this.engine.step((now - last) / 1000);
        last = now;
        this.emitNodes(now);
      }, TELEMETRY_MS),
      // Gerçek servis gibi: kamera görüntüsü yokken kişi sayısı yayımlanmaz.
      setInterval(() => this.counting() && emit(this.t.occupancy, this.engine.occupancyPayload()), OCCUPANCY_MS),
    );
  }

  stop() {
    this.timers.forEach(clearInterval);
    this.timers = [];
    this.handlers?.onConnection('idle');
    this.handlers = undefined;
    this.emit = undefined;
  }

  /** "Sağ düğüm koptu" senaryosunda Sağ düğüm susar. */
  private nodeUp(n: SimNode): boolean {
    return !(n === 'sag' && this.engine.state.scenario === 'node-lost');
  }

  /** Yazılımın retained `durum` mesajı; düğüm kopunca broker LWT olarak `cevrimdisi` yayımlar. */
  private nodeStatus(n: SimNode, i: number) {
    return this.nodeUp(n)
      ? { durum: 'cevrimici', rol: n, fw: '0.6.0-sim', ip: `192.168.137.${41 + i}`, baglanti: 'bulut' }
      : { durum: 'cevrimdisi' };
  }

  /** Yazılımın retained `saglik` mesajı: her sensörün durumu ("ok" ya da arıza kodu). */
  private nodeHealth(n: SimNode) {
    const fault = n === 'sol' && this.engine.state.scenario === 'sensor-fault';
    return { dugum: `${n}-01`, sensorler: Object.fromEntries(NODE_SENSORS[n].map((k) => [k, fault && k === 'bh1750' ? 'bulunamadi' : 'ok'])) };
  }

  private emitNodes(now: number) {
    const p = this.engine.nodePayloads(now);
    SIM_NODES.forEach((n) => this.nodeUp(n) && this.emit?.(this.sensors.of(n, 'telemetri'), p[n]));
  }

  private cameraState(): CameraState {
    return this.engine.state.scenario === 'camera-lost' ? 'no_signal' : 'ok';
  }

  /** Gerçek servis gibi: kamera görüntüsü yokken veya sayım duraklatılmışken kişi sayısı yayımlanmaz. */
  private counting(): boolean {
    return this.cameraState() === 'ok' && !this.paused;
  }

  private visionStatus() {
    return { online: true, fw: 'yolo11s-sim', camera: this.cameraState(), paused: this.paused, roi: true };
  }

  sendVisionCommand(cmd: VisionCommand): boolean {
    if (!this.handlers) return false;
    const payload = encodeVisionCommand(cmd);
    this.handlers.onMessage({ topic: this.t.visionCommand, payload, receivedAt: Date.now(), direction: 'out' });
    // Servisin komutu alıp durumunu bildirmesini taklit et.
    setTimeout(() => {
      this.paused = cmd.paused;
      this.emit?.(this.t.visionStatus, this.visionStatus());
    }, 400);
    return true;
  }

  setScenario(s: Scenario) {
    const before = this.cameraState();
    const sagBefore = this.nodeUp('sag');
    const faultBefore = this.engine.state.scenario === 'sensor-fault';
    this.engine.setScenario(s);
    const after = this.cameraState();
    // Kamera durumu değişince gerçek servis gibi retained durum mesajı gönderilir.
    if (after !== before) this.emit?.(this.t.visionStatus, this.visionStatus());
    // Düğüm kopunca broker LWT'yi (çevrimdışı) yayımlar; geri gelince düğüm kendisi "çevrimiçi" yazar.
    if (this.nodeUp('sag') !== sagBefore) this.emit?.(this.sensors.of('sag', 'durum'), this.nodeStatus('sag', 2));
    // Sensör durumu değişince yazılım `saglik` mesajını yeniden yayımlar.
    if ((s === 'sensor-fault') !== faultBefore) this.emit?.(this.sensors.of('sol', 'saglik'), this.nodeHealth('sol'));
  }

  get scenario(): Scenario {
    return this.engine.state.scenario;
  }
}
