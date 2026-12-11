import type { Advice } from '@/domain/evaluate';
import { formatValue, METRICS } from '@/domain/metrics';
import type { FanState, MetricKey, Severity } from '@/domain/types';
import type { Point } from '@/store/live';
import { num } from '@/utils/format';

import { sendFanCommand } from '~/services/runtime';

import { Icon } from './Icon';
import { Sparkline } from './LineChart';
import { Segmented, sevColor, StatusTag } from './ui';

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
export function MetricCard({ metric, value, severity, history }: { metric: MetricKey; value?: number; severity?: Severity; history: Point[] }) {
  const m = METRICS[metric];
  const color = severity ? sevColor(severity) : 'var(--chalk)';
  return (
    <a
      href={`#/olcum/${metric}`}
      className="card"
      style={{ padding: 14, display: 'flex', flexDirection: 'column', gap: 6, color: 'inherit', textDecoration: 'none' }}
      title={m.description}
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
      <span className="t-micro faint">{m.sensor}</span>
    </a>
  );
}

const STEPS = [0, 25, 50, 75, 100];

/**
 * Havalandırma fanı. Otomatik modda ESP32 fan hızını CO₂'ye göre kendisi ayarlar; elle modda seçilen
 * hız `cmd/fan` başlığıyla gönderilir. Ekran, komutu değil ESP32'nin bir sonraki telemetrideki geri
 * bildirimini gösterir (komutun gerçekten uygulandığı böylece doğrulanır).
 */
export function FanControl({ fan, disabled }: { fan?: FanState; disabled?: boolean }) {
  const mode = fan?.mode ?? 'auto';
  return (
    <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 12, opacity: disabled ? 0.5 : 1, pointerEvents: disabled ? 'none' : 'auto' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
        <Icon name="fan" size={22} color="var(--text-dim)" />
        <div style={{ flex: 1 }}>
          <div className="strong">Havalandırma fanı</div>
          <div className="t-small dim tabular">{fan ? `%${num(fan.duty)} güç · ${num(fan.rpm)} devir/dk` : 'Fan bilgisi bekleniyor'}</div>
        </div>
      </div>
      <Segmented
        block
        label="Fan modu"
        value={mode}
        options={[
          { value: 'auto', label: 'Otomatik' },
          { value: 'manual', label: 'Elle' },
        ]}
        onChange={(m) => sendFanCommand({ mode: m, duty: fan?.duty ?? 0 })}
      />
      {mode === 'manual' ? (
        <div style={{ display: 'flex', gap: 8 }} role="radiogroup" aria-label="Fan gücü">
          {STEPS.map((s) => {
            const active = fan ? Math.abs(fan.duty - s) < 5 : false;
            return (
              <button
                key={s}
                role="radio"
                aria-checked={active}
                className={`btn small${active ? ' primary' : ''}`}
                style={{ flex: 1 }}
                onClick={() => sendFanCommand({ mode: 'manual', duty: s })}
              >
                {s === 0 ? 'Kapalı' : `%${s}`}
              </button>
            );
          })}
        </div>
      ) : (
        <div className="t-small dim">Fan, hava kalitesi kötüleştikçe kendiliğinden hızlanır. 700 ppm'de başlar, 1.400 ppm'de tam güce çıkar.</div>
      )}
    </div>
  );
}
