import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { parseRoomState, parseRoomStateStatus, ROOM_STATE_STALE_MS, roomFlowDetail, roomMissingText, roomRows, roomStateView, scenarioLine } from './roomState';

const NOW = 1_797_013_000_000;
const READY = { v: 1, ts: NOW / 1000, ready: true, at: NOW / 1000, inHours: true, people: 25, temp: 21.4, hum: 46, outTemp: 6, sensor: { ok: true }, ac: { state: 'on', p: 0.94 }, room: 'full_cool' };
const parse = (o: object) => parseRoomState(JSON.stringify(o), NOW)!;

describe('sınıf durumu modelleri', () => {
  it('sonuç satırları', () => {
    assert.deepEqual(roomRows(parse(READY)).map((r) => [r.value, r.detail]), [
      ['Açık', '%94 olasılıkla'],
      ['Sağlam', undefined],
      ['Dolu, serin gün', undefined],
    ]);
    assert.equal(roomRows(parse({ ...READY, ac: { state: 'off', p: 0.1 } }))[0]!.detail, '%90 olasılıkla');
    assert.equal(roomRows(parse({ ...READY, ac: { state: 'on', p: 1 } }))[0]!.detail, '%99 üstü olasılıkla');
    assert.equal(roomRows(parse({ ...READY, ac: { state: 'uncertain', p: 0.55 } }))[0]!.value, 'Kararsız');
  });

  it('sensör arızalıyken klima ve genel durum söylenmez', () => {
    const rows = roomRows(parse({ ...READY, sensor: { ok: false, fault: 'stuck' }, ac: undefined, room: undefined }));
    assert.deepEqual(rows.map((r) => r.value), ['Söylenemez', 'Arızalı', 'Söylenemez']);
    assert.equal(rows[1]!.detail, '1 saattir aynı değer');
  });

  it('bozuk mesajlar: tek alan yok sayılır, anlamsız mesaj atılır', () => {
    assert.equal(parseRoomState('bozuk'), null);
    assert.equal(parseRoomState(JSON.stringify({ ready: true })), null);
    assert.equal(parse({ ...READY, temp: 'x' }).temp, undefined);
    assert.equal(roomRows(parse({ ...READY, ac: { state: 'on', p: 7 } }))[0]!.value, 'Söylenemez');
    assert.equal(parseRoomStateStatus('{"online":true}', NOW)?.online, true);
    assert.equal(parseRoomStateStatus('{}'), null);
  });

  it('veri beklerken neyin eksik olduğu yazılır', () => {
    const s = parse({ ready: false, missing: ['temp', 'weather'], steps: { have: 3, need: 7 } });
    assert.equal(roomMissingText(s), 'Modeller son 70 dakikanın ölçümünü ister. Eksik: Sol düğümün sıcaklığı, dış hava. Toplanan: 30 / 70 dakika.');
  });

  it('görünüm', () => {
    const base = { source: 'mqtt' as const, connection: 'online' as const, now: NOW };
    const status = { online: true, receivedAt: NOW };
    assert.equal(roomStateView(base).state, 'hidden');
    assert.equal(roomStateView({ ...base, status }).state, 'waiting');
    assert.equal(roomStateView({ ...base, status: { online: false, receivedAt: NOW } }).state, 'offline');
    assert.equal(roomStateView({ ...base, status, room: parse(READY) }).state, 'live');
    assert.equal(roomStateView({ ...base, status, room: parse({ ready: false }) }).state, 'collecting');
    assert.equal(roomStateView({ ...base, now: NOW + ROOM_STATE_STALE_MS + 1, status, room: parse(READY) }).state, 'stale');
  });

  it('senaryo ölçüm gibi gösterilmez, yalnızca çalışan modeller yazılır', () => {
    const scenario = { name: 'Dolu sınıf', time: '14:00', live: true };
    const full = parse({ ...READY, scenario, extra: [['öneri', 'Pencereyi açın']] });
    assert.equal(scenarioLine(full), 'Klima açık · Sensör sağlam · Dolu, serin gün · Öneri: Pencereyi açın');
    assert.equal(roomFlowDetail(JSON.stringify({ ...READY, scenario })), 'Senaryo 14:00 · Klima açık · Sensör sağlam · Dolu, serin gün');
    // Yalnızca CO₂ olan senaryo: klima ve sensör hakkında bir şey söylenmez
    const only = parse({ ready: true, scenario, sensorPeople: 22, co2: 900 });
    assert.deepEqual(roomRows(only).map((r) => [r.key, r.value]), [['people', '22 kişi']]);
    const broken = parse({ ready: true, scenario, sensor: { ok: false, fault: 'mismatch' } });
    assert.deepEqual(roomRows(broken).map((r) => r.value), ['Söylenemez', 'Arızalı', 'Söylenemez']);
    assert.equal(scenarioLine(broken), 'Sıcaklık sensörü arızalı: diğer sensörlerle uyumsuz');
    assert.match(roomMissingText(parse({ ready: false, scenario })), /^Senaryo: Dolu sınıf, saat 14:00/);
    assert.equal(parseRoomState(JSON.stringify({ ...READY, scenario: 'bozuk' })), null); // etiketi okunamayan senaryo gösterilmez
  });

  it('veri akışı özeti', () => {
    assert.equal(roomFlowDetail(JSON.stringify(READY)), 'Klima açık · Dolu, serin gün');
    assert.equal(roomFlowDetail(JSON.stringify({ ready: false })), 'Yeterli ölçüm bekleniyor');
  });
});
