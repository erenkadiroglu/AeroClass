import type { Advice } from '@/domain/evaluate';
import { formatValue, METRICS } from '@/domain/metrics';
import { faultsText, nodeFaults } from '@/domain/firmware';
import type { NodeSummary } from '@/domain/nodes';
import { NODE_STATE_TEXT } from '@/domain/roomplan';
import type { MetricKey, Severity } from '@/domain/types';
import type { Point } from '@/store/live';
import { ago, duration, num } from '@/utils/format';

import { Icon } from './Icon';
import { Sparkline } from './LineChart';
import { toneVar } from './RoomPlan';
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
export function MetricCard({
  metric,
  value,
  severity,
  history,
  note,
  target,
  missing,
}: {
  metric: MetricKey;
  value?: number;
  severity?: Severity;
  history: Point[];
  note?: string;
  /** Hedef aralık ("Hedef: 1.000 ppm altı") */
  target?: string;
  /** Değer yokken nedeni ("Sol düğüm çevrimdışı") */
  missing?: string;
}) {
  const m = METRICS[metric];
  const color = severity ? sevColor(severity) : 'var(--chalk)';
  return (
    <a
      href={`#/olcum/${metric}`}
      className="card"
      style={{ padding: 14, display: 'flex', flexDirection: 'column', gap: 6, color: 'inherit', textDecoration: 'none' }}
      title={`${m.description}\nSensör: ${m.sensor}`}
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
      {value === undefined && missing ? (
        <span className="t-micro" style={{ color: 'var(--warning-ink)' }}>
          {missing}
        </span>
      ) : note || target ? (
        <span className="t-micro dim">{note ?? target}</span>
      ) : null}
      <span className="t-micro faint">{m.sensor}</span>
    </a>
  );
}

/** Sensör düğümleri (Sol, Orta, Sağ): durum, sensörler, son veri, Wi-Fi sinyali ve çalışma süresi. */
export function NodeList({ nodes, now }: { nodes: NodeSummary[]; now: number }) {
  return (
    <ul className="card flush node-list">
      {nodes.map((n) => {
        const st = NODE_STATE_TEXT[n.state];
        const color = toneVar(st.tone);
        const t = n.telemetry;
        const meta = [
          n.receivedAt ? `son veri ${ago(n.receivedAt, now)}` : undefined,
          t?.rssi !== undefined ? `${num(t.rssi)} dBm` : undefined,
          t?.uptime !== undefined ? `açık ${duration(t.uptime)}` : undefined,
          n.status?.fw ? `FW ${n.status.fw}` : undefined,
          n.status?.link === 'local' ? 'yerel broker' : undefined,
        ].filter(Boolean);
        const faults = n.state === 'online' ? nodeFaults(n) : [];
        return (
          <li key={n.id} className="list-row" aria-label={`${n.label} düğüm: ${st.value}. ${faults.length ? `Arıza: ${faultsText(faults)}. ` : ''}${meta.join(', ')}`}>
            <span className="node-dot" style={{ background: color }} />
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ display: 'flex', alignItems: 'baseline', gap: 8 }}>
                <span className="strong" style={{ flex: 1 }}>
                  {n.def ? `ESP32 · ${n.label}` : n.label}
                </span>
                <span className="t-micro strong" style={{ color: n.state === 'waiting' ? 'var(--text-dim)' : color }}>
                  {st.value}
                </span>
              </div>
              <div className="t-micro faint">{n.def ? n.def.sensors.join(' · ') : 'Tanımsız düğüm'}</div>
              {faults.length ? (
                <div className="t-micro strong" style={{ color: 'var(--warning)' }}>
                  Arıza: {faultsText(faults)}
                </div>
              ) : null}
              {meta.length ? <div className="t-micro dim tabular">{meta.join(' · ')}</div> : null}
            </div>
          </li>
        );
      })}
    </ul>
  );
}
