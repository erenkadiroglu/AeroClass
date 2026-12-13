import { useState } from 'react';

import { scoreSeverity } from '@/domain/evaluate';
import { metricNote, pollutionText, VENTILATION_SHORT } from '@/domain/firmware';
import { METRIC_ORDER, metricTarget, metricValues } from '@/domain/metrics';
import { HVAC_TEXT, hvacMode, roomReference, windowsText } from '@/domain/nodes';
import { OCCUPANCY_STATE_TEXT, occupancyFreshness } from '@/domain/occupancy';
import { previewAvailability } from '@/domain/preview';
import { cameraPlanState } from '@/domain/roomplan';
import { useMissingReason } from '@/hooks/useMissing';
import { useNodes } from '@/hooks/useNodes';
import { useNow } from '@/hooks/useNow';
import { useOccupancy } from '@/hooks/useOccupancy';
import { useLive } from '@/store/live';
import { ago, num } from '@/utils/format';

import { CameraPreview } from '~/components/CameraPreview';
import { Icon } from '~/components/Icon';
import { AdviceList, MetricCard, NodeList } from '~/components/panels';
import { RoomPlan } from '~/components/RoomPlan';
import { ConnectionBadge, Fact, Section, Segmented } from '~/components/ui';
import { useSettings } from '~/store/settings';

import { CountingSwitch } from './Camera';

const signed = (v: number) => `${v > 0 ? '+' : ''}${num(v, 1)}`;

function StateChip({ icon, label, value, note, active, href }: { icon: string; label: string; value: string; note?: string; active?: boolean; href?: string }) {
  const body = (
    <>
      <Icon name={icon} size={20} color={active ? 'var(--accent)' : 'var(--text-dim)'} />
      <span className="t-micro dim">{label}</span>
      <span className="t-small strong tabular">{value}</span>
      {note ? <span className="t-micro faint tabular">{note}</span> : null}
    </>
  );
  const cls = `chip${active ? ' active' : ''}`;
  const aria = `${label}: ${value}${note ? `, ${note}` : ''}`;
  return href ? (
    <a className={`${cls} link`} href={href} aria-label={aria}>
      {body}
    </a>
  ) : (
    <div className={cls} aria-label={aria}>
      {body}
    </div>
  );
}

/** Panelde krokinin yerine geçen canlı görüntü. Yalnızca bu sekme seçiliyken bağlanır. */
function HomeCamera() {
  const occ = useOccupancy();
  const vision = useLive((s) => s.nodes.vision);
  const connection = useLive((s) => s.connection);
  const source = useSettings((s) => s.source);
  const preview = previewAvailability({ source, connection, vision, view: occ });
  if (preview.kind === 'ready') return <CameraPreview viewUrl={preview.viewUrl} host={preview.host} />;
  return (
    <div className="preview-frame center muted">
      <Icon name={preview.kind === 'paused' ? 'pause-circle-outline' : 'cctv-off'} size={30} color="var(--text-faint)" />
      <p className="t-small dim" style={{ margin: 0, maxWidth: 420 }}>
        {preview.reason}
      </p>
      <a className="btn small" href="#/kamera">
        Kişi sayımı sayfası <Icon name="chevron-right" size={16} />
      </a>
    </div>
  );
}

/**
 * Mobildeki Panel ekranının masaüstü düzeni: kroki / canlı görüntü ve durum kutucukları, ortam skoru ve öneriler,
 * ölçümler, kişi sayımı ve diğer ölçümler. İçerik ve sıra mobil ile aynıdır.
 */
export function Dashboard() {
  const now = useNow(1000);
  const roomName = useSettings((s) => s.roomName);
  const thresholds = useSettings((s) => s.thresholds);
  const missingReason = useMissingReason();
  const t = useLive((s) => s.telemetry);
  const occ = useOccupancy();
  const ev = useLive((s) => s.evaluation);
  const history = useLive((s) => s.history);
  const nodes = useNodes();
  const connection = useLive((s) => s.connection);
  const [view, setView] = useState<'room' | 'camera'>('room');

  const values = metricValues(t, occ.people);
  const hvac = hvacMode(t?.ductTemp, roomReference(t));
  const ref = roomReference(t);
  // Kişi sayısı bilinmiyorsa nedeni krokide yazılır (boş sınıf gibi görünmesin).
  const peopleNote = occ.state === 'live' || occ.state === 'waiting' ? undefined : OCCUPANCY_STATE_TEXT[occ.state];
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
          <div className="card flush">
            <div className="card-bar">
              <span className="t-small strong dim" style={{ flex: 1 }}>
                {view === 'room' ? 'Sınıf krokisi' : 'Canlı görüntü'}
              </span>
              <Segmented
                label="Görünüm"
                value={view}
                onChange={setView}
                options={[
                  { value: 'room', label: 'Kroki' },
                  { value: 'camera', label: 'Kamera' },
                ]}
              />
            </div>
            {view === 'room' ? (
              <div style={{ padding: '6px 0' }}>
                <RoomPlan
                  people={occ.people}
                  peopleNote={peopleNote}
                  windows={t?.windows}
                  air={ev?.metric.co2}
                  nodes={nodes}
                  camera={cameraPlanState(occ.state)}
                  hvac={hvac}
                  ductTemp={t?.ductTemp}
                />
              </div>
            ) : (
              <div style={{ padding: 12 }}>
                <HomeCamera />
              </div>
            )}
          </div>
          <div className="chip-row">
            <StateChip
              icon={occ.state === 'no-camera' ? 'cctv-off' : occ.state === 'paused' ? 'pause-circle-outline' : 'account-group'}
              label="Kişi"
              value={occ.people !== undefined ? `${occ.people}` : occ.state === 'no-camera' ? 'Kamera yok' : occ.state === 'paused' ? 'Durdu' : '—'}
              note={occ.state === 'live' && occ.occupancy ? occupancyFreshness(occ.occupancy, now, ago) : undefined}
              active={(occ.people ?? 0) > 0}
              href="#/kamera"
            />
            <StateChip
              icon={t?.window ? 'window-open-variant' : 'window-closed-variant'}
              label={(t?.windows?.length ?? 2) > 1 ? 'Pencereler' : 'Pencere'}
              value={windowsText(t?.windows)}
              note={t?.ventilation ? VENTILATION_SHORT[t.ventilation] : undefined}
              active={t?.window}
            />
            <StateChip
              icon="air-conditioner"
              label="Klima"
              value={hvac ? HVAC_TEXT[hvac] : '—'}
              note={t?.ductTemp !== undefined ? `menfez ${num(t.ductTemp, 1)} °C` : undefined}
              active={hvac === 'heating' || hvac === 'cooling'}
            />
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
            {advice.length ? <AdviceList items={advice.slice(0, 3)} /> : <div className="card t-small dim">Değerlendirme için veri bekleniyor.</div>}
          </Section>
          <Section title="Sensör düğümleri" hint="Üç ESP32 (Sol, Orta, Sağ) EMQX Cloud üzerinden">
            <NodeList nodes={nodes} now={now} />
          </Section>
          <Section
            title="Kişi sayımı"
            right={
              <a href="#/kamera" className="t-small" style={{ fontWeight: 500 }}>
                Ayrıntılar
              </a>
            }
          >
            <div className="card">
              <CountingSwitch />
            </div>
          </Section>
        </div>
      </div>

      <div style={{ marginTop: 28 }}>
        <Section title="Ölçümler" hint="Ayrıntı ve geçmiş için bir ölçüme tıklayın">
          <div className="metric-grid">
            {METRIC_ORDER.map((k) => (
              <MetricCard
                key={k}
                metric={k}
                value={values[k]}
                severity={ev?.metric[k]}
                history={history[k]}
                note={metricNote(k, t)}
                target={metricTarget(k, thresholds)}
                missing={values[k] === undefined ? missingReason(k) : undefined}
              />
            ))}
          </div>
        </Section>
      </div>

      <div style={{ marginTop: 28 }}>
        <Section title="Diğer ölçümler">
          <div className="card facts">
            <Fact label="Hava kirliliği (temiz havaya göre)" value={pollutionText(t?.pollution)} />
            <Fact
              label="Kamera tespit güveni"
              value={occ.state === 'live' && occ.occupancy?.confidence !== undefined ? `%${num(occ.occupancy.confidence * 100)}` : '—'}
            />
            <Fact label="Menfez − sınıf farkı" value={t?.ductTemp !== undefined && ref !== undefined ? `${signed(t.ductTemp - ref)} °C` : '—'} />
            <Fact label="Termometre − DHT11 farkı" value={t?.roomTemp !== undefined && Number.isFinite(t.temp) ? `${signed(t.roomTemp - t.temp)} °C` : '—'} />
          </div>
        </Section>
      </div>
    </div>
  );
}
