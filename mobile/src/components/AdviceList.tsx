import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { applyAdvice, applyLabel } from '@/focusflow/apply';
import type { ModelAdvice } from '@/focusflow/model';
import { useTheme } from '@/theme/ThemeProvider';
import { radius, space } from '@/theme/tokens';

import { Icon } from './Icon';
import { StatusTag } from './StatusTag';
import { Txt } from './Txt';

/** Önerinin sayıları; istenince açılır */
function Why({ text }: { text: string }) {
  const [open, setOpen] = useState(false);
  return (
    <Pressable onPress={() => setOpen(!open)} accessibilityRole="button" accessibilityState={{ expanded: open }} hitSlop={6}>
      <Txt variant="small" tone="accent">
        {open ? 'Gizle' : 'Neden?'}
      </Txt>
      {open ? (
        <Txt variant="small" tone="dim">
          {text}
        </Txt>
      ) : null}
    </Pressable>
  );
}

/** Sistemin kullanıcıya verdiği geri bildirimler: ne oluyor ve ne yapılmalı. */
export function AdviceList({ items }: { items: ModelAdvice[] }) {
  const c = useTheme();
  return (
    <View style={[styles.list, { borderColor: c.line, backgroundColor: c.surface }]}>
      {items.map((a, i) => (
        <View
          key={a.id}
          style={[styles.row, i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.line }]}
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
            {a.why ? <Why text={a.why} /> : null}
            {applyLabel(a.id) ? (
              <Pressable accessibilityRole="button" onPress={() => applyAdvice(a.id)} style={[styles.button, { borderColor: c.line }]}>
                <Txt variant="smallStrong">{applyLabel(a.id)}</Txt>
              </Pressable>
            ) : null}
          </View>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  list: { borderRadius: radius.lg, borderWidth: StyleSheet.hairlineWidth, overflow: 'hidden' },
  row: { flexDirection: 'row', gap: space.md, padding: space.lg, paddingLeft: space.lg + 2 },
  button: { alignSelf: 'flex-start', borderWidth: 1, borderRadius: radius.md, paddingHorizontal: 14, paddingVertical: 8, marginTop: 4 },
  bar: { position: 'absolute', left: 0, top: 0, bottom: 0, width: 3 },
  icon: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  titleRow: { flexDirection: 'row', alignItems: 'flex-start', gap: space.sm },
});
