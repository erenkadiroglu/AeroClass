import type { Insight } from '@/domain/insights';

import { Icon } from './Icon';
import { CompareBars, ForecastChart } from './InsightVisuals';
import { Badge } from './kit';
import { Sparkline } from './LineChart';
import { SEVERITY_LABEL, sevColor } from './ui';

/**
 * Analiz sayfasındaki tek bir sonuç (mobildeki `InsightCard` ile aynı içerik): başlık ve durum rozeti, büyük değer,
 * sade yorum, hedef, varsa veriyi gösteren görsel ve satırlar; en altta kapalı "Nasıl hesaplandı?" açıklaması.
 */
export function InsightCard({ item }: { item: Insight }) {
  return (
    <article className="card ins" aria-label={`${item.title}: ${item.value}`}>
      <div className="ins-head">
        <Icon name={item.icon} size={17} color="var(--text-faint)" />
        <span className="title">{item.title}</span>
        {item.pending ? <Badge label="Veri bekleniyor" /> : item.severity ? <Badge label={SEVERITY_LABEL[item.severity]} severity={item.severity} /> : null}
      </div>
      <div className={`t-num ins-value${item.pending ? ' pending' : ''}`}>{item.value}</div>
      <p className="ins-detail" style={{ margin: 0 }}>
        {item.detail}
      </p>
      {item.target ? (
        <span className="ins-target">
          <Icon name="bullseye-arrow" size={14} />
          {item.target}
        </span>
      ) : null}

      {item.chart ? (
        <div className="ins-visual">
          <ForecastChart chart={item.chart} />
        </div>
      ) : null}

      {item.compare?.length ? (
        <div className="ins-visual">
          <CompareBars items={item.compare} />
        </div>
      ) : null}

      {item.bars?.length ? (
        <div className="ins-visual ins-bars">
          {item.bars.map((b) => (
            <div key={b.label} className="ins-bar">
              <span>{b.label}</span>
              <span className="ins-track">
                <span style={{ width: `${Math.max(3, Math.min(100, b.value))}%`, background: b.note === 'tam' ? 'var(--bar-muted)' : sevColor(b.severity) }} />
              </span>
              <span className="strong tabular" style={{ textAlign: 'right', color: b.note === 'tam' ? 'var(--text-faint)' : `var(--${b.severity}-ink)` }}>
                {b.note}
              </span>
            </div>
          ))}
        </div>
      ) : null}

      {item.spark && item.spark.length > 1 ? (
        <div className="ins-visual">
          <Sparkline points={item.spark} color="var(--accent)" height={48} />
        </div>
      ) : null}

      {item.lines?.length ? (
        <ul className="ins-lines">
          {item.lines.map((l, i) => (
            <li key={i}>
              <span className="ins-dot" style={{ background: l.severity ? sevColor(l.severity) : 'var(--text-faint)' }} />
              <span className="tabular">{l.text}</span>
            </li>
          ))}
        </ul>
      ) : null}

      {item.method ? (
        <details className="ins-method">
          <summary>
            <Icon name="chevron-right" size={16} className="chev" />
            Nasıl hesaplandı?
          </summary>
          <p>{item.method}</p>
        </details>
      ) : null}
    </article>
  );
}
