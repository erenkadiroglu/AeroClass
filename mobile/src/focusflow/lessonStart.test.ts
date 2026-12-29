import assert from 'node:assert/strict';
import { mock, test } from 'node:test';

import { SimulationEngine } from '@/services/simulation/engine';

test('ders temiz havayla başlar: geçmiş, pencereler açık bir teneffüsle biter', { skip: typeof mock.module !== 'function' && '--experimental-test-module-mocks gerekir' }, async () => {
  // runtime telefona özgü parçalar (bildirim, kalıcı depolama) içerir; burada gerekmez
  mock.module('@/services/runtime', { namedExports: { currentScenario: () => 'auto', setScenario: () => {}, startRuntime: () => {} } });
  const { connectControls } = await import('./controls');
  let started = 0;
  connectControls(() => started++, () => {});
  for (let seed = 1; seed <= 40; seed++) {
    const e = new SimulationEngine({ timeScale: 20, seed, startClock: 36_000 });
    const h = e.history(900, 2, 1_800_000_000_000);
    assert.ok(e.state.co2 < 750, `tohum ${seed}: ${Math.round(e.state.co2)} ppm`);
    assert.ok(e.state.temp >= 21.5 && e.state.temp <= 26, `tohum ${seed}: ${e.state.temp} °C`);
    assert.deepEqual(e.state.windows, [false, false]);
    assert.equal(e.state.scenario, 'auto');
    const t = h.nodes.sol.map((p) => p.ts);
    assert.equal(t.length, 900);
    assert.ok(t.every((v, i) => !i || v - t[i - 1]! === 2000), 'geçmişte boşluk yok');
  }
  assert.equal(started, 40);
});
