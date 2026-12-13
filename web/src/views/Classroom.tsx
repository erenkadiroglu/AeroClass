import { useEffect, useState } from 'react';

import { scoreSeverity } from '@/domain/evaluate';
import { formatValue, METRICS, metricTarget, metricValues } from '@/domain/metrics';
import type { MetricKey } from '@/domain/types';
import { useMissingReason } from '@/hooks/useMissing';
import { useNow } from '@/hooks/useNow';
import { useOccupancy } from '@/hooks/useOccupancy';
import { useLive } from '@/store/live';
import { clock } from '@/utils/format';

import { Icon } from '~/components/Icon';
import { ConnectionBadge, sevColor, StatusTag } from '~/components/ui';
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
  const thresholds = useSettings((s) => s.thresholds);
  const missingReason = useMissingReason();
  const [full, setFull] = useState(!!document.fullscreenElement);

  useEffect(() => {
    const on = () => setFull(!!document.fullscreenElement);
    document.addEventListener('fullscreenchange', on);
    return () => document.removeEventListener('fullscreenchange', on);
  }, []);

  const values = metricValues(t, occ.people);
  const advice = (ev?.advice ?? []).slice(0, 3);
  const scoreColor = ev?.score != null ? `var(--${scoreSeverity(ev.score)})` : 'var(--text-faint)';

  return (
    <div className="classroom" style={{ minHeight: '100vh', padding: '32px 48px', display: 'flex', flexDirection: 'column', gap: 28 }}>
      <header style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
        <div style={{ flex: 1 }}>
          <div style={{ fontSize: 40, fontWeight: 700, letterSpacing: -1 }}>{roomName}</div>
          <div className="dim" style={{ fontSize: 20 }}>
            AeroClass ortam izleme
          </div>
        </div>
        <ConnectionBadge />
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
              <div key={a.id} style={{ display: 'flex', alignItems: 'flex-start', gap: 14 }}>
                <Icon name={a.icon} size={32} color={sevColor(a.severity)} />
                <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                  <span style={{ fontWeight: 600, fontSize: 24, lineHeight: 1.25 }}>{a.title}</span>
                  <span className="dim" style={{ fontSize: 17, lineHeight: 1.35 }}>
                    {a.detail}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 24 }}>
          {SHOWN.map((k) => {
            const m = METRICS[k];
            const sev = ev?.metric[k];
            const target = metricTarget(k, thresholds);
            const missing = values[k] === undefined;
            return (
              <div key={k} className="card" style={{ display: 'flex', flexDirection: 'column', justifyContent: 'center', gap: 12, padding: 28 }}>
                <span className="dim" style={{ fontSize: 20, display: 'flex', alignItems: 'center', gap: 8 }}>
                  <Icon name={m.icon} size={24} /> {m.label}
                </span>
                <span className="tabular" style={{ fontSize: 'clamp(32px, 3.4vw, 72px)', fontWeight: 700, lineHeight: 1, whiteSpace: 'nowrap', color: sev && sev !== 'good' ? sevColor(sev) : undefined }}>
                  {formatValue(k, values[k])}
                  <span className="dim" style={{ fontSize: 22, fontWeight: 500, marginLeft: 6 }}>
                    {m.unit}
                  </span>
                </span>
                {missing ? (
                  <span style={{ fontSize: 17, color: 'var(--warning-ink)', fontWeight: 500 }}>{missingReason(k)}</span>
                ) : (
                  <span style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '6px 10px' }}>
                    {sev ? <StatusTag severity={sev} /> : null}
                    {target ? (
                      <span className="dim" style={{ fontSize: 16 }}>
                        {target}
                      </span>
                    ) : null}
                  </span>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
