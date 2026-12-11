import { createElement, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { previewErrorText } from '@/domain/preview';
import { useTheme } from '@/theme/ThemeProvider';
import { radius, space } from '@/theme/tokens';

import type { CameraPreviewProps } from './CameraPreview';
import { Icon } from './Icon';
import { Txt } from './Txt';

/** Web sürümü: tarayıcı MJPEG akışını doğrudan <img> ile gösterir (WebView gerekmez). */
export function CameraPreview({ viewUrl, host, passTouches }: CameraPreviewProps) {
  const c = useTheme();
  const [error, setError] = useState<string>();
  const streamUrl = viewUrl.replace('/view?', '/stream.mjpg?');

  return (
    <View style={[styles.frame, { borderColor: c.line }]}>
      {error ? (
        <View style={[styles.center, { backgroundColor: c.raised }]}>
          <Icon name="wifi-off" size={28} color={c.status.warning} />
          <Txt variant="small" style={{ textAlign: 'center' }}>
            {error}
          </Txt>
        </View>
      ) : (
        createElement('img', {
          src: streamUrl,
          alt: 'Sınıfın canlı kamera görüntüsü',
          draggable: false,
          style: { width: '100%', height: '100%', objectFit: 'contain', display: 'block', pointerEvents: passTouches ? 'none' : 'auto' },
          onError: () => setError(previewErrorText(host)),
        })
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  frame: { aspectRatio: 16 / 9, borderRadius: radius.md, overflow: 'hidden', backgroundColor: '#000', borderWidth: StyleSheet.hairlineWidth },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: space.sm, padding: space.lg },
});
