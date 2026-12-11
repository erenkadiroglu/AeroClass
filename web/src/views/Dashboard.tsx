import { scoreSeverity } from '@/domain/evaluate';
import { METRIC_ORDER } from '@/domain/metrics';
import { useNow } from '@/hooks/useNow';
import { useLive } from '@/store/live';
import { ago, duration, num } from '@/utils/format';

import { Icon } from '~/components/Icon';
import { AdviceList, FanControl, MetricCard } from '~/components/panels';
import { RoomPlan } from '~/components/RoomPlan';
import { ConnectionBadge, Fact, Section, StatusTag } from '~/components/ui';
import { useSettings } from '~/store/settings';

function StateChip({ icon, label, value, active }: { icon: string; label: string; value: string; active?: boolean }) {
  return (
    <div className={`chip${active ? ' active' : ''}`} aria-label={`${label}: ${value}`}>
      <Icon name={icon} size={20} color={active ? 'var(--accent)' : 'var(--text-dim)'} />
      <span className="t-micro dim">{label}</span>
      <span className="t-small strong tabular">{value}</span>
    </div>
  );
}

/**
 * Mobildeki Panel ekranının masaüstü düzeni: kroki ve durum kutucukları, ortam skoru ve öneriler,
 * ölçümler, havalandırma ve diğer ölçümler. İçerik ve sıra mobil ile aynıdır.
 */
export function Dashboard() {
  const now = useNow(1000);
  const roomName = useSettings((s) => s.roomName);
  const capacity = useSettings((s) => s.thresholds.capacity);
  const t = useLive((s) => s.telemetry);
  const o = useLive((s) => s.occupancy);
  const ev = useLive((s) => s.evaluation);
  const history = useLive((s) => s.history);
  const nodes = useLive((s) => s.nodes);
  const connection = useLive((s) => s.connection);

  const values: Record<string, number | undefined> = { co2: t?.co2, temp: t?.temp, hum: t?.hum, noise: t?.noise, lux: t?.lux, people: o?.count };
  const advice = ev?.advice ?? [];

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <h1 className="t-title">{roomName}</h1>
          <div className="dim">{t ? `Son ölçüm ${ago(t.ts, now)}` : 'Ölçüm bekleniyor'}</div>
        </div>
        <a href="#/sinif" className="btn small" title="Projeksiyon için sade, büyük yazılı görünüm">
          <Icon name="projector-screen-outline" size={18} /> Sınıf ekranı
        </a>
        <ConnectionBadge />
      </header>

      <div className="grid dash-top">
        <div>
          <RoomPlan
            people={o?.count}
            window={t?.window}
            door={t?.door}
            fanDuty={t?.fan.duty}
            air={ev?.metric.co2}
            pulseKey={t?.ts}
            sensorOnline={!!nodes.esp32?.online}
            cameraOnline={!!nodes.vision?.online}
          />
          <div className="chip-row">
            <StateChip icon="account-group" label="Kişi" value={o ? `${o.count}/${capacity}` : '—'} active={!!o && o.count > 0} />
            <StateChip icon={t?.window ? 'window-open-variant' : 'window-closed-variant'} label="Pencere" value={t ? (t.window ? 'Açık' : 'Kapalı') : '—'} active={t?.window} />
            <StateChip icon={t?.door ? 'door-open' : 'door-closed'} label="Kapı" value={t ? (t.door ? 'Açık' : 'Kapalı') : '—'} active={t?.door} />
            <StateChip icon="fan" label="Fan" value={t ? `%${num(t.fan.duty)}` : '—'} active={!!t && t.fan.duty > 0} />
          </div>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
          <div className="card" style={{ display: 'flex', gap: 20, alignItems: 'center' }}>
            <div aria-label={`Ortam skoru ${ev?.score ?? 'yok'}, ${ev?.scoreLabel ?? ''}`}>
              <div className="t-micro dim">Ortam skoru</div>
              <div style={{ display: 'flex', alignItems: 'baseline', gap: 2 }}>
                <span className="t-display tabular" style={{ color: ev?.score != null ? `var(--${scoreSeverity(ev.score)})` : 'var(--text-faint)' }}>
                  {ev?.score ?? '—'}
                </span>
                <span className="t-small faint">/100</span>
              </div>
              <div className="t-small strong dim">{ev?.scoreLabel ?? 'Veri yok'}</div>
            </div>
            <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 8, alignItems: 'flex-start' }}>
              <h2 className="t-heading">{ev?.headline ?? (connection === 'connecting' ? 'Bağlanılıyor…' : 'Veri bekleniyor')}</h2>
              {ev ? <StatusTag severity={ev.severity} /> : null}
            </div>
          </div>
          <Section
            title="Öneriler"
            hint="Ölçümlere göre şu an yapılması gerekenler"
            right={
              advice.length > 3 ? (
                <a href="#/uyarilar" className="t-small" style={{ fontWeight: 500 }}>
                  Tümü ({advice.length})
                </a>
              ) : undefined
            }
          >
            {advice.length ? <AdviceList items={advice.slice(0, 3)} /> : null}
          </Section>
        </div>
      </div>

      <div style={{ marginTop: 28 }}>
        <Section title="Ölçümler" hint="Ayrıntı ve geçmiş için bir ölçüme tıklayın">
          <div className="metric-grid">
            {METRIC_ORDER.map((k) => (
              <MetricCard key={k} metric={k} value={values[k]} severity={ev?.metric[k]} history={history[k]} />
            ))}
          </div>
        </Section>
      </div>

      <div className="grid dash-bottom">
        <Section title="Havalandırma">
          <FanControl fan={t?.fan} disabled={!t || connection !== 'online'} />
        </Section>
        <Section title="Diğer ölçümler">
          <div className="card" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(170px, 1fr))', gap: 16 }}>
            <Fact label="Dış ortam sıcaklığı" value={t?.outTemp !== undefined ? `${num(t.outTemp, 1)} °C` : '—'} />
            <Fact label="Menfez sıcaklığı" value={t?.ductTemp !== undefined ? `${num(t.ductTemp, 1)} °C` : '—'} />
            <Fact label="Tepe ses seviyesi" value={t?.noisePeak !== undefined ? `${num(t.noisePeak)} dB` : '—'} />
            <Fact label="Kamera tespit güveni" value={o?.confidence !== undefined ? `%${num(o.confidence * 100)}` : '—'} />
            <Fact label="ESP32 Wi-Fi sinyali" value={t?.rssi !== undefined ? `${num(t.rssi)} dBm` : '—'} />
            <Fact label="ESP32 çalışma süresi" value={t?.uptime !== undefined ? duration(t.uptime) : '—'} />
          </div>
        </Section>
      </div>
    </div>
  );
}
