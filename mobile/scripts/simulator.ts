/**
 * Donanım simülatörü: üç ESP32 düğümünün (Sol, Orta, Sağ; yazılım FW 0.6 şeması) ve kişi sayım servisinin yerine
 * geçip MQTT broker'a gerçek mesajlar yayımlar. Uygulamanın "Canlı (MQTT)" modunu donanım olmadan uçtan uca
 * denemek için kullanılır. Her düğüm gerçekteki gibi ayrı bir MQTT istemcisidir: kendi konuları, kendi LWT'si
 * (Ctrl+C ya da bağlantı kopunca broker `{"durum":"cevrimdisi"}` yayımlar).
 *
 *   npm run simulate -- --url mqtts://<adres>.emqxsl.com:8883 --username <kullanıcı> --password <şifre>
 *   npm run simulate -- --url … --root aeroforge/aeroclass/deneme --scenario stuffy
 *
 * Gerçek düğümler çalışırken aynı köke yayın yapmayın: veriler karışır. Deneme için `--root` ile ayrı bir kök
 * verip uygulamada Ayarlar › Bağlantı › Sensör konu kökünü aynı değere çevirin.
 *
 * Uygulamadan "sayımı duraklat" komutu (cmd/vision) gelirse gerçek servis gibi sayı göndermeyi keser.
 *
 * Seçenekler: --url (zorunlu), --root (sensör kökü), --prefix, --room (kişi sayımı),
 *             --scenario (auto|lesson|break|stuffy|noisy|ventilate|hvac-window|empty|camera-lost|node-lost|
 *                         sensor-fault|dark),
 *             --speed (zaman ölçeği, varsayılan 20), --interval (telemetri aralığı, sn; varsayılan 10),
 *             --username, --password
 */
import mqtt from 'mqtt';

import { DEFAULT_SENSOR_ROOT, sensorTopics } from '../src/domain/firmware';
import { topics } from '../src/domain/schema';
import { SCENARIOS, SIM_NODES, SimulationEngine, type Scenario, type SimNode } from '../src/services/simulation/engine';

function arg(name: string, fallback: string): string {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 && process.argv[i + 1] ? process.argv[i + 1]! : fallback;
}

const url = arg('url', '');
if (!url) {
  console.error('Broker adresi gerekli: --url mqtts://<adres>.emqxsl.com:8883 --username <kullanıcı> --password <şifre>');
  process.exit(1);
}
const prefix = arg('prefix', 'aeroclass');
const room = arg('room', 'sinif-101');
const fw = sensorTopics(arg('root', DEFAULT_SENSOR_ROOT));
const scenario = arg('scenario', 'auto') as Scenario;
const speed = Number(arg('speed', '20'));
const intervalMs = Math.max(1, Number(arg('interval', '10'))) * 1000;
const t = topics(prefix, room);

if (!SCENARIOS.some((s) => s.key === scenario)) {
  console.error(`Bilinmeyen senaryo: ${scenario}. Seçenekler: ${SCENARIOS.map((s) => s.key).join(', ')}`);
  process.exit(1);
}

const engine = new SimulationEngine({ timeScale: speed });
engine.setScenario(scenario);

const visionOffline = JSON.stringify({ online: false });
const nodeOffline = JSON.stringify({ durum: 'cevrimdisi' });
const connect = (id: string, statusTopic: string, offline: string) =>
  mqtt.connect(url, {
    clientId: `aeroclass-sim-${id}-${Math.random().toString(16).slice(2, 8)}`,
    username: arg('username', '') || undefined,
    password: arg('password', '') || undefined,
    will: { topic: statusTopic, payload: Buffer.from(offline), retain: true, qos: 1 },
    reconnectPeriod: 3000,
  });

// Kişi sayım servisi ve üç düğüm: her biri ayrı istemci (ayrı LWT)
const client = connect('vision', t.visionStatus, visionOffline);
const nodeClients = Object.fromEntries(SIM_NODES.map((n) => [n, connect(n, fw.of(n, 'durum'), nodeOffline)])) as Record<SimNode, mqtt.MqttClient>;
const nodeUp = (n: SimNode) => !(n === 'sag' && scenario === 'node-lost');

SIM_NODES.forEach((n, i) => {
  nodeClients[n].on('connect', () => {
    const online = { durum: 'cevrimici', rol: n, fw: '0.6.0-sim', ip: `127.0.0.${i + 2}`, baglanti: 'bulut' };
    nodeClients[n].publish(fw.of(n, 'durum'), nodeUp(n) ? JSON.stringify(online) : nodeOffline, { retain: true, qos: 1 });
    if (nodeUp(n)) nodeClients[n].publish(fw.of(n, 'saglik'), JSON.stringify(engine.nodeHealth(n)), { retain: true, qos: 1 });
  });
  nodeClients[n].on('error', (e) => console.error(`\n${n} MQTT hatası: ${e.message}`));
});

let timers: ReturnType<typeof setInterval>[] = [];
let paused = false;
const visionStatus = () => JSON.stringify({ online: true, fw: 'yolo11s-sim', camera: 'ok', paused, roi: true });

client.on('connect', () => {
  console.log(`Bağlandı: ${url}\nSensör kökü: ${fw.base}\nKişi sayımı kökü: ${t.base}\nSenaryo: ${scenario}\nTelemetri aralığı: ${intervalMs / 1000} sn\n`);
  client.publish(t.visionStatus, visionStatus(), { retain: true, qos: 1 });
  client.subscribe(t.visionCommand, { qos: 1 });

  timers.forEach(clearInterval);
  let last = Date.now();
  timers = [
    setInterval(() => {
      const now = Date.now();
      engine.step((now - last) / 1000);
      last = now;
      const p = engine.nodePayloads(now);
      SIM_NODES.forEach((n) => nodeUp(n) && nodeClients[n].publish(fw.of(n, 'telemetri'), JSON.stringify(p[n])));
      const st = engine.state;
      process.stdout.write(
        `\r CO₂ ${String(Math.round(st.co2)).padStart(4)} ppm | ${st.temp.toFixed(1)} °C | menfez ${st.ductTemp.toFixed(1)} °C (${st.hvac}) | ${st.noise.toFixed(0)} dB | ${String(Math.round(st.lux)).padStart(4)} lx | kişi ${String(st.people).padStart(2)} | pencere ${st.windows.map((w) => (w ? 'A' : 'K')).join('')}${paused ? ' | sayım duraklatıldı' : ''} `,
      );
    }, intervalMs),
    setInterval(() => !paused && client.publish(t.occupancy, JSON.stringify(engine.occupancyPayload())), 3000),
  ];
});

client.on('message', (topic, payload) => {
  if (topic !== t.visionCommand) return;
  try {
    const cmd = JSON.parse(payload.toString()) as { paused?: unknown };
    paused = cmd.paused === true;
    client.publish(t.visionStatus, visionStatus(), { retain: true, qos: 1 });
    console.log(`\nSayım ${paused ? 'duraklatıldı' : 'sürdürülüyor'} (uygulamadan komut)`);
  } catch {
    console.log(`\nGeçersiz sayım komutu yok sayıldı: ${payload.toString()}`);
  }
});

client.on('error', (e) => console.error(`\nMQTT hatası: ${e.message}`));
client.on('reconnect', () => console.log('\nYeniden bağlanılıyor…'));

const shutdown = () => {
  timers.forEach(clearInterval);
  let left = SIM_NODES.length + 1;
  const done = () => --left === 0 && process.exit(0);
  SIM_NODES.forEach((n) => nodeClients[n].publish(fw.of(n, 'durum'), nodeOffline, { retain: true, qos: 1 }, () => nodeClients[n].end(false, {}, done)));
  client.publish(t.visionStatus, visionOffline, { retain: true, qos: 1 }, () => client.end(false, {}, done));
  setTimeout(() => process.exit(0), 3000);
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
