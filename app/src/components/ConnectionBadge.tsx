import { useRouter } from 'expo-router';
import { useEffect, useRef } from 'react';
import { Animated, Easing, Pressable, StyleSheet, View } from 'react-native';

import type { ConnectionState, SourceMode } from '@/domain/types';
import { useLive } from '@/store/live';
import { useSettings } from '@/store/settings';
import { useTheme } from '@/theme/ThemeProvider';

import { Txt } from './Txt';

const LABEL: Record<ConnectionState, string> = {
  idle: 'Durduruldu',
  connecting: 'Bağlanıyor',
  online: 'Bağlı',
  reconnecting: 'Yeniden bağlanıyor',
  offline: 'Bağlantı yok',
  error: 'Bağlantı hatası',
};

export function connectionLabel(state: ConnectionState, source: SourceMode) {
  if (state === 'online') return source === 'simulation' ? 'Simülasyon' : 'Canlı';
  return LABEL[state];
}

/** Bağlantı durumu; dokununca Ayarlar'a gider. Canlıyken nokta nabız gibi atar. */
export function ConnectionBadge() {
  const c = useTheme();
  const router = useRouter();
  const state = useLive((s) => s.connection);
  const source = useSettings((s) => s.source);
  const pulse = useRef(new Animated.Value(0)).current;

  const color =
    state === 'online' ? (source === 'simulation' ? c.accent : c.status.good) : state === 'error' || state === 'offline' ? c.status.critical : c.status.warning;

  useEffect(() => {
    if (state !== 'online') return;
    const loop = Animated.loop(
      Animated.timing(pulse, { toValue: 1, duration: 1600, easing: Easing.out(Easing.quad), useNativeDriver: true }),
    );
    loop.start();
    return () => {
      loop.stop();
      pulse.setValue(0);
    };
  }, [state, pulse]);

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Bağlantı: ${connectionLabel(state, source)}. Ayarları aç`}
      onPress={() => router.navigate('/settings')}
      hitSlop={8}
      style={[styles.badge, { borderColor: c.line, backgroundColor: c.surface }]}
    >
      <View style={styles.dotWrap}>
        <Animated.View
          style={[
            styles.ring,
            {
              backgroundColor: color,
              opacity: pulse.interpolate({ inputRange: [0, 1], outputRange: [0.5, 0] }),
              transform: [{ scale: pulse.interpolate({ inputRange: [0, 1], outputRange: [1, 2.6] }) }],
            },
          ]}
        />
        <View style={[styles.dot, { backgroundColor: color }]} />
      </View>
      <Txt variant="smallStrong">{connectionLabel(state, source)}</Txt>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
  },
  dotWrap: { width: 8, height: 8, alignItems: 'center', justifyContent: 'center' },
  dot: { width: 8, height: 8, borderRadius: 4 },
  ring: { position: 'absolute', width: 8, height: 8, borderRadius: 4 },
});
