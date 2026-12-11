import type { MqttConfig } from '@/services/datasource/types';

/**
 * Broker ayarı denetimi: kaydetmeden önce yaygın hataları Türkçe uyarıya çevirir.
 * Uyarılar kaydetmeyi engellemez; kullanıcıyı doğru adrese yönlendirir.
 */

export const EMQX_PLACEHOLDER = 'ADRES';
const PUBLIC_TEST_BROKERS = ['broker.hivemq.com', 'broker.emqx.io', 'test.mosquitto.org'];

interface ParsedUrl {
  scheme: string;
  host: string;
  port?: number;
  path: string;
}

export function parseBrokerUrl(url: string): ParsedUrl | undefined {
  const m = /^(\w+):\/\/([^/:]*)(?::(\d+))?(\/.*)?$/.exec(url.trim());
  if (!m) return undefined;
  return { scheme: m[1]!.toLowerCase(), host: m[2]!.toLowerCase(), port: m[3] ? Number(m[3]) : undefined, path: m[4] ?? '' };
}

function isPrivateHost(host: string): boolean {
  return host === 'localhost' || /^(10|127)\./.test(host) || /^192\.168\./.test(host) || /^172\.(1[6-9]|2\d|3[01])\./.test(host);
}

export function brokerWarnings(cfg: MqttConfig): string[] {
  const u = parseBrokerUrl(cfg.url);
  if (!u) return ['Adres ws:// veya wss:// ile başlamalı. Örnek: wss://adres:8084/mqtt'];
  const out: string[] = [];
  if (u.scheme !== 'ws' && u.scheme !== 'wss') {
    out.push(`Uygulama broker'a WebSocket ile bağlanır: adres ${u.scheme}:// değil wss:// (veya yerel ağda ws://) ile başlamalı.`);
  }
  if (!u.host || u.host.includes(EMQX_PLACEHOLDER.toLowerCase())) {
    out.push("Adresteki ADRES kısmına EMQX konsolundaki Overview › Address değerini yazın.");
    return out;
  }

  if (u.host.endsWith('.emqxsl.com')) {
    if (u.scheme !== 'wss') out.push('EMQX Cloud yalnızca şifreli bağlantı kabul eder: adres wss:// ile başlamalı.');
    if (u.port !== 8084) out.push('EMQX Cloud için WebSocket portu 8084 olmalı (…:8084/mqtt).');
    if (u.path !== '/mqtt') out.push('EMQX Cloud adresinin sonu /mqtt olmalı.');
    if (!cfg.username) out.push('EMQX Cloud kullanıcı adı ve şifre ister (konsol › Access Control › Authentication).');
  } else if (u.scheme === 'wss' && u.port === 8083) {
    out.push('8083 genellikle şifresiz WebSocket portudur; wss:// için 8084 olabilir.');
  } else if (u.scheme === 'ws' && (u.port === 8084 || u.port === 8884)) {
    out.push(`${u.port} şifreli WebSocket portudur; adres wss:// ile başlamalı.`);
  }

  if (PUBLIC_TEST_BROKERS.includes(u.host)) {
    out.push('Herkese açık deneme sunucusu: herkes verileri görebilir ve kesintisiz çalışma garantisi yoktur. Sunum ve gerçek kullanım için EMQX Cloud ya da yerel Mosquitto kullanın.');
  } else if (u.scheme === 'ws' && !isPrivateHost(u.host)) {
    out.push('İnternetteki bir broker\'a şifresiz (ws://) bağlanılıyor; şifre ve veriler açık gider. wss:// kullanın.');
  }
  return out;
}

/** mqtt.js hata metinlerini kullanıcıya anlaşılır Türkçeye çevirir. */
export function explainMqttError(message: string): string {
  const m = message.toLowerCase();
  if (m.includes('not authorized') || m.includes('bad user')) return 'Kullanıcı adı veya şifre yanlış ya da bu kullanıcının izni yok.';
  if (m.includes('identifier rejected')) return 'Broker istemci kimliğini reddetti.';
  if (m.includes('server unavailable')) return 'Broker şu an hizmet vermiyor.';
  return message;
}
