import { useIsFocused, useRouter } from 'expo-router';
import { Pressable, StyleSheet, View } from 'react-native';

import { previewAvailability } from '@/domain/preview';
import { useAppActive } from '@/hooks/useAppActive';
import { useOccupancy } from '@/hooks/useOccupancy';
import { useLive } from '@/store/live';
import { useSettings } from '@/store/settings';
import { useTheme } from '@/theme/ThemeProvider';
import { radius, space } from '@/theme/tokens';

import { CameraPreview } from './CameraPreview';
import { Icon } from './Icon';
import { Txt } from './Txt';

/**
 * Ana sayfada krokinin yanındaki kamera sayfası. Görüntü yalnızca bu sayfa ekrandayken, sekme açıkken ve
 * uygulama ön plandayken açılır; geri kaydırınca bağlantı kapanır (servis kimse izlemiyorsa görüntü üretmez).
 */
export function HomeCamera({ visible }: { visible: boolean }) {
  const c = useTheme();
  const router = useRouter();
  const focused = useIsFocused();
  const appActive = useAppActive();
  const source = useSettings((s) => s.source);
  const connection = useLive((s) => s.connection);
  const vision = useLive((s) => s.nodes.vision);
  const occ = useOccupancy();
  const preview = previewAvailability({
    source,
    connection,
    vision,
    view: occ,
  });
  const watching = preview.kind === 'ready' && visible && focused && appActive;

  const reason =
    preview.kind === 'paused'
      ? 'Sayım duraklatıldığı için kamera görüntüsü de kapalı. Kişi sayımı ekranından yeniden açabilirsiniz.'
      : preview.kind !== 'ready'
        ? preview.reason
        : '';

  return (
    <View style={[styles.card, { backgroundColor: c.surface, borderColor: c.line }]}>
      {preview.kind === 'ready' ? (
        watching ? (
          // Görüntüye dokunmak sayfa kaydırmayı engellemesin
          <CameraPreview viewUrl={preview.viewUrl} host={preview.host} passTouches allowFullscreen />
        ) : (
          <View style={styles.blank}>
            <Icon name="cctv" size={28} color="#888" />
          </View>
        )
      ) : (
        <View style={styles.note}>
          <Icon name={preview.kind === 'paused' ? 'pause-circle-outline' : 'cctv-off'} size={28} color={c.textDim} />
          <Txt variant="small" tone="dim" style={{ textAlign: 'center' }}>
            {reason}
          </Txt>
        </View>
      )}
      <Pressable
        onPress={() => router.push('/camera')}
        accessibilityRole="link"
        accessibilityLabel="Kişi sayımı ayrıntıları"
        style={({ pressed }) => [styles.bar, { opacity: pressed ? 0.7 : 1 }]}
      >
        <Txt variant="micro" tone="faint" style={{ flex: 1 }} numberOfLines={1}>
          {preview.kind === 'ready' ? `Yerel ağdan doğrudan · ${preview.host} · kaydedilmez` : 'Kamera ve kişi sayımı'}
        </Txt>
        <Txt variant="smallStrong" tone="accent">
          Ayrıntılar
        </Txt>
        <Icon name="chevron-right" size={18} color={c.accent} />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    flex: 1,
    justifyContent: 'center',
    gap: space.sm,
    padding: space.sm,
    borderRadius: radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
  },
  blank: {
    aspectRatio: 16 / 9,
    borderRadius: radius.md,
    backgroundColor: '#000',
    alignItems: 'center',
    justifyContent: 'center',
  },
  note: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: space.sm,
    paddingHorizontal: space.lg,
  },
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.xs,
    paddingHorizontal: space.xs,
    minHeight: 32,
  },
});
