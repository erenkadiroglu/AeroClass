import { useMemo, useState } from 'react';

import { alignSeries, COMPARE_PRESETS, correlation, correlationText, slopeText, toCsv, TREND_ICON, TREND_TEXT, type SeriesAnalysis } from '@/domain/analysis';
import { combineText, formatValue, METRIC_ORDER, metricGoodBand, metricGuides, METRICS, metricTarget, metricValues } from '@/domain/metrics';
import type { MetricKey } from '@/domain/types';
import { useOccupancy } from '@/hooks/useOccupancy';
import { RANGES, useNodeSeries, useSeries, type RangeKey } from '@/hooks/useSeries';
import { useLive } from '@/store/live';
import { num } from '@/utils/format';

import { Icon } from '~/components/Icon';
import { LineChart, type ChartSeries } from '~/components/LineChart';
import { ConnectionBadge, Segmented, sevColor, StatusTag } from '~/components/ui';
import { useSettings } from '~/store/settings';

const SERIES_COLORS = ['var(--series-1)', 'var(--series-2)', 'var(--series-3)'];

/** "+45 ppm / 10 dk" gibi işaretli eğim. */
/** Aralık analizi: en düşük / ortalama / en yüksek, eğilim, değişim hızı ve eşik dışında geçen süre. */
export function AnalysisGrid({ metric, analysis }: { metric: MetricKey; analysis?: SeriesAnalysis }) {
  const def = METRICS[metric];
  const a = analysis;
  const fv = (v?: number) => `${formatValue(metric, v)} ${def.unit}`.trim();
  const outColor = a?.outShare === undefined ? 'var(--text-dim)' : a.outShare === 0 ? 'var(--good)' : a.outShare < 0.25 ? 'var(--warning)' : 'var(--serious)';
  const cell = (label: string, value: string, lead?: React.ReactNode, title?: string) => (
    <div title={title}>
      <div className="t-micro dim">{label}</div>
      <div className="t-small strong tabular">
        {lead}
        {value}
      </div>
    </div>
  );
  if (!a) return <div className="t-small dim">Veri bekleniyor</div>;
  return (
    <div className="stat-grid">
      {cell('En düşük', fv(a.min))}
      {cell('Ortalama', fv(a.avg))}
      {cell('En yüksek', fv(a.max))}
      {cell('Eğilim', TREND_TEXT[a.trend], <Icon name={TREND_ICON[a.trend]} size={16} color="var(--text-dim)" />, 'Aralıktaki doğrusal eğilim')}
      {cell('Değişim hızı', a.n > 1 ? slopeText(metric, a) : '—')}
      {a.outShare !== undefined
        ? cell(
            'İyi aralık dışında',
            `%${num(a.outShare * 100)}${a.exceedances ? ` · ${a.exceedances} kez` : ''}`,
            <span className="node-dot" style={{ background: outColor }} />,
            'Seçili sürenin ne kadarında ölçüm iyi aralığın dışındaydı; kaç kez dışarı çıktı',
          )
        : cell('Değişim', `${formatValue(metric, a.last - a.first)} ${def.unit}`)}
    </div>
  );
}

export function SeriesLegend({ items }: { items: { key: string; label: string; color: string; dashed?: boolean }[] }) {
  return (
    <div className="series-legend">
      {items.map((i) => (
        <span key={i.key}>
          <i className={i.dashed ? 'dashed' : undefined} style={{ color: i.color }} />
          {i.label}
        </span>
      ))}
    </div>
  );
}

/**
 * Bir ölçümün eşik çizgili grafiği ve aralık analizi (mobildeki `MetricChart`). Ölçüm birden çok düğümden
 * geliyorsa (ör. Sol ve Sağ CO₂) "Düğümler" düğmesi her düğümü ayrı çizgiyle gösterir.
 */
/** `bare`: başlık satırı (ad, anlık değer) gizlenir; değer zaten sayfada büyük gösteriliyorsa (Kişi sayımı) kullanılır. */
export function MetricChart({ metric, range, height = 180, link = true, bare = false }: { metric: MetricKey; range: RangeKey; height?: number; link?: boolean; bare?: boolean }) {
  const m = METRICS[metric];
  const thresholds = useSettings((s) => s.thresholds);
  const severity = useLive((s) => s.evaluation?.metric[metric]);
  const t = useLive((s) => s.telemetry);
  const people = useOccupancy().people;
  const { points, ms, analysis } = useSeries(metric, range);
  const nodeSeries = useNodeSeries(metric, range);
  const [split, setSplit] = useState(false);
  const canSplit = nodeSeries.length >= 2;
  const series: ChartSeries[] | undefined =
    split && canSplit ? nodeSeries.map((s, i) => ({ key: s.node, label: s.label, color: SERIES_COLORS[i % 3]!, points: s.points })) : undefined;
  const value = metricValues(t, people)[metric];
  const fmt = (v: number) => formatValue(metric, v);
  const band = metricGoodBand(metric, thresholds);

  return (
    <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div style={{ display: bare ? 'none' : 'flex', alignItems: 'center', gap: 10 }}>
        <Icon name={m.icon} size={20} color="var(--text-dim)" />
        <div style={{ flex: 1, minWidth: 0 }}>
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
      {canSplit ? (
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, justifyContent: 'space-between', minHeight: 26 }}>
          {series ? <SeriesLegend items={series} /> : <span className="t-micro faint">{combineText(metric, nodeSeries.length)}</span>}
          <button type="button" className="pill-toggle" aria-pressed={split} onClick={() => setSplit((v) => !v)} title="Her düğümü ayrı çizgiyle göster">
            <Icon name="chart-multiline" size={14} /> Düğümler
          </button>
        </div>
      ) : null}
      <LineChart
        points={points}
        ms={ms}
        domain={m.domain}
        guides={metricGuides(metric, thresholds)}
        band={band}
        color={severity ? sevColor(severity) : 'var(--chalk)'}
        format={fmt}
        unit={m.unit}
        height={height}
        showSeconds={range === '5m'}
        series={series}
      />
      {band ? (
        <div className="band-key">
          <i />
          İyi aralık · {metricTarget(metric, thresholds)}
        </div>
      ) : null}
      <AnalysisGrid metric={metric} analysis={analysis} />
    </div>
  );
}

/** İki ölçümü aynı zaman ekseninde çizer (sol eksen düz, sağ eksen kesikli) ve ilişkilerini özetler. */
export function CompareChart({ range }: { range: RangeKey }) {
  const [key, setKey] = useState(COMPARE_PRESETS[0]!.key);
  const preset = COMPARE_PRESETS.find((p) => p.key === key)!;
  const A = METRICS[preset.a];
  const B = METRICS[preset.b];
  const sa = useSeries(preset.a, range);
  const sb = useSeries(preset.b, range);
  const r = useMemo(() => {
    const { x, y } = alignSeries(sa.points, sb.points, range === '24h' ? 5 * 60_000 : 30_000);
    return correlation(x, y);
  }, [sa.points, sb.points, range]);
  const colorA = 'var(--series-1)';
  const colorB = 'var(--series-3)';

  return (
    <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        <Icon name="chart-timeline-variant" size={20} color="var(--text-dim)" />
        <div className="strong" style={{ flex: 1 }}>
          Karşılaştırmalı analiz
        </div>
        <div role="group" aria-label="Karşılaştırılacak ölçümler" style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          {COMPARE_PRESETS.map((p) => (
            <button key={p.key} type="button" className="pill-toggle" aria-pressed={p.key === key} onClick={() => setKey(p.key)}>
              {p.label}
            </button>
          ))}
        </div>
      </div>
      <SeriesLegend
        items={[
          { key: 'a', label: `${A.label} · sol eksen`, color: colorA },
          { key: 'b', label: `${B.label} · sağ eksen`, color: colorB, dashed: true },
        ]}
      />
      <LineChart
        points={sa.points}
        ms={sa.ms}
        domain={A.domain}
        format={(v) => formatValue(preset.a, v)}
        unit={A.unit}
        height={230}
        showSeconds={range === '5m'}
        series={[{ key: 'a', label: A.label, color: colorA, points: sa.points }]}
        secondary={{ label: B.label, color: colorB, points: sb.points, domain: B.domain, unit: B.unit, format: (v) => formatValue(preset.b, v) }}
      />
      <div className="insight">
        <div className="t-small strong">
          {correlationText(r)}
          {r !== undefined ? <span className="dim" style={{ fontWeight: 400 }}>{`  (r = ${num(r, 2)})`}</span> : null}
        </div>
        <div className="t-small dim">{preset.hint}</div>
      </div>
    </div>
  );
}

/** Seçili aralıktaki tüm ölçümleri dakikalık ortalamalarla CSV olarak indirir (Excel'de doğrudan açılır). */
function useCsvDownload(range: RangeKey) {
  const history = useLive((s) => s.history);
  const minutely = useLive((s) => s.minutely);
  const roomName = useSettings((s) => s.roomName);
  return () => {
    const ms = RANGES.find((r) => r.value === range)!.ms;
    const columns = METRIC_ORDER.map((k) => {
      const src = range === '24h' ? [...minutely[k], ...history[k].slice(-1)] : history[k];
      const end = src.at(-1)?.t ?? Date.now();
      const def = METRICS[k];
      return { key: k, label: `${def.label}${def.unit ? ` (${def.unit})` : ''}`, decimals: def.decimals, points: src.filter((p) => p.t >= end - ms) };
    });
    // BOM: Excel Türkçe karakterleri doğru okusun
    const blob = new Blob(['﻿', toCsv(columns)], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const d = new Date();
    const pad = (n: number) => String(n).padStart(2, '0');
    const slug = roomName.toLocaleLowerCase('tr-TR').replace(/[^a-z0-9ğüşıöç]+/g, '-').replace(/^-|-$/g, '') || 'sinif';
    a.href = url;
    a.download = `aeroclass-${slug}-${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
}

export function Trends() {
  const [range, setRange] = useState<RangeKey>('5m');
  const download = useCsvDownload(range);
  return (
    <div className="page">
      <header className="page-head">
        <div>
          <h1 className="t-title">Grafikler ve analiz</h1>
          <div className="dim">Fareyi grafiğin üzerinde gezdirerek değer okuyun; eğilim ve iyi aralık dışı süre her grafiğin altında</div>
        </div>
        <button type="button" className="btn small" onClick={download} title="Seçili aralıktaki ölçümleri dakikalık ortalamalarla indir">
          <Icon name="download" size={18} /> CSV indir
        </button>
        <ConnectionBadge />
      </header>
      <div style={{ marginBottom: 20, display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
        <Segmented label="Zaman aralığı" value={range} onChange={setRange} options={RANGES.map(({ value, label }) => ({ value, label }))} />
        {range === '24h' ? <span className="t-small dim">24 saatlik görünüm dakikalık ortalamalardan çizilir; tarayıcı kapatılsa da saklanır.</span> : null}
      </div>
      <div style={{ marginBottom: 20 }}>
        <CompareChart range={range} />
      </div>
      <div className="grid two-col">
        {METRIC_ORDER.map((k) => (
          <MetricChart key={k} metric={k} range={range} />
        ))}
      </div>
    </div>
  );
}
