import { useMemo, useState } from 'react';
import { StyleSheet, View, type GestureResponderEvent } from 'react-native';
import Svg, { Circle, Line, Path, Rect, Text as SvgText } from 'react-native-svg';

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

/** Aynı eksende çizilen ek seri (ör. Sol/Orta/Sağ düğümlerin ayrı ölçümleri). */
export interface ChartSeries {
  key: string;
  label: string;
  color: string;
  points: Point[];
}

/** Sağ eksende çizilen ikinci ölçüm (ör. kişi sayısı × CO₂). */
export interface SecondarySeries {
  label: string;
  color: string;
  points: Point[];
  domain: [number, number];
  unit: string;
  decimals?: number;
}

const PAD = { top: 10, right: 44, bottom: 22, left: 40 };

/** Uzun seriyi ekrandaki piksel sayısına göre kovalara bölüp ortalar. */
export function downsample(pts: Point[], buckets: number): Point[] {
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

export function niceTicks(lo: number, hi: number, count = 3): number[] {
  const raw = (hi - lo) / count;
  const mag = 10 ** Math.floor(Math.log10(raw || 1));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw) ?? raw;
  const start = Math.ceil(lo / step) * step;
  const ticks: number[] = [];
  for (let v = start; v <= hi + 1e-9; v += step) ticks.push(Math.round(v * 1000) / 1000);
  return ticks;
}

function nearest(pts: Point[], t: number): Point | undefined {
  let best: Point | undefined;
  for (const p of pts) if (!best || Math.abs(p.t - t) < Math.abs(best.t - t)) best = p;
  return best;
}

function extent(lists: Point[][], domain: [number, number]): [number, number] {
  let lo = domain[0];
  let hi = domain[1];
  // Eksen, veriyi ve eşikleri kapsayacak kadar genişler ama verinin küçük oynamalarını abartmaz.
  for (const l of lists)
    for (const p of l) {
      lo = Math.min(lo, p.v);
      hi = Math.max(hi, p.v);
    }
  return [lo, hi];
}

export function LineChart({
  points,
  windowMs,
  domain,
  guides = [],
  band,
  unit,
  decimals = 0,
  height = 180,
  series,
  secondary,
  accessibilityLabel,
}: {
  points: Point[];
  windowMs: number;
  domain: [number, number];
  guides?: Guide[];
  /** Yeşil "iyi aralık" şeridi (alt–üst; tanımsız uç grafiğin kenarına uzanır) */
  band?: { min?: number; max?: number };
  unit: string;
  decimals?: number;
  height?: number;
  /** Verilirse ana çizginin yerine bu seriler çizilir (aynı eksen, ayrı renkler). */
  series?: ChartSeries[];
  secondary?: SecondarySeries;
  accessibilityLabel?: string;
}) {
  const c = useTheme();
  const [w, setW] = useState(0);
  const [hoverT, setHoverT] = useState<number | null>(null);

  const multi = !!series?.length;
  const allLatest = [points, ...(series ?? []).map((s) => s.points), secondary?.points ?? []].map((l) => l.at(-1)?.t ?? 0);
  const now = Math.max(...allLatest) || Date.now();
  const t0 = now - windowMs;
  const innerW = Math.max(0, w - PAD.left - PAD.right);
  const innerH = height - PAD.top - PAD.bottom;
  const buckets = Math.max(20, Math.floor(innerW / 2));

  const { lines, lo, hi, sec } = useMemo(() => {
    const prep = (l: Point[]) => downsample(l.filter((p) => p.t >= t0), buckets);
    const lines: ChartSeries[] = multi
      ? series!.map((s) => ({ ...s, points: prep(s.points) }))
      : [{ key: 'main', label: '', color: c.accent, points: prep(points) }];
    const [lo, hi] = extent(
      lines.map((l) => l.points),
      domain,
    );
    let sec: (SecondarySeries & { lo: number; hi: number }) | undefined;
    if (secondary) {
      const pts = prep(secondary.points);
      const [slo, shi] = extent([pts], secondary.domain);
      sec = { ...secondary, points: pts, lo: slo, hi: shi };
    }
    return { lines, lo, hi, sec };
  }, [points, series, secondary, multi, t0, buckets, domain, c.accent]);

  const x = (t: number) => PAD.left + ((t - t0) / windowMs) * innerW;
  const y = (v: number) => PAD.top + (1 - (v - lo) / (hi - lo || 1)) * innerH;
  const y2 = (v: number) => (sec ? PAD.top + (1 - (v - sec.lo) / (sec.hi - sec.lo || 1)) * innerH : 0);
  const pathOf = (pts: Point[], fy: (v: number) => number) =>
    pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${x(p.t).toFixed(1)},${fy(p.v).toFixed(1)}`).join('');

  const main = lines[0]!.points;
  const mainPath = pathOf(main, y);
  const area =
    !multi && main.length > 1
      ? `${mainPath}L${x(main.at(-1)!.t).toFixed(1)},${PAD.top + innerH}L${x(main[0]!.t).toFixed(1)},${PAD.top + innerH}Z`
      : '';
  const ticks = niceTicks(lo, hi);
  const ticks2 = sec ? niceTicks(sec.lo, sec.hi) : [];
  const hasData = lines.some((l) => l.points.length) || !!sec?.points.length;
  // İkinci eksen varken eşik etiketleri sağ kenarda çakışır; karşılaştırmada eşik çizilmez.
  const shownGuides = sec ? [] : guides.filter((g) => g.value >= lo && g.value <= hi);

  const onTouch = (e: GestureResponderEvent) => {
    if (!hasData || innerW <= 0) return;
    setHoverT(t0 + ((e.nativeEvent.locationX - PAD.left) / innerW) * windowMs);
  };

  const fmt = (v: number, d = decimals) => num(v, d);
  const timeLabel = (t: number) => clock(t, windowMs <= 10 * 60_000);

  const hoverRows =
    hoverT === null
      ? []
      : [
          ...lines.map((l) => ({ key: l.key, label: l.label, color: l.color, p: nearest(l.points, hoverT), unit, d: decimals, fy: y })),
          ...(sec ? [{ key: 'sec', label: sec.label, color: sec.color, p: nearest(sec.points, hoverT), unit: sec.unit, d: sec.decimals ?? 0, fy: y2 }] : []),
        ].filter((r) => r.p);
  const hoverAt = hoverRows[0]?.p?.t;
  const tipW = hoverRows.length > 1 ? 150 : 110;
  const last = main.at(-1);

  return (
    <View
      style={{ height }}
      onLayout={(e) => setW(e.nativeEvent.layout.width)}
      onStartShouldSetResponder={() => true}
      onResponderGrant={onTouch}
      onResponderMove={onTouch}
      onResponderRelease={() => setHoverT(null)}
      onResponderTerminate={() => setHoverT(null)}
      onResponderTerminationRequest={() => true}
      accessible
      accessibilityLabel={accessibilityLabel ?? (last ? `Grafik. Son değer ${fmt(last.v)} ${unit}` : 'Grafik. Henüz veri yok')}
    >
      {w > 0 ? (
        <Svg width={w} height={height}>
          {ticks.map((v) => (
            <Line key={`g${v}`} x1={PAD.left} x2={PAD.left + innerW} y1={y(v)} y2={y(v)} stroke={c.line} strokeWidth={StyleSheet.hairlineWidth} />
          ))}
          {ticks.map((v) => (
            <SvgText key={`t${v}`} x={PAD.left - 6} y={y(v) + 4} fontSize={10} fill={sec ? lines[0]!.color : c.textFaint} textAnchor="end" fontFamily={font.regular}>
              {fmt(v)}
            </SvgText>
          ))}
          {sec
            ? ticks2.map((v) => (
                <SvgText key={`s${v}`} x={PAD.left + innerW + 6} y={y2(v) + 4} fontSize={10} fill={sec.color} fontFamily={font.regular}>
                  {fmt(v, sec.decimals ?? 0)}
                </SvgText>
              ))
            : null}
          {band && !sec
            ? (() => {
                const top = y(Math.min(hi, band.max ?? hi));
                const bottom = y(Math.max(lo, band.min ?? lo));
                return bottom - top >= 2 ? <Rect x={PAD.left} width={innerW} y={top} height={bottom - top} fill={c.status.good} opacity={0.1} /> : null;
              })()
            : null}
          {shownGuides.map((g) => (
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
          {shownGuides.map((g) => (
            <SvgText key={`gl${g.label}`} x={PAD.left + innerW + 6} y={y(g.value) + 4} fontSize={10} fill={c.textDim} fontFamily={font.medium}>
              {g.label}
            </SvgText>
          ))}
          {area && !band ? <Path d={area} fill={c.accent} opacity={0.08} /> : null}
          {sec && sec.points.length ? (
            <Path d={pathOf(sec.points, y2)} stroke={sec.color} strokeWidth={2} fill="none" strokeDasharray="6 3" strokeLinejoin="round" strokeLinecap="round" />
          ) : null}
          {lines.map((l) =>
            l.points.length ? (
              <Path key={l.key} d={pathOf(l.points, y)} stroke={l.color} strokeWidth={2} fill="none" strokeLinejoin="round" strokeLinecap="round" />
            ) : null,
          )}
          {hoverT === null
            ? lines.map((l) => {
                const p = l.points.at(-1);
                return p ? <Circle key={`e${l.key}`} cx={x(p.t)} cy={y(p.v)} r={4} fill={l.color} stroke={c.surface} strokeWidth={2} /> : null;
              })
            : null}
          <SvgText x={PAD.left} y={height - 6} fontSize={10} fill={c.textFaint} fontFamily={font.regular}>
            {timeLabel(t0)}
          </SvgText>
          <SvgText x={PAD.left + innerW} y={height - 6} fontSize={10} fill={c.textFaint} textAnchor="end" fontFamily={font.regular}>
            {timeLabel(now)}
          </SvgText>
          {hoverAt !== undefined ? (
            <>
              <Line x1={x(hoverAt)} x2={x(hoverAt)} y1={PAD.top} y2={PAD.top + innerH} stroke={c.textDim} strokeWidth={1} />
              {hoverRows.map((r) => (
                <Circle key={`h${r.key}`} cx={x(r.p!.t)} cy={r.fy(r.p!.v)} r={5} fill={r.color} stroke={c.surface} strokeWidth={2} />
              ))}
            </>
          ) : null}
        </Svg>
      ) : null}
      {hoverAt !== undefined ? (
        <View
          pointerEvents="none"
          style={[
            styles.tip,
            { width: tipW, backgroundColor: c.raised, borderColor: c.line, left: Math.min(Math.max(x(hoverAt) - tipW / 2, 0), Math.max(0, w - tipW)) },
          ]}
        >
          {hoverRows.map((r) => (
            <View key={r.key} style={styles.tipRow}>
              {hoverRows.length > 1 ? <View style={[styles.swatch, { backgroundColor: r.color }]} /> : null}
              <Txt variant="smallStrong" tabular numberOfLines={1} style={{ flexShrink: 1 }}>
                {r.label ? `${r.label} ` : ''}
                {fmt(r.p!.v, r.d)} {r.unit}
              </Txt>
            </View>
          ))}
          <Txt variant="micro" tone="dim" tabular>
            {clock(hoverAt)}
          </Txt>
        </View>
      ) : null}
      {!hasData && w > 0 ? (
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
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: radius.sm,
    borderWidth: StyleSheet.hairlineWidth,
  },
  tipRow: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  swatch: { width: 8, height: 8, borderRadius: 4 },
  empty: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center' },
});
