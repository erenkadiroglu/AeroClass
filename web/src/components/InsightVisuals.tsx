import type { InsightChart, InsightCompare } from '@/domain/insights';

import { useWidth } from '~/hooks/useWidth';

const MIN = 60_000;
const fmt = (v: number) => Math.round(v).toLocaleString('tr-TR');

/** Geçmiş ölçümler (dolgu + çizgi), bugünkü hızla devam ederse kesikli tahmin ve eşik çizgisi. */
export function ForecastChart({ chart, height = 140 }: { chart: InsightChart; height?: number }) {
  const [ref, w] = useWidth<HTMLDivElement>();
  const pts = chart.points;
  const proj = chart.projection;
  const t0 = pts[0]!.t;
  const tNow = pts.at(-1)!.t;
  const t1 = Math.max(tNow, proj?.at(-1)?.t ?? tNow);
  const values = [...pts.map((p) => p.v), ...(proj ?? []).map((p) => p.v), ...(chart.threshold !== undefined ? [chart.threshold] : [])];
  let lo = Math.min(...values);
  let hi = Math.max(...values);
  const pad = Math.max(20, (hi - lo) * 0.12);
  lo -= pad;
  hi += pad;
  if (chart.minSpan !== undefined && hi - lo < chart.minSpan) {
    const mid = (hi + lo) / 2;
    lo = mid - chart.minSpan / 2;
    hi = mid + chart.minSpan / 2;
  }
  const top = 20;
  const bottom = 6;
  const x = (t: number) => ((t - t0) / Math.max(1, t1 - t0)) * w;
  const y = (v: number) => top + (1 - (v - lo) / Math.max(1, hi - lo)) * (height - top - bottom);
  const line = pts.map((p, i) => `${i ? 'L' : 'M'}${x(p.t).toFixed(1)},${y(p.v).toFixed(1)}`).join('');
  const area = `${line}L${x(tNow).toFixed(1)},${height}L${x(t0).toFixed(1)},${height}Z`;
  const crosses = proj && chart.threshold !== undefined && proj.at(-1)!.v >= chart.threshold;
  const projColor = crosses ? 'var(--serious)' : 'var(--text-faint)';
  const ahead = proj ? Math.round((proj.at(-1)!.t - tNow) / MIN) : 0;
  const span = Math.round((tNow - t0) / MIN);
  return (
    <div ref={ref} role="img" aria-label={`Son ${span} dakikanın grafiği${proj ? `, ${ahead} dakika ilerisi için tahmin` : ''}`}>
      {w > 0 ? (
        <svg width={w} height={height} style={{ display: 'block', overflow: 'visible' }}>
          <defs>
            <linearGradient id="fc-fill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="var(--accent)" stopOpacity={0.18} />
              <stop offset="1" stopColor="var(--accent)" stopOpacity={0} />
            </linearGradient>
          </defs>
          {chart.threshold !== undefined ? (
            <>
              <line x1={0} x2={w} y1={y(chart.threshold)} y2={y(chart.threshold)} stroke="var(--serious)" strokeOpacity={0.55} strokeDasharray="4 4" />
            </>
          ) : null}
          <path d={area} fill="url(#fc-fill)" />
          <path d={line} stroke="var(--accent)" strokeWidth={2.2} fill="none" strokeLinejoin="round" strokeLinecap="round" />
          {proj ? (
            <path d={`M${x(proj[0]!.t)},${y(proj[0]!.v)}L${x(proj.at(-1)!.t)},${y(proj.at(-1)!.v)}`} stroke={projColor} strokeWidth={2} strokeDasharray="5 5" strokeLinecap="round" />
          ) : null}
          <circle cx={x(tNow)} cy={y(pts.at(-1)!.v)} r={4.5} fill="var(--surface)" stroke="var(--accent)" strokeWidth={2.2} />
          {chart.threshold !== undefined ? (
            <>
              <rect x={0} y={y(chart.threshold) - 18} width={(chart.thresholdLabel ?? fmt(chart.threshold)).length * 6.4 + 8} height={14} fill="var(--surface)" />
              <text x={0} y={y(chart.threshold) - 7} fontSize={11} fontWeight={500} fill="var(--serious)">
                {chart.thresholdLabel ?? fmt(chart.threshold)}
              </text>
            </>
          ) : null}
        </svg>
      ) : (
        <div style={{ height }} />
      )}
      <div className="fc-axis">
        <span>−{span} dk</span>
        {proj && w > 0 ? <span style={{ position: 'absolute', left: Math.max(0, x(tNow) - 14) }}>şimdi</span> : <span>şimdi</span>}
        {proj ? <span style={{ color: projColor }}>+{ahead} dk</span> : null}
      </div>
    </div>
  );
}

/** Önce / sonra çubukları */
export function CompareBars({ items }: { items: InsightCompare[] }) {
  const max = Math.max(1, ...items.map((i) => i.value));
  return (
    <div className="ins-bars">
      {items.map((it, i) => (
        <div key={it.label} className="ins-bar" style={{ gridTemplateColumns: '110px 1fr 80px' }}>
          <span className="dim">{it.label}</span>
          <span className="ins-track" style={{ height: 10 }}>
            <span style={{ width: `${Math.max(4, (it.value / max) * 100)}%`, background: i === 0 ? 'var(--bar-muted)' : 'var(--ink)' }} />
          </span>
          <span className="strong tabular" style={{ textAlign: 'right' }}>
            {it.display}
          </span>
        </div>
      ))}
    </div>
  );
}
