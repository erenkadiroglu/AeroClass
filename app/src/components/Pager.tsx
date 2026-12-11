import * as Haptics from 'expo-haptics';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import {
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  Platform,
  Pressable,
  ScrollView,
  type ScrollViewInstance,
  StyleSheet,
  View,
} from 'react-native';

import { useTheme } from '@/theme/ThemeProvider';
import { radius, space } from '@/theme/tokens';

import { Icon } from './Icon';
import { Txt } from './Txt';

export interface PagerPage {
  key: string;
  label: string;
  icon: string;
  /** `active`: sayfa şu an ekranda. Ağır içerik (ör. canlı görüntü) yalnızca o zaman açılır. */
  render: (active: boolean) => ReactNode;
}

/**
 * Yana kaydırılan sayfalar ve altında sayfa sekmeleri. Kaydırmayı bilmeyen ya da ekran okuyucu kullanan
 * kişi sekmelere dokunarak da geçebilir. Sayfalar aynı yükseklikte çizilir (en uzun sayfa belirler).
 */
export function Pager({ pages, page, onPageChange }: { pages: PagerPage[]; page: number; onPageChange: (i: number) => void }) {
  const c = useTheme();
  const ref = useRef<ScrollViewInstance>(null);
  const [w, setW] = useState(0);
  // En uzun sayfanın yüksekliği: kısa sayfalar da bu yüksekliğe uzatılır (altında boşluk kalmasın).
  const [h, setH] = useState(0);
  // Sekmeye dokununca kaydırma animasyonu sürerken ara konumlar sayfayı geri değiştirmesin.
  const target = useRef<number | null>(null);

  // Genişlik değişince (ekran döndürme) aynı sayfada kal.
  useEffect(() => {
    if (w) ref.current?.scrollTo({ x: page * w, animated: false });
  }, [w]);

  const onScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    if (!w) return;
    const x = e.nativeEvent.contentOffset.x;
    if (target.current !== null) {
      if (Math.abs(x - target.current * w) < 2) target.current = null;
      return;
    }
    const i = Math.max(0, Math.min(pages.length - 1, Math.round(x / w)));
    if (i !== page) onPageChange(i);
  };

  const go = (i: number) => {
    if (i === page) return;
    if (Platform.OS !== 'web') void Haptics.selectionAsync();
    target.current = i;
    ref.current?.scrollTo({ x: i * w, animated: true });
    onPageChange(i);
  };

  return (
    <View>
      <View
        onLayout={(e) => {
          const nw = Math.round(e.nativeEvent.layout.width);
          if (nw !== w) {
            setW(nw);
            setH(0);
          }
        }}
      >
        {w > 0 ? (
          <ScrollView
            ref={ref}
            horizontal
            pagingEnabled
            nestedScrollEnabled
            showsHorizontalScrollIndicator={false}
            decelerationRate="fast"
            scrollEventThrottle={32}
            onScroll={onScroll}
            onScrollBeginDrag={() => {
              target.current = null;
            }}
          >
            {pages.map((p, i) => (
              <View
                key={p.key}
                style={{ width: w, minHeight: h || undefined }}
                onLayout={(e) => {
                  const ph = Math.round(e.nativeEvent.layout.height);
                  setH((old) => Math.max(old, ph));
                }}
                accessibilityElementsHidden={i !== page}
                importantForAccessibility={i === page ? 'auto' : 'no-hide-descendants'}
              >
                {p.render(i === page)}
              </View>
            ))}
          </ScrollView>
        ) : null}
      </View>
      <View style={styles.tabs} accessibilityRole="tablist">
        {pages.map((p, i) => {
          const on = i === page;
          return (
            <Pressable
              key={p.key}
              onPress={() => go(i)}
              hitSlop={6}
              accessibilityRole="tab"
              accessibilityState={{ selected: on }}
              accessibilityLabel={p.label}
              style={[
                styles.tab,
                {
                  backgroundColor: on ? c.raised : 'transparent',
                  borderColor: on ? c.line : 'transparent',
                },
              ]}
            >
              <Icon name={p.icon} size={16} color={on ? c.accent : c.textFaint} />
              <Txt variant="smallStrong" color={on ? c.text : c.textFaint}>
                {p.label}
              </Txt>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  tabs: {
    flexDirection: 'row',
    justifyContent: 'center',
    gap: space.sm,
    marginTop: space.sm,
  },
  tab: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.xs,
    paddingHorizontal: space.md,
    minHeight: 32,
    borderRadius: radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
  },
});
