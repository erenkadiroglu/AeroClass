import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import type { Insight } from '@/domain/insights';
import { useTheme } from '@/theme/ThemeProvider';
import { radius, SEVERITY_LABEL, space } from '@/theme/tokens';

import { Icon } from './Icon';
import { CompareBars, ForecastChart } from './InsightVisuals';
import { Badge, Card } from './kit';
import { Sparkline } from './Sparkline';
import { Txt } from './Txt';

/**
 * Analiz ekranındaki tek bir sonuç. Başlık ve durum rozeti, büyük değer, kısa açıklama ve varsa veriyi gösteren
 * görsel (tahmin grafiği, önce/sonra, skor kırılımı, küçük grafik) ile satırlar. Değer mürekkep rengindedir;
 * renk yalnızca rozette ve çubuklarda anlam taşır.
 */
export function InsightCard({ item }: { item: Insight }) {
  const c = useTheme();
  return (
    <Card gap={space.sm + 2}>
      <View accessible accessibilityLabel={`${item.title}: ${item.value}. ${item.detail}${item.target ? ` ${item.target}.` : ''}`} style={{ gap: space.sm + 2 }}>
        <View style={styles.head}>
          <Icon name={item.icon} size={17} color={c.textFaint} />
          <Txt variant="smallStrong" tone="dim" style={{ flex: 1 }} numberOfLines={1}>
            {item.title}
          </Txt>
          {item.pending ? <Badge label="Veri bekleniyor" /> : item.severity ? <Badge label={SEVERITY_LABEL[item.severity]} severity={item.severity} /> : null}
        </View>
        <Txt variant="numeral" color={item.pending ? c.textFaint : c.text} tabular>
          {item.value}
        </Txt>
        <Txt variant="body" tone="dim" style={{ fontSize: 14, lineHeight: 20 }}>
          {item.detail}
        </Txt>
        {item.target ? (
          <View style={[styles.target, { backgroundColor: c.raised }]}>
            <Icon name="bullseye-arrow" size={14} color={c.textDim} />
            <Txt variant="micro" tone="dim" style={{ fontSize: 12.5 }}>
              {item.target}
            </Txt>
          </View>
        ) : null}
      </View>

      {item.chart ? (
        <View style={styles.visual}>
          <ForecastChart chart={item.chart} />
        </View>
      ) : null}

      {item.compare?.length ? (
        <View style={styles.visual}>
          <CompareBars items={item.compare} />
        </View>
      ) : null}

      {item.bars?.length ? (
        <View style={[styles.visual, { gap: space.sm }]}>
          {item.bars.map((b) => (
            <View key={b.label} style={styles.barRow}>
              <Txt variant="small" style={{ width: 84 }} numberOfLines={1}>
                {b.label}
              </Txt>
              <View style={[styles.track, { backgroundColor: c.muted }]}>
                <View style={{ width: `${Math.max(3, Math.min(100, b.value))}%`, height: '100%', borderRadius: radius.pill, backgroundColor: b.note === 'tam' ? c.barMuted : c.status[b.severity] }} />
              </View>
              <Txt variant="smallStrong" tabular style={{ width: 40, textAlign: 'right' }} color={b.note === 'tam' ? c.textFaint : c.statusInk[b.severity]}>
                {b.note}
              </Txt>
            </View>
          ))}
        </View>
      ) : null}

      {item.spark && item.spark.length > 1 ? (
        <View style={styles.visual}>
          <Sparkline points={item.spark} color={c.accent} height={44} windowMs={item.spark.at(-1)!.t - item.spark[0]!.t} minSpan={10} />
        </View>
      ) : null}

      {item.lines?.length ? (
        <View style={[styles.lines, { backgroundColor: c.raised }]}>
          {item.lines.map((l, i) => (
            <View key={i} style={styles.line}>
              <View style={[styles.dot, { backgroundColor: l.severity ? c.status[l.severity] : c.textFaint }]} />
              <Txt variant="small" style={{ flex: 1 }} tabular>
                {l.text}
              </Txt>
            </View>
          ))}
        </View>
      ) : null}

      {item.method ? <Method text={item.method} /> : null}
    </Card>
  );
}

/** "Nasıl hesaplandı?" — yöntem ve formül; kapalı gelir, dokununca açılır */
function Method({ text }: { text: string }) {
  const c = useTheme();
  const [open, setOpen] = useState(false);
  return (
    <View style={[styles.method, { borderTopColor: c.line }]}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        onPress={() => setOpen((v) => !v)}
        hitSlop={8}
        style={styles.methodHead}
      >
        <Icon name={open ? 'chevron-down' : 'chevron-right'} size={18} color={c.accent} />
        <Txt variant="smallStrong" color={c.accent}>
          Nasıl hesaplandı?
        </Txt>
      </Pressable>
      {open ? (
        <Txt variant="small" tone="dim" style={{ marginTop: space.sm, lineHeight: 19 }}>
          {text}
        </Txt>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  visual: { marginTop: space.xs },
  barRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  track: { flex: 1, height: 8, borderRadius: radius.pill, overflow: 'hidden' },
  lines: { borderRadius: radius.md + 2, padding: space.md, gap: space.sm, marginTop: space.xs },
  line: { flexDirection: 'row', alignItems: 'flex-start', gap: space.sm },
  dot: { width: 7, height: 7, borderRadius: 4, marginTop: 6 },
  target: { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', paddingHorizontal: 10, paddingVertical: 5, borderRadius: radius.pill },
  method: { borderTopWidth: StyleSheet.hairlineWidth, paddingTop: space.md, marginTop: space.xs },
  methodHead: { flexDirection: 'row', alignItems: 'center', gap: 4, alignSelf: 'flex-start' },
});
