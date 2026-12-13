import AsyncStorage from '@react-native-async-storage/async-storage';
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';

import { EMQX_TEMPLATE_URL, isPublicTestBroker } from '@/domain/broker';
import { DEFAULT_SENSOR_ROOT } from '@/domain/firmware';
import { DEFAULT_THRESHOLDS, sanitizeThresholds } from '@/domain/thresholds';
import type { SourceMode, Thresholds } from '@/domain/types';
import type { MqttConfig } from '@/services/datasource/types';

export type ThemePreference = 'system' | 'dark' | 'light';

export interface SettingsState {
  source: SourceMode;
  mqtt: MqttConfig;
  roomName: string;
  thresholds: Thresholds;
  notifications: boolean;
  theme: ThemePreference;
  setSource: (s: SourceMode) => void;
  setMqtt: (m: Partial<MqttConfig>) => void;
  setRoomName: (n: string) => void;
  setThreshold: (k: keyof Thresholds, v: number) => void;
  resetThresholds: () => void;
  setNotifications: (on: boolean) => void;
  setTheme: (t: ThemePreference) => void;
}

/**
 * Varsayılan bağlantı: EMQX Cloud şablonu. Adres, kullanıcı adı ve şifre Ayarlar › EMQX Cloud bağlantısından
 * girilir; o zamana kadar uygulama simülasyonla çalışır. Konular: üç ESP32 düğümü `aeroforge/aeroclass/d101/#`,
 * kişi sayımı `aeroclass/sinif-101/…`.
 */
export const DEFAULT_MQTT: MqttConfig = {
  url: EMQX_TEMPLATE_URL,
  username: '',
  password: '',
  prefix: 'aeroclass',
  roomId: 'sinif-101',
  sensorRoot: DEFAULT_SENSOR_ROOT,
};

export const useSettings = create<SettingsState>()(
  persist(
    (set) => ({
      source: 'simulation',
      mqtt: DEFAULT_MQTT,
      roomName: 'Derslik B-204',
      thresholds: DEFAULT_THRESHOLDS,
      notifications: true,
      // Varsayılan aydınlık tema; Ayarlar › Görünüm'den koyu ya da sistem seçilebilir.
      theme: 'light',
      setSource: (source) => set({ source }),
      setMqtt: (m) => set((s) => ({ mqtt: { ...s.mqtt, ...m } })),
      setRoomName: (roomName) => set({ roomName }),
      setThreshold: (k, v) => set((s) => ({ thresholds: sanitizeThresholds({ ...s.thresholds, [k]: v }) })),
      resetThresholds: () => set({ thresholds: DEFAULT_THRESHOLDS }),
      setNotifications: (notifications) => set({ notifications }),
      setTheme: (theme) => set({ theme }),
    }),
    {
      name: 'aeroclass.settings',
      version: 3,
      storage: createJSONStorage(() => AsyncStorage),
      migrate: (persisted, version) => {
        let p = (persisted ?? {}) as Partial<SettingsState>;
        // v2: varsayılan tema "sistem" yerine aydınlık oldu; eski varsayılanı taşıyanlar aydınlığa geçer.
        if (version < 2 && (p.theme === undefined || p.theme === 'system')) p = { ...p, theme: 'light' };
        // v3: herkese açık deneme sunucusu (HiveMQ) kaldırıldı; o adreste kalanlar EMQX şablonuna geçer ve
        // adres girilene kadar simülasyonla açılır.
        if (version < 3 && p.mqtt && isPublicTestBroker(p.mqtt.url)) {
          p = { ...p, source: 'simulation', mqtt: { ...p.mqtt, url: EMQX_TEMPLATE_URL } };
        }
        return p as SettingsState;
      },
      partialize: ({ source, mqtt, roomName, thresholds, notifications, theme }) => ({
        source,
        mqtt,
        roomName,
        thresholds,
        notifications,
        theme,
      }),
      merge: (persisted, current) => {
        const p = (persisted ?? {}) as Partial<SettingsState>;
        return {
          ...current,
          ...p,
          mqtt: { ...current.mqtt, ...p.mqtt },
          // Kapasite artık uygulamada ayarlanmıyor (kişi sayım servisi gönderir); eski bir ayar kalmışsa yok sayılır.
          thresholds: { ...current.thresholds, ...p.thresholds, capacity: current.thresholds.capacity },
        };
      },
    },
  ),
);
