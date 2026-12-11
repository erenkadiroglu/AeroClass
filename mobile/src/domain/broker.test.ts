import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { brokerWarnings, explainMqttError, parseBrokerUrl } from './broker';

const cfg = (url: string, username = '') => ({ url, username, password: '', prefix: 'aeroclass', roomId: 'sinif-101' });
const EMQX = 'wss://k1a2b3c4.ala.eu-central-1.emqxsl.com:8084/mqtt';

describe('brokerWarnings', () => {
  it('doğru EMQX Cloud ayarı uyarı üretmez', () => {
    assert.deepEqual(brokerWarnings(cfg(EMQX, 'app')), []);
  });

  it('doğru yerel Mosquitto ayarı uyarı üretmez', () => {
    assert.deepEqual(brokerWarnings(cfg('ws://192.168.0.20:9001', '')), []);
  });

  it('hazır ayardaki ADRES doldurulmadıysa söyler', () => {
    assert.match(brokerWarnings(cfg('wss://ADRES:8084/mqtt', 'app'))[0]!, /Overview › Address/);
  });

  it('EMQX Cloud için yaygın hataları yakalar', () => {
    const w = brokerWarnings(cfg(EMQX.replace('wss://', 'ws://').replace(':8084/mqtt', ':8083')));
    assert.ok(w.some((x) => /wss:\/\//.test(x)));
    assert.ok(w.some((x) => /8084/.test(x)));
    assert.ok(w.some((x) => /\/mqtt/.test(x)));
    assert.ok(w.some((x) => /kullanıcı adı/.test(x)));
  });

  it('mqtts:// gibi telefonda çalışmayan şemaları uyarır', () => {
    assert.match(brokerWarnings(cfg('mqtts://k1.emqxsl.com:8883', 'app'))[0]!, /WebSocket/);
  });

  it('herkese açık deneme sunucusunu işaretler', () => {
    assert.ok(brokerWarnings(cfg('wss://broker.hivemq.com:8884/mqtt')).some((x) => /Herkese açık/.test(x)));
  });

  it("internetteki broker'a şifresiz bağlantıyı uyarır", () => {
    assert.ok(brokerWarnings(cfg('ws://ornek.com:8083/mqtt')).some((x) => /şifresiz/.test(x)));
  });

  it('bozuk adresi uyarır', () => {
    assert.equal(brokerWarnings(cfg('emqxsl.com')).length, 1);
    assert.equal(parseBrokerUrl('wss://a.b:8084/mqtt')?.port, 8084);
  });
});

describe('explainMqttError', () => {
  it('yetki hatalarını Türkçeye çevirir', () => {
    assert.match(explainMqttError('Connection refused: Not authorized'), /şifre yanlış/);
    assert.match(explainMqttError('Connection refused: Bad username or password'), /şifre yanlış/);
    assert.equal(explainMqttError('getaddrinfo ENOTFOUND x'), 'getaddrinfo ENOTFOUND x');
  });
});
