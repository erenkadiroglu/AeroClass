/**
 * Donanım simülatörü: ESP32 ve kişi sayım servisinin yerine geçip MQTT broker'a gerçek mesajlar yayımlar.
 * Uygulamanın "Canlı (MQTT)" modunu donanım olmadan uçtan uca denemek için kullanılır.
 *
 *   npm run simulate                                   # varsayılan: HiveMQ herkese açık broker
 *   npm run simulate -- --url mqtt://localhost:1883    # yerel Mosquitto
 *   npm run simulate -- --room sinif-101 --scenario stuffy
 *
 * Uygulamadan "sayımı duraklat" komutu (cmd/vision) gelirse gerçek servis gibi sayı göndermeyi keser.
 *
 * Seçenekler: --url, --prefix, --room, --scenario (auto|lesson|break|stuffy|noisy|ventilate|empty),
 *             --speed (zaman ölçeği, varsayılan 20), --username, --password
 */
import mqtt from 'mqtt';

import { topics } from '../src/domain/schema';
import { SCENARIOS, SimulationEngine, type Scenario } from '../src/services/simulation/engine';

function arg(name: string, fallback: string): string {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 && process.argv[i + 1] ? process.argv[i + 1]! : fallback;
}

const url = arg('url', 'mqtt://broker.hivemq.com:1883');
const prefix = arg('prefix', 'aeroclass');
const room = arg('room', 'sinif-101');
const scenario = arg('scenario', 'auto') as Scenario;
const speed = Number(arg('speed', '20'));
const t = topics(prefix, room);

if (!SCENARIOS.some((s) => s.key === scenario)) {
  console.error(`Bilinmeyen senaryo: ${scenario}. Seçenekler: ${SCENARIOS.map((s) => s.key).join(', ')}`);
  process.exit(1);
}

const engine = new SimulationEngine({ timeScale: speed, device: 'esp32-sim' });
engine.setScenario(scenario);

const offline = JSON.stringify({ online: false });
const client = mqtt.connect(url, {
  clientId: `aeroclass-sim-${Math.random().toString(16).slice(2, 8)}`,
  username: arg('username', '') || undefined,
  password: arg('password', '') || undefined,
  will: { topic: t.statusOf('esp32'), payload: Buffer.from(offline), retain: true, qos: 1 },
  reconnectPeriod: 3000,
});

let timers: ReturnType<typeof setInterval>[] = [];
let paused = false;
const visionStatus = () => JSON.stringify({ online: true, fw: 'yolo11s-sim', camera: 'ok', paused, roi: true });

client.on('connect', () => {
  console.log(`Bağlandı: ${url}\nBaşlık kökü: ${t.base}\nSenaryo: ${scenario}\n`);
  client.publish(t.statusOf('esp32'), JSON.stringify({ online: true, ip: '127.0.0.1', fw: '1.0.0-sim' }), { retain: true, qos: 1 });
  client.publish(t.statusOf('vision'), visionStatus(), { retain: true, qos: 1 });
  client.subscribe(t.visionCommand, { qos: 1 });

  timers.forEach(clearInterval);
  let last = Date.now();
  timers = [
    setInterval(() => {
      const now = Date.now();
      engine.step((now - last) / 1000);
      last = now;
      const p = engine.telemetryPayload(now);
      client.publish(t.telemetry, JSON.stringify(p));
      process.stdout.write(
        `\r CO₂ ${String(p.co2).padStart(4)} ppm | ${p.temp.toFixed(1)} °C | %${p.hum} | ${p.noise.toFixed(0)} dB | ${String(p.lux).padStart(4)} lx | kişi ${String(engine.state.people).padStart(2)} | pencere ${p.window ? 'açık ' : 'kapalı'}${paused ? ' | sayım duraklatıldı' : ''} `,
      );
    }, 2000),
    setInterval(() => !paused && client.publish(t.occupancy, JSON.stringify(engine.occupancyPayload())), 3000),
  ];
});

client.on('message', (topic, payload) => {
  if (topic !== t.visionCommand) return;
  try {
    const cmd = JSON.parse(payload.toString()) as { paused?: unknown };
    paused = cmd.paused === true;
    client.publish(t.statusOf('vision'), visionStatus(), { retain: true, qos: 1 });
    console.log(`\nSayım ${paused ? 'duraklatıldı' : 'sürdürülüyor'} (uygulamadan komut)`);
  } catch {
    console.log(`\nGeçersiz sayım komutu yok sayıldı: ${payload.toString()}`);
  }
});

client.on('error', (e) => console.error(`\nMQTT hatası: ${e.message}`));
client.on('reconnect', () => console.log('\nYeniden bağlanılıyor…'));

const shutdown = () => {
  timers.forEach(clearInterval);
  client.publish(t.statusOf('esp32'), offline, { retain: true, qos: 1 }, () => {
    client.publish(t.statusOf('vision'), offline, { retain: true, qos: 1 }, () => client.end(false, {}, () => process.exit(0)));
  });
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
