import AsyncStorage from '@react-native-async-storage/async-storage';
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';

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
 * Varsayılan broker: HiveMQ'nun herkese açık deneme sunucusu. Kurulum gerektirmeden sunumda
 * çalışır. Kalıcı kullanımda yerel Mosquitto önerilir (bkz. infra/mosquitto).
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
      notifications: true,
      theme: 'system',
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
      version: 1,
      storage: createJSONStorage(() => AsyncStorage),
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
          thresholds: { ...current.thresholds, ...p.thresholds },
        };
      },
    },
  ),
);
