import { createContext, useContext, type ReactNode } from 'react';
import { useColorScheme } from 'react-native';

import { useSettings } from '@/store/settings';

import { dark, light, type Palette } from './tokens';

const ThemeContext = createContext<Palette>(light);

export function ThemeProvider({ children }: { children: ReactNode }) {
  const pref = useSettings((s) => s.theme);
  const system = useColorScheme();
  const scheme = pref === 'system' ? (system === 'light' ? 'light' : 'dark') : pref;
  return <ThemeContext.Provider value={scheme === 'light' ? light : dark}>{children}</ThemeContext.Provider>;
}

export const useTheme = () => useContext(ThemeContext);
