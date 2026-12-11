import { useMemo, useState } from 'react';

import type { Severity } from '@/domain/types';
import type { Point } from '@/store/live';
import { clock } from '@/utils/format';

import { useWidth } from '~/hooks/useWidth';

export interface Guide {
  value: number;
  severity: Severity;
  label: string;
}

export interface LineChartProps {
  points: Point[];
  /** Görünen zaman aralığı (ms) */
  ms: number;
  domain: [number, number];
  guides?: Guide[];
  color?: string;
  height?: number;
  format: (v: number) => string;
  unit: string;
  showSeconds?: boolean;
}

const PAD = { l: 44, r: 12, t: 12, b: 24 };

/** Eşik çizgili, fareyle değer okunabilen zaman serisi grafiği. */
export function LineChart({ points, ms, domain, guides = [], color = 'var(--chalk)', height = 180, format, unit, showSeconds = true }: LineChartProps) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);

  const geo = useMemo(() => {
    const end = points.at(-1)?.t ?? Date.now();
    const start = end - ms;
    const xEnd = end;
    let lo = domain[0];
    let hi = domain[1];
    for (const p of points) {
      lo = Math.min(lo, p.v);
      hi = Math.max(hi, p.v);
    }
    for (const g of guides) hi = Math.max(hi, g.value * 1.04);
    const pad = (hi - lo) * 0.06 || 1;
    lo -= pad;
    hi += pad;
    const w = Math.max(1, width - PAD.l - PAD.r);
    const h = height - PAD.t - PAD.b;
    const x = (t: number) => PAD.l + ((t - start) / (xEnd - start)) * w;
    const y = (v: number) => PAD.t + (1 - (v - lo) / (hi - lo)) * h;
    return { start, end, xEnd, lo, hi, x, y, w, h };
  }, [points, ms, domain, guides, width, height]);

  const path = points.map((p, i) => `${i === 0 ? 'M' : 'L'}${geo.x(p.t).toFixed(1)},${geo.y(p.v).toFixed(1)}`).join('');
  const area = points.length > 1 ? `${path}L${geo.x(points.at(-1)!.t).toFixed(1)},${PAD.t + geo.h}L${geo.x(points[0]!.t).toFixed(1)},${PAD.t + geo.h}Z` : '';
  const ticks = Array.from({ length: 4 }, (_, i) => geo.lo + ((geo.hi - geo.lo) * (i + 0.5)) / 4);
  const hp = hover !== null ? points[hover] : undefined;
  const last = points.at(-1);

  const onMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!points.length) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const t = geo.start + ((e.clientX - rect.left - PAD.l) / geo.w) * (geo.xEnd - geo.start);
    let best = 0;
    let lo = 0;
    let hi = points.length - 1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (points[mid]!.t < t) lo = mid + 1;
      else hi = mid - 1;
    }
    best = Math.min(points.length - 1, Math.max(0, lo));
    if (best > 0 && Math.abs(points[best - 1]!.t - t) < Math.abs(points[best]!.t - t)) best -= 1;
    setHover(best);
  };

  return (
    <div ref={ref} style={{ position: 'relative', height }}>
      {width > 0 ? (
        <svg width={width} height={height} onPointerMove={onMove} onPointerLeave={() => setHover(null)} style={{ display: 'block', touchAction: 'none' }}>
          {ticks.map((v) => (
            <g key={v}>
              <line x1={PAD.l} x2={PAD.l + geo.w} y1={geo.y(v)} y2={geo.y(v)} stroke="var(--line)" strokeWidth={1} />
              <text x={PAD.l - 8} y={geo.y(v) + 4} fontSize={10} fill="var(--text-faint)" textAnchor="end" className="tabular">
                {format(v)}
              </text>
            </g>
          ))}
          {guides.map((g) => (
            <g key={g.label}>
              <line x1={PAD.l} x2={PAD.l + geo.w} y1={geo.y(g.value)} y2={geo.y(g.value)} stroke={`var(--${g.severity})`} strokeDasharray="5 4" strokeWidth={1.2} />
              <text x={PAD.l + geo.w - 2} y={geo.y(g.value) - 4} fontSize={10} fill={`var(--${g.severity})`} textAnchor="end" fontWeight={500}>
                {g.label} {format(g.value)}
              </text>
            </g>
          ))}
          {area ? <path d={area} fill={color} opacity={0.08} /> : null}
          <path d={path} fill="none" stroke={color} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
          {last ? <circle cx={geo.x(last.t)} cy={geo.y(last.v)} r={3.5} fill={color} /> : null}
          <text x={PAD.l} y={height - 6} fontSize={10} fill="var(--text-faint)" className="tabular">
            {clock(geo.start, showSeconds)}
          </text>
          <text x={PAD.l + geo.w} y={height - 6} fontSize={10} fill="var(--text-faint)" textAnchor="end" className="tabular">
            {clock(geo.xEnd, showSeconds)}
          </text>
          {hp ? (
            <g>
              <line x1={geo.x(hp.t)} x2={geo.x(hp.t)} y1={PAD.t} y2={PAD.t + geo.h} stroke="var(--text-faint)" strokeWidth={1} />
              <circle cx={geo.x(hp.t)} cy={geo.y(hp.v)} r={4.5} fill={color} stroke="var(--surface)" strokeWidth={2} />
            </g>
          ) : null}
        </svg>
      ) : null}
      {hp ? (
        <div
          className="t-small tabular"
          style={{
            position: 'absolute',
            top: 0,
            left: Math.min(Math.max(geo.x(hp.t) - 60, 0), width - 120),
            width: 120,
            textAlign: 'center',
            padding: '4px 8px',
            borderRadius: 8,
            background: 'var(--raised)',
            border: '1px solid var(--line)',
            pointerEvents: 'none',
          }}
        >
          <span className="semibold">
            {format(hp.v)} {unit}
          </span>
          <span className="faint"> · {clock(hp.t, showSeconds)}</span>
        </div>
      ) : null}
      {!points.length ? (
        <div className="t-small faint" style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center' }}>
          Bu aralıkta veri yok
        </div>
      ) : null}
    </div>
  );
}

/** Ölçüm kartlarındaki küçük eğilim çizgisi. */
export function Sparkline({ points, color = 'var(--chalk)', height = 34 }: { points: Point[]; color?: string; height?: number }) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const pts = points.slice(-90);
  let d = '';
  if (pts.length > 1 && width > 0) {
    let lo = Infinity;
    let hi = -Infinity;
    for (const p of pts) {
      lo = Math.min(lo, p.v);
      hi = Math.max(hi, p.v);
    }
    const span = hi - lo || 1;
    const t0 = pts[0]!.t;
    const tspan = pts.at(-1)!.t - t0 || 1;
    d = pts.map((p, i) => `${i ? 'L' : 'M'}${(((p.t - t0) / tspan) * (width - 2) + 1).toFixed(1)},${(height - 2 - ((p.v - lo) / span) * (height - 4)).toFixed(1)}`).join('');
  }
  return (
    <div ref={ref} style={{ height }}>
      {d ? (
        <svg width={width} height={height} aria-hidden="true" style={{ display: 'block' }}>
          <path d={d} fill="none" stroke={color} strokeWidth={1.6} strokeLinejoin="round" strokeLinecap="round" />
        </svg>
      ) : null}
    </div>
  );
}
