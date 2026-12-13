import { DEFAULT_SENSOR_ROOT } from './firmware';
import { parseBrokerUrl } from './broker';

/**
 * Web panelindeki bağlantı ayarlarını telefona QR kodla aktarmak için bağlantı:
 * `aeroclass://settings?url=…&user=…&root=…&prefix=…&room=…`. Telefon kamerasıyla okutulunca uygulamanın
 * Ayarlar ekranı bu değerlerle dolu açılır. **Şifre bağlantıya konmaz**; telefonda elle girilir.
 */
export const CONNECT_LINK_BASE = 'aeroclass://settings';

export interface ConnectFields {
  url: string;
  username: string;
  sensorRoot: string;
  prefix: string;
  roomId: string;
}

export function encodeConnectLink(cfg: ConnectFields): string {
  const q = new URLSearchParams({ url: cfg.url.trim(), user: cfg.username.trim() });
  if (cfg.sensorRoot && cfg.sensorRoot !== DEFAULT_SENSOR_ROOT) q.set('root', cfg.sensorRoot);
  if (cfg.prefix && cfg.prefix !== 'aeroclass') q.set('prefix', cfg.prefix);
  if (cfg.roomId && cfg.roomId !== 'sinif-101') q.set('room', cfg.roomId);
  return `${CONNECT_LINK_BASE}?${q.toString()}`;
}

const clean = (v: unknown, max = 200): string | undefined => {
  const s = Array.isArray(v) ? v[0] : v;
  return typeof s === 'string' && s.trim() && s.length <= max && !/[\s<>"']/.test(s.trim()) ? s.trim() : undefined;
};

/**
 * Bağlantıdan gelen parametreleri doğrular. Yalnızca wss:// adresi kabul edilir; şifre gelse bile alınmaz.
 * Geçerli bir adres yoksa undefined.
 */
export function parseConnectParams(p: Record<string, unknown>): Partial<ConnectFields> | undefined {
  const url = clean(p.url);
  const u = url ? parseBrokerUrl(url) : undefined;
  if (!url || !u || u.scheme !== 'wss' || !u.host) return undefined;
  const out: Partial<ConnectFields> = { url };
  const username = clean(p.user, 64);
  const sensorRoot = clean(p.root, 128);
  const prefix = clean(p.prefix, 64);
  const roomId = clean(p.room, 64);
  if (username) out.username = username;
  if (sensorRoot && !/[+#]/.test(sensorRoot)) out.sensorRoot = sensorRoot;
  if (prefix && !/[+#]/.test(prefix)) out.prefix = prefix;
  if (roomId && !/[+#/]/.test(roomId)) out.roomId = roomId;
  return out;
}
