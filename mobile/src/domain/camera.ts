import type { OccupancyView } from './occupancy';
import type { ConnectionState, NodeStatus, SourceMode } from './types';

/**
 * Kamera ile kişi sayımının uçtan uca teşhisi: telefon → broker → sayım servisi → kamera → veri.
 * Zincir soldan sağa okunur; ilk kırık halka sorunun kaynağıdır ve kullanıcıya ne yapacağı söylenir.
 */
export type CheckState = 'ok' | 'wait' | 'fail' | 'off';

export interface CameraCheck {
  id: 'broker' | 'service' | 'camera' | 'data';
  title: string;
  state: CheckState;
  detail: string;
}

export interface CameraCheckInput {
  source: SourceMode;
  connection: ConnectionState;
  brokerHost: string;
  vision?: NodeStatus;
  view: OccupancyView;
  /** Son kişi sayısı mesajının yaşı (sn); hiç gelmediyse tanımsız */
  lastAgeS?: number;
}

export function cameraChecks(i: CameraCheckInput): CameraCheck[] {
  const sim = i.source === 'simulation';
  const broker: CameraCheck =
    i.connection === 'online'
      ? { id: 'broker', title: 'Broker bağlantısı', state: 'ok', detail: sim ? 'Simülasyon (cihaz içi)' : i.brokerHost }
      : i.connection === 'connecting' || i.connection === 'reconnecting'
        ? { id: 'broker', title: 'Broker bağlantısı', state: 'wait', detail: `${i.brokerHost} adresine bağlanılıyor…` }
        : {
            id: 'broker',
            title: 'Broker bağlantısı',
            state: 'fail',
            detail:
              'Broker\'a bağlanılamadı. Ayarlar › MQTT broker adresini kontrol edin; yerel broker kullanıyorsanız bu cihaz ve sınıftaki bilgisayar aynı ağda olmalı.',
          };

  const brokerOk = broker.state === 'ok';
  const v = i.vision;
  const service: CameraCheck = !brokerOk
    ? { id: 'service', title: 'Sayım servisi', state: 'off', detail: 'Önce broker bağlantısı gerekli.' }
    : !v
      ? {
          id: 'service',
          title: 'Sayım servisi',
          state: 'wait',
          detail: 'Servisten henüz haber yok. Bilgisayarda sayım servisini MQTT açık olarak başlatın (--no-mqtt olmadan).',
        }
      : v.online
        ? { id: 'service', title: 'Sayım servisi', state: 'ok', detail: v.fw ? `Çalışıyor · ${v.fw}` : 'Çalışıyor' }
        : {
            id: 'service',
            title: 'Sayım servisi',
            state: 'fail',
            detail: 'Servis kapandı veya bilgisayar ağdan düştü. Bilgisayarda servisi yeniden başlatın.',
          };

  const serviceOk = service.state === 'ok';
  const camera: CameraCheck = !serviceOk
    ? { id: 'camera', title: 'Kamera görüntüsü', state: 'off', detail: 'Önce sayım servisi gerekli.' }
    : v?.camera === 'no_signal'
      ? {
          id: 'camera',
          title: 'Kamera görüntüsü',
          state: 'fail',
          detail: "Görüntü gelmiyor. Kameranın fişini ve Wi-Fi'ını, Tapo uygulamasında Gizlilik Modu'nun kapalı olduğunu kontrol edin.",
        }
      : v?.camera === 'connecting'
        ? { id: 'camera', title: 'Kamera görüntüsü', state: 'wait', detail: 'Servis kameraya bağlanıyor…' }
        : {
            id: 'camera',
            title: 'Kamera görüntüsü',
            state: 'ok',
            // Eski servis sürümleri kamera durumunu bildirmez; o zaman sayı gelmesi görüntünün geldiğini gösterir.
            detail: v?.camera === 'ok' ? 'Görüntü geliyor' : 'Servis kamera durumunu bildirmiyor (eski sürüm)',
          };

  const age = i.lastAgeS !== undefined ? `son sayı ${i.lastAgeS < 3 ? 'şimdi' : `${Math.round(i.lastAgeS)} sn önce`}` : '';
  const data: CameraCheck =
    camera.state !== 'ok'
      ? { id: 'data', title: 'Kişi sayısı verisi', state: 'off', detail: 'Önce kamera görüntüsü gerekli.' }
      : i.view.state === 'live'
        ? { id: 'data', title: 'Kişi sayısı verisi', state: 'ok', detail: `Geliyor · ${age}` }
        : i.view.state === 'paused'
          ? { id: 'data', title: 'Kişi sayısı verisi', state: 'off', detail: 'Sayım sizin isteğinizle duraklatıldı.' }
          : i.view.state === 'stale'
            ? {
                id: 'data',
                title: 'Kişi sayısı verisi',
                state: 'fail',
                detail: `Servis açık ama sayı gelmiyor (${age}). Bilgisayarın uyku moduna geçmediğinden emin olun.`,
              }
            : { id: 'data', title: 'Kişi sayısı verisi', state: 'wait', detail: 'İlk sayı bekleniyor (birkaç saniye sürer).' };

  return [broker, service, camera, data];
}

/** `ws://192.168.0.20:9001/mqtt` → `192.168.0.20:9001` */
export function hostOf(url: string): string {
  const m = /^\w+:\/\/([^/:]+)(?::(\d+))?/.exec(url);
  return m ? `${m[1]}${m[2] ? `:${m[2]}` : ''}` : url;
}
