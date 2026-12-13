import { Tabs } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Icon } from '@/components/Icon';
import { useLive } from '@/store/live';
import { useTheme } from '@/theme/ThemeProvider';
import { font } from '@/theme/tokens';

export default function TabsLayout() {
  const c = useTheme();
  const insets = useSafeAreaInsets();
  const unread = useLive((s) => s.alerts.filter((a) => !a.read).length);
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: c.accent,
        tabBarInactiveTintColor: c.textFaint,
        tabBarStyle: { backgroundColor: c.surface, borderTopColor: c.line, height: 64 + insets.bottom },
        tabBarItemStyle: { paddingTop: 6, paddingBottom: 6 },
        tabBarLabelStyle: { fontFamily: font.medium, fontSize: 11, lineHeight: 16 },
        sceneStyle: { backgroundColor: c.bg },
      }}
    >
      <Tabs.Screen
        name="index"
        options={{ title: 'Panel', tabBarIcon: ({ color }) => <Icon name="view-dashboard-outline" color={color} size={24} /> }}
      />
      <Tabs.Screen
        name="trends"
        options={{ title: 'Grafikler', tabBarIcon: ({ color }) => <Icon name="chart-line" color={color} size={24} /> }}
      />
      <Tabs.Screen
        name="analysis"
        options={{ title: 'Analiz', tabBarIcon: ({ color }) => <Icon name="chart-box-outline" color={color} size={24} /> }}
      />
      <Tabs.Screen
        name="flow"
        options={{ title: 'Akış', tabBarIcon: ({ color }) => <Icon name="transit-connection-variant" color={color} size={24} /> }}
      />
      <Tabs.Screen
        name="alerts"
        options={{
          title: 'Uyarılar',
          tabBarIcon: ({ color }) => <Icon name="bell-outline" color={color} size={24} />,
          tabBarBadge: unread > 0 ? (unread > 9 ? '9+' : unread) : undefined,
          tabBarBadgeStyle: { backgroundColor: c.status.critical, color: c.bg, fontFamily: font.semibold, fontSize: 10 },
        }}
      />
      <Tabs.Screen
        name="settings"
        options={{ title: 'Ayarlar', tabBarIcon: ({ color }) => <Icon name="cog-outline" color={color} size={24} /> }}
      />
    </Tabs>
  );
}
