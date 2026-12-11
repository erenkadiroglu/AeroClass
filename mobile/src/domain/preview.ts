import type { OccupancyView } from './occupancy';
import type { ConnectionState, NodeStatus, PreviewInfo, SourceMode } from './types';

/**
 * Uygulamadaki canlı kamera görüntüsü.
 *
 * Görüntü buluta (broker'a) hiç gitmez: sınıftaki bilgisayardaki sayım servisi onu yalnızca yerel ağda sunar.
 * Uygulama adresi ve erişim anahtarını şifreli MQTT bağlantısından (`status/vision` → `preview`) öğrenir ve
 * görüntüyü bilgisayardan doğrudan alır. Bu yüzden telefon bilgisayarla aynı Wi-Fi ağında olmalıdır.
 */
export type PreviewAvailability =
  | { kind: 'ready'; viewUrl: string; host: string }
  | { kind: 'simulation' | 'no-broker' | 'service-offline' | 'paused' | 'unsupported'; reason: string };

export interface PreviewInput {
  source: SourceMode;
  connection: ConnectionState;
  vision?: NodeStatus;
  view: OccupancyView;
}

export function previewViewUrl(p: PreviewInfo): string {
  return `${p.url.replace(/\/+$/, '')}/view?token=${encodeURIComponent(p.token)}`;
}

/** `http://192.168.0.10:8090` → `192.168.0.10:8090` */
export function previewHost(p: PreviewInfo): string {
  return p.url.replace(/^https?:\/\//, '').replace(/\/+$/, '');
}

export function previewAvailability(i: PreviewInput): PreviewAvailability {
  if (i.source === 'simulation') {
    return { kind: 'simulation', reason: 'Simülasyon modunda gerçek kamera yok. Canlı görüntü için Ayarlar › Veri kaynağı › Canlı (MQTT).' };
  }
  if (i.connection !== 'online') {
    return { kind: 'no-broker', reason: 'Önce broker bağlantısı gerekli; görüntünün adresi bu bağlantıyla öğreniliyor.' };
  }
  const v = i.vision;
  if (!v?.online) {
    return { kind: 'service-offline', reason: 'Sayım servisi çalışmıyor. Sınıftaki bilgisayarda servisi başlatın.' };
  }
  if (v.paused || i.view.state === 'paused') {
    return { kind: 'paused', reason: 'Sayım duraklatıldığı için kamera görüntüsü de kapalı. Açmak için aşağıdaki anahtarı kullanın.' };
  }
  if (!v.preview) {
    return {
      kind: 'unsupported',
      reason:
        'Servis canlı görüntü adresi bildirmiyor. Bilgisayardaki sayım servisini güncelleyin ya da .env içinde PREVIEW_PORT=0 olmadığını kontrol edin.',
    };
  }
  return { kind: 'ready', viewUrl: previewViewUrl(v.preview), host: previewHost(v.preview) };
}

/** Görüntüye ulaşılamadığında kullanıcıya gösterilen açıklama. */
export function previewErrorText(host: string, status?: number): string {
  if (status === 403) return 'Erişim anahtarı geçersiz. Sayım servisi yeniden başlatılmış olabilir; birkaç saniye sonra tekrar deneyin.';
  if (status === 503) return 'Aynı anda çok fazla kişi izliyor (en fazla 3). Başka bir cihazda görüntüyü kapatıp tekrar deneyin.';
  return (
    `Görüntüye ulaşılamadı (${host}). Bu cihaz, sınıftaki bilgisayarla aynı Wi-Fi ağında olmalı; mobil veriyle ` +
    'görüntü açılmaz (gizlilik gereği yalnızca yerel ağ). Bilgisayarda Windows Güvenlik Duvarı Python\'a izin vermeli.'
  );
}
