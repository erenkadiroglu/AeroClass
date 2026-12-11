import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';

import { space } from '@/theme/tokens';

import { Txt } from './Txt';

export function Section({
  title,
  hint,
  right,
  children,
}: {
  title: string;
  hint?: string;
  right?: ReactNode;
  children: ReactNode;
}) {
  return (
    <View style={styles.section}>
      <View style={styles.head}>
        <View style={{ flex: 1 }}>
          <Txt variant="heading">{title}</Txt>
          {hint ? (
            <Txt variant="small" tone="dim">
              {hint}
            </Txt>
          ) : null}
        </View>
        {right}
      </View>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  section: { marginTop: space.xl, gap: space.md },
  head: { flexDirection: 'row', alignItems: 'flex-end', gap: space.md },
});
