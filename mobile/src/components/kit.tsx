import * as Haptics from 'expo-haptics';
import type { ReactNode } from 'react';
import { Platform, Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import type { Severity } from '@/domain/types';
import { useTheme } from '@/theme/ThemeProvider';
import { radius, space } from '@/theme/tokens';

import { Icon } from './Icon';
import { Txt } from './Txt';

/**
 * Analiz ve Raporlar ekranlarının yapı taşları. Kartlar çizgisizdir (zeminden ton farkıyla ayrılır), renk yalnızca
 * anlam taşır (rozet, çubuk), birincil eylem mürekkep rengindedir.
 */

export function Card({ children, style, gap = space.md }: { children: ReactNode; style?: StyleProp<ViewStyle>; gap?: number }) {
  const c = useTheme();
  return (
    <View
      style={[
        styles.card,
        { backgroundColor: c.surface, gap },
        c.scheme === 'dark' && { borderWidth: StyleSheet.hairlineWidth, borderColor: c.line },
        style,
      ]}
    >
      {children}
    </View>
  );
}

/** Küçük, aralıklı büyük harf etiket */
export function Eyebrow({ children, color }: { children: string; color?: string }) {
  const c = useTheme();
  return (
    <Txt variant="eyebrow" color={color ?? c.textFaint}>
      {children.toLocaleUpperCase('tr-TR')}
    </Txt>
  );
}

/** Bölüm başlığı: büyük harf etiket ve sağda kısa bilgi */
export function SectionLabel({ title, right, first }: { title: string; right?: ReactNode; first?: boolean }) {
  return (
    <View style={[styles.sectionLabel, first && { marginTop: space.lg }]}>
      <Eyebrow>{title}</Eyebrow>
      {typeof right === 'string' ? (
        <Txt variant="small" tone="faint" tabular numberOfLines={1} style={{ flexShrink: 1, textAlign: 'right' }}>
          {right}
        </Txt>
      ) : (
        right
      )}
    </View>
  );
}

/** Yumuşak zeminli durum rozeti */
export function Badge({ label, severity, icon }: { label: string; severity?: Severity; icon?: string }) {
  const c = useTheme();
  const fg = severity ? c.statusInk[severity] : c.textDim;
  return (
    <View style={[styles.badge, { backgroundColor: severity ? c.statusSoft[severity] : c.muted }]}>
      {icon ? <Icon name={icon} size={13} color={fg} /> : null}
      <Txt variant="micro" color={fg} style={{ fontSize: 12 }}>
        {label}
      </Txt>
    </View>
  );
}

export function Chip({ label, active, onPress, count }: { label: string; active: boolean; onPress: () => void; count?: number }) {
  const c = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
      onPress={() => {
        if (Platform.OS !== 'web') void Haptics.selectionAsync();
        onPress();
      }}
      style={({ pressed }) => [styles.chip, { backgroundColor: active ? c.ink : c.muted, opacity: pressed ? 0.8 : 1 }]}
    >
      <Txt variant="smallStrong" color={active ? c.onInk : c.textDim}>
        {label}
      </Txt>
      {count !== undefined ? (
        <Txt variant="micro" color={active ? c.onInk : c.textFaint} style={{ opacity: active ? 0.7 : 1 }} tabular>
          {count}
        </Txt>
      ) : null}
    </Pressable>
  );
}

export function InkButton({
  label,
  icon,
  onPress,
  variant = 'primary',
  grow,
}: {
  label: string;
  icon?: string;
  onPress: () => void;
  variant?: 'primary' | 'secondary';
  grow?: boolean;
}) {
  const c = useTheme();
  const primary = variant === 'primary';
  const fg = primary ? c.onInk : c.text;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => [
        styles.btn,
        { backgroundColor: primary ? c.ink : c.muted, opacity: pressed ? 0.85 : 1 },
        grow && { flex: 1 },
      ]}
    >
      {icon ? <Icon name={icon} size={17} color={fg} /> : null}
      <Txt variant="bodyStrong" color={fg}>
        {label}
      </Txt>
    </Pressable>
  );
}

/** Rakam + birim + etiket (karne ve gece panelindeki istatistikler) */
export function Stat({ value, unit, label, color, labelColor }: { value: string; unit?: string; label: string; color?: string; labelColor?: string }) {
  const c = useTheme();
  return (
    <View style={{ flex: 1, minWidth: 0 }}>
      <View style={styles.statValue}>
        <Txt variant="value" color={color ?? c.text} tabular numberOfLines={1}>
          {value}
        </Txt>
        {unit ? (
          <Txt variant="small" color={labelColor ?? c.textFaint} style={{ marginBottom: 3 }}>
            {unit}
          </Txt>
        ) : null}
      </View>
      <Txt variant="small" color={labelColor ?? c.textDim} numberOfLines={2}>
        {label}
      </Txt>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: radius.xl, padding: space.lg + 2 },
  sectionLabel: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space.md,
    marginTop: space.xl + space.xs,
    marginBottom: space.sm + 2,
    paddingHorizontal: 2,
  },
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    alignSelf: 'flex-start',
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: radius.pill,
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    minHeight: 36,
    borderRadius: radius.pill,
  },
  btn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: space.sm,
    minHeight: 48,
    paddingHorizontal: space.lg + 2,
    borderRadius: radius.md + 4,
  },
  statValue: { flexDirection: 'row', alignItems: 'flex-end', gap: 4 },
});
