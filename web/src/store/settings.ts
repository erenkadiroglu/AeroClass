import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';

import { EMQX_TEMPLATE_URL, isPublicTestBroker } from '@/domain/broker';
import { DEFAULT_SENSOR_ROOT } from '@/domain/firmware';
import { DEFAULT_THRESHOLDS, sanitizeThresholds } from '@/domain/thresholds';
import type { SourceMode, Thresholds } from '@/domain/types';
import type { MqttConfig } from '@/services/datasource/types';

export type ThemePreference = 'system' | 'dark' | 'light';

/** Mobil uygulamadaki `store/settings.ts` ile aynı alanlar; yalnızca depolama localStorage'dır. */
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
 * Mobil uygulamayla aynı varsayılanlar: EMQX Cloud adres şablonu, aynı sensör konu kökü, önek ve
 * sınıf kimliği. Adres ve hesap EMQX konsolundan yazılır; iki istemci aynı değerlerle aynı sınıfı izler.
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
      // Tarayıcı bildirimi kullanıcı izni gerektirdiği için kullanıcı açana kadar kapalıdır.
      notifications: false,
      // Varsayılan aydınlık tema (sınıf ve ofis ortamında projeksiyonda da okunaklı).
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
      name: 'aeroclass.web.settings',
      version: 4,
      storage: createJSONStorage(() => localStorage),
      partialize: ({ source, mqtt, roomName, thresholds, notifications, theme }) => ({ source, mqtt, roomName, thresholds, notifications, theme }),
      // v1'de ders programı alanları vardı; bunlar atılır, diğer ayarlar korunur.
      // v3: varsayılan tema "sistem" yerine aydınlık oldu; eski varsayılanı taşıyanlar aydınlığa geçer.
      // v4: herkese açık deneme sunucuları (HiveMQ vb.) kaldırıldı. Bu adreste kalan ayar EMQX şablonuna
      // döner ve simülasyona geçer; sensör düğümleri bu sunuculara bağlanmaz.
      migrate: (persisted, version) => {
        let p = (persisted ?? {}) as Partial<SettingsState>;
        if (version < 3 && (p.theme === undefined || p.theme === 'system')) p = { ...p, theme: 'light' };
        if (version < 4 && p.mqtt && isPublicTestBroker(p.mqtt.url)) {
          p = { ...p, source: 'simulation', mqtt: { ...p.mqtt, url: EMQX_TEMPLATE_URL } };
        }
        return p as SettingsState;
      },
      merge: (persisted, current) => {
        const p = (persisted ?? {}) as Partial<SettingsState>;
        return {
          ...current,
          source: p.source ?? current.source,
          roomName: p.roomName ?? current.roomName,
          notifications: p.notifications ?? current.notifications,
          theme: p.theme ?? current.theme,
          mqtt: { ...current.mqtt, ...p.mqtt },
          // Kapasite artık uygulamada ayarlanmıyor (kişi sayım servisi gönderir); eski bir ayar kalmışsa yok sayılır.
          thresholds: { ...current.thresholds, ...p.thresholds, capacity: current.thresholds.capacity },
        };
      },
    },
  ),
);
