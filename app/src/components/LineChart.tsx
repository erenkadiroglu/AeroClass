import { useMemo, useState } from 'react';
import { StyleSheet, View, type GestureResponderEvent } from 'react-native';
import Svg, { Circle, Line, Path, Text as SvgText } from 'react-native-svg';

import type { Severity } from '@/domain/types';
import type { Point } from '@/store/live';
import { useTheme } from '@/theme/ThemeProvider';
import { font, radius } from '@/theme/tokens';
import { clock, num } from '@/utils/format';

import { Txt } from './Txt';

interface Guide {
  value: number;
  severity: Severity;
  label: string;
}

const PAD = { top: 10, right: 44, bottom: 22, left: 40 };

/** Uzun seriyi ekrandaki piksel sayısına göre kovalara bölüp ortalar. */
function downsample(pts: Point[], buckets: number): Point[] {
  if (pts.length <= buckets) return pts;
  const size = pts.length / buckets;
  const out: Point[] = [];
  for (let i = 0; i < buckets; i++) {
    const slice = pts.slice(Math.floor(i * size), Math.floor((i + 1) * size));
    if (!slice.length) continue;
    out.push({ t: slice[Math.floor(slice.length / 2)]!.t, v: slice.reduce((s, p) => s + p.v, 0) / slice.length });
  }
  return out;
}

function niceTicks(lo: number, hi: number, count = 3): number[] {
  const raw = (hi - lo) / count;
  const mag = 10 ** Math.floor(Math.log10(raw || 1));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw) ?? raw;
  const start = Math.ceil(lo / step) * step;
  const ticks: number[] = [];
  for (let v = start; v <= hi + 1e-9; v += step) ticks.push(Math.round(v * 1000) / 1000);
  return ticks;
}

export function LineChart({
  points,
  windowMs,
  domain,
  guides = [],
  unit,
  decimals = 0,
  height = 180,
  accessibilityLabel,
}: {
  points: Point[];
  windowMs: number;
  domain: [number, number];
  guides?: Guide[];
  unit: string;
  decimals?: number;
  height?: number;
  accessibilityLabel?: string;
}) {
  const c = useTheme();
  const [w, setW] = useState(0);
  const [hover, setHover] = useState<Point | null>(null);

  const now = points.at(-1)?.t ?? Date.now();
  const t0 = now - windowMs;
  const innerW = Math.max(0, w - PAD.left - PAD.right);
  const innerH = height - PAD.top - PAD.bottom;

  const { data, lo, hi } = useMemo(() => {
    const visible = points.filter((p) => p.t >= t0);
    const sampled = downsample(visible, Math.max(20, Math.floor(innerW / 2)));
    let lo = domain[0];
    let hi = domain[1];
    // Eksen, veriyi ve eşikleri kapsayacak kadar genişler ama verinin küçük oynamalarını abartmaz.
    for (const p of sampled) {
      lo = Math.min(lo, p.v);
      hi = Math.max(hi, p.v);
    }
    return { data: sampled, lo, hi };
  }, [points, t0, innerW, domain]);

  const x = (t: number) => PAD.left + ((t - t0) / windowMs) * innerW;
  const y = (v: number) => PAD.top + (1 - (v - lo) / (hi - lo || 1)) * innerH;

  const path = data.map((p, i) => `${i === 0 ? 'M' : 'L'}${x(p.t).toFixed(1)},${y(p.v).toFixed(1)}`).join('');
  const area = data.length > 1 ? `${path}L${x(data.at(-1)!.t).toFixed(1)},${PAD.top + innerH}L${x(data[0]!.t).toFixed(1)},${PAD.top + innerH}Z` : '';
  const ticks = niceTicks(lo, hi);
  const last = data.at(-1);

  const onTouch = (e: GestureResponderEvent) => {
    if (!data.length) return;
    const tx = t0 + ((e.nativeEvent.locationX - PAD.left) / innerW) * windowMs;
    let best = data[0]!;
    for (const p of data) if (Math.abs(p.t - tx) < Math.abs(best.t - tx)) best = p;
    setHover(best);
  };

  const fmt = (v: number) => num(v, decimals);
  const timeLabel = (t: number) => clock(t, windowMs <= 10 * 60_000);

  return (
    <View
      style={{ height }}
      onLayout={(e) => setW(e.nativeEvent.layout.width)}
      onStartShouldSetResponder={() => true}
      onResponderGrant={onTouch}
      onResponderMove={onTouch}
      onResponderRelease={() => setHover(null)}
      onResponderTerminate={() => setHover(null)}
      onResponderTerminationRequest={() => true}
      accessible
      accessibilityLabel={
        accessibilityLabel ?? (last ? `Grafik. Son değer ${fmt(last.v)} ${unit}` : 'Grafik. Henüz veri yok')
      }
    >
      {w > 0 ? (
        <Svg width={w} height={height}>
          {ticks.map((v) => (
            <Line key={`g${v}`} x1={PAD.left} x2={PAD.left + innerW} y1={y(v)} y2={y(v)} stroke={c.line} strokeWidth={StyleSheet.hairlineWidth} />
          ))}
          {ticks.map((v) => (
            <SvgText key={`t${v}`} x={PAD.left - 6} y={y(v) + 4} fontSize={10} fill={c.textFaint} textAnchor="end" fontFamily={font.regular}>
              {fmt(v)}
            </SvgText>
          ))}
          {guides
            .filter((g) => g.value >= lo && g.value <= hi)
            .map((g) => (
              <Line
                key={`l${g.label}`}
                x1={PAD.left}
                x2={PAD.left + innerW}
                y1={y(g.value)}
                y2={y(g.value)}
                stroke={c.status[g.severity]}
                strokeWidth={1}
                strokeDasharray="4 4"
              />
            ))}
          {guides
            .filter((g) => g.value >= lo && g.value <= hi)
            .map((g) => (
              <SvgText key={`gl${g.label}`} x={PAD.left + innerW + 6} y={y(g.value) + 4} fontSize={10} fill={c.textDim} fontFamily={font.medium}>
                {g.label}
              </SvgText>
            ))}
          {area ? <Path d={area} fill={c.accent} opacity={0.08} /> : null}
          {path ? <Path d={path} stroke={c.accent} strokeWidth={2} fill="none" strokeLinejoin="round" strokeLinecap="round" /> : null}
          {last && !hover ? <Circle cx={x(last.t)} cy={y(last.v)} r={4} fill={c.accent} stroke={c.surface} strokeWidth={2} /> : null}
          <SvgText x={PAD.left} y={height - 6} fontSize={10} fill={c.textFaint} fontFamily={font.regular}>
            {timeLabel(t0)}
          </SvgText>
          <SvgText x={PAD.left + innerW} y={height - 6} fontSize={10} fill={c.textFaint} textAnchor="end" fontFamily={font.regular}>
            {timeLabel(now)}
          </SvgText>
          {hover ? (
            <>
              <Line x1={x(hover.t)} x2={x(hover.t)} y1={PAD.top} y2={PAD.top + innerH} stroke={c.textDim} strokeWidth={1} />
              <Circle cx={x(hover.t)} cy={y(hover.v)} r={5} fill={c.accent} stroke={c.surface} strokeWidth={2} />
            </>
          ) : null}
        </Svg>
      ) : null}
      {hover ? (
        <View
          pointerEvents="none"
          style={[
            styles.tip,
            {
              backgroundColor: c.raised,
              borderColor: c.line,
              left: Math.min(Math.max(x(hover.t) - 55, 0), Math.max(0, w - 110)),
            },
          ]}
        >
          <Txt variant="smallStrong" tabular>
            {fmt(hover.v)} {unit}
          </Txt>
          <Txt variant="micro" tone="dim" tabular>
            {clock(hover.t)}
          </Txt>
        </View>
      ) : null}
      {!data.length && w > 0 ? (
        <View style={styles.empty} pointerEvents="none">
          <Txt variant="small" tone="faint">
            Bu aralıkta veri yok
          </Txt>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  tip: {
    position: 'absolute',
    top: 0,
    width: 110,
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: radius.sm,
    borderWidth: StyleSheet.hairlineWidth,
  },
  empty: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center' },
});
