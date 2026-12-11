import type { ReactNode } from 'react';
import { Text, type StyleProp, type TextStyle } from 'react-native';

import { useTheme } from '@/theme/ThemeProvider';
import { type } from '@/theme/tokens';

type Variant = keyof typeof type;
type Tone = 'text' | 'dim' | 'faint' | 'accent';

export function Txt({
  children,
  variant = 'body',
  tone = 'text',
  color,
  style,
  numberOfLines,
  tabular,
}: {
  children: ReactNode;
  variant?: Variant;
  tone?: Tone;
  color?: string;
  style?: StyleProp<TextStyle>;
  numberOfLines?: number;
  tabular?: boolean;
}) {
  const c = useTheme();
  const toneColor = tone === 'dim' ? c.textDim : tone === 'faint' ? c.textFaint : tone === 'accent' ? c.accent : c.text;
  return (
    <Text
      numberOfLines={numberOfLines}
      style={[type[variant], { color: color ?? toneColor }, tabular && { fontVariant: ['tabular-nums'] }, style]}
    >
      {children}
    </Text>
  );
}
