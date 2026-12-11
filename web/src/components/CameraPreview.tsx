import { useState } from 'react';

import { previewErrorText } from '@/domain/preview';

import { usePageVisible } from '~/hooks/usePageVisible';

import { Icon } from './Icon';

/**
 * Sınıftaki bilgisayarın yerel ağda sunduğu canlı görüntü (MJPEG). Görüntü buluta hiç gitmez: tarayıcı onu
 * doğrudan bilgisayardan alır. Sekme arka plana geçince akış kesilir, geri gelince yeniden bağlanır.
 */
export function CameraPreview({ viewUrl, host }: { viewUrl: string; host: string }) {
  const visible = usePageVisible();
  const [error, setError] = useState<string>();
  const [attempt, setAttempt] = useState(0);
  const streamUrl = viewUrl.replace('/view?', '/stream.mjpg?');
  // https sayfası http adresindeki görüntüyü yükleyemez (karışık içerik); yerel ağdaki servis https sunmaz.
  const mixed = location.protocol === 'https:' && viewUrl.startsWith('http:');

  if (mixed) {
    return (
      <div className="preview-frame center">
        <Icon name="shield-lock-outline" size={28} color="var(--warning)" />
        <p className="t-small" style={{ margin: 0, maxWidth: 440 }}>
          Panel https ile açıldığı için tarayıcı, yerel ağdaki (http) görüntüyü güvenlik gereği engelliyor. Görüntüyü yeni sekmede açın ya da
          paneli sınıftaki ağda http ile çalıştırın.
        </p>
        <a className="btn small" href={viewUrl} target="_blank" rel="noopener noreferrer">
          <Icon name="open-in-new" size={16} /> Yeni sekmede aç
        </a>
      </div>
    );
  }

  if (error) {
    return (
      <div className="preview-frame center">
        <Icon name="wifi-off" size={28} color="var(--warning)" />
        <p className="t-small" style={{ margin: 0, maxWidth: 440 }}>
          {error}
        </p>
        <button
          className="btn small"
          onClick={() => {
            setError(undefined);
            setAttempt((a) => a + 1);
          }}
        >
          Tekrar dene
        </button>
      </div>
    );
  }

  return (
    <div className="preview-frame">
      <span className="preview-wait t-small">
        <Icon name="progress-clock" size={18} /> Görüntü bekleniyor…
      </span>
      {visible ? (
        <img
          key={attempt}
          src={`${streamUrl}&r=${attempt}`}
          alt="Sınıfın canlı kamera görüntüsü"
          draggable={false}
          // Bilgisayardaki görüntüye uygulama (Referer) bilgisi gönderilmez.
          referrerPolicy="no-referrer"
          onError={() => setError(previewErrorText(host))}
        />
      ) : null}
    </div>
  );
}
