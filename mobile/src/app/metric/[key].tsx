import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { Icon } from '@/components/Icon';
import { MetricChart } from '@/components/MetricChart';
import { Segmented } from '@/components/Segmented';
import { StatusTag } from '@/components/StatusTag';
import { Txt } from '@/components/Txt';
import { formatValue, metricGuides, metricNoGuideText, METRICS, metricTarget } from '@/domain/metrics';
import { nodeLabel, compareNodes, HVAC_TEXT, hvacMode, roomReference } from '@/domain/nodes';
import { OCCUPANCY_STATE_TEXT } from '@/domain/occupancy';
import type { MetricKey, SensorMetricKey } from '@/domain/types';
import { useMissingReason } from '@/hooks/useMissing';
import { useOccupancy } from '@/hooks/useOccupancy';
import { RANGES, useSeries, type RangeKey } from '@/hooks/useSeries';
import { useLive } from '@/store/live';
import { useSettings } from '@/store/settings';
import { useTheme } from '@/theme/ThemeProvider';
import { radius, space } from '@/theme/tokens';
import { ago, clock, num } from '@/utils/format';

export default function MetricDetail() {
  const c = useTheme();
  const router = useRouter();
  const { key } = useLocalSearchParams<{ key: string }>();
  const metric = (key && key in METRICS ? key : 'co2') as MetricKey;
  const def = METRICS[metric];
  const [range, setRange] = useState<RangeKey>('30m');
  const thresholds = useSettings((s) => s.thresholds);
  const missingReason = useMissingReason();
  const target = metricTarget(metric, thresholds);
  const t = useLive((s) => s.telemetry);
  const occ = useOccupancy();
  const vision = useLive((s) => s.nodes.vision);
  const severity = useLive((s) => s.evaluation?.metric[metric]);
  const value = metric === 'people' ? occ.people : t?.[metric];
  const o = occ.occupancy;
  const cameraRows: [string, string][] =
    metric === 'people'
      ? [
          ['Durum', OCCUPANCY_STATE_TEXT[occ.state]],
          ['Tespit güveni', occ.state === 'live' && o?.confidence !== undefined ? `%${num(o.confidence * 100)}` : '—'],
          ['İşlem hızı', occ.state === 'live' && o?.fps !== undefined ? `${num(o.fps, 1)} kare/sn` : '—'],
          ['Görüntü', occ.state !== 'live' ? '—' : occ.lowLight ? 'Az ışık / gece görüşü' : 'Normal'],
          ['Kaynak', [o?.source, vision?.fw].filter(Boolean).join(' · ') || '—'],
        ]
      : [];
  const { points } = useSeries(metric, range);
  const recent = points.slice(-8).reverse();
  const sensors = useLive((s) => s.sensors);
  const nodeRows =
    metric === 'people'
      ? []
      : Object.keys(sensors)
          .filter((id) => Number.isFinite(sensors[id]!.telemetry[metric as SensorMetricKey] as number))
          .sort(compareNodes)
          .map((id) => ({ id, v: sensors[id]!.telemetry[metric as SensorMetricKey] as number, at: sensors[id]!.receivedAt }));
  const guides = metricGuides(metric, thresholds);
  const hvac = metric === 'ductTemp' ? hvacMode(t?.ductTemp, roomReference(t)) : undefined;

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
      {value === undefined ? (
        <Txt variant="smallStrong" color={c.status.warning} style={{ marginBottom: space.sm }}>
          Veri yok: {missingReason(metric)}
        </Txt>
      ) : null}
      {target ? (
        <View style={[styles.target, { backgroundColor: c.raised }]}>
          <Icon name="bullseye-arrow" size={14} color={c.textDim} />
          <Txt variant="micro" tone="dim" style={{ fontSize: 12.5 }}>
            {target}
          </Txt>
        </View>
      ) : null}
      <Txt tone="dim">{def.description}</Txt>
      <Txt variant="small" tone="faint" style={{ marginTop: space.sm }}>
        Sensör: {def.sensor}
      </Txt>

      {cameraRows.length ? (
        <View style={[styles.table, { borderColor: c.line, backgroundColor: c.surface, marginTop: space.lg }]} accessibilityRole="list">
          {cameraRows.map(([label, v], i) => (
            <View key={label} style={[styles.tr, i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.line }]}>
              <Txt variant="small" tone="dim">
                {label}
              </Txt>
              <Txt variant="smallStrong" tabular>
                {v}
              </Txt>
            </View>
          ))}
          <Pressable
            onPress={() => router.push('/camera')}
            accessibilityRole="link"
            style={({ pressed }) => [styles.tr, styles.cameraLink, { borderTopColor: c.line, opacity: pressed ? 0.7 : 1 }]}
          >
            <Txt variant="smallStrong" tone="accent">
              Kamera ve sayım ayarları
            </Txt>
            <Icon name="chevron-right" size={18} color={c.accent} />
          </Pressable>
        </View>
      ) : null}

      <View style={{ marginVertical: space.lg }}>
        <Segmented accessibilityLabel="Zaman aralığı" value={range} onChange={setRange} options={RANGES.map(({ value, label }) => ({ value, label }))} />
      </View>
      <MetricChart metric={metric} range={range} value={value} height={220} />

      <Txt variant="heading" style={{ marginTop: space.xl, marginBottom: space.sm }}>
        Sınırlar
      </Txt>
      {guides.length === 0 ? (
        <Txt tone="dim">
          {metricNoGuideText(metric)}
          {hvac ? ` Şu an: ${HVAC_TEXT[hvac]}.` : ''}
        </Txt>
      ) : null}
      {guides.map((g) => (
        <View key={g.label} style={[styles.line, { borderColor: c.line }]}>
          <StatusTag severity={g.severity} label={g.label} compact />
          <Txt variant="bodyStrong" tabular>
            {formatValue(metric, g.value)} {def.unit}
          </Txt>
        </View>
      ))}

      {nodeRows.length > 1 ? (
        <>
          <Txt variant="heading" style={{ marginTop: space.xl, marginBottom: space.sm }}>
            Düğümlere göre
          </Txt>
          <View style={[styles.table, { borderColor: c.line, backgroundColor: c.surface }]} accessibilityRole="list">
            {nodeRows.map((r, i) => (
              <View key={r.id} style={[styles.tr, i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.line }]}>
                <Txt variant="small" tone="dim">
                  {nodeLabel(r.id)} · {ago(r.at)}
                </Txt>
                <Txt variant="smallStrong" tabular>
                  {formatValue(metric, r.v)} {def.unit}
                </Txt>
              </View>
            ))}
          </View>
          <Txt variant="small" tone="faint" style={{ marginTop: space.xs }}>
            {metric === 'co2' || metric === 'noise' ? 'Ana ekranda en kötü (en yüksek) değer gösterilir.' : 'Ana ekranda düğümlerin ortalaması gösterilir.'}
          </Txt>
        </>
      ) : null}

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
  target: { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', paddingHorizontal: 10, paddingVertical: 5, borderRadius: radius.pill, marginBottom: space.sm },
  pad: { padding: space.lg, paddingBottom: space.xxl * 2 },
  hero: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: space.md },
  line: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: space.sm, borderBottomWidth: StyleSheet.hairlineWidth },
  table: { borderRadius: radius.md, borderWidth: StyleSheet.hairlineWidth, overflow: 'hidden' },
  tr: { flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: space.md, paddingVertical: space.sm },
  cameraLink: { alignItems: 'center', minHeight: 44, borderTopWidth: StyleSheet.hairlineWidth },
});
