import { StyleSheet, View } from 'react-native';

import { formatValue, metricGuides, METRICS } from '@/domain/metrics';
import type { MetricKey, Severity } from '@/domain/types';
import { useSeries, type RangeKey } from '@/hooks/useSeries';
import { useSettings } from '@/store/settings';
import { useTheme } from '@/theme/ThemeProvider';
import { radius, space } from '@/theme/tokens';

import { Icon } from './Icon';
import { LineChart } from './LineChart';
import { StatusTag } from './StatusTag';
import { Txt } from './Txt';

export function SeriesStatsRow({ metric, range }: { metric: MetricKey; range: RangeKey }) {
  const { stats } = useSeries(metric, range);
  const def = METRICS[metric];
  const cell = (label: string, v?: number) => (
    <View style={{ flex: 1 }}>
      <Txt variant="micro" tone="dim">
        {label}
      </Txt>
      <Txt variant="smallStrong" tabular>
        {formatValue(metric, v)} {def.unit}
      </Txt>
    </View>
  );
  return (
    <View style={styles.stats}>
      {cell('En düşük', stats?.min)}
      {cell('Ortalama', stats?.avg)}
      {cell('En yüksek', stats?.max)}
    </View>
  );
}

/** Tek ölçümün başlık, anlık değer, eşik çizgili grafik ve özetten oluşan bloğu. */
export function MetricChart({
  metric,
  range,
  value,
  severity,
  height = 160,
  framed = true,
}: {
  metric: MetricKey;
  range: RangeKey;
  value?: number;
  severity?: Severity;
  height?: number;
  framed?: boolean;
}) {
  const c = useTheme();
  const thresholds = useSettings((s) => s.thresholds);
  const def = METRICS[metric];
  const { points, ms } = useSeries(metric, range);
  return (
    <View style={[framed && [styles.box, { backgroundColor: c.surface, borderColor: c.line }], { gap: space.md }]}>
      <View style={styles.head}>
        <Icon name={def.icon} size={20} color={c.textDim} />
        <Txt variant="bodyStrong" style={{ flex: 1 }}>
          {def.label}
        </Txt>
        {severity ? <StatusTag severity={severity} compact /> : null}
        <Txt variant="bodyStrong" tabular>
          {formatValue(metric, value)} {def.unit}
        </Txt>
      </View>
      <LineChart
        points={points}
        windowMs={ms}
        domain={def.domain}
        guides={metricGuides(metric, thresholds)}
        unit={def.unit}
        decimals={def.decimals}
        height={height}
        accessibilityLabel={`${def.label} grafiği`}
      />
      <SeriesStatsRow metric={metric} range={range} />
    </View>
  );
}

const styles = StyleSheet.create({
  box: { borderRadius: radius.lg, borderWidth: StyleSheet.hairlineWidth, padding: space.lg },
  head: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  stats: { flexDirection: 'row', gap: space.md },
});
