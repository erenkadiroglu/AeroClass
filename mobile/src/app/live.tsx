import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Animated, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AnalysisSummary } from '@/components/AnalysisSummary';
import { CameraPreview } from '@/components/CameraPreview';
import { FullscreenButton } from '@/components/FullscreenButton';
import { Icon } from '@/components/Icon';
import { Txt } from '@/components/Txt';
import { analysisPreview } from '@/domain/classAnalysis';
import { previewAvailability } from '@/domain/preview';
import { useAppActive } from '@/hooks/useAppActive';
import { useClassAnalysis } from '@/hooks/useClassAnalysis';
import { useNow } from '@/hooks/useNow';
import { useOccupancy } from '@/hooks/useOccupancy';
import { useLive } from '@/store/live';
import { useSettings } from '@/store/settings';
import { useTheme } from '@/theme/ThemeProvider';
import { space } from '@/theme/tokens';
import { num } from '@/utils/format';

const HIDE_AFTER_MS = 3000;

/**
 * Yatay tam ekran canlı görüntü (YouTube'daki gibi). Ekran yataya kilitlenir, durum ve gezinme çubukları gizlenir;
 * dokununca denetimler görünür ve 3 sn sonra kaybolur. Çıkınca uygulama yeniden dikey olur.
 * Görüntü yalnızca yerel ağdan gelir, kaydedilmez.
 */
export default function Live() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const appActive = useAppActive();
  const source = useSettings((s) => s.source);
  const connection = useLive((s) => s.connection);
  const vision = useLive((s) => s.nodes.vision);
  const occ = useOccupancy();
  // `?src=analysis`: kamera analizi programının görüntüsü (her kişinin durumu ve ifadesi çizili)
  const analysis = useLocalSearchParams<{ src?: string }>().src === 'analysis';
  const analysisStatus = useLive((s) => s.analysisStatus);
  const preview = analysis ? analysisPreview({ source, connection, status: analysisStatus }) : previewAvailability({ source, connection, vision, view: occ });
  const c = useTheme();
  const now = useNow(1000);
  const analysisView = useClassAnalysis(now);

  const [controls, setControls] = useState(true);
  const fade = useRef(new Animated.Value(1)).current;
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  useEffect(() => {
    Animated.timing(fade, { toValue: controls ? 1 : 0, duration: 200, useNativeDriver: true }).start();
    clearTimeout(timer.current);
    if (controls) timer.current = setTimeout(() => setControls(false), HIDE_AFTER_MS);
    return () => clearTimeout(timer.current);
  }, [controls, fade]);

  const close = () => (router.canGoBack() ? router.back() : router.replace('/'));
  const people = analysis ? undefined : occ.state === 'live' ? occ.people : undefined;

  return (
    <View style={[styles.root, analysis && styles.split]}>
      <Stack.Screen options={{ headerShown: false }} />
      <View style={styles.stage}>
        {preview.kind === 'ready' && appActive ? (
          <CameraPreview viewUrl={preview.viewUrl} host={preview.host} passTouches fill />
        ) : (
          <View style={styles.center}>
            <Icon name="cctv-off" size={36} color="#aaa" />
            <Txt variant="small" color="#ddd" style={{ textAlign: 'center', maxWidth: 420 }}>
              {preview.kind === 'ready' ? 'Uygulama arka planda; görüntü durduruldu.' : preview.kind === 'paused' ? 'Sayım duraklatıldı; kamera görüntüsü kapalı.' : preview.reason}
            </Txt>
          </View>
        )}

        {/* Görüntünün tamamı dokunma alanı: denetimleri gösterir/gizler */}
        <Pressable
          style={StyleSheet.absoluteFill}
          onPress={() => setControls((v) => !v)}
          accessibilityRole="button"
          accessibilityLabel={controls ? 'Denetimleri gizle' : 'Denetimleri göster'}
        />

        <Animated.View
          pointerEvents={controls ? 'box-none' : 'none'}
          style={[StyleSheet.absoluteFill, { opacity: fade }]}
        >
          <View style={[styles.top, { paddingLeft: Math.max(insets.left, 16), paddingRight: Math.max(insets.right, 16) }]}>
            <Pressable onPress={close} accessibilityRole="button" accessibilityLabel="Kapat" hitSlop={10} style={styles.iconBtn}>
              <Icon name="arrow-left" size={22} color="#fff" />
            </Pressable>
            <View style={{ flex: 1 }}>
              <Txt variant="bodyStrong" color="#fff">
                {analysis ? 'Kamera analizi' : 'Canlı görüntü'}
              </Txt>
              <Txt variant="micro" color="#ccc">
                {preview.kind === 'ready' ? `Yerel ağdan doğrudan · ${preview.host} · kaydedilmez` : 'Kamera'}
              </Txt>
            </View>
            {people !== undefined ? (
              <View style={styles.badge}>
                <Icon name="account-group" size={16} color="#fff" />
                <Txt variant="smallStrong" color="#fff" tabular>
                  {num(people)} kişi
                </Txt>
              </View>
            ) : null}
          </View>
          <View style={[styles.bottom, { right: Math.max(insets.right, 8) }]}>
            <FullscreenButton onPress={close} exit />
          </View>
        </Animated.View>
      </View>
      {/* Kamera analizi: görüntünün yanında sınıfın durumu, istatistikler ve ifadeler (aynı anda) */}
      {analysis ? (
        <ScrollView
          style={[styles.side, { backgroundColor: c.night, paddingRight: insets.right }]}
          contentContainerStyle={{ padding: space.md, paddingTop: space.md + insets.top }}
        >
          <AnalysisSummary view={analysisView} now={now} onDark side />
        </ScrollView>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#000' },
  split: { flexDirection: 'row' },
  stage: { flex: 1 },
  side: { width: '44%', flexGrow: 0 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12, padding: 24 },
  top: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingTop: 12,
    paddingBottom: 24,
    backgroundColor: 'rgba(0,0,0,0.35)',
  },
  iconBtn: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  badge: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10, paddingVertical: 5, borderRadius: 999, backgroundColor: 'rgba(0,0,0,0.45)' },
  bottom: { position: 'absolute', bottom: 8, width: 52, height: 52 },
});
