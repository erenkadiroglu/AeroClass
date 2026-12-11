import { StyleSheet, View } from 'react-native';

import type { Advice } from '@/domain/evaluate';
import { useTheme } from '@/theme/ThemeProvider';
import { radius, space } from '@/theme/tokens';

import { Icon } from './Icon';
import { StatusTag } from './StatusTag';
import { Txt } from './Txt';

/** Sistemin kullanıcıya verdiği geri bildirimler: ne oluyor ve ne yapılmalı. */
export function AdviceList({ items }: { items: Advice[] }) {
  const c = useTheme();
  return (
    <View style={[styles.list, { borderColor: c.line, backgroundColor: c.surface }]}>
      {items.map((a, i) => (
        <View
          key={a.id}
          style={[styles.row, i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.line }]}
          accessible
          accessibilityLabel={`${a.title}. ${a.detail}`}
        >
          <View style={[styles.bar, { backgroundColor: c.status[a.severity] }]} />
          <View style={[styles.icon, { backgroundColor: c.statusSoft[a.severity] }]}>
            <Icon name={a.icon} size={20} color={c.status[a.severity]} />
          </View>
          <View style={{ flex: 1, gap: 4 }}>
            <View style={styles.titleRow}>
              <Txt variant="bodyStrong" style={{ flex: 1 }}>
                {a.title}
              </Txt>
              <StatusTag severity={a.severity} compact />
            </View>
            <Txt variant="small" tone="dim">
              {a.detail}
            </Txt>
          </View>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  list: { borderRadius: radius.lg, borderWidth: StyleSheet.hairlineWidth, overflow: 'hidden' },
  row: { flexDirection: 'row', gap: space.md, padding: space.lg, paddingLeft: space.lg + 2 },
  bar: { position: 'absolute', left: 0, top: 0, bottom: 0, width: 3 },
  icon: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  titleRow: { flexDirection: 'row', alignItems: 'flex-start', gap: space.sm },
});
