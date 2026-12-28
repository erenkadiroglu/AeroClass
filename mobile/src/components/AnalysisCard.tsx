import { useRouter } from 'expo-router';
import { Pressable, StyleSheet, View } from 'react-native';

import { analysisHeadline, STATE_COLOR } from '@/domain/classAnalysis';
import { useClassAnalysis } from '@/hooks/useClassAnalysis';
import { useNow } from '@/hooks/useNow';
import { useLive } from '@/store/live';
import { useTheme } from '@/theme/ThemeProvider';
import { radius, space } from '@/theme/tokens';

import { Icon } from './Icon';
import { Txt } from './Txt';

const SHORT: Record<string, string> = {
  offline: 'Program kapalı',
  waiting: 'İlk özet bekleniyor',
  stale: 'Bir süredir özet gelmedi',
  'no-broker': 'Bağlantı bekleniyor',
  simulation: 'Simülasyonda yok',
};

/**
 * Ana sayfadaki kamera analizi satırı: sınıfın durumu tek satırda, dokununca ayrıntı ekranı. Analiz programı bu
 * broker'a hiç bağlanmadıysa (retained durum mesajı yoksa) gösterilmez.
 */
export function AnalysisCard() {
  const c = useTheme();
  const router = useRouter();
  const now = useNow(1000);
  const status = useLive((s) => s.analysisStatus);
  const view = useClassAnalysis(now);
  if (!status && !view.analysis) return null;

  const a = view.analysis;
  const h = a ? analysisHeadline(a) : undefined;
  const parts = a ? [h!.title, `${a.people} kişi`, a.fatigue !== undefined ? `yorgunluk %${Math.round(100 * a.fatigue)}` : undefined] : [SHORT[view.state]];
  const line = parts.filter(Boolean).join(' · ');

  return (
    <Pressable
      onPress={() => router.push('/camera-analysis')}
      accessibilityRole="button"
      accessibilityLabel={`Kamera analizi: ${line}`}
      accessibilityHint="Sınıfın durumunu, yüz ifadelerini ve yorgunluğu gösterir"
      style={({ pressed }) => [styles.card, { borderColor: c.line, backgroundColor: c.surface, opacity: pressed ? 0.75 : 1 }]}
    >
      <Icon name="face-recognition" size={22} color={a ? c.accent : c.textDim} />
      <View style={{ flex: 1, gap: 2 }}>
        <Txt variant="micro" tone="dim">
          Kamera analizi
        </Txt>
        <View style={styles.line}>
          {h?.state ? <View style={[styles.dot, { backgroundColor: STATE_COLOR[h.state] }]} /> : null}
          <Txt variant="smallStrong" tone={a ? undefined : 'dim'} numberOfLines={1} style={{ flexShrink: 1 }}>
            {line}
          </Txt>
        </View>
      </View>
      <Icon name="chevron-right" size={20} color={c.textFaint} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    marginTop: space.sm,
    paddingHorizontal: space.md,
    paddingVertical: space.sm + 2,
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
  },
  line: { flexDirection: 'row', alignItems: 'center', gap: space.xs + 2 },
  dot: { width: 8, height: 8, borderRadius: 4 },
});
