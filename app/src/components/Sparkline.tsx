import { useState } from 'react';
import { View } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import type { Point } from '@/store/live';

/** Satır içi küçük eğilim çizgisi (eksen yok; yalnızca yön ve oynaklık). */
/**
 * `minSpan`: dikey eksenin en küçük aralığı. Sabit bir değerdeki küçük ölçüm gürültüsünün
 * büyük dalgalanma gibi görünmesini önler.
 */
export function Sparkline({
  points,
  color,
  height = 28,
  windowMs = 5 * 60_000,
  minSpan = 0,
}: {
  points: Point[];
  color: string;
  height?: number;
  windowMs?: number;
  minSpan?: number;
}) {
  const [w, setW] = useState(0);
  const now = points.at(-1)?.t ?? Date.now();
  const pts = points.filter((p) => p.t >= now - windowMs);
  // Henüz pencere dolmadıysa eldeki veri tüm genişliğe yayılır.
  const span = Math.max(1, Math.min(windowMs, now - (pts[0]?.t ?? now)));
  let d = '';
  if (w > 0 && pts.length > 1) {
    let lo = Infinity;
    let hi = -Infinity;
    for (const p of pts) {
      lo = Math.min(lo, p.v);
      hi = Math.max(hi, p.v);
    }
    if (hi - lo < minSpan) {
      const mid = (hi + lo) / 2;
      lo = mid - minSpan / 2;
      hi = mid + minSpan / 2;
    }
    const range = hi - lo || 1;
    const t0 = now - span;
    d = pts
      .map((p, i) => {
        const x = ((p.t - t0) / span) * w;
        const y = 2 + (1 - (p.v - lo) / range) * (height - 4);
        return `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join('');
  }
  return (
    <View style={{ height }} onLayout={(e) => setW(e.nativeEvent.layout.width)} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {w > 0 ? (
        <Svg width={w} height={height}>
          <Path d={d} stroke={color} strokeWidth={1.5} fill="none" strokeLinejoin="round" strokeLinecap="round" />
        </Svg>
      ) : null}
    </View>
  );
}
