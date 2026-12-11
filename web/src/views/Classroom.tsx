import { useEffect, useState } from 'react';

import { scoreSeverity } from '@/domain/evaluate';
import { formatValue, METRICS } from '@/domain/metrics';
import type { MetricKey } from '@/domain/types';
import { OCCUPANCY_STATE_TEXT } from '@/domain/occupancy';
import { useNow } from '@/hooks/useNow';
import { useOccupancy } from '@/hooks/useOccupancy';
import { useLive } from '@/store/live';
import { clock } from '@/utils/format';

import { Icon } from '~/components/Icon';
import { sevColor, StatusTag } from '~/components/ui';
import { useSettings } from '~/store/settings';

const SHOWN: MetricKey[] = ['co2', 'temp', 'noise', 'hum', 'lux', 'people'];

/**
 * Projeksiyon / sınıf ekranı: panelle aynı veriler (ortam skoru, en önemli öneri, ölçümler),
 * uzaktan okunabilecek büyüklükte ve kimlik bilgisi içermeden.
 */
export function Classroom() {
  const now = useNow(1000);
  const roomName = useSettings((s) => s.roomName);
  const t = useLive((s) => s.telemetry);
  const occ = useOccupancy();
  const ev = useLive((s) => s.evaluation);
  const [full, setFull] = useState(!!document.fullscreenElement);

  useEffect(() => {
    const on = () => setFull(!!document.fullscreenElement);
    document.addEventListener('fullscreenchange', on);
    return () => document.removeEventListener('fullscreenchange', on);
  }, []);

  const values: Partial<Record<MetricKey, number>> = { co2: t?.co2, temp: t?.temp, noise: t?.noise, hum: t?.hum, lux: t?.lux, people: occ.people };
  const advice = (ev?.advice ?? []).slice(0, 3);
  const scoreColor = ev?.score != null ? `var(--${scoreSeverity(ev.score)})` : 'var(--text-faint)';

  return (
    <div style={{ minHeight: '100vh', padding: '32px 48px', display: 'flex', flexDirection: 'column', gap: 28 }}>
      <header style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
        <div style={{ flex: 1 }}>
          <div style={{ fontSize: 40, fontWeight: 700, letterSpacing: -1 }}>{roomName}</div>
          <div className="dim" style={{ fontSize: 20 }}>
            AeroClass ortam izleme
          </div>
        </div>
        <div className="tabular" style={{ fontSize: 56, fontWeight: 600, letterSpacing: -1.5 }}>
          {clock(now, false)}
        </div>
        <button className="btn" onClick={() => (full ? document.exitFullscreen() : document.documentElement.requestFullscreen())} title="Tam ekran">
          <Icon name={full ? 'fullscreen-exit' : 'fullscreen'} size={22} />
        </button>
        <a className="btn" href="#/panel">
          Panele dön
        </a>
      </header>

      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1.4fr)', gap: 24, flex: 1 }}>
        <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 20, padding: 36 }}>
          <div className="dim" style={{ fontSize: 22 }}>
            Ortam skoru
          </div>
          <div style={{ display: 'flex', alignItems: 'baseline', gap: 10 }}>
            <span className="tabular" style={{ fontSize: 150, lineHeight: 1, fontWeight: 700, letterSpacing: -5, color: scoreColor }}>
              {ev?.score ?? '—'}
            </span>
            <span className="dim" style={{ fontSize: 32 }}>
              /100
            </span>
          </div>
          {ev?.score != null ? (
            <div>
              <StatusTag severity={scoreSeverity(ev.score)} label={ev.scoreLabel} />
            </div>
          ) : null}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16, marginTop: 8 }}>
            {advice.map((a) => (
              <div key={a.id} style={{ display: 'flex', alignItems: 'flex-start', gap: 14, fontSize: 24, lineHeight: 1.25 }}>
                <Icon name={a.icon} size={32} color={sevColor(a.severity)} />
                <span style={{ fontWeight: 600 }}>{a.title}</span>
              </div>
            ))}
          </div>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 24 }}>
          {SHOWN.map((k) => {
            const m = METRICS[k];
            const sev = ev?.metric[k];
            return (
              <div key={k} className="card" style={{ display: 'flex', flexDirection: 'column', justifyContent: 'center', gap: 10, padding: 28 }}>
                <span className="dim" style={{ fontSize: 20, display: 'flex', alignItems: 'center', gap: 8 }}>
                  <Icon name={m.icon} size={24} /> {m.label}
                </span>
                <span className="tabular" style={{ fontSize: 'clamp(32px, 3.6vw, 60px)', fontWeight: 700, lineHeight: 1, whiteSpace: 'nowrap', color: sev && sev !== 'good' ? sevColor(sev) : undefined }}>
                  {formatValue(k, values[k])}
                  <span className="dim" style={{ fontSize: 20, fontWeight: 500, marginLeft: 6 }}>
                    {m.unit}
                  </span>
                </span>
                {k === 'people' && occ.state !== 'live' && occ.state !== 'waiting' ? (
                  <span className="dim" style={{ fontSize: 18 }}>
                    {OCCUPANCY_STATE_TEXT[occ.state]}
                  </span>
                ) : null}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
