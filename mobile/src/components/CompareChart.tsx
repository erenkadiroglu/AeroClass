import { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { alignSeries, COMPARE_PRESETS, correlation, correlationText } from '@/domain/analysis';
import { METRICS } from '@/domain/metrics';
import { useSeries, type RangeKey } from '@/hooks/useSeries';
import { useTheme } from '@/theme/ThemeProvider';
import { radius, space } from '@/theme/tokens';
import { num } from '@/utils/format';

import { Icon } from './Icon';
import { LineChart } from './LineChart';
import { SeriesLegend } from './MetricChart';
import { Txt } from './Txt';

/**
 * İki ölçümü aynı zaman ekseninde çizer (sol eksen düz, sağ eksen kesikli çizgi) ve aralarındaki ilişkiyi
 * korelasyon katsayısıyla özetler. Hazır çiftler derste anlatılabilecek neden-sonuç ilişkileridir.
 */
export function CompareChart({ range }: { range: RangeKey }) {
  const c = useTheme();
  const [key, setKey] = useState(COMPARE_PRESETS[0]!.key);
  const preset = COMPARE_PRESETS.find((p) => p.key === key)!;
  const A = METRICS[preset.a];
  const B = METRICS[preset.b];
  const sa = useSeries(preset.a, range);
  const sb = useSeries(preset.b, range);
  const r = useMemo(() => {
    const { x, y } = alignSeries(sa.points, sb.points, range === '24h' ? 5 * 60_000 : 30_000);
    return correlation(x, y);
  }, [sa.points, sb.points, range]);

  const colorA = c.series[0];
  const colorB = c.series[2];

  return (
    <View style={[styles.box, { backgroundColor: c.surface, borderColor: c.line }]}>
      <View style={styles.head}>
        <Icon name="chart-timeline-variant" size={20} color={c.textDim} />
        <Txt variant="bodyStrong" style={{ flex: 1 }}>
          Karşılaştırmalı analiz
        </Txt>
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
        {COMPARE_PRESETS.map((p) => {
          const on = p.key === key;
          return (
            <Pressable
              key={p.key}
              onPress={() => setKey(p.key)}
              accessibilityRole="button"
              accessibilityState={{ selected: on }}
              style={({ pressed }) => [
                styles.chip,
                { borderColor: on ? c.accent : c.line, backgroundColor: on ? c.accent : 'transparent', opacity: pressed ? 0.7 : 1 },
              ]}
            >
              <Txt variant="small" style={{ color: on ? c.onAccent : c.text }}>
                {p.label}
              </Txt>
            </Pressable>
          );
        })}
      </ScrollView>
      <SeriesLegend
        items={[
          { key: 'a', label: `${A.label} · sol eksen`, color: colorA },
          { key: 'b', label: `${B.label} · sağ eksen`, color: colorB, dashed: true },
        ]}
      />
      <LineChart
        points={sa.points}
        windowMs={sa.ms}
        domain={A.domain}
        unit={A.unit}
        decimals={A.decimals}
        height={190}
        series={[{ key: 'a', label: A.label, color: colorA, points: sa.points }]}
        secondary={{ label: B.label, color: colorB, points: sb.points, domain: B.domain, unit: B.unit, decimals: B.decimals }}
        accessibilityLabel={`${A.label} ve ${B.label} karşılaştırma grafiği`}
      />
      <View style={[styles.insight, { backgroundColor: c.raised }]}>
        <Txt variant="smallStrong">
          {correlationText(r)}
          {r !== undefined ? <Txt variant="small" tone="dim">{`  (r = ${num(r, 2)})`}</Txt> : null}
        </Txt>
        <Txt variant="small" tone="dim">
          {preset.hint}
        </Txt>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  box: { borderRadius: radius.lg, borderWidth: StyleSheet.hairlineWidth, padding: space.lg, gap: space.md },
  head: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  chips: { gap: space.sm },
  chip: { borderWidth: 1, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 6 },
  insight: { borderRadius: radius.md, padding: space.md, gap: 2 },
});
