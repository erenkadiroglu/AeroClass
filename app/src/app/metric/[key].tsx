import { Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';

import { MetricChart } from '@/components/MetricChart';
import { Segmented } from '@/components/Segmented';
import { StatusTag } from '@/components/StatusTag';
import { Txt } from '@/components/Txt';
import { formatValue, metricGuides, METRICS } from '@/domain/metrics';
import type { MetricKey } from '@/domain/types';
import { RANGES, useSeries, type RangeKey } from '@/hooks/useSeries';
import { useLive } from '@/store/live';
import { useSettings } from '@/store/settings';
import { useTheme } from '@/theme/ThemeProvider';
import { radius, space } from '@/theme/tokens';
import { clock } from '@/utils/format';

export default function MetricDetail() {
  const c = useTheme();
  const { key } = useLocalSearchParams<{ key: string }>();
  const metric = (key && key in METRICS ? key : 'co2') as MetricKey;
  const def = METRICS[metric];
  const [range, setRange] = useState<RangeKey>('30m');
  const thresholds = useSettings((s) => s.thresholds);
  const t = useLive((s) => s.telemetry);
  const o = useLive((s) => s.occupancy);
  const severity = useLive((s) => s.evaluation?.metric[metric]);
  const value = metric === 'people' ? o?.count : t?.[metric];
  const { points } = useSeries(metric, range);
  const recent = points.slice(-8).reverse();

  return (
    <ScrollView style={{ backgroundColor: c.bg }} contentContainerStyle={styles.pad}>
      <Stack.Screen options={{ title: def.label }} />
      <View style={styles.hero}>
        <Txt variant="display" tabular>
          {formatValue(metric, value)}
          <Txt variant="title" tone="dim">
            {' '}
            {def.unit}
          </Txt>
        </Txt>
        {severity ? <StatusTag severity={severity} /> : null}
      </View>
      <Txt tone="dim">{def.description}</Txt>
      <Txt variant="small" tone="faint" style={{ marginTop: space.sm }}>
        Sensör: {def.sensor}
      </Txt>

      <View style={{ marginVertical: space.lg }}>
        <Segmented accessibilityLabel="Zaman aralığı" value={range} onChange={setRange} options={RANGES.map(({ value, label }) => ({ value, label }))} />
      </View>
      <MetricChart metric={metric} range={range} value={value} height={220} />

      <Txt variant="heading" style={{ marginTop: space.xl, marginBottom: space.sm }}>
        Eşikler
      </Txt>
      {metricGuides(metric, thresholds).map((g) => (
        <View key={g.label} style={[styles.line, { borderColor: c.line }]}>
          <StatusTag severity={g.severity} label={g.label} compact />
          <Txt variant="bodyStrong" tabular>
            {formatValue(metric, g.value)} {def.unit}
          </Txt>
        </View>
      ))}

      <Txt variant="heading" style={{ marginTop: space.xl, marginBottom: space.sm }}>
        Son değerler
      </Txt>
      <View style={[styles.table, { borderColor: c.line, backgroundColor: c.surface }]} accessibilityRole="list">
        {recent.length === 0 ? (
          <Txt tone="faint" style={{ padding: space.md }}>
            Veri yok
          </Txt>
        ) : (
          recent.map((p, i) => (
            <View key={p.t} style={[styles.tr, i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.line }]}>
              <Txt variant="small" tone="dim" tabular>
                {clock(p.t)}
              </Txt>
              <Txt variant="smallStrong" tabular>
                {formatValue(metric, p.v)} {def.unit}
              </Txt>
            </View>
          ))
        )}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  pad: { padding: space.lg, paddingBottom: space.xxl * 2 },
  hero: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: space.md },
  line: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: space.sm, borderBottomWidth: StyleSheet.hairlineWidth },
  table: { borderRadius: radius.md, borderWidth: StyleSheet.hairlineWidth, overflow: 'hidden' },
  tr: { flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: space.md, paddingVertical: space.sm },
});
