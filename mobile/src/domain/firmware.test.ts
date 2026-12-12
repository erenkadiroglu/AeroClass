import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  DEFAULT_SENSOR_ROOT,
  faultsText,
  faultyFromHealth,
  faultText,
  metricNote,
  pollutionText,
  nodeFaults,
  isFwObject,
  parseFwHealth,
  parseFwStatus,
  parseFwTelemetry,
  parseFwTopic,
  sensorLabel,
  sensorTopics,
  VENTILATION_TEXT,
} from './firmware';

// Yazılımın kendi belgesindeki (MQTT_SEMA.md, FW 0.5/0.6) örnek mesajlar
const SOL = {
  ts: 1797012908,
  sira: 35,
  sinif: 'd101',
  dugum: 'sol-01',
  rol: 'sol',
  gonderim: 'kalp',
  dis_sicaklik_c: 7.5,
  isik_lux: 320,
  ses: { dbfs: -62, db_spl_tahmini: 50, kalibrasyon: 'otomatik', etkinlik: 'ders' },
  hava: {
    mq135_mv: 1668,
    rs_kohm: 1.944,
    r0_kohm: 8.11,
    eco2_ppm: 421,
    isinma_tamam: true,
    kalibrasyon_gerekli: false,
    kalibrasyon: 'otomatik',
    kirlilik_orani: 1.0,
    gazlar: { co_ppm: 3.91, alkol_ppm: 1.32, toluen_ppm: 0.55, amonyak_ppm: 4.31, aseton_ppm: 0.46 },
  },
  pencere_1_acik: false,
  pencere_2_acik: false,
  konfor: { hava_sinifi: 'iyi', genel: 'rahat' },
  uyarilar: ['gurultu_yuksek'],
  arizalar: [],
  rssi: -58,
  calisma_s: 252,
};

const SAG = {
  ts: 1797012911,
  sira: 35,
  sinif: 'd101',
  dugum: 'sag-01',
  rol: 'sag',
  gonderim: 'degisim',
  ic: { sicaklik_c: 23, nem_yuzde: 44 },
  isik_lux: 320,
  ses: { dbfs: -62, db_spl_tahmini: 50, kalibrasyon: 'otomatik', etkinlik: 'ders' },
  hava: { eco2_ppm: 421, isinma_tamam: true, kalibrasyon_gerekli: false, kirlilik_orani: 1.0 },
  konfor: { hissedilen_c: 22.5, hava_sinifi: 'iyi', genel: 'rahat' },
  uyarilar: [],
  arizalar: [],
  rssi: -58,
  calisma_s: 252,
};

const ORTA = {
  ts: 1797012909,
  sira: 27,
  sinif: 'd101',
  dugum: 'orta-01',
  rol: 'orta',
  gonderim: 'degisim',
  ic: { sicaklik_c: 27, nem_yuzde: 44 },
  menfez_sicaklik_c: 17,
  konfor: { hissedilen_c: 27.1, hava_sinifi: 'orta', genel: 'rahatsiz' },
  sinif_durumu: { eco2_ppm: 1100, isik_ort_lux: 375, pencere_acik: true, isik_durumu: 'dengesiz', havalandirma: 'havalandiriliyor' },
  uyarilar: ['sicaklik_konfor_disi'],
  arizalar: [],
  rssi: -58,
  calisma_s: 250,
};

const RX = 1797012910_000;
const parse = (body: unknown, node: string) => parseFwTelemetry(JSON.stringify(body), node, RX)!;

describe('düğüm yazılımı (FW 0.6) konuları', () => {
  it('konudan düğümü ve türü çıkarır', () => {
    assert.deepEqual(parseFwTopic(`${DEFAULT_SENSOR_ROOT}/sol-01/telemetri`, DEFAULT_SENSOR_ROOT), { node: 'sol', kind: 'telemetri' });
    assert.deepEqual(parseFwTopic(`${DEFAULT_SENSOR_ROOT}/orta-01/durum`, `${DEFAULT_SENSOR_ROOT}/`), { node: 'orta', kind: 'durum' });
    assert.deepEqual(parseFwTopic(`${DEFAULT_SENSOR_ROOT}/sag-01/saglik`, DEFAULT_SENSOR_ROOT), { node: 'sag', kind: 'saglik' });
  });

  it('sensör düğümü olmayan ve bilinmeyen konuları yok sayar', () => {
    for (const t of [
      `${DEFAULT_SENSOR_ROOT}/kamera-01/telemetri`,
      `${DEFAULT_SENSOR_ROOT}/sinif/doluluk`,
      `${DEFAULT_SENSOR_ROOT}/pc-01/durum`,
      `${DEFAULT_SENSOR_ROOT}/sol-01/komut`,
      `${DEFAULT_SENSOR_ROOT}/sol-01/telemetri/fazla`,
      'aeroclass/sinif-101/telemetry/sol',
    ]) {
      assert.equal(parseFwTopic(t, DEFAULT_SENSOR_ROOT), undefined, t);
    }
  });

  it('abonelik ve yayın konularını üretir', () => {
    const t = sensorTopics(`${DEFAULT_SENSOR_ROOT}/`);
    assert.equal(t.all, `${DEFAULT_SENSOR_ROOT}/#`);
    assert.equal(t.of('sag', 'telemetri'), `${DEFAULT_SENSOR_ROOT}/sag-01/telemetri`);
  });
});

describe('düğüm yazılımı (FW 0.6) telemetrisi', () => {
  it('Sol: ışık, ısı (sınıf içi termometre), iki pencere, ses, CO₂', () => {
    const t = parse(SOL, 'sol');
    assert.equal(t.node, 'sol');
    assert.equal(t.device, 'sol-01');
    assert.equal(t.ts, 1797012908_000);
    assert.equal(t.lux, 320);
    assert.equal(t.roomTemp, 7.5);
    assert.deepEqual(t.windows, [false, false]);
    assert.equal(t.window, false);
    assert.equal(t.noise, 50);
    assert.equal(t.co2, 421);
    assert.equal(t.warmup, false);
    assert.equal(t.soundActivity, 'ders');
    assert.equal(t.pollution, 1);
    assert.equal(t.rssi, -58);
    assert.equal(t.uptime, 252);
    // Sol'da DHT11 yok
    assert.ok(Number.isNaN(t.temp) && Number.isNaN(t.hum));
    assert.equal(t.ductTemp, undefined);
  });

  it('Orta: sıcaklık, nem, menfez ve sınıf düzeyindeki havalandırma önerisi', () => {
    const t = parse(ORTA, 'orta');
    assert.equal(t.temp, 27);
    assert.equal(t.hum, 44);
    assert.equal(t.ductTemp, 17);
    assert.equal(t.feelsLike, 27.1);
    assert.equal(t.ventilation, 'havalandiriliyor');
    assert.equal(VENTILATION_TEXT[t.ventilation!], 'Pencere açık, havalandırılıyor');
    // Orta düğüm CO₂ ölçmez; sinif_durumu.eco2_ppm Sol/Sağ'ın kopyasıdır ve ölçüm olarak sayılmaz.
    assert.ok(Number.isNaN(t.co2));
    assert.equal(t.windows, undefined);
  });

  it('Sağ: sıcaklık, nem, ışık, ses, CO₂', () => {
    const t = parse(SAG, 'sag');
    assert.equal(t.temp, 23);
    assert.equal(t.hum, 44);
    assert.equal(t.lux, 320);
    assert.equal(t.noise, 50);
    assert.equal(t.co2, 421);
    assert.equal(t.feelsLike, 22.5);
    assert.equal(t.roomTemp, undefined);
  });

  it('null "ölçüm yok" demektir: MQ-135 ısınırken CO₂ boş, ısınma bilgisi korunur', () => {
    const t = parse({ ...SOL, hava: { eco2_ppm: null, isinma_tamam: false, kalibrasyon_gerekli: false } }, 'sol');
    assert.ok(Number.isNaN(t.co2));
    assert.equal(t.warmup, true);
    const dead = parse({ ...SAG, ic: { sicaklik_c: null, nem_yuzde: null }, arizalar: ['dht11'] }, 'sag');
    assert.ok(Number.isNaN(dead.temp));
    assert.deepEqual(dead.faults, ['dht11']);
  });

  it('kalibrasyon gerekiyorsa işaretler', () => {
    assert.equal(parse({ ...SOL, hava: { ...SOL.hava, kalibrasyon_gerekli: true } }, 'sol').co2Calibrate, true);
    assert.equal(parse(SOL, 'sol').co2Calibrate, undefined);
  });

  it('tek bir alan bozuksa yalnızca o alanı atar, mesajın geri kalanını kullanır', () => {
    const t = parse({ ...SAG, isik_lux: 'çok', ic: { sicaklik_c: 300, nem_yuzde: 44 }, ses: 5 }, 'sag');
    assert.ok(Number.isNaN(t.lux));
    assert.ok(Number.isNaN(t.temp));
    assert.equal(t.hum, 44);
    assert.ok(Number.isNaN(t.noise));
    assert.equal(t.co2, 421);
  });

  it('pencerelerden biri bilinmiyorsa sıra korunur', () => {
    assert.deepEqual(parse({ ...SOL, pencere_1_acik: null, pencere_2_acik: true }, 'sol').windows, [false, true]);
  });

  it('saat ayarsızsa (ts 0) alış zamanını, bağlantısızken gelen rssi 0 değerini yok sayar', () => {
    const t = parse({ ...SAG, ts: 0, rssi: 0 }, 'sag');
    assert.equal(t.ts, RX);
    assert.equal(t.rssi, undefined);
  });

  it('JSON nesnesi olmayan mesajı reddeder', () => {
    assert.equal(parseFwTelemetry('{bozuk', 'sol'), null);
    assert.equal(parseFwTelemetry('42', 'sol'), null);
    assert.equal(parseFwTelemetry('null', 'sol'), null);
  });
});

describe('düğüm yazılımı (FW 0.6) durum ve sağlık', () => {
  it('çevrimiçi durum mesajını ve LWT\'yi ayrıştırır', () => {
    const on = parseFwStatus('{"durum":"cevrimici","rol":"sol","fw":"0.6.0","ip":"192.168.43.21","baglanti":"bulut"}', RX)!;
    assert.deepEqual(on, { online: true, ts: RX, fw: '0.6.0', ip: '192.168.43.21', link: 'cloud' });
    assert.equal(parseFwStatus('{"durum":"cevrimici","baglanti":"yerel"}')?.link, 'local');
    assert.equal(parseFwStatus('{"durum":"cevrimdisi"}')?.online, false);
    assert.equal(parseFwStatus('{"durum":"bilinmiyor"}'), null);
    assert.equal(parseFwStatus('{"online":true}'), null);
  });

  it('sağlık tablosunu ve arızalı sensörleri okur', () => {
    const h = parseFwHealth('{"ts":1797012908,"dugum":"sol-01","sensorler":{"mq135":"ok","ds18b20":"ok","bh1750":"bulunamadi","inmp441":"ok"}}')!;
    assert.deepEqual(faultyFromHealth(h), [['bh1750', 'bulunamadi']]);
    assert.equal(sensorLabel('bh1750'), 'BH1750 ışık');
    assert.equal(faultText('bulunamadi'), 'bulunamadı');
    assert.equal(faultText('yeni_kod'), 'yeni kod');
    assert.equal(parseFwHealth('{"sensorler":"ok"}'), null);
  });

  it('olay ve özet mesajları için JSON nesnesi yeterli', () => {
    assert.equal(isFwObject('{"tur":"pencere_1","acik":true}'), true);
    assert.equal(isFwObject('[1,2]'), false);
    assert.equal(isFwObject('bozuk'), false);
  });
});

describe('arıza ve ek bilgiler', () => {
  it('sağlık tablosu ile telemetrideki arıza listesini birleştirir', () => {
    const f = nodeFaults({ status: { health: { bh1750: 'bulunamadi', mq135: 'ok' } }, telemetry: { faults: ['bh1750', 'inmp441'] } });
    assert.deepEqual(f, [['bh1750', 'bulunamadi'], ['inmp441', '']]);
    assert.equal(faultsText(f), 'BH1750 ışık (bulunamadı), INMP441 mikrofon');
    assert.deepEqual(nodeFaults({}), []);
  });

  it('ölçüm satırı için kısa bilgi üretir', () => {
    const t = parse(SAG, 'sag');
    assert.equal(metricNote('temp', t), 'hissedilen 22,5\u00a0°C');
    assert.equal(metricNote('noise', t), 'Ders işleniyor');
    assert.equal(metricNote('co2', t), undefined);
    assert.equal(metricNote('co2', { ...t, warmup: true }), 'sensör ısınıyor');
    assert.equal(metricNote('co2', { ...t, co2Calibrate: true }), 'sensör kalibre edilmeli');
    assert.equal(metricNote('noise', { ...t, soundActivity: 'belirsiz' }), undefined);
    assert.equal(metricNote('lux', t), undefined);
    assert.equal(pollutionText(1.94), '1,9 kat');
    assert.equal(pollutionText(undefined), '—');
  });
});
