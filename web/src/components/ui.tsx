import type { ReactNode } from 'react';

import type { ConnectionState, Severity, SourceMode } from '@/domain/types';
import { freshness, type FreshTone } from '@/domain/freshness';
import { useNow } from '@/hooks/useNow';
import { useLive } from '@/store/live';

import { useSettings } from '~/store/settings';

import { Icon } from './Icon';

import { SEVERITY_LABEL } from '@/domain/metrics';

export { SEVERITY_LABEL };
export const SEVERITY_ICON: Record<Severity, string> = {
  good: 'check-circle',
  warning: 'alert-circle-outline',
  serious: 'alert',
  critical: 'alert-octagon',
};
export const sevColor = (s: Severity) => `var(--${s})`;
export const sevSoft = (s: Severity) => `var(--${s}-soft)`;

/** Durum etiketi: renk + simge + metin (durum hiçbir zaman yalnızca renkle anlatılmaz). */
export function StatusTag({ severity, label, compact }: { severity: Severity; label?: string; compact?: boolean }) {
  return (
    <span className={`tag${compact ? ' compact' : ''}`} style={{ background: sevSoft(severity), color: sevColor(severity) }}>
      <Icon name={SEVERITY_ICON[severity]} size={compact ? 13 : 15} />
      {label ?? SEVERITY_LABEL[severity]}
    </span>
  );
}

export function Section({ title, hint, right, children }: { title: string; hint?: string; right?: ReactNode; children: ReactNode }) {
  return (
    <section className="section">
      <div className="section-head">
        <div>
          <h2 className="t-heading">{title}</h2>
          {hint ? <div className="t-small dim">{hint}</div> : null}
        </div>
        {right}
      </div>
      {children}
    </section>
  );
}

export function Segmented<T extends string>({
  value,
  options,
  onChange,
  label,
  block,
}: {
  value: T;
  options: { value: T; label: string }[];
  onChange: (v: T) => void;
  label: string;
  block?: boolean;
}) {
  return (
    <div className={`segmented${block ? ' block' : ''}`} role="group" aria-label={label}>
      {options.map((o) => (
        <button key={o.value} type="button" aria-pressed={o.value === value} onClick={() => onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

const CONN_LABEL: Record<ConnectionState, string> = {
  idle: 'Durduruldu',
  connecting: 'Bağlanıyor',
  online: 'Bağlı',
  reconnecting: 'Yeniden bağlanıyor',
  offline: 'Bağlantı yok',
  error: 'Bağlantı hatası',
};

export function connectionLabel(state: ConnectionState, source: SourceMode) {
  if (state === 'online') return source === 'simulation' ? 'Simülasyon' : 'Canlı';
  return CONN_LABEL[state];
}

export function connectionColor(state: ConnectionState, source: SourceMode) {
  if (state === 'online') return source === 'simulation' ? 'var(--accent)' : 'var(--good)';
  return state === 'error' || state === 'offline' ? 'var(--critical)' : 'var(--warning)';
}

const FRESH_COLOR: Record<FreshTone, string> = {
  live: 'var(--good)',
  sim: 'var(--accent)',
  stale: 'var(--warning)',
  wait: 'var(--warning)',
  down: 'var(--critical)',
};

/** Bağlantı ve veri tazeliği; tıklanınca Ayarlar açılır. Canlıyken nokta nabız gibi atar. */
export function ConnectionBadge() {
  const state = useLive((s) => s.connection);
  const lastTs = useLive((s) => Math.max(s.stats.telemetry.lastTs, s.stats.occupancy.lastTs, s.stats.status.lastTs));
  const source = useSettings((s) => s.source);
  const now = useNow(1000);
  const f = freshness(state, source, lastTs, now);
  const color = FRESH_COLOR[f.tone];
  const title = `${f.label}${f.detail ? ` · ${f.detail}` : ''} — bağlantı ayarları`;
  return (
    <a href="#/ayarlar" title={title} className={`conn-badge tone-${f.tone}`}>
      {f.tone === 'sim' ? (
        <Icon name="flask-outline" size={15} />
      ) : (
        <span style={{ position: 'relative', width: 8, height: 8, flex: 'none' }}>
          {f.tone === 'live' ? (
            <span style={{ position: 'absolute', inset: 0, borderRadius: 4, background: color, animation: 'ping 1.6s ease-out infinite' }} />
          ) : null}
          <span style={{ position: 'absolute', inset: 0, borderRadius: 4, background: color }} />
        </span>
      )}
      <span className="conn-label">{f.label}</span>
      {f.detail ? <span className="conn-detail tabular">{f.detail}</span> : null}
    </a>
  );
}

export function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div style={{ borderLeft: '2px solid var(--line)', paddingLeft: 12, display: 'flex', flexDirection: 'column', gap: 2 }}>
      <span className="t-micro dim">{label}</span>
      <span className="strong tabular">{value}</span>
    </div>
  );
}
