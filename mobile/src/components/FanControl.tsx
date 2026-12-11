import * as Haptics from 'expo-haptics';
import { Platform, Pressable, StyleSheet, View } from 'react-native';

import type { FanState } from '@/domain/types';
import { sendFanCommand } from '@/services/runtime';
import { useTheme } from '@/theme/ThemeProvider';
import { radius, space } from '@/theme/tokens';
import { num } from '@/utils/format';

import { Icon } from './Icon';
import { Segmented } from './Segmented';
import { Txt } from './Txt';

const STEPS = [0, 25, 50, 75, 100];

/**
 * Havalandırma fanı (12 V, 4 pinli PWM). Otomatik modda ESP32 fan hızını CO₂'ye göre kendisi ayarlar;
 * elle modda seçilen hız MQTT komutuyla gönderilir.
 */
export function FanControl({ fan, disabled }: { fan?: FanState; disabled?: boolean }) {
  const c = useTheme();
  const mode = fan?.mode ?? 'auto';
  const tap = () => Platform.OS !== 'web' && void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);

  return (
    <View style={[styles.box, { backgroundColor: c.surface, borderColor: c.line }, disabled && { opacity: 0.5 }]} pointerEvents={disabled ? 'none' : 'auto'}>
      <View style={styles.head}>
        <Icon name="fan" size={22} color={c.textDim} />
        <View style={{ flex: 1 }}>
          <Txt variant="bodyStrong">Havalandırma fanı</Txt>
          <Txt variant="small" tone="dim" tabular>
            {fan ? `%${num(fan.duty)} güç · ${num(fan.rpm)} devir/dk` : 'Fan bilgisi bekleniyor'}
          </Txt>
        </View>
      </View>
      <Segmented
        accessibilityLabel="Fan modu"
        value={mode}
        options={[
          { value: 'auto', label: 'Otomatik' },
          { value: 'manual', label: 'Elle' },
        ]}
        onChange={(m) => sendFanCommand({ mode: m, duty: fan?.duty ?? 0 })}
      />
      {mode === 'manual' ? (
        <View style={styles.steps} accessibilityRole="radiogroup" accessibilityLabel="Fan gücü">
          {STEPS.map((s) => {
            const active = fan ? Math.abs(fan.duty - s) < 5 : false;
            return (
              <Pressable
                key={s}
                accessibilityRole="radio"
                accessibilityState={{ checked: active }}
                accessibilityLabel={s === 0 ? 'Kapalı' : `Yüzde ${s}`}
                onPress={() => {
                  tap();
                  sendFanCommand({ mode: 'manual', duty: s });
                }}
                style={[styles.step, { borderColor: active ? c.accent : c.line, backgroundColor: active ? c.accent : 'transparent' }]}
              >
                <Txt variant="smallStrong" color={active ? c.onAccent : c.text}>
                  {s === 0 ? 'Kapalı' : `%${s}`}
                </Txt>
              </Pressable>
            );
          })}
        </View>
      ) : (
        <Txt variant="small" tone="dim">
          Fan, hava kalitesi kötüleştikçe kendiliğinden hızlanır. 700 ppm'de başlar, 1.400 ppm'de tam güce çıkar.
        </Txt>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { borderRadius: radius.lg, borderWidth: StyleSheet.hairlineWidth, padding: space.lg, gap: space.md },
  head: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  steps: { flexDirection: 'row', gap: space.sm },
  step: { flex: 1, minHeight: 40, borderWidth: 1, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center' },
});
