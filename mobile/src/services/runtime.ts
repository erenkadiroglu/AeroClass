import AsyncStorage from '@react-native-async-storage/async-storage';

import { useSettings } from '@/store/settings';

import { MqttDataSource } from './datasource/mqtt';
import { notify } from './notifications';
import { createPipeline } from './pipeline';

const MINUTELY_KEY = 'aeroclass.minutely.v1';

/**
 * Mobil uygulamanın veri hattı. Kuralların tamamı web paneliyle ortak `pipeline.ts` içindedir;
 * burada yalnızca telefona özgü parçalar verilir: ayarlar, AsyncStorage ve yerel bildirim.
 */
const pipeline = createPipeline({
  settings: () => useSettings.getState(),
  createMqttSource: (cfg) => new MqttDataSource(cfg),
  notify: (title, body) => void notify(title, body),
  storage: {
    load: () => AsyncStorage.getItem(MINUTELY_KEY),
    save: (value) => AsyncStorage.setItem(MINUTELY_KEY, value),
  },
});

/** Ayarlardaki kaynağa göre veri akışını (yeniden) başlatır. */
export const startRuntime = pipeline.start;
export const stopRuntime = pipeline.stop;
export const sendFanCommand = pipeline.sendFanCommand;
/** Kişi sayımını duraklatır / sürdürür. Broker bağlantısı yoksa false döner. */
export const sendVisionCommand = pipeline.sendVisionCommand;
export const setScenario = pipeline.setScenario;
export const currentScenario = pipeline.currentScenario;
/** Eşikler değiştiğinde değerlendirmeyi hemen tazeler. */
export const refreshEvaluation = pipeline.refreshEvaluation;
