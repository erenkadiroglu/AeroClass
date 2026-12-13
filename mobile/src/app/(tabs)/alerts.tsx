import { useFocusEffect } from 'expo-router';
import { useCallback } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { AdviceList } from '@/components/AdviceList';
import { Icon } from '@/components/Icon';
import { Screen } from '@/components/Screen';
import { Section } from '@/components/Section';
import { StatusTag } from '@/components/StatusTag';
import { Txt } from '@/components/Txt';
import { useNow } from '@/hooks/useNow';
import { useLive } from '@/store/live';
import { useTheme } from '@/theme/ThemeProvider';
import { radius, space } from '@/theme/tokens';
import { ago, clock } from '@/utils/format';

export default function Alerts() {
  const c = useTheme();
  const now = useNow(5000);
  const alerts = useLive((s) => s.alerts);
  const advice = useLive((s) => s.evaluation?.advice ?? []);
  const markRead = useLive((s) => s.markAlertsRead);
  const clear = useLive((s) => s.clearAlerts);

  // Sekme açıldığında uyarılar okunmuş sayılır, rozet temizlenir.
  useFocusEffect(
    useCallback(() => {
      markRead();
      return markRead;
    }, [markRead]),
  );

  return (
    <Screen title="Uyarılar" subtitle="Anlık durum ve geçmiş bildirimler">
      <Section title="Şu anki durum" hint={`${advice.length} etkin geri bildirim`}>
        {advice.length ? <AdviceList items={advice} /> : <Txt tone="dim">Değerlendirme için veri bekleniyor.</Txt>}
      </Section>

      <Section
        title="Geçmiş"
        hint="Kötü ve kritik durumlar birkaç saniye sürerse kaydedilir; aynı uyarı 10 dakikada bir tekrarlanır"
        right={
          alerts.length ? (
            <Pressable onPress={clear} hitSlop={8} accessibilityRole="button" accessibilityLabel="Uyarı geçmişini temizle">
              <Txt variant="smallStrong" tone="accent">
                Temizle
              </Txt>
            </Pressable>
          ) : undefined
        }
      >
        {alerts.length === 0 ? (
          <View style={[styles.empty, { borderColor: c.line }]}>
            <Icon name="bell-off-outline" size={28} color={c.textFaint} />
            <Txt tone="dim" style={{ textAlign: 'center' }}>
              Kayıtlı uyarı yok. Ortam bir eşiği aştığında burada ve bildirim olarak görünecek.
            </Txt>
          </View>
        ) : (
          <View style={[styles.list, { borderColor: c.line, backgroundColor: c.surface }]}>
            {alerts.map((a, i) => (
              <View key={a.id} style={[styles.row, i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.line }]}>
                <Icon name={a.icon} size={20} color={c.status[a.severity]} />
                <View style={{ flex: 1, gap: 2 }}>
                  <View style={styles.titleRow}>
                    <Txt variant="bodyStrong" style={{ flex: 1 }}>
                      {a.title}
                    </Txt>
                    <StatusTag severity={a.severity} compact />
                  </View>
                  <Txt variant="small" tone="dim">
                    {a.detail}
                  </Txt>
                  <Txt variant="micro" tone="faint" tabular>
                    {clock(a.ts)} ({ago(a.ts, now)})
                  </Txt>
                </View>
              </View>
            ))}
          </View>
        )}
      </Section>
    </Screen>
  );
}

const styles = StyleSheet.create({
  empty: { alignItems: 'center', gap: space.sm, padding: space.xl, borderRadius: radius.lg, borderWidth: StyleSheet.hairlineWidth, borderStyle: 'dashed' },
  list: { borderRadius: radius.lg, borderWidth: StyleSheet.hairlineWidth, overflow: 'hidden' },
  row: { flexDirection: 'row', gap: space.md, padding: space.lg },
  titleRow: { flexDirection: 'row', alignItems: 'flex-start', gap: space.sm },
});
