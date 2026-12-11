import { useState } from 'react';

import { formatValue, METRIC_ORDER, metricGuides, METRICS } from '@/domain/metrics';
import type { MetricKey } from '@/domain/types';
import { RANGES, useSeries, type RangeKey } from '@/hooks/useSeries';
import { useOccupancy } from '@/hooks/useOccupancy';
import { useLive } from '@/store/live';

import { Icon } from '~/components/Icon';
import { LineChart } from '~/components/LineChart';
import { ConnectionBadge, Segmented, sevColor, StatusTag } from '~/components/ui';
import { useSettings } from '~/store/settings';

/** Bir ölçümün eşik çizgili grafiği ve özet istatistikleri (mobildeki `MetricChart`). */
export function MetricChart({ metric, range, height = 180, link = true }: { metric: MetricKey; range: RangeKey; height?: number; link?: boolean }) {
  const m = METRICS[metric];
  const thresholds = useSettings((s) => s.thresholds);
  const severity = useLive((s) => s.evaluation?.metric[metric]);
  const t = useLive((s) => s.telemetry);
  const people = useOccupancy().people;
  const { points, ms, stats } = useSeries(metric, range);
  const value = metric === 'people' ? people : t?.[metric];
  const fmt = (v: number) => formatValue(metric, v);

  return (
    <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
        <Icon name={m.icon} size={20} color="var(--text-dim)" />
        <div style={{ flex: 1 }}>
          {link ? (
            <a href={`#/olcum/${metric}`} className="strong" style={{ color: 'var(--text)', textDecoration: 'none' }}>
              {m.label}
            </a>
          ) : (
            <div className="strong">{m.label}</div>
          )}
          <div className="t-micro faint">{m.sensor}</div>
        </div>
        <span className="t-value tabular" style={{ color: severity && severity !== 'good' ? sevColor(severity) : undefined }}>
          {formatValue(metric, value)}
        </span>
        <span className="t-small faint">{m.unit}</span>
        {severity ? <StatusTag severity={severity} compact /> : null}
      </div>
      <LineChart
        points={points}
        ms={ms}
        domain={m.domain}
        guides={metricGuides(metric, thresholds)}
        color={severity ? sevColor(severity) : 'var(--chalk)'}
        format={fmt}
        unit={m.unit}
        height={height}
        showSeconds={range === '5m'}
      />
      <div className="t-small dim tabular" style={{ display: 'flex', gap: 20, flexWrap: 'wrap' }}>
        {stats ? (
          <>
            <span>En düşük {fmt(stats.min)}</span>
            <span>Ortalama {fmt(stats.avg)}</span>
            <span>En yüksek {fmt(stats.max)}</span>
          </>
        ) : (
          <span>Veri bekleniyor</span>
        )}
      </div>
    </div>
  );
}

export function Trends() {
  const [range, setRange] = useState<RangeKey>('5m');
  return (
    <div className="page">
      <header className="page-head">
        <div>
          <h1 className="t-title">Grafikler</h1>
          <div className="dim">Değer okumak için fareyi grafiğin üzerinde gezdirin</div>
        </div>
        <ConnectionBadge />
      </header>
      <div style={{ marginBottom: 20, display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
        <Segmented label="Zaman aralığı" value={range} onChange={setRange} options={RANGES.map(({ value, label }) => ({ value, label }))} />
        {range === '24h' ? <span className="t-small dim">24 saatlik görünüm dakikalık ortalamalardan çizilir; tarayıcı kapatılsa da saklanır.</span> : null}
      </div>
      <div className="grid two-col">
        {METRIC_ORDER.map((k) => (
          <MetricChart key={k} metric={k} range={range} />
        ))}
      </div>
    </div>
  );
}
