import type { Insight } from '@/domain/insights';

import { Icon } from './Icon';
import { Sparkline } from './LineChart';
import { sevColor, sevSoft } from './ui';

/** Analiz sayfasındaki tek bir sonuç (mobildeki `InsightCard` ile aynı içerik). */
export function InsightCard({ item }: { item: Insight }) {
  const tone = item.severity ? sevColor(item.severity) : 'var(--accent)';
  return (
    <div
      className="card insight"
      style={{ borderLeft: item.severity ? `3px solid ${tone}` : undefined, opacity: item.pending ? 0.75 : 1 }}
      aria-label={`${item.title}: ${item.value}`}
    >
      <div className="insight-head">
        <span className="insight-icon" style={{ background: item.severity ? sevSoft(item.severity) : 'var(--raised)' }}>
          <Icon name={item.icon} size={20} color={item.pending ? 'var(--text-faint)' : tone} />
        </span>
        <div style={{ minWidth: 0 }}>
          <div className="t-small dim strong">{item.title}</div>
          <div className="t-heading tabular" style={{ color: item.pending ? 'var(--text-faint)' : undefined }}>
            {item.value}
          </div>
        </div>
      </div>
      <div className="t-small dim">{item.detail}</div>
      {item.bars?.length ? (
        <div className="insight-bars">
          {item.bars.map((b) => (
            <div key={b.label} className="insight-bar">
              <span className="t-small">{b.label}</span>
              <span className="insight-track">
                <span style={{ width: `${Math.max(3, Math.min(100, b.value))}%`, background: sevColor(b.severity) }} />
              </span>
              <span className="t-small strong tabular" style={{ color: b.note === 'tam' ? 'var(--text-faint)' : sevColor(b.severity), textAlign: 'right' }}>
                {b.note}
              </span>
            </div>
          ))}
        </div>
      ) : null}
      {item.spark && item.spark.length > 1 ? <Sparkline points={item.spark} color={tone} height={40} /> : null}
      {item.lines?.length ? (
        <ul className="insight-lines">
          {item.lines.map((l, i) => (
            <li key={i}>
              <span className="insight-dot" style={{ background: l.severity ? sevColor(l.severity) : 'var(--text-faint)' }} />
              <span className="t-small">{l.text}</span>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
