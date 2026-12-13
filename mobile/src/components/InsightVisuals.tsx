import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Circle, Defs, Line, LinearGradient, Path, Stop } from 'react-native-svg';

import type { InsightChart, InsightCompare } from '@/domain/insights';
import { useTheme } from '@/theme/ThemeProvider';
import { radius, space } from '@/theme/tokens';

import { Txt } from './Txt';

const MIN = 60_000;
const fmt = (v: number) => Math.round(v).toLocaleString('tr-TR');

/** Geçmiş ölçümler (dolgu + çizgi), bugünkü hızla devam ederse kesikli tahmin ve eşik çizgisi. */
export function ForecastChart({ chart, height = 128 }: { chart: InsightChart; height?: number }) {
  const c = useTheme();
  const [w, setW] = useState(0);
  const pts = chart.points;
  const proj = chart.projection;
  const t0 = pts[0]!.t;
  const tNow = pts.at(-1)!.t;
  const t1 = Math.max(tNow, proj?.at(-1)?.t ?? tNow);
  const values = [...pts.map((p) => p.v), ...(proj ?? []).map((p) => p.v), ...(chart.threshold !== undefined ? [chart.threshold] : [])];
  let lo = Math.min(...values);
  let hi = Math.max(...values);
  const pad = Math.max(20, (hi - lo) * 0.12);
  lo -= pad;
  hi += pad;
  if (chart.minSpan !== undefined && hi - lo < chart.minSpan) {
    const mid = (hi + lo) / 2;
    lo = mid - chart.minSpan / 2;
    hi = mid + chart.minSpan / 2;
  }
  const top = 18;
  const bottom = 6;
  const x = (t: number) => ((t - t0) / Math.max(1, t1 - t0)) * w;
  const y = (v: number) => top + (1 - (v - lo) / Math.max(1, hi - lo)) * (height - top - bottom);
  const line = pts.map((p, i) => `${i ? 'L' : 'M'}${x(p.t).toFixed(1)},${y(p.v).toFixed(1)}`).join('');
  const area = `${line}L${x(tNow).toFixed(1)},${height}L${x(t0).toFixed(1)},${height}Z`;
  const crosses = proj && chart.threshold !== undefined && proj.at(-1)!.v >= chart.threshold;
  const projColor = crosses ? c.status.serious : c.textFaint;
  const ahead = proj ? Math.round((proj.at(-1)!.t - tNow) / MIN) : 0;

  return (
    <View accessibilityLabel={`Son ${Math.round((tNow - t0) / MIN)} dakikanın grafiği${proj ? `, ${ahead} dakika ilerisi için tahmin` : ''}`}>
      <View style={{ height }} onLayout={(e) => setW(e.nativeEvent.layout.width)}>
        {w > 0 ? (
          <Svg width={w} height={height}>
            <Defs>
              <LinearGradient id="fc-fill" x1="0" y1="0" x2="0" y2="1">
                <Stop offset="0" stopColor={c.accent} stopOpacity={0.18} />
                <Stop offset="1" stopColor={c.accent} stopOpacity={0} />
              </LinearGradient>
            </Defs>
            {chart.threshold !== undefined ? (
              <Line x1={0} x2={w} y1={y(chart.threshold)} y2={y(chart.threshold)} stroke={c.status.serious} strokeOpacity={0.55} strokeWidth={1} strokeDasharray="4 4" />
            ) : null}
            <Path d={area} fill="url(#fc-fill)" />
            <Path d={line} stroke={c.accent} strokeWidth={2.2} fill="none" strokeLinejoin="round" strokeLinecap="round" />
            {proj ? (
              <Path
                d={`M${x(proj[0]!.t)},${y(proj[0]!.v)}L${x(proj.at(-1)!.t)},${y(proj.at(-1)!.v)}`}
                stroke={projColor}
                strokeWidth={2}
                strokeDasharray="5 5"
                strokeLinecap="round"
              />
            ) : null}
            <Circle cx={x(tNow)} cy={y(pts.at(-1)!.v)} r={4.5} fill={c.surface} stroke={c.accent} strokeWidth={2.2} />
          </Svg>
        ) : null}
        {chart.threshold !== undefined && w > 0 ? (
          <Txt variant="micro" color={c.status.serious} style={[styles.thLabel, { top: y(chart.threshold) - 17, backgroundColor: c.surface }]}>
            {chart.thresholdLabel ?? fmt(chart.threshold)}
          </Txt>
        ) : null}
      </View>
      <View style={styles.axis}>
        <Txt variant="micro" tone="faint">
          −{Math.round((tNow - t0) / MIN)} dk
        </Txt>
        <Txt variant="micro" tone="faint" style={w > 0 && proj ? { position: 'absolute', left: Math.max(0, x(tNow) - 16) } : undefined}>
          şimdi
        </Txt>
        {proj ? (
          <Txt variant="micro" color={projColor}>
            +{ahead} dk
          </Txt>
        ) : null}
      </View>
    </View>
  );
}

/** Önce / sonra çubukları (aynı birimde iki ya da daha çok değer) */
export function CompareBars({ items }: { items: InsightCompare[] }) {
  const c = useTheme();
  const max = Math.max(1, ...items.map((i) => i.value));
  return (
    <View style={{ gap: space.sm }}>
      {items.map((it, i) => (
        <View key={it.label} style={styles.cmpRow}>
          <Txt variant="small" tone="dim" style={{ width: 96 }} numberOfLines={1}>
            {it.label}
          </Txt>
          <View style={[styles.cmpTrack, { backgroundColor: c.muted }]}>
            <View style={{ width: `${Math.max(4, (it.value / max) * 100)}%`, height: '100%', borderRadius: radius.pill, backgroundColor: i === 0 ? c.barMuted : c.ink }} />
          </View>
          <Txt variant="smallStrong" tabular style={{ width: 72, textAlign: 'right' }}>
            {it.display}
          </Txt>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  thLabel: { position: 'absolute', left: 0, paddingRight: 4 },
  axis: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 6 },
  cmpRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  cmpTrack: { flex: 1, height: 10, borderRadius: radius.pill, overflow: 'hidden' },
});
