import mqtt from 'mqtt';

import { parseAnalysis, parseAnalysisStatus, type AnalysisStatus } from '@/domain/classAnalysis';
import { topics } from '@/domain/schema';
import type { SourceMode } from '@/domain/types';
import type { MqttConfig } from '@/services/datasource/types';
import { useLive } from '@/store/live';

/**
 * Sunum düzeni: ortam simülasyondan, insanlar Eren'in canlı kamera programından gelir. Uygulama simülasyondayken
 * broker'a hiç bağlanmaz; bu bağlantı yalnızca kamera analizinin iki konusunu dinler, hiçbir şey yayımlamaz.
 * Ayarlar'da adres ve kullanıcı adı yoksa bağlanılmaz.
 */
export function startCameraLink(source: SourceMode, cfg: MqttConfig): () => void {
  if (source !== 'simulation' || !cfg.url || !cfg.username) return () => {};
  const t = topics(cfg.prefix, cfg.roomId);
  // Programın durumu (canlı görüntünün adresi) yalnızca bağlanınca bir kez gelir. Yeni senaryo seçilince uygulama
  // durumu sıfırlanır; görüntü kaybolmasın diye son durum geri yazılır.
  let status: AnalysisStatus | undefined;
  const keep = useLive.subscribe((s) => {
    if (status && !s.analysisStatus) s.setAnalysisStatus(status);
  });
  try {
    const client = mqtt.connect(cfg.url, {
      clientId: `aeroclass-cam-${Math.random().toString(16).slice(2, 10)}`,
      username: cfg.username,
      password: cfg.password || undefined,
      protocolVersion: 4,
      clean: true,
      connectTimeout: 8000,
      reconnectPeriod: 5000,
    });
    client.on('connect', () => client.subscribe([t.analysis, t.analysisStatus], { qos: 0 }));
    // Kamera bağlantısı isteğe bağlıdır; kurulamazsa uygulama kamerasız çalışır.
    client.on('error', () => {});
    client.on('message', (topic, payload) => {
      const live = useLive.getState();
      if (topic === t.analysis) {
        const a = parseAnalysis(payload.toString());
        if (a) live.setAnalysis(a);
      } else {
        const s = parseAnalysisStatus(payload.toString());
        if (!s) return;
        status = s;
        live.setAnalysisStatus(s);
      }
    });
    return () => {
      keep();
      client.removeAllListeners();
      client.on('error', () => {});
      client.end(true);
    };
  } catch {
    keep();
    return () => {};
  }
}
