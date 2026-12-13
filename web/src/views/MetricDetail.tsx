import { useState } from 'react';

import { formatValue, metricGuides, metricNoGuideText, METRICS, metricTarget, metricValues } from '@/domain/metrics';
import { compareNodes, HVAC_TEXT, hvacMode, nodeLabel, roomReference } from '@/domain/nodes';
import type { MetricKey, SensorMetricKey } from '@/domain/types';
import { useMissingReason } from '@/hooks/useMissing';
import { useNow } from '@/hooks/useNow';
import { RANGES, useSeries, type RangeKey } from '@/hooks/useSeries';
import { useOccupancy } from '@/hooks/useOccupancy';
import { useLive } from '@/store/live';
import { ago, clock } from '@/utils/format';

import { Icon } from '~/components/Icon';
import { ConnectionBadge, Section, Segmented, StatusTag } from '~/components/ui';
import { useSettings } from '~/store/settings';

import { MetricChart } from './Trends';

/** Mobildeki ölçüm detay ekranı (`metric/[key]`): açıklama, grafik, sınırlar ve son değerler. */
export function MetricDetail({ metricKey }: { metricKey?: string }) {
  const metric = (metricKey && metricKey in METRICS ? metricKey : 'co2') as MetricKey;
  const def = METRICS[metric];
  const [range, setRange] = useState<RangeKey>('30m');
  const thresholds = useSettings((s) => s.thresholds);
  const t = useLive((s) => s.telemetry);
  const people = useOccupancy().people;
  const severity = useLive((s) => s.evaluation?.metric[metric]);
  const value = metricValues(t, people)[metric];
  const { points } = useSeries(metric, range);
  const recent = points.slice(-8).reverse();
  const now = useNow(1000);
  const sensors = useLive((s) => s.sensors);
  const missingReason = useMissingReason();
  const nodeRows =
    metric === 'people'
      ? []
      : Object.keys(sensors)
          .filter((id) => Number.isFinite(sensors[id]!.telemetry[metric as SensorMetricKey] as number))
          .sort(compareNodes)
          .map((id) => ({ id, v: sensors[id]!.telemetry[metric as SensorMetricKey] as number, at: sensors[id]!.receivedAt }));
  const guides = metricGuides(metric, thresholds);
  const hvac = metric === 'ductTemp' ? hvacMode(t?.ductTemp, roomReference(t)) : undefined;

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
          {value === undefined ? (
            <div className="t-small strong" style={{ color: 'var(--warning-ink)' }}>
              Veri yok: {missingReason(metric)}
            </div>
          ) : null}
          {metricTarget(metric, thresholds) ? (
            <span className="ins-target" style={{ alignSelf: 'flex-start' }}>
              <Icon name="bullseye-arrow" size={15} />
              {metricTarget(metric, thresholds)}
            </span>
          ) : null}
          <div className="dim">{def.description}</div>
          <div className="t-small faint">Sensör: {def.sensor}</div>
          <Segmented label="Zaman aralığı" value={range} onChange={setRange} options={RANGES.map(({ value, label }) => ({ value, label }))} />
          <MetricChart metric={metric} range={range} height={260} link={false} />
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 28 }}>
          {nodeRows.length > 1 ? (
            <Section
              title="Düğümlere göre"
              hint={metric === 'co2' || metric === 'noise' ? 'Panelde en kötü (en yüksek) değer gösterilir' : 'Panelde düğümlerin ortalaması gösterilir'}
            >
              <div className="card flush">
                {nodeRows.map((r) => (
                  <div key={r.id} className="list-row" style={{ display: 'flex', justifyContent: 'space-between', padding: '9px 16px' }}>
                    <span className="t-small dim">
                      {nodeLabel(r.id)} · {ago(r.at, now)}
                    </span>
                    <span className="t-small strong tabular">
                      {formatValue(metric, r.v)} {def.unit}
                    </span>
                  </div>
                ))}
              </div>
            </Section>
          ) : null}
          <Section title="Sınırlar" hint={metricTarget(metric, thresholds)}>
            <div className="card" style={{ paddingTop: 6, paddingBottom: 6 }}>
              {guides.length === 0 ? (
                <p className="t-small dim" style={{ margin: '8px 0' }}>
                  {metricNoGuideText(metric)}
                  {hvac ? ` Şu an: ${HVAC_TEXT[hvac]}.` : ''}
                </p>
              ) : null}
              {guides.map((g) => (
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
