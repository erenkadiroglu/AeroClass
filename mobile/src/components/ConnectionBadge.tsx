import { useRouter } from 'expo-router';
import { useEffect, useRef } from 'react';
import { Animated, Easing, Pressable, StyleSheet, View } from 'react-native';

import { freshness, type FreshTone } from '@/domain/freshness';
import type { ConnectionState, SourceMode } from '@/domain/types';
import { useNow } from '@/hooks/useNow';
import { useLive } from '@/store/live';
import { useSettings } from '@/store/settings';
import { useTheme } from '@/theme/ThemeProvider';

import { Icon } from './Icon';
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

/** Bağlantı ve veri tazeliği; dokununca Ayarlar'a gider. Canlıyken nokta nabız gibi atar. */
export function ConnectionBadge() {
  const c = useTheme();
  const router = useRouter();
  const state = useLive((s) => s.connection);
  const lastTs = useLive((s) => Math.max(s.stats.telemetry.lastTs, s.stats.occupancy.lastTs, s.stats.status.lastTs));
  const source = useSettings((s) => s.source);
  const now = useNow(1000);
  const pulse = useRef(new Animated.Value(0)).current;
  const f = freshness(state, source, lastTs, now);

  const TONE: Record<FreshTone, string> = {
    live: c.status.good,
    sim: c.accent,
    stale: c.status.warning,
    wait: c.status.warning,
    down: c.status.critical,
  };
  const color = TONE[f.tone];
  const sim = f.tone === 'sim';
  const animate = f.tone === 'live';

  useEffect(() => {
    if (!animate) return;
    const loop = Animated.loop(
      Animated.timing(pulse, { toValue: 1, duration: 1600, easing: Easing.out(Easing.quad), useNativeDriver: true }),
    );
    loop.start();
    return () => {
      loop.stop();
      pulse.setValue(0);
    };
  }, [animate, pulse]);

  // Canlıda yalnız saniye sayacı gösterilir ("3 sn"); bayatlayınca tam metin ("son veri 2 dk önce") öne çıkar.
  const detail = f.tone === 'live' ? f.detail?.replace('son veri ', '').replace(' önce', '') : f.tone === 'stale' ? f.detail : undefined;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Bağlantı: ${f.label}${f.detail ? `, ${f.detail}` : ''}. Ayarları aç`}
      onPress={() => router.navigate('/settings')}
      hitSlop={8}
      style={[
        styles.badge,
        sim ? { borderColor: c.accent, backgroundColor: c.surface } : { borderColor: c.line, backgroundColor: c.surface },
      ]}
    >
      {sim ? (
        <Icon name="flask-outline" size={15} color={c.accent} />
      ) : (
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
      )}
      <Txt variant="smallStrong" tone={sim ? 'accent' : 'text'}>
        {f.label}
      </Txt>
      {detail ? (
        <Txt variant="small" tone="dim" tabular>
          {detail}
        </Txt>
      ) : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
  },
  dotWrap: { width: 8, height: 8, alignItems: 'center', justifyContent: 'center' },
  dot: { width: 8, height: 8, borderRadius: 4 },
  ring: { position: 'absolute', width: 8, height: 8, borderRadius: 4 },
});
