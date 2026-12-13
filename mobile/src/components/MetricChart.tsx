import { useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { slopeText, TREND_ICON, TREND_TEXT, type SeriesAnalysis } from '@/domain/analysis';
import { combineText, formatValue, metricGoodBand, metricGuides, METRICS, metricTarget } from '@/domain/metrics';
import type { MetricKey, Severity } from '@/domain/types';
import { useNodeSeries, useSeries, type RangeKey } from '@/hooks/useSeries';
import { useSettings } from '@/store/settings';
import { useTheme } from '@/theme/ThemeProvider';
import { radius, space } from '@/theme/tokens';
import { num } from '@/utils/format';

import { Icon } from './Icon';
import { LineChart, type ChartSeries } from './LineChart';
import { StatusTag } from './StatusTag';
import { Txt } from './Txt';

/** Aralık analizi: en düşük / ortalama / en yüksek, eğilim ve eşik dışında geçen süre. */
export function SeriesAnalysisGrid({ metric, analysis }: { metric: MetricKey; analysis?: SeriesAnalysis }) {
  const c = useTheme();
  const def = METRICS[metric];
  const cell = (label: string, value: string, extra?: ReactNode) => (
    <View style={styles.cell}>
      <Txt variant="micro" tone="dim">
        {label}
      </Txt>
      <View style={styles.cellValue}>
        {extra}
        <Txt variant="smallStrong" tabular numberOfLines={2} style={{ flexShrink: 1 }}>
          {value}
        </Txt>
      </View>
    </View>
  );
  const a = analysis;
  const fv = (v?: number) => `${formatValue(metric, v)} ${def.unit}`.trim();
  const outColor =
    a?.outShare === undefined ? c.textDim : a.outShare === 0 ? c.status.good : a.outShare < 0.25 ? c.status.warning : c.status.serious;
  return (
    <View style={{ gap: space.sm }}>
      <View style={styles.row}>
        {cell('En düşük', fv(a?.min))}
        {cell('Ortalama', fv(a?.avg))}
        {cell('En yüksek', fv(a?.max))}
      </View>
      <View style={styles.row}>
        {cell(
          'Eğilim',
          a ? TREND_TEXT[a.trend] : '—',
          a ? <Icon name={TREND_ICON[a.trend]} size={16} color={c.textDim} /> : null,
        )}
        {cell('Değişim hızı', a && a.n > 1 ? slopeText(metric, a) : '—')}
        {a?.outShare !== undefined
          ? cell(
              'İyi aralık dışında',
              `%${num(a.outShare * 100)}${a.exceedances ? ` · ${a.exceedances} kez` : ''}`,
              <View style={[styles.dot, { backgroundColor: outColor }]} />,
            )
          : cell('Değişim', a ? `${formatValue(metric, a.last - a.first)} ${def.unit}` : '—')}
      </View>
    </View>
  );
}

/** Seri renkleri ile küçük açıklama satırı. */
export function SeriesLegend({ items }: { items: { key: string; label: string; color: string; dashed?: boolean }[] }) {
  return (
    <View style={styles.legend}>
      {items.map((i) => (
        <View key={i.key} style={styles.legendItem}>
          <View style={[styles.legendLine, { borderColor: i.color, borderStyle: i.dashed ? 'dashed' : 'solid' }]} />
          <Txt variant="micro" tone="dim">
            {i.label}
          </Txt>
        </View>
      ))}
    </View>
  );
}

/**
 * Tek ölçümün başlık, anlık değer, eşik çizgili grafik ve aralık analizinden oluşan bloğu. Ölçüm birden çok
 * düğümden geliyorsa (ör. Sol ve Sağ CO₂) "Düğümler" düğmesi her düğümü ayrı çizgiyle gösterir.
 */
export function MetricChart({
  metric,
  range,
  value,
  severity,
  height = 160,
  framed = true,
  bare = false,
}: {
  metric: MetricKey;
  range: RangeKey;
  value?: number;
  severity?: Severity;
  height?: number;
  framed?: boolean;
  /** Başlık satırı (ad, anlık değer) gizlenir; değer sayfada zaten büyük gösteriliyorsa (Kişi sayımı) */
  bare?: boolean;
}) {
  const c = useTheme();
  const thresholds = useSettings((s) => s.thresholds);
  const def = METRICS[metric];
  const band = metricGoodBand(metric, thresholds);
  const { points, ms, analysis } = useSeries(metric, range);
  const nodeSeries = useNodeSeries(metric, range);
  const [split, setSplit] = useState(false);
  const canSplit = nodeSeries.length >= 2;
  const series: ChartSeries[] | undefined =
    split && canSplit ? nodeSeries.map((s, i) => ({ key: s.node, label: s.label, color: c.series[i % 3]!, points: s.points })) : undefined;

  return (
    <View style={[framed && [styles.box, { backgroundColor: c.surface, borderColor: c.line }], { gap: space.md }]}>
      <View style={[styles.head, bare && { display: 'none' }]}>
        <Icon name={def.icon} size={20} color={c.textDim} />
        <Txt variant="bodyStrong" style={{ flex: 1 }}>
          {def.label}
        </Txt>
        {severity ? <StatusTag severity={severity} compact /> : null}
        <Txt variant="bodyStrong" tabular>
          {formatValue(metric, value)} {def.unit}
        </Txt>
      </View>
      {canSplit ? (
        <View style={styles.toolbar}>
          {series ? <SeriesLegend items={series} /> : <Txt variant="micro" tone="faint">{combineText(metric, nodeSeries.length)}</Txt>}
          <Pressable
            onPress={() => setSplit((v) => !v)}
            accessibilityRole="switch"
            accessibilityState={{ checked: split }}
            accessibilityLabel="Düğümleri ayrı göster"
            hitSlop={8}
            style={({ pressed }) => [
              styles.pill,
              { borderColor: split ? c.accent : c.line, backgroundColor: split ? c.accent : 'transparent', opacity: pressed ? 0.7 : 1 },
            ]}
          >
            <Icon name="chart-multiline" size={14} color={split ? c.onAccent : c.textDim} />
            <Txt variant="micro" style={{ color: split ? c.onAccent : c.textDim }}>
              Düğümler
            </Txt>
          </Pressable>
        </View>
      ) : null}
      <LineChart
        points={points}
        windowMs={ms}
        domain={def.domain}
        guides={metricGuides(metric, thresholds)}
        band={band}
        unit={def.unit}
        decimals={def.decimals}
        height={height}
        series={series}
        accessibilityLabel={`${def.label} grafiği`}
      />
      {band ? (
        <View style={styles.bandKey}>
          <View style={[styles.bandSwatch, { backgroundColor: c.status.good }]} />
          <Txt variant="micro" tone="dim">
            İyi aralık · {metricTarget(metric, thresholds)}
          </Txt>
        </View>
      ) : null}
      <SeriesAnalysisGrid metric={metric} analysis={analysis} />
    </View>
  );
}

const styles = StyleSheet.create({
  bandKey: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: -space.xs },
  bandSwatch: { width: 14, height: 10, borderRadius: 3, opacity: 0.3 },
  box: { borderRadius: radius.lg, borderWidth: StyleSheet.hairlineWidth, padding: space.lg },
  head: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  row: { flexDirection: 'row', gap: space.md },
  cell: { flex: 1, minWidth: 0 },
  cellValue: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  toolbar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.sm, marginTop: -space.xs },
  pill: { flexDirection: 'row', alignItems: 'center', gap: 4, borderWidth: 1, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4 },
  legend: { flexDirection: 'row', flexWrap: 'wrap', gap: space.md, flexShrink: 1 },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  legendLine: { width: 14, borderTopWidth: 2 },
});
