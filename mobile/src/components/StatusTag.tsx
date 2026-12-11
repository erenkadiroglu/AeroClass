import { StyleSheet, View } from 'react-native';

import type { Severity } from '@/domain/types';
import { useTheme } from '@/theme/ThemeProvider';
import { SEVERITY_ICON, SEVERITY_LABEL } from '@/theme/tokens';

import { Icon } from './Icon';
import { Txt } from './Txt';

/** Durum etiketi: renk + simge + metin (durum hiçbir zaman yalnızca renkle anlatılmaz). */
export function StatusTag({ severity, label, compact }: { severity: Severity; label?: string; compact?: boolean }) {
  const c = useTheme();
  const color = c.status[severity];
  return (
    <View style={[styles.tag, { backgroundColor: c.statusSoft[severity] }, compact && styles.compact]}>
      <Icon name={SEVERITY_ICON[severity]} size={compact ? 12 : 14} color={color} />
      <Txt variant="micro" color={color}>
        {label ?? SEVERITY_LABEL[severity]}
      </Txt>
    </View>
  );
}

const styles = StyleSheet.create({
  tag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
    alignSelf: 'flex-start',
  },
  compact: { paddingHorizontal: 6, paddingVertical: 2 },
});
