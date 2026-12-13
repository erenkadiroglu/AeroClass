import { useEffect, useState } from 'react';

import { useLive } from '@/store/live';

import { Icon } from '~/components/Icon';
import { ConnectionBadge } from '~/components/ui';
import { refreshEvaluation, startRuntime, stopRuntime } from '~/services/runtime';
import { useSettings } from '~/store/settings';
import { Alerts } from '~/views/Alerts';
import { Analysis } from '~/views/Analysis';
import { Camera } from '~/views/Camera';
import { Classroom } from '~/views/Classroom';
import { Dashboard } from '~/views/Dashboard';
import { Flow } from '~/views/Flow';
import { MetricDetail } from '~/views/MetricDetail';
import { Settings } from '~/views/Settings';
import { Trends } from '~/views/Trends';

const ROUTES = [
  { path: 'panel', label: 'Panel', icon: 'view-dashboard-outline' },
  { path: 'kamera', label: 'Kişi sayımı', icon: 'cctv' },
  { path: 'grafikler', label: 'Grafikler', icon: 'chart-line' },
  { path: 'analiz', label: 'Analiz', icon: 'chart-box-outline' },
  { path: 'akis', label: 'Veri akışı', icon: 'transit-connection-variant' },
  { path: 'uyarilar', label: 'Uyarılar', icon: 'bell-outline' },
  { path: 'ayarlar', label: 'Ayarlar', icon: 'cog-outline' },
] as const;

/** `#/olcum/co2` → { path: 'olcum', param: 'co2' } */
function parseHash() {
  const [path = '', param] = location.hash.replace(/^#\/?/, '').split('?')[0]!.split('/');
  return { path: path || 'panel', param };
}

function useHashRoute() {
  const [route, setRoute] = useState(parseHash);
  useEffect(() => {
    const on = () => {
      setRoute(parseHash());
      window.scrollTo({ top: 0 });
    };
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  return route;
}

/** Ayarlar değiştikçe veri akışını yeniden başlatır (mobildeki RuntimeController ile aynı davranış). */
function useRuntime() {
  const source = useSettings((s) => s.source);
  const mqtt = useSettings((s) => s.mqtt);
  const thresholds = useSettings((s) => s.thresholds);
  useEffect(() => {
    startRuntime();
    return stopRuntime;
  }, [source, mqtt.url, mqtt.username, mqtt.password, mqtt.prefix, mqtt.roomId, mqtt.sensorRoot]);
  useEffect(() => refreshEvaluation(), [thresholds]);
}

function useThemeAttribute() {
  const theme = useSettings((s) => s.theme);
  useEffect(() => {
    const root = document.documentElement;
    const media = window.matchMedia('(prefers-color-scheme: light)');
    const apply = () => {
      const resolved = theme === 'system' ? (media.matches ? 'light' : 'dark') : theme;
      root.dataset.theme = resolved;
      document.querySelector('meta[name="theme-color"]')?.setAttribute('content', resolved === 'light' ? '#F2F5F3' : '#18231F');
    };
    apply();
    media.addEventListener('change', apply);
    return () => media.removeEventListener('change', apply);
  }, [theme]);
}

export function App() {
  useRuntime();
  useThemeAttribute();
  const { path, param } = useHashRoute();
  const roomName = useSettings((s) => s.roomName);
  const theme = useSettings((s) => s.theme);
  const setTheme = useSettings((s) => s.setTheme);
  const unread = useLive((s) => s.alerts.filter((a) => !a.read).length);
  const severity = useLive((s) => s.evaluation?.severity);

  useEffect(() => {
    const label = ROUTES.find((r) => r.path === path)?.label ?? (path === 'sinif' ? 'Sınıf ekranı' : path === 'olcum' ? 'Ölçüm' : 'Panel');
    document.title = `${severity === 'critical' ? '⚠ ' : ''}${label} · ${roomName} · AeroClass`;
  }, [path, roomName, severity]);

  if (path === 'sinif') return <Classroom />;

  const view =
    path === 'kamera' ? (
      <Camera />
    ) : path === 'grafikler' ? (
      <Trends />
    ) : path === 'analiz' ? (
      // `#/analiz/raporlar` doğrudan Raporlar sekmesini açar
      <Analysis key={param ?? ''} initial={param === 'raporlar' ? 'reports' : 'live'} />
    ) : path === 'olcum' ? (
      <MetricDetail metricKey={param} />
    ) : path === 'akis' ? (
      <Flow />
    ) : path === 'uyarilar' ? (
      <Alerts />
    ) : path === 'ayarlar' ? (
      <Settings />
    ) : (
      <Dashboard />
    );
  const isDark = theme === 'system' ? !window.matchMedia('(prefers-color-scheme: light)').matches : theme === 'dark';

  return (
    <div className="shell">
      <aside className="sidebar">
        <div className="brand">
          <img src="/favicon.png" alt="" />
          <div className="brand-text">
            <div className="semibold">AeroClass</div>
            <div className="t-micro faint">{roomName}</div>
          </div>
        </div>
        <nav className="nav" aria-label="Ana menü">
          {ROUTES.map((r) => (
            <a key={r.path} href={`#/${r.path}`} className="nav-item" aria-current={path === r.path || (r.path === 'panel' && !ROUTES.some((x) => x.path === path)) ? 'page' : undefined}>
              <Icon name={r.icon} size={20} />
              <span className="nav-label">{r.label}</span>
              {r.path === 'uyarilar' && unread > 0 ? <span className="badge">{unread > 9 ? '9+' : unread}</span> : null}
            </a>
          ))}
          <a href="#/sinif" className="nav-item nav-extra">
            <Icon name="projector-screen-outline" size={20} />
            <span className="nav-label">Sınıf ekranı</span>
          </a>
        </nav>
        <div className="sidebar-foot">
          <ConnectionBadge />
          <button
            className="btn small foot-extra"
            onClick={() => setTheme(isDark ? 'light' : 'dark')}
            title={theme === 'system' ? 'Tema sistem ayarını izliyor' : undefined}
          >
            <Icon name={isDark ? 'weather-sunny' : 'weather-night'} size={16} />
            {isDark ? 'Aydınlık tema' : 'Koyu tema'}
          </button>
        </div>
      </aside>
      <main className="main">{view}</main>
    </div>
  );
}
