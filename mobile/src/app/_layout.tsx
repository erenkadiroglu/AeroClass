import {
  Archivo_400Regular,
  Archivo_500Medium,
  Archivo_600SemiBold,
  Archivo_700Bold,
  useFonts,
} from '@expo-google-fonts/archivo';
import { SairaCondensed_600SemiBold, SairaCondensed_700Bold } from '@expo-google-fonts/saira-condensed';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import * as SystemUI from 'expo-system-ui';
import { useEffect, useState } from 'react';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { startCameraLink } from '@/focusflow/cameraLink';
import { connectModel } from '@/focusflow/connect';
import { initNotifications } from '@/services/notifications';
import { refreshEvaluation, startRuntime, stopRuntime } from '@/services/runtime';
import { useSettings } from '@/store/settings';
import { ThemeProvider, useTheme } from '@/theme/ThemeProvider';
import { font } from '@/theme/tokens';

void SplashScreen.preventAutoHideAsync();
connectModel();

/** Ayarlar yüklendikten sonra veri akışını başlatır; kaynak veya broker değişince yeniden bağlanır. */
function RuntimeController() {
  const [hydrated, setHydrated] = useState(useSettings.persist.hasHydrated());
  const source = useSettings((s) => s.source);
  const mqtt = useSettings((s) => s.mqtt);
  const thresholds = useSettings((s) => s.thresholds);
  const notifications = useSettings((s) => s.notifications);

  useEffect(() => useSettings.persist.onFinishHydration(() => setHydrated(true)), []);

  useEffect(() => {
    if (!hydrated) return;
    startRuntime();
    const stopCamera = startCameraLink(source, mqtt);
    return () => {
      stopCamera();
      stopRuntime();
    };
  }, [hydrated, source, mqtt.url, mqtt.username, mqtt.password, mqtt.prefix, mqtt.roomId, mqtt.sensorRoot]);

  useEffect(() => {
    if (hydrated) refreshEvaluation();
  }, [hydrated, thresholds]);

  useEffect(() => {
    if (hydrated && notifications) void initNotifications();
  }, [hydrated, notifications]);

  return null;
}

function Navigator() {
  const c = useTheme();
  useEffect(() => {
    void SystemUI.setBackgroundColorAsync(c.bg);
  }, [c.bg]);
  return (
    <>
      <StatusBar style={c.scheme === 'dark' ? 'light' : 'dark'} />
      <Stack
        screenOptions={{
          headerStyle: { backgroundColor: c.bg },
          headerTintColor: c.text,
          headerTitleStyle: { fontFamily: font.semibold },
          headerShadowVisible: false,
          contentStyle: { backgroundColor: c.bg },
          // Uygulama dikey kullanılır; yalnızca tam ekran canlı görüntü yataya döner.
          orientation: 'portrait_up',
        }}
      >
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen name="metric/[key]" options={{ title: '', headerBackTitle: 'Geri' }} />
        <Stack.Screen name="camera" options={{ title: 'Kişi sayımı', headerBackTitle: 'Geri' }} />
        <Stack.Screen name="camera-analysis" options={{ title: 'Kamera analizi', headerBackTitle: 'Geri' }} />
        <Stack.Screen
          name="live"
          options={{
            headerShown: false,
            orientation: 'landscape',
            statusBarHidden: true,
            navigationBarHidden: true,
            autoHideHomeIndicator: true,
            animation: 'fade',
            contentStyle: { backgroundColor: '#000' },
          }}
        />
      </Stack>
    </>
  );
}

export default function RootLayout() {
  const [loaded, error] = useFonts({
    Archivo_400Regular,
    Archivo_500Medium,
    Archivo_600SemiBold,
    Archivo_700Bold,
    SairaCondensed_600SemiBold,
    SairaCondensed_700Bold,
  });

  useEffect(() => {
    if (loaded || error) void SplashScreen.hideAsync();
  }, [loaded, error]);

  if (!loaded && !error) return null;

  return (
    <SafeAreaProvider>
      <ThemeProvider>
        <RuntimeController />
        <Navigator />
      </ThemeProvider>
    </SafeAreaProvider>
  );
}
