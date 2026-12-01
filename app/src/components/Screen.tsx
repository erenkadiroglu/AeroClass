import type { ReactNode } from 'react';
import { RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useTheme } from '@/theme/ThemeProvider';
import { space } from '@/theme/tokens';

import { Txt } from './Txt';

export function Screen({
  title,
  subtitle,
  right,
  children,
  scroll = true,
  onRefresh,
}: {
  title: string;
  subtitle?: ReactNode;
  right?: ReactNode;
  children: ReactNode;
  scroll?: boolean;
  onRefresh?: () => void;
}) {
  const c = useTheme();
  const insets = useSafeAreaInsets();
  const header = (
    <View style={styles.header}>
      <View style={{ flex: 1 }}>
        <Txt variant="title">{title}</Txt>
        {typeof subtitle === 'string' ? (
          <Txt variant="small" tone="dim">
            {subtitle}
          </Txt>
        ) : (
          subtitle
        )}
      </View>
      {right}
    </View>
  );
  if (!scroll) {
    return (
      <View style={[styles.root, { backgroundColor: c.bg, paddingTop: insets.top + space.md }]}>
        <View style={styles.pad}>{header}</View>
        <View style={{ flex: 1 }}>{children}</View>
      </View>
    );
  }
  return (
    <ScrollView
      style={{ backgroundColor: c.bg }}
      contentContainerStyle={[styles.pad, { paddingTop: insets.top + space.md, paddingBottom: space.xxl * 2 }]}
      refreshControl={onRefresh ? <RefreshControl refreshing={false} onRefresh={onRefresh} tintColor={c.accent} /> : undefined}
    >
      {header}
      {children}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  pad: { paddingHorizontal: space.lg },
  header: { flexDirection: 'row', alignItems: 'center', gap: space.md, marginBottom: space.sm },
});
