import { createElement, useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { previewErrorText } from '@/domain/preview';
import { useTheme } from '@/theme/ThemeProvider';
import { radius, space } from '@/theme/tokens';

import type { CameraPreviewProps } from './CameraPreview';
import { FullscreenButton } from './FullscreenButton';
import { Icon } from './Icon';
import { Txt } from './Txt';

/**
 * Web sürümü: tarayıcı MJPEG akışını doğrudan <img> ile gösterir (WebView gerekmez). Tam ekran düğmesi
 * tarayıcının Fullscreen API'sini kullanır; Esc ya da düğmeyle çıkılır.
 */
export function CameraPreview({ viewUrl, host, passTouches, allowFullscreen, fill }: CameraPreviewProps) {
  const c = useTheme();
  const [error, setError] = useState<string>();
  const [isFull, setIsFull] = useState(false);
  const frame = useRef<unknown>(null);
  const streamUrl = viewUrl.replace('/view?', '/stream.mjpg?');

  useEffect(() => {
    const onChange = () => setIsFull(document.fullscreenElement === (frame.current as unknown as Element));
    document.addEventListener('fullscreenchange', onChange);
    return () => document.removeEventListener('fullscreenchange', onChange);
  }, []);

  const toggle = () => {
    const el = frame.current as unknown as HTMLElement | null;
    if (!el) return;
    if (document.fullscreenElement) void document.exitFullscreen();
    else void el.requestFullscreen?.().catch(() => undefined);
  };

  return (
    <View ref={frame as never} style={fill || isFull ? styles.fill : [styles.frame, { borderColor: c.line }]}>
      {error ? (
        <View style={[styles.center, { backgroundColor: c.raised }]}>
          <Icon name="wifi-off" size={28} color={c.status.warning} />
          <Txt variant="small" style={{ textAlign: 'center' }}>
            {error}
          </Txt>
        </View>
      ) : (
        <>
          {createElement('img', {
            src: streamUrl,
            alt: 'Sınıfın canlı kamera görüntüsü',
            draggable: false,
            onDoubleClick: allowFullscreen ? toggle : undefined,
            style: { width: '100%', height: '100%', objectFit: 'contain', display: 'block', pointerEvents: passTouches && !allowFullscreen ? 'none' : 'auto' },
            onError: () => setError(previewErrorText(host)),
          })}
          {allowFullscreen ? <FullscreenButton onPress={toggle} exit={isFull} /> : null}
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  frame: { aspectRatio: 16 / 9, borderRadius: radius.md, overflow: 'hidden', backgroundColor: '#000', borderWidth: StyleSheet.hairlineWidth },
  fill: { flex: 1, backgroundColor: '#000' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: space.sm, padding: space.lg },
});
