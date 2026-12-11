import { useState } from 'react';

import { formatValue, metricGuides, METRICS } from '@/domain/metrics';
import type { MetricKey } from '@/domain/types';
import { RANGES, useSeries, type RangeKey } from '@/hooks/useSeries';
import { useOccupancy } from '@/hooks/useOccupancy';
import { useLive } from '@/store/live';
import { clock } from '@/utils/format';

import { ConnectionBadge, Section, Segmented, StatusTag } from '~/components/ui';
import { useSettings } from '~/store/settings';

import { MetricChart } from './Trends';

/** Mobildeki ölçüm detay ekranı (`metric/[key]`): açıklama, grafik, eşikler ve son değerler. */
export function MetricDetail({ metricKey }: { metricKey?: string }) {
  const metric = (metricKey && metricKey in METRICS ? metricKey : 'co2') as MetricKey;
  const def = METRICS[metric];
  const [range, setRange] = useState<RangeKey>('30m');
  const thresholds = useSettings((s) => s.thresholds);
  const t = useLive((s) => s.telemetry);
  const people = useOccupancy().people;
  const severity = useLive((s) => s.evaluation?.metric[metric]);
  const value = metric === 'people' ? people : t?.[metric];
  const { points } = useSeries(metric, range);
  const recent = points.slice(-8).reverse();

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <a href="#/panel" className="t-small" style={{ fontWeight: 500 }}>
            ← Panel
          </a>
          <h1 className="t-title">{def.label}</h1>
        </div>
        <ConnectionBadge />
      </header>

      <div className="grid dash-top" style={{ alignItems: 'start' }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 16, flexWrap: 'wrap' }}>
            <span className="t-display tabular">
              {formatValue(metric, value)}
              <span className="t-title dim"> {def.unit}</span>
            </span>
            {severity ? <StatusTag severity={severity} /> : null}
          </div>
          <div className="dim">{def.description}</div>
          <div className="t-small faint">Sensör: {def.sensor}</div>
          <Segmented label="Zaman aralığı" value={range} onChange={setRange} options={RANGES.map(({ value, label }) => ({ value, label }))} />
          <MetricChart metric={metric} range={range} height={260} link={false} />
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 28 }}>
          <Section title="Eşikler">
            <div className="card" style={{ paddingTop: 6, paddingBottom: 6 }}>
              {metricGuides(metric, thresholds).map((g) => (
                <div key={g.label} className="list-row" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '10px 0' }}>
                  <StatusTag severity={g.severity} label={g.label} compact />
                  <span className="strong tabular">
                    {formatValue(metric, g.value)} {def.unit}
                  </span>
                </div>
              ))}
            </div>
          </Section>
          <Section title="Son değerler">
            <div className="card flush">
              {recent.length === 0 ? (
                <div className="faint" style={{ padding: 14 }}>
                  Veri yok
                </div>
              ) : (
                recent.map((p) => (
                  <div key={p.t} className="list-row" style={{ display: 'flex', justifyContent: 'space-between', padding: '9px 16px' }}>
                    <span className="t-small dim tabular">{clock(p.t)}</span>
                    <span className="t-small strong tabular">
                      {formatValue(metric, p.v)} {def.unit}
                    </span>
                  </div>
                ))
              )}
            </div>
          </Section>
        </div>
      </div>
    </div>
  );
}
