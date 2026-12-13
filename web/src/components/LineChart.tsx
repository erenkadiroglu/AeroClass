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

/** Aynı eksende çizilen ek seri (ör. Sol/Orta/Sağ düğümlerin ayrı ölçümleri). */
export interface ChartSeries {
  key: string;
  label: string;
  color: string;
  points: Point[];
}

/** Sağ eksende çizilen ikinci ölçüm (ör. kişi sayısı × CO₂). Kesikli çizgiyle gösterilir. */
export interface SecondarySeries {
  label: string;
  color: string;
  points: Point[];
  domain: [number, number];
  unit: string;
  format: (v: number) => string;
}

export interface LineChartProps {
  points: Point[];
  /** Görünen zaman aralığı (ms) */
  ms: number;
  domain: [number, number];
  guides?: Guide[];
  /** Yeşil "iyi aralık" şeridi (alt–üst; tanımsız uç grafiğin kenarına uzanır) */
  band?: { min?: number; max?: number };
  color?: string;
  height?: number;
  format: (v: number) => string;
  unit: string;
  showSeconds?: boolean;
  /** Verilirse ana çizginin yerine bu seriler çizilir (aynı eksen, ayrı renkler). */
  series?: ChartSeries[];
  secondary?: SecondarySeries;
}

const PAD = { l: 44, r: 12, t: 12, b: 24 };

function extent(lists: Point[][], domain: [number, number], extra: number[] = []): [number, number] {
  let lo = domain[0];
  let hi = domain[1];
  for (const l of lists)
    for (const p of l) {
      lo = Math.min(lo, p.v);
      hi = Math.max(hi, p.v);
    }
  for (const v of extra) hi = Math.max(hi, v * 1.04);
  const pad = (hi - lo) * 0.06 || 1;
  return [lo - pad, hi + pad];
}

function nearest(points: Point[], t: number): Point | undefined {
  if (!points.length) return undefined;
  let lo = 0;
  let hi = points.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (points[mid]!.t < t) lo = mid + 1;
    else hi = mid - 1;
  }
  let best = Math.min(points.length - 1, Math.max(0, lo));
  if (best > 0 && Math.abs(points[best - 1]!.t - t) < Math.abs(points[best]!.t - t)) best -= 1;
  return points[best];
}

/** Eşik çizgili, fareyle değer okunabilen zaman serisi grafiği; çok serili ve iki eksenli çizebilir. */
export function LineChart({
  points,
  ms,
  domain,
  guides = [],
  band,
  color = 'var(--chalk)',
  height = 180,
  format,
  unit,
  showSeconds = true,
  series,
  secondary,
}: LineChartProps) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [hoverT, setHoverT] = useState<number | null>(null);
  const lines: ChartSeries[] = series?.length ? series : [{ key: 'main', label: '', color, points }];
  const multi = !!series?.length;
  const padR = secondary ? 44 : PAD.r;
  // İkinci eksen varken eşik çizgileri karışıklık yaratır; karşılaştırmada çizilmez.
  const shownGuides = secondary ? [] : guides;

  const geo = useMemo(() => {
    const end = Math.max(...lines.map((l) => l.points.at(-1)?.t ?? 0), secondary?.points.at(-1)?.t ?? 0) || Date.now();
    const start = end - ms;
    const [lo, hi] = extent(
      lines.map((l) => l.points),
      domain,
      shownGuides.map((g) => g.value),
    );
    const [lo2, hi2] = secondary ? extent([secondary.points], secondary.domain) : [0, 1];
    const w = Math.max(1, width - PAD.l - padR);
    const h = height - PAD.t - PAD.b;
    const x = (t: number) => PAD.l + ((t - start) / (end - start)) * w;
    const y = (v: number) => PAD.t + (1 - (v - lo) / (hi - lo)) * h;
    const y2 = (v: number) => PAD.t + (1 - (v - lo2) / (hi2 - lo2)) * h;
    return { start, end, lo, hi, lo2, hi2, x, y, y2, w, h };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [points, series, secondary, ms, domain, guides, width, height, padR]);

  const pathOf = (pts: Point[], fy: (v: number) => number) => pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${geo.x(p.t).toFixed(1)},${fy(p.v).toFixed(1)}`).join('');
  const main = lines[0]!.points;
  const area =
    !multi && main.length > 1 ? `${pathOf(main, geo.y)}L${geo.x(main.at(-1)!.t).toFixed(1)},${PAD.t + geo.h}L${geo.x(main[0]!.t).toFixed(1)},${PAD.t + geo.h}Z` : '';
  const ticks = Array.from({ length: 4 }, (_, i) => geo.lo + ((geo.hi - geo.lo) * (i + 0.5)) / 4);
  const ticks2 = secondary ? Array.from({ length: 4 }, (_, i) => geo.lo2 + ((geo.hi2 - geo.lo2) * (i + 0.5)) / 4) : [];
  const hasData = lines.some((l) => l.points.length) || !!secondary?.points.length;

  const rows =
    hoverT === null
      ? []
      : [
          ...lines.map((l) => ({ key: l.key, label: l.label, color: l.color, p: nearest(l.points, hoverT), fmt: format, unit, fy: geo.y })),
          ...(secondary
            ? [{ key: 'sec', label: secondary.label, color: secondary.color, p: nearest(secondary.points, hoverT), fmt: secondary.format, unit: secondary.unit, fy: geo.y2 }]
            : []),
        ].filter((r) => r.p);
  const at = rows[0]?.p?.t;
  const tipW = rows.length > 1 ? 170 : 130;

  const onMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!hasData) return;
    const rect = e.currentTarget.getBoundingClientRect();
    setHoverT(geo.start + ((e.clientX - rect.left - PAD.l) / geo.w) * (geo.end - geo.start));
  };

  return (
    <div ref={ref} style={{ position: 'relative', height }}>
      {width > 0 ? (
        <svg width={width} height={height} onPointerMove={onMove} onPointerLeave={() => setHoverT(null)} style={{ display: 'block', touchAction: 'none' }}>
          {ticks.map((v) => (
            <g key={v}>
              <line x1={PAD.l} x2={PAD.l + geo.w} y1={geo.y(v)} y2={geo.y(v)} stroke="var(--line)" strokeWidth={1} />
              <text x={PAD.l - 8} y={geo.y(v) + 4} fontSize={10} fill={secondary ? lines[0]!.color : 'var(--text-faint)'} textAnchor="end" className="tabular">
                {format(v)}
              </text>
            </g>
          ))}
          {secondary
            ? ticks2.map((v) => (
                <text key={`s${v}`} x={PAD.l + geo.w + 8} y={geo.y2(v) + 4} fontSize={10} fill={secondary.color} className="tabular">
                  {secondary.format(v)}
                </text>
              ))
            : null}
          {band && !secondary
            ? (() => {
                const top = geo.y(Math.min(geo.hi, band.max ?? geo.hi));
                const bottom = geo.y(Math.max(geo.lo, band.min ?? geo.lo));
                if (bottom - top < 2) return null;
                return (
                  <rect x={PAD.l} width={geo.w} y={top} height={bottom - top} fill="var(--good)" opacity={0.09} />
                );
              })()
            : null}
          {shownGuides.map((g) => (
            <g key={g.label}>
              <line x1={PAD.l} x2={PAD.l + geo.w} y1={geo.y(g.value)} y2={geo.y(g.value)} stroke={`var(--${g.severity})`} strokeDasharray="5 4" strokeWidth={1.2} />
              <text
                x={PAD.l + geo.w - 2}
                y={geo.y(g.value) - 4}
                fontSize={10}
                fill={`var(--${g.severity})`}
                textAnchor="end"
                fontWeight={600}
                stroke="var(--surface)"
                strokeWidth={3}
                paintOrder="stroke"
              >
                {g.label} {format(g.value)}
              </text>
            </g>
          ))}
          {/* Yeşil şerit varken çizginin altı boyanmaz (iki dolgu üst üste binip gri görünmesin) */}
          {area && !band ? <path d={area} fill={lines[0]!.color} opacity={0.08} /> : null}
          {secondary && secondary.points.length ? (
            <path d={pathOf(secondary.points, geo.y2)} fill="none" stroke={secondary.color} strokeWidth={2} strokeDasharray="6 3" strokeLinejoin="round" strokeLinecap="round" />
          ) : null}
          {lines.map((l) => (
            <path key={l.key} d={pathOf(l.points, geo.y)} fill="none" stroke={l.color} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
          ))}
          {hoverT === null
            ? lines.map((l) => {
                const p = l.points.at(-1);
                return p ? <circle key={`e${l.key}`} cx={geo.x(p.t)} cy={geo.y(p.v)} r={3.5} fill={l.color} /> : null;
              })
            : null}
          <text x={PAD.l} y={height - 6} fontSize={10} fill="var(--text-faint)" className="tabular">
            {clock(geo.start, showSeconds)}
          </text>
          <text x={PAD.l + geo.w} y={height - 6} fontSize={10} fill="var(--text-faint)" textAnchor="end" className="tabular">
            {clock(geo.end, showSeconds)}
          </text>
          {at !== undefined ? (
            <g>
              <line x1={geo.x(at)} x2={geo.x(at)} y1={PAD.t} y2={PAD.t + geo.h} stroke="var(--text-faint)" strokeWidth={1} />
              {rows.map((r) => (
                <circle key={r.key} cx={geo.x(r.p!.t)} cy={r.fy(r.p!.v)} r={4.5} fill={r.color} stroke="var(--surface)" strokeWidth={2} />
              ))}
            </g>
          ) : null}
        </svg>
      ) : null}
      {at !== undefined ? (
        <div className="chart-tip t-small tabular" style={{ left: Math.min(Math.max(geo.x(at) - tipW / 2, 0), width - tipW), width: tipW }}>
          {rows.map((r) => (
            <div key={r.key} style={{ display: 'flex', alignItems: 'center', gap: 6, justifyContent: rows.length > 1 ? 'flex-start' : 'center' }}>
              {rows.length > 1 ? <span className="node-dot" style={{ background: r.color }} /> : null}
              <span className="semibold">
                {r.label ? `${r.label} ` : ''}
                {r.fmt(r.p!.v)} {r.unit}
              </span>
            </div>
          ))}
          <div className="faint" style={{ textAlign: rows.length > 1 ? 'left' : 'center' }}>
            {clock(at, showSeconds)}
          </div>
        </div>
      ) : null}
      {!hasData ? (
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
