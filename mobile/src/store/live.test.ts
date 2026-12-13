import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { pushPoint } from './live';

describe('geçmiş noktaları', () => {
  it('aynı saniyede gelen nokta sonuncunun yerine geçer', () => {
    let a = pushPoint([], { t: 10_000, v: 1 }, 60_000);
    a = pushPoint(a, { t: 10_000, v: 2 }, 60_000);
    a = pushPoint(a, { t: 10_400, v: 3 }, 60_000);
    assert.deepEqual(a, [{ t: 10_400, v: 3 }]);
  });

  it('bir saniye ve sonrası yeni nokta olur, pencere dışı atılır', () => {
    let a = pushPoint([], { t: 0, v: 1 }, 5_000);
    a = pushPoint(a, { t: 1_000, v: 2 }, 5_000);
    a = pushPoint(a, { t: 6_000, v: 3 }, 5_000);
    assert.deepEqual(
      a.map((p) => p.t),
      [1_000, 6_000],
    );
  });

  it('geç gelen nokta zaman sırasına yerleşir', () => {
    let a = pushPoint([], { t: 10_000, v: 1 }, 60_000);
    a = pushPoint(a, { t: 14_000, v: 2 }, 60_000);
    a = pushPoint(a, { t: 12_000, v: 3 }, 60_000);
    a = pushPoint(a, { t: 12_300, v: 4 }, 60_000);
    assert.deepEqual(a, [
      { t: 10_000, v: 1 },
      { t: 12_300, v: 4 },
      { t: 14_000, v: 2 },
    ]);
  });
});
