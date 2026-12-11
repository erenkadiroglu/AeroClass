import type { Advice } from '@/domain/evaluate';
import { formatValue, METRICS } from '@/domain/metrics';
import type { MetricKey, Severity } from '@/domain/types';
import type { Point } from '@/store/live';

import { Icon } from './Icon';
import { Sparkline } from './LineChart';
import { sevColor, StatusTag } from './ui';

/** Öneri listesi: sol kenar çizgisi ve simge durumu gösterir, etiket metinle tekrarlar. */
export function AdviceList({ items }: { items: Advice[] }) {
  return (
    <div className="card flush">
      {items.map((a) => (
        <div key={a.id} className="list-row" style={{ display: 'flex', gap: 14, padding: '14px 18px', borderLeft: `3px solid ${sevColor(a.severity)}` }}>
          <span
            style={{
              width: 38,
              height: 38,
              borderRadius: 19,
              display: 'grid',
              placeItems: 'center',
              background: `var(--${a.severity}-soft)`,
              flexShrink: 0,
            }}
          >
            <Icon name={a.icon} size={20} color={sevColor(a.severity)} />
          </span>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ display: 'flex', gap: 8, alignItems: 'flex-start' }}>
              <span className="strong" style={{ flex: 1 }}>
                {a.title}
              </span>
              <StatusTag severity={a.severity} compact />
            </div>
            <div className="t-small dim" style={{ marginTop: 2 }}>
              {a.detail}
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}

/** Tek ölçüm kartı: değer, durum ve son dakikaların eğilimi. Tıklanınca ölçüm detayı açılır. */
export function MetricCard({ metric, value, severity, history }: { metric: MetricKey; value?: number; severity?: Severity; history: Point[] }) {
  const m = METRICS[metric];
  const color = severity ? sevColor(severity) : 'var(--chalk)';
  return (
    <a
      href={`#/olcum/${metric}`}
      className="card"
      style={{ padding: 14, display: 'flex', flexDirection: 'column', gap: 6, color: 'inherit', textDecoration: 'none' }}
      title={m.description}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <Icon name={m.icon} size={18} color="var(--text-dim)" />
        <span className="t-small strong dim" style={{ flex: 1 }}>
          {m.label}
        </span>
        {severity && severity !== 'good' ? <StatusTag severity={severity} compact /> : null}
      </div>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 4 }}>
        <span className="t-value tabular" style={{ color: severity && severity !== 'good' ? color : 'var(--text)' }}>
          {formatValue(metric, value)}
        </span>
        <span className="t-small faint">{m.unit}</span>
      </div>
      <Sparkline points={history} color={color} />
      <span className="t-micro faint">{m.sensor}</span>
    </a>
  );
}
