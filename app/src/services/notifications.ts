import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';

const CHANNEL_ID = 'room-alerts';
let ready = false;

/** Yerel bildirimleri hazırlar. Sunucu gerekmez; uyarılar telefonda üretilir. */
export async function initNotifications(): Promise<boolean> {
  if (Platform.OS === 'web') return false;
  try {
    Notifications.setNotificationHandler({
      handleNotification: async () => ({
        shouldShowBanner: true,
        shouldShowList: true,
        shouldPlaySound: true,
        shouldSetBadge: false,
      }),
    });
    if (Platform.OS === 'android') {
      await Notifications.setNotificationChannelAsync(CHANNEL_ID, {
        name: 'Ortam uyarıları',
        description: 'Havasız, gürültülü veya konforsuz ortam bildirimleri',
        importance: Notifications.AndroidImportance.HIGH,
        vibrationPattern: [0, 200, 120, 200],
        lightColor: '#8EC5E8',
      });
    }
    const current = await Notifications.getPermissionsAsync();
    const granted = current.granted || (await Notifications.requestPermissionsAsync()).granted;
    ready = granted;
    return granted;
  } catch {
    ready = false;
    return false;
  }
}

export async function notify(title: string, body: string) {
  if (!ready) return;
  try {
    await Notifications.scheduleNotificationAsync({
      content: { title, body },
      trigger: Platform.OS === 'android' ? { channelId: CHANNEL_ID } : null,
    });
  } catch {
    // Bildirim gösterilemezse uygulama içi uyarı listesi yine güncellenir.
  }
}
