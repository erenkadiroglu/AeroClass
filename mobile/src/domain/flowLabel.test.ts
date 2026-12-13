import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { describeMessage, telemetrySensors } from './flowLabel';

describe('Akış günlüğü başlıkları', () => {
  it('telemetride düğümü ve pakette gelen sensörleri yazar', () => {
    const sol = describeMessage({ fw: { node: 'sol', kind: 'telemetri' } }, '{"isik_lux":420,"dis_sicaklik_c":22.1,"pencere_1_acik":false,"pencere_2_acik":true,"ses":{"db_spl_tahmini":48},"hava":{"eco2_ppm":700}}');
    assert.equal(sol.title, 'Sol düğüm · ölçüm');
    assert.equal(sol.detail, 'DS18B20 termometre · BH1750 ışık · MC-38 pencere · INMP441 ses · MQ-135 hava');
    const orta = describeMessage({ fw: { node: 'orta', kind: 'telemetri' } }, '{"ic":{"sicaklik_c":23,"nem_yuzde":40},"menfez_sicaklik_c":30,"isik_lux":null}');
    assert.equal(orta.detail, 'DHT11 sıcaklık/nem · DS18B20 menfez');
  });

  it('okunamayan pakette düğümün takılı sensörlerine döner', () => {
    assert.deepEqual(telemetrySensors('orta', 'bozuk'), ['DHT11 sıcaklık/nem', 'DS18B20 menfez']);
  });

  it('diğer mesaj türlerini adlandırır', () => {
    assert.equal(describeMessage({ fw: { node: 'sag', kind: 'saglik' } }, '{}').title, 'Sağ düğüm · sensör sağlığı');
    assert.deepEqual(describeMessage({ vision: 'occupancy' }, '{"count":12}'), { title: 'Kamera · kişi sayımı', detail: '12 kişi (YOLO)' });
    assert.equal(describeMessage({ vision: 'status' }, '{"online":true}').title, 'Kamera · servis durumu');
  });
});
