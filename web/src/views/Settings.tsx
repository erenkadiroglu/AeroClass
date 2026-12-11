import { useEffect, useState } from 'react';

import { CONTRACT_VERSION, topics } from '@/domain/schema';
import { THRESHOLD_FIELDS } from '@/domain/thresholds';
import type { MqttConfig } from '@/services/datasource/types';
import { SCENARIOS, type Scenario } from '@/services/simulation/engine';
import { useLive } from '@/store/live';
import { num } from '@/utils/format';

import { Icon } from '~/components/Icon';
import { connectionColor, connectionLabel, Section, Segmented } from '~/components/ui';
import { currentScenario, requestNotificationPermission, setScenario } from '~/services/runtime';
import { DEFAULT_MQTT, useSettings } from '~/store/settings';

const PRESETS: { label: string; url: string; hint: string }[] = [
  { label: 'HiveMQ (internet)', url: DEFAULT_MQTT.url, hint: 'Kurulum gerektirmez; bilgisayar ve ESP32 internete bağlı olmalı.' },
  { label: 'Yerel Mosquitto', url: 'ws://localhost:9001', hint: 'Bu bilgisayarda çalışan broker. Başka bilgisayardaysa onun IP adresini yazın.' },
];

function Stepper({ label, value, unit, step, min, max, onChange }: { label: string; value: number; unit: string; step: number; min: number; max: number; onChange: (v: number) => void }) {
  const set = (v: number) => onChange(Math.min(max, Math.max(min, Math.round(v * 10) / 10)));
  return (
    <div className="list-row" style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 0' }}>
      <span style={{ flex: 1 }}>{label}</span>
      <button className="btn small" aria-label={`${label} azalt`} onClick={() => set(value - step)}>
        <Icon name="minus" size={16} />
      </button>
      <span className="strong tabular" style={{ minWidth: 90, textAlign: 'center' }}>
        {num(value, step < 1 ? 1 : 0)} {unit}
      </span>
      <button className="btn small" aria-label={`${label} artır`} onClick={() => set(value + step)}>
        <Icon name="plus" size={16} />
      </button>
    </div>
  );
}

function Field({ label, hint, ...props }: { label: string; hint?: string } & React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <label className="field">
      <span>{label}</span>
      <input className="input" autoComplete="off" spellCheck={false} {...props} />
      {hint ? <span className="t-micro faint">{hint}</span> : null}
    </label>
  );
}

function AboutRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="list-row" style={{ display: 'flex', justifyContent: 'space-between', padding: '8px 0' }}>
      <span className="t-small dim">{label}</span>
      <span className="t-small strong">{value}</span>
    </div>
  );
}

/** Mobildeki Ayarlar ekranıyla aynı bölümler ve sıra. */
export function Settings() {
  const s = useSettings();
  const connection = useLive((x) => x.connection);
  const detail = useLive((x) => x.connectionDetail);
  const [draft, setDraft] = useState<MqttConfig>(s.mqtt);
  const [room, setRoom] = useState(s.roomName);
  const [scenario, setScenarioState] = useState<Scenario | undefined>(currentScenario());

  useEffect(() => setDraft(s.mqtt), [s.mqtt]);
  useEffect(() => setScenarioState(currentScenario()), [s.source, connection]);

  const dirty = JSON.stringify(draft) !== JSON.stringify(s.mqtt);
  const tp = topics(draft.prefix || 'aeroclass', draft.roomId || 'sinif-101');
  const insecureWs = location.protocol === 'https:' && draft.url.startsWith('ws://');

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <h1 className="t-title">Ayarlar</h1>
          <div className="dim">Bağlantı, eşikler ve görünüm. Ayarlar bu tarayıcıda saklanır.</div>
        </div>
      </header>

      <div className="grid two-col" style={{ alignItems: 'start' }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 28 }}>
          <Section title="Veri kaynağı" hint="Donanım hazır olduğunda Canlı moda geçin">
            <Segmented
              block
              label="Veri kaynağı"
              value={s.source}
              onChange={s.setSource}
              options={[
                { value: 'simulation', label: 'Simülasyon' },
                { value: 'mqtt', label: 'Canlı (MQTT)' },
              ]}
            />
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <span style={{ width: 8, height: 8, borderRadius: 4, background: connectionColor(connection, s.source), flexShrink: 0 }} />
              <span className="t-small strong">{connectionLabel(connection, s.source)}</span>
              {detail && connection !== 'online' ? <span className="t-small dim">{detail}</span> : null}
            </div>
          </Section>

          {s.source === 'simulation' ? (
            <Section title="Demo senaryoları" hint="Sunumda panelin tepkilerini göstermek için bir durum seçin">
              <div className="card flush">
                {SCENARIOS.map((sc) => {
                  const active = scenario === sc.key;
                  return (
                    <button
                      key={sc.key}
                      role="radio"
                      aria-checked={active}
                      className="list-row"
                      onClick={() => {
                        setScenario(sc.key);
                        setScenarioState(sc.key);
                      }}
                      style={{ display: 'flex', gap: 12, alignItems: 'flex-start', width: '100%', textAlign: 'left', border: 0, background: 'none', padding: '12px 18px' }}
                    >
                      <Icon name={active ? 'radiobox-marked' : 'radiobox-blank'} size={20} color={active ? 'var(--accent)' : 'var(--text-faint)'} />
                      <span>
                        <span className="strong">{sc.label}</span>
                        <br />
                        <span className="t-small dim">{sc.description}</span>
                      </span>
                    </button>
                  );
                })}
              </div>
            </Section>
          ) : null}

          <Section title="MQTT broker" hint="Tarayıcı broker'a WebSocket ile bağlanır (ws:// veya wss://). Mobil uygulamayla aynı değerleri kullanın.">
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
              {PRESETS.map((p) => (
                <button
                  key={p.label}
                  className="card"
                  onClick={() => setDraft((d) => ({ ...d, url: p.url }))}
                  style={{ padding: 12, textAlign: 'left', borderColor: draft.url === p.url ? 'var(--accent)' : undefined }}
                >
                  <div className="t-small strong">{p.label}</div>
                  <div className="t-micro faint">{p.hint}</div>
                </button>
              ))}
            </div>
            <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <Field label="Broker adresi" value={draft.url} onChange={(e) => setDraft({ ...draft, url: e.target.value.trim() })} placeholder="wss://broker.hivemq.com:8884/mqtt" />
              {insecureWs ? (
                <span className="t-micro" style={{ color: 'var(--serious)' }}>
                  Sayfa https üzerinden açıldığı için tarayıcı şifresiz ws:// bağlantısını engelleyebilir. Paneli http ile açın ya da wss:// kullanın.
                </span>
              ) : null}
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                <Field label="Konu öneki" value={draft.prefix} onChange={(e) => setDraft({ ...draft, prefix: e.target.value.trim() })} />
                <Field label="Sınıf kimliği" value={draft.roomId} onChange={(e) => setDraft({ ...draft, roomId: e.target.value.trim() })} />
                <Field label="Kullanıcı adı (isteğe bağlı)" value={draft.username ?? ''} onChange={(e) => setDraft({ ...draft, username: e.target.value })} />
                <Field label="Şifre (isteğe bağlı)" type="password" value={draft.password ?? ''} onChange={(e) => setDraft({ ...draft, password: e.target.value })} />
              </div>
              <div style={{ background: 'var(--raised)', borderRadius: 10, padding: 12 }}>
                <div className="t-micro dim">Dinlenen başlıklar</div>
                <div className="mono" style={{ lineHeight: 1.6 }}>
                  {tp.telemetry}
                  <br />
                  {tp.occupancy}
                  <br />
                  {tp.status}
                </div>
                <div className="t-micro dim" style={{ marginTop: 6 }}>
                  Fan komutları
                </div>
                <div className="mono">{tp.fanCommand}</div>
              </div>
              <div style={{ display: 'flex', gap: 8 }}>
                {dirty ? (
                  <button className="btn" onClick={() => setDraft(s.mqtt)}>
                    Vazgeç
                  </button>
                ) : null}
                <button
                  className="btn primary"
                  style={{ flex: 1 }}
                  onClick={() => {
                    s.setMqtt({ ...draft, prefix: draft.prefix || 'aeroclass', roomId: draft.roomId || 'sinif-101' });
                    s.setSource('mqtt');
                  }}
                >
                  <Icon name="lan-connect" size={18} />
                  {s.source === 'mqtt' ? 'Kaydet ve bağlan' : 'Kaydet ve canlı moda geç'}
                </button>
              </div>
            </div>
          </Section>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 28 }}>
          <Section title="Sınıf">
            <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <Field label="Sınıf adı" hint="Panelin başlığında görünür" value={room} onChange={(e) => setRoom(e.target.value)} />
              {room !== s.roomName ? (
                <div>
                  <button className="btn" onClick={() => s.setRoomName(room.trim() || 'Sınıf')}>
                    Adı kaydet
                  </button>
                </div>
              ) : null}
            </div>
          </Section>

          <Section
            title="Eşikler"
            hint="Uyarı ve önerilerin hangi değerlerde verileceği"
            right={
              <button className="link-btn t-small" onClick={s.resetThresholds}>
                Varsayılan
              </button>
            }
          >
            <div className="card" style={{ paddingTop: 6, paddingBottom: 6 }}>
              {THRESHOLD_FIELDS.map((f) => (
                <Stepper key={f.key} label={f.label} value={s.thresholds[f.key]} unit={f.unit} step={f.step} min={f.min} max={f.max} onChange={(v) => s.setThreshold(f.key, v)} />
              ))}
            </div>
          </Section>

          <Section title="Bildirimler">
            <div className="card">
              <label style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                <span style={{ flex: 1 }}>
                  <span className="strong">Uyarı bildirimleri</span>
                  <br />
                  <span className="t-small dim">Havasız, çok gürültülü veya konforsuz ortamda tarayıcı bildirimi gösterir.</span>
                </span>
                <input
                  type="checkbox"
                  className="switch"
                  aria-label="Uyarı bildirimleri"
                  checked={s.notifications}
                  onChange={async (e) => s.setNotifications(e.target.checked ? await requestNotificationPermission() : false)}
                />
              </label>
            </div>
          </Section>

          <Section title="Görünüm">
            <Segmented
              block
              label="Tema"
              value={s.theme}
              onChange={s.setTheme}
              options={[
                { value: 'system', label: 'Sistem' },
                { value: 'dark', label: 'Koyu' },
                { value: 'light', label: 'Açık' },
              ]}
            />
          </Section>

          <Section title="Hakkında">
            <div className="card">
              <div className="strong">AeroClass web paneli</div>
              <div className="t-small dim" style={{ marginBottom: 6 }}>
                Akıllı sınıf ve ofis ortam izleme sistemi. ESP32 sensör düğümü, kamera ile kişi sayımı ve MQTT üzerinden gerçek zamanlı izleme.
              </div>
              <AboutRow label="Sürüm" value="1.0.0" />
              <AboutRow label="Veri sözleşmesi" value={`v${CONTRACT_VERSION}`} />
              <AboutRow label="Geliştiren" value="Emine KOCA" />
            </div>
          </Section>
        </div>
      </div>
    </div>
  );
}
