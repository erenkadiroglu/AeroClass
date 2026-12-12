import { Pressable, StyleSheet, View } from 'react-native';

import { formatValue, METRICS } from '@/domain/metrics';
import type { MetricKey, Severity } from '@/domain/types';
import type { Point } from '@/store/live';
import { useTheme } from '@/theme/ThemeProvider';
import { space } from '@/theme/tokens';

import { Icon } from './Icon';
import { Sparkline } from './Sparkline';
import { StatusTag } from './StatusTag';
import { Txt } from './Txt';

/** Ölçüm satırı: ad, sensör, değer, durum ve son 5 dakikanın eğilimi. */
export function MetricRow({
  metric,
  value,
  severity,
  history,
  first,
  note,
  onPress,
}: {
  metric: MetricKey;
  value?: number;
  severity?: Severity;
  history: Point[];
  first?: boolean;
  /** Sensör adının yerine gösterilen kısa bilgi (ör. "hissedilen 24,1 °C") */
  note?: string;
  onPress?: () => void;
}) {
  const c = useTheme();
  const def = METRICS[metric];
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${def.label}: ${formatValue(metric, value)} ${def.unit}${note ? `, ${note}` : ''}. Ayrıntılar`}
      style={({ pressed }) => [
        styles.row,
        !first && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.line },
        pressed && { backgroundColor: c.raised },
      ]}
    >
      <Icon name={def.icon} size={22} color={c.textDim} />
      <View style={{ flex: 1.1, gap: 2 }}>
        <Txt variant="bodyStrong">{def.label}</Txt>
        <Txt variant="micro" tone={note ? 'dim' : 'faint'} numberOfLines={1}>
          {note ?? def.sensor}
        </Txt>
      </View>
      <View style={{ flex: 1 }}>
        <Sparkline points={history} minSpan={(def.domain[1] - def.domain[0]) * 0.1} color={severity && severity !== 'good' ? c.status[severity] : c.accent} />
      </View>
      <View style={styles.value}>
        <Txt variant="value" tabular>
          {formatValue(metric, value)}
          <Txt variant="small" tone="dim">
            {' '}
            {def.unit}
          </Txt>
        </Txt>
        {severity ? <StatusTag severity={severity} compact /> : null}
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: space.md, paddingHorizontal: space.lg },
  value: { alignItems: 'flex-end', gap: 4, minWidth: 96 },
});
