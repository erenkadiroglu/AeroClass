import type { MqttConfig } from '@/services/datasource/types';

import { DEFAULT_SENSOR_ROOT } from './firmware';

/**
 * Broker ayarı denetimi: kaydetmeden önce yaygın hataları Türkçe uyarıya çevirir.
 * Uyarılar kaydetmeyi engellemez; kullanıcıyı doğru adrese yönlendirir.
 *
 * Sistemin broker'ı EMQX Cloud'dur (Serverless, ücretsiz kota). Uygulama ona şifreli WebSocket ile bağlanır:
 * `wss://<adres>.emqxsl.com:8084/mqtt`.
 */

export const EMQX_PLACEHOLDER = 'ADRES';
/** Ayarlarda henüz adres yazılmamışken gösterilen şablon */
export const EMQX_TEMPLATE_URL = `wss://${EMQX_PLACEHOLDER}:8084/mqtt`;
/** Eski sürümlerin varsayılanı olan herkese açık deneme sunucuları; artık kullanılmıyor. */
export const PUBLIC_TEST_BROKERS = ['broker.hivemq.com', 'broker.emqx.io', 'test.mosquitto.org'];

export function isPublicTestBroker(url: string): boolean {
  const host = parseBrokerUrl(url)?.host;
  return !!host && PUBLIC_TEST_BROKERS.includes(host);
}

/** Kaydetmeden önce boş bırakılan konu alanlarını varsayılanlarla doldurur. */
export function normalizeMqtt(cfg: MqttConfig): MqttConfig {
  return {
    ...cfg,
    url: cfg.url.trim(),
    prefix: cfg.prefix.trim() || 'aeroclass',
    roomId: cfg.roomId.trim() || 'sinif-101',
    sensorRoot: cfg.sensorRoot.trim().replace(/\/+$/, '').replace(/\/#$/, '') || DEFAULT_SENSOR_ROOT,
  };
}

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
  if (!u) return ['Adres wss:// ile başlamalı. Örnek: wss://xxxxxxxx.ala.eu-central-1.emqxsl.com:8084/mqtt'];
  const out: string[] = [];
  if (u.scheme !== 'ws' && u.scheme !== 'wss') {
    out.push(`Uygulama broker'a WebSocket ile bağlanır: adres ${u.scheme}:// değil wss:// (veya yerel ağda ws://) ile başlamalı.`);
  }
  if (!u.host || u.host.includes(EMQX_PLACEHOLDER.toLowerCase())) {
    out.push('Adresteki ADRES kısmına EMQX konsolundaki Overview › MQTT Address değerini yazın.');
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
    out.push('Bu herkese açık bir deneme sunucusu; sensör düğümleri buraya bağlanmaz. EMQX Cloud adresinizi yazın.');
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
