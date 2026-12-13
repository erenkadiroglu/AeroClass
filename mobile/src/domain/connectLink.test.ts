import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { encodeConnectLink, parseConnectParams } from './connectLink';

const cfg = { url: 'wss://ornek.emqxsl.com:8084/mqtt', username: 'app', sensorRoot: 'aeroforge/aeroclass/d101', prefix: 'aeroclass', roomId: 'sinif-101' };

describe('Telefona aktarma bağlantısı', () => {
  it('şifre olmadan kodlar ve geri okur', () => {
    const link = encodeConnectLink(cfg);
    assert.ok(link.startsWith('aeroclass://settings?'));
    assert.ok(!/password|sifre|pass/i.test(link));
    const params = Object.fromEntries(new URL(link.replace('aeroclass://', 'http://x/')).searchParams);
    assert.deepEqual(parseConnectParams(params), { url: cfg.url, username: 'app' });
  });

  it('wss olmayan ya da bozuk adresi reddeder, şifreyi almaz', () => {
    assert.equal(parseConnectParams({ url: 'mqtt://a:1883' }), undefined);
    assert.equal(parseConnectParams({ url: 'wss://a b' }), undefined);
    assert.equal(parseConnectParams({}), undefined);
    const p = parseConnectParams({ url: 'wss://a.com:8084/mqtt', password: 'x', root: 'kok/#' });
    assert.deepEqual(p, { url: 'wss://a.com:8084/mqtt' });
  });
});
