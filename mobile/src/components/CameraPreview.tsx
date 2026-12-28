import { useRouter } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';
import { WebView } from 'react-native-webview';

import { previewErrorText } from '@/domain/preview';
import { useTheme } from '@/theme/ThemeProvider';
import { radius, space } from '@/theme/tokens';

import { FullscreenButton } from './FullscreenButton';
import { Icon } from './Icon';
import { Txt } from './Txt';

export interface CameraPreviewProps {
  /** Servisin `/view?token=…` sayfası (yalnızca yerel ağ) */
  viewUrl: string;
  host: string;
  /** Görüntü dokunuşları almaz; üstteki kaydırılabilir sayfa görüntünün üstünden de kaydırılabilsin diye */
  passTouches?: boolean;
  /** Sağ altta tam ekran düğmesi (telefonda yatay tam ekran sayfası, tarayıcıda Fullscreen API) */
  allowFullscreen?: boolean;
  /** Çerçevesiz, bulunduğu alanı dolduran görünüm (tam ekran sayfası için) */
  fill?: boolean;
  /** Tam ekranda hangi görüntü açılır: kişi sayım servisi (varsayılan) ya da kamera analizi programı */
  liveSource?: 'analysis';
}

/**
 * Sayım servisinin yerel ağdaki canlı görüntüsü (MJPEG, kişi kutularıyla). Görüntü buluta gitmez.
 * Ekran kapanınca bağlantı da kapanır; servis kimse izlemiyorken görüntü üretmez.
 */
export function CameraPreview({ viewUrl, host, passTouches, allowFullscreen, fill, liveSource }: CameraPreviewProps) {
  const c = useTheme();
  const router = useRouter();
  const [attempt, setAttempt] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string>();
  const origin = viewUrl.slice(0, viewUrl.indexOf('/view'));

  const retry = () => {
    setError(undefined);
    setLoading(true);
    setAttempt((n) => n + 1);
  };

  return (
    <View style={fill ? styles.fill : [styles.frame, { borderColor: c.line }]}>
      {error ? (
        <View style={[styles.center, { backgroundColor: c.raised }]}>
          <Icon name="wifi-off" size={28} color={c.status.warning} />
          <Txt variant="small" style={{ textAlign: 'center' }}>
            {error}
          </Txt>
          <Pressable
            onPress={retry}
            accessibilityRole="button"
            style={({ pressed }) => [styles.retry, { borderColor: c.accent, opacity: pressed ? 0.7 : 1 }]}
          >
            <Icon name="refresh" size={18} color={c.accent} />
            <Txt variant="smallStrong" tone="accent">
              Tekrar dene
            </Txt>
          </Pressable>
        </View>
      ) : (
        <>
          <View style={styles.web} pointerEvents={passTouches ? 'none' : 'auto'}>
            <WebView
              key={attempt}
              source={{ uri: viewUrl }}
              style={styles.web}
              containerStyle={{ backgroundColor: '#000' }}
              originWhitelist={['http://*', 'https://*']}
              // Sayfa dışına (başka bir siteye) gidilmez; yalnızca servisin kendi adresi açılır.
              onShouldStartLoadWithRequest={(r) => r.url.startsWith(origin)}
              setSupportMultipleWindows={false}
              scrollEnabled={false}
              bounces={false}
              overScrollMode="never"
              cacheEnabled={false}
              incognito
              mixedContentMode="never"
              onLoadEnd={() => setLoading(false)}
              onError={() => setError(previewErrorText(host))}
              onHttpError={(e) => setError(previewErrorText(host, e.nativeEvent.statusCode))}
              accessibilityLabel="Sınıfın canlı kamera görüntüsü"
            />
          </View>
          {loading ? (
            <View style={[StyleSheet.absoluteFill, styles.center]} pointerEvents="none">
              <ActivityIndicator color="#fff" />
              <Txt variant="small" color="#ddd">
                {host} bağlanılıyor…
              </Txt>
            </View>
          ) : null}
          {allowFullscreen && !loading ? <FullscreenButton onPress={() => router.push(liveSource ? { pathname: '/live', params: { src: liveSource } } : '/live')} /> : null}
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  frame: { aspectRatio: 16 / 9, borderRadius: radius.md, overflow: 'hidden', backgroundColor: '#000', borderWidth: StyleSheet.hairlineWidth },
  fill: { flex: 1, backgroundColor: '#000' },
  web: { flex: 1, backgroundColor: '#000' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: space.sm, padding: space.lg },
  retry: { flexDirection: 'row', alignItems: 'center', gap: space.xs, paddingHorizontal: space.md, minHeight: 40, borderRadius: radius.md, borderWidth: 1 },
});
