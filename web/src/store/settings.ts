import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';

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
 * Mobil uygulamayla aynı varsayılanlar: aynı broker, önek ve sınıf kimliği. İki istemci ayar
 * değiştirmeden aynı sınıfı izler.
 */
export const DEFAULT_MQTT: MqttConfig = {
  url: 'wss://broker.hivemq.com:8884/mqtt',
  username: '',
  password: '',
  prefix: 'aeroclass',
  roomId: 'sinif-101',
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
      version: 3,
      storage: createJSONStorage(() => localStorage),
      partialize: ({ source, mqtt, roomName, thresholds, notifications, theme }) => ({ source, mqtt, roomName, thresholds, notifications, theme }),
      // v1'de ders programı alanları vardı; bunlar atılır, diğer ayarlar korunur.
      // v3: varsayılan tema "sistem" yerine aydınlık oldu; eski varsayılanı taşıyanlar aydınlığa geçer.
      migrate: (persisted, version) => {
        const p = (persisted ?? {}) as Partial<SettingsState>;
        return (version < 3 && (p.theme === undefined || p.theme === 'system') ? { ...p, theme: 'light' } : p) as SettingsState;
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
          thresholds: { ...current.thresholds, ...p.thresholds },
        };
      },
    },
  ),
);
