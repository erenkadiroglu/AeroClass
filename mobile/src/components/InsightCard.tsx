import { StyleSheet, View } from 'react-native';

import type { Insight } from '@/domain/insights';
import { useTheme } from '@/theme/ThemeProvider';
import { radius, space } from '@/theme/tokens';

import { Icon } from './Icon';
import { Sparkline } from './Sparkline';
import { Txt } from './Txt';

/** Analiz ekranındaki tek bir sonuç: büyük değer, açıklama ve varsa satırlar / çubuklar / küçük grafik. */
export function InsightCard({ item }: { item: Insight }) {
  const c = useTheme();
  const tone = item.severity ? c.status[item.severity] : c.accent;
  const soft = item.severity ? c.statusSoft[item.severity] : c.raised;
  return (
    <View
      style={[styles.card, { backgroundColor: c.surface, borderColor: c.line, opacity: item.pending ? 0.75 : 1 }]}
      accessible
      accessibilityLabel={`${item.title}: ${item.value}. ${item.detail}`}
    >
      {item.severity ? <View style={[styles.bar, { backgroundColor: tone }]} /> : null}
      <View style={styles.head}>
        <View style={[styles.icon, { backgroundColor: soft }]}>
          <Icon name={item.icon} size={20} color={item.pending ? c.textFaint : tone} />
        </View>
        <View style={{ flex: 1 }}>
          <Txt variant="smallStrong" tone="dim">
            {item.title}
          </Txt>
          <Txt variant="heading" color={item.pending ? c.textFaint : c.text} tabular>
            {item.value}
          </Txt>
        </View>
      </View>
      <Txt variant="small" tone="dim">
        {item.detail}
      </Txt>
      {item.bars?.length ? (
        <View style={{ gap: 6 }}>
          {item.bars.map((b) => (
            <View key={b.label} style={styles.barRow}>
              <Txt variant="small" style={{ width: 92 }}>
                {b.label}
              </Txt>
              <View style={[styles.track, { backgroundColor: c.raised }]}>
                <View style={{ width: `${Math.max(3, Math.min(100, b.value))}%`, height: '100%', borderRadius: 4, backgroundColor: c.status[b.severity] }} />
              </View>
              <Txt variant="smallStrong" tabular style={{ width: 36, textAlign: 'right' }} color={b.note === 'tam' ? c.textFaint : c.status[b.severity]}>
                {b.note}
              </Txt>
            </View>
          ))}
        </View>
      ) : null}
      {item.spark && item.spark.length > 1 ? (
        <Sparkline points={item.spark} color={tone} height={36} windowMs={item.spark.at(-1)!.t - item.spark[0]!.t} minSpan={10} />
      ) : null}
      {item.lines?.length ? (
        <View style={{ gap: 4 }}>
          {item.lines.map((l, i) => (
            <View key={i} style={styles.line}>
              <View style={[styles.dot, { backgroundColor: l.severity ? c.status[l.severity] : c.textFaint }]} />
              <Txt variant="small" style={{ flex: 1 }}>
                {l.text}
              </Txt>
            </View>
          ))}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: radius.lg, borderWidth: StyleSheet.hairlineWidth, padding: space.lg, paddingLeft: space.lg + 2, gap: space.sm, overflow: 'hidden' },
  bar: { position: 'absolute', left: 0, top: 0, bottom: 0, width: 3 },
  head: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  icon: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  barRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  track: { flex: 1, height: 8, borderRadius: 4, overflow: 'hidden' },
  line: { flexDirection: 'row', alignItems: 'flex-start', gap: space.sm },
  dot: { width: 6, height: 6, borderRadius: 3, marginTop: 6 },
});
