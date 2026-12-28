import { Stack, useIsFocused, useRouter } from 'expo-router';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { AnalysisSummary } from '@/components/AnalysisSummary';
import { CameraPreview } from '@/components/CameraPreview';
import { Icon } from '@/components/Icon';
import { ScenarioStrip } from '@/components/RoomStateCard';
import { Txt } from '@/components/Txt';
import { analysisPreview } from '@/domain/classAnalysis';
import { topics } from '@/domain/schema';
import { useAppActive } from '@/hooks/useAppActive';
import { useClassAnalysis } from '@/hooks/useClassAnalysis';
import { useNow } from '@/hooks/useNow';
import { useLive } from '@/store/live';
import { useSettings } from '@/store/settings';
import { useTheme } from '@/theme/ThemeProvider';
import { radius, space } from '@/theme/tokens';
import { num } from '@/utils/format';

function Row({ label, value, first }: { label: string; value: string; first?: boolean }) {
  const c = useTheme();
  return (
    <View style={[styles.tr, !first && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.line }]}>
      <Txt variant="small" tone="dim">
        {label}
      </Txt>
      <Txt variant="smallStrong" tabular style={{ flexShrink: 1, textAlign: 'right' }}>
        {value}
      </Txt>
    </View>
  );
}

/**
 * Kamera analizi: Makine Öğrenmesi projesinin canlı programı. Kamera görüntüsü, sınıfın istatistikleri ve yüz
 * ifadeleri aynı ekranda, kaydırmadan görünür: üstte görüntü (her kişinin durumu çizili), altında bilgisayardaki
 * panelin sağ sütunuyla aynı bilgiler. Yan çevirince (tam ekran) görüntü ve sayılar yan yana durur.
 */
export default function CameraAnalysis() {
  const c = useTheme();
  const router = useRouter();
  const now = useNow(1000);
  const view = useClassAnalysis(now);
  const status = useLive((s) => s.analysisStatus);
  const connection = useLive((s) => s.connection);
  const source = useSettings((s) => s.source);
  const mqtt = useSettings((s) => s.mqtt);
  const appActive = useAppActive();
  // Görüntü yalnızca bu ekran öndeyken ve uygulama açıkken bağlanır; ekrandan çıkınca bağlantı kapanır.
  const focused = useIsFocused();
  const preview = analysisPreview({ source, connection, status });
  const a = view.analysis;

  return (
    <ScrollView style={{ backgroundColor: c.bg }} contentContainerStyle={styles.pad}>
      <Stack.Screen options={{ title: 'Kamera analizi' }} />

      {preview.kind === 'ready' && focused && appActive ? (
        <CameraPreview viewUrl={preview.viewUrl} host={preview.host} allowFullscreen liveSource="analysis" />
      ) : (
        <View style={[styles.placeholder, { backgroundColor: c.night }]}>
          <Icon name="cctv-off" size={28} color={c.nightDim} />
          <Txt variant="small" color={c.nightDim} style={{ textAlign: 'center' }}>
            {preview.kind === 'ready' ? 'Görüntü duraklatıldı.' : preview.reason}
          </Txt>
        </View>
      )}
      {preview.kind === 'ready' ? (
        <Txt variant="micro" tone="faint" style={styles.caption}>
          Yerel ağdan doğrudan · {preview.host} · kaydedilmez · yan çevirmek için sağ alttaki düğme
        </Txt>
      ) : null}

      <ScenarioStrip />

      <View style={{ marginTop: space.md }}>
        <AnalysisSummary view={view} now={now} />
      </View>

      <Txt variant="heading" style={styles.h}>
        Ölçüm ayrıntıları
      </Txt>
      <View style={[styles.table, { borderColor: c.line, backgroundColor: c.surface }]}>
        <Row first label="Kişi bulma" value={status?.models?.people ?? '—'} />
        <Row label="İfade modeli" value={status?.models?.expression ?? '—'} />
        <Row label="İşlem hızı" value={a?.fps !== undefined ? `${num(a.fps, 0)} kare/sn` : '—'} />
        <Row label="Konu" value={topics(mqtt.prefix, mqtt.roomId).analysis} />
      </View>
      <Txt variant="small" tone="dim" style={{ marginTop: space.md }}>
        Sınıftaki bilgisayarda makine öğrenmesi modelleri kamerayı izler: kişileri bulur (YOLO), yüz ifadesini (CNN, transfer
        öğrenme), yorgunluğu ve dikkat durumunu tahmin eder.
      </Txt>
      {view.state === 'no-broker' ? (
        <Pressable onPress={() => router.navigate('/settings')} accessibilityRole="link" style={[styles.link, { borderColor: c.line }]}>
          <Icon name="lan-connect" size={20} color={c.accent} />
          <Txt variant="bodyStrong" style={{ flex: 1 }}>
            Bağlantı ayarları
          </Txt>
          <Icon name="chevron-right" size={20} color={c.textFaint} />
        </Pressable>
      ) : null}

      {/* Gizlilik */}
      <View style={[styles.privacy, { borderColor: c.line }]}>
        <Icon name="shield-lock-outline" size={22} color={c.accent} />
        <View style={{ flex: 1, gap: 4 }}>
          <Txt variant="smallStrong">Gizlilik</Txt>
          <Txt variant="small" tone="dim">
            Görüntü ve yüzler hiçbir yere kaydedilmez, buluta gönderilmez. İnternete yalnızca sınıfın özeti çıkar (kaç kişi,
            durumların ve ifadelerin oranı); kimin hangi durumda olduğu gönderilmez. Canlı görüntü yalnızca yerel ağda, erişim
            anahtarıyla ve bu ekran açıkken gösterilir.
          </Txt>
        </View>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  pad: { padding: space.md, paddingBottom: space.xxl * 2 },
  placeholder: { aspectRatio: 16 / 9, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center', gap: space.sm, padding: space.lg },
  caption: { marginTop: space.xs + 2 },
  h: { marginTop: space.xl, marginBottom: space.sm },
  table: { borderRadius: radius.md, borderWidth: StyleSheet.hairlineWidth, overflow: 'hidden' },
  tr: { flexDirection: 'row', justifyContent: 'space-between', gap: space.md, paddingHorizontal: space.md, paddingVertical: space.sm },
  link: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingHorizontal: space.md, minHeight: 48, borderRadius: radius.md, borderWidth: StyleSheet.hairlineWidth, marginTop: space.lg },
  privacy: { flexDirection: 'row', gap: space.md, marginTop: space.xl, padding: space.lg, borderRadius: radius.lg, borderWidth: StyleSheet.hairlineWidth },
});
