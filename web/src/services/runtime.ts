import { createPipeline } from '@/services/pipeline';

import { WebMqttDataSource } from '~/services/mqttSource';
import { useSettings } from '~/store/settings';

/**
 * Web panelinin veri hattı. Ayrıştırma, değerlendirme, uyarı ve cihaz zaman aşımı kuralları mobil
 * uygulamayla ortak `mobile/src/services/pipeline.ts` içindedir; burada yalnızca tarayıcıya özgü
 * parçalar verilir: localStorage ve tarayıcı bildirimi.
 */

const MINUTELY_KEY = 'aeroclass.web.minutely.v1';

function notify(title: string, body: string) {
  if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
  try {
    new Notification(title, { body, icon: '/favicon.png', tag: title });
  } catch {
    // Bazı tarayıcılar sekme arka plandayken bildirime izin vermez.
  }
}

export async function requestNotificationPermission(): Promise<boolean> {
  if (typeof Notification === 'undefined') return false;
  if (Notification.permission === 'granted') return true;
  if (Notification.permission === 'denied') return false;
  return (await Notification.requestPermission()) === 'granted';
}

const pipeline = createPipeline({
  settings: () => useSettings.getState(),
  createMqttSource: (cfg) => new WebMqttDataSource(cfg),
  notify,
  storage: {
    load: () => localStorage.getItem(MINUTELY_KEY),
    save: (value) => localStorage.setItem(MINUTELY_KEY, value),
  },
});

export const startRuntime = pipeline.start;
export const stopRuntime = pipeline.stop;
export const sendFanCommand = pipeline.sendFanCommand;
/** Kişi sayımını duraklatır / sürdürür. Broker bağlantısı yoksa false döner. */
export const sendVisionCommand = pipeline.sendVisionCommand;
export const setScenario = pipeline.setScenario;
export const currentScenario = pipeline.currentScenario;
export const refreshEvaluation = pipeline.refreshEvaluation;
