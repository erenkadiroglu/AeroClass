import qrcode from 'qrcode-generator';
import { useEffect, useMemo, useState } from 'react';

import { brokerWarnings, normalizeMqtt, parseBrokerUrl } from '@/domain/broker';
import { encodeConnectLink } from '@/domain/connectLink';
import { DEFAULT_SENSOR_ROOT, FW_SCHEMA_VERSION, sensorTopics } from '@/domain/firmware';
import { CONTRACT_VERSION, topics } from '@/domain/schema';
import { THRESHOLD_FIELDS } from '@/domain/thresholds';
import type { MqttConfig } from '@/services/datasource/types';
import { SCENARIOS, type Scenario } from '@/services/simulation/engine';
import { useLive } from '@/store/live';
import { num } from '@/utils/format';

import { Icon } from '~/components/Icon';
import { connectionColor, connectionLabel, Section, Segmented } from '~/components/ui';
import { currentScenario, requestNotificationPermission, setScenario } from '~/services/runtime';
import { useSettings } from '~/store/settings';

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

/**
 * Kayıtlı bağlantı ayarlarını telefona aktaran QR kod. Telefon kamerasıyla okutulunca AeroClass uygulamasının
 * Ayarlar ekranı aynı adres, kullanıcı ve konu kökleriyle açılır. Şifre QR'a konmaz; telefonda girilir.
 */
function TransferQr({ mqtt }: { mqtt: MqttConfig }) {
  const link = useMemo(() => encodeConnectLink({ ...mqtt, username: mqtt.username ?? '' }), [mqtt]);
  const src = useMemo(() => {
    const qr = qrcode(0, 'M');
    qr.addData(link);
    qr.make();
    return qr.createDataURL(5, 2);
  }, [link]);
  return (
    <div className="card" style={{ display: 'flex', gap: 16, alignItems: 'center', flexWrap: 'wrap' }}>
      <img src={src} alt="Telefona aktarma QR kodu" width={168} height={168} style={{ imageRendering: 'pixelated', borderRadius: 8, background: '#fff' }} />
      <div style={{ flex: 1, minWidth: 220, display: 'flex', flexDirection: 'column', gap: 6 }}>
        <span className="t-small strong">Telefonda aynı verileri görmek için</span>
        <ol className="t-small dim" style={{ margin: 0, paddingLeft: 18, lineHeight: 1.6 }}>
          <li>Telefonda AeroClass uygulaması kurulu olsun.</li>
          <li>Telefonun kamerasını bu QR koda tutun, çıkan bağlantıya dokunun.</li>
          <li>Uygulamanın Ayarlar ekranı dolu açılır. Şifreyi girip “Kaydet” deyin.</li>
        </ol>
        <span className="t-micro faint">Şifre QR koda konmaz. Kullanıcı adı: {mqtt.username || '—'}</span>
      </div>
    </div>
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
  const st = sensorTopics(draft.sensorRoot || DEFAULT_SENSOR_ROOT);
  const insecureWs = location.protocol === 'https:' && draft.url.startsWith('ws://');
  const warnings = brokerWarnings(draft);

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <h1 className="t-title">Ayarlar</h1>
          <div className="dim">Bağlantı, sınırlar ve görünüm. Ayarlar bu tarayıcıda saklanır.</div>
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

          <Section title="EMQX Cloud bağlantısı" hint="Tarayıcı EMQX'e şifreli WebSocket (wss://, port 8084) ile bağlanır. Mobil uygulamayla aynı değerleri kullanın.">
            <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <Field
                label="Broker adresi"
                value={draft.url}
                onChange={(e) => setDraft({ ...draft, url: e.target.value.trim() })}
                placeholder="wss://ADRES:8084/mqtt"
                hint="EMQX konsolu › Overview › MQTT Address. Örnek: wss://xxxxxxxx.ala.eu-central-1.emqxsl.com:8084/mqtt"
              />
              <Field
                label="Sensör konu kökü (3 ESP32)"
                value={draft.sensorRoot}
                onChange={(e) => setDraft({ ...draft, sensorRoot: e.target.value.trim() })}
                placeholder={DEFAULT_SENSOR_ROOT}
                hint="Düğüm yazılımındaki MQTT_KOK/SINIF_ID"
              />
              {insecureWs ? (
                <span className="t-micro" style={{ color: 'var(--serious)' }}>
                  Sayfa https üzerinden açıldığı için tarayıcı şifresiz ws:// bağlantısını engelleyebilir. Paneli http ile açın ya da wss:// kullanın.
                </span>
              ) : null}
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                <Field label="Kişi sayımı öneki" value={draft.prefix} onChange={(e) => setDraft({ ...draft, prefix: e.target.value.trim() })} />
                <Field label="Sınıf kimliği" value={draft.roomId} onChange={(e) => setDraft({ ...draft, roomId: e.target.value.trim() })} />
                <Field label="Kullanıcı adı (EMQX Cloud'da zorunlu)" value={draft.username ?? ''} onChange={(e) => setDraft({ ...draft, username: e.target.value })} />
                <Field
                  label="Şifre (EMQX Cloud'da zorunlu)"
                  type="password"
                  autoComplete="new-password"
                  hint="Yalnızca bu tarayıcıda saklanır. Ortak kullanılan bilgisayarda kaydetmeyin."
                  value={draft.password ?? ''}
                  onChange={(e) => setDraft({ ...draft, password: e.target.value })}
                />
              </div>
              {warnings.length ? (
                <div className="note warn" role="alert" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 6 }}>
                  {warnings.map((w) => (
                    <div key={w} style={{ display: 'flex', gap: 8, alignItems: 'flex-start' }}>
                      <Icon name="alert-circle-outline" size={16} color="var(--warning)" style={{ marginTop: 1 }} />
                      <span className="t-small">{w}</span>
                    </div>
                  ))}
                </div>
              ) : null}
              <div style={{ background: 'var(--raised)', borderRadius: 10, padding: 12 }}>
                <div className="t-micro dim">Dinlenen başlıklar</div>
                <div className="mono" style={{ lineHeight: 1.6 }}>
                  {st.all} <span className="faint">← Sol, Orta, Sağ düğümleri</span>
                  <br />
                  {tp.occupancy}
                  <br />
                  {tp.visionStatus}
                </div>
                <div className="t-micro dim" style={{ marginTop: 6 }}>
                  Gönderilen komutlar (sayımı duraklat / sürdür)
                </div>
                <div className="mono">{tp.visionCommand}</div>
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
                    s.setMqtt(normalizeMqtt(draft));
                    s.setSource('mqtt');
                  }}
                >
                  <Icon name="lan-connect" size={18} />
                  {s.source === 'mqtt' ? 'Kaydet ve bağlan' : 'Kaydet ve canlı moda geç'}
                </button>
              </div>
            </div>
          </Section>

          {s.source === 'mqtt' && parseBrokerUrl(s.mqtt.url)?.scheme === 'wss' && !s.mqtt.url.includes('ADRES') ? (
            <Section title="Telefona aktar" hint="Mobil uygulamayı bu paneldeki bağlantı ayarlarıyla kurar">
              <TransferQr mqtt={s.mqtt} />
            </Section>
          ) : null}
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
            title="Sınırlar"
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
                { value: 'light', label: 'Aydınlık' },
                { value: 'dark', label: 'Koyu' },
                { value: 'system', label: 'Sistem' },
              ]}
            />
          </Section>

          <Section title="Hakkında">
            <div className="card">
              <div className="strong">AeroClass web paneli</div>
              <div className="t-small dim" style={{ marginBottom: 6 }}>
                Akıllı sınıf ortam izleme sistemi. Üç ESP32 sensör düğümü (Sol, Orta, Sağ: ışık, ses, sıcaklık, nem, ısı, menfez, hava kalitesi,
                iki pencere), kamera ile anonim kişi sayımı ve EMQX Cloud (MQTT) üzerinden gerçek zamanlı izleme.
              </div>
              <AboutRow label="Sürüm" value={__APP_VERSION__} />
              <AboutRow label="Veri şeması" value={`Düğümler FW ${FW_SCHEMA_VERSION} · Kişi sayımı v${CONTRACT_VERSION}`} />
              <AboutRow label="Web paneli" value="Emine KOCA" />
            </div>
          </Section>
        </div>
      </div>
    </div>
  );
}
